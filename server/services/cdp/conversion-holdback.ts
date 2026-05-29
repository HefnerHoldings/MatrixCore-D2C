// Task #3034 — Fraud-gate på konverterings-relay.
//
// Sentral logikk for å avgjøre om en purchase/subscription_started event
// skal HOLDES TILBAKE før den når ad-/CRM-destinasjonene, og hvordan en
// tilbakeholdt event senere kan SLIPPES (release) eller AVVISES, eller
// hvordan en allerede sluppet purchase kan EKSKLUDERES via et negativt
// signal hvis det viser seg i ettertid å være svindel (chargeback,
// inkasso-handoff, bekreftet cluster-match).
//
// Designvalg:
//   - Vi gate'r KUN purchase/subscription_started — andre events
//     (page_view, add_to_cart, …) trenger ikke fraud-vurdering fordi de
//     ikke er konverteringer.
//   - Vi gjenbruker SAMME event_id for hold-back-rad, release-republish OG
//     purchase_excluded. Dedupe-indeksen i cdp_destination_syncs blokkerer
//     da release fra dobbel-sending. For exclude bruker vi en SUFFIKS
//     (`${eventId}:excluded`) på det negative signalet slik at det IKKE
//     dedupes mot original-purchase.
//   - For faktura: ordrer med paymentMethod='invoice' og paymentStatus !==
//     'paid' publiseres som `lead` umiddelbart (gir Meta/TikTok et
//     engasjements-signal), og selve purchase holdes som `invoice_pending`
//     til markInvoicePaid trigger release.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { getFraudThresholds } from "../fraud-policy";
import { customerEventBus } from "./customer-event-bus";
import { publishCustomerEvent } from "./customer-event-bus";
import type { CustomerEvent } from "@shared/contracts/cdp-activation";

const TAG = "CDP/ConversionHoldback";

export type HoldbackReason =
  | "fraud_score"
  | "invoice_pending"
  | "manual_review"
  | "fraud_cluster"
  | "chargeback"
  | "inkasso_handoff";

export type PendingStatus = "pending" | "released" | "rejected" | "excluded" | "invoice_pending";

interface OrderSnapshot {
  id: string;
  tenant_id: string | null;
  front_id: string | null;
  customer_id: string | null;
  composite_fraud_score: number | null;
  payment_method: string | null;
  payment_status: string | null;
}

/**
 * Avgjør om en sanntids-purchase skal holdes tilbake fra relay.
 *
 * Returnerer null hvis eventet skal slippe gjennom som vanlig, eller en
 * beslutning med `reason` + `holdAs` (= status å lagre i pending-tabellen).
 *
 * Faktura-policy (paymentMethod='invoice' && paymentStatus !== 'paid'):
 *   purchase → hold som `invoice_pending`, send `lead` umiddelbart i stedet.
 * Fraud-score (composite_fraud_score >= reviewBandMin):
 *   purchase → hold som `pending`, ingen lead-fallback.
 */
export async function shouldHoldBackConversion(
  event: CustomerEvent,
): Promise<{ reason: HoldbackReason; holdAs: PendingStatus; fraudScore: number | null; order: OrderSnapshot | null } | null> {
  if (event.eventName !== "purchase" && event.eventName !== "subscription_started") return null;
  const orderId = typeof event.payload?.orderId === "string" ? event.payload.orderId : null;
  if (!orderId) return null;

  const order = await fetchOrderSnapshot(orderId);
  if (!order) return null;

  // Faktura-policy går FØRST — selv en lav-risiko faktura skal vente
  // til penger er på konto før vi rapporterer purchase til ads.
  if ((order.payment_method ?? "").toLowerCase() === "invoice"
      && order.payment_status !== "paid"
      && order.payment_status !== "captured") {
    return { reason: "invoice_pending", holdAs: "invoice_pending", fraudScore: order.composite_fraud_score, order };
  }

  const score = order.composite_fraud_score ?? null;
  if (score != null) {
    const thresholds = await getFraudThresholds();
    if (score >= thresholds.reviewBandMin) {
      return { reason: "fraud_score", holdAs: "pending", fraudScore: score, order };
    }
  }
  return null;
}

async function fetchOrderSnapshot(orderId: string): Promise<OrderSnapshot | null> {
  const rows = (await db.execute<OrderSnapshot>(sql`
    SELECT id, tenant_id, front_id, customer_id,
           composite_fraud_score, payment_method, payment_status
      FROM orders WHERE id = ${orderId} LIMIT 1
  `)).rows ?? [];
  return rows[0] ?? null;
}

/**
 * Insert/upsert hold-back-rad. Idempotent på event_id (unique-indeks).
 * Returnerer true hvis raden ble nyopprettet (en eksisterende rad er enten
 * fra et duplikat-relay-forsøk eller en re-trigger fra annet sted og skal
 * ikke overskrives).
 */
export async function holdBackConversion(
  event: CustomerEvent,
  decision: NonNullable<Awaited<ReturnType<typeof shouldHoldBackConversion>>>,
): Promise<{ created: boolean; pendingId: string | null }> {
  const order = decision.order;
  const result = await db.execute<{ id: string; status: string }>(sql`
    INSERT INTO cdp_pending_conversions (
      tenant_id, front_id, order_id, customer_id,
      event_id, event_name, event_payload, fraud_score, reason, status
    ) VALUES (
      ${order?.tenant_id ?? event.tenantId ?? null},
      ${order?.front_id ?? event.frontId ?? null},
      ${order?.id ?? null},
      ${order?.customer_id ?? event.customerId ?? null},
      ${event.eventId},
      ${event.eventName},
      ${JSON.stringify(event)}::jsonb,
      ${decision.fraudScore},
      ${decision.reason},
      ${decision.holdAs}
    )
    ON CONFLICT (event_id) DO NOTHING
    RETURNING id, status
  `);
  const rows = (result as unknown as { rows: Array<{ id: string; status: string }> }).rows ?? [];
  return { created: rows.length > 0, pendingId: rows[0]?.id ?? null };
}

/**
 * Publiser `lead`-fallback for ordre som holdes på faktura-policy. Bruker
 * en distinct eventId (`lead:${orderId}`) slik at den ikke kolliderer med
 * den senere purchase når faktura betales.
 */
export async function publishInvoiceLeadFallback(event: CustomerEvent, orderId: string): Promise<void> {
  try {
    await publishCustomerEvent({
      tenantId: event.tenantId,
      frontId: event.frontId,
      customerId: event.customerId,
      anonymousId: event.anonymousId,
      email: typeof event.payload?.email === "string" ? event.payload.email : null,
      phone: typeof event.payload?.phone === "string" ? event.payload.phone : null,
      eventName: "lead",
      eventId: `lead:${orderId}`,
      payload: { ...event.payload, leadSource: "invoice_holdback" },
      consent: event.consent,
    });
  } catch (err) {
    logger.warn(TAG, "lead-fallback publish feilet", { orderId, error: String(err) });
  }
}

export interface PendingListItem {
  id: string;
  tenantId: string | null;
  frontId: string | null;
  orderId: string | null;
  customerId: string | null;
  eventId: string;
  eventName: string;
  fraudScore: number | null;
  reason: string;
  status: string;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
}

export async function listPendingConversions(
  tenantId: string | null,
  status: PendingStatus | "all" = "pending",
  limit = 200,
): Promise<PendingListItem[]> {
  const cappedLimit = Math.min(Math.max(limit, 1), 500);
  const rows = (await db.execute<{
    id: string; tenant_id: string | null; front_id: string | null;
    order_id: string | null; customer_id: string | null;
    event_id: string; event_name: string; fraud_score: number | null;
    reason: string; status: string; created_at: string;
    decided_at: string | null; decided_by: string | null; decision_note: string | null;
  }>(sql`
    SELECT id, tenant_id, front_id, order_id, customer_id,
           event_id, event_name, fraud_score, reason, status, created_at,
           decided_at, decided_by, decision_note
      FROM cdp_pending_conversions
     WHERE (${tenantId}::text IS NULL OR tenant_id = ${tenantId} OR tenant_id IS NULL)
       AND (${status === "all" ? null : status}::text IS NULL OR status = ${status === "all" ? null : status})
     ORDER BY created_at DESC
     LIMIT ${cappedLimit}
  `)).rows ?? [];
  return rows.map((r) => ({
    id: r.id, tenantId: r.tenant_id, frontId: r.front_id,
    orderId: r.order_id, customerId: r.customer_id,
    eventId: r.event_id, eventName: r.event_name, fraudScore: r.fraud_score,
    reason: r.reason, status: r.status,
    createdAt: typeof r.created_at === "string" ? r.created_at : new Date(r.created_at).toISOString(),
    decidedAt: r.decided_at ? (typeof r.decided_at === "string" ? r.decided_at : new Date(r.decided_at).toISOString()) : null,
    decidedBy: r.decided_by, decisionNote: r.decision_note,
  }));
}

export interface DecisionResult {
  ok: boolean;
  status?: PendingStatus;
  error?: string;
}

/**
 * Slipp en hold-back gjennom. Setter status=released, re-emit event på
 * customer-event-bus. Relay vil prosessere det som vanlig (dedupe på
 * realtime_event_id forhindrer dobbel-send hvis raden ble feilaktig
 * released to ganger).
 */
export async function releasePendingConversion(
  pendingId: string,
  decidedBy: string,
  note?: string | null,
): Promise<DecisionResult> {
  const row = await fetchPending(pendingId);
  if (!row) return { ok: false, error: "not_found" };
  if (row.status !== "pending" && row.status !== "invoice_pending") {
    return { ok: false, error: `cannot_release_${row.status}` };
  }
  await db.execute(sql`
    UPDATE cdp_pending_conversions
       SET status = 'released', decided_by = ${decidedBy},
           decided_at = now(), decision_note = ${note ?? null}
     WHERE id = ${pendingId}
  `);
  try {
    const ev = row.event_payload as CustomerEvent;
    // emit() gjør lokal fan-out + transport-publish slik at relay picker
    // den opp på alle prosess-noder. Dedupe-indeksen i
    // cdp_destination_syncs (samme event_id) sørger for idempotens.
    await customerEventBus.emit(ev);
  } catch (err) {
    logger.warn(TAG, "republish ved release feilet", { pendingId, error: String(err) });
  }
  return { ok: true, status: "released" };
}

export async function rejectPendingConversion(
  pendingId: string,
  decidedBy: string,
  note?: string | null,
): Promise<DecisionResult> {
  const row = await fetchPending(pendingId);
  if (!row) return { ok: false, error: "not_found" };
  if (row.status !== "pending" && row.status !== "invoice_pending") {
    return { ok: false, error: `cannot_reject_${row.status}` };
  }
  await db.execute(sql`
    UPDATE cdp_pending_conversions
       SET status = 'rejected', decided_by = ${decidedBy},
           decided_at = now(), decision_note = ${note ?? null}
     WHERE id = ${pendingId}
  `);
  return { ok: true, status: "rejected" };
}

/**
 * Eksklusjons-trigger fra webhook/inkasso/cluster. Hvis kjøpet fortsatt er
 * pending — bare flipp status til rejected (ingen tilbaketrekking trengs
 * fordi vi aldri rapporterte). Hvis kjøpet er released/excluded fra før:
 * publish `purchase_excluded` med suffikset eventId for å trigge negativt
 * signal til alle destinasjoner.
 */
export async function excludeConversionForOrder(
  orderId: string,
  reason: HoldbackReason,
  decidedBy: string,
  note?: string | null,
): Promise<{ excluded: number; rejected: number }> {
  const rows = (await db.execute<{
    id: string; status: string; event_id: string; event_name: string;
    event_payload: Record<string, unknown>; tenant_id: string | null; front_id: string | null;
    customer_id: string | null;
  }>(sql`
    SELECT id, status, event_id, event_name, event_payload, tenant_id, front_id, customer_id
      FROM cdp_pending_conversions
     WHERE order_id = ${orderId}
       AND event_name IN ('purchase', 'subscription_started')
  `)).rows ?? [];

  let excluded = 0;
  let rejected = 0;

  // Hvis vi ikke har en pending-rad — det betyr at relayen slapp purchase
  // direkte gjennom (lav fraud-score, kort tid siden ordre). Da må vi
  // syntetisere en rad for å holde audit-spor og trigge exclude.
  if (rows.length === 0) {
    const orderEvent = await buildSyntheticEventForOrder(orderId);
    if (!orderEvent) return { excluded: 0, rejected: 0 };
    await emitPurchaseExcluded(orderEvent, reason);
    await db.execute(sql`
      INSERT INTO cdp_pending_conversions (
        tenant_id, front_id, order_id, customer_id,
        event_id, event_name, event_payload, reason, status,
        decided_by, decided_at, decision_note
      ) VALUES (
        ${orderEvent.tenantId ?? null}, ${orderEvent.frontId ?? null}, ${orderId},
        ${orderEvent.customerId ?? null},
        ${orderEvent.eventId}, ${orderEvent.eventName},
        ${JSON.stringify(orderEvent)}::jsonb,
        ${reason}, 'excluded', ${decidedBy}, now(), ${note ?? null}
      )
      ON CONFLICT (event_id) DO UPDATE
         SET status = 'excluded', reason = EXCLUDED.reason,
             decided_by = EXCLUDED.decided_by, decided_at = now(),
             decision_note = EXCLUDED.decision_note
    `);
    return { excluded: 1, rejected: 0 };
  }

  for (const r of rows) {
    if (r.status === "released") {
      await emitPurchaseExcluded(r.event_payload as CustomerEvent, reason);
      await db.execute(sql`
        UPDATE cdp_pending_conversions
           SET status = 'excluded', decided_by = ${decidedBy},
               decided_at = now(), decision_note = ${note ?? null},
               reason = ${reason}
         WHERE id = ${r.id}
      `);
      excluded++;
    } else if (r.status === "pending" || r.status === "invoice_pending") {
      await db.execute(sql`
        UPDATE cdp_pending_conversions
           SET status = 'rejected', decided_by = ${decidedBy},
               decided_at = now(), decision_note = ${note ?? null},
               reason = ${reason}
         WHERE id = ${r.id}
      `);
      rejected++;
    }
  }
  return { excluded, rejected };
}

async function buildSyntheticEventForOrder(orderId: string): Promise<CustomerEvent | null> {
  const order = await fetchOrderSnapshot(orderId);
  if (!order) return null;
  return {
    tenantId: order.tenant_id,
    frontId: order.front_id,
    customerId: order.customer_id,
    anonymousId: null,
    profileId: null,
    eventName: "purchase",
    eventId: `purchase:${orderId}`,
    payload: { orderId },
    consent: { marketing: true, tracking: true, personalization: false },
    occurredAt: new Date().toISOString(),
  } as unknown as CustomerEvent;
}

async function emitPurchaseExcluded(originalEvent: CustomerEvent, reason: HoldbackReason): Promise<void> {
  const orderId = typeof originalEvent.payload?.orderId === "string" ? originalEvent.payload.orderId : null;
  try {
    await publishCustomerEvent({
      tenantId: originalEvent.tenantId,
      frontId: originalEvent.frontId,
      customerId: originalEvent.customerId,
      anonymousId: originalEvent.anonymousId,
      eventName: "purchase_excluded",
      // Suffiks for å unngå dedupe mot original-purchase.
      eventId: `${originalEvent.eventId}:excluded`,
      payload: {
        ...originalEvent.payload,
        originalEventId: originalEvent.eventId,
        reason,
        orderId,
      },
      // purchase_excluded krever ingen consent — se contracts/cdp-activation.ts
      consent: { marketing: true, tracking: true },
    });
  } catch (err) {
    logger.warn(TAG, "publish purchase_excluded feilet", { eventId: originalEvent.eventId, error: String(err) });
  }
}

async function fetchPending(pendingId: string): Promise<{
  id: string; status: string; event_payload: Record<string, unknown>;
} | null> {
  const rows = (await db.execute<{
    id: string; status: string; event_payload: Record<string, unknown>;
  }>(sql`
    SELECT id, status, event_payload FROM cdp_pending_conversions
     WHERE id = ${pendingId} LIMIT 1
  `)).rows ?? [];
  return rows[0] ?? null;
}

/**
 * Faktura-paid trigger fra invoice-lifecycle. Slipper alle invoice_pending
 * hold-backs for gitt ordre.
 */
export async function releaseInvoicePendingForOrder(orderId: string): Promise<number> {
  const rows = (await db.execute<{ id: string }>(sql`
    SELECT id FROM cdp_pending_conversions
     WHERE order_id = ${orderId} AND status = 'invoice_pending'
  `)).rows ?? [];
  let released = 0;
  for (const r of rows) {
    const res = await releasePendingConversion(r.id, "system:invoice_paid", "automatisk slipp ved markInvoicePaid");
    if (res.ok) released++;
  }
  return released;
}

export interface HoldbackTelemetrySummary {
  windowMinutes: number;
  heldBack: number;
  released: number;
  excluded: number;
  rejected: number;
  pendingNow: number;
  invoicePendingNow: number;
}

export interface HoldbackTelemetryDayPoint {
  date: string; // YYYY-MM-DD
  heldBack: number;
  released: number;
  excluded: number;
}

export interface HoldbackTelemetryWithTrend extends HoldbackTelemetrySummary {
  trend: HoldbackTelemetryDayPoint[];
}

export async function getHoldbackTelemetryWithTrend(
  tenantId: string | null,
  days = 14,
  windowMinutes = 60 * 24,
): Promise<HoldbackTelemetryWithTrend> {
  const summary = await getHoldbackTelemetry(tenantId, windowMinutes);
  const since = new Date(Date.now() - days * 24 * 60 * 60_000);
  const trendRows = (await db.execute<{
    day: string; status: string; total: number;
  }>(sql`
    SELECT DATE(created_at AT TIME ZONE 'UTC') AS day, status, COUNT(*)::int AS total
      FROM cdp_pending_conversions
     WHERE created_at >= ${since}
       AND status IN ('pending', 'invoice_pending', 'released', 'excluded')
       AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId} OR tenant_id IS NULL)
     GROUP BY day, status
     ORDER BY day ASC
  `)).rows ?? [];

  // Build a map: date -> { heldBack, released, excluded }
  const map = new Map<string, HoldbackTelemetryDayPoint>();
  for (const r of trendRows) {
    const key = String(r.day).slice(0, 10);
    if (!map.has(key)) map.set(key, { date: key, heldBack: 0, released: 0, excluded: 0 });
    const pt = map.get(key)!;
    const n = Number(r.total);
    if (r.status === "pending" || r.status === "invoice_pending") pt.heldBack += n;
    else if (r.status === "released") pt.released += n;
    else if (r.status === "excluded") pt.excluded += n;
  }

  // Fill in all days in range (some days may have no rows)
  const trend: HoldbackTelemetryDayPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60_000);
    const key = d.toISOString().slice(0, 10);
    trend.push(map.get(key) ?? { date: key, heldBack: 0, released: 0, excluded: 0 });
  }

  return { ...summary, trend };
}

export async function getHoldbackTelemetry(
  tenantId: string | null,
  windowMinutes = 60 * 24,
): Promise<HoldbackTelemetrySummary> {
  const since = new Date(Date.now() - windowMinutes * 60_000);
  const rows = (await db.execute<{
    status: string; total: number;
  }>(sql`
    SELECT status, COUNT(*)::int AS total
      FROM cdp_pending_conversions
     WHERE created_at >= ${since}
       AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId} OR tenant_id IS NULL)
     GROUP BY status
  `)).rows ?? [];
  const pendingNowRows = (await db.execute<{ status: string; total: number }>(sql`
    SELECT status, COUNT(*)::int AS total
      FROM cdp_pending_conversions
     WHERE status IN ('pending', 'invoice_pending')
       AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId} OR tenant_id IS NULL)
     GROUP BY status
  `)).rows ?? [];
  const m = new Map(rows.map((r) => [r.status, Number(r.total)]));
  const p = new Map(pendingNowRows.map((r) => [r.status, Number(r.total)]));
  return {
    windowMinutes,
    heldBack: (m.get("pending") ?? 0) + (m.get("invoice_pending") ?? 0)
            + (m.get("released") ?? 0) + (m.get("rejected") ?? 0) + (m.get("excluded") ?? 0),
    released: m.get("released") ?? 0,
    excluded: m.get("excluded") ?? 0,
    rejected: m.get("rejected") ?? 0,
    pendingNow: p.get("pending") ?? 0,
    invoicePendingNow: p.get("invoice_pending") ?? 0,
  };
}
