// Task #1953 — Unit-tester for de rene prisliste-helpers i
// `price-resolver.ts`. Disse trenger ikke DB; vi bygger
// `ResolvedPriceList`-fikturen direkte og verifiserer at:
//   1) `findPriceListItem` matcher på slug (case-insensitive).
//   2) `findPriceListItem` faller tilbake til sku når slug mangler/ikke matcher.
//   3) `minQty` håndheves — qty under terskel ⇒ null (standard-pris).
//   4) `computeOverrideUnitPriceMinor` returnerer linjens unitPriceExVat ved hit.
//   5) `computeOverrideUnitPriceMinor` faller tilbake til `defaultDiscountPct`
//      når ingen linje matcher (gyldig pct og positiv basePris).
//   6) `defaultDiscountPct = 0` ⇒ ingen override (standard-pris brukes).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  findPriceListItem,
  computeOverrideUnitPriceMinor,
  type ResolvedPriceList,
} from "./price-resolver";
import type { PriceList, PriceListItem } from "@shared/schema";

function makeItem(overrides: Partial<PriceListItem>): PriceListItem {
  const base: PriceListItem = {
    id: "item-1",
    priceListId: "pl-1",
    productSlug: null,
    sku: null,
    productName: "Demo",
    unitPriceExVat: 19900,
    minQty: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  return { ...base, ...overrides };
}

function makeResolved(opts: {
  defaultDiscountPct?: number;
  items?: PriceListItem[];
}): ResolvedPriceList {
  const priceList: PriceList = {
    id: "pl-1",
    name: "B2B Standard",
    description: null,
    currency: "NOK",
    customerType: "b2b",
    defaultDiscountPct: opts.defaultDiscountPct ?? 0,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const itemsBySlug = new Map<string, PriceListItem>();
  const itemsBySku = new Map<string, PriceListItem>();
  for (const it of opts.items ?? []) {
    if (it.productSlug) itemsBySlug.set(it.productSlug.toLowerCase(), it);
    if (it.sku) itemsBySku.set(it.sku.toLowerCase(), it);
  }
  return { priceList, itemsBySlug, itemsBySku };
}

test("findPriceListItem matcher på slug case-insensitivt", () => {
  const item = makeItem({ id: "i-slug", productSlug: "royal-tan-30", unitPriceExVat: 14900 });
  const resolved = makeResolved({ items: [item] });

  const hitLower = findPriceListItem(resolved, { productSlug: "royal-tan-30" });
  assert.equal(hitLower?.id, "i-slug");

  const hitMixed = findPriceListItem(resolved, { productSlug: "Royal-Tan-30" });
  assert.equal(hitMixed?.id, "i-slug", "skal matche uavhengig av casing");

  const miss = findPriceListItem(resolved, { productSlug: "ukjent-slug" });
  assert.equal(miss, null);
});

test("findPriceListItem faller tilbake til sku når slug ikke matcher", () => {
  const skuItem = makeItem({ id: "i-sku", sku: "RT-30", unitPriceExVat: 12000 });
  const resolved = makeResolved({ items: [skuItem] });

  const bySku = findPriceListItem(resolved, { productSlug: null, sku: "rt-30" });
  assert.equal(bySku?.id, "i-sku");

  // Slug-treff foretrekkes når begge finnes.
  const slugItem = makeItem({ id: "i-slug-pref", productSlug: "rt-30-pack", unitPriceExVat: 9000 });
  const dual = makeResolved({ items: [slugItem, skuItem] });
  const pref = findPriceListItem(dual, { productSlug: "rt-30-pack", sku: "RT-30" });
  assert.equal(pref?.id, "i-slug-pref", "slug-match skal vinne over sku-match");
});

test("findPriceListItem håndhever minQty (under terskel ⇒ null)", () => {
  const item = makeItem({ id: "i-min", productSlug: "rt-30", minQty: 5, unitPriceExVat: 9900 });
  const resolved = makeResolved({ items: [item] });

  assert.equal(findPriceListItem(resolved, { productSlug: "rt-30" }, 4), null,
    "qty=4 < minQty=5 skal returnere null");
  assert.equal(findPriceListItem(resolved, { productSlug: "rt-30" }, 5)?.id, "i-min",
    "qty=5 = minQty skal treffe");
  assert.equal(findPriceListItem(resolved, { productSlug: "rt-30" }, 10)?.id, "i-min",
    "qty over minQty skal treffe");
});

test("computeOverrideUnitPriceMinor returnerer linjens unitPriceExVat ved hit", () => {
  const item = makeItem({ productSlug: "rt-30", unitPriceExVat: 14900 });
  const resolved = makeResolved({ items: [item] });

  const price = computeOverrideUnitPriceMinor(resolved, { productSlug: "rt-30" }, 19900, 1);
  assert.equal(price, 14900);
});

test("computeOverrideUnitPriceMinor faller tilbake til defaultDiscountPct når ingen linje matcher", () => {
  const resolved = makeResolved({ defaultDiscountPct: 20, items: [] });

  // 19900 * 80% = 15920
  const price = computeOverrideUnitPriceMinor(resolved, { productSlug: "ny-slug" }, 19900, 1);
  assert.equal(price, 15920);
});

test("computeOverrideUnitPriceMinor — defaultDiscountPct=0 ⇒ ingen override", () => {
  const resolved = makeResolved({ defaultDiscountPct: 0, items: [] });
  const price = computeOverrideUnitPriceMinor(resolved, { productSlug: "x" }, 19900, 1);
  assert.equal(price, null);
});

test("computeOverrideUnitPriceMinor — pct utenfor (0,100) eller basePris=0 gir null", () => {
  // pct=100 ⇒ ekskludert (resultat ville vært 0); pct=-5 ⇒ ekskludert.
  for (const pct of [-5, 0, 100, 150]) {
    const resolved = makeResolved({ defaultDiscountPct: pct, items: [] });
    assert.equal(
      computeOverrideUnitPriceMinor(resolved, { productSlug: "x" }, 10000, 1),
      null,
      `pct=${pct} skal ikke gi override`,
    );
  }
  // basePris=0 ⇒ ingen override selv med gyldig pct.
  const resolved = makeResolved({ defaultDiscountPct: 25, items: [] });
  assert.equal(
    computeOverrideUnitPriceMinor(resolved, { productSlug: "x" }, 0, 1),
    null,
    "basePris=0 skal ikke gi override",
  );
});

test("computeOverrideUnitPriceMinor — linje under minQty faller til defaultDiscountPct hvis konfigurert", () => {
  const item = makeItem({ productSlug: "rt-30", unitPriceExVat: 9000, minQty: 5 });
  const resolved = makeResolved({ defaultDiscountPct: 10, items: [item] });

  // qty=2 < minQty=5 → linje gir ikke hit → fallback til 10% rabatt på base.
  // 19900 * 90% = 17910
  const price = computeOverrideUnitPriceMinor(resolved, { productSlug: "rt-30" }, 19900, 2);
  assert.equal(price, 17910);
});
