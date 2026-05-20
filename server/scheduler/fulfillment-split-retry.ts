// Task #2986 — Idempotent retry-jobb for utsatte fulfillment-splittinger.
//
// Når checkout-pipelinen møter en `FulfillmentDeferrableError` (vendor
// midlertidig deaktivert / KYC pending / payouts deaktivert) committes
// ordren og en intensjons-rad skrives i `automation_runs`:
//   kind = 'fulfillment_split_retry'
//   referenceId = order_id
//   idempotencyKey = order_id  (partial unique pr. kind sikrer dedup)
//   status = 'pending'
//   details = { code, vendorId, tenantId, attempts, lastAttemptAt }
//
// Denne jobben:
//   1. Plukker N pending-rader (FIFO på startedAt).
//   2. Kjører `createFulfillmentOrdersForOrder` på nytt.
//      - Suksess → status='completed'.
//      - Fortsatt deferrable → status='pending', attempts++, errorMessage.
//        Etter MAX_ATTEMPTS markeres raden 'failed' så drift ser den.
//      - Fatal feil → status='failed' med feilmelding.
//   3. Kjøringen er trygg å kalle hvert quick-tick (5 min) — vendor_id +
//      order_id på unique-indeksen i `vendor_fulfillment_orders` hindrer
//      dobbel-insert hvis to ticks plukker samme rad samtidig.

import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { automationRuns } from "@shared/schema";
import { logger } from "../logger";

const TAG = "FulfillmentSplitRetry";
const RUN_KIND = "fulfillment_split_retry";
const BATCH_SIZE = 25;
const MAX_ATTEMPTS = 12; // ~1 time hvis quick-tick er hvert 5. min

interface IntentDetails {
  code?: string;
  vendorId?: string;
  tenantId?: string;
  attempts?: number;
  lastAttemptAt?: string | null;
}

export async function processFulfillmentSplitRetry(): Promise<{
  picked: number;
  completed: number;
  deferred: number;
  failed: number;
}> {
  let picked = 0;
  let completed = 0;
  let deferred = 0;
  let failed = 0;

  let pending: Array<{ id: string; referenceId: string; details: unknown; frontId: string | null }>;
  try {
    pending = await db.select({
      id: automationRuns.id,
      referenceId: automationRuns.referenceId,
      details: automationRuns.details,
      frontId: automationRuns.frontId,
    }).from(automationRuns)
      .where(and(
        eq(automationRuns.kind, RUN_KIND),
        eq(automationRuns.status, "pending"),
      ))
      .orderBy(asc(automationRuns.startedAt))
      .limit(BATCH_SIZE);
  } catch (err) {
    // Tabellen / kolonnen kan mangle i en helt fersk DB før db:push har
    // kjørt. Hopp stille — neste tick prøver igjen.
    logger.warn(TAG, "lookup feilet, hopper over tick", { error: String(err) });
    return { picked, completed, deferred, failed };
  }

  if (pending.length === 0) return { picked, completed, deferred, failed };
  picked = pending.length;

  const { createFulfillmentOrdersForOrder, FulfillmentDeferrableError } =
    await import("../services/marketplace/fulfillment");

  for (const row of pending) {
    const details = (row.details ?? {}) as IntentDetails;
    const attempts = (details.attempts ?? 0) + 1;
    const tenantId = details.tenantId ?? "default";
    const orderId = row.referenceId;

    try {
      const created = await createFulfillmentOrdersForOrder({ tenantId, orderId });
      await db.update(automationRuns).set({
        status: "completed",
        finishedAt: new Date(),
        errorMessage: null,
        details: {
          ...details,
          attempts,
          lastAttemptAt: new Date().toISOString(),
          fulfillmentOrdersCreated: created.length,
        } as Record<string, unknown>,
      }).where(eq(automationRuns.id, row.id));
      completed++;
      logger.info(TAG, "deferred split completed", { orderId, attempts, created: created.length });
    } catch (err) {
      const isDeferrable = err instanceof FulfillmentDeferrableError;
      const message = err instanceof Error ? err.message : String(err);
      if (isDeferrable && attempts < MAX_ATTEMPTS) {
        await db.update(automationRuns).set({
          status: "pending",
          errorMessage: message,
          details: {
            ...details,
            code: err.code,
            vendorId: err.vendorId,
            attempts,
            lastAttemptAt: new Date().toISOString(),
          } as Record<string, unknown>,
        }).where(eq(automationRuns.id, row.id));
        deferred++;
        continue;
      }
      // Enten fatal feil eller tom for retries — markér failed så drift ser den.
      await db.update(automationRuns).set({
        status: "failed",
        finishedAt: new Date(),
        errorMessage: message,
        details: {
          ...details,
          attempts,
          lastAttemptAt: new Date().toISOString(),
          fatal: !isDeferrable,
          exhausted: isDeferrable && attempts >= MAX_ATTEMPTS,
        } as Record<string, unknown>,
      }).where(eq(automationRuns.id, row.id));
      failed++;
      logger.error(TAG, "deferred split gave up", { orderId, attempts, fatal: !isDeferrable, error: message });
    }
  }

  if (picked > 0) {
    logger.info(TAG, `tick complete picked=${picked} completed=${completed} deferred=${deferred} failed=${failed}`);
  }
  return { picked, completed, deferred, failed };
}

// Suppress unused import warning for `sql` if future-uses fall away.
void sql;
