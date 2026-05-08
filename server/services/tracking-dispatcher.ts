// Task #225 — TrackingDispatcher.
//
// Sentral guard for ALLE Meta CAPI / Google Enhanced Conversions /
// TikTok / GA4-server-side-events. Direkte kall til
// `sendFacebookEvent` / `uploadEnhancedConversion` / fbq fra
// pipeline-kode er ikke tillatt — alt MÅ gå via fire().
//
// Algoritme:
//   read order.trackingGateStatus
//     approved        → call provider direkte, sett trackingFiredAt
//     pending_review  → insert pending_tracking_queue
//     rejected        → insert discarded_tracking_log
import { db } from "../db";
import { eq, sql } from "drizzle-orm";
import { orders } from "@shared/schema/orders";
import {
  pendingTrackingQueue,
  discardedTrackingLog,
  type TrackingEventKind,
  type TrackingGateStatus,
} from "@shared/schema/checkout";
import { logger } from "../logger";

export interface FireInput {
  orderId: string;
  eventKind: TrackingEventKind;
  payload: Record<string, unknown>;
  // For approved-events kan dispatcher direkte kalle den underliggende
  // provider-funksjonen. Hvis null, kun status-flagg oppdateres og
  // eksisterende kode (delayed-conversion-cron) tar seg av selve sendingen
  // ved neste tick. Det gir en bakoverkompatibel migrering.
  providerCall?: () => Promise<void>;
}

export type FireOutcome =
  | { status: "fired"; gateStatus: TrackingGateStatus }
  | { status: "queued"; gateStatus: TrackingGateStatus; queueRowId: string }
  | { status: "discarded"; gateStatus: TrackingGateStatus; reason: string };

async function getGateStatus(orderId: string): Promise<{ status: TrackingGateStatus; createdAt: Date | null; frontId: string | null }> {
  const rows = await db
    .select({ status: orders.trackingGateStatus, createdAt: orders.createdAt, frontId: orders.frontId })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  const status = (rows[0]?.status ?? "approved") as TrackingGateStatus;
  return { status, createdAt: rows[0]?.createdAt ?? null, frontId: rows[0]?.frontId ?? null };
}

/** Task #1758 — map fra event-kind til firewall-kanal-flagg.
 *  Schema-kanoniske kinds: purchase_pixel, purchase_capi, purchase_gads,
 *  purchase_tiktok, purchase_ga4. Aliaser holdes for bakoverkompat.
 */
export function channelKeyForEventKind(eventKind: string): "meta_capi" | "google_ec" | "tiktok_capi" | "ga4" | null {
  if (eventKind === "purchase_capi" || eventKind === "purchase_pixel") return "meta_capi";
  if (eventKind === "purchase_gads" || eventKind === "google_ec") return "google_ec";
  if (eventKind === "purchase_tiktok" || eventKind === "purchase_tt" || eventKind === "tiktok_capi") return "tiktok_capi";
  if (eventKind === "purchase_ga4" || eventKind === "ga4") return "ga4";
  return null;
}

// Task #1758-fix — `tracking_firewall_channels` representerer hvilke
// kanaler som er UNDER firewall-kontroll (default: alle). Hvis en kanal
// IKKE er under firewall (flag=false), skal events bypasse score-gaten
// og fyre umiddelbart — IKKE forkastes. Tidligere implementasjon
// behandlet dette som "channel_disabled" og droppet valide events.
async function isChannelUnderFirewall(eventKind: string, frontId?: string | null): Promise<boolean> {
  const key = channelKeyForEventKind(eventKind);
  if (!key) return true; // ukjent kind: la gaten håndtere
  try {
    const { getFirewallChannels } = await import("./fraud-config");
    const channels = await getFirewallChannels(frontId ?? null);
    return Boolean(channels[key]);
  } catch {
    return true; // fail-safe: ved konfig-feil holder vi gaten på
  }
}

export async function fire(input: FireInput): Promise<FireOutcome> {
  // Task #1758-fix — slå opp ordrens front først; per-front firewall-config
  // må gjelde her. Hvis kanalen ikke er under firewall: hopp gate, fyre.
  const gate = await getGateStatus(input.orderId);
  const underFirewall = await isChannelUnderFirewall(input.eventKind, gate.frontId);
  if (!underFirewall) {
    if (input.providerCall) {
      try { await input.providerCall(); } catch (err) {
        logger.error("TrackingDispatcher", "providerCall failed (firewall-bypass)", {
          orderId: input.orderId,
          eventKind: input.eventKind,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    }
    await db.update(orders).set({ trackingFiredAt: new Date() }).where(eq(orders.id, input.orderId));
    return { status: "fired", gateStatus: gate.status };
  }

  const { status: gateStatus, createdAt } = gate;
  const originalEventTime = createdAt ?? new Date();

  if (gateStatus === "rejected") {
    await db.insert(discardedTrackingLog).values({
      orderId: input.orderId,
      eventKind: input.eventKind,
      payload: input.payload,
      reason: "tracking_gate_rejected",
    });
    return { status: "discarded", gateStatus, reason: "tracking_gate_rejected" };
  }

  if (gateStatus === "pending_review") {
    const inserted = await db
      .insert(pendingTrackingQueue)
      .values({
        orderId: input.orderId,
        eventKind: input.eventKind,
        payload: input.payload,
        status: "queued",
        originalEventTime,
      })
      .returning({ id: pendingTrackingQueue.id });
    return { status: "queued", gateStatus, queueRowId: inserted[0]?.id ?? "" };
  }

  // approved → fire og oppdater
  if (input.providerCall) {
    try {
      await input.providerCall();
    } catch (err) {
      logger.error("TrackingDispatcher", "providerCall failed", {
        orderId: input.orderId,
        eventKind: input.eventKind,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }
  await db
    .update(orders)
    .set({ trackingFiredAt: new Date() })
    .where(eq(orders.id, input.orderId));
  return { status: "fired", gateStatus };
}

/**
 * Manuell godkjenning fra admin: setter `trackingGateStatus = 'approved'`
 * og lar `tracking-flush-tick` fyre av køen ved neste tick.
 */
export async function approveOrderTracking(orderId: string, approvedBy: string): Promise<void> {
  await db
    .update(orders)
    .set({ trackingGateStatus: "approved", trackingApprovedBy: approvedBy })
    .where(eq(orders.id, orderId));
  // Sett queued-rader klare til flush
  await db.execute(sql`
    UPDATE pending_tracking_queue
       SET status = 'queued'
     WHERE order_id = ${orderId}
       AND status = 'queued'
  `);
}

/**
 * Manuell forkasting: rejected → alle queued-rader flyttes til discarded.
 */
export async function rejectOrderTracking(orderId: string, rejectedBy: string, reason: string): Promise<void> {
  await db
    .update(orders)
    .set({ trackingGateStatus: "rejected", trackingApprovedBy: rejectedBy })
    .where(eq(orders.id, orderId));
  await db.execute(sql`
    INSERT INTO discarded_tracking_log (order_id, event_kind, payload, reason, rejected_by)
    SELECT order_id, event_kind, payload, ${reason}, ${rejectedBy}
      FROM pending_tracking_queue
     WHERE order_id = ${orderId}
       AND status = 'queued'
  `);
  await db.execute(sql`
    UPDATE pending_tracking_queue SET status = 'discarded'
     WHERE order_id = ${orderId} AND status = 'queued'
  `);
}

/**
 * Flush approved-køen. Kalles av tracking-flush-tick.
 */
export async function flushApprovedTracking(maxBatch = 50): Promise<{ fired: number; failed: number; discarded: number }> {
  const candidates = await db.execute(sql`
    SELECT q.id, q.order_id AS "orderId", q.event_kind AS "eventKind",
           q.payload, q.original_event_time AS "originalEventTime", q.attempt_count AS "attemptCount",
           o.front_id AS "frontId"
      FROM pending_tracking_queue q
      JOIN orders o ON o.id = q.order_id
     WHERE q.status = 'queued'
       AND o.tracking_gate_status = 'approved'
     ORDER BY q.created_at ASC
     LIMIT ${maxBatch}
  `);
  let fired = 0;
  let failed = 0;

  let discarded = 0;
  for (const raw of candidates.rows) {
    const row = raw as { id: string; orderId: string; eventKind: string; payload: Record<string, unknown>; originalEventTime: Date; attemptCount: number; frontId: string | null };
    try {
      // Per-event dispatch til underliggende provider.
      // Task #1758-fix — dispatchToProvider returnerer "sent" eller
      // "channel_disabled". Disabled-events må markeres som *discarded*
      // (IKKE fired) og må ikke sette orders.trackingFiredAt — ellers
      // får vi feilaktig audit-tilstand der forkastede events ser ut
      // som om de ble fyrt.
      const result = await dispatchToProvider(row.eventKind, row.payload, row.originalEventTime, row.orderId, row.frontId);
      if (result.outcome === "channel_disabled") {
        await db
          .update(pendingTrackingQueue)
          .set({ status: "discarded", lastError: "channel_disabled" })
          .where(eq(pendingTrackingQueue.id, row.id));
        discarded++;
        continue;
      }
      if (result.outcome === "provider_unsupported") {
        // Task #1758-fix — kanal har ingen provider-impl ennå (TikTok/GA4).
        // MÅ markeres som failed (ikke fired!) for korrekt audit-tilstand.
        await db
          .update(pendingTrackingQueue)
          .set({ status: "failed", lastError: "provider_unsupported" })
          .where(eq(pendingTrackingQueue.id, row.id));
        await db.insert(discardedTrackingLog).values({
          orderId: row.orderId,
          eventKind: row.eventKind as TrackingEventKind,
          payload: row.payload,
          reason: "provider_unsupported",
        });
        failed++;
        continue;
      }
      await db
        .update(pendingTrackingQueue)
        .set({ status: "fired", firedAt: new Date() })
        .where(eq(pendingTrackingQueue.id, row.id));
      await db
        .update(orders)
        .set({ trackingFiredAt: new Date() })
        .where(eq(orders.id, row.orderId));
      fired++;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const newCount = (row.attemptCount ?? 0) + 1;
      await db
        .update(pendingTrackingQueue)
        .set({
          attemptCount: newCount,
          lastError: errMsg,
          status: newCount >= 5 ? "failed" : "queued",
        })
        .where(eq(pendingTrackingQueue.id, row.id));
      failed++;
      logger.warn("TrackingDispatcher", `flush ${row.eventKind} failed`, {
        orderId: row.orderId,
        error: errMsg,
      });
    }
  }

  return { fired, failed, discarded };
}

async function dispatchToProvider(
  eventKind: string,
  payload: Record<string, unknown>,
  _originalEventTime: Date,
  orderId: string,
  _frontId?: string | null,
): Promise<{ outcome: "sent" | "channel_disabled" | "provider_unsupported" }> {
  // Task #1758-fix — flushApprovedTracking opererer kun på events som
  // allerede har bestått gate-sjekken (status='approved'). Vi re-evaluerer
  // ikke firewall-flagg her. Hvis kanalen ikke har provider-implementasjon
  // (TikTok/GA4 ennå) MÅ vi returnere provider_unsupported så kalleren
  // markerer raden som failed (ikke fired) — ellers får vi falskt-positiv
  // audit-tilstand der "fired" ikke betyr levert.
  if (eventKind === "purchase_capi" || eventKind === "purchase_pixel") {
    const fbModule = await import("../facebook");
    await fbModule.sendAndLogFacebookEvent(payload as never, { orderId, isDelayed: true });
    return { outcome: "sent" };
  }
  if (eventKind === "purchase_gads" || eventKind === "google_ec") {
    const { uploadEnhancedConversion } = await import("../google-ads");
    const result = await uploadEnhancedConversion(payload as never);
    if (!result.success) {
      throw new Error(result.error || "google_ec_failed");
    }
    return { outcome: "sent" };
  }
  // TikTok CAPI / GA4 har ingen provider-impl ennå — eksplisitt unsupported.
  return { outcome: "provider_unsupported" };
}

/**
 * Helper: sett gate-status basert på fraud-score-bånd. Brukes av
 * CheckoutPipeline rett før ordre-skriv. Task #1758: tar nå med
 * konfigurerbare terskler — pipeline henter snapshot via
 * `getFraudThresholds()` (server/services/fraud-policy.ts) og sender
 * dem inn så hele pipeline-kjøringen bruker samme verdier.
 */
export interface ResolvedThresholds {
  reviewBandMin?: number;
  finalBlockScore?: number;
  // Task #1758-fix — runde 4/5 introduserte tracking-spesifikke gate-terskler
  // (gateApprovedMax / gatePendingReviewMax). Vi støtter begge navnesett:
  // hvis gate-kekene er satt brukes de, ellers fallback til
  // reviewBandMin / finalBlockScore som tidligere.
  gateApprovedMax?: number;
  gatePendingReviewMax?: number;
}

const DEFAULT_THRESHOLDS: ResolvedThresholds = {
  reviewBandMin: 61,
  finalBlockScore: 91,
  gateApprovedMax: 60,
  gatePendingReviewMax: 90,
};

export function gateStatusForScore(
  score: number,
  thresholds: ResolvedThresholds = DEFAULT_THRESHOLDS,
): TrackingGateStatus {
  // Foretrekk tracking-spesifikke gate-terskler hvis tilgjengelig.
  const approvedMax = thresholds.gateApprovedMax
    ?? (thresholds.reviewBandMin != null ? thresholds.reviewBandMin - 1 : 60);
  const reviewMax = thresholds.gatePendingReviewMax
    ?? (thresholds.finalBlockScore != null ? thresholds.finalBlockScore - 1 : 90);
  if (score > reviewMax) return "rejected";
  if (score > approvedMax) return "pending_review";
  return "approved";
}

/**
 * Async-variant som leser konfig fra system_settings.
 */
export async function gateStatusForScoreAsync(score: number): Promise<TrackingGateStatus> {
  const { getFraudThresholds } = await import("./fraud-policy");
  const t = await getFraudThresholds();
  return gateStatusForScore(score, t);
}
