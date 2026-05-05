// Task #229 (T8) — Klarna webhook event-handler.
//
// Klarna sender push-notifications uten signatur — vi sjekker en
// shared bearer-token i `Authorization`-headeren via adapteren. Push-meldingen
// inneholder bare `order_id`; vi henter ordren fra Klarna for å få
// faktisk status.
//
// Idempotens (Task #248): Klarna sine push-bodies er svært tynne (typisk
// kun `{ "order_id": "..." }`), så vi KAN IKKE bygge dedupe-key fra
// `fraud_status`/`status` i bodyen — disse feltene finnes ikke der.
// Dedupe MÅ bygges fra den faktiske ordre-tilstanden vi henter fra
// Klarna. Slik dedupes retries av samme tilstand, mens etterfølgende
// state-overganger (fraud accepted → captured → refunded) får hver sin
// unike `providerEventId` og blir prosessert.

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments, type Payment } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { orders } from "@shared/schema/orders";
import { issueInvoice, markInvoicePaid, creditInvoice } from "../billing/invoice-service";
import { decrementStockForOrder, restoreStockForOrder } from "../inventory-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mapKlarnaStatus, KlarnaAdapter } from "./klarna-adapter";
import { mirrorPspRefund } from "./mirror-psp-refund";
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

export interface KlarnaFetchedOrderState {
  status?: string;
  captured_amount?: number;
  refunded_amount?: number;
  fraud_status?: string;
}

/**
 * State-derivert dedupe-id for Klarna. Push-bodyen er typisk kun
 * `{ "order_id": "..." }` — den kan derfor IKKE alene gi en stabil id som
 * skiller mellom retries (samme tilstand) og ekte state-overganger
 * (fraud accepted → captured → refunded). Vi henter ordren fra Klarna,
 * og bygger en deterministisk nøkkel av (order_id, status, captured,
 * refunded, fraud_status). Dette gjør at retry av samme tilstand dedupes
 * via UNIQUE-constraint på `payment_events.providerEventId`, mens neste
 * tilstand får en ny id og blir prosessert. Holdes som ren funksjon for
 * regresjons-testing.
 */
export function buildKlarnaStateEventId(
  orderId: string,
  fetched: KlarnaFetchedOrderState,
): string {
  const status = String(fetched.status ?? "").toUpperCase();
  const captured = Number(fetched.captured_amount ?? 0);
  const refunded = Number(fetched.refunded_amount ?? 0);
  const fraudStatus = String(fetched.fraud_status ?? "").toUpperCase();
  return `klarna:${orderId}:${status || "_"}:${captured}:${refunded}:${fraudStatus || "_"}`;
}

/**
 * Task #260 — Replay-modus.
 *
 * Når satt:
 *   - `providerEventId` prefikses med `replay:<tag>:` slik at radene fra
 *     admin-replay aldri kolliderer med ekte sandbox-events på UNIQUE.
 *   - `eventType` lagres med `replay:`-prefiks i payment_events.
 *   - Rå-payloaden får `_replay: true` + `_replayTag`.
 *   - Hvis `mockKlarnaOrder` er satt brukes denne i stedet for å kalle
 *     `adapter.fetchOrder()`. Det er nødvendig fordi vi ikke har faktisk
 *     Klarna playground-tilgang i replay-flyten — fixturen leverer den
 *     simulerte Order Management-responsen direkte.
 */
export interface KlarnaReplayContext {
  tag: string;
  mockKlarnaOrder?: KlarnaFetchedOrderState;
}

export async function handleKlarnaEvent(
  event: { eventId: string; eventType: string; data: unknown },
  frontId: string | null,
  adapter: KlarnaAdapter,
  replay?: KlarnaReplayContext,
): Promise<HandleResult> {
  const body = (event.data as KlarnaPushBody) ?? {};
  const orderId = body.order_id ?? body._orderId ?? null;
  const eventType = event.eventType || "klarna.order.push";

  const tagId = (id: string) => (replay ? `replay:${replay.tag}:${id}` : id);
  const tagType = (t: string) => (replay ? `replay:${t}` : t);
  const tagPayload = (p: Record<string, unknown>): Record<string, unknown> =>
    replay ? { ...p, _replay: true, _replayTag: replay.tag } : p;

  // 1) Push uten order_id — kan ikke fetche, kun audit-logg.
  if (!orderId) {
    try {
      await db.insert(paymentEvents).values({
        frontId,
        paymentMethodCode: "klarna",
        eventType: tagType(eventType),
        providerEventId: tagId(event.eventId),
        reference: null,
        rawPayload: tagPayload(body as unknown as Record<string, unknown>),
      });
    } catch (err: unknown) {
      const msg = String(err);
      if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
        logger.info(TAG, `dedup ${event.eventId} (${eventType})`);
        return { ok: true, deduped: true, eventType };
      }
      throw err;
    }
    logger.info(TAG, `push uten order_id (${eventType})`);
    return { ok: true, deduped: false, eventType };
  }

  // 2) Hent ordren FØRST — påkrevd for korrekt dedupe (se topp-kommentar).
  // I replay-modus brukes `replay.mockKlarnaOrder` direkte slik at vi
  // slipper å treffe Klarna playground-API-et fra admin-replay-flyten.
  let klarnaOrder;
  if (replay && replay.mockKlarnaOrder !== undefined) {
    klarnaOrder = replay.mockKlarnaOrder;
  } else {
    try {
      klarnaOrder = await adapter.fetchOrder(orderId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, `fetchOrder feilet ${orderId}`, { error: msg });
      return { ok: false, error: msg };
    }
  }
  if (!klarnaOrder) {
    // Ordre eksisterer ikke i Klarna (404). Audit med original eventId
    // så retries dedupes på samme id.
    try {
      await db.insert(paymentEvents).values({
        frontId,
        paymentMethodCode: "klarna",
        eventType: tagType(eventType),
        providerEventId: tagId(event.eventId),
        reference: orderId,
        rawPayload: tagPayload(body as unknown as Record<string, unknown>),
      });
    } catch (err: unknown) {
      const msg = String(err);
      if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
        return { ok: true, deduped: true, eventType };
      }
      throw err;
    }
    logger.info(TAG, `order ${orderId} ikke funnet i Klarna`);
    return { ok: true, deduped: false, eventType };
  }

  // 3) Bygg state-derivert dedupe-key fra faktisk Klarna-tilstand. Se
  //    `buildKlarnaStateEventId` for begrunnelse.
  const stateEventId = buildKlarnaStateEventId(orderId, klarnaOrder);

  try {
    await db.insert(paymentEvents).values({
      frontId,
      paymentMethodCode: "klarna",
      eventType: tagType(eventType),
      providerEventId: tagId(stateEventId),
      reference: orderId,
      // Behold push-bodyen + snapshot av fetched state for sporing
      rawPayload: tagPayload({ push: body, fetched: klarnaOrder } as unknown as Record<string, unknown>),
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      logger.info(TAG, `dedup ${stateEventId} (${eventType})`);
      return { ok: true, deduped: true, eventType };
    }
    throw err;
  }

  // 4) Reconcile lokal state mot Klarna sin observerte tilstand.
  try {
    await reconcilePayment(orderId, klarnaOrder, frontId);
    return { ok: true, deduped: false, eventType };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `handler failed ${eventType}`, { id: stateEventId, error: msg });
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

  // Task #1094: Hold delta før vi oppdaterer payments-raden, så vi vet
  // hvor mye som ble refundert i denne hendelsen (Klarna eksponerer kun
  // akkumulert `refunded_amount` i Order Management-responsen).
  const previouslyRefunded = Number(payment.refundedAmount ?? 0);
  const refundDelta = refunded - previouslyRefunded;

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

    // Lager-decrement (Task #265). No-op i woo_only/hybrid og idempotent
    // per ordre via payment_events-slot, så safe ved retry/dobbel-event.
    try {
      await decrementStockForOrder(payment.orderId);
    } catch (err: unknown) {
      logger.error(TAG, `decrementStockForOrder feilet`, { orderId: payment.orderId, error: String(err) });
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
    // Lager-restore (Task #265): kun ved full refusjon. Idempotent per ordre.
    if (newStatus === "refunded") {
      try {
        await restoreStockForOrder(payment.orderId);
      } catch (err: unknown) {
        logger.error(TAG, `restoreStockForOrder feilet`, { orderId: payment.orderId, error: String(err) });
      }
    }

    // Task #1094: Speil Klarna-refund inn i `refunds`-tabellen så
    // Refusjoner-skjermen er komplett, også når refusjonen ble utløst
    // utenfor vårt admin-flow (Klarna Merchant Portal). Klarna eksponerer
    // bare akkumulert `refunded_amount`, så vi bruker en deterministisk
    // nøkkel basert på ordreId + akkumulert beløp — gjør gjenkalling av
    // samme tilstand til en no-op (idempotent).
    if (refundDelta > 0) {
      await mirrorPspRefund({
        payment,
        pspRefundReference: `klarna:${klarnaOrderId}:refunded:${refunded}`,
        amountOre: refundDelta,
        isFull: newStatus === "refunded",
        reason: null,
        provider: "klarna",
      });
    }
  }
}
