// Task #2789 — Bekreftelses-e-post på opprettet booking. Viser bord +
// forhåndsbestilte retter når booking er i restaurant-modus. Sender via
// Resend direkte (samme mønster som reminders.ts). Fail-soft: alle feil
// fanges av caller, vi returnerer bare boolean.

import { logger } from "../../logger";
import type { Booking, Service } from "@shared/schema";
import { buildBookingIcs } from "./ics";
import { buildSignedActionUrl } from "./signed-links";

const TAG = "BookingConfirmationEmail";

function publicBaseUrl(): string {
  return (
    process.env.STOREFRONT_PUBLIC_URL ||
    process.env.STOREFRONT_ADMIN_BASE_URL ||
    "http://localhost:5000"
  ).replace(/\/$/, "");
}

export interface ConfirmationEmailPayload {
  booking: Booking;
  service: Service;
  tableName: string | null;
  preorderLines: Array<{
    qty: number;
    snapshotName: string;
    unitPriceOre: number;
    note: string | null;
  }>;
}

export async function sendBookingConfirmationEmail(
  payload: ConfirmationEmailPayload,
): Promise<boolean> {
  const { booking, service, tableName, preorderLines } = payload;
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.SHIPPING_FROM_EMAIL || process.env.ADMIN_EMAIL;
  if (!apiKey || !fromEmail) {
    logger.debug(TAG, "Resend ikke konfigurert — skipper bekreftelses-e-post", {
      bookingId: booking.id,
    });
    return false;
  }

  const base = publicBaseUrl();
  const confirmUrl = `${base}/api/v1/bookings/${booking.id}/confirm?token=${booking.confirmToken ?? ""}`;
  const cancelUrl = `${base}/api/v1/bookings/${booking.id}/cancel?token=${booking.cancelToken ?? ""}`;
  const rescheduleUrl = buildSignedActionUrl(base, booking.id, "reschedule", {
    basePath: `/booking/endre?booking=${encodeURIComponent(booking.id)}`,
  });
  const icsUrl = `${base}/api/v1/bookings/${booking.id}/ics?token=${booking.confirmToken ?? ""}`;
  const when = booking.scheduledFor.toLocaleString("nb-NO", {
    timeZone: "Europe/Oslo",
    dateStyle: "full",
    timeStyle: "short",
  });

  const tableBlock = tableName
    ? `<p><strong>Bord:</strong> ${escapeHtml(tableName)}${
        booking.partySize ? ` (${booking.partySize} gjester)` : ""
      }</p>`
    : "";

  let preorderBlock = "";
  if (preorderLines.length > 0) {
    const rows = preorderLines
      .map((l) => {
        const priceKr = (l.unitPriceOre * l.qty) / 100;
        const noteSuffix = l.note ? ` <em>(${escapeHtml(l.note)})</em>` : "";
        return `<li>${l.qty}× ${escapeHtml(l.snapshotName)} — ${priceKr.toFixed(2)} kr${noteSuffix}</li>`;
      })
      .join("");
    const sumOre = preorderLines.reduce((acc, l) => acc + l.unitPriceOre * l.qty, 0);
    preorderBlock = `<p><strong>Forhåndsbestilt meny:</strong></p><ul>${rows}</ul><p>Sum forhåndsbestilling: ${(sumOre / 100).toFixed(2)} kr</p>`;
  }

  const html = `<p>Hei ${escapeHtml(booking.contactName)},</p>
<p>Takk for bestillingen din hos ${escapeHtml(service.name)}.</p>
<p><strong>Tidspunkt:</strong> ${escapeHtml(when)}</p>
${tableBlock}
${preorderBlock}
<p>
  <a href="${confirmUrl}">Bekreft</a> &nbsp;|&nbsp;
  <a href="${rescheduleUrl}">Endre tidspunkt</a> &nbsp;|&nbsp;
  <a href="${cancelUrl}">Avbestill</a>
</p>
<p><a href="${icsUrl}">Legg til i kalender (.ics)</a></p>`;

  const ics = buildBookingIcs({
    booking,
    service,
    organizerEmail: fromEmail,
    location: tableName,
    cancelUrl,
    rescheduleUrl,
  });
  const icsBase64 = Buffer.from(ics, "utf-8").toString("base64");

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: fromEmail,
      to: booking.contactEmail,
      subject: `Bekreftelse: ${service.name} ${when}`,
      html,
      attachments: [
        {
          filename: `booking-${booking.id}.ics`,
          content: icsBase64,
        },
      ],
    });
    if (result.error) throw new Error(result.error.message ?? "resend_error");
    return true;
  } catch (err) {
    logger.warn(TAG, "Resend bekreftelses-e-post feilet", {
      bookingId: booking.id,
      error: String(err),
    });
    return false;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
