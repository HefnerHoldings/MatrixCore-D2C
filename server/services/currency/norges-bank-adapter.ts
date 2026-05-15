// Task #2441 (Kategori D) — Norges Bank kursadapter.
//
// Norges Bank publiserer offisielle midtkurser daglig (ingen helger/
// helligdager) på `https://data.norges-bank.no/api/data/EXR.B.{CCY}.NOK.SP`.
// Vi henter siste observasjon for hver støttede valuta og lagrer både
// QUOTE→NOK (1 enhet i fremmed valuta = X NOK, slik Norges Bank publiserer)
// og NOK→QUOTE (invers) i `currency_rates`. Dette matcher hvordan ECB-
// adapteren også lagrer begge retninger så `getRate(rates, from, to)` slår
// raskt opp uten matrise-multiplikasjon.
//
// Format-eksempel (CSV-svar med `format=csv-:-comma`):
//   FREQ;BASE_CUR;QUOTE_CUR;TENOR;... ;TIME_PERIOD;OBS_VALUE
//   B;EUR;NOK;SP;...;2026-05-14;11.7234
//
// Adapteren fail-soft: nettverks-/parse-feil logges men kaster ikke, så
// scheduler-jobben aldri krasjer.

import { logger } from "../../logger";
import type { SupportedCurrency } from "@shared/schema/i18n";

const TAG = "NorgesBankAdapter";
const DEFAULT_BASE_URL = "https://data.norges-bank.no/api/data";
// Norges Bank har ikke NOK→NOK (per definisjon 1) og publiserer ikke
// alle valutaer per dag. Vi henter de vi støtter for B2B (EUR + USD
// pluss SEK + DKK for nordisk handel). NOK selv hopper vi over.
export const DEFAULT_CURRENCIES: SupportedCurrency[] = ["EUR", "USD", "SEK", "DKK"];

export interface NorgesBankRate {
  /** Fremmedvalutaen (det Norges Bank kvoterer mot NOK). */
  quoteCurrency: SupportedCurrency;
  /** Antall NOK per 1 enhet quoteCurrency. */
  ratePerNok: number;
  /** YYYY-MM-DD — datoen Norges Bank publiserte for. */
  effectiveDate: string;
}

export interface FetchOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Henter siste tilgjengelige kurs for én valuta. Returnerer null på feil.
 *
 * Vi ber om CSV med "lastNObservations=1" så vi alltid får siste handelsdag.
 * Noen valutaer publiseres ikke hver dag (lavfrekvent) — vi tar det vi får.
 */
export async function fetchNorgesBankRate(
  currency: SupportedCurrency,
  opts: FetchOptions = {},
): Promise<NorgesBankRate | null> {
  if (currency === "NOK") return null;
  const url = `${opts.baseUrl ?? DEFAULT_BASE_URL}/EXR.B.${currency}.NOK.SP?format=csv-:-comma&lastNObservations=1`;
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "text/csv" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    });
    if (!res.ok) {
      logger.warn(TAG, `Norges Bank ${currency} svarte ${res.status}`);
      return null;
    }
    const csv = await res.text();
    return parseCsv(csv, currency);
  } catch (err: unknown) {
    logger.warn(TAG, `Klarte ikke hente Norges Bank-kurs for ${currency}`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/** Henter alle støttede valutaer parallelt. */
export async function fetchAllNorgesBankRates(
  currencies: SupportedCurrency[] = DEFAULT_CURRENCIES,
  opts: FetchOptions = {},
): Promise<NorgesBankRate[]> {
  const results = await Promise.all(currencies.map((c) => fetchNorgesBankRate(c, opts)));
  return results.filter((r): r is NorgesBankRate => r !== null);
}

/**
 * Parser CSV fra Norges Bank.
 *
 * Vi finner kolonnene "TIME_PERIOD", "OBS_VALUE" og evt. "UNIT_MULT" i
 * header-raden, så formatet er robust mot reordering. Returnerer null
 * hvis ingen observasjon finnes.
 */
export function parseCsv(csv: string, currency: SupportedCurrency): NorgesBankRate | null {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const sep = lines[0].includes(";") ? ";" : ",";
  const header = lines[0].split(sep).map((h) => h.trim().toUpperCase());
  const idxTime = header.indexOf("TIME_PERIOD");
  const idxValue = header.indexOf("OBS_VALUE");
  const idxMult = header.indexOf("UNIT_MULT");
  if (idxTime < 0 || idxValue < 0) return null;
  // Bruk den siste data-raden (lastNObservations=1 gir én, men vær defensiv).
  const dataRow = lines[lines.length - 1].split(sep).map((c) => c.trim());
  const date = dataRow[idxTime];
  const valueRaw = dataRow[idxValue]?.replace(/"/g, "").replace(",", ".");
  const value = Number(valueRaw);
  if (!date || !Number.isFinite(value) || value <= 0) return null;
  // UNIT_MULT er sjelden satt for FX, men vi respekterer den hvis den er der
  // (verdi 2 betyr "kvotert per 100 enheter", f.eks. JPY).
  const mult = idxMult >= 0 ? Number(dataRow[idxMult]) : 0;
  const factor = Number.isFinite(mult) && mult > 0 ? Math.pow(10, mult) : 1;
  return {
    quoteCurrency: currency,
    ratePerNok: value / factor,
    effectiveDate: date,
  };
}
