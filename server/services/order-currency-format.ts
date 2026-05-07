// Task #950 — Felles formatter for kunde-rettede meldinger som viser
// pris-beløp (ordre-bekreftelse, pending-varsel, betalings-påminnelser,
// inkassovarsler). Pakker `shared/lib/money.ts → formatPrice` med samme
// «displayCurrency (baseCurrency)»-mønster som ordre-kvitterings-eposten
// allerede bruker (Task #881), slik at SMS, e-post og inkassovarsel viser
// valutaen kunden valgte i kassen — ikke kun NOK.
//
// Helperen `formatOrderEmailPrice` ble flyttet hit fra `server/email.ts`
// så ikke-e-post-kanaler (SMS, inkasso-flush) kan bruke samme logikk.
// `server/email.ts` re-eksporterer den for bakoverkompatibilitet.

import { formatPrice, type RatesTable } from "@shared/lib/money";

export interface FormatOrderEmailPriceOptions {
  /** Beløp i hele valuta-enheter (kroner/euro), ikke minor units. */
  amountKr: number;
  baseCurrency: string;
  baseLocale: string;
  displayCurrency: string | null;
  displayLocale: string | null;
  rates: RatesTable;
}

export function formatOrderEmailPrice(opts: FormatOrderEmailPriceOptions): string {
  const amountMinor = Math.round(opts.amountKr * 100);
  const baseLabel = formatPrice({
    amountMinor,
    currency: opts.baseCurrency,
    locale: opts.baseLocale,
  });
  if (!opts.displayCurrency || opts.displayCurrency === opts.baseCurrency) {
    return baseLabel;
  }
  const displayLabel = formatPrice({
    amountMinor,
    currency: opts.baseCurrency,
    displayCurrency: opts.displayCurrency,
    locale: opts.displayLocale ?? opts.baseLocale,
    rates: opts.rates,
  });
  // formatPrice() faller tilbake til base-valutaen når kursen mangler;
  // i så fall blir labelene like og vi unngår å duplisere strengen.
  if (displayLabel === baseLabel) return baseLabel;
  return `${displayLabel} (${baseLabel})`;
}

export interface OrderDisplayContext {
  displayCurrency: string | null;
  displayLocale: string | null;
  currencyRates: RatesTable;
}

const EMPTY_CONTEXT: OrderDisplayContext = {
  displayCurrency: null,
  displayLocale: null,
  currencyRates: {},
};

/**
 * Hent visnings-valuta + locale fra `orders.display_currency` /
 * `display_locale`, og siste kjente `currency_rates` (cachet) når
 * kunden valgte en annen valuta enn regnskaps-valutaen. Best-effort:
 * ved feil returneres tom kontekst slik at kallere faller tilbake til
 * kun base-valuta uten å feile selve utsendingen.
 */
export async function loadOrderDisplayContext(
  orderId: string | null | undefined,
): Promise<OrderDisplayContext> {
  if (!orderId) return { ...EMPTY_CONTEXT };
  try {
    const { storage } = await import("../storage");
    const order = await storage.getOrderById(orderId);
    const displayCurrency = order?.displayCurrency ?? null;
    const displayLocale = order?.displayLocale ?? null;
    let currencyRates: RatesTable = {};
    if (displayCurrency && displayCurrency !== "NOK") {
      const { getCachedRatesTable } = await import("./currency/rates-cache");
      currencyRates = await getCachedRatesTable();
    }
    return { displayCurrency, displayLocale, currencyRates };
  } catch {
    return { ...EMPTY_CONTEXT };
  }
}
