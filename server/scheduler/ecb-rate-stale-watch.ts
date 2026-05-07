// Task #941 — Varsler drift når ECB-kursoppdateringen begynner å feile.
//
// `ensureFreshEcbRates` (server/services/currency-service.ts) loggfører
// stille når ECB-feeden ikke svarer. Hvis utfallet varer lenger enn én
// dag står `currency_rates`-tabellen med stale `fetched_at`, og kunder
// ser utdaterte konverterte priser uten at noen merker det. Denne jobben
// leser nyeste fetched_at og:
//
//   1. Returnerer en strukturert helsesnapshot (`getCurrencyConversionHealth`)
//      som `/api/health` bruker for å rapportere "degraded" når kursene
//      er gamle eller mangler.
//   2. Oppretter ett `currency_rate_stale`-admin-varsel når terskelen
//      passeres. Throttle: maks ett varsel per `ALERT_REPEAT_MS` (24t)
//      slik at vi ikke spammer drift hvis ECB ligger nede flere dager.
//   3. Sender et "kursene er ferske igjen"-varsel når en stale-periode
//      slutter, så finans vet at saken er løst.
//
// Modul-scope state holder vi i Node-prosessen (én prosess per repl).
// Ved server-restart får vi i verste fall ett ekstra varsel — bedre enn
// å miste et alarm.

import { logger } from "../logger";
import { getNewestRateFetchedAt } from "../storage/i18n";

const TAG = "EcbRateStaleWatch";

// Terskel for når kurser regnes som "for gamle". ECB publiserer en gang
// per virkedag (~16:00 CET); 24t gir helger en buffer mens en hel ukes
// utfall fortsatt fanges opp.
export const ECB_STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000;

// Throttle: send maks ett "stale"-varsel per dette vinduet. Sammenfaller
// med terskelen så lengre utfall får én påminnelse i døgnet.
const ALERT_REPEAT_MS = 24 * 60 * 60 * 1000;

let lastAlertAt = 0;
let wasStale = false;

export type CurrencyConversionStatus = "ok" | "stale" | "missing" | "unknown";

export interface CurrencyConversionHealth {
  ok: boolean;
  status: CurrencyConversionStatus;
  newestRateFetchedAt: string | null;
  ageMs: number | null;
  thresholdMs: number;
  error?: string;
}

export interface EcbStaleWatchDeps {
  getNewest?: () => Promise<Date | null>;
  notify?: (
    type: "currency_rate_stale",
    title: string,
    message: string,
    link?: string,
  ) => Promise<void>;
  now?: () => number;
}

export async function getCurrencyConversionHealth(
  thresholdMs: number = ECB_STALE_THRESHOLD_MS,
  deps: Pick<EcbStaleWatchDeps, "getNewest" | "now"> = {},
): Promise<CurrencyConversionHealth> {
  const getNewest = deps.getNewest ?? getNewestRateFetchedAt;
  const now = (deps.now ?? Date.now)();
  let newest: Date | null = null;
  try {
    newest = await getNewest();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, "Klarte ikke lese nyeste fetched_at", { error: message });
    return {
      ok: false,
      status: "unknown",
      newestRateFetchedAt: null,
      ageMs: null,
      thresholdMs,
      error: message,
    };
  }

  if (!newest) {
    return {
      ok: false,
      status: "missing",
      newestRateFetchedAt: null,
      ageMs: null,
      thresholdMs,
    };
  }

  const ageMs = now - newest.getTime();
  return {
    ok: ageMs < thresholdMs,
    status: ageMs < thresholdMs ? "ok" : "stale",
    newestRateFetchedAt: newest.toISOString(),
    ageMs,
    thresholdMs,
  };
}

export interface EcbRateStaleWatchResult {
  status: CurrencyConversionStatus;
  ok: boolean;
  ageMs: number | null;
  alertCreated: boolean;
  recoveryCreated: boolean;
  throttled: boolean;
}

export async function processEcbRateStaleWatch(
  thresholdMs: number = ECB_STALE_THRESHOLD_MS,
  deps: EcbStaleWatchDeps = {},
): Promise<EcbRateStaleWatchResult> {
  const health = await getCurrencyConversionHealth(thresholdMs, deps);
  const now = (deps.now ?? Date.now)();
  // Default notify går rett til storage så exceptions propagerer hit —
  // `createAdminNotification` i notifications.ts swallow'er feil, og vi
  // vil ikke sette throttle-markøren med mindre raden faktisk ble
  // persistert (ellers risikerer vi 24t stillhet etter en transient DB-feil).
  const notify = deps.notify ?? (async (type, title, message, link) => {
    const { storage } = await import("../storage");
    await storage.createAdminNotification({
      type,
      title,
      message,
      link: link ?? null,
      isRead: false,
    });
  });
  const result: EcbRateStaleWatchResult = {
    status: health.status,
    ok: health.ok,
    ageMs: health.ageMs,
    alertCreated: false,
    recoveryCreated: false,
    throttled: false,
  };

  if (health.ok) {
    if (wasStale) {
      try {
        await notify(
          "currency_rate_stale",
          "ECB-valutakurser er ferske igjen",
          `ECB-feeden svarer igjen og nyeste kurs er hentet ${health.newestRateFetchedAt}.`,
          "/admin/matrixcore",
        );
        result.recoveryCreated = true;
        logger.info(TAG, "ECB-kurser tilbake i drift — recovery-varsel sendt");
      } catch (err: unknown) {
        logger.warn(TAG, "Klarte ikke sende recovery-varsel", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    wasStale = false;
    lastAlertAt = 0;
    return result;
  }

  // Stale eller missing — throttle.
  if (lastAlertAt > 0 && now - lastAlertAt < ALERT_REPEAT_MS) {
    result.throttled = true;
    return result;
  }

  const ageHours = health.ageMs != null ? Math.round(health.ageMs / 3600000) : null;
  const title = health.status === "missing"
    ? "ECB-valutakurser mangler"
    : "ECB-valutakurser er gamle";
  const message = health.status === "missing"
    ? "Vi har ingen ECB-kurser i `currency_rates`. Kunder ser potensielt ingen konverterte priser — sjekk om ECB-syncen kjører."
    : `Nyeste ECB-kurs er ca. ${ageHours} timer gammel (sist hentet ${health.newestRateFetchedAt}). Kunder ser potensielt utdaterte konverterte priser. Sjekk om ECB-feeden er nede.`;

  try {
    await notify(
      "currency_rate_stale",
      title,
      message,
      "/admin/matrixcore",
    );
    lastAlertAt = now;
    wasStale = true;
    result.alertCreated = true;
    logger.warn(TAG, "ECB-kurser er gamle — varsel opprettet", {
      status: health.status,
      ageHours,
    });
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke opprette currency_rate_stale-varsel", { error: err instanceof Error ? err.message : String(err) });
  }

  return result;
}

// Test-only: tilbakestill modul-scope state mellom tester.
export function _resetEcbRateStaleWatchStateForTests(): void {
  lastAlertAt = 0;
  wasStale = false;
}
