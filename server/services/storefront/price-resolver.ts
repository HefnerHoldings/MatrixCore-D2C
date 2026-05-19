// Task #2412 — Tombstone.
//
// Tidligere lå storefront-side prisliste-oppslag her og slo opp legacy
// `priceLists`/`priceListItems`/`priceListAssignments` for innloggede
// B2B-kunder. Etter at de gamle tabellene er fjernet er all pris-
// resolvering konsolidert i `resolveUnifiedPrice`
// (`server/services/profit-engine/price-resolver.ts`), som brukes av
// checkout-pipeline + admin/B2B-routes.
//
// API-en er beholdt som en tynn no-op shim slik at storefront-v1.ts og
// dens kallere ikke trenger å vite at storefront-listen ikke lenger
// gjør per-kunde-pris-override på katalog-/produktsider. Override-
// funksjonene returnerer alltid `null` ⇒ standard B2C-pris vises på
// listen; B2B-pris snappes av unified-resolveren i checkout.

import type { Request } from "express";
import { tryResolveUnifiedPriceForProduct } from "../profit-engine/unified-pricing-shim";
import type { ProfitChannel } from "@shared/schema";

export interface CustomerContext {
  customerId: string | null;
  orgNumber: string | null;
}

export interface ResolvedPriceList {
  // Beholder shape-en så `priceList?.priceList.name`-aksesser i
  // storefront-v1.ts ikke knekker — men feltene fylles aldri ut nå.
  priceList: { id: string; name: string; defaultDiscountPct: number | null };
}

export interface BundleComponentForPricing {
  sku: string | null;
  productSlug: string | null;
  quantity: number;
}

export function invalidatePriceListResolverCache(): void {
  // No-op — det finnes ingen cache lenger.
}

export async function resolveCustomerContext(_req: Request): Promise<CustomerContext | null> {
  return null;
}

export async function getResolvedPriceListForCustomer(
  _ctx: CustomerContext,
): Promise<ResolvedPriceList | null> {
  return null;
}

export async function getPriceListForRequest(_req: Request): Promise<ResolvedPriceList | null> {
  return null;
}

export function findPriceListItem(
  _resolved: ResolvedPriceList,
  _identifier: { productSlug?: string | null; sku?: string | null },
  _qty = 1,
): null {
  return null;
}

export function computeOverrideUnitPriceMinor(
  _resolved: ResolvedPriceList,
  _identifier: { productSlug?: string | null; sku?: string | null },
  _basePriceMinor: number,
  _qty = 1,
): number | null {
  return null;
}

export function computeBundleOverridePriceMinor(
  _resolved: ResolvedPriceList,
  _identifier: { bundleSku: string | null; components?: BundleComponentForPricing[] },
  _basePriceMinor: number,
): number | null {
  return null;
}

export function _resetPriceListResolverCacheForTests(): void {
  // No-op.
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

/** Task #2423 — Unified-bundle-pris ved aggregering av komponent-priser.
 *
 *  Bundles eksisterer ikke som egne produkter i unified-modellen
 *  (`unified_price_lists_items` peker til `products.id`/slug/sku). For
 *  å gi B2B-kunder konsistent prising også på bundles regner vi bundle-
 *  prisen som SUMMEN av unified-pris × komponent-quantity over alle
 *  komponenter. Vi krever at ALLE komponenter har en unified-treff —
 *  ellers returnerer vi null så kalleren faller tilbake på legacy
 *  (`computeBundleOverridePriceMinor`, som i dag er en no-op shim, og
 *  derfra videre til discount-evaluator/`bundles.priceOre`).
 *
 *  Designvalg: aggregert komponent-pris (ikke egen bundle-linje i
 *  unified-listene). Begrunnelse:
 *    - Bundle-SKU er ikke et produkt i unified-modellen, så en egen
 *      bundle-linje ville krevd en kunstig `products`-rad eller et
 *      nytt skjema-felt.
 *    - Komponentene har allerede sine unified-tildelinger; ved å bruke
 *      dem direkte arver bundlen automatisk B2B-pris/kontrakt uten
 *      ekstra konfigurasjon.
 *    - Aggregert sum reflekterer det kunden faktisk betaler hvis hen
 *      kjøpte komponentene enkeltvis — bundle blir aldri DYRERE enn
 *      enkelt-kjøp.
 */
export async function tryUnifiedStorefrontBundlePriceMinor(
  ctx: CustomerContext | null,
  components: Array<{
    productId?: string | null;
    productSlug: string | null;
    sku: string | null;
    quantity: number;
  }>,
  channel: Exclude<ProfitChannel, "all"> = "b2c",
): Promise<number | null> {
  if (!ctx || (!ctx.customerId && !ctx.orgNumber)) return null;
  if (components.length === 0) return null;
  let total = 0;
  for (const c of components) {
    if (!c.productId && !c.productSlug && !c.sku) return null;
    const resolved = await tryResolveUnifiedPriceForProduct({
      productId: c.productId,
      productSlug: c.productSlug,
      sku: c.sku,
      channel,
      quantity: c.quantity,
      customerId: ctx.customerId ?? null,
      orgNumber: ctx.orgNumber ?? null,
      skipPricingRules: true,
    });
    if (!resolved) return null;
    total += resolved.priceOre * c.quantity;
  }
  return total;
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
