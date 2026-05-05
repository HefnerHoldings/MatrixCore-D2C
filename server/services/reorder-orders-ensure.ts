// Task #1106 — DDL bootstrap for `orders.reorder_invitation_id`.
//
// Idempotent ADD COLUMN-mønster, lik `refunds-ensure.ts`. Kjøres lazy
// ved første kall fra reorder-tjenesten så vi ikke krever at SQL-
// migrasjonen (`migrations/0023_orders_reorder_invitation_id.sql`) har
// kjørt på dev-databaser hvor `drizzle-kit push` har vært veien så
// langt.
//
// Ensurer i tre trinn:
//   1. Legger til kolonnen `orders.reorder_invitation_id` (nullable).
//   2. Legger på FK til `reorder_invitations(id)` med ON DELETE SET NULL
//      og en støtte-index for raske oppslag.
//   3. Backfill via heuristikken det gamle admin-API-et brukte
//      (samme query som migrasjonen) — én gang. Trygg å kjøre flere
//      ganger fordi vi kun setter kolonnen hvis den er NULL.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ReorderOrdersEnsure";

let ensurePromise: Promise<void> | null = null;

export async function ensureReorderOrdersLink(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        ALTER TABLE orders
          ADD COLUMN IF NOT EXISTS reorder_invitation_id varchar
      `);
      // Task #1109 — sjekk på kolonne-FK (uansett navn) i stedet for et
      // hardkodet conname. drizzle-kit push gir constraint-en sitt eget
      // auto-navn (`orders_reorder_invitation_id_reorder_invitations_id_fk`),
      // mens den manuelle migrasjonen brukte
      // `orders_reorder_invitation_id_fkey`. Vi vil ikke at ensure-en skal
      // legge på en duplikat FK når Drizzle allerede har laget sin variant.
      await db.execute(sql`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1
              FROM pg_constraint c
              JOIN pg_attribute a
                ON a.attrelid = c.conrelid
               AND a.attnum   = ANY (c.conkey)
             WHERE c.conrelid = 'orders'::regclass
               AND c.contype  = 'f'
               AND a.attname  = 'reorder_invitation_id'
          ) THEN
            ALTER TABLE orders
              ADD CONSTRAINT orders_reorder_invitation_id_fkey
              FOREIGN KEY (reorder_invitation_id)
              REFERENCES reorder_invitations(id)
              ON DELETE SET NULL;
          END IF;
        END $$
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS orders_reorder_invitation_idx
          ON orders (reorder_invitation_id)
      `);
      // Engangs-backfill — heuristikken matcher gamle ordre uten FK.
      await db.execute(sql`
        WITH ranked AS (
          SELECT
            inv.id           AS invitation_id,
            o.id             AS order_id,
            ROW_NUMBER() OVER (
              PARTITION BY inv.id
              ORDER BY ABS(EXTRACT(EPOCH FROM (o.created_at - inv.used_at)))
            ) AS rn
          FROM reorder_invitations inv
          JOIN orders o          ON o.customer_id = inv.customer_id
                                AND o.source_kind = 'reorder'
                                AND o.reorder_invitation_id IS NULL
          JOIN order_items oi    ON oi.order_id = o.id
                                AND oi.product_id = inv.product_id
          WHERE inv.used_at IS NOT NULL
        )
        UPDATE orders o
           SET reorder_invitation_id = r.invitation_id
          FROM ranked r
         WHERE r.rn = 1
           AND o.id = r.order_id
           AND o.reorder_invitation_id IS NULL
      `);
      logger.info(TAG, "orders.reorder_invitation_id ensured + backfilled");
    } catch (err) {
      logger.error(TAG, "ensureReorderOrdersLink failed", {
        err: err instanceof Error ? err.message : String(err),
      });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
