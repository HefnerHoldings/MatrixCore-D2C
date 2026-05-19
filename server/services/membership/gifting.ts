// Task #2754 — Gifting + transfer av medlemskap.
//
// To flyter:
//   - Gift: en kunde (eller admin) kjøper et medlemskap til en e-post.
//     Vi genererer en claim-token, lagrer rad i `membership_gifts` med
//     status='pending'. Mottakeren får en lenke; når de logger inn og
//     POSTer /gift/claim/:token oppretter vi et medlemskap for dem.
//   - Transfer: eieren av et aktivt medlemskap overfører det til en
//     annen e-post. Vi lager en rad i `membership_transfers` med token.
//     Mottakeren claim'er via token og medlemskapets customer_id
//     flyttes. Avgivende kunde mister entitlements umiddelbart.
//
// Sikkerhet:
//   - Token er 32 byte url-safe random (crypto.randomBytes(32)).
//   - Claim verifiserer at innlogget kundes e-post matcher recipientEmail
//     (case-insensitive) — ellers kunne man stjele andres gaver/overføringer.
//   - Gifts og transfers har default 30 dagers expiry. Etter expiry blir
//     status=expired av claim-handler. Egen scheduler ikke nødvendig.

import crypto from "crypto";
import { db } from "../../db";
import { eq } from "drizzle-orm";
import { customers } from "@shared/schema/orders";
import { membershipGifts } from "@shared/schema/membership";
import { payments } from "@shared/schema/payments";
import * as membershipStore from "../../storage/membership";
import { startMembership, recordLifecycleEvent } from "./tier-engine";
import { resolveProvider } from "../payments/registry";
import { StripeAdapter } from "../payments/stripe-adapter";
import { VippsAdapter } from "../payments/vipps-adapter";
import { PaymentProviderError } from "../payments/payment-provider";
import { logger } from "../../logger";
import { sendGiftEmails, sendTransferEmails } from "./gift-emails";
import type { MembershipGift, MembershipTransfer, Membership } from "@shared/schema";

const TAG = "MembershipGifting";
const DEFAULT_EXPIRY_DAYS = 30;

function newToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function normEmail(email: string): string {
  return email.trim().toLowerCase();
}

function defaultExpiry(): Date {
  return new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
}

async function getCustomerEmail(customerId: string): Promise<string | null> {
  const rows = await db.select({ email: customers.email })
    .from(customers).where(eq(customers.id, customerId)).limit(1);
  return rows[0]?.email ?? null;
}

// =====================================================================
// Gifts
// =====================================================================

export interface CreateGiftInput {
  tenantId: string;
  fromCustomerId: string | null; // null = admin
  brandId?: string | null;
  frontId?: string | null;
  recipientEmail: string;
  recipientName?: string | null;
  tierId: string;
  periodsGranted?: number;
  amountOre?: number;
  currency?: string;
  providerPaymentRef?: string | null;
  message?: string | null;
  expiresAt?: Date | null;
  // Task #2773 — admin-tildelte gaver (comp) skal IKKE kreve PSP-betaling.
  // Når satt til true opprettes gaven med status='pending' selv om
  // tier.priceOre > 0. Storefront-flyt setter denne IKKE og får dermed
  // status='pending_payment' inntil checkout-membership/gift bekreftes.
  skipPayment?: boolean;
}

export async function createGift(input: CreateGiftInput): Promise<MembershipGift> {
  const tier = await membershipStore.getTier(input.tenantId, input.tierId);
  if (!tier || tier.status !== "active") {
    throw new Error("tier_not_in_tenant");
  }
  const periodsGranted = Math.max(1, input.periodsGranted ?? 1);
  // Task #2773 — betaling kreves når mottakeren skulle ha betalt tier.priceOre
  // selv. Vi beregner totalbeløpet (priceOre × periodsGranted) hvis ikke
  // caller overstyrer med eksplisitt amountOre.
  const requiresPayment = tier.priceOre > 0 && !input.skipPayment && !input.providerPaymentRef;
  const amountOre = input.amountOre ?? (tier.priceOre * periodsGranted);
  const status = requiresPayment ? "pending_payment" : "pending";
  const token = newToken();
  const gift = await membershipStore.createGift({
    tenantId: input.tenantId,
    brandId: input.brandId ?? null,
    frontId: input.frontId ?? null,
    fromCustomerId: input.fromCustomerId,
    recipientEmail: normEmail(input.recipientEmail),
    recipientName: input.recipientName ?? null,
    tierId: input.tierId,
    periodsGranted,
    amountOre,
    currency: input.currency ?? tier.currency,
    providerPaymentRef: input.providerPaymentRef ?? null,
    message: input.message ?? null,
    claimToken: token,
    status,
    expiresAt: input.expiresAt ?? defaultExpiry(),
  });
  // Task #2772 — Send innløsings-lenke til mottaker + bekreftelse til
  // avsender. Fire-and-forget: SMTP-feil må aldri blokkere gave-API-et.
  void sendGiftEmails(gift).catch((err) => {
    // eslint-disable-next-line no-console
    console.warn(`[${TAG}] sendGiftEmails feilet (ignorert)`, err);
  });
  return gift;
}

export interface ClaimGiftResult {
  gift: MembershipGift;
  membership: Membership;
}

export async function claimGift(args: {
  token: string;
  claimingCustomerId: string;
}): Promise<ClaimGiftResult> {
  const gift = await membershipStore.getGiftByToken(args.token);
  if (!gift) throw new Error("gift_not_found");
  // Task #2773 — paid gifts som ikke er bekreftet av PSP-webhook skal
  // ikke kunne innløses. `gift_pending_payment` mappes til 402 i ruten.
  if (gift.status === "pending_payment") {
    throw new Error("gift_pending_payment");
  }
  if (gift.status !== "pending") {
    throw new Error(`gift_${gift.status}`);
  }
  if (gift.expiresAt && new Date(gift.expiresAt).getTime() < Date.now()) {
    await membershipStore.updateGift(gift.tenantId, gift.id, { status: "expired" });
    throw new Error("gift_expired");
  }

  // E-post-match — hindrer at en angriper kan claim'e andres gaver.
  const claimerEmail = await getCustomerEmail(args.claimingCustomerId);
  if (!claimerEmail || normEmail(claimerEmail) !== gift.recipientEmail) {
    throw new Error("recipient_email_mismatch");
  }

  // Sjekk at mottakeren ikke allerede har aktivt medlemskap på samme tier.
  const existing = await membershipStore.getActiveMembershipForCustomer(gift.tenantId, args.claimingCustomerId);
  if (existing && existing.tierId === gift.tierId) {
    throw new Error("already_subscribed_to_tier");
  }

  // Opprett medlemskap. Periode strekkes ved periodsGranted > 1 ved
  // å forskyve currentPeriodEnd. startMembership setter én periode;
  // vi justerer etter behov.
  const membership = await startMembership({
    tenantId: gift.tenantId,
    customerId: args.claimingCustomerId,
    tierId: gift.tierId,
    brandId: gift.brandId ?? null,
    frontId: gift.frontId ?? null,
  });

  if (gift.periodsGranted > 1 && membership.currentPeriodEnd) {
    const tier = await membershipStore.getTier(gift.tenantId, gift.tierId);
    const periodMs = tier?.billingInterval === "year" ? 365 * 24 * 60 * 60 * 1000
      : tier?.billingInterval === "month" ? 30 * 24 * 60 * 60 * 1000 : 0;
    if (periodMs > 0) {
      const extra = (gift.periodsGranted - 1) * periodMs;
      const newEnd = new Date(new Date(membership.currentPeriodEnd).getTime() + extra);
      await membershipStore.updateMembership(gift.tenantId, membership.id, {
        currentPeriodEnd: newEnd,
      });
    }
  }

  const claimed = await membershipStore.updateGift(gift.tenantId, gift.id, {
    status: "claimed",
    claimedAt: new Date(),
    claimedByCustomerId: args.claimingCustomerId,
    membershipId: membership.id,
  });

  await recordLifecycleEvent({
    tenantId: gift.tenantId,
    membershipId: membership.id,
    customerId: args.claimingCustomerId,
    eventType: "created",
    toTierId: gift.tierId,
    payload: { source: "gift", giftId: gift.id, fromCustomerId: gift.fromCustomerId },
  });

  return { gift: claimed!, membership };
}

// =====================================================================
// Task #2773 — Betalt gave-checkout.
//
// Når storefront-klienten har opprettet en gave (`POST /gift`) på et
// betalt tier, returnerer gifting.createGift en rad med
// status='pending_payment'. Klienten kaller deretter
// `POST /api/checkout/membership/gift` som ender opp her: vi åpner en
// engangs-PaymentIntent (Stripe) eller ePayment-payment (Vipps) for
// `gift.amountOre`, med `metadata.giftId` så webhook-handleren kan
// matche tilbake og kjøre `markGiftPaid`. Først da blir gaven
// innløsbar via `claimGift`.
// =====================================================================

export interface StartGiftCheckoutInput {
  tenantId: string;
  giftId: string;
  provider: "stripe" | "vipps";
  frontId?: string | null;
  // Hvem som forsøker å betale — må matche `gift.fromCustomerId` for
  // å hindre at fremmede betaler andres ventende gaver. NULL = admin.
  requestingCustomerId: string | null;
  customer: { email?: string | null; name?: string | null; phone?: string | null };
  // Vipps ePayment krever returnUrl (hvor kunden returneres etter
  // godkjent betaling). Stripe ignorerer dette feltet.
  returnUrl?: string;
}

export interface StartGiftCheckoutResult {
  giftId: string;
  provider: "stripe" | "vipps";
  amountOre: number;
  currency: string;
  // Stripe Elements / PaymentSheet
  clientSecret?: string | null;
  stripePaymentIntentId?: string;
  // Vipps redirect-flow
  vippsRedirectUrl?: string | null;
  vippsReference?: string;
}

export async function startGiftCheckout(input: StartGiftCheckoutInput): Promise<StartGiftCheckoutResult> {
  const gift = await membershipStore.getGiftById(input.tenantId, input.giftId);
  if (!gift) throw new PaymentProviderError("gift_not_found", "gift_not_found", 404);
  if (gift.status !== "pending_payment") {
    throw new PaymentProviderError(`gift_${gift.status}`, `gift_${gift.status}`, 409);
  }
  if (gift.amountOre <= 0) {
    throw new PaymentProviderError("gift has no amount to charge", "gift_amount_zero", 400);
  }
  // Eier-sjekk — admin (requestingCustomerId=null) kan trigge på vegne av
  // hvem som helst, ellers må requesting kunde være avsender av gaven.
  if (input.requestingCustomerId !== null && gift.fromCustomerId !== input.requestingCustomerId) {
    throw new PaymentProviderError("not_gift_owner", "not_gift_owner", 403);
  }

  const provider = await resolveProvider(input.frontId ?? null, input.provider);

  if (input.provider === "stripe") {
    if (!(provider instanceof StripeAdapter)) {
      throw new PaymentProviderError("resolved provider is not stripe", "provider_mismatch", 500);
    }
    const stripe = provider.getRawClient();
    const intent = await stripe.paymentIntents.create({
      amount: gift.amountOre,
      currency: gift.currency.toLowerCase(),
      description: `Gave: medlemskap (${gift.id})`,
      receipt_email: input.customer.email ?? undefined,
      automatic_payment_methods: { enabled: true },
      metadata: {
        giftId: gift.id,
        tenantId: gift.tenantId,
        tierId: gift.tierId,
        kind: "membership_gift",
      },
    }, { idempotencyKey: `gift:${gift.id}` });

    // Persistér payments-rad (orderId=null — gaver har ingen ordre).
    // Webhook-handleren kjenner igjen gift via metadata.giftId og kaller
    // markGiftPaid; vi setter giftId også her som backup-sti.
    await db.insert(payments).values({
      orderId: null,
      frontId: input.frontId ?? null,
      provider: "stripe",
      status: intent.status === "succeeded" ? "succeeded" : "pending",
      amount: gift.amountOre,
      currency: gift.currency.toUpperCase(),
      providerPaymentIntentId: intent.id,
      metadata: { giftId: gift.id, kind: "membership_gift" },
    }).onConflictDoNothing();

    return {
      giftId: gift.id,
      provider: "stripe",
      amountOre: gift.amountOre,
      currency: gift.currency,
      clientSecret: intent.client_secret,
      stripePaymentIntentId: intent.id,
    };
  }

  // Vipps
  if (!(provider instanceof VippsAdapter)) {
    throw new PaymentProviderError("resolved provider is not vipps", "provider_mismatch", 500);
  }
  if (!input.returnUrl) {
    throw new PaymentProviderError(
      "returnUrl kreves for vipps gift-checkout",
      "vipps_return_url_missing",
      400,
    );
  }
  const result = await provider.createGiftOneOffPayment({
    reference: `gift-${gift.id}`.replace(/[^A-Za-z0-9-]/g, "").slice(0, 50),
    amountOre: gift.amountOre,
    currency: gift.currency,
    description: `Gave: medlemskap (${gift.id})`,
    returnUrl: input.returnUrl,
    metadata: { giftId: gift.id, tenantId: gift.tenantId, tierId: gift.tierId },
    customerPhone: input.customer.phone ?? null,
  });

  await db.insert(payments).values({
    orderId: null,
    frontId: input.frontId ?? null,
    provider: "vipps",
    status: "pending",
    amount: gift.amountOre,
    currency: gift.currency.toUpperCase(),
    providerPaymentIntentId: result.reference,
    metadata: { giftId: gift.id, kind: "membership_gift", redirectUrl: result.redirectUrl },
  }).onConflictDoNothing();

  return {
    giftId: gift.id,
    provider: "vipps",
    amountOre: gift.amountOre,
    currency: gift.currency,
    vippsRedirectUrl: result.redirectUrl,
    vippsReference: result.reference,
  };
}

/**
 * Task #2773 — kalt fra Stripe/Vipps webhook-handlerne når en gift-PI
 * har lykkes. Idempotent: re-deliveries og samtidige claims gir samme
 * resultat. Gaver i terminal status (claimed/cancelled/expired) får
 * et no-op-svar.
 */
export async function markGiftPaid(args: {
  giftId: string;
  provider: "stripe" | "vipps";
  providerPaymentRef: string;
}): Promise<MembershipGift | null> {
  const rows = await db.select().from(membershipGifts)
    .where(eq(membershipGifts.id, args.giftId)).limit(1);
  const gift = rows[0];
  if (!gift) {
    logger.warn(TAG, "markGiftPaid: gift_not_found", { giftId: args.giftId });
    return null;
  }
  if (gift.status === "pending") {
    // Allerede markert betalt (eller var gratis fra start). Oppdater
    // providerPaymentRef hvis vi har en nyere ref (audit-spor).
    if (!gift.providerPaymentRef) {
      const updated = await db.update(membershipGifts).set({
        providerPaymentRef: args.providerPaymentRef,
        updatedAt: new Date(),
      }).where(eq(membershipGifts.id, gift.id)).returning();
      return updated[0] ?? gift;
    }
    return gift;
  }
  if (gift.status !== "pending_payment") {
    // claimed/cancelled/expired — for sent. Logg men ikke kast feil
    // (webhook har allerede returnert 200 til PSP-en).
    logger.warn(TAG, "markGiftPaid: gift i terminal status", {
      giftId: gift.id, status: gift.status,
    });
    return gift;
  }
  const updated = await db.update(membershipGifts).set({
    status: "pending",
    providerPaymentRef: args.providerPaymentRef,
    updatedAt: new Date(),
  }).where(eq(membershipGifts.id, gift.id)).returning();
  return updated[0] ?? null;
}

export async function cancelGift(tenantId: string, giftId: string, byCustomerId: string | null): Promise<MembershipGift | null> {
  const gift = await membershipStore.getGiftById(tenantId, giftId);
  if (!gift) return null;
  if (gift.status !== "pending") throw new Error(`gift_${gift.status}`);
  // Kun avsender (eller admin) kan kansellere. byCustomerId=null = admin.
  if (byCustomerId !== null && gift.fromCustomerId !== byCustomerId) {
    throw new Error("not_gift_owner");
  }
  return membershipStore.updateGift(tenantId, giftId, { status: "cancelled" });
}

// =====================================================================
// Transfers
// =====================================================================

export interface CreateTransferInput {
  tenantId: string;
  fromCustomerId: string;
  toEmail: string;
  reason?: string;
}

export async function createTransfer(input: CreateTransferInput): Promise<MembershipTransfer> {
  const membership = await membershipStore.getActiveMembershipForCustomer(
    input.tenantId, input.fromCustomerId,
  );
  if (!membership) throw new Error("no_active_membership");
  if (!["active", "trialing", "past_due"].includes(membership.status)) {
    throw new Error("membership_not_transferable");
  }
  const token = newToken();
  const transfer = await membershipStore.createTransfer({
    tenantId: input.tenantId,
    membershipId: membership.id,
    fromCustomerId: input.fromCustomerId,
    toEmail: normEmail(input.toEmail),
    toCustomerId: null,
    claimToken: token,
    status: "pending",
    reason: input.reason ?? null,
    expiresAt: defaultExpiry(),
  });
  // Task #2772 — Fire-and-forget e-poster.
  void sendTransferEmails(transfer).catch((err) => {
    // eslint-disable-next-line no-console
    console.warn(`[${TAG}] sendTransferEmails feilet (ignorert)`, err);
  });
  return transfer;
}

export interface ClaimTransferResult {
  transfer: MembershipTransfer;
  membership: Membership;
}

export async function claimTransfer(args: {
  token: string;
  claimingCustomerId: string;
}): Promise<ClaimTransferResult> {
  const transfer = await membershipStore.getTransferByToken(args.token);
  if (!transfer) throw new Error("transfer_not_found");
  if (transfer.status !== "pending") {
    throw new Error(`transfer_${transfer.status}`);
  }
  if (transfer.expiresAt && new Date(transfer.expiresAt).getTime() < Date.now()) {
    await membershipStore.updateTransfer(transfer.tenantId, transfer.id, { status: "expired" });
    throw new Error("transfer_expired");
  }
  if (transfer.fromCustomerId === args.claimingCustomerId) {
    throw new Error("cannot_claim_own_transfer");
  }

  const claimerEmail = await getCustomerEmail(args.claimingCustomerId);
  if (!claimerEmail || normEmail(claimerEmail) !== transfer.toEmail) {
    throw new Error("recipient_email_mismatch");
  }

  // Hindre dobbelt medlemskap — mottakeren må ikke allerede ha aktivt.
  const existing = await membershipStore.getActiveMembershipForCustomer(
    transfer.tenantId, args.claimingCustomerId,
  );
  if (existing) throw new Error("recipient_already_subscribed");

  const moved = await membershipStore.reassignMembershipCustomer(
    transfer.tenantId, transfer.membershipId, args.claimingCustomerId,
  );
  if (!moved) throw new Error("membership_missing");

  const updated = await membershipStore.updateTransfer(transfer.tenantId, transfer.id, {
    status: "claimed",
    claimedAt: new Date(),
    toCustomerId: args.claimingCustomerId,
  });

  // Lifecycle-event på begge sider av overføringen.
  await recordLifecycleEvent({
    tenantId: transfer.tenantId,
    membershipId: moved.id,
    customerId: args.claimingCustomerId,
    eventType: "transferred",
    toTierId: moved.tierId,
    payload: {
      transferId: transfer.id,
      fromCustomerId: transfer.fromCustomerId,
      toCustomerId: args.claimingCustomerId,
      reason: transfer.reason,
    },
  });

  // Tilbakekall community-roller for avgiver — best-effort.
  void (async () => {
    try {
      const { syncMembershipRoles } = await import("./community-bridge");
      await syncMembershipRoles(transfer.tenantId, transfer.fromCustomerId);
      await syncMembershipRoles(transfer.tenantId, args.claimingCustomerId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[${TAG}] community sync etter transfer feilet`, err);
    }
  })();

  return { transfer: updated!, membership: moved };
}

export async function cancelTransfer(tenantId: string, transferId: string, byCustomerId: string): Promise<MembershipTransfer | null> {
  const transfer = await membershipStore.getTransferById(tenantId, transferId);
  if (!transfer) return null;
  if (transfer.status !== "pending") throw new Error(`transfer_${transfer.status}`);
  if (transfer.fromCustomerId !== byCustomerId) {
    throw new Error("not_transfer_owner");
  }
  return membershipStore.updateTransfer(tenantId, transferId, { status: "cancelled" });
}
