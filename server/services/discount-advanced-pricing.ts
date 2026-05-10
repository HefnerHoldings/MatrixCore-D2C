// Task #1966 — Avanserte rabatt-typer (R-4): tiered, bxgy, bundle_fixed.
//
// Felles helpers som brukes av apply-endepunktet (preview) og
// checkout-pipeline (faktisk uttrekk). Funksjonene er rene — de tar
// inn rabatt-rad + ordre-kontekst og returnerer beløpet (ØRE) som
// skal trekkes fra. Ingen DB-kall, ingen side-effekter — det gjør dem
// trivielle å unit-teste.

import type { DiscountCode, DiscountTier } from "@shared/schema/discounts";

export interface PricingItem {
  productId: string | null;
  unitPriceOre: number; // pris pr enhet i ØRE
  quantity: number;
}

/** Trapp-rabatt: velg det høyeste matchende trinnet. */
export function computeTieredAmountOre(
  dc: Pick<DiscountCode, "tiers">,
  orderAmountOre: number,
): number {
  const tiers = (dc.tiers ?? []) as DiscountTier[];
  if (tiers.length === 0) return 0;
  // Sortér synkende på terskel, plukk første som ordrebeløpet når.
  const sorted = [...tiers].sort((a, b) => b.minOrderValueOre - a.minOrderValueOre);
  const winner = sorted.find((t) => orderAmountOre >= t.minOrderValueOre);
  if (!winner) return 0;
  if (winner.tierKind === "fixed_ore") {
    return Math.min(winner.discountValue, orderAmountOre);
  }
  // Default: prosent (0..100).
  const pct = Math.max(0, Math.min(100, winner.discountValue));
  return Math.round((orderAmountOre * pct) / 100);
}

/** Buy X Get Y free. Greedy: trekker `floor(qualifying_quantity / buyQ) * getQ`
 *  enheter av de billigste matchende "Y"-varene. */
export function computeBxgyAmountOre(
  dc: Pick<DiscountCode, "buyQuantity" | "getQuantity" | "getProductIds" | "scope" | "scopeIds">,
  items: PricingItem[],
): number {
  const buyQ = dc.buyQuantity ?? 0;
  const getQ = dc.getQuantity ?? 0;
  if (buyQ <= 0 || getQ <= 0 || items.length === 0) return 0;
  const scopeIds = (dc.scopeIds ?? []) as string[];
  const getIds = (dc.getProductIds ?? []) as string[];

  // Hva regnes som "X" (kvalifiserende)? Hvis scope=products med IDer
  // bruker vi de, ellers alle items.
  const qualifies = (it: PricingItem): boolean => {
    if (dc.scope === "products" && scopeIds.length > 0) {
      return !!it.productId && scopeIds.includes(it.productId);
    }
    return true;
  };
  // Hva regnes som "Y"? Hvis getProductIds er tom = samme som X.
  const isGetItem = (it: PricingItem): boolean => {
    if (getIds.length === 0) return qualifies(it);
    return !!it.productId && getIds.includes(it.productId);
  };

  // "Buy X, Get Y free" — set-størrelse er X+Y siden Y-enhetene
  // forbrukes fra samme kvalifiserende pool. Eks: buy=1, get=1 og
  // 2 enheter i kurv → 1 sett (1 betalt + 1 gratis), IKKE 2 sett.
  const qualifyingQty = items
    .filter(qualifies)
    .reduce((acc, it) => acc + Math.max(0, it.quantity), 0);
  const sets = Math.floor(qualifyingQty / (buyQ + getQ));
  if (sets <= 0) return 0;
  let freeUnitsToGive = sets * getQ;

  // Bygg en flat liste over "Y"-enheter sortert på pris (billigst først),
  // og trekk de N billigste.
  const flatGetUnits: number[] = [];
  for (const it of items) {
    if (!isGetItem(it)) continue;
    for (let i = 0; i < it.quantity; i += 1) {
      flatGetUnits.push(Math.max(0, it.unitPriceOre));
    }
  }
  flatGetUnits.sort((a, b) => a - b);
  let amount = 0;
  for (const price of flatGetUnits) {
    if (freeUnitsToGive <= 0) break;
    amount += price;
    freeUnitsToGive -= 1;
  }
  return amount;
}

/** Bundle-fixed: alle bundle-produkter MÅ være i kurven (minst 1 stk hver).
 *  Rabatten er differansen mellom samlet enhetspris for bundle-varene
 *  (kun 1 stk per produkt) og `bundleTotalOre`. Returnerer 0 hvis bundlen
 *  ikke matcher. */
export function computeBundleFixedAmountOre(
  dc: Pick<DiscountCode, "bundleProductIds" | "bundleTotalOre">,
  items: PricingItem[],
): number {
  const bundleIds = (dc.bundleProductIds ?? []) as string[];
  const totalOre = dc.bundleTotalOre ?? 0;
  if (bundleIds.length === 0 || totalOre <= 0) return 0;
  // Bygg pris-oppslag pr produkt (laveste enhetspris per produkt).
  const priceByProduct = new Map<string, number>();
  for (const it of items) {
    if (!it.productId) continue;
    if (it.quantity <= 0) continue;
    const cur = priceByProduct.get(it.productId);
    if (cur === undefined || it.unitPriceOre < cur) {
      priceByProduct.set(it.productId, it.unitPriceOre);
    }
  }
  // Krev at ALLE bundle-produkter er representert.
  for (const pid of bundleIds) {
    if (!priceByProduct.has(pid)) return 0;
  }
  const bundleListPrice = bundleIds.reduce((acc, pid) => acc + (priceByProduct.get(pid) ?? 0), 0);
  if (bundleListPrice <= totalOre) return 0;
  return bundleListPrice - totalOre;
}

/** Felles dispatcher — returnerer rabattbeløp i ØRE for én code-rad
 *  basert på dens type. Faller tilbake til 0 for ukjente typer slik at
 *  callere ikke krasjer ved ny type-introduksjon. */
export function computeAdvancedDiscountAmountOre(
  dc: Pick<DiscountCode, "discountType" | "tiers" | "buyQuantity" | "getQuantity"
    | "getProductIds" | "bundleProductIds" | "bundleTotalOre" | "scope" | "scopeIds">,
  ctx: { orderAmountOre: number; items: PricingItem[] },
): number {
  switch (dc.discountType) {
    case "tiered":
      return computeTieredAmountOre(dc, ctx.orderAmountOre);
    case "bxgy":
      return computeBxgyAmountOre(dc, ctx.items);
    case "bundle_fixed":
      return computeBundleFixedAmountOre(dc, ctx.items);
    default:
      return 0;
  }
}
