// Task #2530 — Built-in US sales tax (state-rater).
// Tax-engine støtter Avalara/TaxJar for USA, men disse koster og krever
// konto. For småordrer mot USA er det nyttig å ha en innebygd fallback
// med statenes basis-rater (50 stater + DC). Lokal tax (county/city) lar
// vi fortsatt ekstern provider håndtere når den er konfigurert.
//
// Kilde: Tax Foundation "State and Local Sales Tax Rates, 2025",
// snapshot per Q1 2026. Fem stater har 0 % state sales tax (NOMAD):
// New Hampshire, Oregon, Montana, Alaska, Delaware.

import type { TaxProvider, TaxAddress } from "./index";
import { logger } from "../../logger";

const TAG = "TaxEngine/US";

// Basis-points (725 = 7.25 %). Kun state-nivå — lokal tax (county/city)
// skal hentes fra Avalara/TaxJar når tenanten trenger fullstendig rate.
export const US_STATE_RATES: Record<string, number> = {
  AL: 400,
  AK: 0,
  AZ: 560,
  AR: 650,
  CA: 725,
  CO: 290,
  CT: 635,
  DE: 0,
  DC: 600,
  FL: 600,
  GA: 400,
  HI: 400,
  ID: 600,
  IL: 625,
  IN: 700,
  IA: 600,
  KS: 650,
  KY: 600,
  LA: 445,
  ME: 550,
  MD: 600,
  MA: 625,
  MI: 600,
  MN: 688,
  MS: 700,
  MO: 423,
  MT: 0,
  NE: 550,
  NV: 685,
  NH: 0,
  NJ: 663,
  NM: 488,
  NY: 400,
  NC: 475,
  ND: 500,
  OH: 575,
  OK: 450,
  OR: 0,
  PA: 600,
  RI: 700,
  SC: 600,
  SD: 420,
  TN: 700,
  TX: 625,
  UT: 485,
  VT: 600,
  VA: 530,
  WA: 650,
  WV: 600,
  WI: 500,
  WY: 400,
};

// Normaliser region: "US-CA", "us-ca", "CA", "ca" -> "CA". Returnerer
// null hvis ingen state kan utledes.
export function normalizeUsState(region: string | null | undefined): string | null {
  if (!region) return null;
  const trimmed = region.trim().toUpperCase();
  if (trimmed.length === 0) return null;
  const stripped = trimmed.startsWith("US-") ? trimmed.slice(3) : trimmed;
  if (stripped.length !== 2) return null;
  return stripped;
}

function rateForState(address: TaxAddress): number {
  const state = normalizeUsState(address.region);
  if (state === null) {
    logger.warn(TAG, "US sales-tax fallback til 0 % — ingen state oppgitt i adresse", {
      postalCode: address.postalCode ?? null,
      city: address.city ?? null,
    });
    return 0;
  }
  const rate = US_STATE_RATES[state];
  if (rate === undefined) {
    logger.warn(TAG, "US sales-tax fallback til 0 % — ukjent state", { state });
    return 0;
  }
  return rate;
}

export const builtInUsSalesTaxProvider: TaxProvider = {
  id: "built-in-us-sales-tax",
  supportedCountries: ["US"],
  async calculate({ address, lines }) {
    const stateRate = rateForState(address);
    const calcLines = lines.map((line) => {
      const cat = line.productCategory ?? "standard";
      // Eksempt/zero-kategorier får 0 % uansett state.
      const rate = cat === "zero" || cat === "exempt" ? 0 : stateRate;
      const tax = Math.round((line.taxableAmountOre * rate) / 10_000);
      return {
        orderItemId: line.orderItemId ?? null,
        productCategory: cat,
        taxableAmountOre: line.taxableAmountOre,
        rateBasisPoints: rate,
        taxAmountOre: tax,
        reverseCharge: false,
        reportingScheme: "us_sales_tax_state",
      };
    });
    return {
      providerId: "built-in-us-sales-tax",
      rateTableVersion: 1,
      reportingScheme: "us_sales_tax_state",
      lines: calcLines,
      totalTaxOre: calcLines.reduce((s, l) => s + l.taxAmountOre, 0),
    };
  },
};
