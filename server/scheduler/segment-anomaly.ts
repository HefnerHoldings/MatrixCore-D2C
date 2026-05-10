// Task #2000 (S-4) — Scheduler-wrapper for anomaly-jobben. Idempotent
// pr. UTC-dato via `automation_runs.kind='audience_anomaly_detection'`.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { processAudienceAnomalyDetection } from "../services/segment-anomaly";

const TAG = "AudienceAnomalyJob";
const KIND = "audience_anomaly_detection";

export async function processAudienceAnomalyDaily(): Promise<{
  status: string;
  scanned?: number;
  flagged?: number;
  notified?: number;
}> {
  const today = new Date().toISOString().slice(0, 10);

  // Idempotent claim — én vellykket kjøring pr. dag.
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS automation_runs (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
        kind text NOT NULL,
        run_key text NOT NULL,
        status text NOT NULL DEFAULT 'running',
        details jsonb,
        created_at timestamp DEFAULT now() NOT NULL,
        completed_at timestamp,
        UNIQUE(kind, run_key)
      )
    `);
    await db.execute(sql`
      INSERT INTO automation_runs (kind, run_key, status)
      VALUES (${KIND}, ${today}, 'running')
    `);
  } catch (err: any) {
    if (err?.code === "23505") {
      logger.info(TAG, `Allerede kjørt for ${today} — hopper over`);
      return { status: "skipped" };
    }
    logger.error(TAG, "Kunne ikke claime run", { error: String(err) });
    return { status: "error" };
  }

  try {
    const result = await processAudienceAnomalyDetection();
    await db.execute(sql`
      UPDATE automation_runs
      SET status = 'completed',
          completed_at = now(),
          details = ${JSON.stringify(result)}::jsonb
      WHERE kind = ${KIND} AND run_key = ${today}
    `);
    return { status: "completed", ...result };
  } catch (err: any) {
    logger.error(TAG, "Anomaly-jobb feilet", { error: String(err) });
    await db.execute(sql`
      UPDATE automation_runs
      SET status = 'failed',
          completed_at = now(),
          details = ${JSON.stringify({ error: String(err) })}::jsonb
      WHERE kind = ${KIND} AND run_key = ${today}
    `);
    return { status: "failed" };
  }
}
