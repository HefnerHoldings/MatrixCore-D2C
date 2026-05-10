// Task #1997 (S-1) — Scheduler-jobb for segment-recompute.
//
// Hourly-tikk plukker opp segmenter med refresh_schedule i ('hourly','realtime')
// og kjører recompute-tjenesten for hver. Daily-tikk plukker opp 'daily'-
// segmenter. Idempotens er to-lags:
//   1. Per-tikk in-memory throttle hindrer dobbelt-kjøring innenfor samme
//      tick-vindu på samme node.
//   2. `automation_runs` (kind='segment_recompute', referenceId='global')
//      logger hver kjøring for status-pillen i admin og verifisering.
//
// Recompute-tjenesten selv er idempotent — å kalle den uten faktiske
// endringer i datasettet gir 0 entered/exited-events.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { listSegmentsDueForRecompute, recomputeSegment } from "../services/segment-recompute-service";

const TAG = "SegmentRecompute";
const RUN_KIND = "segment_recompute";

let lastHourlyKey: string | null = null;
let lastDailyKey: string | null = null;

interface AutomationRunsCompatRow { id: string }

async function ensureAutomationRunsTable(): Promise<void> {
  // Speiler product-cost-recalc sitt mønster — den varianten av
  // automation_runs som product-cost-recalc bruker har en (kind,
  // idempotency_key)-UNIQUE som vi gjenbruker for å hindre at to noder
  // kjører samme tick-vindu samtidig.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS automation_runs (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    kind TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    payload JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE(kind, idempotency_key)
  )`);
}

async function claimRun(kind: string, idempotencyKey: string, payload: unknown): Promise<boolean> {
  await ensureAutomationRunsTable();
  const claim = await db.execute(sql`
    INSERT INTO automation_runs (kind, idempotency_key, payload)
    VALUES (${kind}, ${idempotencyKey}, ${JSON.stringify(payload)}::jsonb)
    ON CONFLICT (kind, idempotency_key) DO NOTHING
    RETURNING id
  `);
  const rows = (claim.rows as unknown as AutomationRunsCompatRow[]) ?? [];
  return rows.length > 0;
}

interface BucketResult {
  schedule: "hourly" | "daily" | "realtime";
  segmentsRun: number;
  totalEntered: number;
  totalExited: number;
  failed: number;
}

async function runBucket(schedule: "hourly" | "daily" | "realtime"): Promise<BucketResult> {
  const due = await listSegmentsDueForRecompute(schedule);
  let totalEntered = 0;
  let totalExited = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      const r = await recomputeSegment(id);
      if (r.status === "completed") {
        totalEntered += r.entered;
        totalExited += r.exited;
      } else if (r.status === "failed") {
        failed++;
      }
    } catch (err) {
      failed++;
      logger.warn(TAG, `Recompute crashed for ${id}: ${String(err)}`);
    }
  }
  return { schedule, segmentsRun: due.length, totalEntered, totalExited, failed };
}

/**
 * Hourly-tick: kjør 'hourly' + 'realtime' segmenter. Idempotent pr. UTC-time.
 */
export async function processSegmentRecomputeHourly(now: Date = new Date()): Promise<{ skipped: boolean; results?: BucketResult[] }> {
  const hourKey = now.toISOString().slice(0, 13); // YYYY-MM-DDTHH
  if (lastHourlyKey === hourKey) return { skipped: true };

  const claimed = await claimRun(RUN_KIND, `hourly:${hourKey}`, { startedAt: now.toISOString() });
  if (!claimed) {
    lastHourlyKey = hourKey;
    return { skipped: true };
  }

  try {
    const results = [
      await runBucket("hourly"),
      await runBucket("realtime"),
    ];
    lastHourlyKey = hourKey;
    const summary = results
      .map((r) => `${r.schedule}=${r.segmentsRun}(↑${r.totalEntered}/↓${r.totalExited}/✗${r.failed})`)
      .join(" ");
    logger.info(TAG, `Hourly tick: ${summary}`);
    return { skipped: false, results };
  } catch (err) {
    logger.error(TAG, `Hourly tick failed: ${String(err)}`);
    return { skipped: false };
  }
}

/**
 * Daily-tick: kjør 'daily' segmenter. Idempotent pr. UTC-dag.
 */
export async function processSegmentRecomputeDaily(now: Date = new Date()): Promise<{ skipped: boolean; results?: BucketResult[] }> {
  const dayKey = now.toISOString().slice(0, 10);
  if (lastDailyKey === dayKey) return { skipped: true };

  const claimed = await claimRun(RUN_KIND, `daily:${dayKey}`, { startedAt: now.toISOString() });
  if (!claimed) {
    lastDailyKey = dayKey;
    return { skipped: true };
  }

  try {
    const results = [await runBucket("daily")];
    lastDailyKey = dayKey;
    logger.info(TAG, `Daily tick: daily=${results[0].segmentsRun}(↑${results[0].totalEntered}/↓${results[0].totalExited}/✗${results[0].failed})`);
    return { skipped: false, results };
  } catch (err) {
    logger.error(TAG, `Daily tick failed: ${String(err)}`);
    return { skipped: false };
  }
}
