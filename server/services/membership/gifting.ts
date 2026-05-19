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
import * as membershipStore from "../../storage/membership";
import { startMembership, recordLifecycleEvent } from "./tier-engine";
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
}

export async function createGift(input: CreateGiftInput): Promise<MembershipGift> {
  const tier = await membershipStore.getTier(input.tenantId, input.tierId);
  if (!tier || tier.status !== "active") {
    throw new Error("tier_not_in_tenant");
  }
  const token = newToken();
  return membershipStore.createGift({
    tenantId: input.tenantId,
    brandId: input.brandId ?? null,
    frontId: input.frontId ?? null,
    fromCustomerId: input.fromCustomerId,
    recipientEmail: normEmail(input.recipientEmail),
    recipientName: input.recipientName ?? null,
    tierId: input.tierId,
    periodsGranted: Math.max(1, input.periodsGranted ?? 1),
    amountOre: input.amountOre ?? 0,
    currency: input.currency ?? tier.currency,
    providerPaymentRef: input.providerPaymentRef ?? null,
    message: input.message ?? null,
    claimToken: token,
    status: "pending",
    expiresAt: input.expiresAt ?? defaultExpiry(),
  });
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
  return membershipStore.createTransfer({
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
