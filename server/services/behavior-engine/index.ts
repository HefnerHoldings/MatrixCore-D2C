// Task #301 — Behavioral motor (offentlig API).
//
// `evaluateBehavioralRisk` er den ENESTE funksjonen som checkout-pipeline
// kaller. Den slår sammen regel-, signatur- (og senere supervised-/anomaly-)
// score til ett 0–100-tall + breakdown for forklarbarhet.
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { evaluateRules } from "./ruleEvaluator";
import { matchSignatures, hashContact } from "./signatureMatcher";
import { computeComposite, type CompositeBreakdown } from "./composite";
import { ensureBehavioralProfile } from "./profileBuilder";
import { loadActiveModel, predictWithModel } from "./supervisedTrainer";

export { ensureBehavioralTables } from "./ensure-tables";
export { promoteSignatures } from "./signaturePromoter";
export { trainSupervisedModel, getModelStatus } from "./supervisedTrainer";

const DEFAULT_TENANT = "matrixcore";
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface EvaluateBehavioralInput {
  tenantId?: string;
  visitorId: string;
  sessionId?: string | null;
  fingerprintHash?: string | null;
  ipAddress?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Hvis sann lagres profil-snapshot etter evaluering. */
  persist?: boolean;
}

export interface EvaluateBehavioralResult {
  tenantId: string;
  visitorId: string;
  compositeScore: number;
  breakdown: CompositeBreakdown & {
    ruleHits: { rule: string; weight: number; detail?: string }[];
    signatureMatchIds: string[];
    manualLabel: string | null;
    supervisedMeta?: { modelVersion: number | null; trainedAt: string | null };
  };
  signatureMatchIds: string[];
  manualLabelOverride?: "confirmed_fraud" | "confirmed_safe" | null;
}

export async function evaluateBehavioralRisk(
  input: EvaluateBehavioralInput,
): Promise<EvaluateBehavioralResult> {
  const tenantId = input.tenantId ?? DEFAULT_TENANT;

  try {
    const [rules, signatures, profile, sessionMetrics] = await Promise.all([
      evaluateRules({ tenantId, visitorId: input.visitorId, sessionId: input.sessionId ?? null }),
      matchSignatures({
        tenantId,
        visitorId: input.visitorId,
        fingerprintHash: input.fingerprintHash ?? null,
        ipAddress: input.ipAddress ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
      }),
      ensureBehavioralProfile(tenantId, input.visitorId),
      loadLatestSessionMetricForVisitor(tenantId, input.visitorId, input.sessionId ?? null),
    ]);

    // Task #309 — bygg feature-vektor fra profil + ferskeste sesjons-metrikk og
    // hent prediksjon fra den aktive supervised-modellen. Vi laster modellen
    // én gang og gjenbruker den både for prediksjon og for å logge modell-versjon
    // i breakdown — sparer en ekstra DB-/disk-runde per scoring.
    const activeModel = await loadActiveModel(tenantId);
    const supervisedScore = predictWithModel(activeModel, {
      median_dwell_ms: profile.medianDwellMs,
      median_flight_ms: profile.medianFlightMs,
      paste_ratio: profile.pasteRatio,
      correction_ratio: profile.correctionRatio,
      mouse_linearity_median: profile.mouseLinearityMedian,
      session_count: profile.sessionCount,
      order_count: profile.orderCount,
      honeypot_filled: sessionMetrics?.honeypot_filled ?? false,
      webdriver_detected: sessionMetrics?.webdriver_detected ?? false,
      submit_time_ms: sessionMetrics?.submit_time_ms ?? null,
      paste_event_count: sessionMetrics?.paste_event_count ?? null,
      field_correction_count: sessionMetrics?.field_correction_count ?? null,
      session_mouse_linearity: sessionMetrics?.mouse_linearity_score ?? null,
      avg_dwell_time_ms: sessionMetrics?.avg_dwell_time_ms ?? null,
      avg_flight_time_ms: sessionMetrics?.avg_flight_time_ms ?? null,
    });

    const composite = computeComposite({
      rulesScore: rules.score,
      supervisedScore,
      anomalyScore: 0,
      signaturesScore: signatures.score,
    });

    const supervisedMeta = activeModel
      ? { modelVersion: activeModel.version, trainedAt: activeModel.trainedAt }
      : { modelVersion: null, trainedAt: null };

    const signatureMatchIds = signatures.matches.map((m) => m.signatureId);

    // Manuell etikett overstyrer alt: confirmed_safe → 0, confirmed_fraud → 100
    let finalScore = composite.score;
    let manualOverride: "confirmed_fraud" | "confirmed_safe" | null = null;
    if (profile.manualLabel === "confirmed_safe") {
      manualOverride = "confirmed_safe";
      finalScore = Math.min(finalScore, 5);
    } else if (profile.manualLabel === "confirmed_fraud") {
      manualOverride = "confirmed_fraud";
      finalScore = Math.max(finalScore, 95);
    }

    if (input.persist) {
      try {
        await db.execute(sql`
          UPDATE behavioral_profiles
            SET last_composite_score = ${finalScore},
                last_score_breakdown = ${JSON.stringify({
                  ...composite.breakdown,
                  ruleHits: rules.hits,
                  signatureMatchIds,
                  manualOverride,
                  supervisedMeta,
                })}::jsonb,
                last_score_at = NOW(),
                updated_at = NOW()
            WHERE tenant_id = ${tenantId} AND visitor_id = ${input.visitorId}
        `);
        for (const m of signatures.matches) {
          await db.execute(sql`
            UPDATE behavioral_signatures
              SET observation_count = observation_count + 1,
                  updated_at = NOW()
              WHERE id = ${m.signatureId}
          `);
        }
      } catch (err) {
        logger.error("BehaviorEngine", `persist score: ${errMsg(err)}`);
      }
    }

    return {
      tenantId,
      visitorId: input.visitorId,
      compositeScore: finalScore,
      breakdown: {
        ...composite.breakdown,
        ruleHits: rules.hits,
        signatureMatchIds,
        manualLabel: profile.manualLabel,
        supervisedMeta,
      },
      signatureMatchIds,
      manualLabelOverride: manualOverride,
    };
  } catch (err) {
    logger.error("BehaviorEngine", `evaluateBehavioralRisk: ${errMsg(err)}`);
    return {
      tenantId,
      visitorId: input.visitorId,
      compositeScore: 0,
      breakdown: {
        rules: 0,
        supervised: 0,
        anomaly: 0,
        signatures: 0,
        weights: { rules: 0.4, supervised: 0.35, anomaly: 0.1, signatures: 0.15 },
        ruleHits: [],
        signatureMatchIds: [],
        manualLabel: null,
      },
      signatureMatchIds: [],
    };
  }
}

export { hashContact };

interface SessionMetricsLite extends Record<string, unknown> {
  honeypot_filled: boolean | null;
  webdriver_detected: boolean | null;
  submit_time_ms: number | null;
  paste_event_count: number | null;
  field_correction_count: number | null;
  mouse_linearity_score: number | null;
  avg_dwell_time_ms: number | null;
  avg_flight_time_ms: number | null;
}

async function loadLatestSessionMetricForVisitor(
  tenantId: string,
  visitorId: string,
  sessionId: string | null,
): Promise<SessionMetricsLite | null> {
  try {
    const rows = await db.execute<SessionMetricsLite>(sql`
      SELECT honeypot_filled, webdriver_detected, submit_time_ms,
             paste_event_count, field_correction_count, mouse_linearity_score,
             avg_dwell_time_ms, avg_flight_time_ms
        FROM behavioral_session_metrics
        WHERE tenant_id = ${tenantId}
          AND visitor_id = ${visitorId}
          AND (${sessionId}::varchar IS NULL OR session_id = ${sessionId})
        ORDER BY updated_at DESC
        LIMIT 1
    `);
    return rows.rows[0] ?? null;
  } catch {
    return null;
  }
}
