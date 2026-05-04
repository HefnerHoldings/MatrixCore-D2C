// Task #828 — Header-velger for språk og valuta.
//
// Begge dropdowns er render-gated på antall støttede verdier: én front
// med kun NOK + nb-NO viser ingenting (visuelt rolig). Selve persistensen
// + omregningen ligger i I18nProvider — denne komponenten er bare et
// tynt UI-lag oppå konteksten.
//
// Task #883 — valuta-velgeren får et "sist oppdatert"-merke i tooltip
// (title-attributt + en synlig pille) som viser når kursene sist ble
// hentet fra ECB. Tar bort tvilen om at fronten viser stale priser når
// kunden bytter valuta.
import { useI18n } from "@/lib/i18n";

const LOCALE_LABELS: Record<string, string> = {
  "nb-NO": "Norsk bokmål",
  "nn-NO": "Nynorsk",
  "sv-SE": "Svenska",
  "da-DK": "Dansk",
  "en-GB": "English",
};

// Format en relativ tid på et menneskelig leselig format ("nå nettopp",
// "12 minutter siden", "3 timer siden", "2 dager siden"). Holder seg
// bevisst på norsk for å matche resten av storefront-defaults — fronten
// kan overstyre stringene via i18n_strings hvis ønskelig senere.
export function formatRelativeFetched(
  fetchedAtIso: string,
  now: Date = new Date(),
): string {
  const fetched = new Date(fetchedAtIso);
  if (Number.isNaN(fetched.getTime())) return "ukjent";
  const diffMs = now.getTime() - fetched.getTime();
  if (diffMs < 0) return "nå nettopp";
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "nå nettopp";
  if (minutes < 60) return `${minutes} min siden`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "time" : "timer"} siden`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "dag" : "dager"} siden`;
}

export function LocalePicker() {
  const {
    locale,
    currency,
    baseCurrency,
    supportedLocales,
    supportedCurrencies,
    setLocale,
    setCurrency,
    ratesFetchedAt,
    ready,
    t,
  } = useI18n();

  // Vent til front-konfig er lastet — ellers kan vi vise en NOK-only
  // picker som flikker når serveren senere svarer med flere valg.
  if (!ready) return null;
  if (supportedLocales.length <= 1 && supportedCurrencies.length <= 1) return null;

  // Selve "sist oppdatert"-meldingen vi bruker i tooltip + pille. Når
  // kunden ser på base-valutaen (eller serveren returnerte null fordi
  // fronten kjører i manuell rateMode) er kurs-tidsstempelet irrelevant.
  const showFreshness =
    !!ratesFetchedAt &&
    currency !== baseCurrency &&
    supportedCurrencies.length > 1;
  const fetchedAtAbsolute = ratesFetchedAt
    ? new Date(ratesFetchedAt).toLocaleString("nb-NO")
    : "";
  const fetchedAtRelative = ratesFetchedAt ? formatRelativeFetched(ratesFetchedAt) : "";
  const currencyTooltip = showFreshness
    ? `Kursen ble sist oppdatert ${fetchedAtRelative} (${fetchedAtAbsolute})`
    : undefined;

  return (
    <div
      data-testid="locale-picker"
      style={{
        display: "flex",
        gap: 12,
        alignItems: "center",
        fontSize: 13,
      }}
    >
      {supportedLocales.length > 1 && (
        <label
          style={{ display: "flex", gap: 4, alignItems: "center" }}
          data-testid="label-locale"
        >
          <span style={{ color: "#666" }}>{t("checkout.locale_label")}</span>
          <select
            data-testid="select-locale"
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
            style={{ padding: "4px 6px", borderRadius: 4, border: "1px solid #ccc" }}
          >
            {supportedLocales.map((l) => (
              <option key={l} value={l} data-testid={`option-locale-${l}`}>
                {LOCALE_LABELS[l] ?? l}
              </option>
            ))}
          </select>
        </label>
      )}
      {supportedCurrencies.length > 1 && (
        <label
          style={{ display: "flex", gap: 4, alignItems: "center" }}
          data-testid="label-currency"
          title={currencyTooltip}
        >
          <span style={{ color: "#666" }}>{t("checkout.currency_label")}</span>
          <select
            data-testid="select-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            style={{ padding: "4px 6px", borderRadius: 4, border: "1px solid #ccc" }}
            title={currencyTooltip}
          >
            {supportedCurrencies.map((c) => (
              <option key={c} value={c} data-testid={`option-currency-${c}`}>
                {c}
              </option>
            ))}
          </select>
          {showFreshness && (
            <span
              data-testid="text-rates-fetched-at"
              title={currencyTooltip}
              aria-label={currencyTooltip}
              style={{
                color: "#888",
                fontSize: 11,
                padding: "2px 6px",
                borderRadius: 10,
                background: "#f3f3f3",
                whiteSpace: "nowrap",
              }}
            >
              {`Kurs · ${fetchedAtRelative}`}
            </span>
          )}
        </label>
      )}
    </div>
  );
}
