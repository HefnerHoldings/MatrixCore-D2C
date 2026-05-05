// Task #1127 — Reminder-flush for `invoice_reminders`-rader med
// `kind='inkasso_notice'` som mangler `emailMessageId`. Inkasso-tikken
// (`server/services/billing/inkasso.ts`) oppretter raden, men sender
// IKKE e-post selv (krever en `sendEmail`-callback som scheduler-en
// ikke har gitt den). Denne flushen plukker derfor opp etterslepet:
// renderer `inkasso_notice`-malen via dispatcheren og persister
// Resend message-id på raden så vi aldri sender samme inkassovarsel
// to ganger (idempotens). Inkassoloven §9 krever at varselet sendes
// minst 14 dager før eventuell handoff til inkassopartner.

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { invoiceReminders, invoiceArchive } from "@shared/schema/billing";
import { invoices } from "@shared/schema/fronts";
import { customers } from "@shared/schema/orders";
import {
  sendOrderEmail,
  sendCustomerEmail,
  type EmailAttachment,
} from "../services/email/dispatcher";
import { logger } from "../logger";

export interface InvoiceReminderFlushResult {
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
}

function formatNok(ore: number | null | undefined): string {
  const v = (ore ?? 0) / 100;
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    minimumFractionDigits: 2,
  }).format(v);
}

function formatDateNb(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function readSnapshot<T extends Record<string, unknown>>(value: unknown): T {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as T;
  }
  return {} as T;
}

export async function processInvoiceRemindersFlush(
  opts: { limit?: number } = {},
): Promise<InvoiceReminderFlushResult> {
  const limit = opts.limit ?? 50;

  const rows = await db
    .select()
    .from(invoiceReminders)
    .where(
      and(
        eq(invoiceReminders.kind, "inkasso_notice"),
        eq(invoiceReminders.channel, "email"),
        isNull(invoiceReminders.emailMessageId),
      ),
    )
    .limit(limit);

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const reminder of rows) {
    const snapshot = readSnapshot<Record<string, unknown>>(reminder.snapshot);

    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, reminder.invoiceId))
      .limit(1);

    if (!invoice) {
      await db
        .update(invoiceReminders)
        .set({
          snapshot: {
            ...snapshot,
            flushSkipped: "invoice_not_found",
            flushAttemptedAt: new Date().toISOString(),
          },
        })
        .where(eq(invoiceReminders.id, reminder.id));
      skipped++;
      continue;
    }

    let firstName = "kunde";
    if (invoice.customerId) {
      const [customer] = await db
        .select({ firstName: customers.firstName })
        .from(customers)
        .where(eq(customers.id, invoice.customerId))
        .limit(1);
      if (customer?.firstName) firstName = customer.firstName;
    }

    const variables: Record<string, string> = {
      firstName,
      invoiceNumber: invoice.invoiceNumber ?? invoice.id,
      invoiceTotalFormatted: formatNok(invoice.amount),
      dueDate: formatDateNb(invoice.dueAt ?? null),
      noticeDeadline: formatDateNb(reminder.dueByLawAt ?? null),
      kid: typeof snapshot.kid === "string" ? (snapshot.kid as string) : "—",
      accountNumber:
        typeof snapshot.accountNumber === "string"
          ? (snapshot.accountNumber as string)
          : "1503 12 34567",
      supportEmail: process.env.SUPPORT_EMAIL ?? "support@vitapura.com",
      minSideUrl: `${process.env.PUBLIC_BASE_URL ?? "https://betakaroten.plus"}/min-side`,
    };

    // Slå opp arkivert PDF for fakturaen så kunden får selve regningen
    // som vedlegg (kreves for å betale via banking-app). Faller tilbake
    // til invoice.pdfUrl hvis arkiv-raden mangler. Hvis ingen PDF finnes
    // sendes varselet fortsatt — men uten vedlegg.
    const attachments: EmailAttachment[] = [];
    try {
      const [archive] = await db
        .select()
        .from(invoiceArchive)
        .where(eq(invoiceArchive.invoiceId, invoice.id))
        .limit(1);
      const pdfPath = archive?.pdfPath ?? invoice.pdfUrl ?? null;
      if (pdfPath) {
        attachments.push({
          kind: "invoice",
          pdfPath,
          pdfHash: archive?.pdfHash ?? undefined,
          filename: `Faktura-${invoice.invoiceNumber ?? invoice.id}.pdf`,
          metadata: {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber ?? null,
            reminderKind: "inkasso_notice",
          },
        });
      } else {
        logger.warn(
          "InvoiceReminderFlush",
          `inkasso_notice ${reminder.id}: ingen arkivert PDF for faktura ${invoice.id} — sender varsel uten vedlegg`,
        );
      }
    } catch (err) {
      logger.warn(
        "InvoiceReminderFlush",
        `inkasso_notice ${reminder.id}: feil ved oppslag av faktura-PDF — sender uten vedlegg: ${String(err)}`,
      );
    }

    try {
      let result;
      if (invoice.orderId) {
        result = await sendOrderEmail({
          kind: "inkasso_notice",
          orderId: invoice.orderId,
          variables,
          attachments: attachments.length > 0 ? attachments : undefined,
        });
      } else if (invoice.customerId) {
        result = await sendCustomerEmail({
          kind: "inkasso_notice",
          customerId: invoice.customerId,
          frontId: invoice.frontId ?? null,
          variables,
          attachments: attachments.length > 0 ? attachments : undefined,
        });
      } else {
        await db
          .update(invoiceReminders)
          .set({
            snapshot: {
              ...snapshot,
              flushSkipped: "no_recipient",
              flushAttemptedAt: new Date().toISOString(),
            },
          })
          .where(eq(invoiceReminders.id, reminder.id));
        skipped++;
        continue;
      }

      if (result.status === "sent" || result.status === "duplicate") {
        // 'duplicate' = email_outbox-raden eksisterte allerede (sendt før),
        // så vi ser den som vellykket og fanger message-id-en.
        const messageId =
          result.messageId ?? `outbox:${result.outboxId ?? "unknown"}`;
        await db
          .update(invoiceReminders)
          .set({
            emailMessageId: messageId,
            snapshot: {
              ...snapshot,
              flushedAt: new Date().toISOString(),
              dispatchStatus: result.status,
              outboxId: result.outboxId,
              recipientVariables: variables,
            },
          })
          .where(eq(invoiceReminders.id, reminder.id));
        sent++;
      } else if (result.status === "skipped") {
        await db
          .update(invoiceReminders)
          .set({
            snapshot: {
              ...snapshot,
              flushSkipped: result.reason ?? "engine_policy",
              flushAttemptedAt: new Date().toISOString(),
            },
          })
          .where(eq(invoiceReminders.id, reminder.id));
        skipped++;
      } else {
        await db
          .update(invoiceReminders)
          .set({
            snapshot: {
              ...snapshot,
              flushError: (result.reason ?? "send_failed").slice(0, 1000),
              flushAttemptedAt: new Date().toISOString(),
            },
          })
          .where(eq(invoiceReminders.id, reminder.id));
        failed++;
      }
    } catch (err) {
      await db
        .update(invoiceReminders)
        .set({
          snapshot: {
            ...snapshot,
            flushError: String(err).slice(0, 1000),
            flushAttemptedAt: new Date().toISOString(),
          },
        })
        .where(eq(invoiceReminders.id, reminder.id));
      failed++;
    }
  }

  if (rows.length > 0) {
    logger.info(
      "InvoiceReminderFlush",
      `inkasso_notice: ${rows.length} rader behandlet — ${sent} sendt, ${failed} feilet, ${skipped} skippet`,
    );
  }

  return { processed: rows.length, sent, failed, skipped };
}
