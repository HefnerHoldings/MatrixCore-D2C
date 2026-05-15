// Task #2493 — Norsk MVA innenlands. Standard 25 %, mat 15 %, transport
// & kino 12 %, e-bok/papiravis 0 %. Kun for ordrer som leveres innen
// Norge — for utenlands brukes EU/UK/Avalara/TaxJar.

import type { TaxProvider } from "./index";
import type { TaxProductCategory } from "@shared/schema/tax";

const RATES: Partial<Record<TaxProductCategory, number>> = {
  standard: 2500,
  reduced: 1500, // mat
  super_reduced: 1200, // transport
  zero: 0,
  exempt: 0,
  ebook: 0,
  food: 1500,
  clothing: 2500,
  digital_service: 2500,
};

export const builtInNoVatProvider: TaxProvider = {
  id: "built-in-no-vat",
  supportedCountries: ["NO"],
  async calculate({ lines }) {
    const calcLines = lines.map((line) => {
      const cat = line.productCategory ?? "standard";
      const rate = RATES[cat] ?? 2500;
      const tax = Math.round((line.taxableAmountOre * rate) / 10_000);
      return {
        orderItemId: line.orderItemId ?? null,
        productCategory: cat,
        taxableAmountOre: line.taxableAmountOre,
        rateBasisPoints: rate,
        taxAmountOre: tax,
        reverseCharge: false,
        reportingScheme: "no_vat",
      };
    });
    return {
      providerId: "built-in-no-vat",
      rateTableVersion: 1,
      reportingScheme: "no_vat",
      lines: calcLines,
      totalTaxOre: calcLines.reduce((s, l) => s + l.taxAmountOre, 0),
    };
  },
};
