// Task #922 — DDL bootstrap for `storefront_product_events`. Idempotent
// CREATE TABLE IF NOT EXISTS, samme mønster som `referral-tracking-
// events-ensure.ts`. Kjøres lazy fra `/tracking/event` før første skriving
// så nye fronter får tabellen uten en separat migrering.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "StorefrontProductEvents";

let ensurePromise: Promise<void> | null = null;

export async function ensureStorefrontProductEventsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS storefront_product_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          event_name TEXT NOT NULL,
          product_slug TEXT NOT NULL,
          product_id VARCHAR,
          session_id VARCHAR,
          visitor_hash TEXT,
          customer_id VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfp_events_front_idx ON storefront_product_events (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfp_events_event_idx ON storefront_product_events (event_name)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfp_events_product_idx ON storefront_product_events (product_slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS sfp_events_created_idx ON storefront_product_events (created_at)`);
      logger.info(TAG, "storefront_product_events ensured");
    } catch (err) {
      logger.error(TAG, "ensureStorefrontProductEventsTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
