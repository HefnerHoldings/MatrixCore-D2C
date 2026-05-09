// Task #1974 — Bundles B-1: Discount-modell-evaluator.
//
// Tar en bundle (med `discountKind` + `discountValue`) og en liste over
// komponent-priser (øre, eks. mva), og returnerer effektiv pris i øre.
//
// Reglene speiler `BUNDLE_DISCOUNT_KINDS` i `shared/schema/inventory-ext.ts`:
//   - fixed_total              ⇒ returner `discountValue` direkte (gulv 0).
//   - percent_off_components   ⇒ sum × (100 − value) / 100 (clamp 0..100).
//   - fixed_off_components     ⇒ sum − value (gulv 0).
//   - bxgy                     ⇒ trekk fra prisen på de N billigste enhetene
//                                  (N = `discountValue`, tolket som heltall).
//
// Funksjonen er ren — ingen DB-tilgang — slik at den lett kan testes
// isolert og brukes både fra storefront-routen (visning) og fra
// pricing-engine i checkout (autoritær pris). Returnerer null når
// `discountKind` ikke er satt; da skal kallstedet falle tilbake til
// `bundles.priceOre` slik som før Task #1974.

import type { BundleDiscountKind } from "@shared/schema";

/** Hjelper for runtime-bruk: bygg `BundlePricingLine[]` fra bundle-
 *  komponentene + et map fra SKU → `priceOre` (typisk fra
 *  `productInventory`), og evaluer discount-modellen. Returnerer null
 *  hvis bundlen ikke har en `discountKind` — da skal kallstedet bruke
 *  `bundles.priceOre` som før. */
export function computeBundleEffectiveBasePriceOre(
  bundle: { discountKind: BundleDiscountKind | null | undefined; discountValue: number | null | undefined },
  components: { componentSku: string; quantity: number }[],
  unitPriceOreBySku: Map<string, number | null | undefined>,
): number | null {
  if (!bundle.discountKind) return null;
  const lines: BundlePricingLine[] = components.map((c) => ({
    unitPriceOre: unitPriceOreBySku.get(c.componentSku) ?? 0,
    quantity: c.quantity,
  }));
  return computeBundlePriceOre({
    discountKind: bundle.discountKind,
    discountValue: bundle.discountValue,
    lines,
  });
}

/** Én komponent-linje i bundlen, allerede multiplisert opp med qty
 *  (per-enhet-pris × antall = `lineTotalOre`). For bxgy trenger vi
 *  per-enhet-pris og antall separat så vi kan trekke fra de billigste
 *  enkelte enhetene, ikke hele linjer. */
export interface BundlePricingLine {
  unitPriceOre: number;
  quantity: number;
}

export interface BundleDiscountInput {
  discountKind: BundleDiscountKind | null | undefined;
  discountValue: number | null | undefined;
  lines: BundlePricingLine[];
}

export function sumLineTotals(lines: BundlePricingLine[]): number {
  let sum = 0;
  for (const l of lines) {
    if (l.unitPriceOre > 0 && l.quantity > 0) sum += l.unitPriceOre * l.quantity;
  }
  return sum;
}

/** Beregn effektiv bundle-pris (øre) ut fra discount-modell. Returnerer
 *  null hvis ingen modell er satt — da skal kallstedet bruke
 *  `bundles.priceOre` (legacy-fallback). */
export function computeBundlePriceOre(input: BundleDiscountInput): number | null {
  const kind = input.discountKind ?? null;
  if (!kind) return null;

  const value = input.discountValue ?? 0;
  const componentSum = sumLineTotals(input.lines);

  switch (kind) {
    case "fixed_total":
      return Math.max(0, Math.round(value));

    case "percent_off_components": {
      if (componentSum <= 0) return 0;
      const pct = Math.max(0, Math.min(100, value));
      return Math.max(0, Math.round(componentSum * (100 - pct) / 100));
    }

    case "fixed_off_components":
      return Math.max(0, componentSum - Math.max(0, Math.round(value)));

    case "bxgy": {
      if (componentSum <= 0) return 0;
      const freeUnits = Math.max(0, Math.floor(value));
      if (freeUnits === 0) return componentSum;
      // Ekspander linjer til en flat liste av per-enhet-priser, sorter
      // stigende, og trekk fra de N billigste. Dette er BxGy-semantikken
      // (Buy X, Get Y free) der "Y" er de billigste enhetene.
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

    default: {
      // Defensiv: ukjent kind ⇒ ingen rabatt.
      return null;
    }
  }
}
