// Task #2000 (S-4) — Scheduler-wrapper for anomaly-jobben. Idempotent
// pr. UTC-dato via `automation_runs.kind='audience_anomaly_detection'`.
//
// Bruker den ekte `automation_runs`-tabellen fra `shared/schema/admin-modules.ts`
// (reference_id + started_at/finished_at) — tidligere versjon prøvde å lage
// en parallell tabell med run_key/completed_at som aldri ble opprettet siden
// `CREATE TABLE IF NOT EXISTS` så at tabellen allerede fantes.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { processAudienceAnomalyDetection } from "../services/segment-anomaly";
import { invalidateModulesHealthCache } from "../services/matrixcore/modules-health";

const TAG = "AudienceAnomalyJob";
const KIND = "audience_anomaly_detection";

export async function processAudienceAnomalyDaily(): Promise<{
  status: string;
  scanned?: number;
  flagged?: number;
  notified?: number;
}> {
  const today = new Date().toISOString().slice(0, 10);

  // Idempotent claim — én vellykket kjøring pr. dag. Vi har ingen unique
  // constraint på (kind, reference_id) i schemaet, så vi bruker en
  // pg_advisory_xact_lock over (KIND, today) for å serialisere
  // claim-forsøk på tvers av noder.
  let runId: string;
  try {
    const claim = await db.transaction(async (tx) => {
      // Hash KIND+today til to int4-verdier for to-argument advisory lock.
      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(
          hashtext(${"automation_runs:" + KIND}),
          hashtext(${today})
        )
      `);
      const existing = await tx.execute(sql`
        SELECT id, status FROM automation_runs
        WHERE kind = ${KIND} AND reference_id = ${today}
        ORDER BY started_at DESC
        LIMIT 1
      `);
      const existingRows =
        (existing as { rows?: Array<{ id: string; status: string }> }).rows ??
        (existing as unknown as Array<{ id: string; status: string }>);
      const prior = existingRows[0];
      if (prior && (prior.status === "completed" || prior.status === "running")) {
        return { skipped: true as const, status: prior.status };
      }
      const inserted = await tx.execute(sql`
        INSERT INTO automation_runs (kind, reference_id, status)
        VALUES (${KIND}, ${today}, 'running')
        RETURNING id
      `);
      const insertedRows =
        (inserted as { rows?: Array<{ id: string }> }).rows ??
        (inserted as unknown as Array<{ id: string }>);
      const id = insertedRows[0]?.id ?? "";
      return { skipped: false as const, id };
    });

    if (claim.skipped) {
      logger.info(TAG, `Allerede ${claim.status} for ${today} — hopper over`);
      return { status: "skipped" };
    }
    if (!claim.id) {
      logger.error(TAG, "INSERT returnerte ingen id");
      return { status: "error" };
    }
    runId = claim.id;
  } catch (err: any) {
    logger.error(TAG, "Kunne ikke claime run", { error: String(err?.message ?? err) });
    return { status: "error" };
  }

  try {
    const result = await processAudienceAnomalyDetection();
    await db.execute(sql`
      UPDATE automation_runs
      SET status = 'completed',
          finished_at = now(),
          details = ${JSON.stringify(result)}::jsonb
      WHERE id = ${runId}
    `);
    // Task #2940 — fersk modul-status med en gang kjøringen er ferdig.
    try { invalidateModulesHealthCache(); } catch (e) {
      logger.warn(TAG, `modules-health invalidate failed: ${String(e)}`);
    }
    return { status: "completed", ...result };
  } catch (err: any) {
    const errMsg = String(err?.message ?? err);
    logger.error(TAG, "Anomaly-jobb feilet", { error: errMsg });
    await db.execute(sql`
      UPDATE automation_runs
      SET status = 'failed',
          finished_at = now(),
          error_message = ${errMsg},
          details = ${JSON.stringify({ error: errMsg })}::jsonb
      WHERE id = ${runId}
    `);
    // Task #2940 — fersk modul-status også når kjøringen feiler.
    try { invalidateModulesHealthCache(); } catch (e) {
      logger.warn(TAG, `modules-health invalidate failed: ${String(e)}`);
    }
    return { status: "failed" };
  }
}
