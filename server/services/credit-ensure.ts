// Task #748 — DDL bootstrap for customer_credits + winback_queue.
// Idempotent CREATE TABLE IF NOT EXISTS. Mønster lik
// `inventory-ext-ensure.ts` og `behavior-engine/ensureBehavioralTables`.
// Drizzle-skjemaet i shared/schema/admin-modules.ts er sannheten;
// dette er bare en runtime-safety net for prod-databaser som kjører
// uten interaktiv `db:push` i deploy-pipelinen.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "CreditWinback";
let ensurePromise: Promise<void> | null = null;

export async function ensureCreditAndWinbackTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS customer_credits (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          customer_id VARCHAR NOT NULL,
          amount INTEGER NOT NULL,
          kind TEXT NOT NULL,
          note TEXT,
          order_id VARCHAR,
          review_id VARCHAR,
          video_review_id VARCHAR,
          referral_id VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          expires_at TIMESTAMP
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS customer_credits_customer_idx
          ON customer_credits (customer_id, created_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS customer_credits_kind_idx
          ON customer_credits (kind)
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS winback_queue (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          subscription_id VARCHAR NOT NULL,
          customer_id VARCHAR NOT NULL,
          step INTEGER NOT NULL,
          fire_at TIMESTAMP NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          template_type TEXT NOT NULL,
          sent_at TIMESTAMP,
          failure_reason TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS winback_queue_fire_idx
          ON winback_queue (status, fire_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS winback_queue_subscription_idx
          ON winback_queue (subscription_id)
      `);
    } catch (err) {
      logger.error(TAG, "ensureCreditAndWinbackTables failed", {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  return ensurePromise;
}
