// Task #1949 — Storefront-side prisliste-resolver.
//
// Når en innlogget B2B-kunde besøker storefronten skal hun se sin tildelte
// prisliste-pris (via `priceLists` + `priceListItems` + `priceListAssignments`),
// ikke standard B2C-pris. Denne fila samler oppslags-logikken slik at både
// `/products`-listen, enkeltprodukt-endepunktet og checkout-pipelinen
// (drafts + express-start) bruker EKSAKT samme regler:
//   - kunde må være innlogget (`req.session.customerId`).
//   - `resolvePriceListForCustomer` slår opp aktiv tildeling først via
//     customer-id, deretter via org.nr (fra `customers`-tabellen).
//   - `lookupPriceListItemPrice` slår opp en linje i listen via productSlug
//     (eller sku — vi prefererer slug fordi `products` ikke har sku-kolonne).
//   - `minQty` må være oppfylt for at override skal slå inn — ellers faller
//     vi tilbake til standard-pris (samme oppførsel som å ikke ha en linje).
//
// Resultatet caches per `(customerId | orgNumber)`-nøkkel i en kort TTL så
// vi ikke kjører to spørringer per request. Cache invalideres eksplisitt fra
// admin-routene i `server/routes/sales-engine.ts` ved alle CRUD-operasjoner
// på prislister, linjer eller tildelinger.

import type { Request } from "express";
import { db } from "../../db";
import { eq } from "drizzle-orm";
import { customers } from "@shared/schema";
import {
  resolvePriceListForCustomer,
  listPriceListItems,
} from "../../storage/sales-engine";
import type { PriceList, PriceListItem } from "@shared/schema";
import { logger } from "../../logger";
import { tryResolveUnifiedPriceForProduct } from "../profit-engine/unified-pricing-shim";
import type { ProfitChannel } from "@shared/schema";

const TAG = "PriceListResolver";

export interface CustomerContext {
  customerId: string | null;
  orgNumber: string | null;
}

export interface ResolvedPriceList {
  priceList: PriceList;
  itemsBySlug: Map<string, PriceListItem>;
  itemsBySku: Map<string, PriceListItem>;
}

const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  resolved: ResolvedPriceList | null;
  expiresAt: number;
}

const customerCache = new Map<string, CacheEntry>();

function cacheKey(ctx: CustomerContext): string | null {
  if (ctx.customerId) return `cust:${ctx.customerId}`;
  if (ctx.orgNumber) return `org:${ctx.orgNumber}`;
  return null;
}

/** Eksplisitt cache-invalidering. Kalles fra admin-CRUD på prislister så
 *  endringer er synlige umiddelbart neste gang en kunde laster siden. */
export function invalidatePriceListResolverCache(): void {
  customerCache.clear();
}

/** Hent customer-kontekst fra request-sesjonen. Returnerer null hvis ingen
 *  kunde er innlogget. Org.nr slås opp fra `customers`-tabellen — vi cacher
 *  hele oppslaget, så det er greit å kjøre én ekstra spørring her. */
export async function resolveCustomerContext(req: Request): Promise<CustomerContext | null> {
  const customerId = (req as Request & { session?: { customerId?: string } }).session?.customerId ?? null;
  if (!customerId) return null;
  try {
    const [row] = await db
      .select({ id: customers.id, orgNumber: customers.orgNumber })
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!row) return { customerId, orgNumber: null };
    return { customerId: row.id, orgNumber: row.orgNumber ?? null };
  } catch (err) {
    logger.warn(TAG, "resolveCustomerContext: customer-oppslag feilet", { error: String(err) });
    return { customerId, orgNumber: null };
  }
}

/** Slå opp aktiv prisliste + linjer for en kunde. Returnerer null hvis
 *  ingen aktiv tildeling finnes. Resultatet caches kort. */
export async function getResolvedPriceListForCustomer(
  ctx: CustomerContext,
): Promise<ResolvedPriceList | null> {
  const key = cacheKey(ctx);
  if (!key) return null;
  const now = Date.now();
  const cached = customerCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.resolved;
  }
  let resolved: ResolvedPriceList | null = null;
  try {
    const pl = await resolvePriceListForCustomer({
      customerId: ctx.customerId,
      orgNumber: ctx.orgNumber,
    });
    if (pl) {
      const items = await listPriceListItems(pl.id);
      const itemsBySlug = new Map<string, PriceListItem>();
      const itemsBySku = new Map<string, PriceListItem>();
      for (const it of items) {
        if (it.productSlug) itemsBySlug.set(it.productSlug.toLowerCase(), it);
        if (it.sku) itemsBySku.set(it.sku.toLowerCase(), it);
      }
      resolved = { priceList: pl, itemsBySlug, itemsBySku };
    }
  } catch (err) {
    logger.warn(TAG, "getResolvedPriceListForCustomer feilet", { error: String(err) });
    resolved = null;
  }
  customerCache.set(key, { resolved, expiresAt: now + CACHE_TTL_MS });
  return resolved;
}

/** Snarvei: kombiner `resolveCustomerContext` + `getResolvedPriceListForCustomer`. */
export async function getPriceListForRequest(req: Request): Promise<ResolvedPriceList | null> {
  const ctx = await resolveCustomerContext(req);
  if (!ctx) return null;
  return getResolvedPriceListForCustomer(ctx);
}

/** Finn matchende prislinje for et produkt. `qty` brukes til å håndheve
 *  `minQty` — under terskel returnerer vi null så standard-pris brukes. */
export function findPriceListItem(
  resolved: ResolvedPriceList,
  identifier: { productSlug?: string | null; sku?: string | null },
  qty = 1,
): PriceListItem | null {
  let hit: PriceListItem | null = null;
  if (identifier.productSlug) {
    hit = resolved.itemsBySlug.get(identifier.productSlug.toLowerCase()) ?? null;
  }
  if (!hit && identifier.sku) {
    hit = resolved.itemsBySku.get(identifier.sku.toLowerCase()) ?? null;
  }
  if (!hit) return null;
  if (qty < (hit.minQty ?? 1)) return null;
  return hit;
}

/** Beregn override-pris (i øre, eks. mva) for et produkt. Returnerer null
 *  hvis ingen override gjelder — da skal standard-prisen vises. */
export function computeOverrideUnitPriceMinor(
  resolved: ResolvedPriceList,
  identifier: { productSlug?: string | null; sku?: string | null },
  basePriceMinor: number,
  qty = 1,
): number | null {
  const item = findPriceListItem(resolved, identifier, qty);
  if (item) return item.unitPriceExVat;
  // Fall tilbake til list-default-rabatt hvis konfigurert. defaultDiscountPct
  // er hele prosent (0–100); 0 betyr "bruk standardpris".
  const pct = resolved.priceList.defaultDiscountPct ?? 0;
  if (pct > 0 && pct < 100 && basePriceMinor > 0) {
    return Math.round(basePriceMinor * (100 - pct) / 100);
  }
  return null;
}

/** Task #1951 — beregn override-pris (i øre, eks. mva) for et BUNDLE.
 *  Tre regler, evaluert i rekkefølge — første treff vinner:
 *    1) Bundle-spesifikk linje via `bundleSku` (matchet i SKU-mappet,
 *       krever `minQty <= 1` siden én "Legg alle"-trykk = én instans)
 *       ⇒ returnerer linjens `unitPriceExVat`.
 *    2) Komponent-sum: hvis hver komponent (matchet via `productSlug`
 *       først, deretter `sku`) finnes i prislisten med oppfylt `minQty`,
 *       returnerer vi summen av (komponent-pris × qty). Manglende
 *       komponent ⇒ vi forkaster denne regelen og prøver (3).
 *    3) Prislistens `defaultDiscountPct` på `basePriceMinor` (samme
 *       fallback som standalone-produkter, jf. Task #1949).
 *  Returnerer null når ingen regel slår inn, slik at standard
 *  `bundles.priceOre` brukes uendret. */
export interface BundleComponentForPricing {
  sku: string | null;
  productSlug: string | null;
  quantity: number;
}

export function computeBundleOverridePriceMinor(
  resolved: ResolvedPriceList,
  identifier: { bundleSku: string | null; components?: BundleComponentForPricing[] },
  basePriceMinor: number,
): number | null {
  // (1) Bundle-spesifikk linje
  if (identifier.bundleSku) {
    const hit = resolved.itemsBySku.get(identifier.bundleSku.toLowerCase()) ?? null;
    if (hit && (hit.minQty ?? 1) <= 1) {
      return hit.unitPriceExVat;
    }
  }
  // (2) Komponent-sum — alle komponenter må ha en prislinje med
  // oppfylt minQty. Mangler én, faller vi gjennom til (3).
  const components = identifier.components ?? [];
  if (components.length > 0) {
    let sum = 0;
    let allMatched = true;
    for (const c of components) {
      let item: PriceListItem | null = null;
      if (c.productSlug) {
        item = resolved.itemsBySlug.get(c.productSlug.toLowerCase()) ?? null;
      }
      if (!item && c.sku) {
        item = resolved.itemsBySku.get(c.sku.toLowerCase()) ?? null;
      }
      if (!item || c.quantity < (item.minQty ?? 1)) {
        allMatched = false;
        break;
      }
      sum += item.unitPriceExVat * c.quantity;
    }
    if (allMatched && sum > 0) {
      return sum;
    }
  }
  // (3) Default-rabatt
  const pct = resolved.priceList.defaultDiscountPct ?? 0;
  if (pct > 0 && pct < 100 && basePriceMinor > 0) {
    return Math.round(basePriceMinor * (100 - pct) / 100);
  }
  return null;
}

/** Test-only: tøm cachen mellom test-cases. */
export function _resetPriceListResolverCacheForTests(): void {
  customerCache.clear();
}

/** Task #2410 — Forsøk å hente unified-pris (Task #2375) for et storefront-
 *  produkt. Returnerer øre-pris hvis flagget er på OG kunden har en
 *  matchende unified-assignment, ellers null. Storefront-call sites kjeder
 *  dette FØR den legacy-baserte `computeOverrideUnitPriceMinor`-fallbacken,
 *  så `unified ?? legacy ?? base` gir riktig prioritet:
 *    1. unified (Task #2375 / kontrakt + unified_price_lists)
 *    2. legacy storefront price-list-override (Task #1949 / price_lists)
 *    3. produktets standardpris.
 *
 *  Channel defaulter til "b2c" — dette dekker både B2C-besøkende og
 *  innloggede cross-org wholesale-kunder hvor wholesale-listen er satt
 *  med `channel="all"`. Kalleren kan overstyre med f.eks.
 *  "wholesale_cross_org" hvis konteksten er kjent.
 */
export async function tryUnifiedStorefrontPriceMinor(
  ctx: CustomerContext | null,
  identifier: { productId: string; productSlug?: string | null; sku?: string | null },
  basePriceMinor: number,
  qty = 1,
  channel: Exclude<ProfitChannel, "all"> = "b2c",
): Promise<number | null> {
  // Anonyme besøkende har ingen assignment-input — unified vil alltid
  // returnere null. Hopp over for å spare et DB-oppslag.
  if (!ctx || (!ctx.customerId && !ctx.orgNumber)) return null;
  const resolved = await tryResolveUnifiedPriceForProduct({
    productId: identifier.productId,
    productSlug: identifier.productSlug ?? null,
    sku: identifier.sku ?? null,
    channel,
    quantity: qty,
    customerId: ctx.customerId ?? null,
    orgNumber: ctx.orgNumber ?? null,
    productBasePriceOre: basePriceMinor,
    skipPricingRules: true,
  });
  return resolved ? resolved.priceOre : null;
}

/** Snarvei som leser customer-context fra request og kaller
 *  `tryUnifiedStorefrontPriceMinor`. */
export async function tryUnifiedStorefrontPriceForRequest(
  req: Request,
  identifier: { productId: string; productSlug?: string | null; sku?: string | null },
  basePriceMinor: number,
  qty = 1,
  channel: Exclude<ProfitChannel, "all"> = "b2c",
): Promise<number | null> {
  const ctx = await resolveCustomerContext(req);
  return tryUnifiedStorefrontPriceMinor(ctx, identifier, basePriceMinor, qty, channel);
}
