// Task #2297 — Tilbuds-livssyklus (RFQ → quote → order).
//
// `createQuote()` lager utkast med linjer + autoberegnet sum.
// `sendQuote()` markerer som sendt, genererer publicToken hvis mangler.
// `acceptQuote()` markerer akseptert og setter `convertedOrderId`.
// PDF-generering og e-post-utsendelse er delegert til høyere lag (route),
// dette modulen håndterer state-maskinen + tall.
//
// Alle by-id-funksjoner krever tenantId for IDOR-vern: vi oppdaterer/leser
// kun rader som faktisk hører til kalleren sin tenant.

import { and, eq, sql, desc } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db } from "../../db";
import {
  b2bQuotes,
  b2bQuoteLines,
  type B2bQuote,
  type B2bQuoteLine,
  type B2bQuoteStatus,
  type InsertB2bQuoteLine,
} from "@shared/schema";

export interface QuoteLineInput {
  productId?: string | null;
  variantId?: string | null;
  description: string;
  sku?: string | null;
  quantity: number;
  unitPriceOre: number;
  discountOre?: number;
  vatRate?: number;
}

export interface QuoteTotals {
  subtotalOre: number;
  vatOre: number;
  discountOre: number;
  totalOre: number;
}

export function computeQuoteTotals(lines: QuoteLineInput[]): QuoteTotals {
  let subtotal = 0;
  let vat = 0;
  let discount = 0;
  for (const l of lines) {
    const lineGross = l.unitPriceOre * l.quantity;
    const lineDiscount = l.discountOre ?? 0;
    const lineNet = Math.max(0, lineGross - lineDiscount);
    const lineVat = Math.round((lineNet * (l.vatRate ?? 25)) / 100);
    subtotal += lineNet;
    vat += lineVat;
    discount += lineDiscount;
  }
  return {
    subtotalOre: subtotal,
    vatOre: vat,
    discountOre: discount,
    totalOre: subtotal + vat,
  };
}

async function nextQuoteNumber(tenantId: string): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `Q-${year}-`;
  const result = await db.execute<{ n: number }>(sql`
    SELECT COUNT(*)::int AS n FROM b2b_quotes
     WHERE tenant_id = ${tenantId} AND quote_number LIKE ${prefix + "%"}
  `);
  const row = result.rows?.[0];
  const n = Number(row?.n ?? 0) + 1;
  return `${prefix}${String(n).padStart(5, "0")}`;
}

export async function createQuote(input: {
  tenantId: string;
  businessAccountId?: string | null;
  customerId?: string | null;
  currency?: string;
  validUntil?: Date | null;
  notesInternal?: string | null;
  notesCustomer?: string | null;
  createdByUserId?: string | null;
  lines: QuoteLineInput[];
}): Promise<{ quote: B2bQuote; lines: B2bQuoteLine[] }> {
  const totals = computeQuoteTotals(input.lines);
  const quoteNumber = await nextQuoteNumber(input.tenantId);
  const [quote] = await db.insert(b2bQuotes).values({
    tenantId: input.tenantId,
    quoteNumber,
    businessAccountId: input.businessAccountId ?? null,
    customerId: input.customerId ?? null,
    currency: input.currency ?? "NOK",
    status: "draft",
    subtotalOre: totals.subtotalOre,
    vatOre: totals.vatOre,
    discountOre: totals.discountOre,
    totalOre: totals.totalOre,
    validUntil: input.validUntil ?? null,
    notesInternal: input.notesInternal ?? null,
    notesCustomer: input.notesCustomer ?? null,
    createdByUserId: input.createdByUserId ?? null,
  }).returning();

  const lineRows: InsertB2bQuoteLine[] = input.lines.map((l, i) => ({
    quoteId: quote.id,
    productId: l.productId ?? null,
    variantId: l.variantId ?? null,
    description: l.description,
    sku: l.sku ?? null,
    quantity: l.quantity,
    unitPriceOre: l.unitPriceOre,
    discountOre: l.discountOre ?? 0,
    vatRate: l.vatRate ?? 25,
    position: i,
  }));
  const insertedLines = lineRows.length
    ? await db.insert(b2bQuoteLines).values(lineRows).returning()
    : [];
  return { quote, lines: insertedLines };
}

async function setQuoteStatusScoped(
  quoteId: string,
  tenantId: string,
  status: B2bQuoteStatus,
  patch: Partial<B2bQuote> = {},
): Promise<B2bQuote | null> {
  const [updated] = await db.update(b2bQuotes)
    .set({ status, updatedAt: new Date(), ...patch })
    .where(and(eq(b2bQuotes.id, quoteId), eq(b2bQuotes.tenantId, tenantId)))
    .returning();
  return updated ?? null;
}

export async function sendQuote(quoteId: string, tenantId: string): Promise<B2bQuote | null> {
  const [existing] = await db.select().from(b2bQuotes)
    .where(and(eq(b2bQuotes.id, quoteId), eq(b2bQuotes.tenantId, tenantId)))
    .limit(1);
  if (!existing) return null;
  const token = existing.publicToken ?? randomBytes(24).toString("hex");
  return setQuoteStatusScoped(quoteId, tenantId, "sent", { sentAt: new Date(), publicToken: token });
}

export async function markViewed(quoteId: string, tenantId: string): Promise<B2bQuote | null> {
  const [existing] = await db.select().from(b2bQuotes)
    .where(and(eq(b2bQuotes.id, quoteId), eq(b2bQuotes.tenantId, tenantId)))
    .limit(1);
  if (!existing) return null;
  if (existing.status === "viewed" || existing.status === "accepted" || existing.status === "rejected") return existing;
  return setQuoteStatusScoped(quoteId, tenantId, "viewed", { viewedAt: new Date() });
}

export async function acceptQuote(quoteId: string, tenantId: string, opts: { convertedOrderId?: string | null } = {}): Promise<B2bQuote | null> {
  return setQuoteStatusScoped(quoteId, tenantId, "accepted", {
    acceptedAt: new Date(),
    convertedOrderId: opts.convertedOrderId ?? null,
  });
}

export async function rejectQuote(quoteId: string, tenantId: string): Promise<B2bQuote | null> {
  return setQuoteStatusScoped(quoteId, tenantId, "rejected", { rejectedAt: new Date() });
}

export async function expireOldQuotes(): Promise<number> {
  const result = await db.execute(sql`
    UPDATE b2b_quotes
       SET status = 'expired', updated_at = NOW()
     WHERE status IN ('draft','sent','viewed')
       AND valid_until IS NOT NULL
       AND valid_until < NOW()
  `);
  return Number(result.rowCount ?? 0);
}

export async function listQuotes(input: { tenantId: string; status?: B2bQuoteStatus; limit?: number }): Promise<B2bQuote[]> {
  const where = input.status
    ? and(eq(b2bQuotes.tenantId, input.tenantId), eq(b2bQuotes.status, input.status))
    : eq(b2bQuotes.tenantId, input.tenantId);
  return db.select().from(b2bQuotes).where(where).orderBy(desc(b2bQuotes.createdAt)).limit(input.limit ?? 100);
}

export async function getQuoteWithLines(quoteId: string, tenantId: string): Promise<{ quote: B2bQuote; lines: B2bQuoteLine[] } | null> {
  const [quote] = await db.select().from(b2bQuotes)
    .where(and(eq(b2bQuotes.id, quoteId), eq(b2bQuotes.tenantId, tenantId)))
    .limit(1);
  if (!quote) return null;
  const lines = await db.select().from(b2bQuoteLines).where(eq(b2bQuoteLines.quoteId, quoteId));
  return { quote, lines };
}
