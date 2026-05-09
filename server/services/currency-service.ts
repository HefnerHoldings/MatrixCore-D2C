// Task #821 — ECB-kursoppdatering.
//
// Kjøres flere ganger om dagen via scheduler (Task #883: ~hver 4. time
// fra `runHourlyTasks`) og kan også triggeres pull-on-demand fra
// storefront-locales-endepunktet når DB-kursene er > 4t gamle. Henter
// `eurofxref-daily.xml` fra ECB, plukker ut kvotene vi støtter (NOK,
// SEK, DKK, USD; EUR er base som per definisjon = 1.0), og skriver
// til `currency_rates` med `source = 'ecb'`. Tabellen har UNIQUE
// (base, quote, effective_date) så re-kjøringer samme dag er
// idempotente — historikken vokser én rad per dag, ikke per sync.
//
// I tillegg lagrer vi inverse kvoter (NOK→EUR osv.) for at storefronten
// raskt kan slå opp en hvilken som helst retning uten matrise-multiplikasjon.
import { logger } from "../logger";
import { upsertRate, ensureI18nColumns, hasManualOverride, getNewestRateFetchedAt } from "../storage/i18n";
import { SUPPORTED_CURRENCIES, type SupportedCurrency } from "@shared/schema/i18n";
import { invalidateRatesCache } from "./currency/rates-cache";

const ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const TAG = "CurrencyService";

interface EcbResult {
  date: string;
  rates: Record<string, number>;
}

// Parser bruker regex for å unngå XML-bibliotek-avhengighet. ECB-feeden
// er stabil og veldig enkel: <Cube currency="USD" rate="1.0823"/>.
export function parseEcbXml(xml: string): EcbResult | null {
  const dateMatch = xml.match(/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/);
  if (!dateMatch) return null;
  const rates: Record<string, number> = { EUR: 1 };
  const re = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const num = Number(m[2]);
    if (Number.isFinite(num) && num > 0) rates[m[1]] = num;
  }
  return { date: dateMatch[1], rates };
}

export interface SyncResult {
  fetched: number;
  written: number;
  date: string | null;
  error?: string;
}

export async function fetchEcbRates(): Promise<EcbResult | null> {
  try {
    const res = await fetch(ECB_URL, {
      headers: { Accept: "application/xml" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      logger.warn(TAG, `ECB-feed svarte ${res.status}`);
      return null;
    }
    const xml = await res.text();
    return parseEcbXml(xml);
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke hente ECB-feed", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

// Task #883 — terskel for når kurser regnes som "gamle" og bør friskes
// opp. ECB publiserer ~16:00 CET hverdager, så 4 timer gir oss en jevn
// "alltid ferskere enn én ECB-syklus"-garanti uten å spamme feeden.
export const ECB_RATE_FRESHNESS_MS = 4 * 60 * 60 * 1000;

// In-flight refresh-promise + sist-fullført-tid. Beskytter mot at flere
// samtidige `/locales`-kall trigger flere parallelle ECB-fetcher hvis
// kursene tilfeldigvis blir "gamle" på et trafikk-spike. Modul-scope
// state er trygt nok her — én Node-prosess per repl.
let inFlightSync: Promise<SyncResult> | null = null;
let lastSyncAttemptAt = 0;

/**
 * Trigger en ECB-sync hvis nyeste DB-kurs er eldre enn `maxAgeMs`.
 * Throttle'r mot dobbel-trigging og er trygg å fyre fra request-handlere
 * (returnerer raskt — selve henting + skriving skjer i bakgrunnen).
 *
 * Returnerer en kort status-verdi for testing/observability:
 *   * `fresh`    — kursene er allerede ferske, ingenting trigget.
 *   * `throttled`— vi prøvde nylig og venter på cooldown.
 *   * `triggered`— en ny sync ble startet (fortsatt running når funksjonen returnerer).
 *   * `pending`  — en sync som allerede løp ble joinet på.
 */
export async function ensureFreshEcbRates(
  maxAgeMs: number = ECB_RATE_FRESHNESS_MS,
  options: { wait?: boolean } = {},
): Promise<"fresh" | "throttled" | "triggered" | "pending"> {
  // Hvis en sync allerede løper kan vi enten vente eller returnere med
  // én gang. `/locales`-endepunktet velger fire-and-forget for å holde
  // responstiden lav.
  if (inFlightSync) {
    if (options.wait) await inFlightSync;
    return "pending";
  }

  let newest: Date | null = null;
  try {
    newest = await getNewestRateFetchedAt();
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke lese nyeste fetched_at", { error: err instanceof Error ? err.message : String(err) });
  }
  const ageMs = newest ? Date.now() - newest.getTime() : Number.POSITIVE_INFINITY;
  if (ageMs < maxAgeMs) return "fresh";

  // Cooldown — hvis forrige forsøk var innenfor maxAgeMs, ikke prøv
  // igjen. Beskytter mot ECB-utfall (vi spør ikke 500 ganger i timen
  // hvis feeden er nede).
  if (Date.now() - lastSyncAttemptAt < maxAgeMs) return "throttled";

  inFlightSync = (async () => {
    try {
      return await syncEcbRates();
    } finally {
      lastSyncAttemptAt = Date.now();
      inFlightSync = null;
    }
  })();

  if (options.wait) await inFlightSync;
  return "triggered";
}

// Test-only: tilbakestill modul-scope state mellom tester.
export function _resetEcbRateRefreshStateForTests(): void {
  inFlightSync = null;
  lastSyncAttemptAt = 0;
}

export async function syncEcbRates(): Promise<SyncResult> {
  await ensureI18nColumns();
  const data = await fetchEcbRates();
  if (!data) return { fetched: 0, written: 0, date: null, error: "fetch_failed" };

  const supported: SupportedCurrency[] = [...SUPPORTED_CURRENCIES];
  let written = 0;

  // For hvert valuta-par vi støtter: lagre EUR→X og X→EUR samt direkte
  // kvoter via EUR-broa.
  for (const base of supported) {
    for (const quote of supported) {
      if (base === quote) continue;
      const baseRate = data.rates[base];
      const quoteRate = data.rates[quote];
      if (!baseRate || !quoteRate) continue;
      // 1 base i EUR = 1/baseRate; deretter * quoteRate = quote per base.
      const rate = quoteRate / baseRate;
      // Aldri overstyr en manuell admin-override for samme dato.
      if (await hasManualOverride(base, quote, data.date)) {
        logger.info(TAG, `hopper over ${base}→${quote} ${data.date} — manuell override finnes`);
        continue;
      }
      try {
        await upsertRate({
          baseCurrency: base,
          quoteCurrency: quote,
          rate: rate.toFixed(8),
          source: "ecb",
          effectiveDate: data.date,
        });
        written++;
      } catch (err: unknown) {
        logger.warn(TAG, `upsert ${base}→${quote} feilet`, { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  // Task #936 — invalider in-memory rates-cachen så neste kvittering /
  // faktura ser de friske kursene umiddelbart i stedet for å vente på
  // TTL-utløp.
  if (written > 0) invalidateRatesCache();

  logger.info(TAG, `ECB-sync ferdig: ${written} kurser skrevet for ${data.date}`);
  return { fetched: Object.keys(data.rates).length, written, date: data.date };
}
