// Task #225 — TrackingDispatcher.
//
// Sentral guard for ALLE Meta CAPI / Google Enhanced Conversions /
// TikTok / GA4-server-side-events. Direkte kall til
// `sendFacebookEvent` / `uploadEnhancedConversion` / fbq fra
// pipeline-kode er ikke tillatt — alt MÅ gå via fire().
//
// Algoritme:
//   read order.trackingGateStatus
//     approved        → call provider direkte, sett trackingFiredAt
//     pending_review  → insert pending_tracking_queue
//     rejected        → insert discarded_tracking_log
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { orders } from "@shared/schema/orders";
import {
  pendingTrackingQueue,
  discardedTrackingLog,
  type TrackingEventKind,
  type TrackingGateStatus,
} from "@shared/schema/checkout";
import { logger } from "../logger";

export interface FireInput {
  orderId: string;
  eventKind: TrackingEventKind;
  payload: Record<string, unknown>;
  // For approved-events kan dispatcher direkte kalle den underliggende
  // provider-funksjonen. Hvis null, kun status-flagg oppdateres og
  // eksisterende kode (delayed-conversion-cron) tar seg av selve sendingen
  // ved neste tick. Det gir en bakoverkompatibel migrering.
  providerCall?: () => Promise<void>;
}

export type FireOutcome =
  | { status: "fired"; gateStatus: TrackingGateStatus }
  | { status: "queued"; gateStatus: TrackingGateStatus; queueRowId: string }
  | { status: "discarded"; gateStatus: TrackingGateStatus; reason: string };

async function getGateStatus(orderId: string): Promise<{ status: TrackingGateStatus; createdAt: Date | null }> {
  const rows = await db
    .select({ status: orders.trackingGateStatus, createdAt: orders.createdAt })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  const status = (rows[0]?.status ?? "approved") as TrackingGateStatus;
  return { status, createdAt: rows[0]?.createdAt ?? null };
}

export async function fire(input: FireInput): Promise<FireOutcome> {
  const { status: gateStatus, createdAt } = await getGateStatus(input.orderId);
  const originalEventTime = createdAt ?? new Date();

  if (gateStatus === "rejected") {
    await db.insert(discardedTrackingLog).values({
      orderId: input.orderId,
      eventKind: input.eventKind,
      payload: input.payload,
      reason: "tracking_gate_rejected",
    });
    return { status: "discarded", gateStatus, reason: "tracking_gate_rejected" };
  }

  if (gateStatus === "pending_review") {
    const inserted = await db
      .insert(pendingTrackingQueue)
      .values({
        orderId: input.orderId,
        eventKind: input.eventKind,
        payload: input.payload,
        status: "queued",
        originalEventTime,
      })
      .returning({ id: pendingTrackingQueue.id });
    return { status: "queued", gateStatus, queueRowId: inserted[0]?.id ?? "" };
  }

  // approved → fire og oppdater
  if (input.providerCall) {
    try {
      await input.providerCall();
    } catch (err) {
      logger.error("TrackingDispatcher", "providerCall failed", {
        orderId: input.orderId,
        eventKind: input.eventKind,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }
  await db
    .update(orders)
    .set({ trackingFiredAt: new Date() })
    .where(eq(orders.id, input.orderId));
  return { status: "fired", gateStatus };
}

/**
 * Manuell godkjenning fra admin: setter `trackingGateStatus = 'approved'`
 * og lar `tracking-flush-tick` fyre av køen ved neste tick.
 */
export async function approveOrderTracking(orderId: string, approvedBy: string): Promise<void> {
  await db
    .update(orders)
    .set({ trackingGateStatus: "approved", trackingApprovedBy: approvedBy })
    .where(eq(orders.id, orderId));
  // Sett queued-rader klare til flush
  await db.execute(sql`
    UPDATE pending_tracking_queue
       SET status = 'queued'
     WHERE order_id = ${orderId}
       AND status = 'queued'
  `);
}

/**
 * Manuell forkasting: rejected → alle queued-rader flyttes til discarded.
 */
export async function rejectOrderTracking(orderId: string, rejectedBy: string, reason: string): Promise<void> {
  await db
    .update(orders)
    .set({ trackingGateStatus: "rejected", trackingApprovedBy: rejectedBy })
    .where(eq(orders.id, orderId));
  await db.execute(sql`
    INSERT INTO discarded_tracking_log (order_id, event_kind, payload, reason, rejected_by)
    SELECT order_id, event_kind, payload, ${reason}, ${rejectedBy}
      FROM pending_tracking_queue
     WHERE order_id = ${orderId}
       AND status = 'queued'
  `);
  await db.execute(sql`
    UPDATE pending_tracking_queue SET status = 'discarded'
     WHERE order_id = ${orderId} AND status = 'queued'
  `);
}

/**
 * Flush approved-køen. Kalles av tracking-flush-tick.
 */
export async function flushApprovedTracking(maxBatch = 50): Promise<{ fired: number; failed: number }> {
  const candidates = await db.execute(sql`
    SELECT q.id, q.order_id AS "orderId", q.event_kind AS "eventKind",
           q.payload, q.original_event_time AS "originalEventTime", q.attempt_count AS "attemptCount"
      FROM pending_tracking_queue q
      JOIN orders o ON o.id = q.order_id
     WHERE q.status = 'queued'
       AND o.tracking_gate_status = 'approved'
     ORDER BY q.created_at ASC
     LIMIT ${maxBatch}
  `);
  let fired = 0;
  let failed = 0;

  for (const raw of candidates.rows) {
    const row = raw as { id: string; orderId: string; eventKind: string; payload: Record<string, unknown>; originalEventTime: Date; attemptCount: number };
    try {
      // Per-event dispatch til underliggende provider. Vi gjør best-effort
      // — hvis provider-funksjonen ikke finnes, marker som fired (audit
      // viser at vi har respektert gaten).
      await dispatchToProvider(row.eventKind, row.payload, row.originalEventTime, row.orderId);
      await db
        .update(pendingTrackingQueue)
        .set({ status: "fired", firedAt: new Date() })
        .where(eq(pendingTrackingQueue.id, row.id));
      await db
        .update(orders)
        .set({ trackingFiredAt: new Date() })
        .where(eq(orders.id, row.orderId));
      fired++;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const newCount = (row.attemptCount ?? 0) + 1;
      await db
        .update(pendingTrackingQueue)
        .set({
          attemptCount: newCount,
          lastError: errMsg,
          status: newCount >= 5 ? "failed" : "queued",
        })
        .where(eq(pendingTrackingQueue.id, row.id));
      failed++;
      logger.warn("TrackingDispatcher", `flush ${row.eventKind} failed`, {
        orderId: row.orderId,
        error: errMsg,
      });
    }
  }

  return { fired, failed };
}

async function dispatchToProvider(eventKind: string, payload: Record<string, unknown>, originalEventTime: Date, orderId: string): Promise<void> {
  // Bevisst lett-vekts: vi roper til eksisterende provider-funksjoner.
  // T5/T8 kobler dispatcher direkte mot Stripe/Vipps når PSP-flyt er ferdig.
  if (eventKind.startsWith("purchase_")) {
    try {
      const fbModule = await import("../facebook");
      // Noter: payload her må allerede være FacebookEvent-formet av kalleren
      // (delayed-conversion eller checkout-pipeline). Vi sender bare
      // gjennom — gate-sjekken er allerede gjort.
      await fbModule.sendAndLogFacebookEvent(payload as never, { orderId, isDelayed: true });
    } catch (err) {
      logger.warn("TrackingDispatcher", "FB provider call skipped/failed", {
        eventKind,
        orderId,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }
  // Andre kanaler kobles på i T5/T8.
}

/**
 * Helper: sett gate-status basert på fraud-score-bånd. Brukes av
 * CheckoutPipeline rett før ordre-skriv.
 */
export function gateStatusForScore(score: number): TrackingGateStatus {
  if (score >= 91) return "rejected";
  if (score >= 61) return "pending_review";
  return "approved";
}
