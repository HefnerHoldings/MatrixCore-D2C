// Bank-fil → faktura-matching. Auto-matcher KID mot åpen faktura med
// ±1 NOK toleranse. Manuell match brukes når KID mangler eller beløpet
// avviker. Se docs/architecture/06-accounting.md § "Bank-import-matching".

import { db } from "../../db";
import {
  unmatchedPayments,
  invoices,
  invoiceExtra,
  invoiceLedger,
  paymentMatches,
  type Invoice,
  type UnmatchedPayment,
} from "@shared/schema";
import { and, eq, isNull, inArray, sql } from "drizzle-orm";
import { validateKid } from "./kid";
import { postInvoicePaid } from "../accounting/entries";
import { logger } from "../../logger";

const TAG = "PaymentMatching";

// ±1 NOK = 100 øre toleranse for runding fra forskjellige PSPer.
const TOLERANCE_ORE = 100;

const OPEN_STATUSES = ["issued", "overdue", "reminder_sent"] as const;

export interface MatchResult {
  paymentId: string;
  invoiceId: string | null;
  amountMatched: number;
  amountDiff: number;
  status: "matched" | "no_kid" | "invalid_kid" | "no_invoice" | "amount_mismatch" | "already_matched";
}

export async function getOutstanding(invoiceId: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COALESCE(SUM(amount), 0)::bigint AS outstanding
    FROM invoice_ledger
    WHERE invoice_id = ${invoiceId}
  `);
  const value = (rows.rows?.[0] as { outstanding?: number | string } | undefined)?.outstanding ?? 0;
  return typeof value === "string" ? parseInt(value, 10) : Number(value);
}

async function findInvoiceByKid(kid: string): Promise<Invoice | null> {
  const rows = await db
    .select({ inv: invoices })
    .from(invoiceExtra)
    .innerJoin(invoices, eq(invoices.id, invoiceExtra.invoiceId))
    .where(
      and(
        eq(invoiceExtra.kid, kid),
        inArray(invoices.status, [...OPEN_STATUSES]),
        isNull(invoices.paidAt),
      ),
    )
    .limit(1);
  return rows[0]?.inv ?? null;
}

async function applyMatch(args: {
  payment: UnmatchedPayment;
  invoice: Invoice;
  amountMatched: number;
  amountDiff: number;
  matchKind: "auto" | "manual";
  matchedBy: string;
  note?: string;
}): Promise<void> {
  const { payment, invoice, amountMatched, amountDiff, matchKind, matchedBy, note } = args;

  await db.insert(paymentMatches).values({
    paymentId: payment.id,
    invoiceId: invoice.id,
    matchKind,
    amountMatched,
    amountDiff,
    matchedBy,
    note: note ?? null,
    snapshot: {
      paymentAmount: payment.amount,
      paymentValueDate: payment.valueDate,
      paymentKid: payment.kid,
      invoiceNumber: invoice.invoiceNumber,
      invoiceTotal: invoice.amount,
    },
  });

  await db.insert(invoiceLedger).values({
    invoiceId: invoice.id,
    eventType: "payment",
    amount: -amountMatched, // negativt = innbetaling reduserer fordring
    currency: invoice.currency ?? "NOK",
    reference: payment.id,
    description: `Innbetaling ${matchKind === "auto" ? "auto" : "manuell"} (${payment.payerName ?? "ukjent"})`,
  });

  await db
    .update(unmatchedPayments)
    .set({ matchedInvoiceId: invoice.id, matchedAt: new Date() })
    .where(eq(unmatchedPayments.id, payment.id));

  // Hvis innbetalingen dekker hele fordringen, marker fakturaen som betalt.
  const remaining = await getOutstanding(invoice.id);
  if (remaining <= 0) {
    const paidAt = payment.valueDate ? new Date(payment.valueDate) : new Date();
    await db
      .update(invoices)
      .set({ status: "paid", paidAt, updatedAt: new Date() })
      .where(eq(invoices.id, invoice.id));

    try {
      await postInvoicePaid({
        invoice,
        amount: amountMatched,
        paymentEventId: payment.id,
        occurredAt: paidAt,
      });
    } catch (error: unknown) {
      // Periode-låst eller annen bokførings-feil. Match-en er fortsatt
      // gyldig — vi logger bare og lar admin fikse manuelt.
      logger.warn(TAG, `postInvoicePaid feilet for ${invoice.id}: ${String(error)}`);
    }
  }
}

/**
 * Forsøk auto-match på en enkelt innbetaling. Returnerer status uten
 * å kaste — kalleren bestemmer om den vil flagge for manuell vurdering.
 */
export async function tryAutoMatchPayment(payment: UnmatchedPayment): Promise<MatchResult> {
  if (payment.matchedInvoiceId) {
    return { paymentId: payment.id, invoiceId: payment.matchedInvoiceId, amountMatched: 0, amountDiff: 0, status: "already_matched" };
  }
  if (!payment.kid) {
    return { paymentId: payment.id, invoiceId: null, amountMatched: 0, amountDiff: 0, status: "no_kid" };
  }
  if (!validateKid(payment.kid)) {
    return { paymentId: payment.id, invoiceId: null, amountMatched: 0, amountDiff: 0, status: "invalid_kid" };
  }

  const invoice = await findInvoiceByKid(payment.kid);
  if (!invoice) {
    return { paymentId: payment.id, invoiceId: null, amountMatched: 0, amountDiff: 0, status: "no_invoice" };
  }

  const outstanding = await getOutstanding(invoice.id);
  const diff = Math.abs(payment.amount - outstanding);

  if (diff > TOLERANCE_ORE) {
    // Utenfor toleranse — la manuell-flyten ta over.
    return {
      paymentId: payment.id,
      invoiceId: invoice.id,
      amountMatched: 0,
      amountDiff: payment.amount - outstanding,
      status: "amount_mismatch",
    };
  }

  await applyMatch({
    payment,
    invoice,
    amountMatched: payment.amount,
    amountDiff: payment.amount - outstanding,
    matchKind: "auto",
    matchedBy: "system",
  });

  return {
    paymentId: payment.id,
    invoiceId: invoice.id,
    amountMatched: payment.amount,
    amountDiff: payment.amount - outstanding,
    status: "matched",
  };
}

/**
 * Kjør auto-matching på alle unmatched payments for en gitt bank-import.
 * Brukes rett etter parsing.
 */
export async function runMatchingForImport(bankImportId: string): Promise<{
  total: number;
  matched: number;
  flagged: number;
  noKid: number;
}> {
  const rows = await db
    .select()
    .from(unmatchedPayments)
    .where(and(eq(unmatchedPayments.bankImportId, bankImportId), isNull(unmatchedPayments.matchedInvoiceId)));

  let matched = 0;
  let flagged = 0;
  let noKid = 0;
  for (const row of rows) {
    const result = await tryAutoMatchPayment(row);
    if (result.status === "matched") matched++;
    else if (result.status === "amount_mismatch") flagged++;
    else if (result.status === "no_kid" || result.status === "invalid_kid") noKid++;
  }
  logger.info(TAG, `Auto-match for import ${bankImportId}: ${matched}/${rows.length} matchet, ${flagged} avvik, ${noKid} uten KID`);
  return { total: rows.length, matched, flagged, noKid };
}

/**
 * Daglig kjøring — auto-match alle ubehandlede innbetalinger på tvers av
 * importer (catcher inn nye fakturaer som er utstedt etter import-tid).
 */
export async function runMatchingForAllUnmatched(): Promise<{ total: number; matched: number }> {
  const rows = await db
    .select()
    .from(unmatchedPayments)
    .where(isNull(unmatchedPayments.matchedInvoiceId));

  let matched = 0;
  for (const row of rows) {
    const result = await tryAutoMatchPayment(row);
    if (result.status === "matched") matched++;
  }
  if (rows.length > 0) {
    logger.info(TAG, `Daglig auto-match: ${matched}/${rows.length} matchet`);
  }
  return { total: rows.length, matched };
}

/**
 * Manuell tilordning av innbetaling til faktura. Brukes fra admin-UI
 * når KID mangler eller beløpet avviker.
 */
export async function manualMatchPayment(args: {
  paymentId: string;
  invoiceId: string;
  matchedBy: string;
  amountOverride?: number;
  note?: string;
}): Promise<MatchResult> {
  const [payment] = await db.select().from(unmatchedPayments).where(eq(unmatchedPayments.id, args.paymentId)).limit(1);
  if (!payment) throw new Error(`Payment ${args.paymentId} not found`);
  if (payment.matchedInvoiceId) throw new Error(`Payment ${args.paymentId} already matched`);

  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, args.invoiceId)).limit(1);
  if (!invoice) throw new Error(`Invoice ${args.invoiceId} not found`);

  const outstanding = await getOutstanding(invoice.id);
  const amountMatched = Math.min(args.amountOverride ?? payment.amount, payment.amount, outstanding > 0 ? outstanding : payment.amount);

  await applyMatch({
    payment,
    invoice,
    amountMatched,
    amountDiff: payment.amount - outstanding,
    matchKind: "manual",
    matchedBy: args.matchedBy,
    note: args.note,
  });

  return {
    paymentId: payment.id,
    invoiceId: invoice.id,
    amountMatched,
    amountDiff: payment.amount - outstanding,
    status: "matched",
  };
}
