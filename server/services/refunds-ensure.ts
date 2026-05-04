// Task #739 — DDL bootstrap for refunds/RMA-tabellene.
//
// Idempotent CREATE TABLE IF NOT EXISTS-mønster, lik
// `inventory-ext-ensure.ts` og `surveys-ensure.ts`. Kjøres lazy ved
// første kall fra admin-rutene så vi ikke krever at SQL-migrasjonen
// (`migrations/0022_refunds_rma.sql`) har kjørt på dev-databaser hvor
// `drizzle-kit push` har vært veien så langt.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "RefundsEnsure";

let ensurePromise: Promise<void> | null = null;

export async function ensureRefundsTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS refunds (
          id                     VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id               VARCHAR NOT NULL,
          front_id               VARCHAR,
          customer_id            VARCHAR,
          type                   TEXT NOT NULL DEFAULT 'full',
          amount_ore             INTEGER NOT NULL DEFAULT 0,
          currency               TEXT NOT NULL DEFAULT 'NOK',
          reason                 TEXT NOT NULL DEFAULT 'other',
          reason_text            TEXT,
          status                 TEXT NOT NULL DEFAULT 'open',
          created_by             TEXT,
          approved_by            TEXT,
          approved_at            TIMESTAMP,
          rejected_at            TIMESTAMP,
          rejection_reason       TEXT,
          received_at            TIMESTAMP,
          restocked              BOOLEAN NOT NULL DEFAULT FALSE,
          psp_refund_reference   TEXT,
          psp_refunded_at        TIMESTAMP,
          admin_note             TEXT,
          created_at             TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at             TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refunds_order_idx ON refunds (order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refunds_status_idx ON refunds (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refunds_reason_idx ON refunds (reason)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refunds_front_idx ON refunds (front_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refunds_customer_idx ON refunds (customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refunds_created_idx ON refunds (created_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS refund_line_items (
          id                   VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          refund_id            VARCHAR NOT NULL,
          order_item_id        VARCHAR NOT NULL,
          sku                  TEXT,
          product_name         TEXT NOT NULL,
          quantity             INTEGER NOT NULL DEFAULT 1,
          unit_price_ore       INTEGER NOT NULL DEFAULT 0,
          line_amount_ore      INTEGER NOT NULL DEFAULT 0,
          warehouse_id         VARCHAR,
          stock_adjustment_id  VARCHAR,
          created_at           TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refund_line_items_refund_idx ON refund_line_items (refund_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refund_line_items_order_item_idx ON refund_line_items (order_item_id)`);

      logger.info(TAG, "refunds tables ensured");
    } catch (err) {
      logger.error(TAG, "ensureRefundsTables failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
