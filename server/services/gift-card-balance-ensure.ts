// Idempotent DDL for multi-front gavekort-saldo.
//
// Følger samme mønster som loyalty-ensure / quiz-starts-ensure: kjøres ved
// boot (best-effort) og lazy ved første request slik at deployede miljøer
// som ikke har kjørt `npm run db:push` ikke krasjer.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "GiftCardBalance";
let ensurePromise: Promise<void> | null = null;

export async function ensureGiftCardBalanceTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS gift_cards (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          code TEXT NOT NULL UNIQUE,
          initial_balance_ore INTEGER NOT NULL,
          current_balance_ore INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'NOK',
          status TEXT NOT NULL DEFAULT 'active',
          issued_front_id VARCHAR,
          customer_id VARCHAR,
          recipient_email TEXT,
          recipient_name TEXT,
          design_id VARCHAR,
          purchase_order_id VARCHAR,
          note TEXT,
          expires_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_cards_code_idx ON gift_cards (code)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_cards_customer_idx ON gift_cards (customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_cards_issued_front_idx ON gift_cards (issued_front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_cards_status_idx ON gift_cards (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS gift_card_transactions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          gift_card_id VARCHAR NOT NULL,
          kind TEXT NOT NULL,
          amount_ore INTEGER NOT NULL,
          balance_after_ore INTEGER NOT NULL,
          front_id VARCHAR,
          order_id VARCHAR,
          customer_id VARCHAR,
          performed_by VARCHAR,
          note TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_tx_card_idx ON gift_card_transactions (gift_card_id, created_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_tx_order_idx ON gift_card_transactions (order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_tx_front_idx ON gift_card_transactions (front_id)`);
      // Idempotency-guard: samme (kort, ordre, type) kan kun forekomme én gang.
      // Brukes for å hindre dobbelt-trekk hvis ordre-pipelinen retry-er.
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS gift_card_tx_order_kind_uq ON gift_card_transactions (gift_card_id, order_id, kind)`);

      // ALTER-migrasjoner for gradvis utrulling. ADD COLUMN
      // IF NOT EXISTS er idempotent og trygg på alle Postgres ≥ 9.6.
      await db.execute(sql`ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS front_scope TEXT NOT NULL DEFAULT 'global'`);
      await db.execute(sql`ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS front_ids TEXT[] NOT NULL DEFAULT '{}'::text[]`);
      await db.execute(sql`ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS issue_source TEXT`);
      await db.execute(sql`ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS source_id TEXT`);
      await db.execute(sql`ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS gift_cards_source_uq ON gift_cards (issue_source, source_id) WHERE issue_source IS NOT NULL AND source_id IS NOT NULL`);
      // Migrer gammel `depleted` → ny `exhausted`-status (idempotent).
      await db.execute(sql`UPDATE gift_cards SET status = 'exhausted' WHERE status = 'depleted'`);

      // Task #947 — påminnelses-events. Sporer hver utsendt utløp-påminnelse
      // med (kort, terskel, messageId) slik at Resend webhook kan oppdatere
      // åpne-status og admin kan se konvertering per terskel.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS gift_card_reminder_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          gift_card_id VARCHAR NOT NULL,
          threshold_days INTEGER NOT NULL,
          message_id TEXT,
          front_id VARCHAR,
          recipient_email TEXT,
          balance_at_send_ore INTEGER NOT NULL,
          expires_at TIMESTAMP,
          sent_at TIMESTAMP NOT NULL DEFAULT NOW(),
          delivered_at TIMESTAMP,
          opened_at TIMESTAMP,
          bounced_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_reminder_events_card_idx ON gift_card_reminder_events (gift_card_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_reminder_events_message_idx ON gift_card_reminder_events (message_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_reminder_events_front_idx ON gift_card_reminder_events (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS gift_card_reminder_events_threshold_idx ON gift_card_reminder_events (threshold_days)`);

      // Task #946 — innstillinger for utløps-påminnelser per front
      // (terskler + emne/brødtekst-templates med variabler).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS gift_card_reminder_settings (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          thresholds_days INTEGER[] NOT NULL DEFAULT '{30,7}',
          subject_template TEXT NOT NULL,
          body_html_template TEXT NOT NULL,
          body_text_template TEXT NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT true,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS gift_card_reminder_settings_front_uq ON gift_card_reminder_settings (front_id)`);

      logger.info(TAG, "gift_cards og gift_card_transactions verifisert");
    } catch (err) {
      logger.error(TAG, "ensureGiftCardBalanceTables failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
