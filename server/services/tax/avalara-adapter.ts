// Task #2493 — Avalara AvaTax-adapter for USA sales tax (også UK/EU
// dekkende). Krever `AVALARA_ACCOUNT_ID`, `AVALARA_LICENSE_KEY` i
// tenant-credentials. Når credentials mangler returnerer adapteren
// 0 % og logger en advarsel (fail-soft, så storefront ikke crasher).

import type { TaxProvider, TaxCalculationResult } from "./index";
import { logger } from "../../logger";

const TAG = "TaxEngine/Avalara";

export const avalaraProvider: TaxProvider = {
  id: "avalara",
  supportedCountries: "*",
  async calculate({ address, lines }) {
    const accountId = process.env.AVALARA_ACCOUNT_ID;
    const licenseKey = process.env.AVALARA_LICENSE_KEY;
    const companyCode = process.env.AVALARA_COMPANY_CODE ?? "DEFAULT";

    if (!accountId || !licenseKey) {
      logger.warn(TAG, "Avalara credentials mangler — returnerer 0 % (fail-soft)", {
        country: address.countryCode,
      });
      return zeroResult(lines);
    }

    try {
      const auth = Buffer.from(`${accountId}:${licenseKey}`).toString("base64");
      const body = {
        type: "SalesOrder",
        companyCode,
        date: new Date().toISOString().slice(0, 10),
        customerCode: "STOREFRONT",
        addresses: {
          shipTo: {
            country: address.countryCode,
            region: address.region ?? undefined,
            postalCode: address.postalCode ?? undefined,
            city: address.city ?? undefined,
          },
        },
        lines: lines.map((l, idx) => ({
          number: String(idx + 1),
          quantity: l.quantity ?? 1,
          // Avalara forventer hele dollars (kroner).
          amount: l.taxableAmountOre / 100,
          taxCode: avalaraTaxCode(l.productCategory),
        })),
      };

      const baseUrl = process.env.AVALARA_BASE_URL ?? "https://rest.avatax.com";
      const res = await fetch(`${baseUrl}/api/v2/transactions/create`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        logger.warn(TAG, "Avalara API feilet — returnerer 0 %", { status: res.status });
        return zeroResult(lines);
      }
      const data = await res.json() as {
        lines?: Array<{ lineNumber: string; tax: number; rate: number; taxableAmount: number }>;
      };
      const calcLines = lines.map((l, idx) => {
        const apiLine = data.lines?.find((ln) => ln.lineNumber === String(idx + 1));
        const rateBp = Math.round((apiLine?.rate ?? 0) * 10_000);
        const taxAmountOre = Math.round((apiLine?.tax ?? 0) * 100);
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
        providerId: "avalara",
        rateTableVersion: 1,
        reportingScheme: "us_sales_tax",
        lines: calcLines,
        totalTaxOre: calcLines.reduce((s, l) => s + l.taxAmountOre, 0),
      } satisfies TaxCalculationResult;
    } catch (err) {
      logger.error(TAG, "Avalara feilet uventet — returnerer 0 %", { error: String(err) });
      return zeroResult(lines);
    }
  },
};

function avalaraTaxCode(category?: string): string {
  switch (category) {
    case "ebook": return "DC010500";
    case "food": return "PF050000";
    case "clothing": return "PC040100";
    case "digital_service": return "DC010000";
    default: return "P0000000";
  }
}

function zeroResult(lines: Array<{ orderItemId?: string | null; taxableAmountOre: number; productCategory?: string }>): TaxCalculationResult {
  return {
    providerId: "avalara",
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
