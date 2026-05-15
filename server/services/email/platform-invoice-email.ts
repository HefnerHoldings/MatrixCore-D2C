// Task #2387 — Platform-invoice email-sending. Sender plattform-faktura
// (vi → kunde-firma) som PDF-vedlegg via Resend. Bruker email_outbox-
// tabellen for sporing/idempotens og lagrer sendings-events på selve
// faktura-raden via recordInvoiceEvent. Faktura-eposter er IKKE bundet til
// orders-tabellen, derfor egen sendings-vei (sendOrderEmail krever orderId).

import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { emailOutbox, type EmailOutbox } from "@shared/schema";
import { logger } from "../../logger";
import { makeResend } from "../../lib/outbound-guard";
import {
  getInvoiceWithLines,
  renderInvoicePdf,
  recordInvoiceEvent,
  markInvoiceNotified,
} from "../platform-billing";
import { resolveFrontBrand } from "../front-brand";

const TAG = "PlatformInvoiceEmail";

export const PLATFORM_INVOICE_EMAIL_KIND = "platform_invoice_issued";
export const MAX_OUTBOX_ATTEMPTS = 5;

export interface PlatformInvoiceRecipient {
  email: string;
  name?: string | null;
  role?: "customer" | "internal";
}

export interface PlatformInvoiceSendResult {
  email: string;
  ok: boolean;
  outboxId: string | null;
  messageId: string | null;
  error?: string;
}

interface ResendCreds {
  apiKey: string;
  fromEmail: string;
}

let cachedCreds: ResendCreds | null = null;

async function getResendCredentials(): Promise<ResendCreds> {
  if (cachedCreds) return cachedCreds;
  const { requireConnectorSettings } = await import("../../lib/replit-connector");
  const settings = await requireConnectorSettings("resend");
  const apiKey = settings.api_key;
  if (!apiKey) throw new Error("Resend api_key missing");
  cachedCreds = {
    apiKey,
    fromEmail: settings.from_email ?? "MatrixCore <faktura@matrixcore.no>",
  };
  return cachedCreds;
}

/**
 * Beregn neste retry-tidspunkt med eksponentiell backoff (5 min × 2^n,
 * cap ved 24 t).
 */
export function nextRetryAt(attemptCount: number): Date {
  const base = 5 * 60 * 1000; // 5 minutter
  const max = 24 * 60 * 60 * 1000; // 24 timer
  const delay = Math.min(base * Math.pow(2, Math.max(0, attemptCount - 1)), max);
  return new Date(Date.now() + delay);
}

/**
 * Send PDF-en av en plattform-faktura via Resend. Skriver/oppdaterer
 * email_outbox-rad for sporing — én rad pr. (invoiceId, recipient).
 *
 * `forceResend=true` setter eksisterende rad tilbake til `queued`-tilstand
 * og sender på nytt selv om den allerede er `sent` (admin-handling
 * "Send på nytt" / resend).
 */
export async function sendPlatformInvoiceEmail(opts: {
  invoiceId: string;
  recipient: PlatformInvoiceRecipient;
  forceResend?: boolean;
}): Promise<PlatformInvoiceSendResult> {
  const { invoiceId, recipient, forceResend } = opts;
  const recipientEmail = recipient.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    return { email: recipientEmail, ok: false, outboxId: null, messageId: null, error: "invalid_email" };
  }

  const data = await getInvoiceWithLines(invoiceId);
  if (!data) {
    return { email: recipientEmail, ok: false, outboxId: null, messageId: null, error: "invoice_not_found" };
  }
  const { invoice, lines } = data;

  // Idempotens: én rad pr. (invoice, recipient). E_outbox sin UNIQUE er
  // (related_order_id, kind) og passer ikke her, så vi bruker
  // metadata.invoiceId + toEmail + kind for å finne eksisterende rad.
  const existingRows = await db
    .select()
    .from(emailOutbox)
    .where(and(
      eq(emailOutbox.kind, PLATFORM_INVOICE_EMAIL_KIND),
      eq(emailOutbox.toEmail, recipientEmail),
    ));
  const existing = existingRows.find((r) => {
    const meta = (r.metadata ?? {}) as { invoiceId?: string };
    return meta.invoiceId === invoiceId;
  }) ?? null;

  if (existing && !forceResend && (existing.status === "sent" || existing.status === "sending")) {
    return {
      email: recipientEmail,
      ok: true,
      outboxId: existing.id,
      messageId: existing.messageId ?? null,
    };
  }

  // Render PDF.
  let pdf: Buffer;
  try {
    const brand = await resolveFrontBrand();
    pdf = await renderInvoicePdf(invoice, lines, brand.brandName, brand.brandUrl);
  } catch (err) {
    const reason = `pdf_render_failed: ${String(err)}`.slice(0, 1000);
    logger.error(TAG, reason, { invoiceId });
    // Også PDF-render-feil skal telle som forsøk og respektere
    // dead-letter-grensen, ellers vil workeren retrye i evig tid hvis
    // render-koden er permanent ødelagt.
    const baseAttempt = existing?.attemptCount ?? 0;
    const attempt = baseAttempt + 1;
    const isDead = attempt >= MAX_OUTBOX_ATTEMPTS;
    const row = await upsertOutboxRow({
      existing,
      invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      recipient,
      status: isDead ? "dead_letter" : "failed",
      lastError: reason,
      messageId: null,
      attemptCount: attempt,
      scheduledFor: isDead ? (existing?.scheduledFor ?? null) : nextRetryAt(attempt),
    });
    await recordInvoiceEvent(invoiceId, "email_failed", `PDF-render feilet for ${recipientEmail} (forsøk ${attempt})`, {
      recipient: recipientEmail, error: reason, deadLetter: isDead, stage: "pdf_render",
    });
    return { email: recipientEmail, ok: false, outboxId: row.id, messageId: null, error: reason };
  }

  // Reservér outbox-rad i `sending`-tilstand.
  const sendingRow = await upsertOutboxRow({
    existing,
    invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    recipient,
    status: "sending",
    lastError: null,
    messageId: existing?.messageId ?? null,
  });

  // Bygg og send via Resend.
  let messageId: string | null = null;
  try {
    const creds = await getResendCredentials();
    const client = makeResend(creds.apiKey);
    const subject = `Faktura ${invoice.invoiceNumber} fra MatrixCore`;
    const greeting = recipient.name ? `Hei ${recipient.name},` : "Hei,";
    const totalKr = (Number(invoice.totalOre) / 100).toLocaleString("nb-NO", {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    const dueAt = invoice.dueAt instanceof Date
      ? invoice.dueAt
      : invoice.dueAt ? new Date(invoice.dueAt) : null;
    const dueLabel = dueAt ? dueAt.toISOString().slice(0, 10) : "—";
    const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,sans-serif;color:#1a1a1a;max-width:560px;margin:24px auto;padding:0 16px;line-height:1.5">
      <p>${escapeHtml(greeting)}</p>
      <p>Vedlagt finner du faktura <strong>${escapeHtml(invoice.invoiceNumber)}</strong>
        for perioden ${formatPeriod(invoice)} på <strong>kr ${escapeHtml(totalKr)}</strong>.</p>
      <p>Forfallsdato: <strong>${escapeHtml(dueLabel)}</strong><br>
        KID: <code>${escapeHtml(invoice.kid ?? "—")}</code></p>
      <p>Spørsmål? Svar på denne e-posten eller kontakt
        <a href="mailto:faktura@matrixcore.no">faktura@matrixcore.no</a>.</p>
      <p style="color:#888;font-size:12px;margin-top:24px">MatrixCore AS</p>
    </body></html>`;
    const result = await client.emails.send({
      from: creds.fromEmail,
      to: recipientEmail,
      subject,
      html,
      attachments: [{ filename: `Faktura-${invoice.invoiceNumber}.pdf`, content: pdf.toString("base64") }],
    });
    messageId = result?.data?.id ?? null;
    if (messageId === "blocked_dev") {
      // Dev-environment outbound block (outbound-guard) — markér som
      // blokkert men ikke som feil, så queue-worker ikke retrier.
      await db.update(emailOutbox).set({
        status: "blocked_dev",
        messageId: null,
        attemptCount: sql`${emailOutbox.attemptCount} + 1`,
        sentAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(emailOutbox.id, sendingRow.id));
      return { email: recipientEmail, ok: true, outboxId: sendingRow.id, messageId: null };
    }
  } catch (err) {
    const reason = String(err).slice(0, 1000);
    logger.error(TAG, "Resend send failed", { invoiceId, recipientEmail, err: reason });
    const attempt = (sendingRow.attemptCount ?? 0) + 1;
    const isDead = attempt >= MAX_OUTBOX_ATTEMPTS;
    await db.update(emailOutbox).set({
      status: isDead ? "dead_letter" : "failed",
      lastError: reason,
      attemptCount: attempt,
      scheduledFor: isDead ? sendingRow.scheduledFor : nextRetryAt(attempt),
      updatedAt: new Date(),
    }).where(eq(emailOutbox.id, sendingRow.id));
    await recordInvoiceEvent(invoiceId, "email_failed", `E-post til ${recipientEmail} feilet (forsøk ${attempt})`, {
      recipient: recipientEmail, error: reason, deadLetter: isDead,
    });
    return { email: recipientEmail, ok: false, outboxId: sendingRow.id, messageId: null, error: reason };
  }

  await db.update(emailOutbox).set({
    status: "sent",
    messageId,
    sentAt: new Date(),
    attemptCount: sql`${emailOutbox.attemptCount} + 1`,
    lastError: null,
    updatedAt: new Date(),
  }).where(eq(emailOutbox.id, sendingRow.id));

  await recordInvoiceEvent(invoiceId, "email_sent", `Faktura sendt til ${recipientEmail}`, {
    recipient: recipientEmail, messageId, role: recipient.role ?? "customer",
  });
  await markInvoiceNotified(invoiceId, [recipientEmail]).catch((err) =>
    logger.warn(TAG, "markInvoiceNotified failed", { invoiceId, err: String(err) }));

  return { email: recipientEmail, ok: true, outboxId: sendingRow.id, messageId };
}

async function upsertOutboxRow(args: {
  existing: EmailOutbox | null;
  invoiceId: string;
  invoiceNumber: string;
  recipient: PlatformInvoiceRecipient;
  status: string;
  lastError: string | null;
  messageId: string | null;
  attemptCount?: number;
  scheduledFor?: Date | null;
}): Promise<EmailOutbox> {
  const meta = {
    invoiceId: args.invoiceId,
    invoiceNumber: args.invoiceNumber,
    recipientRole: args.recipient.role ?? "customer",
  };
  if (args.existing) {
    const patch: Record<string, unknown> = {
      status: args.status,
      lastError: args.lastError,
      messageId: args.messageId,
      toName: args.recipient.name ?? args.existing.toName,
      metadata: meta,
      updatedAt: new Date(),
    };
    if (args.attemptCount !== undefined) patch.attemptCount = args.attemptCount;
    if (args.scheduledFor !== undefined) patch.scheduledFor = args.scheduledFor;
    const [updated] = await db.update(emailOutbox).set(patch).where(eq(emailOutbox.id, args.existing.id)).returning();
    return updated;
  }
  const [created] = await db.insert(emailOutbox).values({
    toEmail: args.recipient.email,
    toName: args.recipient.name ?? null,
    subject: `Faktura ${args.invoiceNumber} fra MatrixCore`,
    bodyHtml: null,
    status: args.status,
    templateKey: PLATFORM_INVOICE_EMAIL_KIND,
    kind: PLATFORM_INVOICE_EMAIL_KIND,
    lastError: args.lastError,
    messageId: args.messageId,
    metadata: meta,
    ...(args.attemptCount !== undefined ? { attemptCount: args.attemptCount } : {}),
    ...(args.scheduledFor !== undefined ? { scheduledFor: args.scheduledFor } : {}),
  }).returning();
  return created;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function formatPeriod(invoice: { periodStart: Date | string; periodEnd: Date | string }): string {
  const s = invoice.periodStart instanceof Date ? invoice.periodStart : new Date(invoice.periodStart);
  const e = invoice.periodEnd instanceof Date ? invoice.periodEnd : new Date(invoice.periodEnd);
  return `${s.toISOString().slice(0, 10)} – ${e.toISOString().slice(0, 10)}`;
}
