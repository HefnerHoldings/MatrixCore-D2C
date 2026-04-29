// Atomisk voucher-nummer-tildeling per kalender-år (V-{year}-{seq}).
import { sql, eq } from "drizzle-orm";
import { db } from "../../db";
import { accountingVoucherSeq } from "@shared/schema";

export async function assignNextVoucherNumber(year?: number, txn?: typeof db): Promise<string> {
  const yr = year ?? new Date().getUTCFullYear();
  const conn = txn ?? db;
  return await conn.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`voucher_seq:${yr}`}))`);
    const existing = await tx.select().from(accountingVoucherSeq).where(eq(accountingVoucherSeq.year, yr));
    let next = 1;
    if (existing.length === 0) {
      await tx.insert(accountingVoucherSeq).values({ year: yr, nextNumber: 2 });
    } else {
      next = existing[0].nextNumber;
      await tx.update(accountingVoucherSeq)
        .set({ nextNumber: next + 1, updatedAt: new Date() })
        .where(eq(accountingVoucherSeq.year, yr));
    }
    return `V-${yr}-${String(next).padStart(6, "0")}`;
  });
}
