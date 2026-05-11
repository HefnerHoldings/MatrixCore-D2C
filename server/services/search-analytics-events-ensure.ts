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
      // Task #2012 (SS-2) — `position` for impression/click. ALTER er
      // idempotent (IF NOT EXISTS) slik at eldre DB-er får kolonnen
      // automatisk uten manuell migrering.
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS position INTEGER`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_query_idx ON search_analytics_events (query_norm)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_event_idx ON search_analytics_events (event_name)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_created_idx ON search_analytics_events (created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_front_idx ON search_analytics_events (front_id)`);
      // Task #2014 (SS-4) — utvidet event-modell: query_id/posisjon/took_ms/
      // typo-flagg/device-class/from_query. Idempotent ADD COLUMN slik at
      // dev-DBer som er provisjonert pre-SS-4 får oppgraderingen automatisk.
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS query_id VARCHAR`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS position INTEGER`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS took_ms INTEGER`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS had_typo_correction BOOLEAN`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS device_class TEXT`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS from_query TEXT`);
      // Task #2016 (SS-6) — språk-deteksjon (`nb`/`en`/`other`), AB-variant
      // (eksperiment-id::variant-key) og bot-flagg-markør for filtrering
      // i admin-rapporten. Idempotent ADD COLUMN.
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS language TEXT`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS ab_variant TEXT`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS bot_flagged BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS session_id TEXT`);
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS visitor_id TEXT`);
      // Task #2068 — `source` (f.eks. 'trending'/'suggest'/'direct') så
      // admin kan måle effekten av trending-widgeten i søke-rapporten.
      await db.execute(sql`ALTER TABLE search_analytics_events ADD COLUMN IF NOT EXISTS source TEXT`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_source_idx ON search_analytics_events (source)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_query_id_idx ON search_analytics_events (query_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_visitor_created_idx ON search_analytics_events (visitor_hash, created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_language_idx ON search_analytics_events (language)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_ab_variant_idx ON search_analytics_events (ab_variant)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS search_analytics_events_bot_flagged_idx ON search_analytics_events (bot_flagged)`);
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
