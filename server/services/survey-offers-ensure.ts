// Idempotent oppretting av tabellene for Tilbake-komme-flyt.
// Kjøres lazy ved første kall; mønster speiler `surveys-ensure.ts`.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "SurveyOffers";
let ensurePromise: Promise<void> | null = null;

export async function ensureSurveyOfferTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_open_offers (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          response_id VARCHAR NOT NULL,
          survey_id VARCHAR NOT NULL,
          version_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          invitation_id VARCHAR,
          customer_id VARCHAR,
          customer_email TEXT,
          customer_phone TEXT,
          offer_type TEXT NOT NULL,
          reward_ore INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'open',
          token_id VARCHAR NOT NULL,
          expires_at TIMESTAMP NOT NULL,
          submitted_at TIMESTAMP,
          cancelled_at TIMESTAMP,
          reminders_sent JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS survey_open_offers_token_uq ON survey_open_offers (token_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_open_offers_status_idx ON survey_open_offers (status, expires_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_open_offers_customer_idx ON survey_open_offers (customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_open_offers_email_idx ON survey_open_offers (customer_email)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_open_offers_response_idx ON survey_open_offers (response_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_ugc_submissions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          offer_id VARCHAR NOT NULL,
          kind TEXT NOT NULL,
          object_path TEXT NOT NULL,
          mime_type TEXT,
          file_size_bytes INTEGER,
          consent_text BOOLEAN NOT NULL DEFAULT FALSE,
          ai_prescreen_score INTEGER,
          ai_prescreen_label TEXT,
          ai_prescreen_notes JSONB,
          moderation_status TEXT NOT NULL DEFAULT 'pending',
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`ALTER TABLE survey_ugc_submissions ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'pending'`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_ugc_submissions_offer_idx ON survey_ugc_submissions (offer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_ugc_submissions_moderation_idx ON survey_ugc_submissions (moderation_status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_interview_intents (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          offer_id VARCHAR NOT NULL,
          preferred_channel TEXT,
          availability TEXT,
          notes TEXT,
          status TEXT NOT NULL DEFAULT 'new',
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_interview_intents_offer_idx ON survey_interview_intents (offer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_interview_intents_status_idx ON survey_interview_intents (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_approval_queue (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          offer_id VARCHAR NOT NULL,
          front_id VARCHAR NOT NULL,
          kind TEXT NOT NULL,
          subject_id VARCHAR NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          check_quality BOOLEAN NOT NULL DEFAULT FALSE,
          check_representable BOOLEAN NOT NULL DEFAULT FALSE,
          check_relevant BOOLEAN NOT NULL DEFAULT FALSE,
          rejection_reason TEXT,
          issued_gift_card_id VARCHAR,
          sla_due_at TIMESTAMP NOT NULL,
          decided_at TIMESTAMP,
          decided_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      // offer_id ble nullable i Task #845 for å støtte `support_followup`-kø-oppføringer
      // som lever utenfor UGC/intervju-tilbudene.
      await db.execute(sql`ALTER TABLE survey_approval_queue ALTER COLUMN offer_id DROP NOT NULL`);
      // Task #1388: SLA-mail-engasjement og eskalering. Resend-webhooken
      // skriver første åpning/klikk + auto-tildeler første klikker som
      // assignee; eskaleringsjobben setter escalated_at når SMS-fallback
      // er sendt. Idempotent ADD COLUMN IF NOT EXISTS for eksisterende DBer.
      await db.execute(sql`ALTER TABLE survey_approval_queue ADD COLUMN IF NOT EXISTS first_opened_at TIMESTAMP`);
      await db.execute(sql`ALTER TABLE survey_approval_queue ADD COLUMN IF NOT EXISTS first_opened_by TEXT`);
      await db.execute(sql`ALTER TABLE survey_approval_queue ADD COLUMN IF NOT EXISTS first_clicked_at TIMESTAMP`);
      await db.execute(sql`ALTER TABLE survey_approval_queue ADD COLUMN IF NOT EXISTS first_clicked_by TEXT`);
      await db.execute(sql`ALTER TABLE survey_approval_queue ADD COLUMN IF NOT EXISTS assignee TEXT`);
      await db.execute(sql`ALTER TABLE survey_approval_queue ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMP`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS survey_approval_queue_subject_uq ON survey_approval_queue (kind, subject_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_approval_queue_status_idx ON survey_approval_queue (status, sla_due_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_approval_queue_front_idx ON survey_approval_queue (front_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_approval_audit (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          queue_id VARCHAR NOT NULL,
          actor_id VARCHAR,
          actor_name TEXT,
          action TEXT NOT NULL,
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_approval_audit_queue_idx ON survey_approval_audit (queue_id, created_at)`);

      // Task #997 — atomic idempotency-claim for /reply. (queue_id, idempotency_key)
      // er PRIMARY KEY slik at to konkurrente INSERTs aldri kan begge lykkes —
      // vinneren får RETURNING-raden, taperen blir deduplisert.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS survey_reply_idempotency (
          queue_id VARCHAR NOT NULL,
          idempotency_key VARCHAR NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          PRIMARY KEY (queue_id, idempotency_key)
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS survey_reply_idempotency_queue_time_idx ON survey_reply_idempotency (queue_id, created_at)`);

      logger.info(TAG, "survey-offer-tabeller sikret");
    } catch (err) {
      ensurePromise = null;
      logger.error(TAG, "ensureSurveyOfferTables feilet", { err: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  })();
  return ensurePromise;
}
