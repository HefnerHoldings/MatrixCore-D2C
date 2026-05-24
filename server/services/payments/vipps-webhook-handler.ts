// Task #229 (T8) — Vipps webhook event-handler.
//
// Idempotent på `event.id` via UNIQUE-constraint på
// `payment_events.providerEventId`. Dispatcher-pattern: hver event-type
// har en isolert handler. Tracking + bokføring fyrer for "captured"-events
// likt som Stripe sin handler.

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments, type Payment } from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { issueInvoiceTx, markInvoicePaid, creditInvoice } from "../billing/invoice-service";
import { decrementStockForOrderTx, restoreStockForOrder, invalidateStorefrontProductsCache } from "../inventory-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mirrorPspRefund } from "./mirror-psp-refund";
import { logger } from "../../logger";
import { recordCheckoutSuccess } from "../../checkout/checkout-provider-resolver";
import { paymentEventBus } from "./payment-event-bus";
import { getVippsProviderOverride } from "./vipps-provider-override";
import { processWebhookEventTx, type WebhookTx, type PostCommitTask } from "./webhook-idempotency";
import { enqueueVippsExpressHydration } from "../../scheduler/vipps-express-hydration";
import { logPspWebhookEvent, markPspEventProcessed } from "./psp-webhook-events";

// Task #2968 — `paymentEventBus.publish` flyttes ut av handlerne og
// fyrer FØRST etter at dedupe-raden i `payment_events` er skrevet.
// Hindrer at vi varsler MCP-agenter om en betaling som ikke fullføres
// (forretningslogikken kastet før dedupe).
interface PendingPublish {
  orderId: string;
  status: "succeeded" | "failed" | "cancelled";
  provider: string;
}

const TAG = "VippsWebhookHandler";

export type HandleResult =
  | { ok: true; deduped: boolean; eventType: string }
  | { ok: false; error: string };

export interface VippsEvent {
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

export type VippsRoute =
  | "authorized"
  | "captured"
  | "refunded"
  | "cancelled"
  | "failed"
  | "agreement"
  | "unknown";

/**
 * Returnerer dispatcher-kategorien som `handleVippsEvent` ville rutet
 * `event` til. Holdes som ren funksjon for å gjøre rute-tabellen
 * regresjons-testbar uten DB.
 *
 * Rekkefølgen er bevisst (Task #258 — payload-shape-discrepancies):
 *   - failed/cancelled FØR captured, slik at en `RECURRING.CHARGE.
 *     CAPTURED.V1` med `success:false` ikke feilaktig registreres som
 *     suksess (Discrepancy #2).
 *   - authorized FØR captured slik at ePayment v1 sin bare-state `name:
 *     "AUTHORIZED"` (lowercased "authorized") matcher autorisert-grenen
 *     og ikke faller i "unhandled" (Discrepancy #3). Sjekken
 *     `includes("authorized.v1")` traff aldri for ePayment v1 bodies,
 *     fordi de bare har det korte state-navnet.
 */
export function routeVippsEvent(event: VippsEvent): VippsRoute {
  const eventType = pickVippsEventType(event);
  // Precedence er bevisst (Task #258 + #259):
  //   1) `failed` først, slik at `RECURRING.CHARGE.CAPTURED.V1` med
  //      `success:false` ikke feilaktig bokføres som suksess (#258 D2).
  //   2) `agreement` FØR `expired/aborted/cancelled/terminated`, slik at
  //      `RECURRING.AGREEMENT.EXPIRED.V1` (og .STOPPED) speiles til
  //      intern `subscriptions.status` istedenfor å bli et stille no-op
  //      i `onPaymentCancelled` (#259).
  //   3) `cancelled`-grenen.
  //   4) `authorized` FØR `captured`, slik at ePayment v1 sin korte
  //      state-name `"AUTHORIZED"` (lowercased "authorized") matcher
  //      autorisert-grenen (#258 D3).
  if (
    eventType.includes("failed") ||
    (eventType.includes("recurring.charge") && event.success === false)
  ) return "failed";
  if (eventType.includes("agreement")) return "agreement";
  if (
    eventType.includes("aborted") ||
    eventType.includes("cancelled") ||
    eventType.includes("expired") ||
    eventType.includes("terminated")
  ) return "cancelled";
  if (eventType === "authorized" || eventType.includes("authorized.v1")) return "authorized";
  if (eventType.includes("captured")) return "captured";
  if (eventType.includes("refunded")) return "refunded";
  return "unknown";
}

/**
 * Vipps-dedupe id. `idempotencyKey` (ePayment v1 + Recurring v3) er den
 * kanoniske retry-id-en og foretrekkes alltid. Faller tilbake til `id` /
 * `eventId`. Aller sist syntetiseres en stabil id fra reference + type +
 * timestamp — aldri `Date.now()`, da ville retries fått ulik id og brutt
 * idempotensen i `payment_events`.
 */
export function pickVippsEventId(event: VippsEvent): string {
  return event.idempotencyKey
    ?? event.id
    ?? event.eventId
    ?? `${pickReference(event) ?? "unknown"}:${pickVippsEventType(event)}:${event.timestamp ?? "no-ts"}`;
}

export function pickVippsEventType(e: VippsEvent): string {
  // Vipps ePayment v1 sender state-navn i `name` (f.eks. "CAPTURED"). Lower-
  // case slik at vår eksisterende `includes("captured")`-dispatcher matcher.
  // Vipps Recurring v3 bruker `name` for full event-type ("RECURRING.CHARGE.
  // CAPTURED.V1"), som også matcher etter lower-casing.
  return (e.eventType ?? e.type ?? e.name ?? "vipps.unknown").toLowerCase();
}

function pickReference(e: VippsEvent): string | null {
  // Discrepancy #1 (Vipps Recurring): RECURRING.AGREEMENT.* webhooks har
  // verken `reference` eller `chargeId` i bodyen — bare `agreementId`.
  // Uten fallback ble `payment_events.reference` null for alle agreement-
  // events, slik at vi mistet sporbarheten mellom event og payments-rad.
  return e.reference ?? e.chargeId ?? e.pspReference ?? e.agreementId ?? null;
}

/**
 * Vipps Recurring v3 sender agreement-tilstanden i selve event-typen
 * (`RECURRING.AGREEMENT.EXPIRED.V1`, `…STOPPED.V1`, `…ACTIVATED.V1`,
 * `…REJECTED.V1`). For disse mangler payloaden vanligvis `status`/`state`,
 * så vi må lese den ut av navnet. Returnerer "" hvis vi ikke gjenkjenner
 * tilstanden — caller skal da behandle det som en no-op.
 */
export function deriveAgreementStateFromEventType(eventType: string): string {
  const normalized = eventType.toLowerCase();
  if (!normalized.includes("agreement")) return "";
  if (normalized.includes("activated")) return "ACTIVATED";
  if (normalized.includes("stopped")) return "STOPPED";
  if (normalized.includes("expired")) return "EXPIRED";
  if (normalized.includes("rejected")) return "REJECTED";
  return "";
}

function pickAmount(e: VippsEvent): number | null {
  if (typeof e.amount === "number") return e.amount;
  if (e.amount && typeof e.amount === "object" && typeof e.amount.value === "number") return e.amount.value;
  return null;
}

/**
 * Task #260 — Replay-modus.
 *
 * Når satt, prefikses `providerEventId` med `replay:<tag>:` slik at
 * payment_events-rader fra admin-replay-siden er trivielt skillbare fra
 * ekte sandbox-events (og aldri kolliderer på UNIQUE-constraint med dem).
 * Rå-payloaden får i tillegg et `_replay: true`-merke. Selve dispatch-
 * logikken endres ikke — handleren skal oppføre seg eksakt som ved en
 * ekte webhook, det er hele poenget med replay.
 */
export interface VippsReplayContext {
  tag: string;
}

export async function handleVippsEvent(
  event: VippsEvent & { id?: string },
  frontId: string | null,
  replay?: VippsReplayContext,
): Promise<HandleResult> {
  // Dedupe-id-prioriteringen er sentralisert i `pickVippsEventId` slik at
  // den kan regresjons-testes uten DB. Se kommentar der for begrunnelse.
  // Task #260: i replay-modus prefikses id-en med `replay:<tag>:` slik at
  // admin-replay aldri kolliderer med ekte sandbox-events på UNIQUE.
  const baseEventId = pickVippsEventId(event);
  const eventId = replay ? `replay:${replay.tag}:${baseEventId}` : baseEventId;
  const eventType = pickVippsEventType(event);

  const rawPayload = replay
    ? { ...(event as unknown as Record<string, unknown>), _replay: true, _replayTag: replay.tag }
    : (event as unknown as Record<string, unknown>);

  // Task #3143 — normalisert payload: felles struktur på tvers av PSP-er.
  const vippsNormalized: Record<string, unknown> = {
    provider: "vipps",
    eventType,
    objectId: (event as Record<string, unknown>).reference ?? (event as Record<string, unknown>).orderId ?? null,
    customerId: null,
    subscriptionId: event.agreementId ?? null,
    amountOre: (event as Record<string, unknown>).amount ?? null,
    currency: (event as Record<string, unknown>).currency ?? "NOK",
    status: (event as Record<string, unknown>).transactionInfo
      ? ((event as Record<string, unknown>).transactionInfo as Record<string, unknown>).status ?? null
      : (event as Record<string, unknown>).status ?? null,
    reference: pickReference(event),
  };

  // Task #3143 — logg i PSP event ledger FØR forretningslogikk.
  const ledgerEntry = await logPspWebhookEvent({
    provider: "vipps",
    eventId,
    eventType,
    customerId: null,
    subscriptionId: event.agreementId ?? null,
    frontId,
    rawPayload,
    normalizedPayload: vippsNormalized,
  });

  const pending: PendingPublish[] = [];
  const enqueue = (p: PendingPublish) => pending.push(p);

  // Task #2968 — dispatch FØR dedupe-skriv. Hvis forretningslogikken
  // kaster, skrives ikke `payment_events`-raden og Vipps' neste retry
  // får kjørt hele kjeden på nytt. Idempotens-sjekker per delsteg
  // (issueInvoice + sekvensnr, decrementStockForOrder, mirrorPspRefund,
  // markGiftPaid) sikrer at gjentatt suksess ikke gir dobbel effekt.
  const result = await processWebhookEventTx(
    {
      providerEventId: eventId,
      paymentMethodCode: getVippsProviderOverride("vipps"),
      eventType: replay ? `replay:${eventType}` : eventType,
      reference: pickReference(event),
      rawPayload,
      frontId,
    },
    async (tx, postCommit) => {
      switch (routeVippsEvent(event)) {
        case "authorized": await onPaymentAuthorized(event); break;
        case "captured":   await onPaymentCaptured(tx, postCommit, event, enqueue); break;
        case "refunded":   await onPaymentRefunded(event); break;
        case "cancelled":  await onPaymentCancelled(event, enqueue); break;
        case "failed":     await onPaymentFailed(event, enqueue); break;
        case "agreement":  await onAgreementUpdated(event); break;
        case "unknown":    logger.info(TAG, `unhandled ${eventType} (id=${eventId})`); break;
      }
    },
  );

  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  if (result.deduped) {
    return { ok: true, deduped: true, eventType };
  }

  // Task #3143 — marker event som prosessert.
  if (!ledgerEntry.alreadySeen) {
    void markPspEventProcessed(ledgerEntry.id);
  }

  // Dedupe-raden er skrevet — først NÅ varsler vi MCP-agenter.
  for (const p of pending) {
    try {
      paymentEventBus.publish(p);
    } catch (err) {
      logger.warn(TAG, `paymentEventBus.publish feilet`, {
        orderId: p.orderId, error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { ok: true, deduped: false, eventType };
}

// Task #2968 — `hydrateExpressOrderFromVippsUserInfo` + `normalizeVippsPhone`
// er flyttet til `server/scheduler/vipps-express-hydration.ts`. Webhook
// enqueuer nå en markør via `enqueueVippsExpressHydration` (over),
// scheduler-jobben kjører selve userInfo-oppslaget + bekreftelses-
// e-post/SMS med backoff.

async function findPayment(reference: string): Promise<Payment | null> {
  // Task #835 — Vipps Senere gjenbruker dispatcheren via
  // `setVippsProviderOverride("vipps_senere")`, så `payments`-lookup må
  // ta hensyn til hvilken provider-streng som er aktiv i nåværende
  // async-kjede. Default er `"vipps"` som bevarer eksisterende oppførsel.
  const provider = getVippsProviderOverride("vipps");
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, provider), eq(payments.providerPaymentIntentId, reference)),
  ).limit(1);
  return rows[0] ?? null;
}

async function onPaymentAuthorized(event: VippsEvent): Promise<void> {
  // Discrepancy #3: ePayment v1 webhook for autorisering har `name:
  // "AUTHORIZED"`. Vi setter payment til `requires_action` slik at
  // capture-flyten kan plukke opp den. Hvis raden allerede er i en
  // terminal-tilstand (succeeded/refunded/...) gjør vi ingenting — for
  // sjeldent rebrekkende push hvor authorized-pushen kommer etter
  // capture-pushen.
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  if (!payment) {
    logger.info(TAG, `authorized for ukjent reference ${reference}`);
    return;
  }
  const terminal = ["succeeded", "refunded", "partially_refunded", "failed", "cancelled"];
  if (terminal.includes(payment.status)) return;
  await db.update(payments).set({
    status: "requires_action",
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));
}

async function onPaymentCaptured(
  tx: WebhookTx,
  postCommit: PostCommitTask[],
  event: VippsEvent,
  enqueuePublish: (p: PendingPublish) => void,
): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  // Task #2321 — Vipps Recurring charge (renewal) sender CAPTURED med
  // `agreementId`. Hvis avtalen er bundet til et medlemskap, forleng
  // periode + sett 'active' uansett om vi har en payments-rad.
  if (event.agreementId) {
    try {
      const {
        findMembershipByProviderRef, activateMembershipFromPsp, computePeriodEnd,
      } = await import("../membership/psp-binding");
      const membership = await findMembershipByProviderRef("vipps", event.agreementId);
      if (membership) {
        const now = new Date();
        const start = membership.currentPeriodEnd && membership.currentPeriodEnd > now
          ? membership.currentPeriodEnd
          : now;
        const billingInterval = ((membership.metadata as Record<string, unknown> | null)?.billingInterval as string) ?? "month";
        const end = computePeriodEnd(billingInterval, start);
        await activateMembershipFromPsp({
          membership,
          currentPeriodStart: start,
          currentPeriodEnd: end,
          providerRef: event.agreementId,
          isRenewal: membership.status === "active" || membership.status === "trialing",
        });
      }
    } catch (err) {
      logger.error(TAG, "membership-aktivering fra vipps capture feilet", {
        agreementId: event.agreementId, error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (!payment) {
    logger.info(TAG, `captured for ukjent reference ${reference}`);
    return;
  }
  // Task #2976 — payments-status, ordre-status, faktura-nummerering,
  // lager-trekk og dedupe-rad committes atomisk i samme tx.
  await tx.update(payments).set({
    status: "succeeded",
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));

  // Task #2773 — Membership-gave: én-gangs ePayment med metadata.giftId
  // i `payments.metadata`. Vi markerer gaven betalt og stopper her —
  // gaver har ingen ordre, så ordre/express-flyt skal ikke kjøre.
  const giftIdMeta = (payment.metadata as Record<string, unknown> | null)?.giftId;
  if (typeof giftIdMeta === "string" && giftIdMeta.length > 0) {
    try {
      const { markGiftPaid } = await import("../membership/gifting");
      await markGiftPaid({ giftId: giftIdMeta, provider: "vipps", providerPaymentRef: reference });
    } catch (err) {
      logger.error(TAG, "membership gift mark-paid feilet", {
        giftId: giftIdMeta, reference,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  // Task #1369 — Express-start lager en placeholder-ordre med stub-navn
  // ("Express (Vipps)"), stub-e-post (express-pending@matrixcore.no) og
  // stub-telefon. Når Vipps-betalingen lykkes må vi hente ekte kundedata
  // fra `/vipps-userinfo-api/userinfo/{sub}` og overskrive feltene før
  // bekreftelses-e-post/SMS sendes til kunden. Vi gjør det FØR resten av
  // capture-flyten (issueInvoice, sendConfirmation, …) slik at videre
  // logikk plukker opp ekte data. Best-effort: ved feil logger vi men
  // bryter ikke capture-suksessen — admin kan reparere ordren manuelt.
  // Task #2968 — express-hydraten er flyttet UT av webhook-stien til
  // `scheduler/vipps-express-hydration.ts`. Webhook enqueuer bare en
  // markør på ordren; en quick-tick-jobb kaller Vipps userInfo-API-et
  // med backoff og sender bekreftelses-e-post/SMS. Sikrer at Vipps'
  // webhook-respons aldri henger på userInfo-API-en, og at hydraten
  // retries hvis Vipps er nede uten å trigge nye webhook-retries.
  const expressFlag = (payment.metadata as Record<string, unknown> | null)?.express;
  if (payment.orderId && (expressFlag === "true" || expressFlag === true)) {
    try {
      await enqueueVippsExpressHydration({
        orderId: payment.orderId,
        reference,
        frontId: payment.frontId ?? null,
      });
    } catch (err: unknown) {
      logger.error(TAG, `enqueue express-hydration feilet`, {
        orderId: payment.orderId, reference, error: String(err),
      });
    }
  }

  // Task #753: marker checkout-suksess for ikke-recurring Vipps-betalinger.
  if (!payment.providerSubscriptionId) {
    try {
      await recordCheckoutSuccess(payment.frontId ?? null, "vipps_checkout");
    } catch (err: unknown) {
      logger.error(TAG, `recordCheckoutSuccess feilet`, { error: String(err) });
    }
  }

  if (!payment.orderId) return;

  // `orders` har INGEN updated_at-kolonne (replit.md). Ordre-status
  // bokføres i samme tx.
  await tx.update(orders).set({
    paymentStatus: "paid",
    status: sql`CASE WHEN ${orders.status} IN ('pending', 'awaiting_payment') THEN 'paid' ELSE ${orders.status} END`,
  }).where(eq(orders.id, payment.orderId));

  if (payment.invoiceId) {
    // markInvoicePaid åpner egen tx (separat conn) men har egen idempotens;
    // kaster den, ruller hele webhook-tx-en tilbake.
    await markInvoicePaid(payment.invoiceId, Number(payment.amount), `vipps:${reference}`);
  } else {
    const [order] = await tx.select({
      id: orders.id, deliveryMethod: orders.deliveryMethod, frontId: orders.frontId,
    }).from(orders).where(eq(orders.id, payment.orderId)).limit(1);
    if (order && (order.deliveryMethod ?? "portal_only") !== "email") {
      // Task #2976 — Fase A (nummerering + invoice-rad + 'issued' ledger)
      // i tx. Fase B (PDF + arkiv + accounting) på post-commit-køen.
      const issued = await issueInvoiceTx(tx, order.id);
      await tx.update(payments).set({ invoiceId: issued.invoice.id, updatedAt: new Date() })
        .where(eq(payments.id, payment.id));
      postCommit.push(() => issued.finalize());
      postCommit.push(() => markInvoicePaid(issued.invoice.id, Number(payment.amount), `vipps:${reference}`));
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

  // Lager-decrement (Task #265 + Task #2976). I samme tx som ordre-status
  // og dedupe-rad. Cache-invalidate skjer post-commit (må ikke flushes
  // før Fase A er trygt committet).
  await decrementStockForOrderTx(tx, payment.orderId);
  postCommit.push(() => invalidateStorefrontProductsCache());

  // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
  // Task #2968: bus-publish fyrer ETTER at dedupe-raden er skrevet.
  enqueuePublish({
    orderId: payment.orderId,
    status: "succeeded",
    provider: "vipps",
  });
}

async function onPaymentFailed(
  event: VippsEvent,
  enqueuePublish: (p: PendingPublish) => void,
): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  // Task #2321 — RECURRING.CHARGE.FAILED.V1 → past_due på medlemskap.
  if (event.agreementId) {
    try {
      const { findMembershipByProviderRef, markMembershipPastDue } =
        await import("../membership/psp-binding");
      const membership = await findMembershipByProviderRef("vipps", event.agreementId);
      if (membership) {
        await markMembershipPastDue({
          membership,
          failureCode: event.state ?? event.status ?? "vipps_failed",
          failureMessage: pickVippsEventType(event),
        });
      }
    } catch (err) {
      logger.error(TAG, "membership past_due-sync fra vipps fail feilet", {
        agreementId: event.agreementId, error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  const payment = await findPayment(reference);
  if (!payment) return;
  await db.update(payments).set({
    status: "failed",
    failureCode: event.state ?? event.status ?? "vipps_failed",
    failureMessage: pickVippsEventType(event),
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));
  if (payment.orderId) {
    await db.update(orders).set({ paymentStatus: "psp_failed" }).where(eq(orders.id, payment.orderId));
    // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
    // Task #2968: bus-publish fyrer ETTER at dedupe-raden er skrevet.
    enqueuePublish({
      orderId: payment.orderId,
      status: "failed",
      provider: "vipps",
    });
  }
}

async function onPaymentCancelled(
  event: VippsEvent,
  enqueuePublish: (p: PendingPublish) => void,
): Promise<void> {
  const reference = pickReference(event);
  if (!reference) return;
  const payment = await findPayment(reference);
  if (!payment) return;
  await db.update(payments).set({
    status: "cancelled",
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));
  if (payment.orderId) {
    // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
    // Task #2968: bus-publish fyrer ETTER at dedupe-raden er skrevet.
    enqueuePublish({
      orderId: payment.orderId,
      status: "cancelled",
      provider: "vipps",
    });
  }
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

  // Lager-restore (Task #265): kun ved full refusjon. Idempotent per ordre.
  if (isFull && payment.orderId) {
    try {
      await restoreStockForOrder(payment.orderId);
    } catch (err: unknown) {
      logger.error(TAG, `restoreStockForOrder feilet`, { orderId: payment.orderId, error: String(err) });
    }
  }

  // Task #1094: Speil Vipps-refund inn i `refunds`-tabellen så Refusjoner-
  // skjermen er komplett, også når refusjonen ble utløst utenfor vårt
  // admin-flow (Vipps-portalen). Idempotent via pspRefundReference — vi
  // bruker Vipps' kanoniske event-id (idempotencyKey/eventId) som nøkkel.
  if (refundAmount > 0) {
    const eventKey = pickVippsEventId(event);
    await mirrorPspRefund({
      payment,
      pspRefundReference: `vipps:${eventKey}`,
      amountOre: refundAmount,
      isFull,
      reason: null,
      provider: "vipps",
    });
  }

  // Task #3034 — Trigge purchase_excluded ved full refusjon. Partielle
  // refusjoner ekskluderes ikke (kunden beholdt deler av kjøpet — ad-
  // attribusjonen er fortsatt delvis riktig).
  if (isFull && payment.orderId) {
    try {
      const { excludeConversionForOrder } = await import("../cdp/conversion-holdback");
      await excludeConversionForOrder(payment.orderId, "chargeback", `webhook:vipps:refund:${reference}`, "full refund");
    } catch (err) {
      logger.warn(TAG, "purchase_excluded trigger feilet (vipps refund)", {
        orderId: payment.orderId, reference, error: String(err),
      });
    }
  }
}

async function onAgreementUpdated(event: VippsEvent): Promise<void> {
  if (!event.agreementId) return;
  // Task #2321 — speil agreement-status til memberships hvis avtalen
  // hører til et medlemskap. Vi gjør dette FØR den eksisterende
  // subscriptions-speilingen så vi alltid fanger membership-flow
  // uavhengig om det også finnes en intern subscriptions-rad.
  try {
    const payloadStateMs = (event.status ?? event.state ?? "").toUpperCase();
    const derivedMs = deriveAgreementStateFromEventType(pickVippsEventType(event));
    const stateMs = payloadStateMs || derivedMs;
    const {
      findMembershipByProviderRef, activateMembershipFromPsp,
      cancelMembershipFromPsp, computePeriodEnd,
    } = await import("../membership/psp-binding");
    const membership = await findMembershipByProviderRef("vipps", event.agreementId);
    if (membership) {
      if (stateMs === "ACTIVE" || stateMs === "ACTIVATED") {
        const start = membership.currentPeriodStart ?? new Date();
        const billingInterval = ((membership.metadata as Record<string, unknown> | null)?.billingInterval as string) ?? "month";
        const end = membership.currentPeriodEnd ?? computePeriodEnd(billingInterval, start);
        await activateMembershipFromPsp({
          membership,
          currentPeriodStart: start,
          currentPeriodEnd: end,
          providerRef: event.agreementId,
        });
      } else if (["STOPPED", "EXPIRED"].includes(stateMs)) {
        await cancelMembershipFromPsp({ membership, reason: `vipps_${stateMs.toLowerCase()}` });
      }
    }
  } catch (err) {
    logger.error(TAG, "membership-sync fra agreement-event feilet", {
      agreementId: event.agreementId, error: err instanceof Error ? err.message : String(err),
    });
  }

  // Recurring v3 koder agreement-tilstanden inn i event-navnet selv
  // (`RECURRING.AGREEMENT.EXPIRED.V1`, `…STOPPED.V1`, `…ACTIVATED.V1`),
  // og payloaden har ofte verken `status` eller `state`. Vi prøver derfor
  // å lese tilstand fra payload først (legacy `…UPDATED.V1`), og faller
  // tilbake til å derivere fra event-typen. Se Task #259.
  const payloadState = (event.status ?? event.state ?? "").toUpperCase();
  const derivedFromType = deriveAgreementStateFromEventType(pickVippsEventType(event));
  const newState = payloadState || derivedFromType;
  // Vi reagerer på terminal- og aktiveringstilstander. PENDING og
  // EXPIRED-i-pending er bare informasjon — speilesikke til intern subs.
  let nextStatus: "active" | "cancelled" | null = null;
  if (newState === "ACTIVE" || newState === "ACTIVATED") {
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
