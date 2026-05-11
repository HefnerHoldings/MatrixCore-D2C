// Task #1974 — Bundles B-1: enhetstester for discount-evaluator.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeBundlePriceOre, sumLineTotals } from "../bundle-pricing";

describe("bundle-pricing", () => {
  const lines = [
    { unitPriceOre: 10000, quantity: 2 }, // 20 000 øre
    { unitPriceOre: 5000, quantity: 1 },  //  5 000 øre
  ]; // sum = 25 000

  it("returnerer null når ingen discountKind er satt (legacy-fallback)", () => {
    assert.equal(computeBundlePriceOre({ discountKind: null, discountValue: 0, lines }), null);
    assert.equal(computeBundlePriceOre({ discountKind: undefined, discountValue: 100, lines }), null);
  });

  it("fixed_total returnerer verdien direkte og gulver på 0", () => {
    assert.equal(computeBundlePriceOre({ discountKind: "fixed_total", discountValue: 19900, lines }), 19900);
    assert.equal(computeBundlePriceOre({ discountKind: "fixed_total", discountValue: -50, lines }), 0);
  });

  it("percent_off_components clamper 0..100", () => {
    assert.equal(computeBundlePriceOre({ discountKind: "percent_off_components", discountValue: 10, lines }), 22500);
    assert.equal(computeBundlePriceOre({ discountKind: "percent_off_components", discountValue: 0, lines }), 25000);
    assert.equal(computeBundlePriceOre({ discountKind: "percent_off_components", discountValue: 100, lines }), 0);
    assert.equal(computeBundlePriceOre({ discountKind: "percent_off_components", discountValue: 150, lines }), 0);
    assert.equal(computeBundlePriceOre({ discountKind: "percent_off_components", discountValue: -10, lines }), 25000);
  });

  it("fixed_off_components trekker fra øre og gulver på 0", () => {
    assert.equal(computeBundlePriceOre({ discountKind: "fixed_off_components", discountValue: 5000, lines }), 20000);
    assert.equal(computeBundlePriceOre({ discountKind: "fixed_off_components", discountValue: 999999, lines }), 0);
  });

  it("bxgy gir N billigste enheter gratis (per-enhet, ikke per linje)", () => {
    // units (sortert): 5000, 10000, 10000  → 1 gratis ⇒ trekk 5000
    assert.equal(computeBundlePriceOre({ discountKind: "bxgy", discountValue: 1, lines }), 20000);
    // 2 gratis ⇒ trekk 5000 + 10000 = 15000
    assert.equal(computeBundlePriceOre({ discountKind: "bxgy", discountValue: 2, lines }), 10000);
    // 0 gratis = full pris
    assert.equal(computeBundlePriceOre({ discountKind: "bxgy", discountValue: 0, lines }), 25000);
    // Flere gratis enn antall enheter ⇒ alt gratis
    assert.equal(computeBundlePriceOre({ discountKind: "bxgy", discountValue: 99, lines }), 0);
  });

  it("sumLineTotals håndterer 0/negativ trygt", () => {
    assert.equal(sumLineTotals([]), 0);
    assert.equal(sumLineTotals([{ unitPriceOre: 100, quantity: 0 }]), 0);
    assert.equal(sumLineTotals([{ unitPriceOre: -100, quantity: 5 }]), 0);
  });
});
