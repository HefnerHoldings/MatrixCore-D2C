// Task #2007 (RR-5) — Idempotent kolonne-tilegg for bytte-flyt på
// withdrawal_requests. Drizzle-schema er sannhetskilden, men vi
// kjører eksplisitt ALTER så `db:push` ikke trengs ved hot-deploy.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ReturnExchangeEnsure";
let ensured = false;

export async function ensureReturnExchangeColumns(): Promise<void> {
  if (ensured) return;
  try {
    await db.execute(sql`
      ALTER TABLE withdrawal_requests
        ADD COLUMN IF NOT EXISTS exchange_requested_variant_id varchar,
        ADD COLUMN IF NOT EXISTS exchange_order_id varchar
    `);
    ensured = true;
  } catch (err) {
    logger.warn(TAG, "kunne ikke kjøre ensure", { err: String(err) });
  }
}
