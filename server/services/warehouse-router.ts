// Task #1971 — Routing-engine: velg lager for en ordre.
//
// Reglene (i prioritert rekkefølge):
//   1) `is_active = true` (inaktive lager filtreres alltid bort)
//   2) Lageret betjener mottaker-landet:
//        servesCountries IS NULL (= alle land)  ELLER  country IN servesCountries
//      Mottaker-land normaliseres til ISO-3166 alpha-2 i upper-case.
//   3) Kandidaten har nok lager til å dekke alle SKU-er på ordren.
//      Vi sjekker (quantity - reserved) i `stock_per_warehouse` per SKU.
//      SKU-er uten registrert lager-rad behandles som 0.
//   4) Sortering: `priority ASC` (lavere = høyere prioritet), tiebreak
//      `is_default DESC` slik at default-lageret vinner mellom likeverdige.
//
// Fallback-kjede når ingen kandidat oppfyller alle reglene:
//   a) Slipp stock-kravet (kan rute til et lager som må re-stockes).
//   b) Bruk default-lageret (uavhengig av land).
//   c) Returner null + reason = "no_warehouse" — caller må håndtere.
//
// Determinisme: ved like priority + isDefault sorteres kandidatene på
// `id ASC` slik at samme ordre alltid ruter til samme lager mellom kall.

import { db } from "../db";
import { sql, eq, and, inArray, asc, desc } from "drizzle-orm";
import { warehouses, stockPerWarehouse, type Warehouse } from "@shared/schema/inventory-ext";
import { logger } from "../logger";

const TAG = "WarehouseRouter";

export interface OrderForRouting {
  id: string;
  countryCode?: string | null;
  /** Mottaker-postnummer. Brukes til prefiks-matching mot warehouse.servesPostalPrefixes. */
  postalCode?: string | null;
  /** Linjer på ordren — kun SKU + antall trengs for stock-sjekk. */
  items: Array<{ sku: string | null | undefined; quantity: number }>;
  /** Manuell overstyring fra admin — hvis satt, brukes den uten å regne. */
  warehouseId?: string | null;
}

export type RoutingReason =
  | "manual_override"
  | "single_warehouse"
  | "country_priority_stock"
  | "country_priority_no_stock"
  | "default_fallback"
  | "no_warehouse";

export interface RoutingDecision {
  warehouseId: string | null;
  warehouse: Warehouse | null;
  reason: RoutingReason;
  /** Alle aktive lager som ble vurdert, sortert etter priority. */
  candidates: Array<{
    warehouseId: string;
    name: string;
    priority: number;
    isDefault: boolean;
    servesCountry: boolean;
    hasStock: boolean;
    missingSkus: string[];
  }>;
}

function normalizeCountry(c: string | null | undefined): string {
  return (c ?? "NO").trim().toUpperCase();
}

function normalizePostal(p: string | null | undefined): string {
  return (p ?? "").replace(/\s+/g, "").toUpperCase();
}

/**
 * Task #1971 — Lengste matchende postnummer-prefiks. Returnerer 0 hvis
 * lageret ikke har prefiks-konfig (= ingen prefiks-bonus, men heller ikke
 * filtrert bort). Returnerer -1 hvis lageret HAR prefiks-konfig men
 * ingen av dem matcher (= dette lageret servicer ikke postnummeret).
 */
function postalMatchScore(prefixes: string[] | null | undefined, postal: string): number {
  if (!prefixes || prefixes.length === 0) return 0;
  if (!postal) return -1;
  let best = -1;
  for (const p of prefixes) {
    const norm = (p ?? "").trim().toUpperCase();
    if (norm && postal.startsWith(norm) && norm.length > best) best = norm.length;
  }
  return best;
}

/**
 * Pure routing-decision over et sett warehouses + stock-map. Eksportert for
 * å kunne unit-testes uten DB. `pickWarehouseForOrder` er DB-fasaden.
 */
export function decideRouting(args: {
  order: OrderForRouting;
  warehouses: Warehouse[];
  stockByWarehouseSku: Map<string, Map<string, number>>; // warehouseId → sku → available
}): RoutingDecision {
  const { order } = args;
  const country = normalizeCountry(order.countryCode);
  const postal = normalizePostal(order.postalCode);

  // 1) Manuell overstyring vinner alltid.
  if (order.warehouseId) {
    const wh = args.warehouses.find((w) => w.id === order.warehouseId) ?? null;
    return {
      warehouseId: order.warehouseId,
      warehouse: wh,
      reason: "manual_override",
      candidates: [],
    };
  }

  const active = args.warehouses.filter((w) => w.isActive !== false);
  if (active.length === 0) {
    return { warehouseId: null, warehouse: null, reason: "no_warehouse", candidates: [] };
  }

  // Backwards-compat: kun ett aktivt lager → bruk det uten å regne.
  if (active.length === 1) {
    const wh = active[0];
    return {
      warehouseId: wh.id,
      warehouse: wh,
      reason: "single_warehouse",
      candidates: [{
        warehouseId: wh.id,
        name: wh.name,
        priority: wh.priority ?? 100,
        isDefault: wh.isDefault === true,
        servesCountry: true,
        hasStock: true,
        missingSkus: [],
      }],
    };
  }

  const skusNeeded = new Map<string, number>();
  for (const it of order.items) {
    const sku = (it.sku ?? "").trim();
    if (!sku) continue;
    skusNeeded.set(sku, (skusNeeded.get(sku) ?? 0) + Math.max(0, it.quantity || 0));
  }

  // Sorter aktive lager: priority ASC, isDefault DESC, id ASC.
  const sorted = [...active].sort((a, b) => {
    const pa = a.priority ?? 100;
    const pb = b.priority ?? 100;
    if (pa !== pb) return pa - pb;
    if ((a.isDefault === true) !== (b.isDefault === true)) return a.isDefault === true ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  const candidates = sorted.map((w) => {
    const serves = !w.servesCountries || w.servesCountries.length === 0
      || w.servesCountries.map((c) => c.toUpperCase()).includes(country);
    // Task #1971 — postnummer-score: -1 = lager har prefiks-config men
    // ingen treffer; 0 = ingen prefiks-config (nøytral); >0 = match-lengde.
    const postalScore = postalMatchScore((w as Warehouse).servesPostalPrefixes, postal);
    const servesPostal = postalScore >= 0;
    const stockMap = args.stockByWarehouseSku.get(w.id) ?? new Map<string, number>();
    const missing: string[] = [];
    for (const [sku, need] of skusNeeded.entries()) {
      const avail = stockMap.get(sku) ?? 0;
      if (avail < need) missing.push(sku);
    }
    return {
      warehouseId: w.id,
      name: w.name,
      priority: w.priority ?? 100,
      isDefault: w.isDefault === true,
      servesCountry: serves,
      servesPostal,
      postalScore,
      hasStock: missing.length === 0,
      missingSkus: missing,
      _wh: w,
    };
  });

  // Re-sortering med postnummer-bonus: lengste prefix-match vinner FØR
  // priority. Negativ (HAR config men ikke match) sorteres bakerst.
  const byPostalAndPriority = (a: typeof candidates[number], b: typeof candidates[number]) => {
    if (a.postalScore !== b.postalScore) return b.postalScore - a.postalScore;
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.warehouseId.localeCompare(b.warehouseId);
  };
  const ranked = [...candidates].sort(byPostalAndPriority);

  const stripCandidate = (c: typeof candidates[number]) => {
    const { _wh: _w, servesPostal: _sp, postalScore: _ps, ...rest } = c;
    void _w; void _sp; void _ps;
    return rest;
  };

  // a) dekker land + postnummer + har lager
  const primary = ranked.find((c) => c.servesCountry && c.servesPostal && c.hasStock);
  if (primary) {
    return {
      warehouseId: primary.warehouseId,
      warehouse: primary._wh,
      reason: "country_priority_stock",
      candidates: ranked.map(stripCandidate),
    };
  }
  // b) dekker land (uten stock-krav, postnummer-prioritert)
  const secondary = ranked.find((c) => c.servesCountry && c.servesPostal);
  if (secondary) {
    return {
      warehouseId: secondary.warehouseId,
      warehouse: secondary._wh,
      reason: "country_priority_no_stock",
      candidates: ranked.map(stripCandidate),
    };
  }
  // c) default-lager
  const def = sorted.find((w) => w.isDefault === true);
  if (def) {
    return {
      warehouseId: def.id,
      warehouse: def,
      reason: "default_fallback",
      candidates: ranked.map(stripCandidate),
    };
  }
  // d) gi opp
  return {
    warehouseId: null,
    warehouse: null,
    reason: "no_warehouse",
    candidates: ranked.map(stripCandidate),
  };
}

/**
 * DB-fasade — laster aktive warehouses + stock og kjører `decideRouting`.
 * Brukes av admin-rutene (override-UI) og av `pullPendingShipments` for å
 * fylle inn `orders.warehouse_id` ved første lookup hvis den mangler.
 */
export async function pickWarehouseForOrder(order: OrderForRouting): Promise<RoutingDecision> {
  // Hent alle warehouses (vi trenger inaktive også for å kunne resolve
  // manual override som peker på et som var aktivt før).
  const allWh = await db.select().from(warehouses);
  const activeIds = allWh.filter((w) => w.isActive !== false).map((w) => w.id);
  const skus = Array.from(new Set(order.items.map((it) => (it.sku ?? "").trim()).filter(Boolean)));

  const stockMap = new Map<string, Map<string, number>>();
  if (activeIds.length > 0 && skus.length > 0) {
    const rows = await db
      .select()
      .from(stockPerWarehouse)
      .where(and(inArray(stockPerWarehouse.warehouseId, activeIds), inArray(stockPerWarehouse.sku, skus)));
    for (const r of rows) {
      let m = stockMap.get(r.warehouseId);
      if (!m) { m = new Map(); stockMap.set(r.warehouseId, m); }
      m.set(r.sku, Math.max(0, (r.quantity ?? 0) - (r.reserved ?? 0)));
    }
  }

  const decision = decideRouting({ order, warehouses: allWh, stockByWarehouseSku: stockMap });
  logger.debug?.(TAG, "routed", { orderId: order.id, warehouseId: decision.warehouseId, reason: decision.reason });
  return decision;
}

/**
 * Bygg ship-from ShippingAddress fra warehouse-raden, med env-fallback for
 * manglende felter. Brukes av label-flyten i `orders.ts`/`customer-portal.ts`/
 * `withdrawals-admin.ts` slik at hver 3PL/lager har sin egen avsender.
 */
export async function getShipFromAddressForWarehouse(
  warehouseId: string | null | undefined,
): Promise<{
  name: string; street: string; zip: string; city: string; country: string;
  email: string | null; phone: string | null;
}> {
  const env = {
    name: (process.env.SHIPPING_FROM_NAME ?? "Ditt Produkt AS").trim(),
    street: (process.env.SHIPPING_FROM_STREET ?? "Lager 1").trim(),
    zip: (process.env.SHIPPING_FROM_ZIP ?? "0150").trim(),
    city: (process.env.SHIPPING_FROM_CITY ?? "Oslo").trim(),
    country: (process.env.SHIPPING_FROM_COUNTRY ?? "NO").trim().toUpperCase(),
    email: ((process.env.SHIPPING_FROM_EMAIL ?? "").trim() || null) as string | null,
    phone: ((process.env.SHIPPING_FROM_PHONE ?? "").trim() || null) as string | null,
  };
  if (!warehouseId) return env;
  const [wh] = await db.select().from(warehouses).where(eq(warehouses.id, warehouseId)).limit(1);
  if (!wh) return env;
  const trim = (s: string | null | undefined) => (s ?? "").trim();
  return {
    name: trim(wh.shipFromName) || env.name,
    street: trim(wh.shipFromStreet) || trim(wh.address) || env.street,
    zip: trim(wh.shipFromZip) || trim(wh.zipCode) || env.zip,
    city: trim(wh.shipFromCity) || trim(wh.city) || env.city,
    country: (trim(wh.shipFromCountry) || trim(wh.country) || env.country).toUpperCase(),
    email: trim(wh.shipFromEmail) || env.email,
    phone: trim(wh.shipFromPhone) || env.phone,
  };
}
