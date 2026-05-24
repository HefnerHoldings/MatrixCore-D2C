// Task #226 (T5) — Stripe webhook event-handler.
//
// Idempotent på `event.id` via UNIQUE-constraint på
// `payment_events.providerEventId`. Dispatcher-pattern: hver event-type
// har en isolert handler. Ukjente event-typer logges men returnerer
// 200 så Stripe ikke retriggrer.

import Stripe from "stripe";
import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments, type Payment } from "@shared/schema/payments";
import { invoices } from "@shared/schema/fronts";
import { orders } from "@shared/schema/orders";
import { issueInvoiceTx, markInvoicePaid, creditInvoice } from "../billing/invoice-service";
import { decrementStockForOrderTx, restoreStockForOrder, invalidateStorefrontProductsCache } from "../inventory-service";
import { fire as fireTracking } from "../tracking-dispatcher";
import { mapPaymentIntentStatus } from "./stripe-adapter";
import { paymentEventBus } from "./payment-event-bus";
import { mirrorPspRefund } from "./mirror-psp-refund";
import { processWebhookEventTx, type WebhookTx, type PostCommitTask } from "./webhook-idempotency";
import { logger } from "../../logger";
import { logPspWebhookEvent, markPspEventProcessed } from "./psp-webhook-events";

const TAG = "StripeWebhookHandler";

export type HandleResult =
  | { ok: true; deduped: boolean; eventType: string }
  | { ok: false; error: string };

// Task #2968 — pending bus-publish samles opp under `fn()` og fyrer
// FØRST etter at dedupe-raden i `payment_events` er skrevet. Dette
// hindrer at en feilende forretningslogikk (uten dedupe-skriv)
// allerede har varslet MCP-agenter om en "betaling" som så aldri
// fullføres.
interface PendingPublish {
  orderId: string;
  status: "succeeded" | "failed" | "cancelled";
  provider: string;
}

// Task #3143 — replay-kontekst for admin-replay. Prefikser event-id slik
// at admin-replay ALDRI kolliderer med ekte events på UNIQUE-constraint
// på `payment_events.provider_event_id`. Uten prefiks vil allerede
// prosesserte events bli deduped av `processWebhookEventTx` og returnere
// `{ deduped: true }` uten å kjøre forretningslogikken på nytt.
export interface StripeReplayContext {
  tag: string;
}

export async function handleStripeEvent(
  event: Stripe.Event,
  frontId: string | null,
  replay?: StripeReplayContext,
): Promise<HandleResult> {
  // Task #3143 — replay-modus: prefiks event-id og type for å omgå dedupe.
  const effectiveEventId = replay ? `replay:${replay.tag}:${event.id}` : event.id;
  const effectiveEventType = replay ? `replay:${event.type}` : event.type;
  const effectivePayload = replay
    ? { ...(event as unknown as Record<string, unknown>), _replay: true, _replayTag: replay.tag }
    : (event as unknown as Record<string, unknown>);

  // Task #3143 — normalisert payload: felles struktur på tvers av PSP-er.
  const stripeObj = (event.data?.object ?? {}) as Record<string, unknown>;
  const normalizedPayload: Record<string, unknown> = {
    provider: "stripe",
    eventType: event.type,
    objectId: stripeObj.id ?? null,
    customerId: stripeObj.customer ?? null,
    subscriptionId: stripeObj.subscription ?? null,
    amountOre: (stripeObj.amount_paid ?? stripeObj.amount_received ?? stripeObj.amount ?? null),
    currency: (stripeObj.currency as string | null) ?? null,
    status: (stripeObj.status as string | null) ?? null,
    reference: extractReference(event),
  };

  // Task #3143 — logg i PSP event ledger FØR forretningslogikk.
  const ledgerEntry = await logPspWebhookEvent({
    provider: "stripe",
    eventId: effectiveEventId,
    eventType: effectiveEventType,
    customerId: stripeObj.customer as string | null ?? null,
    frontId,
    rawPayload: effectivePayload,
    normalizedPayload,
  });

  const pending: PendingPublish[] = [];
  const enqueue = (p: PendingPublish) => pending.push(p);

  const result = await processWebhookEventTx(
    {
      providerEventId: effectiveEventId,
      paymentMethodCode: "stripe",
      eventType: effectiveEventType,
      reference: extractReference(event),
      rawPayload: effectivePayload,
      frontId,
    },
    async (tx, postCommit) => {
      switch (event.type) {
        case "payment_intent.succeeded":
          await onPaymentIntentSucceeded(tx, postCommit, event.data.object as Stripe.PaymentIntent, enqueue);
          break;
        case "payment_intent.payment_failed":
          await onPaymentIntentFailed(event.data.object as Stripe.PaymentIntent, enqueue);
          break;
        case "charge.refunded":
          await onChargeRefunded(event.data.object as Stripe.Charge);
          break;
        case "invoice.paid":
        case "invoice.payment_succeeded":
          await onInvoicePaid(event.data.object as Stripe.Invoice, frontId);
          break;
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
          await onSubscriptionUpdated(event.data.object as Stripe.Subscription);
          break;
        case "checkout.session.completed":
          await onCheckoutSessionCompleted(event.data.object as Stripe.Checkout.Session);
          break;
        case "setup_intent.succeeded":
          await onSetupIntentSucceeded(event.data.object as Stripe.SetupIntent);
          break;
        case "payment_method.automatically_updated":
          await onPaymentMethodAutomaticallyUpdated(event.data.object as Stripe.PaymentMethod, frontId);
          break;
        case "charge.dispute.created":
        case "charge.dispute.updated":
        case "charge.dispute.funds_withdrawn":
        case "charge.dispute.funds_reinstated":
        case "charge.dispute.closed":
          await onChargeDispute(event.data.object as Stripe.Dispute, frontId);
          break;
        case "payout.created":
        case "payout.updated":
        case "payout.paid":
        case "payout.failed":
        case "payout.canceled":
          await onPayout(event.data.object as Stripe.Payout, frontId);
          break;
        default:
          logger.info(TAG, `unhandled ${event.type} (id=${event.id})`);
      }
    },
  );

  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  if (result.deduped) {
    return { ok: true, deduped: true, eventType: event.type };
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
  return { ok: true, deduped: false, eventType: event.type };
}

function extractReference(event: Stripe.Event): string | null {
  const obj = (event.data as { object?: { id?: string } }).object;
  return obj?.id ?? null;
}

async function findPaymentByIntent(intentId: string): Promise<Payment | null> {
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, "stripe"), eq(payments.providerPaymentIntentId, intentId)),
  ).limit(1);
  return rows[0] ?? null;
}

async function onPaymentIntentSucceeded(
  tx: WebhookTx,
  postCommit: PostCommitTask[],
  intent: Stripe.PaymentIntent,
  enqueuePublish: (p: PendingPublish) => void,
): Promise<void> {
  const charge = intent.latest_charge as string | null;
  const customerId = typeof intent.customer === "string" ? intent.customer : intent.customer?.id ?? null;

  // upsert payments-rad (i tx-en — payments-status og ordre-status må
  // committes atomisk for Task #2976).
  let payment = await findPaymentByIntent(intent.id);
  if (!payment) {
    // Webhook kom før vår createPaymentIntent persisterte — opprett rad
    // basert på metadata.orderId.
    const orderId = intent.metadata?.orderId ?? null;
    const inserted = await tx.insert(payments).values({
      orderId,
      frontId: intent.metadata?.frontId || null,
      provider: "stripe",
      status: "succeeded",
      amount: intent.amount,
      currency: (intent.currency ?? "nok").toUpperCase(),
      providerPaymentIntentId: intent.id,
      providerChargeId: typeof charge === "string" ? charge : null,
      providerCustomerId: customerId,
      metadata: { source: "webhook" },
    }).onConflictDoNothing().returning();
    payment = inserted[0] ?? await findPaymentByIntent(intent.id);
  } else {
    await tx.update(payments).set({
      status: "succeeded",
      providerChargeId: typeof charge === "string" ? charge : payment.providerChargeId,
      providerCustomerId: customerId ?? payment.providerCustomerId,
      updatedAt: new Date(),
    }).where(eq(payments.id, payment.id));
  }

  // Task #2773 — Membership-gave: én-gangs PaymentIntent med
  // metadata.giftId. Vi markerer gaven som betalt (status='pending' og
  // setter providerPaymentRef) og hopper over ordre-flyt (gaver har
  // ingen ordre). Webhook har allerede skrevet audit-rad over.
  const giftId = intent.metadata?.giftId;
  if (giftId) {
    try {
      const { markGiftPaid } = await import("../membership/gifting");
      await markGiftPaid({ giftId, provider: "stripe", providerPaymentRef: intent.id });
    } catch (err) {
      logger.error(TAG, "membership gift mark-paid feilet", {
        giftId, intentId: intent.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (!payment?.orderId) {
    logger.info(TAG, `payment_intent.succeeded uten orderId for ${intent.id}`);
    return;
  }

  // Oppdater ordre-status (i tx-en — del av Task #2976 atomisitets-
  // garanti). NB: `orders` har INGEN updated_at-kolonne (replit.md).
  await tx.update(orders).set({
    paymentStatus: "paid",
    status: sql`CASE WHEN ${orders.status} IN ('pending', 'awaiting_payment') THEN 'paid' ELSE ${orders.status} END`,
  }).where(eq(orders.id, payment.orderId));

  // Bokfør i invoice_ledger hvis det finnes faktura. markInvoicePaid
  // åpner egen tx (separat connection) men har egen idempotens; kastes
  // den feiles fn, og hele webhook-tx-en rulles tilbake.
  if (payment.invoiceId) {
    await markInvoicePaid(payment.invoiceId, Number(payment.amount), `stripe:${intent.id}`);
  } else {
    // For in_package-flyt: utsted faktura nå (den ligger klar til 3PL).
    const [order] = await tx.select({
      id: orders.id, deliveryMethod: orders.deliveryMethod, frontId: orders.frontId,
    }).from(orders).where(eq(orders.id, payment.orderId)).limit(1);
    if (order && (order.deliveryMethod ?? "portal_only") !== "email") {
      // Task #2976 — Fase A (nummerering + invoice-rad-insert + 'issued'
      // ledger) i samme tx. Fase B (PDF + arkiv + accounting) går på
      // post-commit-køen så pool-klienten slippes raskt.
      const issued = await issueInvoiceTx(tx, order.id);
      await tx.update(payments).set({ invoiceId: issued.invoice.id, updatedAt: new Date() })
        .where(eq(payments.id, payment.id));
      postCommit.push(() => issued.finalize());
      postCommit.push(() => markInvoicePaid(issued.invoice.id, Number(payment.amount), `stripe:${intent.id}`));
    }
  }

  // Tracking — ALLTID via dispatcher (T4-firewall). Vi fyrer pixel-event
  // og CAPI-event så både klient-side gate og server-side rapportering
  // får en kanonisk 'purchase'.
  for (const eventKind of ["purchase_pixel", "purchase_capi"] as const) {
    try {
      await fireTracking({
        orderId: payment.orderId,
        eventKind,
        payload: {
          orderId: payment.orderId,
          amount: Number(payment.amount),
          currency: payment.currency,
          provider: "stripe",
          paymentIntentId: intent.id,
        },
      });
    } catch (err: unknown) {
      logger.error(TAG, `tracking-dispatcher feilet`, { orderId: payment.orderId, eventKind, error: String(err) });
    }
  }

  // Lager-decrement (Task #265 + Task #2976). Kjøres i samme tx som
  // ordre-status og dedupe-rad. Krasj her ruller tilbake ALT —
  // ingen orphan invoice-nummer, ingen partial decrement.
  // Cache-invalidate skjer post-commit (storefront-list-cache må ikke
  // flushes før Fase A er trygt committet).
  await decrementStockForOrderTx(tx, payment.orderId);
  postCommit.push(() => invalidateStorefrontProductsCache());

  // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
  // Task #2968: bus-publish er flyttet ut av handleren og fyrer først
  // ETTER at dedupe-raden er skrevet i `processWebhookEvent`.
  enqueuePublish({
    orderId: payment.orderId,
    status: "succeeded",
    provider: "stripe",
  });
}

async function onPaymentIntentFailed(
  intent: Stripe.PaymentIntent,
  enqueuePublish: (p: PendingPublish) => void,
): Promise<void> {
  const payment = await findPaymentByIntent(intent.id);
  const failureCode = intent.last_payment_error?.code ?? null;
  const failureMessage = intent.last_payment_error?.message ?? null;
  if (payment) {
    await db.update(payments).set({
      status: "failed",
      failureCode,
      failureMessage,
      updatedAt: new Date(),
    }).where(eq(payments.id, payment.id));
    if (payment.orderId) {
      await db.update(orders).set({
        paymentStatus: "psp_failed",
      }).where(eq(orders.id, payment.orderId));
      // Task #1083 — push status-skift til MCP-agenter som venter på ordren.
      // Task #2968: bus-publish er flyttet ut av handleren (se topp av fila).
      enqueuePublish({
        orderId: payment.orderId,
        status: "failed",
        provider: "stripe",
      });
    }
    // Task #2321 — hvis payment-raden er knyttet til en membership-sub,
    // sett medlemskapet til past_due.
    if (payment.providerSubscriptionId) {
      try {
        const { findMembershipByProviderRef, markMembershipPastDue } =
          await import("../membership/psp-binding");
        const membership = await findMembershipByProviderRef("stripe", payment.providerSubscriptionId);
        if (membership) {
          await markMembershipPastDue({ membership, failureCode, failureMessage });
        }
      } catch (err) {
        logger.error(TAG, "membership past_due-sync feilet", {
          intentId: intent.id, error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}

async function onChargeRefunded(charge: Stripe.Charge): Promise<void> {
  const intentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!intentId) return;
  const payment = await findPaymentByIntent(intentId);
  if (!payment) return;

  const totalRefunded = charge.amount_refunded ?? 0;
  const originalAmount = Number(payment.amount);
  const isFullRefund = totalRefunded >= originalAmount;
  const newStatus = isFullRefund ? "refunded" : "partially_refunded";

  await db.update(payments).set({
    status: newStatus,
    refundedAmount: totalRefunded,
    updatedAt: new Date(),
  }).where(eq(payments.id, payment.id));

  if (payment.orderId) {
    await db.update(orders).set({
      paymentStatus: isFullRefund ? "refunded" : "partially_refunded",
    }).where(eq(orders.id, payment.orderId));
  }

  // T2-hook: kreditnota for full refusjon hvis vi har faktura. Delvis
  // refusjon krediteres heller via admin-flow så regnskap kan fordele
  // riktige beløp.
  if (isFullRefund && payment.invoiceId) {
    try {
      await creditInvoice(payment.invoiceId, `Stripe full refund ${charge.id}`);
    } catch (err: unknown) {
      logger.error(TAG, `creditInvoice feilet`, { invoiceId: payment.invoiceId, error: String(err) });
    }
  }

  // Lager-restore (Task #265): kun ved full refusjon (vi har ikke linje-
  // info for delvis refusjon — håndteres separat via admin-flow).
  if (isFullRefund && payment.orderId) {
    try {
      await restoreStockForOrder(payment.orderId);
    } catch (err: unknown) {
      logger.error(TAG, `restoreStockForOrder feilet`, { orderId: payment.orderId, error: String(err) });
    }
  }

  // Task #1094: Speil hver Stripe-refund inn i `refunds`-tabellen så
  // Refusjoner-skjermen i admin er komplett — også når refusjonen ble
  // utløst utenfor vårt admin-flow (PSP-dashboard, charge.refunded fra
  // disputt). Idempotent via pspRefundReference (= Stripe `re_…`-id).
  const refundList =
    (charge as unknown as { refunds?: { data?: Array<{ id?: string; amount?: number; reason?: string | null }> } })
      .refunds?.data ?? [];
  if (refundList.length > 0) {
    for (const r of refundList) {
      if (!r?.id || !r.amount) continue;
      const cumulativeAfter = Number(payment.refundedAmount ?? 0) + r.amount;
      const fullForThis = cumulativeAfter >= originalAmount || isFullRefund;
      await mirrorPspRefund({
        payment,
        pspRefundReference: r.id,
        amountOre: r.amount,
        isFull: fullForThis,
        reason: r.reason ?? null,
        provider: "stripe",
      });
    }
  } else if (totalRefunded > Number(payment.refundedAmount ?? 0)) {
    // Fallback når Stripe ikke ekspanderer refunds-listen i payloaden.
    // Bruk `charge.id` som dedupe-nøkkel slik at gjenkalling ikke
    // dupliserer raden.
    const delta = totalRefunded - Number(payment.refundedAmount ?? 0);
    await mirrorPspRefund({
      payment,
      pspRefundReference: `stripe:charge:${charge.id}:refunded:${totalRefunded}`,
      amountOre: delta,
      isFull: isFullRefund,
      reason: null,
      provider: "stripe",
    });
  }
}

async function onInvoicePaid(invoice: Stripe.Invoice, frontId: string | null): Promise<void> {
  // Recurring renewal — opprett ny payments-rad for cycle.
  // Stripe-typene har gått over til expanded-only på `subscription`/
  // `payment_intent`/`charge` på Invoice. Cast til lett interface.
  const inv = invoice as unknown as {
    id?: string;
    subscription?: string | { id?: string } | null;
    payment_intent?: string | { id?: string } | null;
    charge?: string | { id?: string } | null;
    amount_paid: number;
    currency: string;
    customer: string | { id?: string } | null;
    period_start?: number;
    period_end?: number;
  };
  const subId = typeof inv.subscription === "string" ? inv.subscription : inv.subscription?.id;
  const intentId = typeof inv.payment_intent === "string" ? inv.payment_intent : inv.payment_intent?.id;
  if (!subId || !intentId) return;

  // Finn vår intern subscription via providerSubscriptionId
  const existing = await db.select().from(payments).where(
    and(eq(payments.provider, "stripe"), eq(payments.providerSubscriptionId, subId)),
  ).limit(1);

  const internalSubId = existing[0]?.subscriptionId ?? null;
  if (!internalSubId) {
    logger.info(TAG, `invoice.paid for ukjent subscription ${subId}`);
  } else {
    await db.insert(payments).values({
      subscriptionId: internalSubId,
      frontId,
      provider: "stripe",
      status: "succeeded",
      amount: inv.amount_paid,
      currency: (inv.currency ?? "nok").toUpperCase(),
      providerPaymentIntentId: intentId,
      providerChargeId: typeof inv.charge === "string" ? inv.charge : null,
      providerCustomerId: typeof inv.customer === "string" ? inv.customer : inv.customer?.id ?? null,
      providerSubscriptionId: subId,
      metadata: { source: "renewal", stripeInvoiceId: inv.id, periodEnd: inv.period_end },
    }).onConflictDoNothing();
  }

  // Task #2321 — Membership-aktivering / fornyelse. Hvis Stripe-suben
  // peker på et medlemskap, oppdater currentPeriodStart/End og sett
  // status='active' (idempotent).
  try {
    const { findMembershipByProviderRef, activateMembershipFromPsp, computePeriodEnd } =
      await import("../membership/psp-binding");
    const membership = await findMembershipByProviderRef("stripe", subId);
    if (membership) {
      const start = inv.period_start ? new Date(inv.period_start * 1000) : new Date();
      const end = inv.period_end
        ? new Date(inv.period_end * 1000)
        : computePeriodEnd(
            ((membership.metadata as Record<string, unknown> | null)?.billingInterval as string) ?? "month",
            start,
          );
      await activateMembershipFromPsp({
        membership,
        currentPeriodStart: start,
        currentPeriodEnd: end,
        providerRef: subId,
        isRenewal: membership.status === "active" || membership.status === "trialing",
      });
    }
  } catch (err) {
    logger.error(TAG, "membership-aktivering fra invoice.paid feilet", {
      stripeSubId: subId, error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function onSubscriptionUpdated(sub: Stripe.Subscription): Promise<void> {
  const internalSubId = sub.metadata?.subscriptionId;

  if (internalSubId) {
    // Mapp Stripe-status til intern status. Vi oppdaterer kun selve subscription-tabellen
    // hvis vi finner en match — full sync skjer i T8/recurring-modulen.
    // Dette er en best-effort speiling.
    const { subscriptions } = await import("@shared/schema/orders");
    const internalStatus = mapStripeSubscriptionStatus(sub.status);
    await db.update(subscriptions).set({
      status: internalStatus,
      updatedAt: new Date(),
    }).where(eq(subscriptions.id, internalSubId));
  }

  // Task #2321 — speil status til memberships hvis suben tilhører et
  // medlemskap (metadata.membershipId satt under createSubscription).
  try {
    const membershipId = sub.metadata?.membershipId;
    if (!membershipId) return;
    const {
      findMembershipByProviderRef, cancelMembershipFromPsp, markMembershipPastDue,
    } = await import("../membership/psp-binding");
    const membership = await findMembershipByProviderRef("stripe", sub.id);
    if (!membership) return;
    if (sub.status === "canceled" || sub.status === "incomplete_expired") {
      await cancelMembershipFromPsp({ membership, reason: `stripe_${sub.status}` });
    } else if (sub.status === "past_due" || sub.status === "unpaid") {
      await markMembershipPastDue({ membership, failureCode: sub.status });
    }
    // active/trialing aktiveres via invoice.paid (har period-data).
  } catch (err) {
    logger.error(TAG, "membership-sync fra subscription.updated feilet", {
      stripeSubId: sub.id, error: err instanceof Error ? err.message : String(err),
    });
  }
}

function mapStripeSubscriptionStatus(s: Stripe.Subscription.Status): string {
  switch (s) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "active"; // fortsatt aktiv inntil retry feiler endelig
    case "canceled":
    case "incomplete_expired":
      return "cancelled";
    case "paused":
      return "paused";
    default:
      return "active";
  }
}

// Task #447 — dispute-events. Speiler vendor-state inn i provider_disputes.
async function onChargeDispute(dispute: Stripe.Dispute, frontId: string | null): Promise<void> {
  const { recordDisputeFromWebhook } = await import("./disputes-service");
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id ?? null;
  let paymentId: string | null = null;
  let orderId: string | null = null;
  if (chargeId) {
    const [pmt] = await db
      .select({ id: payments.id, orderId: payments.orderId })
      .from(payments)
      .where(and(eq(payments.provider, "stripe"), eq(payments.providerChargeId, chargeId)))
      .limit(1);
    if (pmt) {
      paymentId = pmt.id;
      orderId = pmt.orderId;
    }
  }
  const dueBy = dispute.evidence_details?.due_by
    ? new Date(dispute.evidence_details.due_by * 1000)
    : null;
  const isClosed = dispute.status === "won" || dispute.status === "lost" || dispute.status === "warning_closed";
  const statusMap: Record<string, string> = {
    warning_needs_response: "needs_response",
    needs_response: "needs_response",
    warning_under_review: "under_review",
    under_review: "under_review",
    won: "won",
    lost: "lost",
    warning_closed: "warning_closed",
  };
  await recordDisputeFromWebhook({
    provider: "stripe",
    frontId,
    externalId: dispute.id,
    amount: dispute.amount,
    currency: (dispute.currency ?? "nok").toUpperCase(),
    reason: dispute.reason ?? null,
    status: statusMap[dispute.status] ?? dispute.status,
    evidenceDueBy: dueBy,
    openedAt: dispute.created ? new Date(dispute.created * 1000) : null,
    closedAt: isClosed ? new Date() : null,
    paymentId,
    orderId,
    outcome: dispute.status === "won" ? "won" : dispute.status === "lost" ? "lost" : null,
    rawPayload: dispute as unknown as Record<string, unknown>,
  });
  logger.info(TAG, `dispute upserted ${dispute.id} (${dispute.status})`);

  // Task #3034 — Trigge purchase_excluded mot ad-/CRM-destinasjoner for
  // alle disputes som faktisk koster oss penger (needs_response = aktiv
  // chargeback, lost = endelig tap). "warning_*" og "won" skal IKKE
  // ekskluderes — det er enten varsel uten reell tap eller seire.
  const shouldExclude = orderId && (dispute.status === "needs_response" || dispute.status === "lost");
  if (shouldExclude) {
    try {
      const { excludeConversionForOrder } = await import("../cdp/conversion-holdback");
      await excludeConversionForOrder(orderId!, "chargeback", `webhook:stripe:dispute:${dispute.id}`, dispute.reason ?? null);
    } catch (err) {
      logger.warn(TAG, "purchase_excluded trigger feilet (stripe dispute)", {
        orderId, disputeId: dispute.id, error: String(err),
      });
    }
  }
}

// Task #447 — payout-events. Vi får primært fra hovedrad-status; full
// linje-nedbryting hentes via daglig pull (BalanceTransactions).
async function onPayout(payout: Stripe.Payout, frontId: string | null): Promise<void> {
  const { recordPayoutFromWebhook } = await import("./payouts-service");
  const arrival = payout.arrival_date
    ? new Date(payout.arrival_date * 1000).toISOString().slice(0, 10)
    : null;
  const period = payout.created
    ? new Date(payout.created * 1000).toISOString().slice(0, 10)
    : null;
  const statusMap: Record<string, string> = {
    paid: "paid",
    in_transit: "in_transit",
    pending: "pending",
    failed: "failed",
    canceled: "cancelled",
  };
  await recordPayoutFromWebhook({
    provider: "stripe",
    frontId,
    externalId: payout.id,
    status: statusMap[payout.status] ?? payout.status,
    grossAmount: payout.amount,
    feeAmount: 0,
    netAmount: payout.amount,
    currency: (payout.currency ?? "nok").toUpperCase(),
    periodStart: period,
    periodEnd: period,
    expectedArrivalDate: arrival,
    rawPayload: payout as unknown as Record<string, unknown>,
  });
  logger.info(TAG, `payout upserted ${payout.id} (${payout.status})`);
}

async function onSetupIntentSucceeded(intent: Stripe.SetupIntent): Promise<void> {
  const internalSubId = intent.metadata?.subscriptionId ?? null;
  const paymentMethodId = typeof intent.payment_method === "string"
    ? intent.payment_method
    : intent.payment_method?.id ?? null;
  const customerId = typeof intent.customer === "string"
    ? intent.customer
    : intent.customer?.id ?? null;
  if (!internalSubId || !paymentMethodId) {
    logger.info(TAG, `setup_intent.succeeded uten subscriptionId/payment_method (id=${intent.id})`);
    return;
  }

  // Finn Stripe-subscription-id + frontId fra siste payments-rad for vår sub.
  const lastPayment = await db
    .select({
      providerSubscriptionId: payments.providerSubscriptionId,
      frontId: payments.frontId,
    })
    .from(payments)
    .where(and(eq(payments.provider, "stripe"), eq(payments.subscriptionId, internalSubId)))
    .orderBy(sql`${payments.createdAt} DESC`)
    .limit(1);
  const stripeSubId = lastPayment[0]?.providerSubscriptionId ?? null;
  if (!stripeSubId) {
    logger.info(TAG, `setup_intent.succeeded — fant ikke Stripe-sub for ${internalSubId}`);
    return;
  }

  try {
    const { resolveProvider } = await import("./registry");
    const { StripeAdapter } = await import("./stripe-adapter");
    const provider = await resolveProvider(lastPayment[0]?.frontId ?? null, "stripe");
    if (!(provider instanceof StripeAdapter)) {
      logger.error(TAG, "Stripe-adapter ikke tilgjengelig for setup_intent.succeeded");
      return;
    }
    const stripe = provider.getRawClient();
    if (customerId) {
      // Sett default på customer-nivå også (fremtidige fakturaer / nye sub-er).
      await stripe.customers.update(customerId, {
        invoice_settings: { default_payment_method: paymentMethodId },
      });
    }
    await stripe.subscriptions.update(stripeSubId, {
      default_payment_method: paymentMethodId,
    });
    logger.info(TAG, `Bytt betalingsmetode på sub ${internalSubId} (stripe=${stripeSubId})`);
  } catch (err: unknown) {
    logger.error(TAG, "Kunne ikke sette default_payment_method", {
      stripeSubId,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

/**
 * Task #3139 — Stripe Account Updater.
 *
 * Brandes inn av Stripe 5 dager før neste rebill når kort-detaljer er
 * endret (ny utløpsdato, nytt kortnummer fra card network). Vi oppdaterer
 * `payments.metadata` med de nye kortdetaljene og legger en
 * `card_updated_automatically`-rad i `subscription_dunning_notifications`
 * som auditspor.
 */
async function onPaymentMethodAutomaticallyUpdated(
  paymentMethod: Stripe.PaymentMethod,
  _frontId: string | null,
): Promise<void> {
  const pmId = paymentMethod.id;
  const card = paymentMethod.card;

  // Finn siste aktive payments-rad for dette payment method (via customer).
  const customerId =
    typeof paymentMethod.customer === "string"
      ? paymentMethod.customer
      : paymentMethod.customer?.id ?? null;

  if (!customerId) {
    logger.info(TAG, `payment_method.automatically_updated uten customer (pm=${pmId})`);
    return;
  }

  // Hent nyeste subscription-tilknyttede payment fra denne kunden.
  const latestPayments = await db
    .select({ id: payments.id, subscriptionId: payments.subscriptionId, metadata: payments.metadata })
    .from(payments)
    .where(and(eq(payments.provider, "stripe"), eq(payments.providerCustomerId, customerId)))
    .orderBy(sql`${payments.createdAt} DESC`)
    .limit(5);

  const withSub = latestPayments.filter((p) => !!p.subscriptionId);
  if (withSub.length === 0) {
    logger.info(TAG, `payment_method.automatically_updated — ingen sub-rad for customer ${customerId}`);
    return;
  }

  // Oppdater metadata med nye kortdetaljer på alle tilknyttede payments-rader.
  const cardMeta: Record<string, unknown> = {};
  if (card) {
    if (card.exp_month) cardMeta.card_exp_month = card.exp_month;
    if (card.exp_year) cardMeta.card_exp_year = card.exp_year;
    if (card.last4) cardMeta.card_last4 = card.last4;
    if (card.brand) cardMeta.card_brand = card.brand;
  }

  for (const p of withSub) {
    const existingMeta = (p.metadata as Record<string, unknown> | null) ?? {};
    await db.update(payments).set({
      metadata: { ...existingMeta, ...cardMeta, card_updated_automatically: true, pm_id: pmId },
      updatedAt: new Date(),
    }).where(eq(payments.id, p.id));

    // Auditspor i dunning_notifications-tabellen (idempotent).
    if (p.subscriptionId) {
      try {
        const { subscriptionDunningNotifications, SUBSCRIPTION_DUNNING_DDL } = await import("@shared/schema/subscription-dunning");
        await db.execute(SUBSCRIPTION_DUNNING_DDL);
        // Bruk Unix-timestamp i sekunder — passer i int4 (max 2,147,483,647) til 2038.
        // Date.now() i millisekunder (~1.7e12) overflower int4 og gir DB-feil.
        const attemptKey = Math.floor(Date.now() / 1000);
        await db
          .insert(subscriptionDunningNotifications)
          .values({
            subscriptionId: p.subscriptionId,
            stage: "card_updated_automatically",
            attempt: attemptKey,
          })
          .onConflictDoNothing();
      } catch (err) {
        logger.warn(TAG, "card_updated_automatically auditspor feilet", {
          subscriptionId: p.subscriptionId,
          error: String(err),
        });
      }
      logger.info(TAG, `Kort automatisk oppdatert for sub ${p.subscriptionId} (pm=${pmId})`);
    }
  }
}

async function onCheckoutSessionCompleted(session: Stripe.Checkout.Session): Promise<void> {
  if (!session.payment_intent) return;
  const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent.id;
  // Oppdater payments med intent-id når Checkout først får den
  const rows = await db.select().from(payments).where(
    and(eq(payments.provider, "stripe"), eq(payments.providerCheckoutSessionId, session.id)),
  ).limit(1);
  if (!rows[0]) return;
  await db.update(payments).set({
    providerPaymentIntentId: intentId,
    updatedAt: new Date(),
  }).where(eq(payments.id, rows[0].id));
}
