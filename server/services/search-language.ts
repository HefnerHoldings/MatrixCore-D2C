// Task #2016 (SS-6) — språk-deteksjon for søke-spørringer via franc-min.
//
// Vi mapper franc sin ISO 639-3-kode til våre tre buckets:
//   - "nb"    — norsk bokmål (`nob`/`nno`)
//   - "en"    — engelsk (`eng`)
//   - "other" — alle andre språk (også når franc returnerer "und")
//
// franc krever ≥ 10 tegn for å være pålitelig — kortere strenger
// faller til `null` (= ukjent, lagres ikke).
import { franc } from "franc-min";

export type SearchLanguageBucket = "nb" | "en" | "other";

const NORWEGIAN_HINT = /[æøå]/i;

export function detectSearchLanguage(queryNorm: string): SearchLanguageBucket | null {
  if (!queryNorm) return null;
  // Korte spørringer: heuristikk på æøå (sterkt norsk-signal).
  if (queryNorm.length < 10) {
    if (NORWEGIAN_HINT.test(queryNorm)) return "nb";
    return null;
  }
  let code: string;
  try {
    code = franc(queryNorm, { minLength: 4 });
  } catch {
    return null;
  }
  if (code === "nob" || code === "nno") return "nb";
  if (code === "eng") return "en";
  if (code === "und") {
    if (NORWEGIAN_HINT.test(queryNorm)) return "nb";
    return null;
  }
  return "other";
}
