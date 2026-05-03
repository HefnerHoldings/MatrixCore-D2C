import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "QuizRecOffers";

let ensurePromise: Promise<void> | null = null;

export async function ensureQuizRecommendationOffersTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS quiz_recommendation_offers (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          answer_id VARCHAR NOT NULL,
          quiz_slug TEXT NOT NULL,
          product_slug TEXT NOT NULL,
          discount_code_id VARCHAR NOT NULL,
          discount_code TEXT NOT NULL,
          discount_kind TEXT NOT NULL,
          discount_value INTEGER NOT NULL,
          customer_email TEXT,
          marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
          email_status TEXT NOT NULL DEFAULT 'queued',
          email_error TEXT,
          sent_email_at TIMESTAMP,
          reminder_sent_at TIMESTAMP,
          reminder_email_status TEXT,
          reminder_email_error TEXT,
          redeemed_order_id VARCHAR,
          redeemed_at TIMESTAMP,
          expires_at TIMESTAMP NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS marketing_consent BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS variant_key TEXT`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_rec_offers_variant_idx ON quiz_recommendation_offers (quiz_slug, variant_key)`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS customer_phone TEXT`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS sms_status TEXT`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS sms_error TEXT`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS sms_sent_at TIMESTAMP`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS reminder_sms_status TEXT`);
      await db.execute(sql`ALTER TABLE quiz_recommendation_offers ADD COLUMN IF NOT EXISTS reminder_sms_error TEXT`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_rec_offers_front_idx ON quiz_recommendation_offers (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_rec_offers_code_idx ON quiz_recommendation_offers (discount_code)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_rec_offers_reminder_idx ON quiz_recommendation_offers (reminder_sent_at, expires_at)`);
      logger.info(TAG, "quiz_recommendation_offers ensured");
    } catch (err) {
      logger.error(TAG, "ensure failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
