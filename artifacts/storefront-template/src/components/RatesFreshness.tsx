// Task #1415 — Liten "Kurs sist oppdatert X siden"-linje som kan
// gjenbrukes på alle pris-tunge flater (produkt-side, bundle-blokk,
// upsell-kort). Wrapper rundt samme `formatRelativeFetched`-helper
// som `LocalePicker` og `Checkout` allerede bruker, slik at alle
// trust-signalene viser identisk format og samme kilde.
//
// Render-gating: skjul når kunden ser base-valutaen, når fronten
// kjører manuell rateMode (`ratesFetchedAt = null`) eller når det kun
// finnes én støttet valuta. Det gir null flicker for NOK-only-fronter
// og null støy for kunder som allerede er i base-valutaen.
import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n";
import { formatRelativeFetched } from "@/components/LocalePicker";

export interface RatesFreshnessProps {
  /** Test-id-suffix slik at komponenten kan rendres flere steder på
   *  samme side uten å kollidere på `data-testid`. */
  testIdSuffix: string;
  /** Overstyr stil for linja (alignment / margin) per kontekst. */
  style?: CSSProperties;
}

export function RatesFreshness({ testIdSuffix, style }: RatesFreshnessProps) {
  const {
    currency,
    baseCurrency,
    supportedCurrencies,
    ratesFetchedAt,
  } = useI18n();

  const show =
    !!ratesFetchedAt &&
    currency !== baseCurrency &&
    supportedCurrencies.length > 1;
  if (!show) return null;

  const relative = formatRelativeFetched(ratesFetchedAt!);
  const absolute = new Date(ratesFetchedAt!).toLocaleString("nb-NO");
  const title = `Kursen ble sist oppdatert ${relative} (${absolute})`;

  return (
    <span
      data-testid={`text-rates-freshness-${testIdSuffix}`}
      title={title}
      aria-label={title}
      style={{
        fontSize: "0.8em",
        color: "#666",
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      Kurs sist oppdatert {relative}
    </span>
  );
}
