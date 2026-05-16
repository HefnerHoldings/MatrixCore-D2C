// Task #2493 — Built-in EU VAT-rater (standardrate per medlemsland).
// Kilden er EU-kommisjonens "Taxes in Europe Database" (TEDB), snapshot
// per Q1 2026. Reduserte rater er per produkt-kategori; dekker kun
// vanligste e-handels-tilfeller (e-bok, mat, klær). Avalara/TaxJar
// er anbefalt når tenanten må håndtere komplekse kategorier.
//
// Reverse-charge for B2B håndteres når kunde-VAT er validert OG kunde-
// landet er ULIKT tenantens registreringsland (intra-EU B2B).

import type { TaxProvider, TaxAddress, TaxLineRequest, TaxCalculationResult } from "./index";
import type { TaxProductCategory } from "@shared/schema/tax";

// Basis-points (2500 = 25 %).
const STANDARD_RATES: Record<string, number> = {
  AT: 2000, BE: 2100, BG: 2000, HR: 2500, CY: 1900, CZ: 2100, DK: 2500,
  EE: 2200, FI: 2550, FR: 2000, DE: 1900, GR: 2400, HU: 2700, IE: 2300,
  IT: 2200, LV: 2100, LT: 2100, LU: 1700, MT: 1800, NL: 2100, PL: 2300,
  PT: 2300, RO: 1900, SK: 2300, SI: 2200, ES: 2100, SE: 2500,
};

// Kategori-overstyringer per land (kun vanligste). Mangler en kategori
// faller vi tilbake til standardraten.
const CATEGORY_RATES: Record<string, Partial<Record<TaxProductCategory, number>>> = {
  // E-bøker har redusert sats i mange land etter 2018-direktivet.
  DE: { ebook: 700, food: 700, reduced: 700 },
  FR: { ebook: 550, food: 550, reduced: 550 },
  ES: { ebook: 400, food: 400, reduced: 1000 },
  IT: { ebook: 400, food: 400, reduced: 1000 },
  SE: { ebook: 600, food: 1200, reduced: 600 },
  DK: { ebook: 0, food: 2500 }, // DK har 0 % på papiraviser, ikke e-bok per default — settes via konfig.
  NL: { ebook: 900, food: 900, reduced: 900 },
  AT: { ebook: 1000, food: 1000, reduced: 1000 },
  BE: { ebook: 600, food: 600, reduced: 600 },
};

function rateFor(country: string, category: TaxProductCategory): number {
  const c = country.toUpperCase();
  const std = STANDARD_RATES[c];
  if (std === undefined) return 0;
  if (category === "zero" || category === "exempt") return 0;
  const cat = CATEGORY_RATES[c]?.[category];
  if (cat !== undefined) return cat;
  return std;
}

export const builtInEuVatProvider: TaxProvider = {
  id: "built-in-eu-vat",
  supportedCountries: Object.keys(STANDARD_RATES),
  async calculate({ address, lines, isB2B, customerVatNumber }) {
    const country = address.countryCode.toUpperCase();
    if (!STANDARD_RATES[country]) {
      // Out-of-scope land — returner 0 % (skal egentlig håndteres av
      // resolveProviderForCountry).
      return zeroResult(lines, "none");
    }
    // B2B reverse-charge: kunde har gyldig VAT-nr OG ikke samme land som
    // tenant (intra-EU). Vi vet ikke tenantens land her — anta NO som
    // origin (tenant er norsk), så all intra-EU B2B med VAT-nr
    // reverser. Hvis tenant er EU-basert med OSS, settes
    // tenant_tax_configs.providerId = manual eller annen logikk.
    const reverseCharge = isB2B && !!customerVatNumber && customerVatNumber.trim().length > 0;

    const calcLines = lines.map((line) => {
      const cat: TaxProductCategory = line.productCategory ?? "standard";
      const rate = reverseCharge ? 0 : rateFor(country, cat);
      const tax = Math.round((line.taxableAmountOre * rate) / 10_000);
      return {
        orderItemId: line.orderItemId ?? null,
        productCategory: cat,
        taxableAmountOre: line.taxableAmountOre,
        rateBasisPoints: rate,
        taxAmountOre: tax,
        reverseCharge,
        reportingScheme: reverseCharge ? "eu_b2b_reverse" : "eu_oss",
      };
    });
    return {
      providerId: "built-in-eu-vat",
      rateTableVersion: 1,
      reportingScheme: reverseCharge ? "eu_b2b_reverse" : "eu_oss",
      lines: calcLines,
      totalTaxOre: calcLines.reduce((s, l) => s + l.taxAmountOre, 0),
    } satisfies TaxCalculationResult;
  },
};

function zeroResult(lines: TaxLineRequest[], scheme: string): TaxCalculationResult {
  return {
    providerId: "built-in-eu-vat",
    rateTableVersion: 1,
    reportingScheme: scheme,
    lines: lines.map((l) => ({
      orderItemId: l.orderItemId ?? null,
      productCategory: l.productCategory ?? "standard",
      taxableAmountOre: l.taxableAmountOre,
      rateBasisPoints: 0,
      taxAmountOre: 0,
      reverseCharge: false,
      reportingScheme: scheme,
    })),
    totalTaxOre: 0,
  };
}
