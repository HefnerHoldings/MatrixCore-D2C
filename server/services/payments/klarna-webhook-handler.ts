// Task #229 (T8) — Klarna webhook event-handler.
//
// Klarna sender push-notifications uten signatur — vi sjekker en
// shared bearer-token i `Authorization`-headeren via adapteren. Push-meldingen
// inneholder bare `order_id`; vi henter ordren fra Klarna for å få
// faktisk status. Idempotens skjer på `payment_events.providerEventId`
// (== `${order_id}:${status_change_timestamp}`).

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments, type Payment } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { orders } from "@shared/schema/orders";
import { issueInvoice, markInvoicePaid, creditInvoice } from "../billing/invoice-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mapKlarnaStatus, KlarnaAdapter } from "./klarna-adapter";
import { logger } from "../../logger";

const TAG = "KlarnaWebhookHandler";

export type HandleResult =
  | { ok: true; deduped: boolean; eventType: string }
  | { ok: false; error: string };

interface KlarnaPushBody {
  order_id?: string;
  event_type?: string;
  eventId?: string;
  timestamp?: string;
  _orderId?: string;
}

export async function handleKlarnaEvent(
  event: { eventId: string; eventType: string; data: unknown },
  frontId: string | null,
  adapter: KlarnaAdapter,
): Promise<HandleResult> {
  const body = (event.data as KlarnaPushBody) ?? {};
  const orderId = body.order_id ?? body._orderId ?? null;
  const eventType = event.eventType || "klarna.order.push";

  // 1) Idempotency-check + audit-log
  try {
    await db.insert(paymentEvents).values({
      frontId,
      paymentMethodCode: "klarna",
      eventType,
      providerEventId: event.eventId,
      reference: orderId,
      rawPayload: body as unknown as Record<string, unknown>,
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      logger.info(TAG, `dedup ${event.eventId} (${eventType})`);
      return { ok: true, deduped: true, eventType };
    }
    throw err;
  }

  if (!orderId) {
    logger.info(TAG, `push uten order_id (${eventType})`);
    return { ok: true, deduped: false, eventType };
  }

  try {
    const klarnaOrder = await adapter.fetchOrder(orderId);
    if (!klarnaOrder) {
      logger.info(TAG, `order ${orderId} ikke funnet i Klarna`);
      return { ok: true, deduped: false, eventType };
    }
    await reconcilePayment(orderId, klarnaOrder, frontId);
    return { ok: true, deduped: false, eventType };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `handler failed ${eventType}`, { id: event.eventId, error: msg });
    return { ok: false, error: msg };
  }
}

async function findPayment(orderId: string): Promise<Payment | null> {
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, "klarna"), eq(payments.providerPaymentIntentId, orderId)),
  ).limit(1);
  return rows[0] ?? null;
}

async function reconcilePayment(
  klarnaOrderId: string,
  klarnaOrder: { status?: string; captured_amount?: number; refunded_amount?: number; fraud_status?: string },
  frontId: string | null,
): Promise<void> {
  const payment = await findPayment(klarnaOrderId);
  if (!payment) {
    logger.info(TAG, `ingen lokal payment for klarna ${klarnaOrderId}`);
    return;
  }
  // Klarna fraud-status: ACCEPTED → fortsett, REJECTED → failed,
  // PENDING → vent på neste push.
  const fraud = (klarnaOrder.fraud_status ?? "").toUpperCase();
  if (fraud === "REJECTED") {
    await db.update(payments).set({
      status: "failed",
      failureCode: "klarna_fraud_rejected",
      failureMessage: "Klarna avviste pga. svindelvurdering",
      updatedAt: new Date(),
    }).where(eq(payments.id, payment.id));
    if (payment.orderId) {
      await db.update(orders).set({ paymentStatus: "psp_failed" }).where(eq(orders.id, payment.orderId));
    }
    return;
  }
  if (fraud === "PENDING") {
    return;
  }

  let newStatus = mapKlarnaStatus(klarnaOrder.status);
  const captured = Number(klarnaOrder.captured_amount ?? 0);
  const refunded = Number(klarnaOrder.refunded_amount ?? 0);
  // Klarna lar `status` stå som CAPTURED selv etter refusjon — vi overstyrer
  // her slik at intern bokføring (creditInvoice + paymentStatus) trigges.
  // Sammenlign mot total `amount` i vår payments-rad. Tilstanden går aldri
  // tilbake fra succeeded når en refusjon kommer inn.
  if (refunded > 0) {
    const total = Number(payment.amount);
    newStatus = total > 0 && refunded >= total ? "refunded" : "partially_refunded";
  }

  await db.update(payments).set({
    status: newStatus,
    refundedAmount: refunded,
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));

  if (newStatus === "succeeded" && payment.orderId) {
    await db.update(orders).set({
      paymentStatus: "paid",
      status: sql`CASE WHEN ${orders.status} IN ('pending', 'awaiting_payment') THEN 'paid' ELSE ${orders.status} END`,
    }).where(eq(orders.id, payment.orderId));

    if (payment.invoiceId) {
      try { await markInvoicePaid(payment.invoiceId, captured || Number(payment.amount), `klarna:${klarnaOrderId}`); }
      catch (err: unknown) { logger.error(TAG, `markInvoicePaid feilet`, { invoiceId: payment.invoiceId, error: String(err) }); }
    } else {
      const [order] = await db.select({
        id: orders.id, deliveryMethod: orders.deliveryMethod,
      }).from(orders).where(eq(orders.id, payment.orderId)).limit(1);
      if (order && (order.deliveryMethod ?? "portal_only") !== "email") {
        try {
          const issued = await issueInvoice(order.id);
          await db.update(payments).set({ invoiceId: issued.invoice.id, updatedAt: new Date() })
            .where(eq(payments.id, payment.id));
          await markInvoicePaid(issued.invoice.id, captured || Number(payment.amount), `klarna:${klarnaOrderId}`);
        } catch (err: unknown) {
          logger.error(TAG, `issueInvoice feilet`, { orderId: order.id, error: String(err) });
        }
      }
    }

    for (const eventKind of ["purchase_pixel", "purchase_capi"] as const) {
      try {
        await fireTracking({
          orderId: payment.orderId,
          eventKind,
          payload: {
            orderId: payment.orderId,
            amount: Number(payment.amount),
            currency: payment.currency,
            provider: "klarna",
            paymentIntentId: klarnaOrderId,
          },
        });
      } catch (err: unknown) {
        logger.error(TAG, `tracking-dispatcher feilet`, { orderId: payment.orderId, eventKind, error: String(err) });
      }
    }
  }

  if ((newStatus === "refunded" || newStatus === "partially_refunded") && payment.orderId) {
    await db.update(orders).set({
      paymentStatus: newStatus,
    }).where(eq(orders.id, payment.orderId));
    if (newStatus === "refunded" && payment.invoiceId) {
      try { await creditInvoice(payment.invoiceId, `Klarna full refund ${klarnaOrderId}`); }
      catch (err: unknown) { logger.error(TAG, `creditInvoice feilet`, { invoiceId: payment.invoiceId, error: String(err) }); }
    }
  }
}
