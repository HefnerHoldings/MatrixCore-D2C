// Task #821 — Felles pris-helper for server + klient.
//
// All beløpsregning gjøres i *minor units* (øre/cent) som heltall for å
// unngå float-feil. `convertMinor()` regner om mellom to valutaer ved
// hjelp av en gitt kurs-tabell, og `formatPrice()` formatterer etter
// locale.
//
// Kurs-tabellen er en flat map: `rates["NOK→EUR"] = 0.084`.
import { type SupportedCurrency, type SupportedLocale } from "@shared/schema/i18n";

export type RatesTable = Record<string, number>;

export function rateKey(base: string, quote: string): string {
  return `${base.toUpperCase()}→${quote.toUpperCase()}`;
}

export function getRate(rates: RatesTable, base: string, quote: string): number | null {
  if (base === quote) return 1;
  const direct = rates[rateKey(base, quote)];
  if (typeof direct === "number" && direct > 0) return direct;
  const inverse = rates[rateKey(quote, base)];
  if (typeof inverse === "number" && inverse > 0) return 1 / inverse;
  return null;
}

export interface ConvertOptions {
  amountMinor: number;
  fromCurrency: string;
  toCurrency: string;
  rates: RatesTable;
}

export function convertMinor(opts: ConvertOptions): number | null {
  const rate = getRate(opts.rates, opts.fromCurrency, opts.toCurrency);
  if (rate == null) return null;
  return Math.round(opts.amountMinor * rate);
}

// Task #2872 — Task-spec'et alias for storefront-laget. `convertOre`
// matcher domene-vokabularet i checkout-pipeline (alle pris-felter med
// `_ore`-suffiks) og er en tynn wrapper rundt `convertMinor`. Returnerer
// null hvis kursen mangler — kallere skal da falle tilbake til base-valuta.
export function convertOre(amountOre: number, from: string, to: string, rates: RatesTable): number | null {
  return convertMinor({ amountMinor: amountOre, fromCurrency: from, toCurrency: to, rates });
}

export interface FormatPriceOptions {
  amountMinor: number;
  currency: string;
  locale: SupportedLocale | string;
  displayCurrency?: string;
  rates?: RatesTable;
  fractionDigits?: number;
}

const ZERO_DECIMAL_DEFAULT: ReadonlySet<string> = new Set(["NOK", "SEK", "DKK"]);

export function formatPrice(opts: FormatPriceOptions): string {
  let amountMinor = opts.amountMinor;
  let showCurrency = opts.currency;

  if (opts.displayCurrency && opts.displayCurrency !== opts.currency) {
    const converted = convertMinor({
      amountMinor: opts.amountMinor,
      fromCurrency: opts.currency,
      toCurrency: opts.displayCurrency,
      rates: opts.rates ?? {},
    });
    if (converted == null) {
      // Mangler kurs — fall tilbake til original valuta. Stille fail
      // er bedre enn å vise feil pris.
      return formatPrice({ ...opts, displayCurrency: undefined });
    }
    amountMinor = converted;
    showCurrency = opts.displayCurrency;
  }

  const fractionDigits = opts.fractionDigits ?? (ZERO_DECIMAL_DEFAULT.has(showCurrency) ? 0 : 2);
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat(opts.locale, {
      style: "currency",
      currency: showCurrency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(major);
  } catch {
    return `${major.toFixed(fractionDigits)} ${showCurrency}`;
  }
}

// Backward-compatible alias for å bevare nb-NO-defaulten i eldre kall.
export function formatNok(amountMinor: number): string {
  return formatPrice({ amountMinor, currency: "NOK", locale: "nb-NO" });
}

// Task #895 — formatter beløp i visningsvalutaen kunden så i kassen,
// med regnskapsvalutaen i parentes for at kvitteringer/PDF skal vise
// «det kunden så» uten å miste sporet til den autoritative NOK-verdien
// som faktura og bokføring opererer på. Faller tilbake til kun
// regnskapsvalutaen hvis displayCurrency mangler eller ikke kan
// konverteres (manglende kurs).
export interface FormatPriceWithBaseOptions {
  amountMinor: number;
  baseCurrency: string;
  displayCurrency?: string | null;
  locale: SupportedLocale | string;
  rates?: RatesTable;
  /** Default true: viser «(NOK 399)» i parentes når displayCurrency != base. */
  showBaseInParens?: boolean;
}

export function formatPriceWithBase(opts: FormatPriceWithBaseOptions): string {
  const baseFormatted = formatPrice({
    amountMinor: opts.amountMinor,
    currency: opts.baseCurrency,
    locale: opts.locale,
  });
  const dc = opts.displayCurrency && opts.displayCurrency !== opts.baseCurrency
    ? opts.displayCurrency
    : null;
  if (!dc) return baseFormatted;
  const displayFormatted = formatPrice({
    amountMinor: opts.amountMinor,
    currency: opts.baseCurrency,
    locale: opts.locale,
    displayCurrency: dc,
    rates: opts.rates,
  });
  // Hvis konvertering mislyktes (manglende kurs), faller formatPrice
  // tilbake til base — da er det ikke noe poeng i å duplisere strengen.
  if (displayFormatted === baseFormatted) return baseFormatted;
  if (opts.showBaseInParens === false) return displayFormatted;
  return `${displayFormatted} (${baseFormatted})`;
}

export interface RateRow {
  baseCurrency: string;
  quoteCurrency: string;
  rate: string | number;
}

// Slå sammen `currency_rates`-rader til en flat tabell egnet for
// `getRate`. Tar med begge retninger slik at fronts kan veksle uavhengig.
export function buildRatesTable(rows: RateRow[]): RatesTable {
  const table: RatesTable = {};
  for (const row of rows) {
    const num = typeof row.rate === "string" ? Number(row.rate) : row.rate;
    if (!Number.isFinite(num) || num <= 0) continue;
    table[rateKey(row.baseCurrency, row.quoteCurrency)] = num;
  }
  return table;
}

// Task #2757 — Storefront-rundings-regler for konvertert pris. Etter
// kurs-konvertering ser tall ofte rart ut (89.42 €) — admin kan velge
// en rundings-strategi per valuta så lokale priser ser "naturlige" ut
// uten å re-prise hver SKU manuelt.
export type RoundingRule = "none" | "nearest_1" | "nearest_10" | "psychological_99";

/**
 * Runder et minor-unit-beløp etter en gitt regel. Returnerer alltid
 * heltall (minor units). `psychological_99` rundes til nærmeste hele
 * major-unit nedover og setter desimalene til 99 (89.42 → 89.99,
 * 91.10 → 90.99). `nearest_1` runder til nærmeste hele major-unit;
 * `nearest_10` til nærmeste 10. `none` bevarer rå verdi.
 */
export function applyRoundingRule(amountMinor: number, rule: RoundingRule, currency: string): number {
  if (!Number.isFinite(amountMinor)) return amountMinor;
  if (rule === "none") return Math.round(amountMinor);
  const zeroDecimal = ZERO_DECIMAL_DEFAULT.has(currency.toUpperCase());
  const minorPerMajor = zeroDecimal ? 1 : 100;
  if (rule === "psychological_99") {
    const wholeMajor = Math.max(0, Math.floor(amountMinor / minorPerMajor));
    if (wholeMajor <= 0) return amountMinor;
    if (zeroDecimal) return wholeMajor; // .99 gir ikke mening for NOK/SEK/DKK
    return wholeMajor * 100 - 1; // X.99
  }
  if (rule === "nearest_1") {
    return Math.round(amountMinor / minorPerMajor) * minorPerMajor;
  }
  if (rule === "nearest_10") {
    return Math.round(amountMinor / (minorPerMajor * 10)) * (minorPerMajor * 10);
  }
  return Math.round(amountMinor);
}

export type { SupportedCurrency, SupportedLocale };
