// Task #2441 (Kategori D) — Daglig sync av Norges Bank-valutakurser.
//
// Skriver både QUOTE→NOK og NOK→QUOTE (invers) til `currency_rates` med
// `source = 'norges-bank'`. UNIQUE (base, quote, effective_date) gjør
// re-kjøringer samme dag idempotent. Fail-soft: én valuta som feiler
// stopper ikke de andre, og en hel sync som feiler kaster ikke.

import { logger } from "../logger";
import { fetchAllNorgesBankRates, DEFAULT_CURRENCIES } from "../services/currency/norges-bank-adapter";
import type { SupportedCurrency } from "@shared/schema/i18n";

const TAG = "NorgesBankRateSync";

export interface SyncResult {
  fetched: number;
  written: number;
  date: string | null;
  error?: string;
}

let lastRunDate: string | null = null;

export async function syncNorgesBankRates(
  currencies: SupportedCurrency[] = DEFAULT_CURRENCIES,
): Promise<SyncResult> {
  const { ensureI18nColumns, upsertRate, hasManualOverride } = await import("../storage/i18n");
  const { invalidateRatesCache } = await import("../services/currency/rates-cache");
  try {
    await ensureI18nColumns();
    const rates = await fetchAllNorgesBankRates(currencies);
    if (rates.length === 0) {
      logger.warn(TAG, "Ingen kurser hentet fra Norges Bank");
      return { fetched: 0, written: 0, date: null, error: "no_rates" };
    }
    let written = 0;
    let latestDate: string | null = null;
    for (const r of rates) {
      latestDate = !latestDate || r.effectiveDate > latestDate ? r.effectiveDate : latestDate;
      // QUOTE → NOK (Norges Bank publiserer "1 EUR = X NOK")
      try {
        if (!(await hasManualOverride(r.quoteCurrency, "NOK", r.effectiveDate))) {
          await upsertRate({
            baseCurrency: r.quoteCurrency,
            quoteCurrency: "NOK",
            rate: String(r.ratePerNok),
            source: "norges-bank",
            effectiveDate: r.effectiveDate,
          });
          written++;
        }
      } catch (err: unknown) {
        logger.warn(TAG, `Klarte ikke skrive ${r.quoteCurrency}->NOK`, { err: err instanceof Error ? err.message : String(err) });
      }
      // NOK → QUOTE (invers)
      try {
        if (!(await hasManualOverride("NOK", r.quoteCurrency, r.effectiveDate))) {
          await upsertRate({
            baseCurrency: "NOK",
            quoteCurrency: r.quoteCurrency,
            rate: String(1 / r.ratePerNok),
            source: "norges-bank",
            effectiveDate: r.effectiveDate,
          });
          written++;
        }
      } catch (err: unknown) {
        logger.warn(TAG, `Klarte ikke skrive NOK->${r.quoteCurrency}`, { err: err instanceof Error ? err.message : String(err) });
      }
    }
    invalidateRatesCache();
    logger.info(TAG, `Norges Bank-sync OK: ${rates.length} valutaer, ${written} rader, dato ${latestDate}`);
    if (latestDate) lastRunDate = latestDate;
    return { fetched: rates.length, written, date: latestDate };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Norges Bank-sync feilet", { error: message });
    return { fetched: 0, written: 0, date: null, error: message };
  }
}

/**
 * Scheduler-tick. Kjører én gang per dag (idempotent — short-circuit hvis
 * vi allerede har skrevet for dagens dato i denne prosessen).
 */
export async function processNorgesBankDailySync(): Promise<SyncResult | { skipped: true }> {
  const today = new Date().toISOString().slice(0, 10);
  if (lastRunDate === today) return { skipped: true };
  const result = await syncNorgesBankRates();
  return result;
}

export function _resetForTests(): void {
  lastRunDate = null;
}
