// DDL bootstrap for `quiz_answers` (Task #772). Idempotent
// CREATE TABLE IF NOT EXISTS, samme mønster som
// `conversion-config-ensure.ts`. Lagrer ett quiz-løp per rad —
// `answers` er JSONB med {questionId, value}-entries.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "QuizAnswers";

let ensurePromise: Promise<void> | null = null;

export async function ensureQuizAnswersTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS quiz_answers (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          quiz_slug TEXT NOT NULL,
          customer_id VARCHAR,
          session_token TEXT,
          answers JSONB NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_answers_front_idx ON quiz_answers (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_answers_front_slug_idx ON quiz_answers (front_id, quiz_slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS quiz_answers_customer_idx ON quiz_answers (customer_id)`);
      logger.info(TAG, "quiz_answers ensured");
    } catch (err) {
      logger.error(TAG, "ensureQuizAnswersTable failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
