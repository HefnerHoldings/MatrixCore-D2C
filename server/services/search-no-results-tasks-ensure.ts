// Task #2015 (SS-5) — DDL bootstrap for `search_no_results_tasks`.
// Idempotent CREATE TABLE IF NOT EXISTS (samme mønster som
// `search_analytics_events`). Tabellen mottar én rad per (week_key,
// front_id, query_norm) når nattlig autopilot-loop finner en
// no-results-query med volum > terskel siste 7 dg. UNIQUE-indexen
// gjør cron'en idempotent på ISO-uke-nivå.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "SearchNoResultsTasks";
let ensurePromise: Promise<void> | null = null;

export async function ensureSearchNoResultsTasksTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_no_results_tasks (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          week_key TEXT NOT NULL,
          front_id VARCHAR,
          query_norm TEXT NOT NULL,
          query_text TEXT NOT NULL,
          search_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'open',
          ack_at TIMESTAMP,
          ack_by TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS search_no_results_tasks_uq
          ON search_no_results_tasks (week_key, COALESCE(front_id, ''), query_norm)
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_no_results_tasks_status_idx ON search_no_results_tasks (status, created_at)`);
      logger.info(TAG, "search_no_results_tasks ensured");
    } catch (err) {
      logger.error(TAG, "ensureSearchNoResultsTasksTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
