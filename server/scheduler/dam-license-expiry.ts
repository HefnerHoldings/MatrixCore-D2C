// Task #2496 — Scheduler-wrapper for DAM lisens-utløp.
//
// Logikken bor i `server/services/dam/asset-license.ts` (
// `processDamLicenseExpiry`). Denne fila er tynn-wrapper med try/catch
// så en feil i en hourly-tikk ikke river med seg resten av jobbene
// (Promise.allSettled-mønster i scheduler/index.ts).
import { logger } from "../logger";

const TAG = "DamLicenseExpiry";

export async function processDamLicenseExpiryJob(): Promise<void> {
  try {
    const { processDamLicenseExpiry } = await import("../services/dam/asset-license");
    const r = await processDamLicenseExpiry();
    if (r.hidden > 0 || r.warned > 0) {
      logger.info(TAG, `Lisens-tikk: skjulte ${r.hidden}, varslet ${r.warned}`);
    }
  } catch (err) {
    logger.warn(TAG, "Hourly lisens-tikk feilet", { err: err instanceof Error ? err.message : String(err) });
  }
}
