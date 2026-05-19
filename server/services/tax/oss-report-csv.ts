// Task #2872 — CSV-eksport av EU OSS-rapport som matcher Skatteetatens
// kvartalsformat (kolonner: medlemsland, satstype, sats, beregningsgrunnlag,
// MVA-beløp, antall ordrelinjer). Brukes for innsending via Altinn/skv-
// portalen ved siden av XML-formatet.
//
// Tall denomineres i euro, konvertert fra ØRE via gjeldende ECB-kurs (NOK→EUR)
// fra `currency-service`-cachen. Fallback til 11.5 NOK/EUR hvis ingen kurs er
// sync'et ennå (CI / kald-start). Header-rad inkluderes alltid.

import type { TaxOssReport } from "@shared/schema/tax";
import { getCachedRatesTable } from "../currency/rates-cache";
import { getRate } from "@shared/lib/money";

export interface OssCsvOptions {
  // Eksplisitt NOK-per-EUR-kurs. Når satt overstyrer den ECB-oppslag —
  // brukes av regnskap når de vil låse kursen for kvartalet.
  nokPerEurOverride?: number;
  // Locale for sats-format (komma vs punktum). Default skv. (norsk).
  numberLocale?: "nb-NO" | "en-US";
}

const DEFAULT_FALLBACK_NOK_PER_EUR = 11.5;

export async function renderOssReportCsv(report: TaxOssReport, opts: OssCsvOptions = {}): Promise<string> {
  const nokPerEur = await resolveNokPerEur(opts.nokPerEurOverride);
  const numberLocale = opts.numberLocale ?? "nb-NO";

  const perCountry = (report.perCountry ?? {}) as Record<string, {
    rates: Array<{ rateBasisPoints: number; taxableAmountOre: number; taxAmountOre: number; lineCount: number }>;
    totalTaxableOre?: number;
    totalTaxOre?: number;
  }>;

  const rows: string[] = [];
  rows.push([
    "Periode",
    "Medlemsland",
    "Satstype",
    "MVA-sats",
    "Beregningsgrunnlag (EUR)",
    "MVA-beløp (EUR)",
    "Antall ordrelinjer",
  ].join(";"));

  const period = `${report.year}Q${report.quarter}`;
  const countries = Object.keys(perCountry).sort();
  for (const cc of countries) {
    const agg = perCountry[cc];
    const sortedRates = [...(agg.rates ?? [])].sort((a, b) => b.rateBasisPoints - a.rateBasisPoints);
    for (const r of sortedRates) {
      const rateType = r.rateBasisPoints >= 1500 ? "STANDARD" : r.rateBasisPoints === 0 ? "ZERO" : "REDUCED";
      const ratePct = formatNumber(r.rateBasisPoints / 100, numberLocale, 2);
      const taxableEur = formatNumber(oreToEur(r.taxableAmountOre, nokPerEur), numberLocale, 2);
      const vatEur = formatNumber(oreToEur(r.taxAmountOre, nokPerEur), numberLocale, 2);
      rows.push([
        period,
        cc,
        rateType,
        ratePct,
        taxableEur,
        vatEur,
        String(r.lineCount),
      ].join(";"));
    }
  }
  // BOM så Excel åpner UTF-8 korrekt.
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

async function resolveNokPerEur(override?: number): Promise<number> {
  if (override && override > 0) return override;
  try {
    const table = await getCachedRatesTable();
    const r = getRate(table, "NOK", "EUR");
    if (r && r > 0) return 1 / r;
  } catch {
    // ignorer — fall til default
  }
  return DEFAULT_FALLBACK_NOK_PER_EUR;
}

function oreToEur(ore: number, nokPerEur: number): number {
  return ore / 100 / nokPerEur;
}

function formatNumber(n: number, locale: "nb-NO" | "en-US", digits: number): string {
  const s = n.toFixed(digits);
  if (locale === "nb-NO") return s.replace(".", ",");
  return s;
}
