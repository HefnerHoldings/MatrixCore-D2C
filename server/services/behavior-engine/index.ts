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

export { ensureBehavioralTables } from "./ensure-tables";
export { promoteSignatures } from "./signaturePromoter";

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
  };
  signatureMatchIds: string[];
  manualLabelOverride?: "confirmed_fraud" | "confirmed_safe" | null;
}

export async function evaluateBehavioralRisk(
  input: EvaluateBehavioralInput,
): Promise<EvaluateBehavioralResult> {
  const tenantId = input.tenantId ?? DEFAULT_TENANT;

  try {
    const [rules, signatures, profile] = await Promise.all([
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
    ]);

    const composite = computeComposite({
      rulesScore: rules.score,
      supervisedScore: 0,
      anomalyScore: 0,
      signaturesScore: signatures.score,
    });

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
