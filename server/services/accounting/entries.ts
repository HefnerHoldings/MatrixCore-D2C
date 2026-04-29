// Regnskaps-bokføring. Hver invoice-hendelse → 2+ doble-postere på NS 4102.
// Periode-lås sjekkes før insert.

import { db } from "../../db";
import { accountingEntries, type Invoice } from "@shared/schema";
import { NS4102, salesAccountFor, vatAccountFor } from "./chart-of-accounts";
import { assertPeriodOpen, getPeriodForDate, PeriodLockedError } from "./periods";
import { assignNextVoucherNumber } from "./voucher-seq";

export interface VatLine {
  rate: number;       // % (0/12/15/25)
  base: number;       // i øre, ekskl. mva
  vat: number;        // i øre
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Bokfør utstedt faktura: Dr 1500 (totalsum) / Cr 3000 (sum eks mva) +
 * Cr 2700 (mva). Returnerer voucher-nummer.
 */
export async function postInvoiceIssued(args: {
  invoice: Invoice;
  vatBreakdown: VatLine[];
  totalIncVat: number;
  occurredAt?: Date;
}): Promise<string> {
  const occurredAt = args.occurredAt ?? new Date();
  const period = await getPeriodForDate(occurredAt);
  await assertPeriodOpen(period.id);

  const voucher = await assignNextVoucherNumber(occurredAt.getUTCFullYear());
  const entryDate = toIsoDate(occurredAt);
  const desc = `Faktura ${args.invoice.invoiceNumber ?? args.invoice.id}`;

  const inserts: Array<{
    periodId: string; entryDate: string; voucherNumber: string;
    account: string; debit: number; credit: number; description: string;
    dimensionFront: string | null; invoiceId: string;
  }> = [];

  // Dr 1500 (kundefordring) for totalsum
  inserts.push({
    periodId: period.id, entryDate, voucherNumber: voucher,
    account: NS4102.KUNDEFORDRINGER,
    debit: args.totalIncVat, credit: 0,
    description: desc,
    dimensionFront: args.invoice.frontId ?? null,
    invoiceId: args.invoice.id,
  });

  // Cr salgs-kontoer per MVA-sats + Cr MVA-kontoer
  for (const v of args.vatBreakdown) {
    if (v.base > 0) {
      inserts.push({
        periodId: period.id, entryDate, voucherNumber: voucher,
        account: salesAccountFor(v.rate),
        debit: 0, credit: v.base,
        description: `${desc} — salg ${v.rate}%`,
        dimensionFront: args.invoice.frontId ?? null,
        invoiceId: args.invoice.id,
      });
    }
    if (v.vat > 0) {
      const acc = vatAccountFor(v.rate);
      if (acc) {
        inserts.push({
          periodId: period.id, entryDate, voucherNumber: voucher,
          account: acc,
          debit: 0, credit: v.vat,
          description: `${desc} — utg. mva ${v.rate}%`,
          dimensionFront: args.invoice.frontId ?? null,
          invoiceId: args.invoice.id,
        });
      }
    }
  }

  // Verifiser balanse
  const sumDebit = inserts.reduce((s, r) => s + r.debit, 0);
  const sumCredit = inserts.reduce((s, r) => s + r.credit, 0);
  if (sumDebit !== sumCredit) {
    throw new Error(`Voucher ${voucher} unbalanced: debet=${sumDebit} credit=${sumCredit}`);
  }

  await db.insert(accountingEntries).values(inserts);
  return voucher;
}

/**
 * Bokfør innbetaling: Dr 1920 / Cr 1500. Brukes når payment matches mot KID
 * (matching kommer i T6 — endepunktet finnes for å støtte manuell registrering
 * og eksterne integrasjoner i mellomtiden).
 */
export async function postInvoicePaid(args: {
  invoice: Invoice;
  amount: number;
  paymentEventId?: string;
  occurredAt?: Date;
}): Promise<string> {
  const occurredAt = args.occurredAt ?? new Date();
  const period = await getPeriodForDate(occurredAt);
  await assertPeriodOpen(period.id);

  const voucher = await assignNextVoucherNumber(occurredAt.getUTCFullYear());
  const entryDate = toIsoDate(occurredAt);
  const desc = `Innbetaling ${args.invoice.invoiceNumber ?? args.invoice.id}`;

  await db.insert(accountingEntries).values([
    {
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: NS4102.BANK,
      debit: args.amount, credit: 0,
      description: desc,
      dimensionFront: args.invoice.frontId ?? null,
      invoiceId: args.invoice.id,
      paymentEventId: args.paymentEventId,
    },
    {
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: NS4102.KUNDEFORDRINGER,
      debit: 0, credit: args.amount,
      description: desc,
      dimensionFront: args.invoice.frontId ?? null,
      invoiceId: args.invoice.id,
      paymentEventId: args.paymentEventId,
    },
  ]);
  return voucher;
}

/** Kreditnota — revers av postInvoiceIssued. */
export async function postInvoiceCredited(args: {
  invoice: Invoice;
  vatBreakdown: VatLine[];
  totalIncVat: number;
  occurredAt?: Date;
}): Promise<string> {
  const occurredAt = args.occurredAt ?? new Date();
  const period = await getPeriodForDate(occurredAt);
  await assertPeriodOpen(period.id);

  const voucher = await assignNextVoucherNumber(occurredAt.getUTCFullYear());
  const entryDate = toIsoDate(occurredAt);
  const desc = `Kreditnota ${args.invoice.invoiceNumber ?? args.invoice.id}`;

  const inserts: Array<{
    periodId: string; entryDate: string; voucherNumber: string;
    account: string; debit: number; credit: number; description: string;
    dimensionFront: string | null; invoiceId: string;
  }> = [];

  inserts.push({
    periodId: period.id, entryDate, voucherNumber: voucher,
    account: NS4102.KUNDEFORDRINGER,
    debit: 0, credit: args.totalIncVat,
    description: desc,
    dimensionFront: args.invoice.frontId ?? null,
    invoiceId: args.invoice.id,
  });
  for (const v of args.vatBreakdown) {
    if (v.base > 0) {
      inserts.push({
        periodId: period.id, entryDate, voucherNumber: voucher,
        account: salesAccountFor(v.rate),
        debit: v.base, credit: 0,
        description: `${desc} — revers salg ${v.rate}%`,
        dimensionFront: args.invoice.frontId ?? null,
        invoiceId: args.invoice.id,
      });
    }
    if (v.vat > 0) {
      const acc = vatAccountFor(v.rate);
      if (acc) {
        inserts.push({
          periodId: period.id, entryDate, voucherNumber: voucher,
          account: acc,
          debit: v.vat, credit: 0,
          description: `${desc} — revers utg. mva ${v.rate}%`,
          dimensionFront: args.invoice.frontId ?? null,
          invoiceId: args.invoice.id,
        });
      }
    }
  }
  await db.insert(accountingEntries).values(inserts);
  return voucher;
}

/** Avskrivning av tap: Dr 7830 / Cr 1500. */
export async function postInvoiceWriteoff(args: {
  invoice: Invoice;
  amount: number;
  occurredAt?: Date;
}): Promise<string> {
  const occurredAt = args.occurredAt ?? new Date();
  const period = await getPeriodForDate(occurredAt);
  await assertPeriodOpen(period.id);
  const voucher = await assignNextVoucherNumber(occurredAt.getUTCFullYear());
  const entryDate = toIsoDate(occurredAt);
  const desc = `Avskrivning ${args.invoice.invoiceNumber ?? args.invoice.id}`;
  await db.insert(accountingEntries).values([
    {
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: NS4102.TAP_FORDRINGER,
      debit: args.amount, credit: 0,
      description: desc,
      dimensionFront: args.invoice.frontId ?? null,
      invoiceId: args.invoice.id,
    },
    {
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: NS4102.KUNDEFORDRINGER,
      debit: 0, credit: args.amount,
      description: desc,
      dimensionFront: args.invoice.frontId ?? null,
      invoiceId: args.invoice.id,
    },
  ]);
  return voucher;
}

export { PeriodLockedError };
