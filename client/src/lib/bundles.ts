// Task #1975 — Helpers for Bundles-admin (B-2).
//
// Pure helpers — ingen DB/API-kall. Brukes både i tabell og modal i
// `client/src/pages/admin/_shell/nettbutikk/Bundles.tsx`.
//
// Speiler `server/services/bundle-pricing.ts` for live-forhåndsvisning av
// effektiv bundle-pris i UI uten et ekstra rundtur til serveren.

export type BundleDiscountKind =
  | "fixed_total"
  | "percent_off_components"
  | "fixed_off_components"
  | "bxgy";

export interface BundleComponentLike {
  componentSku: string;
  quantity: number;
}

/** Antall enheter pr. lager pr. SKU. */
export type StockBySkuWarehouse = Map<string, Map<string, number>>;

/** Maks antall bundles som kan bygges _akkurat nå_, gitt summert lager
 *  pr. SKU på tvers av valgte lagre. Returnerer 0 hvis en komponent
 *  mangler helt; returnerer Infinity hvis det ikke finnes komponenter
 *  (defensivt — kallstedet bør sjekke). */
export function computeMaxBuildable(
  components: BundleComponentLike[],
  stockBySkuTotal: Map<string, number>,
): number {
  if (components.length === 0) return 0;
  let max = Infinity;
  for (const c of components) {
    if (c.quantity <= 0) continue;
    const stock = stockBySkuTotal.get(c.componentSku) ?? 0;
    const possible = Math.floor(stock / c.quantity);
    if (possible < max) max = possible;
    if (max === 0) return 0;
  }
  return max === Infinity ? 0 : max;
}

/** Summer lager pr. SKU på tvers av lagre. */
export function sumStockAcrossWarehouses(perWarehouse: { sku: string; quantity: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of perWarehouse) {
    map.set(r.sku, (map.get(r.sku) ?? 0) + (r.quantity ?? 0));
  }
  return map;
}

/** Tone for "Max byggbare"-badge basert på terskler. */
export function buildableTone(maxBuildable: number, threshold = 5): "ok" | "warn" | "danger" {
  if (maxBuildable <= 0) return "danger";
  if (maxBuildable < threshold) return "warn";
  return "ok";
}

/** Klient-speil av `computeBundlePriceOre` i `server/services/bundle-pricing.ts`.
 *  Returnerer effektiv pris i øre, eller `null` hvis ingen modell er valgt
 *  (da skal kallstedet falle tilbake til `priceOre` direkte). */
export function previewBundlePriceOre(input: {
  discountKind: BundleDiscountKind | null | undefined;
  discountValue: number | null | undefined;
  lines: { unitPriceOre: number; quantity: number }[];
}): number | null {
  if (!input.discountKind) return null;
  const value = input.discountValue ?? 0;
  const componentSum = input.lines.reduce((s, l) => {
    if (l.unitPriceOre > 0 && l.quantity > 0) return s + l.unitPriceOre * l.quantity;
    return s;
  }, 0);
  switch (input.discountKind) {
    case "fixed_total":
      return Math.max(0, Math.round(value));
    case "percent_off_components": {
      if (componentSum <= 0) return 0;
      const pct = Math.max(0, Math.min(100, value));
      return Math.max(0, Math.round((componentSum * (100 - pct)) / 100));
    }
    case "fixed_off_components":
      return Math.max(0, componentSum - Math.max(0, Math.round(value)));
    case "bxgy": {
      if (componentSum <= 0) return 0;
      const freeUnits = Math.max(0, Math.floor(value));
      if (freeUnits === 0) return componentSum;
      const units: number[] = [];
      for (const l of input.lines) {
        const qty = Math.max(0, Math.floor(l.quantity));
        for (let i = 0; i < qty; i++) units.push(Math.max(0, l.unitPriceOre));
      }
      units.sort((a, b) => a - b);
      const freed = Math.min(freeUnits, units.length);
      let discount = 0;
      for (let i = 0; i < freed; i++) discount += units[i];
      return Math.max(0, componentSum - discount);
    }
    default:
      return null;
  }
}
