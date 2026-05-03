// Task #806 — DDL bootstrap for `referral_tracking_events`. Idempotent
// CREATE TABLE IF NOT EXISTS, samme mønster som
// `quiz-answers-ensure.ts`. Vi kjører den lazy fra storefront-routen før
// første skriving, slik at en ny pilot-front får tabellen uten en
// separat migrering.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ReferralTrackingEvents";

let ensurePromise: Promise<void> | null = null;

export async function ensureReferralTrackingEventsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS referral_tracking_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          code TEXT NOT NULL,
          event_name TEXT NOT NULL,
          channel TEXT NOT NULL DEFAULT 'unknown',
          visitor_hash TEXT,
          customer_id VARCHAR,
          url TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS referral_tracking_events_front_idx ON referral_tracking_events (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS referral_tracking_events_code_idx ON referral_tracking_events (code)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS referral_tracking_events_event_idx ON referral_tracking_events (event_name)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS referral_tracking_events_created_idx ON referral_tracking_events (created_at)`);
      logger.info(TAG, "referral_tracking_events ensured");
    } catch (err) {
      logger.error(TAG, "ensureReferralTrackingEventsTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
