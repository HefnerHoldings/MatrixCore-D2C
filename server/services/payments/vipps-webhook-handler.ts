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
import { decrementStockForOrder, restoreStockForOrder } from "../inventory-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mirrorPspRefund } from "./mirror-psp-refund";
import { logger } from "../../logger";
import { recordCheckoutSuccess } from "../../checkout/checkout-provider-resolver";
import { paymentEventBus } from "./payment-event-bus";
import { getVippsProviderOverride } from "./vipps-provider-override";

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

  // 1) Idempotency-check + audit-log insert
  const rawPayload = replay
    ? { ...(event as unknown as Record<string, unknown>), _replay: true, _replayTag: replay.tag }
    : (event as unknown as Record<string, unknown>);
  try {
    await db.insert(paymentEvents).values({
      frontId,
      paymentMethodCode: getVippsProviderOverride("vipps"),
      eventType: replay ? `replay:${eventType}` : eventType,
      providerEventId: eventId,
      reference: pickReference(event),
      rawPayload,
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      logger.info(TAG, `dedup ${eventId} (${eventType})`);
      return { ok: true, deduped: true, eventType };
    }
    throw err;
  }

  // 2) Dispatch — rute-tabellen kommer fra `routeVippsEvent` slik at den
  //    kan regresjons-testes som ren funksjon uten DB. Rekkefølgen og
  //    `authorized`-grenen er beskrevet i `routeVippsEvent` (Task #258).
  try {
    switch (routeVippsEvent(event)) {
      case "authorized": await onPaymentAuthorized(event); break;
      case "captured":   await onPaymentCaptured(event); break;
      case "refunded":   await onPaymentRefunded(event); break;
      case "cancelled":  await onPaymentCancelled(event); break;
      case "failed":     await onPaymentFailed(event); break;
      case "agreement":  await onAgreementUpdated(event); break;
      case "unknown":    logger.info(TAG, `unhandled ${eventType} (id=${eventId})`); break;
    }
    return { ok: true, deduped: false, eventType };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `handler failed ${eventType}`, { id: eventId, error: msg });
    return { ok: false, error: msg };
  }
}

/**
 * Task #1369 — normaliserer et norsk telefonnummer fra Vipps userInfo til
 * vårt interne `+47XXXXXXXX`-format. Vipps' `phone_number` claim kommer
 * uten "+"-prefix (`"4791234567"`), så vi normaliserer her i stedet for
 * å spre formattering rundt i kall-stack-en.
 */
function normalizeVippsPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("47") && digits.length === 10) return `+${digits}`;
  if (digits.length === 8) return `+47${digits}`;
  return digits.startsWith("47") ? `+${digits}` : `+${digits}`;
}

/**
 * Task #1369 — Hydrér en express-ordre med ekte kundedata fra Vipps
 * userInfo. Express-start lager ordren med stub-felter; vi henter
 * `profile.sub` fra ePayment GET, slår opp userInfo, og overskriver
 * navn/e-post/telefon/adresse. Til slutt løftes status fra
 * `pending_express` til `pending` slik at downstream-flyten (3PL,
 * fakturering, e-post/SMS-bekreftelse) plukker den opp som en vanlig
 * ordre. Sender deretter bekreftelses-e-post + SMS til den ekte
 * mottakeren — aldri til express-pending@matrixcore.no.
 */
async function hydrateExpressOrderFromVippsUserInfo(
  orderId: string,
  reference: string,
  frontId: string | null,
): Promise<void> {
  const { resolveProvider } = await import("./registry");
  const { VippsAdapter } = await import("./vipps-adapter");
  const provider = await resolveProvider(frontId, getVippsProviderOverride("vipps"));
  if (!(provider instanceof VippsAdapter)) {
    logger.warn(TAG, `express hydrate: resolved provider er ikke VippsAdapter`, { orderId, frontId });
    return;
  }
  const sub = await provider.getEpaymentProfileSub(reference);
  if (!sub) {
    logger.warn(TAG, `express hydrate: Vipps returnerte ingen profile.sub`, { orderId, reference });
    return;
  }
  const userInfo = await provider.getUserInfo(sub);
  if (!userInfo) {
    logger.warn(TAG, `express hydrate: Vipps userInfo tom`, { orderId, sub });
    return;
  }

  const givenName = (userInfo.given_name ?? "").trim();
  const familyName = (userInfo.family_name ?? "").trim();
  const fullName = (userInfo.name ?? "").trim();
  const splitName = !givenName && fullName ? fullName.split(/\s+/) : [];
  const firstName = givenName || splitName[0] || "";
  const lastName = familyName || (splitName.length > 1 ? splitName.slice(1).join(" ") : "");
  const email = (userInfo.email ?? "").trim().toLowerCase();
  const phone = normalizeVippsPhone(userInfo.phone_number);
  // Foretrekk `address` (Vipps' default leveringsadresse). Faller tilbake
  // til første `other_addresses[]`-oppføring om vi mangler.
  const addr = userInfo.address ?? userInfo.other_addresses?.[0] ?? null;
  const street = (addr?.street_address ?? "").trim();
  const zip = (addr?.postal_code ?? "").trim();
  const city = (addr?.region ?? "").trim();

  const updateValues: Record<string, unknown> = {};
  if (firstName) updateValues.firstName = firstName;
  if (lastName) updateValues.lastName = lastName;
  if (email) updateValues.email = email;
  if (phone) updateValues.phone = phone;
  if (street) updateValues.address = street;
  if (zip) updateValues.zipCode = zip;
  if (city) updateValues.city = city;
  // Løft fra "pending_express" til "pending" slik at downstream-flyten
  // (woo-sync, fakturering, 3PL) behandler ordren som en vanlig ordre.
  // Hvis status allerede har gått videre (f.eks. til "paid" via capture-
  // grenen under) lar vi den stå — CASE WHEN i SQL.
  updateValues.status = sql`CASE WHEN ${orders.status} = 'pending_express' THEN 'pending' ELSE ${orders.status} END`;

  await db.update(orders).set(updateValues).where(eq(orders.id, orderId));
  logger.info(TAG, `express hydrate OK`, { orderId, hasEmail: Boolean(email), hasPhone: Boolean(phone), hasAddress: Boolean(street) });

  // Send bekreftelses-e-post + SMS til den ekte mottakeren. Importeres
  // dynamisk for å unngå sirkulære avhengigheter med email/sms-modulene.
  if (email || phone) {
    try {
      const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (orderRow) {
        const orderNumber = orderRow.wooOrderId ? `RT-${orderRow.wooOrderId}` : `RT-${orderRow.id.slice(0, 8)}`;
        const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
        const minSideUrl = orderRow.phone
          ? `${baseUrl}/min-side?phone=${encodeURIComponent(orderRow.phone)}`
          : `${baseUrl}/min-side`;
        if (orderRow.email && orderRow.email !== "express-pending@matrixcore.no") {
          const { sendOrderConfirmationEmail } = await import("../../email");
          await sendOrderConfirmationEmail({
            customerEmail: orderRow.email,
            firstName: orderRow.firstName,
            orderNumber,
            productName: "Royal Tan",
            productDescription: "Express-kjøp",
            productPrice: orderRow.orderValue ?? 0,
            shippingPrice: 0,
            totalPrice: orderRow.orderValue ?? 0,
            customerPhone: orderRow.phone,
            displayCurrency: orderRow.displayCurrency,
            displayLocale: orderRow.displayLocale,
            frontId: orderRow.frontId ?? null,
          }).catch((err) => {
            logger.error(TAG, `express bekreftelses-e-post feilet`, { orderId, error: String(err) });
          });
        }
        if (orderRow.phone && !orderRow.phone.startsWith("+47-EXPRESS-")) {
          const { sendOrderConfirmationSMS } = await import("../../sms");
          await sendOrderConfirmationSMS(orderRow.phone, orderRow.firstName, orderNumber, minSideUrl).catch((err) => {
            logger.error(TAG, `express bekreftelses-SMS feilet`, { orderId, error: String(err) });
          });
        }
      }
    } catch (err: unknown) {
      logger.error(TAG, `express bekreftelse-bygging feilet`, { orderId, error: String(err) });
    }
  }
}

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

async function onPaymentCaptured(event: VippsEvent): Promise<void> {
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
  await db.update(payments).set({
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
  const expressFlag = (payment.metadata as Record<string, unknown> | null)?.express;
  if (payment.orderId && (expressFlag === "true" || expressFlag === true)) {
    try {
      await hydrateExpressOrderFromVippsUserInfo(payment.orderId, reference, payment.frontId ?? null);
    } catch (err: unknown) {
      logger.error(TAG, `express userInfo-hydrering feilet`, {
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

  // Lager-decrement (Task #265). No-op i woo_only/hybrid og idempotent
  // per ordre via payment_events-slot, så safe ved retry/dobbel-event.
  try {
    await decrementStockForOrder(payment.orderId);
  } catch (err: unknown) {
    logger.error(TAG, `decrementStockForOrder feilet`, { orderId: payment.orderId, error: String(err) });
  }

  // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
  paymentEventBus.publish({
    orderId: payment.orderId,
    status: "succeeded",
    provider: "vipps",
  });
}

async function onPaymentFailed(event: VippsEvent): Promise<void> {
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
    paymentEventBus.publish({
      orderId: payment.orderId,
      status: "failed",
      provider: "vipps",
    });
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
  if (payment.orderId) {
    // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
    paymentEventBus.publish({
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
