// Task #2772 — Send e-post med innløsings-lenke ved gave + overføring.
//
// To flyter trigges fra gifting.createGift / gifting.createTransfer.
// Begge er best-effort: feiler send-en (SMTP, manglende sender-profil)
// skal IKKE gjøre at API-kallet feiler. Resend-fail logges som warn.
//
// Lenke-bygging:
//   - Hvis fronten har et `domain`, brukes https://<domain>
//   - Ellers STOREFRONT_PUBLIC_URL
//   - Til slutt PUBLIC_BASE_URL (admin-default)
// URL-mønster: /min-side/medlemskap/gave/<token> for gift,
//              /min-side/medlemskap/overforing/<token> for transfer.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { customers } from "@shared/schema/orders";
import { fronts } from "@shared/schema";
import { sendDirectEmail, sendCustomerEmail } from "../email/dispatcher";
import { recordLifecycleEvent } from "./tier-engine";
import * as membershipStore from "../../storage/membership";
import type { MembershipGift, MembershipTransfer } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "MembershipGiftEmails";

async function resolveBaseUrl(frontId: string | null): Promise<string> {
  if (frontId) {
    try {
      const [row] = await db.select({ domain: fronts.domain })
        .from(fronts).where(eq(fronts.id, frontId)).limit(1);
      if (row?.domain) {
        const d = row.domain.replace(/^https?:\/\//i, "").replace(/\/$/, "");
        return `https://${d}`;
      }
    } catch (err) {
      logger.warn(TAG, "kunne ikke slå opp front-domene", { frontId, error: String(err) });
    }
  }
  const fromEnv = process.env.STOREFRONT_PUBLIC_URL || process.env.PUBLIC_BASE_URL;
  return (fromEnv || "https://matrixcore.app").replace(/\/$/, "");
}

async function resolveCustomerName(customerId: string | null): Promise<{ name: string; email: string | null }> {
  if (!customerId) return { name: "MatrixCORE", email: null };
  const [row] = await db.select({
    firstName: customers.firstName,
    lastName: customers.lastName,
    email: customers.email,
  }).from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!row) return { name: "MatrixCORE", email: null };
  const full = [row.firstName, row.lastName].filter(Boolean).join(" ").trim();
  return { name: full || row.email || "MatrixCORE", email: row.email ?? null };
}

function formatExpiry(d: Date | null | undefined): string {
  if (!d) return "videre notice";
  try {
    return new Date(d).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
  } catch { return ""; }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function personalMessageBlock(msg: string | null | undefined): string {
  if (!msg || !msg.trim()) return "";
  const safe = escapeHtml(msg.trim());
  return `<div style="background:#fff;border:1px solid #e8e4de;border-left:3px solid #D4AF37;border-radius:8px;padding:18px 22px;margin:18px 0">
    <p style="color:#777;margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Personlig hilsen</p>
    <p style="color:#1C1C1C;margin:0;font-size:14px;line-height:1.6;white-space:pre-wrap">${safe}</p>
  </div>`;
}

export async function sendGiftEmails(gift: MembershipGift): Promise<void> {
  try {
    const tier = await membershipStore.getTier(gift.tenantId, gift.tierId);
    const sender = await resolveCustomerName(gift.fromCustomerId);
    const base = await resolveBaseUrl(gift.frontId ?? null);
    const claimUrl = `${base}/min-side/medlemskap/gave/${encodeURIComponent(gift.claimToken)}`;
    const expiresAt = formatExpiry(gift.expiresAt);
    const tierName = tier?.name ?? "medlemskap";
    const recipientDisplay = gift.recipientName?.trim() || gift.recipientEmail;

    // 1) Mottaker — alltid via direct (de er typisk ikke kunde ennå).
    await sendDirectEmail({
      kind: "membership_gift_invite",
      toEmail: gift.recipientEmail,
      toName: gift.recipientName ?? null,
      frontId: gift.frontId ?? null,
      variables: {
        recipientName: escapeHtml(recipientDisplay),
        senderName: escapeHtml(sender.name),
        tierName: escapeHtml(tierName),
        claimUrl,
        expiresAt,
        personalMessage: personalMessageBlock(gift.message),
      },
    });

    // 2) Avsender — bekreftelse (krever kunde-id).
    if (gift.fromCustomerId) {
      await sendCustomerEmail({
        kind: "membership_gift_sender_confirmation",
        customerId: gift.fromCustomerId,
        frontId: gift.frontId ?? undefined,
        variables: {
          senderName: escapeHtml(sender.name),
          recipientEmail: escapeHtml(gift.recipientEmail),
          tierName: escapeHtml(tierName),
          claimUrl,
          expiresAt,
        },
      });
    }

    // 3) Lifecycle-event. membershipId er null — gaven er ikke claim'et.
    try {
      await recordLifecycleEvent({
        tenantId: gift.tenantId,
        membershipId: null,
        customerId: gift.fromCustomerId ?? gift.recipientEmail,
        eventType: "gift_email_sent",
        toTierId: gift.tierId,
        payload: {
          giftId: gift.id,
          recipientEmail: gift.recipientEmail,
          expiresAt: gift.expiresAt,
        },
      });
    } catch (err) {
      logger.warn(TAG, "lifecycle-event for gift_email_sent feilet", { giftId: gift.id, error: String(err) });
    }
  } catch (err) {
    logger.warn(TAG, "gift email-utsending feilet (best-effort)", { giftId: gift.id, error: String(err) });
  }
}

export async function sendTransferEmails(transfer: MembershipTransfer): Promise<void> {
  try {
    const membership = await membershipStore.getMembership(transfer.tenantId, transfer.membershipId);
    const tier = membership ? await membershipStore.getTier(transfer.tenantId, membership.tierId) : null;
    const sender = await resolveCustomerName(transfer.fromCustomerId);
    const base = await resolveBaseUrl(membership?.frontId ?? null);
    const claimUrl = `${base}/min-side/medlemskap/overforing/${encodeURIComponent(transfer.claimToken)}`;
    const expiresAt = formatExpiry(transfer.expiresAt);
    const tierName = tier?.name ?? "medlemskap";

    // 1) Mottaker.
    await sendDirectEmail({
      kind: "membership_transfer_invite",
      toEmail: transfer.toEmail,
      frontId: membership?.frontId ?? null,
      variables: {
        recipientEmail: escapeHtml(transfer.toEmail),
        senderName: escapeHtml(sender.name),
        tierName: escapeHtml(tierName),
        claimUrl,
        expiresAt,
      },
    });

    // 2) Avsender — bekreftelse.
    await sendCustomerEmail({
      kind: "membership_transfer_sender_confirmation",
      customerId: transfer.fromCustomerId,
      frontId: membership?.frontId ?? undefined,
      variables: {
        senderName: escapeHtml(sender.name),
        recipientEmail: escapeHtml(transfer.toEmail),
        tierName: escapeHtml(tierName),
        claimUrl,
        expiresAt,
      },
    });

    try {
      await recordLifecycleEvent({
        tenantId: transfer.tenantId,
        membershipId: transfer.membershipId,
        customerId: transfer.fromCustomerId,
        eventType: "transfer_email_sent",
        payload: {
          transferId: transfer.id,
          toEmail: transfer.toEmail,
          expiresAt: transfer.expiresAt,
        },
      });
    } catch (err) {
      logger.warn(TAG, "lifecycle-event for transfer_email_sent feilet", { transferId: transfer.id, error: String(err) });
    }
  } catch (err) {
    logger.warn(TAG, "transfer email-utsending feilet (best-effort)", { transferId: transfer.id, error: String(err) });
  }
}
