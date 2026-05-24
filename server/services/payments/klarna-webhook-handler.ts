// Task #229 (T8) — Klarna webhook event-handler.
//
// Klarna sender push-notifications uten signatur — vi sjekker en
// shared bearer-token i `Authorization`-headeren via adapteren. Push-meldingen
// inneholder bare `order_id`; vi henter ordren fra Klarna for å få
// faktisk status.
//
// Idempotens (Task #2968): Foretrekker `eventId` fra payloaden som
// dedupe-nøkkel når Klarna leverer den (push-bodyen kan inneholde
// `eventId` i nyere Klarna-konfigurasjoner). Faller tilbake til
// state-derivert nøkkel når `eventId` mangler — Klarnas legacy
// push-format er ofte `{ "order_id": "..." }` uten id, og en
// state-derivert nøkkel skiller retries (samme tilstand) fra ekte
// state-overganger (fraud accepted → captured → refunded).
//
// Task #2968 (Stabilitet T-A): Dedupe-raden skrives NÅ etter at
// forretningslogikken har lykkes (via `processWebhookEvent`). Hvis
// reconcile feiler, kommer Klarnas neste retry inn på samme event og
// kjører kjeden på nytt — uten dobbel faktura/lager-trekk (per-
// delsteg-idempotens via `markInvoicePaid` på invoice-state +
// `decrementStockForOrder` sin egen slot-mekanikk).

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments, type Payment } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { issueInvoiceTx, markInvoicePaid, creditInvoice } from "../billing/invoice-service";
import { decrementStockForOrderTx, restoreStockForOrder, invalidateStorefrontProductsCache } from "../inventory-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mapKlarnaStatus, KlarnaAdapter } from "./klarna-adapter";
import { mirrorPspRefund } from "./mirror-psp-refund";
import { processWebhookEvent, processWebhookEventTx, type WebhookTx, type PostCommitTask } from "./webhook-idempotency";
import { logger } from "../../logger";
import { logPspWebhookEvent, markPspEventProcessed } from "./psp-webhook-events";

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

/**
 * Task #2968 — payload-derivert dedupe-id. Foretrekker `eventId` fra
 * push-bodyen når Klarna leverer den (nyere konfigurasjoner). Faller
 * tilbake til Klarnas øvre `eventId` (om satt), så til state-derivert
 * nøkkel for legacy-push uten id. Dokumentert i topp-kommentar.
 */
export function pickKlarnaDedupeId(
  envelopeEventId: string,
  body: KlarnaPushBody,
  orderId: string | null,
  fetched: KlarnaFetchedOrderState | undefined,
): { id: string; source: "payload" | "envelope" | "state" } {
  if (body.eventId && body.eventId.length > 0) {
    return { id: `klarna:evt:${body.eventId}`, source: "payload" };
  }
  if (envelopeEventId && !envelopeEventId.startsWith("klarna:auto:")) {
    return { id: envelopeEventId, source: "envelope" };
  }
  if (orderId && fetched) {
    return { id: buildKlarnaStateEventId(orderId, fetched), source: "state" };
  }
  return { id: envelopeEventId, source: "envelope" };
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

  // Task #3143 — normalisert payload: felles struktur på tvers av PSP-er.
  const klarnaPayload = (event.data ?? {}) as Record<string, unknown>;
  const klarnaOrderId = klarnaPayload.order_id ?? klarnaPayload._orderId ?? null;
  const klarnaNormalized: Record<string, unknown> = {
    provider: "klarna",
    eventType,
    objectId: klarnaOrderId,
    customerId: klarnaPayload.billing_address
      ? (klarnaPayload.billing_address as Record<string, unknown>).email ?? null
      : null,
    subscriptionId: null,
    amountOre: klarnaPayload.order_amount ?? null,
    currency: klarnaPayload.purchase_currency ?? null,
    status: klarnaPayload.status ?? null,
    reference: klarnaOrderId,
  };

  // Task #3143 — logg i PSP event ledger FØR forretningslogikk.
  const ledgerEntry = await logPspWebhookEvent({
    provider: "klarna",
    eventId: tagId(event.eventId),
    eventType: tagType(eventType),
    customerId: null,
    subscriptionId: null,
    frontId,
    rawPayload: tagPayload(klarnaPayload),
    normalizedPayload: klarnaNormalized,
  });

  // 1) Push uten order_id — kan ikke fetche/reconcile, audit-only.
  if (!orderId) {
    const { id } = pickKlarnaDedupeId(event.eventId, body, null, undefined);
    const auditResult = await processWebhookEvent(
      {
        providerEventId: tagId(id),
        paymentMethodCode: "klarna",
        eventType: tagType(eventType),
        reference: null,
        rawPayload: tagPayload(body as unknown as Record<string, unknown>),
        frontId,
      },
      async () => {
        logger.info(TAG, `push uten order_id (${eventType})`);
      },
    );
    if (!auditResult.ok) return { ok: false, error: auditResult.error };
    return { ok: true, deduped: auditResult.deduped, eventType };
  }

  // 2) Hent ordren FØRST — påkrevd for reconcile + fallback-dedupe-key.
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
    // Ordre eksisterer ikke i Klarna (404). Audit med stabil dedupe-id
    // så retries dedupes deterministisk.
    const { id } = pickKlarnaDedupeId(event.eventId, body, orderId, undefined);
    const result = await processWebhookEvent(
      {
        providerEventId: tagId(id),
        paymentMethodCode: "klarna",
        eventType: tagType(eventType),
        reference: orderId,
        rawPayload: tagPayload(body as unknown as Record<string, unknown>),
        frontId,
      },
      async () => {
        logger.info(TAG, `order ${orderId} ikke funnet i Klarna`);
      },
    );
    if (!result.ok) return { ok: false, error: result.error };
    return { ok: true, deduped: result.deduped, eventType };
  }

  // 3) Bygg dedupe-id: payload-eventId først (Task #2968), fallback til
  //    state-derivert nøkkel for legacy-push uten id.
  const { id: dedupeId, source } = pickKlarnaDedupeId(event.eventId, body, orderId, klarnaOrder);

  // 4) Reconcile + dedupe-skriv i én operasjon — `processWebhookEvent`
  //    kjører reconcile FØRST, og skriver dedupe-raden bare ved suksess
  //    (Task #2968 — Stabilitet T-A). Klarnas neste retry får dermed
  //    kjørt reconcile på nytt hvis denne tråden krasjer.
  const result = await processWebhookEventTx(
    {
      providerEventId: tagId(dedupeId),
      paymentMethodCode: "klarna",
      eventType: tagType(eventType),
      reference: orderId,
      rawPayload: tagPayload({
        push: body,
        fetched: klarnaOrder,
        _dedupeSource: source,
      } as unknown as Record<string, unknown>),
      frontId,
    },
    async (tx, postCommit) => {
      await reconcilePayment(tx, postCommit, orderId, klarnaOrder!, frontId);
    },
  );

  if (!result.ok) {
    logger.error(TAG, `handler failed ${eventType}`, { id: dedupeId, error: result.error });
    return { ok: false, error: result.error };
  }
  if (result.deduped) {
    logger.info(TAG, `dedup ${dedupeId} (${eventType}, source=${source})`);
  }

  // Task #3143 — marker event som prosessert.
  if (!ledgerEntry.alreadySeen && !result.deduped) {
    void markPspEventProcessed(ledgerEntry.id);
  }

  return { ok: true, deduped: result.deduped, eventType };
}

async function findPayment(orderId: string): Promise<Payment | null> {
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, "klarna"), eq(payments.providerPaymentIntentId, orderId)),
  ).limit(1);
  return rows[0] ?? null;
}

async function reconcilePayment(
  tx: WebhookTx,
  postCommit: PostCommitTask[],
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
    await tx.update(payments).set({
      status: "failed",
      failureCode: "klarna_fraud_rejected",
      failureMessage: "Klarna avviste pga. svindelvurdering",
      updatedAt: new Date(),
    }).where(eq(payments.id, payment.id));
    if (payment.orderId) {
      await tx.update(orders).set({ paymentStatus: "psp_failed" }).where(eq(orders.id, payment.orderId));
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

  await tx.update(payments).set({
    status: newStatus,
    refundedAmount: refunded,
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));

  if (newStatus === "succeeded" && payment.orderId) {
    // Task #2976 — ordre-status, faktura-nummerering, lager-trekk og
    // dedupe-rad committes atomisk i samme tx. `orders` har INGEN
    // updated_at-kolonne (replit.md).
    await tx.update(orders).set({
      paymentStatus: "paid",
      status: sql`CASE WHEN ${orders.status} IN ('pending', 'awaiting_payment') THEN 'paid' ELSE ${orders.status} END`,
    }).where(eq(orders.id, payment.orderId));

    if (payment.invoiceId) {
      // markInvoicePaid åpner egen tx (separat conn); kastes → ruller
      // hele webhook-tx-en tilbake.
      await markInvoicePaid(payment.invoiceId, captured || Number(payment.amount), `klarna:${klarnaOrderId}`);
    } else {
      const [order] = await tx.select({
        id: orders.id, deliveryMethod: orders.deliveryMethod,
      }).from(orders).where(eq(orders.id, payment.orderId)).limit(1);
      if (order && (order.deliveryMethod ?? "portal_only") !== "email") {
        // Task #2976 — Fase A i tx, Fase B (PDF + arkiv + accounting) på
        // post-commit-køen så pool-klienten slippes raskt.
        const issued = await issueInvoiceTx(tx, order.id);
        await tx.update(payments).set({ invoiceId: issued.invoice.id, updatedAt: new Date() })
          .where(eq(payments.id, payment.id));
        postCommit.push(() => issued.finalize());
        postCommit.push(() => markInvoicePaid(issued.invoice.id, captured || Number(payment.amount), `klarna:${klarnaOrderId}`));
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

    // Lager-decrement (Task #265 + Task #2976). I samme tx. Cache-
    // invalidate kjøres post-commit.
    await decrementStockForOrderTx(tx, payment.orderId);
    postCommit.push(() => invalidateStorefrontProductsCache());
  }

  if ((newStatus === "refunded" || newStatus === "partially_refunded") && payment.orderId) {
    await tx.update(orders).set({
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
      }, tx);
    }
  }
}
