// Task #2441 (Kategori D) — RFQ-tjeneste.
//
// RFQ (Request for Quote) er det første berøringspunktet i B2B-flyten:
// kunden sender inn en forespørsel via /b2b-portalen eller admin
// oppretter den manuelt. Admin/sales tar den i review og lager et
// b2b_quote (tilbud) basert på den. Vi skiller bevisst RFQ fra quote
// så vi kan beholde den opprinnelige forespørselen som audit-spor selv
// om tilbudet endres.
//
// All by-id-tilgang scopes til tenantId for IDOR-vern.

import { and, eq, desc, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  rfqRequests,
  rfqLines,
  type RfqRequest,
  type RfqLine,
  type RfqStatus,
} from "@shared/schema";
import { writeRfqAudit } from "./rfq-audit";
import { createQuote, type QuoteLineInput } from "./quotes";

export interface RfqLineInput {
  productId?: string | null;
  variantId?: string | null;
  description: string;
  sku?: string | null;
  quantity: number;
  targetUnitPriceOre?: number | null;
  notes?: string | null;
}

async function nextRfqNumber(tenantId: string): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `RFQ-${year}-`;
  const result = await db.execute<{ n: number }>(sql`
    SELECT COUNT(*)::int AS n FROM rfq_requests
     WHERE tenant_id = ${tenantId} AND rfq_number LIKE ${prefix + "%"}
  `);
  const n = Number(result.rows?.[0]?.n ?? 0) + 1;
  return `${prefix}${String(n).padStart(5, "0")}`;
}

export async function createRfq(input: {
  tenantId: string;
  businessAccountId?: string | null;
  customerId?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  currency?: string;
  message?: string | null;
  lines: RfqLineInput[];
  source?: "admin" | "storefront" | "portal";
  actorUserId?: string | null;
  actorCustomerId?: string | null;
}): Promise<{ rfq: RfqRequest; lines: RfqLine[] }> {
  if (input.lines.length === 0) {
    throw new Error("RFQ må ha minst én linje");
  }
  const rfqNumber = await nextRfqNumber(input.tenantId);
  return await db.transaction(async (tx) => {
    const [rfq] = await tx.insert(rfqRequests).values({
      tenantId: input.tenantId,
      rfqNumber,
      businessAccountId: input.businessAccountId ?? null,
      customerId: input.customerId ?? null,
      contactName: input.contactName ?? null,
      contactEmail: input.contactEmail ?? null,
      contactPhone: input.contactPhone ?? null,
      currency: input.currency ?? "NOK",
      message: input.message ?? null,
      status: "new",
      metadata: { source: input.source ?? "admin" },
    }).returning();

    const lineRows = await tx.insert(rfqLines).values(
      input.lines.map((l, i) => ({
        rfqId: rfq.id,
        productId: l.productId ?? null,
        variantId: l.variantId ?? null,
        description: l.description,
        sku: l.sku ?? null,
        quantity: l.quantity,
        targetUnitPriceOre: l.targetUnitPriceOre ?? null,
        notes: l.notes ?? null,
        position: i,
      })),
    ).returning();

    await writeRfqAudit({
      tenantId: input.tenantId,
      rfqId: rfq.id,
      action: "rfq.created",
      actorUserId: input.actorUserId ?? null,
      actorCustomerId: input.actorCustomerId ?? null,
      details: { source: input.source ?? "admin", lineCount: lineRows.length },
    }, tx);

    return { rfq, lines: lineRows };
  });
}

export async function listRfqs(input: {
  tenantId: string;
  status?: RfqStatus;
  limit?: number;
}): Promise<RfqRequest[]> {
  const cond = input.status
    ? and(eq(rfqRequests.tenantId, input.tenantId), eq(rfqRequests.status, input.status))
    : eq(rfqRequests.tenantId, input.tenantId);
  const rows = await db.select().from(rfqRequests)
    .where(cond)
    .orderBy(desc(rfqRequests.createdAt))
    .limit(Math.min(500, input.limit ?? 100));
  return rows;
}

export async function getRfqWithLines(rfqId: string, tenantId: string): Promise<{ rfq: RfqRequest; lines: RfqLine[] } | null> {
  const [rfq] = await db.select().from(rfqRequests)
    .where(and(eq(rfqRequests.id, rfqId), eq(rfqRequests.tenantId, tenantId)))
    .limit(1);
  if (!rfq) return null;
  const lines = await db.select().from(rfqLines)
    .where(eq(rfqLines.rfqId, rfqId))
    .orderBy(rfqLines.position);
  return { rfq, lines };
}

export async function updateRfqStatus(input: {
  rfqId: string;
  tenantId: string;
  status: RfqStatus;
  assignedToUserId?: string | null;
  actorUserId?: string | null;
}): Promise<RfqRequest | null> {
  const set: Partial<RfqRequest> = { status: input.status, updatedAt: new Date() };
  if (input.assignedToUserId !== undefined) set.assignedToUserId = input.assignedToUserId;
  const [row] = await db.update(rfqRequests)
    .set(set)
    .where(and(eq(rfqRequests.id, input.rfqId), eq(rfqRequests.tenantId, input.tenantId)))
    .returning();
  if (!row) return null;
  await writeRfqAudit({
    tenantId: input.tenantId,
    rfqId: input.rfqId,
    action: "rfq.status_changed",
    actorUserId: input.actorUserId ?? null,
    details: { status: input.status, assignedToUserId: input.assignedToUserId ?? null },
  });
  return row;
}

/**
 * Konverterer en RFQ til et b2b_quote ved å mappe linjene over.
 *
 * Pris MÅ angis av admin (RFQ har bare target-pris fra kundens side).
 * Admin kan overstyre per-linje. Etter konvertering settes RFQ til
 * `quoted` og `quoteId` peker på det nye tilbudet.
 */
export async function convertRfqToQuote(input: {
  rfqId: string;
  tenantId: string;
  validUntil?: Date | null;
  notesInternal?: string | null;
  notesCustomer?: string | null;
  createdByUserId?: string | null;
  // Admin må angi unitPriceOre per RFQ-linje (matchet på rfqLineId).
  pricedLines: Array<{
    rfqLineId: string;
    unitPriceOre: number;
    discountOre?: number;
    vatRate?: number;
  }>;
}): Promise<{ quoteId: string; quoteNumber: string } | null> {
  const detail = await getRfqWithLines(input.rfqId, input.tenantId);
  if (!detail) return null;
  const priceMap = new Map(input.pricedLines.map((p) => [p.rfqLineId, p]));
  const quoteLines: QuoteLineInput[] = detail.lines.map((l) => {
    const priced = priceMap.get(l.id);
    if (!priced) throw new Error(`Mangler pris for RFQ-linje ${l.id} (${l.description})`);
    return {
      productId: l.productId,
      variantId: l.variantId,
      description: l.description,
      sku: l.sku,
      quantity: l.quantity,
      unitPriceOre: priced.unitPriceOre,
      discountOre: priced.discountOre ?? 0,
      vatRate: priced.vatRate ?? 25,
    };
  });

  const created = await createQuote({
    tenantId: input.tenantId,
    businessAccountId: detail.rfq.businessAccountId,
    customerId: detail.rfq.customerId,
    currency: detail.rfq.currency,
    validUntil: input.validUntil ?? null,
    notesInternal: input.notesInternal ?? null,
    notesCustomer: input.notesCustomer ?? null,
    createdByUserId: input.createdByUserId ?? null,
    lines: quoteLines,
  });

  await db.update(rfqRequests)
    .set({ status: "quoted", quoteId: created.quote.id, updatedAt: new Date() })
    .where(eq(rfqRequests.id, input.rfqId));

  await writeRfqAudit({
    tenantId: input.tenantId,
    rfqId: input.rfqId,
    quoteId: created.quote.id,
    action: "quote.created",
    actorUserId: input.createdByUserId ?? null,
    details: { quoteNumber: created.quote.quoteNumber, lineCount: quoteLines.length },
  });

  return { quoteId: created.quote.id, quoteNumber: created.quote.quoteNumber };
}
