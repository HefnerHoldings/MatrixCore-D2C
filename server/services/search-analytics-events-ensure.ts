// Task #937 — DDL bootstrap for `search_analytics_events`. Idempotent
// CREATE TABLE IF NOT EXISTS (samme mønster som referral-tabellen).
// Kjøres lazy fra storefront-tracking-routen før første skriving og fra
// admin-rapporten før første lesning.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "SearchAnalyticsEvents";

let ensurePromise: Promise<void> | null = null;

export async function ensureSearchAnalyticsEventsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_analytics_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          event_name TEXT NOT NULL,
          query_text TEXT NOT NULL,
          query_norm TEXT NOT NULL,
          product_id VARCHAR,
          product_slug TEXT,
          result_count INTEGER,
          visitor_hash TEXT,
          customer_id VARCHAR,
          url TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_query_idx ON search_analytics_events (query_norm)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_event_idx ON search_analytics_events (event_name)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_created_idx ON search_analytics_events (created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_front_idx ON search_analytics_events (front_id)`);
      logger.info(TAG, "search_analytics_events ensured");
    } catch (err) {
      logger.error(TAG, "ensureSearchAnalyticsEventsTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

export function normalizeSearchQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 256) return null;
  return trimmed.toLowerCase();
}
