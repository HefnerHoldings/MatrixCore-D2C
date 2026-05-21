// Inkasso-pipeline (T6). Daglig cron som finner overdue fakturaer og
// produserer påminnelser → inkassovarsel → handoff til Riverty.
// Lov-grunnlag: Inkassoloven §9 (14 dagers varsel før inkasso).
// Se docs/architecture/06-accounting.md § "Inkasso-pipeline".

import { db } from "../../db";
import {
  invoices,
  invoiceExtra,
  invoiceLedger,
  invoiceReminders,
  customers,
  type Invoice,
  type InvoiceReminder,
} from "@shared/schema";
import { and, eq, isNull, inArray, sql } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "Inkasso";

// Påminnelses-gebyr i øre. Justeres mot Forskrift om inkassosatser
// (statens kursoppdatering hvert år). 2026: gebyr_satsen = 350 NOK,
// inkassosats = 70% av gebyrsats = 245 NOK.
const FEE_REMINDER = 0;            // Vennlig påminnelse — ingen lov-tillatt gebyr
const FEE_INKASSO_NOTICE = 24500;  // 245 NOK = 0,7 × 350 (gebyrsats 2026)

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FOURTEEN_DAYS_MS = 14 * ONE_DAY_MS;

const OPEN_STATUSES = ["issued", "overdue", "reminder_sent"] as const;

export interface OverdueInvoice {
  invoice: Invoice;
  daysOverdue: number;
  outstanding: number;
  reminders: InvoiceReminder[];
}

/**
 * List alle åpne fakturaer som er forfalt med ≥ minDays dager.
 * Inkluderer eksisterende reminders så caller kan se hva som er gjort.
 */
export async function listOverdueInvoices(minDays = 1): Promise<OverdueInvoice[]> {
  const rows = await db.execute(sql`
    SELECT i.*,
           GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - i.due_at)) / 86400))::int AS days_overdue,
           COALESCE(SUM(l.amount), 0)::bigint AS outstanding
    FROM invoices i
    LEFT JOIN invoice_ledger l ON l.invoice_id = i.id
    WHERE i.status IN ('issued', 'overdue', 'reminder_sent')
      AND i.paid_at IS NULL
      AND i.due_at IS NOT NULL
      AND i.due_at < NOW() - (${minDays} || ' days')::interval
    GROUP BY i.id
    HAVING COALESCE(SUM(l.amount), 0) > 0
    ORDER BY i.due_at ASC
  `);

  const result: OverdueInvoice[] = [];
  for (const r of rows.rows as Array<Record<string, unknown>>) {
    const invoiceId = String(r.id);
    const reminders = await db
      .select()
      .from(invoiceReminders)
      .where(eq(invoiceReminders.invoiceId, invoiceId));
    result.push({
      invoice: r as unknown as Invoice,
      daysOverdue: Number(r.days_overdue ?? 0),
      outstanding: Number(r.outstanding ?? 0),
      reminders,
    });
  }
  return result;
}

/**
 * Avgjør hva neste handling skal være for en faktura ut fra alder og
 * eksisterende reminders. Returnerer null hvis intet skal gjøres nå.
 */
export function nextReminderKind(item: OverdueInvoice): "reminder_1" | "inkasso_notice" | "handoff" | null {
  const sentKinds = new Set(item.reminders.map((r) => r.kind));

  if (item.daysOverdue >= 28 && !sentKinds.has("handoff") && sentKinds.has("inkasso_notice")) {
    // Sjekk at vi har ventet 14 dager fra inkassovarsel før handoff.
    const inkasso = item.reminders.find((r) => r.kind === "inkasso_notice");
    if (inkasso && inkasso.dueByLawAt && inkasso.dueByLawAt.getTime() <= Date.now()) {
      return "handoff";
    }
    if (inkasso && !inkasso.dueByLawAt) {
      // Defensivt: hvis dueByLawAt mangler, bruk sentAt + 14 dager.
      if (Date.now() - inkasso.sentAt.getTime() >= FOURTEEN_DAYS_MS) return "handoff";
    }
  }

  if (item.daysOverdue >= 14 && !sentKinds.has("inkasso_notice")) {
    return "inkasso_notice";
  }

  if (item.daysOverdue >= 1 && !sentKinds.has("reminder_1")) {
    return "reminder_1";
  }

  return null;
}

interface SendCallbacks {
  /**
   * Faktisk e-post-utsending. Stub'es i tester. Defaulter til en
   * loggings-implementasjon for å unngå sending under utvikling.
   */
  sendEmail?: (args: { invoice: Invoice; kind: string; templateType: string }) => Promise<{ messageId: string | null }>;
}

/**
 * Skriv reminder-rad + ledger-rad. Idempotent på (invoiceId, kind) via
 * unique-index. Returnerer reminder-raden eller null hvis duplisert.
 */
export async function recordReminder(args: {
  invoice: Invoice;
  kind: "reminder_1" | "inkasso_notice" | "handoff";
  feeAmount: number;
  templateType: string;
  emailMessageId?: string | null;
  createdBy?: string;
}): Promise<InvoiceReminder | null> {
  const dueByLawAt = args.kind === "inkasso_notice" ? new Date(Date.now() + FOURTEEN_DAYS_MS) : null;

  try {
    const [row] = await db
      .insert(invoiceReminders)
      .values({
        invoiceId: args.invoice.id,
        kind: args.kind,
        dueByLawAt,
        feeAmount: args.feeAmount,
        channel: "email",
        templateType: args.templateType,
        emailMessageId: args.emailMessageId ?? null,
        snapshot: {
          invoiceNumber: args.invoice.invoiceNumber,
          dueAt: args.invoice.dueAt,
          amount: args.invoice.amount,
        },
        createdBy: args.createdBy ?? "system",
      })
      .returning();

    // Skriv ledger-rad. Gebyret øker fordringen (positivt beløp).
    if (args.feeAmount > 0) {
      await db.insert(invoiceLedger).values({
        invoiceId: args.invoice.id,
        eventType: args.kind === "inkasso_notice" ? "inkasso" : "reminder",
        amount: args.feeAmount,
        currency: args.invoice.currency ?? "NOK",
        reference: row?.id ?? null,
        description: args.kind === "inkasso_notice" ? "Inkassovarsel-gebyr" : "Påminnelses-gebyr",
      });
    }

    // Oppdater invoice_extra.reminderCount + status.
    await db
      .update(invoiceExtra)
      .set({
        reminderCount: sql`COALESCE(reminder_count, 0) + 1`,
        lastReminderAt: new Date(),
        inkassoNoticeAt: args.kind === "inkasso_notice" ? new Date() : sql`inkasso_notice_at`,
        updatedAt: new Date(),
      })
      .where(eq(invoiceExtra.invoiceId, args.invoice.id));

    if (args.kind !== "handoff") {
      await db
        .update(invoices)
        .set({ status: "reminder_sent", updatedAt: new Date() })
        .where(eq(invoices.id, args.invoice.id));
    }

    // Task #3034 — Ved inkasso-handoff til Riverty må vi trekke tilbake
    // purchase-signalet hos ad-/CRM-destinasjonene. Kjøpet er på dette
    // tidspunktet definitivt klassifisert som tapt fordring og bør ikke
    // lenger telle som konvertering i lookalike-/attribusjons-modellene.
    if (args.kind === "handoff" && args.invoice.orderId && row) {
      try {
        const { excludeConversionForOrder } = await import("../cdp/conversion-holdback");
        await excludeConversionForOrder(args.invoice.orderId, "inkasso_handoff", `system:inkasso:handoff:${args.invoice.id}`, "automatisk handoff til inkasso-partner");
      } catch (err) {
        logger.warn(TAG, "purchase_excluded trigger feilet (inkasso handoff)", {
          invoiceId: args.invoice.id, error: String(err),
        });
      }
    }

    return row ?? null;
  } catch (error: unknown) {
    // Antagelig unique-violation = allerede sendt. Logg og returner null.
    logger.warn(TAG, `recordReminder ${args.kind} for ${args.invoice.id} skipped: ${String(error)}`);
    return null;
  }
}

/**
 * Daglig tick — kjør gjennom alle overdue, send neste reminder hvor
 * det er aktuelt. Returnerer telling per kind for observability.
 */
export async function runInkassoTick(callbacks: SendCallbacks = {}): Promise<{
  processed: number;
  sent: { reminder_1: number; inkasso_notice: number; handoff: number };
  skipped: number;
}> {
  const items = await listOverdueInvoices(1);
  const counts = { reminder_1: 0, inkasso_notice: 0, handoff: 0 };
  let skipped = 0;

  for (const item of items) {
    const kind = nextReminderKind(item);
    if (!kind) {
      skipped++;
      continue;
    }

    const templateType =
      kind === "reminder_1"
        ? "invoice_reminder_1"
        : kind === "inkasso_notice"
        ? "invoice_reminder_inkasso_notice"
        : "invoice_reminder_handoff";

    let messageId: string | null = null;
    if (callbacks.sendEmail) {
      try {
        const res = await callbacks.sendEmail({ invoice: item.invoice, kind, templateType });
        messageId = res.messageId;
      } catch (error: unknown) {
        logger.warn(TAG, `sendEmail feilet for ${item.invoice.id}: ${String(error)}`);
      }
    }

    const fee = kind === "inkasso_notice" ? FEE_INKASSO_NOTICE : FEE_REMINDER;
    const reminder = await recordReminder({
      invoice: item.invoice,
      kind,
      feeAmount: fee,
      templateType,
      emailMessageId: messageId,
    });
    if (reminder) counts[kind]++;
  }

  logger.info(
    TAG,
    `Inkasso-tick: ${items.length} overdue, sendt ${counts.reminder_1} påminnelse + ${counts.inkasso_notice} inkasso-varsel + ${counts.handoff} handoff (${skipped} skippet)`,
  );
  return { processed: items.length, sent: counts, skipped };
}

/**
 * List alle fakturaer som er klare for handoff (kvalifisert for
 * inkasso-partner). Brukes av admin-UI før manuell handoff-knapp.
 */
export async function listReadyForHandoff(): Promise<OverdueInvoice[]> {
  const all = await listOverdueInvoices(28);
  return all.filter((item) => {
    const sent = new Set(item.reminders.map((r) => r.kind));
    if (sent.has("handoff")) return false;
    const inkasso = item.reminders.find((r) => r.kind === "inkasso_notice");
    if (!inkasso) return false;
    if (inkasso.dueByLawAt && inkasso.dueByLawAt.getTime() > Date.now()) return false;
    return true;
  });
}
