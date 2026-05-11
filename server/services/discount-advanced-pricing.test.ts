// Task #1966 — Unit-tester for avanserte rabatt-typer (R-4).
// Rene funksjoner — ingen DB. Kjøres med node:test.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeTieredAmountOre,
  computeBxgyAmountOre,
  computeBundleFixedAmountOre,
  computeAdvancedDiscountAmountOre,
} from "./discount-advanced-pricing";

describe("computeTieredAmountOre", () => {
  const dc = {
    tiers: [
      { minOrderValueOre: 50000, tierKind: "percent" as const, discountValue: 5 },
      { minOrderValueOre: 100000, tierKind: "percent" as const, discountValue: 10 },
      { minOrderValueOre: 200000, tierKind: "fixed_ore" as const, discountValue: 30000 },
    ],
  };

  it("returnerer 0 når ordren er under laveste trinn", () => {
    assert.equal(computeTieredAmountOre(dc, 49999), 0);
  });

  it("velger HØYESTE matchende trinn — ikke første", () => {
    // 150 000 ØRE matcher både 5 % og 10 % — vi skal velge 10 %.
    assert.equal(computeTieredAmountOre(dc, 150000), 15000);
  });

  it("støtter fixed_ore-trinn", () => {
    assert.equal(computeTieredAmountOre(dc, 250000), 30000);
  });

  it("kapper fixed_ore til ordre-beløpet", () => {
    const small = { tiers: [{ minOrderValueOre: 100, tierKind: "fixed_ore" as const, discountValue: 999999 }] };
    assert.equal(computeTieredAmountOre(small, 500), 500);
  });
});

describe("computeBxgyAmountOre", () => {
  it("returnerer 0 når qualifyingQty < buyQ", () => {
    const dc = { buyQuantity: 3, getQuantity: 1, getProductIds: [], scope: "all" as const, scopeIds: [] };
    const items = [{ productId: "p1", unitPriceOre: 10000, quantity: 2 }];
    assert.equal(computeBxgyAmountOre(dc, items), 0);
  });

  it("trekker den BILLIGSTE Y-enheten ved 2-for-1", () => {
    const dc = { buyQuantity: 1, getQuantity: 1, getProductIds: [], scope: "all" as const, scopeIds: [] };
    // 2 enheter á forskjellig pris — kjøp 1, få 1 = trekk billigste.
    const items = [
      { productId: "p1", unitPriceOre: 10000, quantity: 1 },
      { productId: "p2", unitPriceOre: 6000, quantity: 1 },
    ];
    assert.equal(computeBxgyAmountOre(dc, items), 6000);
  });

  it("respekterer scope=products for X (kvalifiserende)", () => {
    const dc = { buyQuantity: 2, getQuantity: 1, getProductIds: [], scope: "products" as const, scopeIds: ["p1"] };
    const items = [
      { productId: "p1", unitPriceOre: 5000, quantity: 1 }, // bare 1 X
      { productId: "p2", unitPriceOre: 4000, quantity: 5 }, // p2 er IKKE i scope
    ];
    // 1 < 2 = kvalifiserer ikke.
    assert.equal(computeBxgyAmountOre(dc, items), 0);
  });

  it("returnerer 0 når buyQ eller getQ er 0", () => {
    const items = [{ productId: "p1", unitPriceOre: 10000, quantity: 5 }];
    assert.equal(computeBxgyAmountOre({ buyQuantity: 0, getQuantity: 1, getProductIds: [], scope: "all" as const, scopeIds: [] }, items), 0);
    assert.equal(computeBxgyAmountOre({ buyQuantity: 1, getQuantity: 0, getProductIds: [], scope: "all" as const, scopeIds: [] }, items), 0);
  });
});

describe("computeBundleFixedAmountOre", () => {
  it("returnerer 0 hvis ETT bundle-produkt mangler i kurven", () => {
    const dc = { bundleProductIds: ["p1", "p2", "p3"], bundleTotalOre: 50000 };
    const items = [
      { productId: "p1", unitPriceOre: 30000, quantity: 1 },
      { productId: "p2", unitPriceOre: 30000, quantity: 1 },
    ];
    assert.equal(computeBundleFixedAmountOre(dc, items), 0);
  });

  it("trekker differansen list-pris vs bundle-pris", () => {
    const dc = { bundleProductIds: ["p1", "p2"], bundleTotalOre: 40000 };
    const items = [
      { productId: "p1", unitPriceOre: 30000, quantity: 1 },
      { productId: "p2", unitPriceOre: 30000, quantity: 2 },
    ];
    // List = 60 000, bundle = 40 000 → trekk = 20 000.
    assert.equal(computeBundleFixedAmountOre(dc, items), 20000);
  });

  it("returnerer 0 når list-pris ≤ bundle-pris (ingen rabatt)", () => {
    const dc = { bundleProductIds: ["p1"], bundleTotalOre: 99999 };
    const items = [{ productId: "p1", unitPriceOre: 5000, quantity: 1 }];
    assert.equal(computeBundleFixedAmountOre(dc, items), 0);
  });
});

describe("computeAdvancedDiscountAmountOre — dispatcher", () => {
  it("returnerer 0 for ukjent type", () => {
    // @ts-expect-error vilje-feil for å teste fallback
    const r = computeAdvancedDiscountAmountOre({ discountType: "fictional" }, { orderAmountOre: 100, items: [] });
    assert.equal(r, 0);
  });
});
