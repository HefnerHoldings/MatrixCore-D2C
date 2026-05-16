// Task #2493 — Built-in UK VAT (post-Brexit). Standardrate 20 %, redusert
// 5 % (energi/visse goder), 0 % (mat/barneklær/bøker). Validering av
// kunde-VAT-nr går via HMRC (`hmrc-vat-validation.ts`).

import type { TaxProvider, TaxCalculationResult } from "./index";
import type { TaxProductCategory } from "@shared/schema/tax";

const RATES: Partial<Record<TaxProductCategory, number>> = {
  standard: 2000,
  reduced: 500,
  super_reduced: 0,
  zero: 0,
  exempt: 0,
  ebook: 0,
  food: 0,
  clothing: 0, // barneklær 0, voksen 20 — settes via productCategory='standard'.
  digital_service: 2000,
};

export const builtInUkVatProvider: TaxProvider = {
  id: "built-in-uk-vat",
  supportedCountries: ["GB"],
  async calculate({ address, lines, isB2B, customerVatNumber }) {
    if (address.countryCode.toUpperCase() !== "GB") {
      return {
        providerId: "built-in-uk-vat",
        rateTableVersion: 1,
        reportingScheme: "none",
        lines: lines.map((l) => ({
          orderItemId: l.orderItemId ?? null,
          productCategory: l.productCategory ?? "standard",
          taxableAmountOre: l.taxableAmountOre,
          rateBasisPoints: 0,
          taxAmountOre: 0,
          reverseCharge: false,
          reportingScheme: "none",
        })),
        totalTaxOre: 0,
      };
    }
    const reverseCharge = isB2B && !!customerVatNumber && customerVatNumber.trim().length > 0;
    const calcLines = lines.map((line) => {
      const cat = line.productCategory ?? "standard";
      const rate = reverseCharge ? 0 : (RATES[cat] ?? RATES.standard ?? 2000);
      const tax = Math.round((line.taxableAmountOre * rate) / 10_000);
      return {
        orderItemId: line.orderItemId ?? null,
        productCategory: cat,
        taxableAmountOre: line.taxableAmountOre,
        rateBasisPoints: rate,
        taxAmountOre: tax,
        reverseCharge,
        reportingScheme: reverseCharge ? "uk_b2b_reverse" : "uk_vat",
      };
    });
    return {
      providerId: "built-in-uk-vat",
      rateTableVersion: 1,
      reportingScheme: reverseCharge ? "uk_b2b_reverse" : "uk_vat",
      lines: calcLines,
      totalTaxOre: calcLines.reduce((s, l) => s + l.taxAmountOre, 0),
    } satisfies TaxCalculationResult;
  },
};
