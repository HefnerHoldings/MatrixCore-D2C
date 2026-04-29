// Regnskapsperioder — åpning, lukking, kontroll. Lukket periode låser
// alle entries mot endring. Eksport produseres ved lukking.

import { sql, and, eq, gte, lt } from "drizzle-orm";
import { db } from "../../db";
import { accountingPeriods, accountingEntries, type AccountingPeriod } from "@shared/schema";

export class PeriodLockedError extends Error {
  constructor(year: number, month: number) {
    super(`Accounting period ${year}-${String(month).padStart(2, "0")} is locked`);
    this.name = "PeriodLockedError";
  }
}

/** Returnerer eksisterende periode eller oppretter den hvis åpen. */
export async function ensurePeriod(year: number, month: number): Promise<AccountingPeriod> {
  const existing = await db.select().from(accountingPeriods)
    .where(and(eq(accountingPeriods.year, year), eq(accountingPeriods.month, month)));
  if (existing[0]) return existing[0];
  const [created] = await db.insert(accountingPeriods)
    .values({ year, month, status: "open" })
    .returning();
  return created;
}

export async function getPeriodForDate(date: Date): Promise<AccountingPeriod> {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  return ensurePeriod(y, m);
}

export async function assertPeriodOpen(periodId: string): Promise<void> {
  const [p] = await db.select().from(accountingPeriods).where(eq(accountingPeriods.id, periodId));
  if (!p) throw new Error(`Period ${periodId} not found`);
  if (p.status === "closed") throw new PeriodLockedError(p.year, p.month);
}

export interface JournalAggregate {
  account: string;
  dimensionFront: string | null;
  totalDebit: number;
  totalCredit: number;
}

/** Aggregert journal: én sum per konto + dimensjon. */
export async function aggregateJournal(periodId: string): Promise<JournalAggregate[]> {
  const rows = await db.execute<JournalAggregate>(sql`
    SELECT
      account,
      dimension_front AS "dimensionFront",
      SUM(debit)::bigint AS "totalDebit",
      SUM(credit)::bigint AS "totalCredit"
    FROM accounting_entries
    WHERE period_id = ${periodId}
    GROUP BY account, dimension_front
    ORDER BY account, dimension_front NULLS FIRST
  `);
  return (rows.rows as unknown as JournalAggregate[]).map((r) => ({
    account: r.account,
    dimensionFront: r.dimensionFront,
    totalDebit: Number(r.totalDebit),
    totalCredit: Number(r.totalCredit),
  }));
}

export async function listPeriods(limit = 24): Promise<AccountingPeriod[]> {
  return db.select().from(accountingPeriods)
    .orderBy(sql`${accountingPeriods.year} desc, ${accountingPeriods.month} desc`)
    .limit(limit);
}
