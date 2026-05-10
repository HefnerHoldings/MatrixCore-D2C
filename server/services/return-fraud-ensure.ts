// Task #2003 (RR-1) — DDL bootstrap for retur-skjema og fraud-fundament.
// Idempotente ALTER TABLE / CREATE TABLE for å sikre at tabellene har
// nødvendige felter selv på dev-databaser hvor `drizzle-kit push` ikke
// har vært kjørt enda. Samme mønster som `refunds-ensure.ts`.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "ReturnFraudEnsure";
let ensurePromise: Promise<void> | null = null;

export async function ensureReturnFundament(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS request_type TEXT`);
      await db.execute(sql`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS customer_reason_code TEXT`);
      await db.execute(sql`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS customer_reason_text TEXT`);
      await db.execute(sql`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS auto_decision_reason JSONB`);
      await db.execute(sql`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS idempotency_key TEXT`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS withdrawal_requests_order_idempotency_uq ON withdrawal_requests (order_id, idempotency_key) WHERE idempotency_key IS NOT NULL`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS return_fraud_signals (
          id                          VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          identifier_type             TEXT NOT NULL,
          identifier_value            TEXT NOT NULL,
          returns_count_90d           INTEGER NOT NULL DEFAULT 0,
          last_withdrawal_request_id  VARCHAR,
          flagged_at                  TIMESTAMP,
          flag_reason                 TEXT,
          created_at                  TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at                  TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS return_fraud_signals_identifier_uq ON return_fraud_signals (identifier_type, identifier_value)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS return_fraud_signals_flagged_idx ON return_fraud_signals (flagged_at)`);

      logger.info(TAG, "return-fundament ensured");
    } catch (err) {
      logger.error(TAG, "ensureReturnFundament failed", { err: err instanceof Error ? err.message : String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
