// Task #1939 — Send tilbuds-e-post til kunden når admin trykker "Send".
// Bygger public-URL via `buildOfferPublicUrl`, henter Resend-klienten via
// `getResendClient()`, og logger feil uten å kaste — kallere får
// `{ ok, reason? }` så de kan returnere `warning`-felt til UI.

import { getResendClient } from "../../email";
import { getDefaultTemplate, interpolateTemplate } from "../../email-templates-defaults";
import * as salesStore from "../../storage/sales-engine";
import { buildOfferPublicUrl } from "./offers";
import { logger } from "../../logger";

const TAG = "OfferNotifications";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTotalKr(amountOre: number, currency: string): string {
  const major = amountOre / 100;
  const formatted = new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
  return `${currency.toUpperCase()} ${formatted}`;
}

function formatExpiry(expiresAt: Date | null | undefined): string {
  if (!expiresAt) return "Ingen utløpsdato";
  try {
    return new Intl.DateTimeFormat("nb-NO", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    }).format(expiresAt instanceof Date ? expiresAt : new Date(expiresAt));
  } catch {
    return String(expiresAt);
  }
}

export interface SendOfferEmailResult {
  ok: boolean;
  reason?: "no_email" | "not_found" | "send_failed";
}

export async function sendOfferEmail(offerId: string): Promise<SendOfferEmailResult> {
  const offer = await salesStore.getSalesOffer(offerId);
  if (!offer) return { ok: false, reason: "not_found" };
  if (!offer.customerEmail) return { ok: false, reason: "no_email" };

  const publicUrl = buildOfferPublicUrl(offer.token);
  const tpl = getDefaultTemplate("offer_sent");
  if (!tpl) {
    logger.error(TAG, "Default template offer_sent missing", { offerId });
    return { ok: false, reason: "send_failed" };
  }

  const notesBlock = offer.notes
    ? `<div style="background:#fff;border:1px solid #e8e4de;border-radius:8px;padding:16px 20px;margin-bottom:18px"><p style="color:#888;margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase">Notat</p><p style="color:#444;margin:0;font-size:13px;line-height:1.6;white-space:pre-wrap">${escapeHtml(offer.notes)}</p></div>`
    : "";

  const variables = {
    customerName: escapeHtml(offer.customerName),
    totalKr: escapeHtml(formatTotalKr(offer.totalIncVat, offer.currency)),
    expiresAt: escapeHtml(formatExpiry(offer.expiresAt)),
    publicUrl,
    notes: notesBlock,
  };
  const subject = interpolateTemplate(tpl.subject, variables);
  const html = interpolateTemplate(tpl.htmlContent, variables);

  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || "Ditt Produkt <noreply@betakaroten.plus>";
    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      logger.info(TAG, "Outbound blocked (dev) — skipping offer email", {
        offerId,
        to: offer.customerEmail,
      });
      return { ok: true };
    }
    await client.emails.send({
      from,
      to: offer.customerEmail,
      subject,
      html,
    });
    logger.info(TAG, "Offer email sent", { offerId, to: offer.customerEmail });
    return { ok: true };
  } catch (err) {
    logger.error(TAG, "Offer email failed", {
      offerId,
      to: offer.customerEmail,
      error: String(err),
    });
    return { ok: false, reason: "send_failed" };
  }
}
