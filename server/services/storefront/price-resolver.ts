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

/** Test-only: tøm cachen mellom test-cases. */
export function _resetPriceListResolverCacheForTests(): void {
  customerCache.clear();
}
