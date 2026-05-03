// DDL bootstrap for `try_on_sessions`. Idempotent CREATE TABLE
// IF NOT EXISTS; samme mønster som `quiz-answers-ensure.ts` og
// `conversion-config-ensure.ts`.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "TryOnSessions";

let ensurePromise: Promise<void> | null = null;

export async function ensureTryOnSessionsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS try_on_sessions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          customer_id VARCHAR,
          product_id VARCHAR NOT NULL,
          input_image_key TEXT NOT NULL,
          output_image_key TEXT,
          color_hex TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          error_message TEXT,
          ip_hash TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          expires_at TIMESTAMP NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS try_on_sessions_front_idx ON try_on_sessions (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS try_on_sessions_front_product_idx ON try_on_sessions (front_id, product_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS try_on_sessions_expires_idx ON try_on_sessions (expires_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS try_on_sessions_ip_hash_idx ON try_on_sessions (ip_hash, created_at)`);
      logger.info(TAG, "try_on_sessions ensured");
    } catch (err) {
      logger.error(TAG, "ensureTryOnSessionsTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
