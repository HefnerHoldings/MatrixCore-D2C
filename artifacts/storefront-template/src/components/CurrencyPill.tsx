// Task #919 — Kompakt valuta-pille som kan vises rett ved pris-elementet
// på produkt- og kategori-sidene.
//
// Hvorfor: etter Task #894 lever visningsvaluta-velgeren bare i kassen og
// i headeren via <LocalePicker />. Selve produkt-listingen / produkt-
// detaljsiden viser pris i valgt valuta, men det er ingen synlig hint om
// at den er "byttbar". CurrencyPill rendrer en liten "EUR ▾"-knapp som
// åpner samme valg-liste som pickeren — endringen går via useI18n()
// `setCurrency`, så headeren og kassen synkes automatisk via samme
// kontekst + localStorage-persistens.
//
// Komponenten er render-gated på samme måte som <LocalePicker />: den
// vises ikke før front-konfig er lastet (`ready`) og er skjult helt på
// fronter med kun én støttet valuta.
import { useI18n } from "@/lib/i18n";

export interface CurrencyPillProps {
  /** Test-id-suffix slik at pillen kan rendres flere steder på samme
   *  side (f.eks. en på produktsiden, en i kategori-toppen) uten å
   *  kollidere på `data-testid`. */
  testIdSuffix?: string;
  /** Når satt, brukes som synlig label foran pillen ("Vis priser i …"). */
  label?: string;
}

export function CurrencyPill({ testIdSuffix, label }: CurrencyPillProps) {
  const {
    currency,
    supportedCurrencies,
    setCurrency,
    ready,
  } = useI18n();

  if (!ready) return null;
  if (supportedCurrencies.length <= 1) return null;

  const suffix = testIdSuffix ? `-${testIdSuffix}` : "";

  return (
    <label
      data-testid={`currency-pill${suffix}`}
      style={{
        display: "inline-flex",
        gap: 6,
        alignItems: "center",
        fontSize: 12,
        color: "#475569",
        whiteSpace: "nowrap",
      }}
      title="Bytt visningsvaluta"
    >
      {label && (
        <span data-testid={`currency-pill-label${suffix}`}>{label}</span>
      )}
      <span
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          padding: "2px 8px",
          borderRadius: 999,
          border: "1px solid #cbd5e1",
          background: "#f8fafc",
          fontWeight: 600,
          color: "#0f172a",
          cursor: "pointer",
        }}
      >
        <span data-testid={`text-currency-pill-current${suffix}`}>
          {currency}
        </span>
        <span aria-hidden="true" style={{ fontSize: 10 }}>
          ▾
        </span>
        <select
          data-testid={`select-currency-pill${suffix}`}
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          aria-label="Bytt visningsvaluta"
          style={{
            position: "absolute",
            inset: 0,
            opacity: 0,
            width: "100%",
            height: "100%",
            cursor: "pointer",
            border: 0,
            padding: 0,
            margin: 0,
            appearance: "none",
          }}
        >
          {supportedCurrencies.map((c) => (
            <option
              key={c}
              value={c}
              data-testid={`option-currency-pill${suffix}-${c}`}
            >
              {c}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}
