// Task #936 — In-memory cache for valutakurser.
//
// `listLatestRates()` traff DB hver gang `buildOrderPriceVars` (i email.ts)
// eller `generateInvoicePdf` (i invoice-service.ts) ble kalt. Kursene
// oppdateres bare av ECB-syncen (~hver 4. time) eller via en sjelden
// manuell admin-override, så en kort TTL-cache eliminerer ~20 unødvendige
// SELECT-er per ordrebekreftelse-/faktura-flyt uten å risikere å vise
// utdaterte kurser.
//
// Task #995 — `GET /api/storefront/v1/locales` brukte fortsatt et direkte
// `listLatestRates()` per storefront-sidelast. Vi eksponerer nå også de
// rå radene (`getCachedRateRows`) gjennom samme cache slik at
// locales-endepunktet kan dele cache, TTL og invalidering med kvitterings-/
// faktura-flyten.
//
// Modul-scope state er trygt nok — vi kjører én Node-prosess per repl,
// og cachen er kun en read-cache (ingen mutasjon). `invalidateRatesCache()`
// kalles fra `syncEcbRates` og admin-`upsertRate`-routen så friske kurser
// vises umiddelbart etter en skriving.
import type { RatesTable } from "@shared/lib/money";
import { buildRatesTable } from "@shared/lib/money";
import type { CurrencyRate } from "@shared/schema";

export const RATES_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min

interface CacheEntry {
  rows: CurrencyRate[];
  table: RatesTable;
  expiresAt: number;
}

type RatesFetcher = () => Promise<CurrencyRate[]>;

let cached: CacheEntry | null = null;
let inFlight: Promise<CacheEntry> | null = null;
// Generasjons-teller: bumpes av `invalidateRatesCache()` slik at en
// pågående fetch startet før invalideringen IKKE får skrive sitt
// (potensielt utdaterte) resultat tilbake i cachen. Uten dette ville
// en ECB-sync/manuell override som lander mens en fetch er i flukt
// resultert i utdaterte kurser frem til neste TTL-utløp.
let generation = 0;
// Default-fetcher gjør lazy import for å unngå sirkulære imports
// (storage/i18n trekker inn db, som igjen importerer mye annet).
let fetcher: RatesFetcher = async () => {
  const { listLatestRates } = await import("../../storage/i18n");
  return listLatestRates();
};

const EMPTY_ENTRY: CacheEntry = { rows: [], table: {}, expiresAt: 0 };

async function loadEntry(): Promise<CacheEntry> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached;
  if (inFlight) return inFlight;

  const startGen = generation;
  inFlight = (async () => {
    try {
      const rows = await fetcher();
      const table = buildRatesTable(rows);
      const entry: CacheEntry = { rows, table, expiresAt: Date.now() + RATES_CACHE_TTL_MS };
      // Hvis cachen ble invalidert mens vi hentet, IKKE skriv det
      // (potensielt utdaterte) resultatet inn — neste kall vil heller
      // utløse en ny fetch så friske kurser brukes umiddelbart.
      if (generation === startGen) {
        cached = entry;
      }
      return entry;
    } catch (err) {
      // Logg én gang per feil — ikke cache resultatet, så neste kall
      // forsøker DB på nytt (men vi returnerer tom tabell akkurat nå
      // så formatPriceWithBase faller tilbake til base-valuta).
      console.error("[RatesCache] Failed to load currency rates:", err);
      return EMPTY_ENTRY;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/**
 * Henter kurs-tabellen, enten fra cache eller via `listLatestRates()`.
 * Samtidige kall mens cachen er kald deler én pågående DB-fetch
 * (`inFlight`-deduplisering) for å unngå thundering-herd.
 *
 * Returnerer en tom tabell hvis DB-oppslaget feiler, slik at kallere
 * (formatPriceWithBase) faller tilbake til base-valuta uten å kaste.
 */
export async function getCachedRatesTable(): Promise<RatesTable> {
  const entry = await loadEntry();
  return entry.table;
}

/**
 * Task #995 — henter de rå kurs-radene gjennom samme cache som
 * `getCachedRatesTable()`. Brukes av `/api/storefront/v1/locales` så
 * hver storefront-sidelast slipper et direkte DB-treff. Returnerer en
 * tom liste hvis DB-oppslaget feiler.
 */
export async function getCachedRateRows(): Promise<CurrencyRate[]> {
  const entry = await loadEntry();
  return entry.rows;
}

/**
 * Tøm cachen. Kalles etter ECB-sync og manuell admin-`upsertRate` slik at
 * neste kall henter de nye kursene fra DB. Bumper generasjons-telleren
 * slik at en pågående fetch ikke skriver sitt utdaterte resultat tilbake
 * i cachen etter invalideringen.
 */
export function invalidateRatesCache(): void {
  cached = null;
  generation++;
}

// Test-only: bytt ut DB-fetcheren slik at vi kan teste cache-oppførselen
// uten å gå via Postgres. Setter også cache + in-flight til null.
export function _setRatesFetcherForTests(fn: RatesFetcher | null): void {
  fetcher = fn ?? (async () => {
    const { listLatestRates } = await import("../../storage/i18n");
    return listLatestRates();
  });
  cached = null;
  inFlight = null;
}

// Test-only: tilbakestill kun cache-state (behold fetcher).
export function _resetRatesCacheForTests(): void {
  cached = null;
  inFlight = null;
}
