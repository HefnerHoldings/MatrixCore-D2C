// Task #828 — Header-velger for språk og valuta.
//
// Begge dropdowns er render-gated på antall støttede verdier: én front
// med kun NOK + nb-NO viser ingenting (visuelt rolig). Selve persistensen
// + omregningen ligger i I18nProvider — denne komponenten er bare et
// tynt UI-lag oppå konteksten.
import { useI18n } from "@/lib/i18n";

const LOCALE_LABELS: Record<string, string> = {
  "nb-NO": "Norsk bokmål",
  "nn-NO": "Nynorsk",
  "sv-SE": "Svenska",
  "da-DK": "Dansk",
  "en-GB": "English",
};

export function LocalePicker() {
  const {
    locale,
    currency,
    supportedLocales,
    supportedCurrencies,
    setLocale,
    setCurrency,
    ready,
    t,
  } = useI18n();

  // Vent til front-konfig er lastet — ellers kan vi vise en NOK-only
  // picker som flikker når serveren senere svarer med flere valg.
  if (!ready) return null;
  if (supportedLocales.length <= 1 && supportedCurrencies.length <= 1) return null;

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
        >
          <span style={{ color: "#666" }}>{t("checkout.currency_label")}</span>
          <select
            data-testid="select-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            style={{ padding: "4px 6px", borderRadius: 4, border: "1px solid #ccc" }}
          >
            {supportedCurrencies.map((c) => (
              <option key={c} value={c} data-testid={`option-currency-${c}`}>
                {c}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
