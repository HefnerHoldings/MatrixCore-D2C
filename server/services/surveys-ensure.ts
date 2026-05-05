// Idempotent oppretting av survey-tabellene ved oppstart.
// Følger samme mønster som ensureQuizRecommendationOffersTable.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "Surveys";
let ensurePromise: Promise<void> | null = null;

export async function ensureSurveyTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS surveys (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          slug TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          status TEXT NOT NULL DEFAULT 'draft',
          current_version_id VARCHAR,
          created_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS surveys_front_slug_uq ON surveys (front_id, slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS surveys_front_idx ON surveys (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS surveys_status_idx ON surveys (status)`);
      // Task #857 — eier-styrt admin-konfig (subjectVariants m.m.).
      await db.execute(sql`ALTER TABLE surveys ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_versions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          survey_id VARCHAR NOT NULL,
          version INTEGER NOT NULL,
          graph_json JSONB NOT NULL,
          checklist_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          published_at TIMESTAMP,
          published_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS survey_versions_survey_version_uq ON survey_versions (survey_id, version)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_versions_survey_idx ON survey_versions (survey_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_invitations (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          survey_id VARCHAR NOT NULL,
          version_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          token_id VARCHAR NOT NULL,
          customer_email TEXT,
          customer_phone TEXT,
          customer_id VARCHAR,
          status TEXT NOT NULL DEFAULT 'pending',
          state JSONB NOT NULL DEFAULT '{}'::jsonb,
          sent_at TIMESTAMP,
          opened_at TIMESTAMP,
          answered_at TIMESTAMP,
          expires_at TIMESTAMP NOT NULL,
          send_error TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS survey_invitations_token_uq ON survey_invitations (token_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_survey_idx ON survey_invitations (survey_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_status_idx ON survey_invitations (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_dispatch_idx ON survey_invitations (status, expires_at)`);
      await db.execute(sql`ALTER TABLE survey_invitations ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMP`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_reminder_idx ON survey_invitations (status, sent_at, reminder_sent_at)`);
      // Task #846 — A/B-test av invitasjons-emnefelt + Resend message-id-spor
      // for åpne-rate-rapportering.
      await db.execute(sql`ALTER TABLE survey_invitations ADD COLUMN IF NOT EXISTS subject_variant_key TEXT`);
      await db.execute(sql`ALTER TABLE survey_invitations ADD COLUMN IF NOT EXISTS message_id TEXT`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_message_idx ON survey_invitations (message_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_variant_idx ON survey_invitations (survey_id, subject_variant_key)`);
      // Task #871 — knytt invitasjon til produkt for per-SKU-aggregat.
      await db.execute(sql`ALTER TABLE survey_invitations ADD COLUMN IF NOT EXISTS product_id VARCHAR`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_invitations_product_idx ON survey_invitations (product_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_responses (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          survey_id VARCHAR NOT NULL,
          version_id VARCHAR NOT NULL,
          invitation_id VARCHAR,
          front_id VARCHAR NOT NULL,
          star_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
          free_text JSONB NOT NULL DEFAULT '{}'::jsonb,
          choices JSONB NOT NULL DEFAULT '{}'::jsonb,
          ai_sentiment TEXT,
          ai_bucket TEXT,
          completed_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_responses_survey_idx ON survey_responses (survey_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_responses_version_idx ON survey_responses (version_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_responses_invitation_idx ON survey_responses (invitation_id)`);

      // Task #867 — Audit-trail for endringer i surveys.config.subjectVariants.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_subject_variant_audit (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          survey_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          actor_id VARCHAR,
          actor_name TEXT,
          before_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          after_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          diff_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_subject_variant_audit_survey_idx ON survey_subject_variant_audit (survey_id, created_at)`);

      // Task #845 — Spørsmåls-bibliotek per produkt-kategori.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_question_library (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          category TEXT NOT NULL,
          question_type TEXT NOT NULL,
          question_text TEXT NOT NULL,
          question_options JSONB NOT NULL DEFAULT '[]'::jsonb,
          tags TEXT[] DEFAULT '{}'::text[],
          weight INTEGER NOT NULL DEFAULT 50,
          locale TEXT NOT NULL DEFAULT 'nb-NO',
          source_key TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS survey_question_library_source_uq ON survey_question_library (source_key)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_question_library_category_idx ON survey_question_library (category)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_question_library_front_idx ON survey_question_library (front_id)`);

      logger.info(TAG, "survey-tabeller sikret");
    } catch (err) {
      ensurePromise = null;
      logger.error(TAG, "ensureSurveyTables feilet", { err: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  })();
  return ensurePromise;
}
