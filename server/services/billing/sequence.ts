// Atomisk fakturanummer-tildeling per kalender-år. Bruker Postgres
// advisory lock så samtidige `issueInvoice`-kall serialiseres uten
// race-condition. Format: YYYY-NN-NNNNN (år, prefix, 5-sifret løpenummer).

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { invoiceSequence } from "@shared/schema";
import { eq } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";

const DEFAULT_PREFIX = "01";

export type SequenceExecutor = typeof db | PgTransaction<any, any, any>;

export interface AssignedInvoiceNumber {
  number: string;
  rawNumber: number;
  year: number;
  prefix: string;
}

/**
 * Task #2976 — tx-variant. Tildeler neste fakturanummer for året inne i
 * en eksisterende transaksjon. `pg_advisory_xact_lock` holder låsen til
 * commit/rollback av den ytre transaksjonen, så hele kjeden (sekvens →
 * faktura-rad → ordre-status → lager → dedupe) serialiseres riktig.
 */
export async function assignNextInvoiceNumberTx(
  tx: SequenceExecutor,
  year?: number,
): Promise<AssignedInvoiceNumber> {
  const yr = year ?? new Date().getUTCFullYear();
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`invoice_seq:${yr}`}))`);

  const existing = await tx.select().from(invoiceSequence).where(eq(invoiceSequence.year, yr));
  let prefix = DEFAULT_PREFIX;
  let next = 1;
  if (existing.length === 0) {
    await tx.insert(invoiceSequence).values({ year: yr, nextNumber: 2, prefix });
    next = 1;
  } else {
    next = existing[0].nextNumber;
    prefix = existing[0].prefix ?? DEFAULT_PREFIX;
    await tx.update(invoiceSequence)
      .set({ nextNumber: next + 1, updatedAt: new Date() })
      .where(eq(invoiceSequence.year, yr));
  }

  const padded = String(next).padStart(5, "0");
  return {
    number: `${yr}-${prefix}-${padded}`,
    rawNumber: next,
    year: yr,
    prefix,
  };
}

/**
 * Tildeler neste fakturanummer for året i en NY transaksjon. Brukes av
 * eksisterende kall som ikke har en egen ytre transaksjon.
 *
 * Bokføringsloven §10 krever ingen hull i sekvensen — kallere som ikke
 * klarer å fullføre faktura-skrivingen MÅ skrive en void-faktura med samme
 * nummer (se invoice-service.ts).
 */
export async function assignNextInvoiceNumber(year?: number): Promise<AssignedInvoiceNumber> {
  return await db.transaction(async (tx) => assignNextInvoiceNumberTx(tx, year));
}
