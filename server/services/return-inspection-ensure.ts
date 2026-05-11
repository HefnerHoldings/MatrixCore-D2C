// Task #2005 (RR-3) — Idempotent DDL for return_inspection,
// return_policies og refund_idempotency_keys. Samme mønster som
// refunds-ensure.ts og return-fraud-ensure.ts.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ReturnInspectionEnsure";
let ensurePromise: Promise<void> | null = null;

export async function ensureReturnInspectionTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS return_inspection (
          id                              VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          withdrawal_request_id           VARCHAR NOT NULL,
          order_id                        VARCHAR NOT NULL,
          condition_code                  TEXT NOT NULL,
          inspector_id                    TEXT,
          photos                          JSONB NOT NULL DEFAULT '[]'::jsonb,
          notes                           TEXT,
          restocking_fee_ore              INTEGER NOT NULL DEFAULT 0,
          calculated_refund_ore           INTEGER NOT NULL DEFAULT 0,
          return_shipping_deduction_ore   INTEGER NOT NULL DEFAULT 0,
          status                          TEXT NOT NULL DEFAULT 'received_inspecting',
          inspected_at                    TIMESTAMP,
          dispute_thread_id               VARCHAR,
          policy_snapshot                 JSONB DEFAULT '{}'::jsonb,
          created_at                      TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at                      TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS return_inspection_request_uq ON return_inspection (withdrawal_request_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS return_inspection_order_idx ON return_inspection (order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS return_inspection_status_idx ON return_inspection (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS return_policies (
          id                  VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          condition_code      TEXT NOT NULL,
          product_category    TEXT,
          restocking_fee_pct  INTEGER NOT NULL DEFAULT 0,
          refund_pct          INTEGER NOT NULL DEFAULT 100,
          active              BOOLEAN NOT NULL DEFAULT TRUE,
          updated_by          TEXT,
          updated_at          TIMESTAMP NOT NULL DEFAULT NOW(),
          created_at          TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS return_policies_condition_category_uq ON return_policies (condition_code, COALESCE(product_category, '__default__'))`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS return_policies_condition_idx ON return_policies (condition_code)`);

      // Seed defaults — én default-rad per conditionCode hvis ikke finnes.
      // as_new = 0% fee / 100% refund; used = 30% fee / 100%; damaged =
      // 0% fee / 0% refund (eskaleres som tvist); incomplete = 100% fee.
      await db.execute(sql`
        INSERT INTO return_policies (condition_code, product_category, restocking_fee_pct, refund_pct, active, updated_by)
        SELECT 'as_new', NULL, 0, 100, TRUE, 'system'
        WHERE NOT EXISTS (SELECT 1 FROM return_policies WHERE condition_code = 'as_new' AND product_category IS NULL)
      `);
      await db.execute(sql`
        INSERT INTO return_policies (condition_code, product_category, restocking_fee_pct, refund_pct, active, updated_by)
        SELECT 'used', NULL, 30, 100, TRUE, 'system'
        WHERE NOT EXISTS (SELECT 1 FROM return_policies WHERE condition_code = 'used' AND product_category IS NULL)
      `);
      await db.execute(sql`
        INSERT INTO return_policies (condition_code, product_category, restocking_fee_pct, refund_pct, active, updated_by)
        SELECT 'damaged', NULL, 0, 0, TRUE, 'system'
        WHERE NOT EXISTS (SELECT 1 FROM return_policies WHERE condition_code = 'damaged' AND product_category IS NULL)
      `);
      await db.execute(sql`
        INSERT INTO return_policies (condition_code, product_category, restocking_fee_pct, refund_pct, active, updated_by)
        SELECT 'incomplete', NULL, 100, 0, TRUE, 'system'
        WHERE NOT EXISTS (SELECT 1 FROM return_policies WHERE condition_code = 'incomplete' AND product_category IS NULL)
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS refund_idempotency_keys (
          id                VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          idempotency_key   TEXT NOT NULL,
          endpoint          TEXT NOT NULL,
          request_hash      TEXT NOT NULL,
          response_status   INTEGER NOT NULL,
          response_body     JSONB NOT NULL,
          created_by        TEXT,
          created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
          expires_at        TIMESTAMP NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS refund_idempotency_keys_uq ON refund_idempotency_keys (idempotency_key, endpoint)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS refund_idempotency_keys_expires_idx ON refund_idempotency_keys (expires_at)`);

      logger.info(TAG, "return-inspection tables ensured");
    } catch (err) {
      logger.error(TAG, "ensureReturnInspectionTables failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
