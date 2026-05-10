// Task #2014 (SS-4) — Idempotent ALTER for attribusjons-felter på `orders`.
//
// `orders.attribution_source` (TEXT) + `orders.attribution_meta` (JSONB)
// holdes UTENFOR Drizzle-skjemaet (samme mønster som
// `composite_fraud_score`/`signature_match_ids`) fordi `db:push`
// historisk har slitt med å tildele JSONB-defaults og fordi feltene
// brukes utelukkende av attribusjons-jobben — produksjons-skrivestien
// (`createOrder`) rører dem aldri.
//
// Kalles én gang fra `processSearchAttribution` ved hver kjøring.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "OrdersSearchAttributionEnsure";

let ensurePromise: Promise<void> | null = null;

export async function ensureOrdersSearchAttributionColumns(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS attribution_source TEXT`);
      await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS attribution_meta JSONB`);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS orders_attribution_source_idx ON orders (attribution_source)`,
      );
    } catch (err) {
      logger.error(TAG, "ensureOrdersSearchAttributionColumns failed", {
        err: err instanceof Error ? err.message : String(err),
      });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
