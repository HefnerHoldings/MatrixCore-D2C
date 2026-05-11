// Task #1966 — Post-commit-emit av rabatt-innløsning.
//
// Kalles fra checkout-pipeline ETTER at ordre-tx-en har committet,
// slik at en feil i webhook-utsendingen ALDRI kan ruller tilbake
// ordren. Skriver i tillegg en audit-rad så driftsteam ser
// dispatch-historikk i admin-panelet.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import {
  dispatchPlatformEvent,
  type DiscountCodeRedeemedPayload,
} from "./connectors/platform-event-bus";

export async function emitDiscountCodeRedeemed(
  payload: DiscountCodeRedeemedPayload,
): Promise<void> {
  try {
    // Idempotent audit-tabell — skrives én rad pr. (orderId, code).
    await db.execute(sql`CREATE TABLE IF NOT EXISTS discount_redemption_dispatch_log (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      discount_code_id VARCHAR NOT NULL,
      code TEXT NOT NULL,
      order_id VARCHAR NOT NULL,
      amount_ore INTEGER NOT NULL DEFAULT 0,
      front_id VARCHAR,
      occurred_at TIMESTAMP NOT NULL DEFAULT NOW(),
      dispatched_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS discount_redemption_dispatch_log_uidx
      ON discount_redemption_dispatch_log (discount_code_id, order_id)`);
    await db.execute(sql`
      INSERT INTO discount_redemption_dispatch_log
        (discount_code_id, code, order_id, amount_ore, front_id, occurred_at)
      VALUES
        (${payload.discountCodeId}, ${payload.code}, ${payload.orderId},
         ${payload.amountOre}, ${payload.frontId}, ${payload.occurredAt})
      ON CONFLICT (discount_code_id, order_id) DO NOTHING
    `);
  } catch (err) {
    logger.warn("DiscountRedemption", "Audit-skriv feilet (dispatch fortsetter)", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  await dispatchPlatformEvent("discount_code_redeemed", payload);
}
