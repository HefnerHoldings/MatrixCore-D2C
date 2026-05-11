// Task #1986 — Kunder K-4: AR-aging buckets pr. kunde for B2B-Kunde360.
// Beregner åpne fakturaer (status NOT IN ('paid','cancelled')) og legger
// dem i 0-30 / 31-60 / 61-90 / 90+ dager-bucket basert på `due_at`.
// Returnerer også brukt kreditt (sum åpent inkl. ikke-forfalt) og
// tilgjengelig kreditt (creditLimit - brukt) når kreditt er satt.
import { db } from "../db";
import { sql } from "drizzle-orm";

export interface ArAgingBucket {
  label: string;
  minDays: number;
  maxDays: number | null;
  count: number;
  amountOre: number;
}

export interface ArAgingResult {
  customerId: string;
  creditLimitOre: number | null;
  usedCreditOre: number;
  availableCreditOre: number | null;
  totalOpenOre: number;
  buckets: ArAgingBucket[];
  oldestOverdueDays: number | null;
  invoices: Array<{
    id: string;
    invoiceNumber: string | null;
    amountOre: number;
    dueAt: string | null;
    status: string;
    daysOverdue: number;
    bucket: string;
  }>;
}

const BUCKET_DEFS: Array<{ label: string; min: number; max: number | null }> = [
  { label: "current",    min: -3650, max: 0 },     // ikke forfalt
  { label: "0_30",       min: 1,     max: 30 },
  { label: "31_60",      min: 31,    max: 60 },
  { label: "61_90",      min: 61,    max: 90 },
  { label: "over_90",    min: 91,    max: null },
];

function bucketForDays(days: number): string {
  for (const b of BUCKET_DEFS) {
    if (days >= b.min && (b.max === null || days <= b.max)) return b.label;
  }
  return "current";
}

export async function computeArAging(customerId: string): Promise<ArAgingResult> {
  // Hent åpne fakturaer fra `invoices`. amount er i øre (integer).
  const rows = (await db.execute(sql`
    SELECT i.id, i.invoice_number, i.amount, i.due_at, i.status,
           CASE
             WHEN i.due_at IS NULL THEN 0
             ELSE GREATEST(0, EXTRACT(DAY FROM (NOW() - i.due_at))::int)
           END AS days_overdue
    FROM invoices i
    WHERE i.customer_id = ${customerId}
      AND i.status NOT IN ('paid', 'cancelled', 'draft')
    ORDER BY i.due_at ASC NULLS LAST
  `)).rows as Array<{
    id: string;
    invoice_number: string | null;
    amount: number;
    due_at: Date | null;
    status: string;
    days_overdue: number;
  }>;

  // Hent kreditt-tak
  const limitRows = (await db.execute(sql`
    SELECT credit_limit_ore FROM customers WHERE id = ${customerId}
  `)).rows as Array<{ credit_limit_ore: number | null }>;
  const creditLimitOre = limitRows[0]?.credit_limit_ore ?? null;

  const buckets: ArAgingBucket[] = BUCKET_DEFS.map((b) => ({
    label: b.label,
    minDays: Math.max(0, b.min),
    maxDays: b.max,
    count: 0,
    amountOre: 0,
  }));

  let totalOpenOre = 0;
  let oldestOverdueDays: number | null = null;
  const invoicesOut: ArAgingResult["invoices"] = [];

  for (const r of rows) {
    const days = r.days_overdue ?? 0;
    const bucketLabel = bucketForDays(r.due_at ? days : 0);
    const bucket = buckets.find((b) => b.label === bucketLabel);
    if (bucket) {
      bucket.count += 1;
      bucket.amountOre += Number(r.amount ?? 0);
    }
    totalOpenOre += Number(r.amount ?? 0);
    if (days > (oldestOverdueDays ?? 0)) oldestOverdueDays = days;
    invoicesOut.push({
      id: r.id,
      invoiceNumber: r.invoice_number,
      amountOre: Number(r.amount ?? 0),
      dueAt: r.due_at ? new Date(r.due_at).toISOString() : null,
      status: r.status,
      daysOverdue: days,
      bucket: bucketLabel,
    });
  }

  return {
    customerId,
    creditLimitOre,
    usedCreditOre: totalOpenOre,
    availableCreditOre: creditLimitOre !== null ? creditLimitOre - totalOpenOre : null,
    totalOpenOre,
    buckets,
    oldestOverdueDays,
    invoices: invoicesOut.slice(0, 50),
  };
}

/**
 * Sjekker om en planlagt faktura med `pendingAmountOre` ville bryte
 * kunden sin kreditt-grense. Returnerer { ok, reason } slik at
 * faktura-godkjennings-flyten kan blokkere.
 */
export async function checkCreditAllows(
  customerId: string,
  pendingAmountOre: number,
): Promise<{ ok: boolean; reason?: string; usedOre: number; limitOre: number | null }> {
  const aging = await computeArAging(customerId);
  if (aging.creditLimitOre === null) {
    return { ok: true, usedOre: aging.usedCreditOre, limitOre: null };
  }
  const projected = aging.usedCreditOre + Math.max(0, pendingAmountOre);
  if (projected > aging.creditLimitOre) {
    return {
      ok: false,
      reason: `Kreditt-grense overskredet (planlagt ${projected / 100} kr > tak ${aging.creditLimitOre / 100} kr)`,
      usedOre: aging.usedCreditOre,
      limitOre: aging.creditLimitOre,
    };
  }
  return { ok: true, usedOre: aging.usedCreditOre, limitOre: aging.creditLimitOre };
}
