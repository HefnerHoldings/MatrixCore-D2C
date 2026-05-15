// Storage-funksjoner for Salgsmotor (Task #451). Holder seg til samme
// funksjonelle mønster som server/storage/subscriptions.ts: alle metoder
// eksporteres direkte og brukes av routes via `* as salesStore`.
//
// Task #2412 — Legacy `priceLists`/`priceListItems`/`priceListAssignments`
// (Sales-Engine pris-lister) er fjernet. Bruk `unified_price_lists` via
// `resolveUnifiedPrice` (`server/services/profit-engine/price-resolver.ts`).

import { db } from "../db";
import { eq, desc, and, or, sql, ilike, inArray } from "drizzle-orm";
import {
  salesOffers, countryVatRates,
  customers, type Customer,
  type SalesOffer, type InsertSalesOffer,
  type CountryVatRate, type InsertCountryVatRate,
} from "@shared/schema";
import { randomBytes } from "crypto";

// ===== Sales offers =====

export interface ListSalesOffersOptions {
  status?: string[];
  customerId?: string;
  search?: string;
  limit?: number;
  offset?: number;
  // Task #1941 — server-side sortering for Tilbud-siden. Tillater bare
  // kjente kolonner; ukjent verdi defaulter til createdAt.
  sortBy?: "createdAt" | "expiresAt" | "totalIncVat";
  sortDir?: "asc" | "desc";
}

export async function listSalesOffers(
  opts: ListSalesOffersOptions = {},
): Promise<{ rows: SalesOffer[]; total: number }> {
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

  const sortCol =
    opts.sortBy === "expiresAt" ? salesOffers.expiresAt :
    opts.sortBy === "totalIncVat" ? salesOffers.totalIncVat :
    salesOffers.createdAt;
  const orderExpr = opts.sortDir === "asc" ? sortCol : desc(sortCol);

  const limit = Math.min(opts.limit ?? 200, 500);
  const offset = Math.max(opts.offset ?? 0, 0);

  const baseQ = where ? db.select().from(salesOffers).where(where) : db.select().from(salesOffers);
  const rows = await baseQ.orderBy(orderExpr).limit(limit).offset(offset);

  const countQ = where
    ? db.select({ count: sql<number>`count(*)::int` }).from(salesOffers).where(where)
    : db.select({ count: sql<number>`count(*)::int` }).from(salesOffers);
  const [{ count }] = await countQ;
  return { rows, total: Number(count ?? 0) };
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
  // Task #1940 — deterministisk ORDER BY så samme spørring alltid gir
  // samme rekkefølge. `updatedAt DESC` matcher resten av admin-listene
  // (sist oppdatert øverst) og hindrer at integrasjonstestene blir
  // flaky pga. Postgres sin internal-rekkefølge.
  const q = where
    ? db.select().from(customers).where(where).orderBy(desc(customers.updatedAt))
    : db.select().from(customers).orderBy(desc(customers.updatedAt));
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
