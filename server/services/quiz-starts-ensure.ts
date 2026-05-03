import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "QuizStarts";

let ensurePromise: Promise<void> | null = null;

export async function ensureQuizStartsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS quiz_starts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          quiz_slug TEXT NOT NULL,
          session_token TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_starts_front_idx ON quiz_starts (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_starts_front_slug_idx ON quiz_starts (front_id, quiz_slug)`);
      logger.info(TAG, "quiz_starts ensured");
    } catch (err) {
      logger.error(TAG, "ensure failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
