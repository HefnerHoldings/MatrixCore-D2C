// Task #1127 — Reminder-flush for `invoice_reminders`-rader med
// `kind='inkasso_notice'` som mangler `emailMessageId`. Inkasso-tikken
// (`server/services/billing/inkasso.ts`) oppretter raden, men sender
// IKKE e-post selv (krever en `sendEmail`-callback som scheduler-en
// ikke har gitt den). Denne flushen plukker derfor opp etterslepet:
// renderer `inkasso_notice`-malen via dispatcheren og persister
// Resend message-id på raden så vi aldri sender samme inkassovarsel
// to ganger (idempotens). Inkassoloven §9 krever at varselet sendes
// minst 14 dager før eventuell handoff til inkassopartner.
//
// Task #1142 — Forbigående feil (Resend nede, render-feil) skal IKKE
// la raden bli liggende uten retry. Etter en feil oppdateres
// `retryCount` og `nextRetryAt` (15min/1h/6h backoff). Raden plukkes
// opp igjen når `nextRetryAt <= NOW()`. Etter MAX_ATTEMPTS markeres
// raden permanent feilet (`snapshot.flushFinalFailedAt` settes) og
// daglig alert-jobben varsler driftsteamet — kritisk fordi inkasso-
// varselet er lovpålagt og 14-dagers-fristen tikker.

import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import { invoiceReminders, invoiceArchive } from "@shared/schema/billing";
import { invoices } from "@shared/schema/fronts";
import { customers, orders } from "@shared/schema/orders";
import {
  sendOrderEmail,
  sendCustomerEmail,
  type EmailAttachment,
  type EmailDispatchResult,
  type SendOrderEmailArgs,
  type SendCustomerEmailArgs,
} from "../services/email/dispatcher";
import { signedArchiveUrl } from "../services/billing/archive";
import { logger } from "../logger";
import { computeRetryDecision, MAX_ATTEMPTS } from "./retry-policy";
import { regenerateAndArchiveInvoicePdf } from "../services/billing/pdf-regen";
import { buildSingleAmountVar } from "../email";

// Task #1144 — TTL for signert nedlastingslenke i inkasso-varsel-mailen.
// 7 dager dekker normal lese-/oppfølgingsfrist uten å gi evig tilgang.
const INKASSO_PDF_DOWNLOAD_TTL_SEC = 7 * 24 * 60 * 60;

// Task #1147 — DI-seam så integrasjonstester kan injisere mock-sendere
// for både ordre- og kunde-bundne inkasso-mailer uten å treffe Resend.
// Default holder produksjons-stien uendret.
export type InkassoOrderEmailSender = (args: SendOrderEmailArgs) => Promise<EmailDispatchResult>;
export type InkassoCustomerEmailSender = (args: SendCustomerEmailArgs) => Promise<EmailDispatchResult>;

export interface InvoiceReminderFlushResult {
  processed: number;
  sent: number;
  failed: number;
  retried: number;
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

async function markFinalFailed(
  reminderId: string,
  snapshot: Record<string, unknown>,
  errorMessage: string,
  attempts: number,
): Promise<void> {
  await db
    .update(invoiceReminders)
    .set({
      retryCount: attempts,
      nextRetryAt: null,
      snapshot: {
        ...snapshot,
        flushError: errorMessage.slice(0, 1000),
        flushFinalFailedAt: new Date().toISOString(),
        attempts,
      },
    })
    .where(eq(invoiceReminders.id, reminderId));
}

async function scheduleRetry(
  reminderId: string,
  snapshot: Record<string, unknown>,
  errorMessage: string,
  nextRetryCount: number,
  nextRetryAt: Date,
): Promise<void> {
  await db
    .update(invoiceReminders)
    .set({
      retryCount: nextRetryCount,
      nextRetryAt,
      snapshot: {
        ...snapshot,
        flushError: errorMessage.slice(0, 1000),
        flushAttemptedAt: new Date().toISOString(),
        attempts: nextRetryCount,
      },
    })
    .where(eq(invoiceReminders.id, reminderId));
}

async function handleFailure(
  reminderId: string,
  snapshot: Record<string, unknown>,
  errorMessage: string,
  currentRetryCount: number,
  now: Date,
): Promise<"retried" | "failed"> {
  const decision = computeRetryDecision(currentRetryCount, now);
  if (decision.shouldRetry && decision.nextRetryAt) {
    await scheduleRetry(reminderId, snapshot, errorMessage, decision.nextRetryCount, decision.nextRetryAt);
    return "retried";
  }
  await markFinalFailed(reminderId, snapshot, errorMessage, decision.nextRetryCount);
  return "failed";
}

export async function processInvoiceRemindersFlush(
  opts: {
    limit?: number;
    now?: Date;
    orderEmailSender?: InkassoOrderEmailSender;
    customerEmailSender?: InkassoCustomerEmailSender;
  } = {},
): Promise<InvoiceReminderFlushResult> {
  const limit = opts.limit ?? 50;
  const now = opts.now ?? new Date();
  const orderEmailSender: InkassoOrderEmailSender = opts.orderEmailSender ?? sendOrderEmail;
  const customerEmailSender: InkassoCustomerEmailSender = opts.customerEmailSender ?? sendCustomerEmail;

  const rows = await db
    .select()
    .from(invoiceReminders)
    .where(
      and(
        // Task #950 — flushen håndterer nå både vennlig påminnelse
        // (`reminder_1`) og lov-pålagt §9-varsel (`inkasso_notice`) på
        // e-post-stien. Begge bruker samme dispatcher + render-pipeline,
        // og deler dermed valuta-formatering via `invoiceTotalFormatted`.
        or(
          eq(invoiceReminders.kind, "inkasso_notice"),
          eq(invoiceReminders.kind, "reminder_1"),
        ),
        eq(invoiceReminders.channel, "email"),
        isNull(invoiceReminders.emailMessageId),
        // Hopp over rader som har gitt opp (retryCount >= MAX) — de
        // fanges av daily-alert-jobben i stedet for å re-sende seg sjøl.
        sql`${invoiceReminders.retryCount} < ${MAX_ATTEMPTS}`,
        or(
          isNull(invoiceReminders.nextRetryAt),
          lte(invoiceReminders.nextRetryAt, now),
        ),
      ),
    )
    .limit(limit);

  let sent = 0;
  let failed = 0;
  let retried = 0;
  let skipped = 0;

  for (const reminder of rows) {
    const snapshot = readSnapshot<Record<string, unknown>>(reminder.snapshot);
    const currentRetryCount = reminder.retryCount ?? 0;

    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, reminder.invoiceId))
      .limit(1);

    if (!invoice) {
      // Permanent skip — fakturaen er borte, retry hjelper ikke.
      await db
        .update(invoiceReminders)
        .set({
          nextRetryAt: null,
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

    // Task #992 — Hent ordrens displayCurrency/locale så inkasso-varselet
    // viser beløpet i kundens visningsvaluta (med NOK i parens), samme
    // mønster som order_confirmation/refund_receipt/invoice_issued.
    // Beholder `invoiceTotal` (ren NOK-streng) som ufarlig back-compat-
    // token for admin-redigerte maler som fortsatt bruker «kr {{invoiceTotal}}».
    let baseCcy: string = invoice.currency ?? "NOK";
    let displayCcy: string | null = null;
    let displayLocale = "nb-NO";
    if (invoice.orderId) {
      const [order] = await db
        .select({
          currency: orders.currency,
          displayCurrency: orders.displayCurrency,
          displayLocale: orders.displayLocale,
        })
        .from(orders)
        .where(eq(orders.id, invoice.orderId))
        .limit(1);
      if (order) {
        baseCcy = order.currency ?? baseCcy;
        displayCcy = order.displayCurrency ?? null;
        displayLocale = order.displayLocale ?? displayLocale;
      }
    }

    let invoiceTotalFormatted = formatNok(invoice.amount);
    try {
      invoiceTotalFormatted = await buildSingleAmountVar({
        amountMinor: Number(invoice.amount ?? 0),
        orderCurrency: baseCcy,
        displayCurrency: displayCcy,
        locale: displayLocale,
      });
    } catch (err) {
      logger.warn(
        "InvoiceReminderFlush",
        `inkasso_notice ${reminder.id}: invoiceTotalFormatted build feilet — faller tilbake til NOK-format: ${String(err)}`,
      );
    }

    const invoiceTotalPlain = ((Number(invoice.amount ?? 0)) / 100).toLocaleString("nb-NO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

    const variables: Record<string, string> = {
      firstName,
      invoiceNumber: invoice.invoiceNumber ?? invoice.id,
      invoiceTotal: invoiceTotalPlain,
      invoiceTotalFormatted,
      dueDate: formatDateNb(invoice.dueAt ?? null),
      noticeDeadline: formatDateNb(reminder.dueByLawAt ?? null),
      kid: typeof snapshot.kid === "string" ? (snapshot.kid as string) : "—",
      accountNumber:
        typeof snapshot.accountNumber === "string"
          ? (snapshot.accountNumber as string)
          : "1503 12 34567",
      supportEmail: process.env.SUPPORT_EMAIL ?? "support@vitapura.com",
      minSideUrl: `${process.env.PUBLIC_BASE_URL ?? "https://betakaroten.plus"}/min-side`,
      // Task #1144 — Tom streng som default. Templaten bruker både
      // `invoicePdfUrl` (rå URL) og `invoicePdfDownloadBlock` (ferdig
      // HTML-CTA). Når URL-en mangler — arkivet er ikke skrevet enda
      // eller signering feilet — settes block-en til tom streng så
      // mailen ikke får en død "Last ned"-knapp. Vår
      // `interpolateTemplate` har ingen if/else, så vi pre-renderer
      // hele CTA-blokka her i jobben.
      invoicePdfUrl: "",
      invoicePdfDownloadBlock: "",
    };

    // Slå opp arkivert PDF for fakturaen så kunden får selve regningen
    // som vedlegg (kreves for å betale via banking-app). Faller tilbake
    // til invoice.pdfUrl hvis arkiv-raden mangler. Hvis BÅDE arkiv og
    // pdfUrl mangler (eldre fakturaer fra før Task #455, eller hvor
    // PDF-genereringen feilet ved utstedelse), regenererer vi PDF-en
    // on-demand via `regenerateAndArchiveInvoicePdf` (Task #1145) slik
    // at varselet får selve regningen vedlagt. Ved feil her sendes
    // varselet uten vedlegg som siste utvei.
    //
    // Task #1144 — I tillegg minter vi en kortlevd signert GET-URL for
    // selve arkiv-PDF-en så kunden kan laste den ned direkte fra mailen
    // (mobile webmail-klienter skjuler vedlegg). Vi har kun signert URL
    // for arkiv-rader (ikke `invoice.pdfUrl`-fallback, som allerede er
    // en hvilken-som-helst URL og ikke krever signering).
    const attachments: EmailAttachment[] = [];
    try {
      const [archive] = await db
        .select()
        .from(invoiceArchive)
        .where(eq(invoiceArchive.invoiceId, invoice.id))
        .limit(1);
      let pdfPath = archive?.pdfPath ?? invoice.pdfUrl ?? null;
      let pdfHash: string | undefined = archive?.pdfHash ?? undefined;
      if (!pdfPath) {
        try {
          const regen = await regenerateAndArchiveInvoicePdf(invoice.id);
          pdfPath = regen.pdfPath;
          pdfHash = regen.pdfHash;
          logger.info(
            "InvoiceReminderFlush",
            `${reminder.kind} ${reminder.id}: PDF for faktura ${invoice.id} regenerert og arkivert (${regen.byteLength} bytes)`,
          );
        } catch (regenErr) {
          logger.warn(
            "InvoiceReminderFlush",
            `${reminder.kind} ${reminder.id}: re-render av faktura-PDF for ${invoice.id} feilet — sender uten vedlegg: ${String(regenErr)}`,
          );
        }
      }
      if (pdfPath) {
        attachments.push({
          kind: "invoice",
          pdfPath,
          pdfHash,
          filename: `Faktura-${invoice.invoiceNumber ?? invoice.id}.pdf`,
          metadata: {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber ?? null,
            reminderKind: reminder.kind,
          },
        });
      } else {
        logger.warn(
          "InvoiceReminderFlush",
          `${reminder.kind} ${reminder.id}: ingen arkivert PDF for faktura ${invoice.id} — sender varsel uten vedlegg`,
        );
      }

      if (archive?.pdfPath) {
        try {
          variables.invoicePdfUrl = await signedArchiveUrl(
            archive.pdfPath,
            INKASSO_PDF_DOWNLOAD_TTL_SEC,
          );
        } catch (signErr) {
          logger.warn(
            "InvoiceReminderFlush",
            `${reminder.kind} ${reminder.id}: kunne ikke signere nedlastings-URL for ${archive.pdfPath} — sender uten lenke: ${String(signErr)}`,
          );
        }
      } else if (invoice.pdfUrl) {
        // Fallback: bruk eksisterende pdfUrl direkte (allerede en delbar URL).
        variables.invoicePdfUrl = invoice.pdfUrl;
      }

      if (variables.invoicePdfUrl) {
        variables.invoicePdfDownloadBlock = `<div style="text-align:center;margin:0 0 18px"><a href="${variables.invoicePdfUrl}" style="display:inline-block;background:#fff;color:#1C1C1C;border:1px solid #1C1C1C;padding:11px 26px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Last ned faktura (PDF)</a></div>`;
      }
    } catch (err) {
      logger.warn(
        "InvoiceReminderFlush",
        `${reminder.kind} ${reminder.id}: feil ved oppslag av faktura-PDF — sender uten vedlegg: ${String(err)}`,
      );
    }

    try {
      let result;
      // Task #950 — `kind` videreføres fra raden (reminder_1 eller
      // inkasso_notice) så dispatcher resolver riktig template-type.
      const dispatchKind = reminder.kind;
      if (invoice.orderId) {
        result = await orderEmailSender({
          kind: dispatchKind,
          orderId: invoice.orderId,
          variables,
          attachments: attachments.length > 0 ? attachments : undefined,
        });
      } else if (invoice.customerId) {
        result = await customerEmailSender({
          kind: dispatchKind,
          customerId: invoice.customerId,
          frontId: invoice.frontId ?? null,
          variables,
          attachments: attachments.length > 0 ? attachments : undefined,
        });
      } else {
        await db
          .update(invoiceReminders)
          .set({
            nextRetryAt: null,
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
            nextRetryAt: null,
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
            nextRetryAt: null,
            snapshot: {
              ...snapshot,
              flushSkipped: result.reason ?? "engine_policy",
              flushAttemptedAt: new Date().toISOString(),
            },
          })
          .where(eq(invoiceReminders.id, reminder.id));
        skipped++;
      } else {
        const outcome = await handleFailure(
          reminder.id,
          snapshot,
          result.reason ?? "send_failed",
          currentRetryCount,
          now,
        );
        if (outcome === "retried") retried++;
        else failed++;
      }
    } catch (err) {
      const outcome = await handleFailure(reminder.id, snapshot, String(err), currentRetryCount, now);
      if (outcome === "retried") retried++;
      else failed++;
    }
  }

  if (rows.length > 0) {
    logger.info(
      "InvoiceReminderFlush",
      `invoice_reminders flush: ${rows.length} rader behandlet — ${sent} sendt, ${retried} schedulert for retry, ${failed} permanent feilet, ${skipped} skippet`,
    );
  }

  return { processed: rows.length, sent, failed, retried, skipped };
}

/** Eksportert for daily-alert-jobben: inkasso-rader som har gitt opp
 *  etter MAX_ATTEMPTS forsøk. Filtrerer på `retryCount >= MAX` OG at
 *  `emailMessageId` fortsatt er null (dvs. utsending aldri lyktes). */
export async function listFinalFailedInkassoReminders(opts: { limit?: number } = {}) {
  const limit = opts.limit ?? 100;
  return db
    .select({
      id: invoiceReminders.id,
      invoiceId: invoiceReminders.invoiceId,
      kind: invoiceReminders.kind,
      retryCount: invoiceReminders.retryCount,
      dueByLawAt: invoiceReminders.dueByLawAt,
      snapshot: invoiceReminders.snapshot,
      createdAt: invoiceReminders.createdAt,
    })
    .from(invoiceReminders)
    .where(
      and(
        eq(invoiceReminders.kind, "inkasso_notice"),
        isNull(invoiceReminders.emailMessageId),
        sql`${invoiceReminders.retryCount} >= ${MAX_ATTEMPTS}`,
      ),
    )
    .limit(limit);
}

// Task #1149 — Rikere variant for Utboks-UI: joiner mot invoices +
// customers så driftsteamet ser hvilken faktura/kunde som er rammet
// uten ekstra oppslag. Brukes av `/api/admin/collections/inkasso-final-failed`.
export interface FinalFailedInkassoRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  amount: number | null;
  retryCount: number;
  dueByLawAt: string | null;
  createdAt: string | null;
  flushError: string | null;
  flushFinalFailedAt: string | null;
}

export async function listFinalFailedInkassoRemindersForUi(
  opts: { limit?: number } = {},
): Promise<FinalFailedInkassoRow[]> {
  const limit = opts.limit ?? 100;
  const rows = await db
    .select({
      id: invoiceReminders.id,
      invoiceId: invoiceReminders.invoiceId,
      retryCount: invoiceReminders.retryCount,
      dueByLawAt: invoiceReminders.dueByLawAt,
      snapshot: invoiceReminders.snapshot,
      createdAt: invoiceReminders.createdAt,
      invoiceNumber: invoices.invoiceNumber,
      amount: invoices.amount,
      customerId: invoices.customerId,
      firstName: customers.firstName,
      lastName: customers.lastName,
    })
    .from(invoiceReminders)
    .leftJoin(invoices, eq(invoices.id, invoiceReminders.invoiceId))
    .leftJoin(customers, eq(customers.id, invoices.customerId))
    .where(
      and(
        eq(invoiceReminders.kind, "inkasso_notice"),
        isNull(invoiceReminders.emailMessageId),
        sql`${invoiceReminders.retryCount} >= ${MAX_ATTEMPTS}`,
      ),
    )
    .orderBy(sql`${invoiceReminders.createdAt} DESC`)
    .limit(limit);

  return rows.map((r) => {
    const snap = readSnapshot<Record<string, unknown>>(r.snapshot);
    const flushError = typeof snap.flushError === "string" ? (snap.flushError as string) : null;
    const flushFinalFailedAt =
      typeof snap.flushFinalFailedAt === "string" ? (snap.flushFinalFailedAt as string) : null;
    const fullName = [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || null;
    return {
      id: r.id,
      invoiceId: r.invoiceId,
      invoiceNumber: r.invoiceNumber ?? null,
      customerId: r.customerId ?? null,
      customerName: fullName,
      amount: typeof r.amount === "number" ? r.amount : r.amount != null ? Number(r.amount) : null,
      retryCount: r.retryCount ?? 0,
      dueByLawAt: r.dueByLawAt ? r.dueByLawAt.toISOString() : null,
      createdAt: r.createdAt ? r.createdAt.toISOString() : null,
      flushError,
      flushFinalFailedAt,
    };
  });
}

// Task #1149 — Manuell re-trigger for inkasso-rader som flush-jobben har
// gitt opp (retryCount >= MAX_ATTEMPTS OG emailMessageId IS NULL). Speiler
// `requeueFinalFailedCommunicationLog` for AI win-back-rader: resetter
// retryCount=0 og nextRetryAt=null, og fjerner `flushFinalFailedAt`/
// `flushError`/`alertedAt` fra snapshot så raden plukkes opp som ny ved
// neste flush-kjøring og daily-alert ikke hopper over evt. ny feil.
// Returnerer raden hvis den faktisk var "gitt opp", ellers undefined.
export async function requeueFinalFailedInkassoReminder(
  reminderId: string,
): Promise<
  | { id: string; retryCount: number; nextRetryAt: Date | null }
  | undefined
> {
  const [existing] = await db
    .select()
    .from(invoiceReminders)
    .where(eq(invoiceReminders.id, reminderId))
    .limit(1);
  if (!existing) return undefined;
  if (existing.kind !== "inkasso_notice") return undefined;
  if (existing.emailMessageId != null) return undefined;
  if ((existing.retryCount ?? 0) < MAX_ATTEMPTS) return undefined;

  const snap = readSnapshot<Record<string, unknown>>(existing.snapshot);
  const {
    flushFinalFailedAt: _final,
    flushError: _err,
    alertedAt: _alert,
    ...keepSnap
  } = snap;
  void _final; void _err; void _alert;

  const [row] = await db
    .update(invoiceReminders)
    .set({
      retryCount: 0,
      nextRetryAt: null,
      snapshot: {
        ...keepSnap,
        requeuedAt: new Date().toISOString(),
      },
    })
    .where(eq(invoiceReminders.id, reminderId))
    .returning({
      id: invoiceReminders.id,
      retryCount: invoiceReminders.retryCount,
      nextRetryAt: invoiceReminders.nextRetryAt,
    });
  return row;
}

// Task #1153 — SMS-purringer (kind='reminder_1', channel='sms') deler
// samme retry/backoff-state (retryCount/nextRetryAt) som e-post-radene,
// men har ingen `emailMessageId` å sjekke for "sendt ok" — vi bruker
// derfor `retryCount >= MAX_ATTEMPTS` som "gitt opp"-signalet (samme
// terskel som flush-jobben gir opp på). Returnerer en UI-vennlig form
// som joiner mot invoices + customers så driftsteamet ser hvilken
// faktura/kunde som er rammet uten ekstra oppslag.
export interface FinalFailedSmsReminderRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: number | null;
  retryCount: number;
  createdAt: string | null;
  flushError: string | null;
  flushFinalFailedAt: string | null;
}

export async function listFinalFailedSmsRemindersForUi(
  opts: { limit?: number } = {},
): Promise<FinalFailedSmsReminderRow[]> {
  const limit = opts.limit ?? 100;
  const rows = await db
    .select({
      id: invoiceReminders.id,
      invoiceId: invoiceReminders.invoiceId,
      retryCount: invoiceReminders.retryCount,
      snapshot: invoiceReminders.snapshot,
      createdAt: invoiceReminders.createdAt,
      invoiceNumber: invoices.invoiceNumber,
      amount: invoices.amount,
      customerId: invoices.customerId,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
    })
    .from(invoiceReminders)
    .leftJoin(invoices, eq(invoices.id, invoiceReminders.invoiceId))
    .leftJoin(customers, eq(customers.id, invoices.customerId))
    .where(
      and(
        eq(invoiceReminders.kind, "reminder_1"),
        eq(invoiceReminders.channel, "sms"),
        sql`${invoiceReminders.retryCount} >= ${MAX_ATTEMPTS}`,
      ),
    )
    .orderBy(sql`${invoiceReminders.createdAt} DESC`)
    .limit(limit);

  return rows.map((r) => {
    const snap = readSnapshot<Record<string, unknown>>(r.snapshot);
    const flushError = typeof snap.flushError === "string" ? (snap.flushError as string) : null;
    const flushFinalFailedAt =
      typeof snap.flushFinalFailedAt === "string" ? (snap.flushFinalFailedAt as string) : null;
    const fullName = [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || null;
    return {
      id: r.id,
      invoiceId: r.invoiceId,
      invoiceNumber: r.invoiceNumber ?? null,
      customerId: r.customerId ?? null,
      customerName: fullName,
      customerPhone: r.phone ?? null,
      amount: typeof r.amount === "number" ? r.amount : r.amount != null ? Number(r.amount) : null,
      retryCount: r.retryCount ?? 0,
      createdAt: r.createdAt ? r.createdAt.toISOString() : null,
      flushError,
      flushFinalFailedAt,
    };
  });
}

// Task #1153 — Manuell "Prøv igjen" for SMS-purringer som flush-jobben
// har gitt opp. Speiler `requeueFinalFailedInkassoReminder` for inkasso-
// notice — samme reset-mønster (retryCount=0, nextRetryAt=null) og samme
// snapshot-rensk så daily-alert ikke hopper over evt. ny feil.
export async function requeueFinalFailedSmsReminder(
  reminderId: string,
): Promise<
  | { id: string; retryCount: number; nextRetryAt: Date | null }
  | undefined
> {
  const [existing] = await db
    .select()
    .from(invoiceReminders)
    .where(eq(invoiceReminders.id, reminderId))
    .limit(1);
  if (!existing) return undefined;
  if (existing.kind !== "reminder_1") return undefined;
  if (existing.channel !== "sms") return undefined;
  if ((existing.retryCount ?? 0) < MAX_ATTEMPTS) return undefined;

  const snap = readSnapshot<Record<string, unknown>>(existing.snapshot);
  const {
    flushFinalFailedAt: _final,
    flushError: _err,
    alertedAt: _alert,
    ...keepSnap
  } = snap;
  void _final; void _err; void _alert;

  const [row] = await db
    .update(invoiceReminders)
    .set({
      retryCount: 0,
      nextRetryAt: null,
      snapshot: {
        ...keepSnap,
        requeuedAt: new Date().toISOString(),
      },
    })
    .where(eq(invoiceReminders.id, reminderId))
    .returning({
      id: invoiceReminders.id,
      retryCount: invoiceReminders.retryCount,
      nextRetryAt: invoiceReminders.nextRetryAt,
    });
  return row;
}
