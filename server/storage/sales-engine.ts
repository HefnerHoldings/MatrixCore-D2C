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

export type PriceListWithCounts = PriceList & { itemCount: number; assignmentCount: number };

export async function listPriceLists(opts: { activeOnly?: boolean } = {}): Promise<PriceListWithCounts[]> {
  // Task #1945 — drizzle's `${table.column}`-interpolasjon i sql``-tags
  // produserer UNQUALIFIED kolonnenavn (`"price_list_id" = "id"`), så den
  // korrelerte subspørringen sammenliknet inner-tabellens FK med seg selv
  // i stedet for outer `price_lists.id`. Resultatet ble at `itemCount` og
  // `assignmentCount` alltid var 0. Vi bygger derfor SQL-en med eksplisitte
  // table-kvalifiserte navn via `sql.identifier` så outer-/inner-referansen
  // er entydig.
  const itemCountSql = sql<number>`(
    SELECT COUNT(*)::int FROM ${priceListItems}
    WHERE ${sql.identifier("price_list_items")}.${sql.identifier("price_list_id")} = ${sql.identifier("price_lists")}.${sql.identifier("id")}
  )`;
  const assignmentCountSql = sql<number>`(
    SELECT COUNT(*)::int FROM ${priceListAssignments}
    WHERE ${sql.identifier("price_list_assignments")}.${sql.identifier("price_list_id")} = ${sql.identifier("price_lists")}.${sql.identifier("id")}
  )`;
  const baseSelect = {
    id: priceLists.id,
    name: priceLists.name,
    description: priceLists.description,
    currency: priceLists.currency,
    customerType: priceLists.customerType,
    defaultDiscountPct: priceLists.defaultDiscountPct,
    isActive: priceLists.isActive,
    createdAt: priceLists.createdAt,
    updatedAt: priceLists.updatedAt,
    itemCount: itemCountSql,
    assignmentCount: assignmentCountSql,
  };
  const rows = opts.activeOnly
    ? await db.select(baseSelect).from(priceLists).where(eq(priceLists.isActive, true)).orderBy(desc(priceLists.createdAt))
    : await db.select(baseSelect).from(priceLists).orderBy(desc(priceLists.createdAt));
  return rows.map((r) => ({
    ...r,
    itemCount: Number(r.itemCount ?? 0),
    assignmentCount: Number(r.assignmentCount ?? 0),
  }));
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

// Task #1943 — bulk-importer linjer fra CSV. Dedupliserer mot eksisterende
// `(productSlug | sku | productName)` i samme prisliste slik at flere
// importer av samme fil ikke dobler radene.
export async function bulkInsertPriceListItems(
  priceListId: string,
  rows: Array<Omit<InsertPriceListItem, "priceListId">>,
): Promise<{ inserted: number; skipped: number }> {
  if (rows.length === 0) return { inserted: 0, skipped: 0 };
  const existing = await db.select().from(priceListItems).where(eq(priceListItems.priceListId, priceListId));
  const seen = new Set<string>();
  for (const e of existing) {
    if (e.productSlug) seen.add(`slug:${e.productSlug.toLowerCase()}`);
    if (e.sku) seen.add(`sku:${e.sku.toLowerCase()}`);
    if (!e.productSlug && !e.sku) seen.add(`name:${e.productName.toLowerCase()}`);
  }
  const fresh: Array<Omit<InsertPriceListItem, "priceListId"> & { priceListId: string }> = [];
  let skipped = 0;
  for (const r of rows) {
    const key = r.productSlug
      ? `slug:${r.productSlug.toLowerCase()}`
      : r.sku
      ? `sku:${r.sku.toLowerCase()}`
      : `name:${r.productName.toLowerCase()}`;
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    fresh.push({ ...r, priceListId });
  }
  if (fresh.length === 0) return { inserted: 0, skipped };
  await db.insert(priceListItems).values(fresh);
  return { inserted: fresh.length, skipped };
}

export async function updatePriceListItem(id: string, data: Partial<InsertPriceListItem>): Promise<PriceListItem | undefined> {
  // Task #1945 — sikkerhets-strip: aldri tillat at PATCH endrer `id` eller
  // flytter linja til en annen prisliste, selv om kalleren skulle ha sendt
  // det med (Zod-allow-listen i route-laget gjør dette i praksis umulig,
  // men vi har belt-and-braces her i tilfelle en framtidig caller bypasser
  // route-skjemaet).
  const safe = { ...data } as Record<string, unknown>;
  delete safe.id;
  delete safe.priceListId;
  const [row] = await db.update(priceListItems)
    .set({ ...safe, updatedAt: new Date() })
    .where(eq(priceListItems.id, id))
    .returning();
  return row;
}

// Task #1945 — slå opp et items priceListId før mutasjoner så audit-log
// kan referere til parent-listen, og slett-ruten kan invalidere cachen
// med riktig scope.
export async function getPriceListItem(id: string): Promise<PriceListItem | undefined> {
  const [row] = await db.select().from(priceListItems).where(eq(priceListItems.id, id));
  return row;
}

export async function getPriceListAssignment(id: string): Promise<PriceListAssignment | undefined> {
  const [row] = await db.select().from(priceListAssignments).where(eq(priceListAssignments.id, id));
  return row;
}

export async function deletePriceListItem(id: string): Promise<void> {
  await db.delete(priceListItems).where(eq(priceListItems.id, id));
}

// ===== Assignments =====

export type PriceListAssignmentWithCustomer = PriceListAssignment & {
  customerName: string | null;
  companyName: string | null;
};

export async function listPriceListAssignments(priceListId?: string): Promise<PriceListAssignmentWithCustomer[]> {
  // Join customers både på direkte customerId-match OG på orgNumber-match.
  // Det dekker org.nr-tildelinger (uten customerId) der det finnes en
  // customer-rad med samme org.nr — slik at companyName fortsatt vises.
  const joinCond = or(
    eq(customers.id, priceListAssignments.customerId),
    and(
      sql`${priceListAssignments.orgNumber} IS NOT NULL`,
      eq(customers.orgNumber, priceListAssignments.orgNumber),
    ),
  );
  const sel = {
    id: priceListAssignments.id,
    priceListId: priceListAssignments.priceListId,
    customerId: priceListAssignments.customerId,
    orgNumber: priceListAssignments.orgNumber,
    notes: priceListAssignments.notes,
    createdAt: priceListAssignments.createdAt,
    // Task #1945 — `updatedAt` ble lagt til på price_list_assignments som
    // tie-breaker i `resolvePriceListForCustomer`. Vi må også selecte og
    // returnere kolonnen her, ellers driver mapper-typen ut av synk med
    // `PriceListAssignment.$inferSelect` (compile-error i strict TS).
    updatedAt: priceListAssignments.updatedAt,
    customerFirstName: customers.firstName,
    customerLastName: customers.lastName,
    companyName: customers.companyName,
  };
  const rows = priceListId
    ? await db.select(sel).from(priceListAssignments)
        .leftJoin(customers, joinCond)
        .where(eq(priceListAssignments.priceListId, priceListId))
        .orderBy(desc(priceListAssignments.createdAt))
    : await db.select(sel).from(priceListAssignments)
        .leftJoin(customers, joinCond)
        .orderBy(desc(priceListAssignments.createdAt));
  // Join kan gi flere rader pr. assignment hvis flere customers deler
  // samme org.nr — dedupliser og behold første ikke-tomme felt.
  const byId = new Map<string, PriceListAssignmentWithCustomer>();
  for (const r of rows) {
    const fullName = [r.customerFirstName, r.customerLastName].filter(Boolean).join(" ").trim() || null;
    const existing = byId.get(r.id);
    if (existing) {
      existing.customerName = existing.customerName ?? fullName;
      existing.companyName = existing.companyName ?? r.companyName ?? null;
      continue;
    }
    byId.set(r.id, {
      id: r.id,
      priceListId: r.priceListId,
      customerId: r.customerId,
      orgNumber: r.orgNumber,
      notes: r.notes,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      customerName: fullName,
      companyName: r.companyName ?? null,
    });
  }
  return Array.from(byId.values());
}

export async function createPriceListAssignment(data: InsertPriceListAssignment): Promise<PriceListAssignment> {
  // Task #1945 — sett `updatedAt` eksplisitt så tie-breakeren i
  // `resolvePriceListForCustomer` kan stole på at nylig opprettede
  // assignments faktisk har en frisk timestamp (default-now() på kolonnen
  // dekker dette, men vi er eksplisitte i tilfelle data sendes via en
  // path som setter andre tidspunkter).
  const now = new Date();
  const [row] = await db.insert(priceListAssignments)
    .values({ ...data, updatedAt: now })
    .returning();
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
  // Task #1945 — deterministisk presedens via TO separate spørringer:
  //   1) en kunde-tildeling (customer_id-match) vinner ALLTID over en
  //      org.nr-tildeling, uavhengig av tidspunkt.
  //   2) innen samme type bryter vi likeskap på nyeste
  //      `priceListAssignments.updatedAt`, deretter på listas
  //      `priceLists.updatedAt`. Det gir et stabilt resultat også når
  //      en kunde har flere overlappende tildelinger.
  if (opts.customerId) {
    const [row] = await db.select({ pl: priceLists })
      .from(priceListAssignments)
      .innerJoin(priceLists, eq(priceLists.id, priceListAssignments.priceListId))
      .where(and(
        eq(priceListAssignments.customerId, opts.customerId),
        eq(priceLists.isActive, true),
      ))
      .orderBy(desc(priceListAssignments.updatedAt), desc(priceLists.updatedAt))
      .limit(1);
    if (row) return row.pl;
  }
  if (opts.orgNumber) {
    const [row] = await db.select({ pl: priceLists })
      .from(priceListAssignments)
      .innerJoin(priceLists, eq(priceLists.id, priceListAssignments.priceListId))
      .where(and(
        eq(priceListAssignments.orgNumber, opts.orgNumber),
        eq(priceLists.isActive, true),
      ))
      .orderBy(desc(priceListAssignments.updatedAt), desc(priceLists.updatedAt))
      .limit(1);
    if (row) return row.pl;
  }
  return null;
}

/**
 * Task #1944 — utvidet svar fra prislisten-oppslaget. `source` indikerer om
 * vi traff en eksplisitt `price_list_items`-rad ('item') eller falt tilbake
 * til listens `default_discount_pct` mot produktets basePriceOre
 * ('default_discount'). `appliedDiscountPct` settes kun for fallback-veien
 * (eksplisitte items kan ha vilkårlig pris). `minQty` reflekteres alltid
 * — kallere må selv enforce at `requestedQty >= minQty` (se `enforce`
 * nedenfor for å la helperen returnere null når kravet er brutt).
 */
export interface PriceListLookupResult {
  unitPriceExVat: number;
  source: "item" | "default_discount";
  minQty: number;
  appliedDiscountPct?: number;
  item?: PriceListItem;
}

/**
 * Hent prisliste-pris for en SKU eller produkt-slug. Faller tilbake til
 * `defaultDiscountPct * basePriceOre` hvis ingen eksplisitt linje finnes
 * og `basePriceOre` er gitt. Returnerer null hvis hverken eksplisitt
 * linje eller fallback gir en pris, eller hvis `enforce.qty < minQty`.
 *
 * Alle priser er i ØRE.
 */
export async function lookupPriceListItemPrice(
  priceListId: string,
  identifier: { sku?: string | null; productSlug?: string | null },
  opts?: { qty?: number; basePriceOre?: number | null; enforceMinQty?: boolean },
): Promise<PriceListLookupResult | null> {
  const orParts = [];
  if (identifier.sku) orParts.push(eq(priceListItems.sku, identifier.sku));
  if (identifier.productSlug) orParts.push(eq(priceListItems.productSlug, identifier.productSlug));

  let item: PriceListItem | null = null;
  if (orParts.length > 0) {
    const [row] = await db.select().from(priceListItems)
      .where(and(eq(priceListItems.priceListId, priceListId), or(...orParts)))
      .limit(1);
    item = row ?? null;
  }

  if (item) {
    const minQty = item.minQty ?? 1;
    if (opts?.enforceMinQty && (opts?.qty ?? 1) < minQty) {
      // Under listens minimumsantall — kaller fortsetter med standardpris
      // (returner null så vi ikke pretender at B2B-prisen gjelder).
      return null;
    }
    return {
      unitPriceExVat: item.unitPriceExVat,
      source: "item",
      minQty,
      item,
    };
  }

  // Fallback: hvis listen har en `defaultDiscountPct` > 0 og kalleren
  // gir oss `basePriceOre`, regn ut effektiv pris. Skal aldri lekke
  // gratis-produkter — hvis basePriceOre mangler, returner null.
  const basePriceOre = opts?.basePriceOre ?? null;
  if (!basePriceOre || basePriceOre <= 0) return null;

  const [pl] = await db.select().from(priceLists).where(eq(priceLists.id, priceListId)).limit(1);
  const pct = pl?.defaultDiscountPct ?? 0;
  if (pct <= 0) return null;

  const unitPriceExVat = Math.max(0, Math.round(basePriceOre * (1 - pct / 100)));
  return {
    unitPriceExVat,
    source: "default_discount",
    minQty: 1,
    appliedDiscountPct: pct,
  };
}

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
