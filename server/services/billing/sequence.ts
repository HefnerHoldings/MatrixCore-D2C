// Atomisk fakturanummer-tildeling per kalender-år. Bruker Postgres
// advisory lock så samtidige `issueInvoice`-kall serialiseres uten
// race-condition. Format: YYYY-NN-NNNNN (år, prefix, 5-sifret løpenummer).

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { invoiceSequence } from "@shared/schema";
import { eq } from "drizzle-orm";

const DEFAULT_PREFIX = "01";

/**
 * Tildeler neste fakturanummer for året. Tar advisory-lock som holdes ut
 * transaksjonens levetid, så samtidige kall fra parallelle requests
 * serialiseres riktig.
 *
 * Bokføringsloven §10 krever ingen hull i sekvensen — kallere som ikke
 * klarer å fullføre faktura-skrivingen MÅ skrive en void-faktura med samme
 * nummer (se invoice-service.ts).
 */
export async function assignNextInvoiceNumber(year?: number): Promise<{
  number: string;
  rawNumber: number;
  year: number;
  prefix: string;
}> {
  const yr = year ?? new Date().getUTCFullYear();

  return await db.transaction(async (tx) => {
    // Advisory-lock pr. år (lock-key må være bigint, derfor hashtext).
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`invoice_seq:${yr}`}))`);

    // Sørg for rad finnes.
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
  });
}
