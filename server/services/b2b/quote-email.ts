// Task #2441 (Kategori D) — Send tilbud via Resend.
//
// Bruker Resend-konnektoren direkte (samme mønster som
// `server/services/email/dispatcher.ts`). Sender HTML-tilbud + PDF-vedlegg
// hvis tilgjengelig, og link til /portal/quotes/<token>.

import { logger } from "../../logger";
import type { B2bQuote, B2bQuoteLine } from "@shared/schema";
import { renderQuoteHtml, renderQuotePdfBuffer } from "./quote-pdf";

const TAG = "QuoteEmail";

export interface SendQuoteEmailInput {
  quote: B2bQuote;
  lines: B2bQuoteLine[];
  toEmail: string;
  toName?: string | null;
  businessAccount?: { name: string; orgNumber?: string | null } | null;
  publicPortalUrl?: string | null;
  attachPdf?: boolean;
  /** Override for unit/integration tests. */
  resendApiKey?: string;
  fromAddress?: string;
}

export interface SendQuoteEmailResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

async function getResendCredentials(): Promise<{ apiKey: string; from: string } | null> {
  try {
    const { requireConnectorSettings } = await import("../../lib/replit-connector");
    const settings = await requireConnectorSettings("resend");
    if (!settings.api_key) return null;
    return {
      apiKey: settings.api_key,
      from: settings.from_email ?? "MatrixCORE <noreply@matrixcore.local>",
    };
  } catch {
    if (process.env.RESEND_API_KEY) {
      return {
        apiKey: process.env.RESEND_API_KEY,
        from: process.env.RESEND_FROM_EMAIL ?? "MatrixCORE <noreply@matrixcore.local>",
      };
    }
    return null;
  }
}

export async function sendQuoteEmail(input: SendQuoteEmailInput): Promise<SendQuoteEmailResult> {
  const creds = input.resendApiKey
    ? { apiKey: input.resendApiKey, from: input.fromAddress ?? "MatrixCORE <noreply@matrixcore.local>" }
    : await getResendCredentials();
  if (!creds) {
    return { ok: false, error: "Resend ikke konfigurert" };
  }

  const html = renderQuoteHtml({
    quote: input.quote,
    lines: input.lines,
    businessAccount: input.businessAccount,
    publicPortalUrl: input.publicPortalUrl,
  });

  let attachments: Array<{ filename: string; content: string }> | undefined;
  if (input.attachPdf !== false) {
    const pdf = await renderQuotePdfBuffer({
      quote: input.quote,
      lines: input.lines,
      businessAccount: input.businessAccount,
      publicPortalUrl: input.publicPortalUrl,
    });
    if (pdf) {
      attachments = [{
        filename: `${input.quote.quoteNumber}.pdf`,
        content: pdf.toString("base64"),
      }];
    }
  }

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(creds.apiKey);
    const result = await resend.emails.send({
      from: input.fromAddress ?? creds.from,
      to: input.toName ? `${input.toName} <${input.toEmail}>` : input.toEmail,
      subject: `Tilbud ${input.quote.quoteNumber}`,
      html,
      attachments,
    });
    if (result.error) {
      return { ok: false, error: result.error.message ?? String(result.error) };
    }
    return { ok: true, messageId: result.data?.id };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, "Klarte ikke sende tilbud via Resend", { error });
    return { ok: false, error };
  }
}
