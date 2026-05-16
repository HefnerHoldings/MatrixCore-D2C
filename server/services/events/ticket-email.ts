// Task #2490 — QR-billett-bekreftelse på e-post.
//
// QR-koden genereres lokalt med `qrcode`-pakken og sendes som inline
// vedlegg (cid) via Resend — slik at `qrToken` aldri lekker til en
// tredjeparts QR-tjeneste. Fail-soft: feiler vi her, loggføres det,
// men kjøpet rulles ikke tilbake.

import { logger } from "../../logger";
import type { Ticket } from "@shared/schema";

const TAG = "TicketEmail";

function publicBaseUrl(): string {
  return (
    process.env.STOREFRONT_PUBLIC_URL ||
    process.env.STOREFRONT_ADMIN_BASE_URL ||
    "http://localhost:5000"
  ).replace(/\/$/, "");
}

async function renderQrPng(token: string): Promise<Buffer> {
  const QR = await import("qrcode");
  return QR.toBuffer(token, { type: "png", width: 320, margin: 1 });
}

export interface SendTicketsEmailInput {
  to: string;
  holderName: string;
  eventName: string;
  eventStartsAt: Date;
  venueName?: string | null;
  tickets: Pick<Ticket, "id" | "qrToken">[];
}

export async function sendTicketConfirmationEmail(input: SendTicketsEmailInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.SHIPPING_FROM_EMAIL || process.env.ADMIN_EMAIL;
  if (!apiKey || !fromEmail) {
    logger.debug(TAG, "Resend ikke konfigurert — skipper e-post");
    return false;
  }
  try {
    const base = publicBaseUrl();
    const when = input.eventStartsAt.toLocaleString("nb-NO", {
      timeZone: "Europe/Oslo",
      dateStyle: "full",
      timeStyle: "short",
    });
    const venue = input.venueName ? `<p><strong>Sted:</strong> ${input.venueName}</p>` : "";

    const attachments: Array<{ filename: string; content: Buffer; content_id?: string }> = [];
    for (const t of input.tickets) {
      const png = await renderQrPng(t.qrToken);
      attachments.push({ filename: `qr-${t.id}.png`, content: png, content_id: `qr-${t.id}` });
    }
    // PDF-vedlegg med alle billettene — én A4-side pr billett.
    try {
      const { renderTicketsPdf } = await import("./ticket-pdf");
      const pdf = await renderTicketsPdf(
        input.tickets.map((t) => ({
          eventName: input.eventName,
          eventStartsAt: input.eventStartsAt,
          venueName: input.venueName ?? null,
          ticketTypeName: "Billett",
          holderName: input.holderName,
          qrToken: t.qrToken,
          ticketId: t.id,
        })),
      );
      attachments.push({ filename: "billetter.pdf", content: pdf });
    } catch (err: unknown) {
      logger.warn(TAG, "PDF-generering feilet — fortsetter uten", { error: String(err) });
    }

    const ticketsHtml = input.tickets
      .map((t, i) => {
        const link = `${base}/min-side/billetter/${t.id}?token=${encodeURIComponent(t.qrToken)}`;
        return `
<div style="border:1px solid #ddd;border-radius:8px;padding:16px;margin:12px 0;text-align:center">
  <p style="margin:0 0 8px"><strong>Billett ${i + 1} av ${input.tickets.length}</strong></p>
  <img src="cid:qr-${t.id}" alt="QR" width="240" height="240" />
  <p style="margin:8px 0 0"><a href="${link}">Vis i nettleser</a></p>
</div>`;
      })
      .join("");
    const html = `<div style="font-family:system-ui;max-width:560px;margin:0 auto">
<h2>Takk, ${input.holderName}!</h2>
<p>Her er billettene dine til <strong>${input.eventName}</strong>.</p>
<p><strong>Dato:</strong> ${when}</p>
${venue}
${ticketsHtml}
<p style="color:#666;font-size:13px">Vis QR-koden ved inngang. Den fungerer fra mobil eller utskrift.</p>
</div>`;
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from: fromEmail,
      to: input.to,
      subject: `Billett: ${input.eventName}`,
      html,
      attachments,
    });
    if (result.error) throw new Error(result.error.message ?? "resend_error");
    return true;
  } catch (err: unknown) {
    logger.warn(TAG, "QR-billett-e-post feilet", { error: String(err) });
    return false;
  }
}
