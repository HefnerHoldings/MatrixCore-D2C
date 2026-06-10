// Task #987 — Hourly watch som varsler drift hvis legacy-endepunktene
// (`/api/order/create`, `/api/reviews`, `/api/consent`) fortsatt blir
// truffet av en klient etter at de ble hard 410 Gone.
//
// Ditt Produkt-fronten skal ikke lenger treffe disse — telleren bør ligge
// flatt på 0. Hvis vi plutselig ser trafikk er det enten en tredjeparts-
// integrasjon vi ikke visste om, en cachet bot eller en regress i en
// nyutrullet klient. I så fall vil vi bli pinget med en gang.
//
// Logikk:
//   1. Les snapshot fra `legacy-sunset-telemetry` (in-memory rolling 24t).
//   2. For hver legacy-sti der `last24h >= LEGACY_SUNSET_ALERT_THRESHOLD`:
//        opprett ett `legacy_endpoint_hit` admin-varsel.
//   3. Throttle pr. sti: maks ett varsel per `ALERT_REPEAT_MS` (24t),
//      slik at vi ikke spammer drift hvis noen sitter fast på gammelt API.
//   4. Recovery-varsel når en sti som tidligere har trigget alarm har
//      vært på 0 hits i siste 24t-vindu (telleren har rullet ut).
//
// Modul-scope state holder vi i Node-prosessen (én prosess per repl).
// Ved restart får vi i verste fall ett ekstra varsel — bedre enn å
// miste et alarm.

import { logger } from "../logger";
import { snapshotLegacySunsetHits, type LegacySunsetEndpointSnapshot } from "../services/legacy-sunset-telemetry";

const TAG = "LegacySunsetWatch";

// Terskel for når 24t-trafikken på en legacy-sti regnes som "noen
// sitter fast på gammelt API". Ditt Produkt-fronten skal ligge på 0 hits;
// 10/24t fanger en cachet klient eller bot uten å bråke på enkelt-
// nysgjerrighet (curl, manuell test).
export const LEGACY_SUNSET_ALERT_THRESHOLD = 10;

// Throttle: maks ett alert per sti per dette vinduet. Sammenfaller med
// 24t-bøtten så lengre utfall får én påminnelse i døgnet.
const ALERT_REPEAT_MS = 24 * 60 * 60 * 1000;

interface PathState {
  lastAlertAt: number;
  alarmActive: boolean;
}

const state: Map<string, PathState> = new Map();

export interface LegacySunsetWatchDeps {
  getSnapshot?: () => { endpoints: LegacySunsetEndpointSnapshot[] };
  notify?: (
    type: "legacy_endpoint_hit",
    title: string,
    message: string,
    link?: string,
  ) => Promise<void>;
  now?: () => number;
  threshold?: number;
}

export interface LegacySunsetWatchResult {
  alertsCreated: string[];
  recoveriesCreated: string[];
  throttled: string[];
}

export async function processLegacySunsetWatch(
  deps: LegacySunsetWatchDeps = {},
): Promise<LegacySunsetWatchResult> {
  const getSnapshot = deps.getSnapshot ?? snapshotLegacySunsetHits;
  const now = (deps.now ?? Date.now)();
  const threshold = deps.threshold ?? LEGACY_SUNSET_ALERT_THRESHOLD;
  const notify = deps.notify ?? (async (type, title, message, link) => {
    // Bruk createAdminNotification som broadcast'er til websocket — det
    // er hovedkanalen drift overvåker. Vi unngår direkte storage-kall
    // her fordi det er bedre å fortsette neste tikk hvis varsel-
    // raden feiler enn å ha falsk-stille throttle-state.
    const { createAdminNotification } = await import("../notifications");
    await createAdminNotification(type, title, message, link);
  });

  const result: LegacySunsetWatchResult = {
    alertsCreated: [],
    recoveriesCreated: [],
    throttled: [],
  };

  const snapshot = getSnapshot();

  for (const ep of snapshot.endpoints) {
    const prev = state.get(ep.path) ?? { lastAlertAt: 0, alarmActive: false };

    if (ep.last24h >= threshold) {
      // Throttle gjelder samme alarm-tilstand: hvis vi nettopp varslet
      // og trafikken fortsetter, hold munnen i 24t.
      if (prev.alarmActive && now - prev.lastAlertAt < ALERT_REPEAT_MS) {
        result.throttled.push(ep.path);
        state.set(ep.path, prev);
        continue;
      }

      const title = `Legacy-endepunkt fortsatt truffet: ${ep.path}`;
      const message = `${ep.last24h} treff siste 24t (terskel ${threshold}). En klient eller bot sitter fast på gammelt API. Sjekk hvem som ringer ${ep.path} og migrer dem til /api/storefront/v1/*.`;
      try {
        await notify(
          "legacy_endpoint_hit",
          title,
          message,
          "/admin/koblinger/storefront-distribusjon",
        );
        state.set(ep.path, { lastAlertAt: now, alarmActive: true });
        result.alertsCreated.push(ep.path);
        logger.warn(TAG, "Legacy-endepunkt over terskel — varsel opprettet", {
          path: ep.path,
          last24h: ep.last24h,
          threshold,
        });
      } catch (err) {
        logger.warn(TAG, "Klarte ikke opprette legacy_endpoint_hit-varsel", {
          path: ep.path,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (ep.last24h === 0 && prev.alarmActive) {
      // Recovery: telleren har rullet ut på 24t. Si fra at det er trygt.
      try {
        await notify(
          "legacy_endpoint_hit",
          `Legacy-endepunkt stille igjen: ${ep.path}`,
          `${ep.path} har hatt 0 treff siste 24t. Klienten ser ut til å ha migrert eller cache-en har gått ut.`,
          "/admin/koblinger/storefront-distribusjon",
        );
        state.set(ep.path, { lastAlertAt: now, alarmActive: false });
        result.recoveriesCreated.push(ep.path);
        logger.info(TAG, "Legacy-endepunkt tilbake til 0 — recovery-varsel sendt", {
          path: ep.path,
        });
      } catch (err) {
        logger.warn(TAG, "Klarte ikke sende recovery-varsel", {
          path: ep.path,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      // Under terskel og enten aldri varslet eller fortsatt avtagende.
      state.set(ep.path, prev);
    }
  }

  return result;
}

// Test-only: tilbakestill modul-scope state mellom tester.
export function _resetLegacySunsetWatchStateForTests(): void {
  state.clear();
}
