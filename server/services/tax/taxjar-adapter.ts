// Task #2493 — TaxJar-adapter (alternativ til Avalara for USA sales tax).
// Krever `TAXJAR_API_KEY`. Fail-soft som Avalara.

import type { TaxProvider, TaxCalculationResult } from "./index";
import { logger } from "../../logger";

const TAG = "TaxEngine/TaxJar";

export const taxJarProvider: TaxProvider = {
  id: "taxjar",
  supportedCountries: "*",
  async calculate({ address, lines }) {
    const apiKey = process.env.TAXJAR_API_KEY;
    if (!apiKey) {
      logger.warn(TAG, "TaxJar API-nøkkel mangler — returnerer 0 %", { country: address.countryCode });
      return zeroResult(lines);
    }
    try {
      const baseUrl = process.env.TAXJAR_BASE_URL ?? "https://api.taxjar.com/v2";
      const totalAmount = lines.reduce((s, l) => s + l.taxableAmountOre, 0) / 100;
      const res = await fetch(`${baseUrl}/taxes`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to_country: address.countryCode,
          to_state: address.region ?? undefined,
          to_zip: address.postalCode ?? undefined,
          to_city: address.city ?? undefined,
          amount: totalAmount,
          shipping: 0,
          line_items: lines.map((l, idx) => ({
            id: String(idx + 1),
            quantity: l.quantity ?? 1,
            unit_price: (l.taxableAmountOre / Math.max(1, l.quantity ?? 1)) / 100,
            product_tax_code: taxJarTaxCode(l.productCategory),
          })),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        logger.warn(TAG, "TaxJar API feilet", { status: res.status });
        return zeroResult(lines);
      }
      const data = await res.json() as {
        tax?: { rate: number; amount_to_collect: number; breakdown?: { line_items?: Array<{ id: string; tax_collectable: number; combined_tax_rate: number }> } };
      };
      const breakdownLines = data.tax?.breakdown?.line_items ?? [];
      const calcLines = lines.map((l, idx) => {
        const apiLine = breakdownLines.find((ln) => ln.id === String(idx + 1));
        const rateBp = Math.round((apiLine?.combined_tax_rate ?? data.tax?.rate ?? 0) * 10_000);
        const taxAmountOre = Math.round((apiLine?.tax_collectable ?? 0) * 100);
        return {
          orderItemId: l.orderItemId ?? null,
          productCategory: l.productCategory ?? "standard",
          taxableAmountOre: l.taxableAmountOre,
          rateBasisPoints: rateBp,
          taxAmountOre,
          reverseCharge: false,
          reportingScheme: "us_sales_tax",
          providerResponse: apiLine,
        };
      });
      return {
        providerId: "taxjar",
        rateTableVersion: 1,
        reportingScheme: "us_sales_tax",
        lines: calcLines,
        totalTaxOre: calcLines.reduce((s, l) => s + l.taxAmountOre, 0),
      } satisfies TaxCalculationResult;
    } catch (err) {
      logger.error(TAG, "TaxJar uventet feil", { error: String(err) });
      return zeroResult(lines);
    }
  },
};

function taxJarTaxCode(category?: string): string {
  switch (category) {
    case "ebook": return "81111800A0001";
    case "food": return "40030";
    case "clothing": return "20010";
    case "digital_service": return "30070";
    default: return "";
  }
}

function zeroResult(lines: Array<{ orderItemId?: string | null; taxableAmountOre: number; productCategory?: string }>): TaxCalculationResult {
  return {
    providerId: "taxjar",
    rateTableVersion: 0,
    reportingScheme: "us_sales_tax",
    lines: lines.map((l) => ({
      orderItemId: l.orderItemId ?? null,
      productCategory: (l.productCategory ?? "standard") as TaxCalculationResult["lines"][number]["productCategory"],
      taxableAmountOre: l.taxableAmountOre,
      rateBasisPoints: 0,
      taxAmountOre: 0,
      reverseCharge: false,
      reportingScheme: "us_sales_tax",
    })),
    totalTaxOre: 0,
  };
}
