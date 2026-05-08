// Task #1514 — DDL bootstrap for `storefront_article_events`. Idempotent
// CREATE TABLE IF NOT EXISTS, samme mønster som
// `storefront-product-events-ensure.ts`. Kjøres lazy fra `/tracking/event`
// før første skriving så nye fronter får tabellen uten en separat
// migrering.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "StorefrontArticleEvents";

let ensurePromise: Promise<void> | null = null;

export async function ensureStorefrontArticleEventsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS storefront_article_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          event_name TEXT NOT NULL,
          article_slug TEXT NOT NULL,
          session_id VARCHAR,
          visitor_hash TEXT,
          customer_id VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfa_events_front_idx ON storefront_article_events (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfa_events_event_idx ON storefront_article_events (event_name)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfa_events_article_idx ON storefront_article_events (article_slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfa_events_created_idx ON storefront_article_events (created_at)`);
      logger.info(TAG, "storefront_article_events ensured");
    } catch (err) {
      logger.error(TAG, "ensureStorefrontArticleEventsTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
