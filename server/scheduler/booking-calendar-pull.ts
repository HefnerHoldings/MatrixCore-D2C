// Task #2799 — Periodisk pull av eksterne kalendere for ansatte.
//
// Tidligere måtte ansatt trykke "Synkroniser nå" i admin for å hente
// nye Google/Outlook-events. Hvis de glemmer det kan en kunde booke en
// slot der ansatt egentlig er opptatt. Denne tikken kjører
// `pullExternalBusyForConnection` for hver tilkoblede ansatt jevnt.
//
// Designvalg:
//   - Egen modul-state-guard (`MIN_INTERVAL_MS`, default 10 min) gjør
//     det trygt å la quick-tikken (hvert 5. min) kalle oss — vi no-op'er
//     selv hvis vi nettopp har kjørt.
//   - Sekvensiell sync av tilkoblinger for å unngå parallell-burst mot
//     Google/Microsoft. Hver `pullExternalBusyForConnection` har sine
//     egne feil-håndtering (skriver `lastSyncError`), så en feil for
//     én tilkobling stopper ikke resten.
//   - Token-refresh-feil (manglende eller invalid refresh-token) setter
//     `status='error'` via `ensureFreshAccessToken` → `markConnectionError`,
//     som allerede er innebygd i calendar-sync.ts. UI viser
//     `lastSyncError` direkte for ansatt.

import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { staffCalendarConnections } from "@shared/schema";
import { logger } from "../logger";
import { pullExternalBusyForConnection } from "../services/booking/calendar-sync";

const TAG = "BookingCalendarPull";
const MIN_INTERVAL_MS = 10 * 60 * 1000;

let lastRunAt = 0;

export function _resetBookingCalendarPullStateForTests(): void {
  lastRunAt = 0;
}

export interface BookingCalendarPullResult {
  ran: boolean;
  reason?: "throttled";
  processed?: number;
  failed?: number;
}

export async function processBookingCalendarPull(
  now: number = Date.now(),
): Promise<BookingCalendarPullResult> {
  if (now - lastRunAt < MIN_INTERVAL_MS) {
    return { ran: false, reason: "throttled" };
  }
  lastRunAt = now;

  let conns: { id: string }[] = [];
  try {
    conns = await db
      .select({ id: staffCalendarConnections.id })
      .from(staffCalendarConnections)
      .where(
        and(
          eq(staffCalendarConnections.status, "connected"),
          inArray(staffCalendarConnections.provider, ["google", "outlook"]),
        ),
      );
  } catch (err: unknown) {
    logger.warn(TAG, "Klarte ikke liste kalender-tilkoblinger", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { ran: true, processed: 0, failed: 0 };
  }

  let processed = 0;
  let failed = 0;
  for (const conn of conns) {
    try {
      await pullExternalBusyForConnection(conn.id);
      processed += 1;
    } catch (err: unknown) {
      failed += 1;
      logger.warn(TAG, "Pull feilet for kalender-tilkobling", {
        connectionId: conn.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (processed > 0 || failed > 0) {
    logger.info(TAG, `Periodisk pull: ${processed} ok, ${failed} feil`);
  }
  return { ran: true, processed, failed };
}
