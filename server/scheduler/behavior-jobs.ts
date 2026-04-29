// Task #301 + Task #303 — Scheduler-jobber for adferdsmotor.
//
// processBehavioralSessionAggregation : kjøres hvert 5. minutt sammen
//   med øvrige quick-tasks. Slurper rå events fra signal_event_buffer
//   inn i behavioral_session_metrics + retter opp aggregat-felter på
//   behavioral_profiles. Sletter også rader > BUFFER_RETENTION_DAYS
//   (7 d) — kravet "cron som sletter rader > 7 dager" i task-303.
//
// processSignaturePromotion : daglig promotering / retirement.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { ensureBehavioralTables, promoteSignatures } from "../services/behavior-engine";
import { rebuildProfileAggregates } from "../services/behavior-engine/profileBuilder";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const BUFFER_RETENTION_DAYS = 7;

let lastBehavioralAggregationAt = 0;
const AGG_MIN_INTERVAL_MS = 60 * 1000;

const BATCH_SIZE = 200;
const MAX_BATCHES_PER_RUN = 25; // sikrer aldri uendelig løkke (≤ 5000 sesjoner / kjøring)

interface AggregatedSessionRow extends Record<string, unknown> {
  tenant_id: string;
  session_id: string;
  visitor_id: string;
  event_count: number;
  paste_count: number;
  correction_count: number;
  scroll_count: number;
  mouse_points: number;
  submit_attempts: number;
  avg_dwell: number | null;
  avg_flight: number | null;
  submit_time_ms: number | null;
  mouse_linearity: number | null;
  honeypot_filled: boolean;
  webdriver_detected: boolean;
  first_event_at: string;
  last_event_at: string;
}

async function processOneBatch(): Promise<{ upserted: number; touchedVisitors: Set<string>; hadRows: boolean }> {
  // Aggreger uprosesserte events per (tenant, session) — maks BATCH_SIZE.
  const aggRes = await db.execute<AggregatedSessionRow>(sql`
    SELECT
      tenant_id,
      session_id,
      MIN(visitor_id) AS visitor_id,
      COUNT(*)::int AS event_count,
      SUM(CASE WHEN event_kind = 'field_paste' THEN 1 ELSE 0 END)::int AS paste_count,
      SUM(CASE WHEN event_kind = 'field_correction' THEN 1 ELSE 0 END)::int AS correction_count,
      SUM(CASE WHEN event_kind IN ('scroll', 'scroll_burst') THEN 1 ELSE 0 END)::int AS scroll_count,
      SUM(CASE WHEN event_kind = 'mouse_sample' THEN 1 ELSE 0 END)::int AS mouse_points,
      SUM(CASE WHEN event_kind = 'submit_attempt' THEN 1 ELSE 0 END)::int AS submit_attempts,
      AVG(NULLIF((metrics->>'dwellMs')::int, 0))::int AS avg_dwell,
      AVG(NULLIF((metrics->>'flightMs')::int, 0))::int AS avg_flight,
      MAX(CASE WHEN event_kind = 'submit_attempt' THEN (metrics->>'submitTimeMs')::int END) AS submit_time_ms,
      MAX(NULLIF((metrics->>'linearityScore')::int, -1))::int AS mouse_linearity,
      BOOL_OR(COALESCE((context->>'honeypot')::boolean, FALSE)) AS honeypot_filled,
      BOOL_OR(COALESCE((context->>'webdriver')::boolean, FALSE)) AS webdriver_detected,
      MIN(occurred_at) AS first_event_at,
      MAX(occurred_at) AS last_event_at
    FROM signal_event_buffer
    WHERE processed_at IS NULL AND session_id IS NOT NULL
    GROUP BY tenant_id, session_id
    LIMIT ${BATCH_SIZE}
  `);

  const rows = aggRes.rows as AggregatedSessionRow[];
  if (rows.length === 0) {
    return { upserted: 0, touchedVisitors: new Set(), hadRows: false };
  }

  let upserted = 0;
  const touchedVisitors = new Set<string>();
  // Spore akkurat hvilke (tenant_id, session_id) som faktisk ble oppdatert,
  // slik at vi senere bare markerer disse rådata-radene som processed.
  const processedKeys: { tenant_id: string; session_id: string }[] = [];

  for (const row of rows) {
    try {
      await db.execute(sql`
        INSERT INTO behavioral_session_metrics (
          tenant_id, session_id, visitor_id,
          paste_event_count, field_correction_count, scroll_event_count,
          mouse_move_points, submit_attempt_count,
          avg_dwell_time_ms, avg_flight_time_ms, submit_time_ms, mouse_linearity_score,
          honeypot_filled, webdriver_detected,
          event_count, first_event_at, last_event_at
        ) VALUES (
          ${row.tenant_id}, ${row.session_id}, ${row.visitor_id},
          ${row.paste_count}, ${row.correction_count}, ${row.scroll_count},
          ${row.mouse_points}, ${row.submit_attempts},
          ${row.avg_dwell}, ${row.avg_flight}, ${row.submit_time_ms}, ${row.mouse_linearity},
          ${row.honeypot_filled}, ${row.webdriver_detected},
          ${row.event_count}, ${row.first_event_at}, ${row.last_event_at}
        )
        ON CONFLICT (tenant_id, session_id) DO UPDATE
          SET paste_event_count = behavioral_session_metrics.paste_event_count + EXCLUDED.paste_event_count,
              field_correction_count = behavioral_session_metrics.field_correction_count + EXCLUDED.field_correction_count,
              scroll_event_count = behavioral_session_metrics.scroll_event_count + EXCLUDED.scroll_event_count,
              mouse_move_points = behavioral_session_metrics.mouse_move_points + EXCLUDED.mouse_move_points,
              submit_attempt_count = behavioral_session_metrics.submit_attempt_count + EXCLUDED.submit_attempt_count,
              avg_dwell_time_ms = COALESCE(EXCLUDED.avg_dwell_time_ms, behavioral_session_metrics.avg_dwell_time_ms),
              avg_flight_time_ms = COALESCE(EXCLUDED.avg_flight_time_ms, behavioral_session_metrics.avg_flight_time_ms),
              submit_time_ms = COALESCE(EXCLUDED.submit_time_ms, behavioral_session_metrics.submit_time_ms),
              mouse_linearity_score = COALESCE(EXCLUDED.mouse_linearity_score, behavioral_session_metrics.mouse_linearity_score),
              honeypot_filled = behavioral_session_metrics.honeypot_filled OR EXCLUDED.honeypot_filled,
              webdriver_detected = behavioral_session_metrics.webdriver_detected OR EXCLUDED.webdriver_detected,
              event_count = behavioral_session_metrics.event_count + EXCLUDED.event_count,
              last_event_at = GREATEST(behavioral_session_metrics.last_event_at, EXCLUDED.last_event_at),
              updated_at = NOW()
      `);
      upserted += 1;
      touchedVisitors.add(`${row.tenant_id}|${row.visitor_id}`);
      processedKeys.push({ tenant_id: row.tenant_id, session_id: row.session_id });
    } catch (err) {
      logger.warn("BehaviorScheduler", `upsert sesjon feilet: ${errMsg(err)}`);
    }
  }

  // Marker KUN events for sesjoner som faktisk ble aggregert (unngår
  // å miste data hvis batchen ble kuttet av LIMIT).
  if (processedKeys.length > 0) {
    // Postgres-array av "tenant|session" composite keys.
    const composite = processedKeys.map((k) => `${k.tenant_id}|${k.session_id}`);
    await db.execute(sql`
      UPDATE signal_event_buffer
        SET processed_at = NOW()
        WHERE processed_at IS NULL
          AND session_id IS NOT NULL
          AND (tenant_id || '|' || session_id) = ANY(${composite}::text[])
    `);
  }

  return { upserted, touchedVisitors, hadRows: true };
}

export async function processBehavioralSessionAggregation(): Promise<void> {
  const now = Date.now();
  if (now - lastBehavioralAggregationAt < AGG_MIN_INTERVAL_MS) return;
  lastBehavioralAggregationAt = now;

  try {
    await ensureBehavioralTables();

    let totalUpserted = 0;
    const allTouched = new Set<string>();
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
      const result = await processOneBatch();
      if (!result.hadRows) break;
      totalUpserted += result.upserted;
      result.touchedVisitors.forEach((v) => allTouched.add(v));
      if (result.upserted < BATCH_SIZE) break; // ferdig — siste batch var ufullstendig
    }

    // Bygg om aggregat på berørte profiler
    for (const key of Array.from(allTouched)) {
      const [tenantId, visitorId] = key.split("|");
      try {
        await rebuildProfileAggregates(tenantId, visitorId);
      } catch (err) {
        logger.warn("BehaviorScheduler", `rebuildProfile failed: ${errMsg(err)}`);
      }
    }

    // Slett gamle buffer-rader
    await db.execute(sql`
      DELETE FROM signal_event_buffer
        WHERE created_at < NOW() - INTERVAL '${sql.raw(String(BUFFER_RETENTION_DAYS))} days'
    `);

    if (totalUpserted > 0) {
      logger.info(
        "BehaviorScheduler",
        `Aggregerte ${totalUpserted} sesjoner; oppdaterte ${allTouched.size} profiler`,
      );
    }
  } catch (err) {
    logger.error("BehaviorScheduler", `aggregation failed: ${errMsg(err)}`);
  }
}

let lastSignaturePromotionDate: string | null = null;

let lastSupervisedTrainingDate: string | null = null;

// Task #309 — Daglig trene-jobb for det superviserte laget i composite-
// scoringen. Hopper over hvis < 50 etiketter eller ingen nye etiketter
// siden forrige trening (sjekken ligger inni `trainSupervisedModel`).
export async function processSupervisedTraining(): Promise<void> {
  const today = new Date().toISOString().split("T")[0];
  if (lastSupervisedTrainingDate === today) return;
  try {
    await ensureBehavioralTables();
    const { trainSupervisedModel } = await import("../services/behavior-engine/supervisedTrainer");
    const result = await trainSupervisedModel({ tenantId: "matrixcore" });
    lastSupervisedTrainingDate = today;
    if (result.trained && result.model) {
      logger.info(
        "BehaviorScheduler",
        `Supervisert trening: v${result.model.version}, ${result.model.rowCount} rader, precision=${result.model.metrics.precision.toFixed(2)}`,
      );
    } else {
      logger.info("BehaviorScheduler", `Supervisert trening hoppet over: ${result.reason ?? "ukjent"}`);
    }
  } catch (err) {
    logger.error("BehaviorScheduler", `supervised training failed: ${errMsg(err)}`);
  }
}

export async function processSignaturePromotion(): Promise<void> {
  const today = new Date().toISOString().split("T")[0];
  if (lastSignaturePromotionDate === today) return;
  try {
    await ensureBehavioralTables();
    const result = await promoteSignatures({ tenantId: "matrixcore" });
    lastSignaturePromotionDate = today;
    logger.info(
      "BehaviorScheduler",
      `Signaturpromotering: promoted=${result.promoted} retired=${result.retired} candidates=${result.candidates}`,
    );
  } catch (err) {
    logger.error("BehaviorScheduler", `signature promotion failed: ${errMsg(err)}`);
  }
}
