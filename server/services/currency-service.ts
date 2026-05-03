// Task #821 — ECB-kursoppdatering.
//
// Kjøres daglig av scheduler (`runDailyTasks`). Henter `eurofxref-daily.xml`
// fra ECB, plukker ut kvotene vi støtter (NOK, SEK, DKK, USD; EUR er base
// som per definisjon = 1.0), og skriver til `currency_rates` med
// `source = 'ecb'`. Tabellen har UNIQUE (base, quote, effective_date) så
// re-kjøringer samme dag er idempotente.
//
// I tillegg lagrer vi inverse kvoter (NOK→EUR osv.) for at storefronten
// raskt kan slå opp en hvilken som helst retning uten matrise-multiplikasjon.
import { logger } from "../logger";
import { upsertRate, ensureI18nColumns, hasManualOverride } from "../storage/i18n";
import { SUPPORTED_CURRENCIES, type SupportedCurrency } from "@shared/schema/i18n";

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
    const res = await fetch(ECB_URL, { headers: { Accept: "application/xml" } });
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

  logger.info(TAG, `ECB-sync ferdig: ${written} kurser skrevet for ${data.date}`);
  return { fetched: Object.keys(data.rates).length, written, date: data.date };
}
