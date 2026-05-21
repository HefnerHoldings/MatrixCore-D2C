// Task #3018 — Drift-varsel når en aktiverings-destinasjon dropper for
// mange events, har lav success-rate eller for høy p95-latens.
//
// Telemetrien skrives kontinuerlig av Task #3014's recordDestinationActivation()
// til cdp_destination_metrics i 5-min-buckets. Denne watcheren kjøres som
// del av runQuickTasks (hvert 5. min) og kaller getActivationTelemetry(60)
// for alle destinasjoner på tvers av tenanter. Hvis en destinasjon bryter
// en av tersklene oppretter vi en admin- og Orb-varsel, med cooldown via
// orb_notifications.dedupKey og per-destinasjon snooze via system_settings.
//
// Tersklene matcher alarmene som er dokumentert i
// docs/architecture/25-cdp-activation.md:
//   - dropRate > 0.10 over 30 min
//   - successRate < 0.80 over 30 min
//   - p95LatencyMs > 5000
//
// "Over 30 min"-vinduet håndteres ved at vi i tillegg krever et minimums-
// volum (DEFAULT_MIN_TOTAL_EVENTS) i 60-min-vinduet før vi vurderer alert.
// Det demper støy fra spike-y destinasjoner som nettopp har gått live.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { getSystemSetting } from "../storage/fronts";
import {
  getActivationTelemetry,
  getDestinationDeliveryHealth,
  type DestinationMetricsSummary,
  type DestinationDeliveryHealth,
} from "../services/cdp/activation-telemetry";

const TAG = "Scheduler/CdpDestinationDrift";

export const DROP_RATE_THRESHOLD = 0.10;
export const SUCCESS_RATE_THRESHOLD = 0.80;
export const P95_LATENCY_THRESHOLD_MS = 5000;
export const DEFAULT_MIN_TOTAL_EVENTS = 20;
export const DEFAULT_COOLDOWN_HOURS = 6;
export const SNOOZE_SETTING_KEY = "cdp_activation_alert_snoozes";

// Task #3036 — silent/critical-delivery-tersklene. Disse er strengere enn
// success_rate (80%) fordi de signaliserer at destinasjonen er DE FACTO
// nede — utløpt token, endret pixel-ID, kvotebrudd e.l. — og at vi
// allerede mister konverteringsdata. Watcheren ser bakover i 24 t for å
// fange "stille" destinasjoner som var grønne for noen timer siden.
export const SILENT_HOURS_THRESHOLD = 6;
export const DELIVERY_RATE_CRITICAL_THRESHOLD = 0.50;
export const DELIVERY_HEALTH_WINDOW_MINUTES = 24 * 60;

export type DriftBreachKind =
  | "drop_rate"
  | "success_rate"
  | "p95_latency"
  | "silent"
  | "delivery_rate_critical";

export interface DriftBreach {
  destinationId: string;
  destinationName: string;
  destinationType: string;
  kinds: DriftBreachKind[];
  dropRate: number;
  successRate: number;
  p95LatencyMs: number;
  totalEvents: number;
  // Task #3036 — supplerende felter for silent/delivery-rate-brudd.
  deliveryRate?: number;
  hoursSinceLastSuccess?: number | null;
  deliveryWindowEvents?: number;
}

interface SnoozeMap {
  [destinationId: string]: string; // ISO 8601 timestamp
}

/** Pure helper — evaluerer telemetri-summering og returnerer destinasjoner
 *  som bryter en eller flere terskler. Eksportert for tester. */
export function evaluateDestinationDrift(
  rows: DestinationMetricsSummary[],
  minTotalEvents = DEFAULT_MIN_TOTAL_EVENTS,
): DriftBreach[] {
  const out: DriftBreach[] = [];
  for (const r of rows) {
    const total = r.eventsSent + r.eventsDropped + r.eventsFailed;
    if (total < minTotalEvents) continue;
    const kinds: DriftBreachKind[] = [];
    if (r.dropRate > DROP_RATE_THRESHOLD) kinds.push("drop_rate");
    if (r.successRate < SUCCESS_RATE_THRESHOLD) kinds.push("success_rate");
    if (r.p95LatencyMs > P95_LATENCY_THRESHOLD_MS) kinds.push("p95_latency");
    if (kinds.length === 0) continue;
    out.push({
      destinationId: r.destinationId,
      destinationName: r.destinationName,
      destinationType: r.destinationType,
      kinds,
      dropRate: r.dropRate,
      successRate: r.successRate,
      p95LatencyMs: r.p95LatencyMs,
      totalEvents: total,
    });
  }
  return out;
}

/** Task #3036 — Evaluerer 24t-vinduet og fanger destinasjoner som har
 *  sluttet å levere ELLER har delivery_rate < 50% mens trafikk fortsatt
 *  kommer inn. Returnerer breaches som kan slås sammen med drift-
 *  evalueringen og dispatches via samme alert-pipeline. */
export function evaluateDeliverySilence(
  rows: DestinationDeliveryHealth[],
  minTotalEvents = DEFAULT_MIN_TOTAL_EVENTS,
  silentHours = SILENT_HOURS_THRESHOLD,
  criticalRate = DELIVERY_RATE_CRITICAL_THRESHOLD,
): DriftBreach[] {
  const out: DriftBreach[] = [];
  for (const r of rows) {
    if (r.eventsTotal < minTotalEvents) continue;
    const kinds: DriftBreachKind[] = [];
    // "Silent" = ingen vellykket levering siste N timer, men trafikk har
    // kommet inn i 24t-vinduet. lastSuccessAt === null betyr enten brand-
    // new destinasjon eller at det er over 24t siden sist sent — i begge
    // tilfeller skal vi varsle hvis volumet er over støy-grensen.
    if (r.hoursSinceLastSuccess === null || r.hoursSinceLastSuccess > silentHours) {
      kinds.push("silent");
    }
    if (r.deliveryRate < criticalRate) {
      kinds.push("delivery_rate_critical");
    }
    if (kinds.length === 0) continue;
    out.push({
      destinationId: r.destinationId,
      destinationName: r.destinationName,
      destinationType: r.destinationType,
      kinds,
      dropRate: 0,
      successRate: r.deliveryRate,
      p95LatencyMs: 0,
      totalEvents: r.eventsTotal,
      deliveryRate: r.deliveryRate,
      hoursSinceLastSuccess: r.hoursSinceLastSuccess,
      deliveryWindowEvents: r.eventsTotal,
    });
  }
  return out;
}

/** Slår sammen drift- og silence-breaches pr. destinasjon slik at vi
 *  sender ÉN alert med samlet liste av kinds, ikke duplikater. */
export function mergeBreaches(...lists: DriftBreach[][]): DriftBreach[] {
  const byId = new Map<string, DriftBreach>();
  for (const list of lists) {
    for (const b of list) {
      const existing = byId.get(b.destinationId);
      if (!existing) {
        byId.set(b.destinationId, { ...b, kinds: [...b.kinds] });
        continue;
      }
      for (const k of b.kinds) {
        if (!existing.kinds.includes(k)) existing.kinds.push(k);
      }
      // Behold detaljerte felter når noen av kildene har dem satt.
      if (b.deliveryRate !== undefined) existing.deliveryRate = b.deliveryRate;
      if (b.hoursSinceLastSuccess !== undefined) existing.hoursSinceLastSuccess = b.hoursSinceLastSuccess;
      if (b.deliveryWindowEvents !== undefined) existing.deliveryWindowEvents = b.deliveryWindowEvents;
      if (b.totalEvents > existing.totalEvents) existing.totalEvents = b.totalEvents;
    }
  }
  return Array.from(byId.values());
}

export function isSnoozeActive(
  snoozes: SnoozeMap,
  destinationId: string,
  now: Date = new Date(),
): boolean {
  const raw = snoozes[destinationId];
  if (!raw) return false;
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return false;
  return ts > +now;
}

async function loadSnoozes(): Promise<SnoozeMap> {
  try {
    const raw = await getSystemSetting<SnoozeMap>(SNOOZE_SETTING_KEY);
    if (!raw || typeof raw !== "object") return {};
    const out: SnoozeMap = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof k === "string" && typeof v === "string") out[k] = v;
    }
    return out;
  } catch (err) {
    logger.warn(TAG, "load snoozes failed — assuming none", { error: String(err) });
    return {};
  }
}

interface CooldownRow { count: number }

async function isInCooldown(destinationId: string, hours: number): Promise<boolean> {
  const safeHours = Math.max(1, Math.min(hours, 24 * 30));
  try {
    const r = (await db.execute(sql`
      SELECT COUNT(*)::int AS count
      FROM orb_notifications
      WHERE type = 'cdp_destination_drift'
        AND acknowledged_at IS NULL
        AND metadata->>'destinationId' = ${destinationId}
        AND created_at > NOW() - (${safeHours} || ' hours')::interval
    `)).rows as unknown as CooldownRow[];
    return Number(r[0]?.count ?? 0) > 0;
  } catch (err) {
    logger.warn(TAG, "cooldown check failed — assuming not in cooldown", {
      destinationId, error: String(err),
    });
    return false;
  }
}

function buildAlertCopy(b: DriftBreach): { title: string; message: string; severity: "warning" | "critical" } {
  const hoursLabel = b.hoursSinceLastSuccess === null || b.hoursSinceLastSuccess === undefined
    ? `>${SILENT_HOURS_THRESHOLD}t (ingen vellykket levering i vinduet)`
    : `${b.hoursSinceLastSuccess.toFixed(1)}t`;
  const deliveryRatePct = (b.deliveryRate ?? b.successRate) * 100;
  const labelByKind: Record<DriftBreachKind, string> = {
    drop_rate: `drop-rate ${(b.dropRate * 100).toFixed(1)}%`,
    success_rate: `success-rate ${(b.successRate * 100).toFixed(1)}%`,
    p95_latency: `p95 ${b.p95LatencyMs} ms`,
    silent: `ingen vellykket levering på ${hoursLabel}`,
    delivery_rate_critical: `delivery-rate ${deliveryRatePct.toFixed(1)}% (kritisk)`,
  };
  const parts = b.kinds.map((k) => labelByKind[k]).join(", ");
  const isSilent = b.kinds.includes("silent") || b.kinds.includes("delivery_rate_critical");
  const severity: "warning" | "critical" = isSilent ? "critical" : "warning";
  const title = isSilent
    ? `Aktiverings-destinasjon «${b.destinationName}» leverer ikke`
    : `Aktiverings-destinasjon «${b.destinationName}» har drift`;
  const window = isSilent && b.deliveryWindowEvents !== undefined
    ? `siste 24 t, n=${b.deliveryWindowEvents} events`
    : `siste 60 min, n=${b.totalEvents} events`;
  const message =
    `${b.destinationType}-destinasjonen ${b.destinationName} bryter terskel(er): ${parts}` +
    ` (${window}).` +
    ` Sjekk credentials, rate-limits og kjør relay-test fra CDP-konsollen.` +
    ` Snooze pr. destinasjon i system_settings.${SNOOZE_SETTING_KEY}.`;
  return { title, message, severity };
}

async function dispatchAlert(b: DriftBreach): Promise<boolean> {
  const { title, message, severity } = buildAlertCopy(b);
  let ok = false;
  try {
    const { createOrbNotification, ensureOrbTables } = await import("../orb-memory");
    await ensureOrbTables();
    await createOrbNotification(
      "cdp_destination_drift",
      title,
      message,
      severity,
      {
        destinationId: b.destinationId,
        destinationName: b.destinationName,
        destinationType: b.destinationType,
        kinds: b.kinds,
        dropRate: b.dropRate,
        successRate: b.successRate,
        p95LatencyMs: b.p95LatencyMs,
        totalEvents: b.totalEvents,
        deliveryRate: b.deliveryRate,
        hoursSinceLastSuccess: b.hoursSinceLastSuccess,
        deliveryWindowEvents: b.deliveryWindowEvents,
      },
    );
    ok = true;
  } catch (err) {
    logger.error(TAG, "orb notification failed", { destinationId: b.destinationId, error: String(err) });
  }

  try {
    const { createAdminNotification } = await import("../notifications");
    await createAdminNotification(
      "cdp_destination_drift",
      title,
      message,
      `/admin/_shell/cdp-aktivering?destinasjon=${encodeURIComponent(b.destinationId)}`,
    );
    ok = true;
  } catch (err) {
    logger.error(TAG, "admin notification failed", { destinationId: b.destinationId, error: String(err) });
  }
  return ok;
}

export interface ProcessCdpDestinationDriftResult {
  scanned: number;
  breached: number;
  dispatched: number;
  snoozed: number;
  skipped: number;
}

export async function processCdpDestinationDriftAlerts(): Promise<ProcessCdpDestinationDriftResult> {
  const result: ProcessCdpDestinationDriftResult = {
    scanned: 0, breached: 0, dispatched: 0, snoozed: 0, skipped: 0,
  };
  try {
    // tenantId=null → telemetri på tvers av alle tenanter. Aktiverings-
    // laget er allerede tenant-scoped i datalaget; vi vil ha bredt utsyn
    // for drift-konsollen.
    const rows = await getActivationTelemetry(null, 60);
    // Task #3036 — separate 24t-vindu for silence/critical-delivery
    // (siste vellykkede levering > 6 t, delivery_rate < 50%). Slås
    // sammen med 60-min drift-evalueringen slik at én destinasjon
    // får ÉN samlet alert med alle brudd-kinds.
    const healthRows = await getDestinationDeliveryHealth(null, DELIVERY_HEALTH_WINDOW_MINUTES);
    result.scanned = Math.max(rows.length, healthRows.length);
    if (rows.length === 0 && healthRows.length === 0) return result;

    const breaches = mergeBreaches(
      evaluateDestinationDrift(rows),
      evaluateDeliverySilence(healthRows),
    );
    result.breached = breaches.length;
    if (breaches.length === 0) return result;

    const snoozes = await loadSnoozes();
    const now = new Date();

    for (const b of breaches) {
      if (isSnoozeActive(snoozes, b.destinationId, now)) {
        result.snoozed += 1;
        continue;
      }
      if (await isInCooldown(b.destinationId, DEFAULT_COOLDOWN_HOURS)) {
        result.skipped += 1;
        continue;
      }
      const ok = await dispatchAlert(b);
      if (ok) result.dispatched += 1;
    }

    if (result.dispatched > 0 || result.breached > 0) {
      logger.warn(TAG, "destination drift evaluation", { ...result });
    }
  } catch (err) {
    logger.error(TAG, "drift alert job failed", { error: String(err) });
  }
  return result;
}
