// Task #1882 — Unit-test for `computeMarginPct` (rent funksjonell logikk;
// `updateProductPrice` testes via integration-suiten som har DB-tilgang).

import { describe, it, expect } from "vitest";
import { computeMarginPct } from "./product-price-service";

describe("computeMarginPct", () => {
  it("returnerer null når basisprisen mangler", () => {
    expect(computeMarginPct(null, 1000)).toBeNull();
  });
  it("returnerer null når kostprisen mangler", () => {
    expect(computeMarginPct(50000, null)).toBeNull();
  });
  it("returnerer null ved 0 eller negativ basis", () => {
    expect(computeMarginPct(0, 100)).toBeNull();
    expect(computeMarginPct(-100, 100)).toBeNull();
  });
  it("regner riktig margin på enkle tall (50%)", () => {
    expect(computeMarginPct(20000, 10000)).toBe(50);
  });
  it("regner riktig margin på øre-skala fra Ditt Produkt-katalog (489 kr basis, 159 kr kost)", () => {
    // 489 kr → 48900 øre, 159 kr → 15900 øre
    // (48900 - 15900) / 48900 = 0.6748... → 67.5 %
    expect(computeMarginPct(48900, 15900)).toBe(67.5);
  });
  it("returnerer 100 når kostprisen er 0", () => {
    expect(computeMarginPct(48900, 0)).toBe(100);
  });
  it("returnerer negativ margin når vi selger med tap", () => {
    expect(computeMarginPct(10000, 12000)).toBe(-20);
  });
});
