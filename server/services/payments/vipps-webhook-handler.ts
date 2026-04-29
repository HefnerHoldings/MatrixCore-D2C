// Task #229 (T8) — Vipps webhook event-handler.
//
// Idempotent på `event.id` via UNIQUE-constraint på
// `payment_events.providerEventId`. Dispatcher-pattern: hver event-type
// har en isolert handler. Tracking + bokføring fyrer for "captured"-events
// likt som Stripe sin handler.

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments, type Payment } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { orders } from "@shared/schema/orders";
import { issueInvoice, markInvoicePaid, creditInvoice } from "../billing/invoice-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mapVippsState } from "./vipps-adapter";
import { logger } from "../../logger";

const TAG = "VippsWebhookHandler";

export type HandleResult =
  | { ok: true; deduped: boolean; eventType: string }
  | { ok: false; error: string };

interface VippsEvent {
  id?: string;
  eventId?: string;
  idempotencyKey?: string;     // Vipps' kanoniske retry-id (ePayment v1 + Recurring v3)
  type?: string;
  eventType?: string;
  name?: string;               // ePayment v1: state-navn (CAPTURED, REFUNDED, …)
                               // Recurring v3: event-type (RECURRING.CHARGE.CAPTURED.V1, …)
  reference?: string;          // ePayment reference
  pspReference?: string;
  agreementId?: string;        // Recurring
  chargeId?: string;
  amount?: { value?: number; currency?: string } | number;
  state?: string;
  status?: string;
  timestamp?: string;
  success?: boolean;
}

function pickEventType(e: VippsEvent): string {
  // Vipps ePayment v1 sender state-navn i `name` (f.eks. "CAPTURED"). Lower-
  // case slik at vår eksisterende `includes("captured")`-dispatcher matcher.
  // Vipps Recurring v3 bruker `name` for full event-type ("RECURRING.CHARGE.
  // CAPTURED.V1"), som også matcher etter lower-casing.
  return (e.eventType ?? e.type ?? e.name ?? "vipps.unknown").toLowerCase();
}

function pickReference(e: VippsEvent): string | null {
  return e.reference ?? e.chargeId ?? e.pspReference ?? null;
}

function pickAmount(e: VippsEvent): number | null {
  if (typeof e.amount === "number") return e.amount;
  if (e.amount && typeof e.amount === "object" && typeof e.amount.value === "number") return e.amount.value;
  return null;
}

export async function handleVippsEvent(
  event: VippsEvent & { id?: string },
  frontId: string | null,
): Promise<HandleResult> {
  // `idempotencyKey` er Vipps' kanoniske retry-id og skal foretrekkes som
  // dedupe-key. Først deretter faller vi tilbake på `id`/`eventId`. Aller
  // sist syntetiserer vi en stabil id (uten Date.now() — det skal aldri
  // være med, siden retries da ville fått ulik id og brutt idempotensen;
  // bruker `event.timestamp` hvis den finnes, ellers en konstant slik at
  // bare ÉN slik "ukjent" event kan logges per (reference, type)).
  const eventId = event.idempotencyKey
    ?? event.id
    ?? event.eventId
    ?? `${pickReference(event) ?? "unknown"}:${pickEventType(event)}:${event.timestamp ?? "no-ts"}`;
  const eventType = pickEventType(event);

  // 1) Idempotency-check + audit-log insert
  try {
    await db.insert(paymentEvents).values({
      frontId,
      paymentMethodCode: "vipps",
      eventType,
      providerEventId: eventId,
      reference: pickReference(event),
      rawPayload: event as unknown as Record<string, unknown>,
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      logger.info(TAG, `dedup ${eventId} (${eventType})`);
      return { ok: true, deduped: true, eventType };
    }
    throw err;
  }

  // 2) Dispatch
  try {
    if (eventType.includes("captured") || eventType.includes("authorized.v1") || eventType === "recurring.charge.captured.v1") {
      await onPaymentCaptured(event);
    } else if (eventType.includes("refunded")) {
      await onPaymentRefunded(event);
    } else if (eventType.includes("aborted") || eventType.includes("cancelled") || eventType.includes("expired") || eventType.includes("terminated")) {
      await onPaymentCancelled(event);
    } else if (eventType.includes("failed") || (eventType.includes("recurring.charge") && event.success === false)) {
      await onPaymentFailed(event);
    } else if (eventType.includes("agreement")) {
      await onAgreementUpdated(event);
    } else {
      logger.info(TAG, `unhandled ${eventType} (id=${eventId})`);
    }
    return { ok: true, deduped: false, eventType };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `handler failed ${eventType}`, { id: eventId, error: msg });
    return { ok: false, error: msg };
  }
}

async function findPayment(reference: string): Promise<Payment | null> {
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, "vipps"), eq(payments.providerPaymentIntentId, reference)),
  ).limit(1);
  return rows[0] ?? null;
}

async function onPaymentCaptured(event: VippsEvent): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  if (!payment) {
    logger.info(TAG, `captured for ukjent reference ${reference}`);
    return;
  }
  await db.update(payments).set({
    status: "succeeded",
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));

  if (!payment.orderId) return;

  await db.update(orders).set({
    paymentStatus: "paid",
    status: sql`CASE WHEN ${orders.status} IN ('pending', 'awaiting_payment') THEN 'paid' ELSE ${orders.status} END`,
  }).where(eq(orders.id, payment.orderId));

  if (payment.invoiceId) {
    try {
      await markInvoicePaid(payment.invoiceId, Number(payment.amount), `vipps:${reference}`);
    } catch (err: unknown) {
      logger.error(TAG, `markInvoicePaid feilet`, { invoiceId: payment.invoiceId, error: String(err) });
    }
  } else {
    const [order] = await db.select({
      id: orders.id, deliveryMethod: orders.deliveryMethod, frontId: orders.frontId,
    }).from(orders).where(eq(orders.id, payment.orderId)).limit(1);
    if (order && (order.deliveryMethod ?? "portal_only") !== "email") {
      try {
        const issued = await issueInvoice(order.id);
        await db.update(payments).set({ invoiceId: issued.invoice.id, updatedAt: new Date() })
          .where(eq(payments.id, payment.id));
        await markInvoicePaid(issued.invoice.id, Number(payment.amount), `vipps:${reference}`);
      } catch (err: unknown) {
        logger.error(TAG, `issueInvoice feilet`, { orderId: order.id, error: String(err) });
      }
    }
  }

  // Tracking — alltid via dispatcher (T4-firewall)
  for (const eventKind of ["purchase_pixel", "purchase_capi"] as const) {
    try {
      await fireTracking({
        orderId: payment.orderId,
        eventKind,
        payload: {
          orderId: payment.orderId,
          amount: Number(payment.amount),
          currency: payment.currency,
          provider: "vipps",
          paymentIntentId: reference,
        },
      });
    } catch (err: unknown) {
      logger.error(TAG, `tracking-dispatcher feilet`, { orderId: payment.orderId, eventKind, error: String(err) });
    }
  }
}

async function onPaymentFailed(event: VippsEvent): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  if (!payment) return;
  await db.update(payments).set({
    status: "failed",
    failureCode: event.state ?? event.status ?? "vipps_failed",
    failureMessage: pickEventType(event),
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));
  if (payment.orderId) {
    await db.update(orders).set({ paymentStatus: "psp_failed" }).where(eq(orders.id, payment.orderId));
  }
}

async function onPaymentCancelled(event: VippsEvent): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  if (!payment) return;
  await db.update(payments).set({
    status: "cancelled",
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));
}

async function onPaymentRefunded(event: VippsEvent): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  if (!payment) return;
  const refundAmount = pickAmount(event) ?? 0;
  // Vipps sender beløpet for THIS refund-event; akkumulér selv.
  const newRefunded = Math.min(Number(payment.refundedAmount) + refundAmount, Number(payment.amount));
  const isFull = newRefunded >= Number(payment.amount);
  await db.update(payments).set({
    refundedAmount: newRefunded,
    status: isFull ? "refunded" : "partially_refunded",
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));

  if (payment.orderId) {
    await db.update(orders).set({
      paymentStatus: isFull ? "refunded" : "partially_refunded",
    }).where(eq(orders.id, payment.orderId));
  }

  if (isFull && payment.invoiceId) {
    try {
      await creditInvoice(payment.invoiceId, `Vipps full refund ${reference}`);
    } catch (err: unknown) {
      logger.error(TAG, `creditInvoice feilet`, { invoiceId: payment.invoiceId, error: String(err) });
    }
  }
}

async function onAgreementUpdated(event: VippsEvent): Promise<void> {
  if (!event.agreementId) return;
  const newState = (event.status ?? event.state ?? "").toUpperCase();
  // Vi reagerer på terminal- og aktiveringstilstander. PENDING og
  // EXPIRED-i-pending er bare informasjon — speilesikke til intern subs.
  let nextStatus: "active" | "cancelled" | null = null;
  if (newState === "ACTIVE") {
    nextStatus = "active";
  } else if (["STOPPED", "EXPIRED"].includes(newState)) {
    nextStatus = "cancelled";
  }
  if (!nextStatus) return;
  // Speil til intern subscription hvis vi finner en match
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, "vipps"), eq(payments.providerSubscriptionId, event.agreementId)),
  ).limit(1);
  const internalSubId = rows[0]?.subscriptionId ?? null;
  if (!internalSubId) return;
  const { subscriptions } = await import("@shared/schema/orders");
  await db.update(subscriptions).set({
    status: nextStatus,
    updatedAt: new Date(),
  }).where(eq(subscriptions.id, internalSubId));
}
