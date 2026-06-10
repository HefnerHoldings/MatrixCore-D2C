// Task #1187 — Felles formatterings-helper for produktpriser i admin-UI.
//
// Produkter lagrer pris i mindre enhet (øre/cent) på `products.base_price_ore`
// og valuta på `products.currency`. UI MÅ bruke valutaen som faktisk
// ligger på raden (ikke en hardkodet NOK-konstant) slik at multi-front-
// oppsett (Ditt Produkt / Ditt Selskap / Shopify-import) viser riktig
// valutasymbol pr. produkt. NOK brukes kun som fallback når `currency`
// faktisk er null (f.eks. uimporterte produkter).
import { formatPrice as formatPriceShared } from "@shared/lib/money";

const DEFAULT_LOCALE = "nb-NO";

/** Formatér en produktpris fra øre/cent til lokalisert valutastreng.
 *  - `basePriceMinor` null/undefined → "—" (uimportert / mangler pris).
 *  - `currency` null/undefined → faller tilbake til "NOK" (jf. fallback
 *    dokumentert på `products.currency`). Bruker nullish-coalesce så at
 *    en eksplisitt tom streng IKKE silently mappes til NOK.
 *  - Antall desimaler bestemmes av selve beløpet (heltallige øre vises
 *    uten desimaler, ellers 2). Vi overstyrer dermed default-en i
 *    `shared/lib/money` som tvinger 0 desimaler for NOK/SEK/DKK — for
 *    produktpriser i øre kan vi ha brøkdeler (f.eks. 19999 = 199,99 kr)
 *    og må ikke runde dem vekk i admin-visningen.
 *  - Locale defaultes til "nb-NO"; admin-UI er norsk-først. */
export function formatProductPrice(
  basePriceMinor: number | null | undefined,
  currency: string | null | undefined,
  locale: string = DEFAULT_LOCALE,
): string {
  if (basePriceMinor === null || basePriceMinor === undefined) return "—";
  const resolvedCurrency = currency ?? "NOK";
  const hasFraction = basePriceMinor % 100 !== 0;
  return formatPriceShared({
    amountMinor: basePriceMinor,
    currency: resolvedCurrency,
    locale,
    fractionDigits: hasFraction ? 2 : 0,
  });
}
