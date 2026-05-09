// Task #1862 — Automatisk tracking-poller for sendte ordre.
//
// Bakgrunn: `pollAllShipmentTracking` (Task #615) kjører kun fra
// `runHourlyTasks` og polleren plukker opp ALLE shipments med
// status='shipped'|'picking' uten lookback-grense. For bedre realtime-
// følelse i admin-drawer (Ordre + OrdreDetalj) vil vi:
//
//   1. Polle hyppigere (default hvert 10. min) for "ferske" sendinger
//      hvor PostNord/Bring faktisk publiserer events oftest — dvs.
//      shipments med shippedAt innenfor de siste 14 dagene.
//   2. Per-shipment cooldown (default 5 min) slik at en restart eller
//      en konfig-endring som senker intervallet ikke spammer carrier-
//      API-ene.
//   3. Pushe `order:tracking_updated` over WebSocket (cross-instans
//      via SharedCache postgres LISTEN/NOTIFY) for hver shipment som
//      faktisk fikk nye events, slik at Ordre-listen og åpne
//      OrdreDetalj-drawere refetcher uten manuell reload.
//
// Manuell refresh-rute (Task #1568) beholdes som fast-path med
// kortere cooldown (default 60 s) og bruker samme realtime-push.
// Konfig leses fra `system_settings.tracking_auto_poll` pr. tikk
// slik at endringer trer i kraft uten restart.

import { db } from "../db";
import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { shipments } from "@shared/schema";
import { appendTrackingEvents } from "../services/threepl/shipment-service";
import { shippingService, type CarrierId } from "../services/shipping";
import { broadcastCrossInstance } from "../websocket";
import { getSystemSetting } from "../storage/fronts";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { recordRunSuccess, recordRunError } from "./run-status";
import { logger } from "../logger";

const TAG = "TrackingAutoPoll";

// ---------------------------------------------------------------------
// Konfig — leses pr. kjøring fra system_settings (med defaults).
// ---------------------------------------------------------------------

export const trackingAutoPollSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  // Minimum-intervall mellom to scheduler-kjøringer. Quick-tikk
  // ticker hvert 5. min, så 10 min er en intern guard som filtrerer
  // bort halvparten av tikkene.
  intervalMs: z.number().int().min(60_000).max(60 * 60_000).default(10 * 60_000),
  // Hvor langt tilbake i tid vi plukker opp shipments. Sendinger
  // eldre enn dette antas å ha vært levert eller å ikke lenger få
  // events fra carrier — vi sparer da carrier-quota.
  lookbackDays: z.number().int().min(1).max(60).default(14),
  // Per-shipment cooldown for scheduler-kjøringen.
  perShipmentCooldownMs: z.number().int().min(60_000).max(60 * 60_000).default(5 * 60_000),
  // Per-shipment cooldown for manuell refresh-rute (Task #1568).
  manualCooldownMs: z.number().int().min(10_000).max(10 * 60_000).default(60_000),
  // Maks antall shipments vi prosesserer per kjøring — hindrer at en
  // backlog (f.eks. ny carrier-konfig som plutselig matcher mange)
  // brenner gjennom hele carrier-quota i én tikk.
  maxPerRun: z.number().int().min(1).max(1000).default(200),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});

export type TrackingAutoPollSettings = z.infer<typeof trackingAutoPollSettingsSchema>;

const DEFAULT_SETTINGS: TrackingAutoPollSettings = trackingAutoPollSettingsSchema.parse({});

export async function getTrackingAutoPollSettings(): Promise<TrackingAutoPollSettings> {
  try {
    const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.TRACKING_AUTO_POLL);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = trackingAutoPollSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "ugyldig tracking_auto_poll konfig — bruker defaults", {
        issues: parsed.error.issues,
      });
      return DEFAULT_SETTINGS;
    }
    return parsed.data;
  } catch (err) {
    logger.warn(TAG, "kunne ikke lese tracking_auto_poll konfig", {
      error: err instanceof Error ? err.message : String(err),
    });
    return DEFAULT_SETTINGS;
  }
}

// ---------------------------------------------------------------------
// In-prosess state: anti-overlapp tikk-til-tikk + per-shipment cooldown.
// Cooldown holdes per shipment.id og overlever bare så lenge prosessen
// lever. Et nytt deploy nullstiller cooldown — det er greit, da har vi
// uansett ikke pollet siden restart.
// ---------------------------------------------------------------------

let lastTickAt = 0;
const lastPolledByShipment = new Map<string, number>();

// Eksportert for tester slik at vi kan tvinge en ny kjøring.
export function _resetTrackingAutoPollStateForTests(): void {
  lastTickAt = 0;
  lastPolledByShipment.clear();
}

/**
 * Manuell refresh-rute (Task #1568) skal kunne hente cooldown-konfigen
 * og oppdatere in-prosess sist-pollet-markøren slik at scheduler-tikk
 * og manuell refresh ikke konkurrerer om samme shipment.
 */
export function markShipmentPolled(shipmentId: string, atMs: number = Date.now()): void {
  lastPolledByShipment.set(shipmentId, atMs);
}

export function getLastPolledAt(shipmentId: string): number | null {
  return lastPolledByShipment.get(shipmentId) ?? null;
}

function normalizeCarrier(raw: string | null | undefined): CarrierId | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "postnord" || v === "bring") return v;
  return null;
}

export interface TrackingAutoPollResult {
  ranAt: string;
  skipped: "interval_guard" | "disabled" | null;
  candidates: number;
  polled: number;
  updated: number;
  errors: number;
  newEvents: number;
}

/**
 * Hovedinngang. Kalles fra `runQuickTasks` hver 5. min — vi gater
 * internt mot `intervalMs` (default 10 min) slik at quick-tick-en kan
 * trygt kalle oss på hver runde.
 */
export async function processTrackingAutoPoll(): Promise<TrackingAutoPollResult> {
  const settings = await getTrackingAutoPollSettings();
  const now = Date.now();

  if (!settings.enabled) {
    return {
      ranAt: new Date(now).toISOString(),
      skipped: "disabled",
      candidates: 0, polled: 0, updated: 0, errors: 0, newEvents: 0,
    };
  }

  if (now - lastTickAt < settings.intervalMs) {
    return {
      ranAt: new Date(now).toISOString(),
      skipped: "interval_guard",
      candidates: 0, polled: 0, updated: 0, errors: 0, newEvents: 0,
    };
  }
  lastTickAt = now;

  const lookbackCutoff = new Date(now - settings.lookbackDays * 24 * 60 * 60 * 1000);

  // Plukk shipments med status='shipped' OG shippedAt innenfor lookback.
  // status='picking' dekkes av den eksisterende hourly-polleren — denne
  // jobben er bevisst snevret til ferske, sendte forsendelser hvor
  // carrier-events kommer hyppigst.
  //
  // Cooldown gates i SQL via `last_tracking_poll_at` (persistent i DB,
  // Task #1862) slik at vi ikke leser kandidater vi uansett ville
  // hoppet over. Dette overlever prosess-restart og deles på tvers av
  // alle Node-instanser — manuell refresh-rute skriver samme felt.
  const cooldownCutoff = new Date(now - settings.perShipmentCooldownMs);
  const candidates = await db.select().from(shipments).where(and(
    eq(shipments.status, "shipped"),
    sql`${shipments.shippedAt} IS NOT NULL`,
    sql`${shipments.shippedAt} >= ${lookbackCutoff}`,
    sql`${shipments.trackingNumber} IS NOT NULL`,
    sql`${shipments.carrier} IS NOT NULL`,
    sql`(${shipments.lastTrackingPollAt} IS NULL OR ${shipments.lastTrackingPollAt} < ${cooldownCutoff})`,
  ));

  let polled = 0;
  let updated = 0;
  let errors = 0;
  let totalNewEvents = 0;

  for (const s of candidates) {
    if (polled >= settings.maxPerRun) break;

    const carrier = normalizeCarrier(s.carrier);
    if (!carrier || !s.trackingNumber) continue;

    // Per-shipment cooldown — DB er kilden til sannhet (overlever
    // restart, delt cross-instans). Vi sjekker også in-prosess Map
    // som race-guard mellom samtidige tikk + manuell refresh på
    // samme node før DB-skrivet rekker å committe.
    const dbLast = s.lastTrackingPollAt ? s.lastTrackingPollAt.getTime() : 0;
    const memLast = lastPolledByShipment.get(s.id) ?? 0;
    const last = Math.max(dbLast, memLast);
    if (now - last < settings.perShipmentCooldownMs) continue;
    lastPolledByShipment.set(s.id, now);
    polled++;

    // Persister cooldown i DB UMIDDELBART (før carrier-call) slik at
    // en parallell node/manuell refresh ser samme cooldown selv om
    // selve carrier-pollet skulle henge eller feile.
    try {
      await db.update(shipments)
        .set({ lastTrackingPollAt: new Date(now) })
        .where(eq(shipments.id, s.id));
    } catch (persistErr) {
      logger.warn(TAG, "kunne ikke persistere lastTrackingPollAt", {
        shipmentId: s.id, error: String(persistErr),
      });
    }

    try {
      const resp = await shippingService.getTracking(carrier, s.trackingNumber);
      if (!resp.events || resp.events.length === 0) continue;

      const beforeEventCount = Array.isArray(s.events) ? s.events.length : 0;
      const beforeStatus = s.status;
      const result = await appendTrackingEvents({
        shipmentId: s.id,
        carrier,
        events: resp.events.map((ev) => ({
          type: ev.type,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
          rawId: ev.rawId,
          status: resp.status,
          raw: ev,
        })),
      });
      const afterEventCount = Array.isArray(result.events) ? result.events.length : 0;
      const newEvents = Math.max(0, afterEventCount - beforeEventCount);
      const statusChanged = result.status !== beforeStatus;

      if (newEvents > 0 || statusChanged) {
        updated++;
        totalNewEvents += newEvents;
        // Fyr realtime-event til alle admin-clients (cross-instans
        // via Postgres LISTEN/NOTIFY når CACHE_TRANSPORT er konfig'd).
        broadcastCrossInstance("order:tracking_updated", {
          orderId: s.orderId,
          shipmentId: s.id,
          carrier,
          status: result.status,
          newEvents,
          statusChanged,
          source: "auto",
        });
      }
    } catch (err: unknown) {
      errors++;
      logger.warn(TAG, "shipment tracking fetch failed", {
        shipmentId: s.id, carrier, error: String(err),
      });
    }
  }

  const ranAt = new Date(now).toISOString();

  // Observability: registrer i automation_runs slik at admin kan se
  // siste suksess/feil-tidsstempel i drift-panelet, og logg en
  // strukturert linje for grep i prod-logger.
  if (errors > 0 && updated === 0) {
    recordRunError("tracking_auto_poll",
      `${errors} feil av ${polled} polled (kandidater: ${candidates.length})`);
  } else {
    recordRunSuccess("tracking_auto_poll",
      `Polled ${polled} av ${candidates.length} kandidater · ${updated} oppdatert · ${totalNewEvents} nye events · ${errors} feil`);
  }

  if (polled > 0 || updated > 0 || errors > 0) {
    logger.info(TAG, "auto-poll done", {
      candidates: candidates.length,
      polled, updated, errors, newEvents: totalNewEvents,
    });
  }

  return {
    ranAt,
    skipped: null,
    candidates: candidates.length,
    polled,
    updated,
    errors,
    newEvents: totalNewEvents,
  };
}
