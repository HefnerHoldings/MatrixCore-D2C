// Storage-funksjoner for Salgsmotor (Task #451). Holder seg til samme
// funksjonelle mønster som server/storage/subscriptions.ts: alle metoder
// eksporteres direkte og brukes av routes via `* as salesStore`.

import { db } from "../db";
import { eq, desc, and, or, sql, ilike, inArray } from "drizzle-orm";
import {
  priceLists, priceListItems, priceListAssignments,
  salesOffers, countryVatRates,
  customers, type Customer,
  type PriceList, type InsertPriceList,
  type PriceListItem, type InsertPriceListItem,
  type PriceListAssignment, type InsertPriceListAssignment,
  type SalesOffer, type InsertSalesOffer,
  type CountryVatRate, type InsertCountryVatRate,
} from "@shared/schema";
import { randomBytes } from "crypto";

// ===== Price lists =====

export async function listPriceLists(opts: { activeOnly?: boolean } = {}): Promise<PriceList[]> {
  const where = opts.activeOnly ? eq(priceLists.isActive, true) : undefined;
  const q = where
    ? db.select().from(priceLists).where(where).orderBy(desc(priceLists.createdAt))
    : db.select().from(priceLists).orderBy(desc(priceLists.createdAt));
  return q;
}

export async function getPriceList(id: string): Promise<PriceList | undefined> {
  const [row] = await db.select().from(priceLists).where(eq(priceLists.id, id));
  return row;
}

export async function createPriceList(data: InsertPriceList): Promise<PriceList> {
  const [row] = await db.insert(priceLists).values(data).returning();
  return row;
}

export async function updatePriceList(id: string, data: Partial<InsertPriceList>): Promise<PriceList | undefined> {
  const [row] = await db.update(priceLists)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(priceLists.id, id))
    .returning();
  return row;
}

export async function deletePriceList(id: string): Promise<void> {
  await db.delete(priceLists).where(eq(priceLists.id, id));
}

// ===== Price list items =====

export async function listPriceListItems(priceListId: string): Promise<PriceListItem[]> {
  return db.select().from(priceListItems)
    .where(eq(priceListItems.priceListId, priceListId))
    .orderBy(priceListItems.productName);
}

export async function upsertPriceListItem(data: InsertPriceListItem): Promise<PriceListItem> {
  const [row] = await db.insert(priceListItems).values(data).returning();
  return row;
}

export async function updatePriceListItem(id: string, data: Partial<InsertPriceListItem>): Promise<PriceListItem | undefined> {
  const [row] = await db.update(priceListItems)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(priceListItems.id, id))
    .returning();
  return row;
}

export async function deletePriceListItem(id: string): Promise<void> {
  await db.delete(priceListItems).where(eq(priceListItems.id, id));
}

// ===== Assignments =====

export async function listPriceListAssignments(priceListId?: string): Promise<PriceListAssignment[]> {
  const q = priceListId
    ? db.select().from(priceListAssignments).where(eq(priceListAssignments.priceListId, priceListId))
    : db.select().from(priceListAssignments);
  return q.orderBy(desc(priceListAssignments.createdAt));
}

export async function createPriceListAssignment(data: InsertPriceListAssignment): Promise<PriceListAssignment> {
  const [row] = await db.insert(priceListAssignments).values(data).returning();
  return row;
}

export async function deletePriceListAssignment(id: string): Promise<void> {
  await db.delete(priceListAssignments).where(eq(priceListAssignments.id, id));
}

/**
 * Resolve hvilken prisliste som gjelder for en kunde — først via direkte
 * customer-id-tilknytning, deretter via org.nr. Returnerer null hvis ingen
 * passer eller listen er inaktiv.
 */
export async function resolvePriceListForCustomer(opts: {
  customerId?: string | null;
  orgNumber?: string | null;
}): Promise<PriceList | null> {
  const orParts = [];
  if (opts.customerId) orParts.push(eq(priceListAssignments.customerId, opts.customerId));
  if (opts.orgNumber) orParts.push(eq(priceListAssignments.orgNumber, opts.orgNumber));
  if (orParts.length === 0) return null;

  const rows = await db.select({
    pl: priceLists,
  })
    .from(priceListAssignments)
    .innerJoin(priceLists, eq(priceLists.id, priceListAssignments.priceListId))
    .where(and(or(...orParts), eq(priceLists.isActive, true)))
    .limit(1);

  return rows[0]?.pl ?? null;
}

/**
 * Hent prisliste-pris for en SKU eller produkt-slug. Returnerer effektiv
 * unitPriceExVat eller null hvis SKU/slug ikke finnes i listen.
 */
export async function lookupPriceListItemPrice(
  priceListId: string,
  identifier: { sku?: string | null; productSlug?: string | null },
): Promise<PriceListItem | null> {
  const orParts = [];
  if (identifier.sku) orParts.push(eq(priceListItems.sku, identifier.sku));
  if (identifier.productSlug) orParts.push(eq(priceListItems.productSlug, identifier.productSlug));
  if (orParts.length === 0) return null;
  const [row] = await db.select().from(priceListItems)
    .where(and(eq(priceListItems.priceListId, priceListId), or(...orParts)))
    .limit(1);
  return row ?? null;
}

// ===== Sales offers =====

export interface ListSalesOffersOptions {
  status?: string[];
  customerId?: string;
  search?: string;
  limit?: number;
}

export async function listSalesOffers(opts: ListSalesOffersOptions = {}): Promise<SalesOffer[]> {
  const conds = [];
  if (opts.status && opts.status.length > 0) conds.push(inArray(salesOffers.status, opts.status));
  if (opts.customerId) conds.push(eq(salesOffers.customerId, opts.customerId));
  if (opts.search) {
    const s = `%${opts.search}%`;
    conds.push(or(
      ilike(salesOffers.customerName, s),
      ilike(salesOffers.customerEmail, s),
      ilike(salesOffers.customerCompanyName, s),
      ilike(salesOffers.customerOrgNumber, s),
    )!);
  }
  const where = conds.length ? and(...conds) : undefined;
  const q = where
    ? db.select().from(salesOffers).where(where).orderBy(desc(salesOffers.createdAt))
    : db.select().from(salesOffers).orderBy(desc(salesOffers.createdAt));
  const rows = await q.limit(Math.min(opts.limit ?? 200, 500));
  return rows;
}

export async function getSalesOffer(id: string): Promise<SalesOffer | undefined> {
  const [row] = await db.select().from(salesOffers).where(eq(salesOffers.id, id));
  return row;
}

export async function getSalesOfferByToken(token: string): Promise<SalesOffer | undefined> {
  const [row] = await db.select().from(salesOffers).where(eq(salesOffers.token, token));
  return row;
}

export function generateOfferToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function createSalesOffer(data: InsertSalesOffer & { token?: string }): Promise<SalesOffer> {
  const token = data.token ?? generateOfferToken();
  const [row] = await db.insert(salesOffers).values({ ...data, token }).returning();
  return row;
}

export async function updateSalesOffer(id: string, data: Partial<InsertSalesOffer>): Promise<SalesOffer | undefined> {
  const [row] = await db.update(salesOffers)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(salesOffers.id, id))
    .returning();
  return row;
}

export async function markOfferStatus(
  id: string,
  status: SalesOffer["status"],
  extra: Partial<Pick<SalesOffer, "sentAt" | "viewedAt" | "acceptedAt" | "convertedOrderId" | "convertedInvoiceId">> = {},
): Promise<SalesOffer | undefined> {
  const [row] = await db.update(salesOffers)
    .set({ status, ...extra, updatedAt: new Date() })
    .where(eq(salesOffers.id, id))
    .returning();
  return row;
}

// ===== Country VAT rates =====

export async function listCountryVatRates(opts: { activeOnly?: boolean } = {}): Promise<CountryVatRate[]> {
  const where = opts.activeOnly ? eq(countryVatRates.isActive, true) : undefined;
  const q = where
    ? db.select().from(countryVatRates).where(where).orderBy(countryVatRates.countryName)
    : db.select().from(countryVatRates).orderBy(countryVatRates.countryName);
  return q;
}

export async function getCountryVatRate(countryCode: string): Promise<CountryVatRate | undefined> {
  const [row] = await db.select().from(countryVatRates)
    .where(eq(countryVatRates.countryCode, countryCode.toUpperCase()));
  return row;
}

export async function upsertCountryVatRate(data: InsertCountryVatRate): Promise<CountryVatRate> {
  const code = data.countryCode.toUpperCase();
  const [row] = await db.insert(countryVatRates)
    .values({ ...data, countryCode: code })
    .onConflictDoUpdate({
      target: countryVatRates.countryCode,
      set: {
        countryName: data.countryName,
        standardRate: data.standardRate,
        reducedRate: data.reducedRate,
        isEu: data.isEu,
        defaultOssScheme: data.defaultOssScheme,
        distanceSellingThresholdOre: data.distanceSellingThresholdOre,
        isActive: data.isActive,
        notes: data.notes,
        updatedAt: new Date(),
      },
    })
    .returning();
  return row;
}

/**
 * Returner sats + OSS-skjema for et land. Faller tilbake til 25% NO hvis
 * landet ikke er konfigurert i lookup.
 */
export async function resolveVatForCountry(
  countryCode: string | null | undefined,
): Promise<{ rate: number; ossScheme: string | null; isEu: boolean; countryCode: string }> {
  const code = (countryCode ?? "NO").toUpperCase();
  const row = await getCountryVatRate(code);
  if (!row) {
    // Fallback default
    return { rate: 25, ossScheme: null, isEu: false, countryCode: code };
  }
  return {
    rate: row.standardRate,
    ossScheme: row.defaultOssScheme,
    isEu: row.isEu,
    countryCode: code,
  };
}

// ===== Customer search (for manuell ordre / tilbud) =====

export interface CustomerSearchOptions {
  search?: string;
  customerType?: "b2c" | "b2b";
  limit?: number;
}

export async function searchCustomersForSales(opts: CustomerSearchOptions): Promise<Customer[]> {
  const conds = [];
  if (opts.customerType) conds.push(eq(customers.customerType, opts.customerType));
  if (opts.search) {
    const s = `%${opts.search}%`;
    conds.push(or(
      ilike(customers.firstName, s),
      ilike(customers.lastName, s),
      ilike(customers.email, s),
      ilike(customers.phone, s),
      ilike(customers.companyName, s),
      ilike(customers.orgNumber, s),
    )!);
  }
  const where = conds.length ? and(...conds) : undefined;
  const q = where
    ? db.select().from(customers).where(where)
    : db.select().from(customers);
  return q.limit(Math.min(opts.limit ?? 25, 100));
}

// ===== OSS-rapport =====

export interface OssReportRow {
  countryCode: string;
  invoiceCount: number;
  totalNetOre: number;
  totalVatOre: number;
  scheme: "oss" | "ioss";
}

export async function buildOssReport(period: { from: Date; to: Date }): Promise<OssReportRow[]> {
  // Samler fra invoices der status != cancelled og oss_scheme er satt.
  const rows = await db.execute(sql`
    SELECT
      i.country_code AS country_code,
      i.oss_scheme AS scheme,
      COUNT(*)::int AS invoice_count,
      COALESCE(SUM(i.amount - COALESCE(i.vat_amount, 0)), 0)::bigint AS total_net,
      COALESCE(SUM(i.vat_amount), 0)::bigint AS total_vat
    FROM invoices i
    WHERE i.status IN ('issued', 'paid', 'overdue', 'reminder_sent')
      AND i.oss_scheme IS NOT NULL
      AND i.issued_at >= ${period.from.toISOString()}
      AND i.issued_at <= ${period.to.toISOString()}
    GROUP BY i.country_code, i.oss_scheme
    ORDER BY i.country_code ASC
  `);
  const result: OssReportRow[] = [];
  for (const r of rows.rows as Array<Record<string, unknown>>) {
    result.push({
      countryCode: String(r.country_code ?? ""),
      scheme: String(r.scheme) as "oss" | "ioss",
      invoiceCount: Number(r.invoice_count ?? 0),
      totalNetOre: Number(r.total_net ?? 0),
      totalVatOre: Number(r.total_vat ?? 0),
    });
  }
  return result;
}
