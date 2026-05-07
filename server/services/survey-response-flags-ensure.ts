// Idempotent oppretting av tabellene for Task #875 (lest- og
// oppfølgings-status på fritekst-kommentarer). Kjøres lazy ved første
// kall — samme mønster som `survey-offers-ensure.ts`.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "SurveyResponseFlags";
let ensurePromise: Promise<void> | null = null;

export async function ensureSurveyResponseFlagTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_response_flags (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          response_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          status TEXT NOT NULL,
          actor_id VARCHAR,
          actor_name TEXT,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS survey_response_flags_response_uq ON survey_response_flags (response_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_response_flags_front_idx ON survey_response_flags (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_response_flags_status_idx ON survey_response_flags (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_response_flag_audit (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          response_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          actor_id VARCHAR,
          actor_name TEXT,
          action TEXT NOT NULL,
          status TEXT,
          previous_status TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_response_flag_audit_response_idx ON survey_response_flag_audit (response_id, created_at)`);

      logger.info(TAG, "survey-response-flag-tabeller sikret");
    } catch (err) {
      ensurePromise = null;
      logger.error(TAG, "ensureSurveyResponseFlagTables feilet", { err: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  })();
  return ensurePromise;
}
