// Task #3014 — Per-destinasjon telemetri (events sent/dropped/feilet,
// p95-latens). 5-minutters buckets i `cdp_destination_metrics`.
import { sql } from "drizzle-orm";
import { db } from "../../db";

// Task #3034 — held_back/released/excluded for fraud-gate på conversion-relay.
export type ActivationOutcome =
  | "sent" | "consent" | "dedupe" | "fraud" | "failed"
  | "held_back" | "released" | "excluded";

export interface RecordInput {
  destinationId: string;
  tenantId: string | null;
  kind: ActivationOutcome;
  latencyMs: number;
}

function bucketStart(d: Date = new Date()): Date {
  const ms = 5 * 60_000;
  return new Date(Math.floor(d.getTime() / ms) * ms);
}

export async function recordDestinationActivation(input: RecordInput): Promise<void> {
  const bucket = bucketStart();
  const tenantId = input.tenantId ?? "__null__";
  const sent = input.kind === "sent" ? 1 : 0;
  const consent = input.kind === "consent" ? 1 : 0;
  const dedupe = input.kind === "dedupe" ? 1 : 0;
  const fraud = input.kind === "fraud" ? 1 : 0;
  const failed = input.kind === "failed" ? 1 : 0;
  const heldBack = input.kind === "held_back" ? 1 : 0;
  const released = input.kind === "released" ? 1 : 0;
  const excluded = input.kind === "excluded" ? 1 : 0;
  const latency = Math.max(0, Math.round(input.latencyMs));
  const hasLatency = input.kind === "sent" || input.kind === "failed" || input.kind === "released" || input.kind === "excluded" ? 1 : 0;
  await db.execute(sql`
    INSERT INTO cdp_destination_metrics (
      destination_id, tenant_id, bucket_start,
      events_sent, events_dropped_consent, events_dropped_dedupe,
      events_dropped_fraud, events_failed,
      events_held_back, events_released, events_excluded,
      latency_ms_sum, latency_ms_count, latency_ms_max, updated_at
    ) VALUES (
      ${input.destinationId}, ${tenantId}, ${bucket},
      ${sent}, ${consent}, ${dedupe}, ${fraud}, ${failed},
      ${heldBack}, ${released}, ${excluded},
      ${latency * hasLatency}, ${hasLatency}, ${latency * hasLatency}, now()
    )
    ON CONFLICT (destination_id, bucket_start) DO UPDATE SET
      events_sent = cdp_destination_metrics.events_sent + EXCLUDED.events_sent,
      events_dropped_consent = cdp_destination_metrics.events_dropped_consent + EXCLUDED.events_dropped_consent,
      events_dropped_dedupe = cdp_destination_metrics.events_dropped_dedupe + EXCLUDED.events_dropped_dedupe,
      events_dropped_fraud = cdp_destination_metrics.events_dropped_fraud + EXCLUDED.events_dropped_fraud,
      events_failed = cdp_destination_metrics.events_failed + EXCLUDED.events_failed,
      events_held_back = cdp_destination_metrics.events_held_back + EXCLUDED.events_held_back,
      events_released = cdp_destination_metrics.events_released + EXCLUDED.events_released,
      events_excluded = cdp_destination_metrics.events_excluded + EXCLUDED.events_excluded,
      latency_ms_sum = cdp_destination_metrics.latency_ms_sum + EXCLUDED.latency_ms_sum,
      latency_ms_count = cdp_destination_metrics.latency_ms_count + EXCLUDED.latency_ms_count,
      latency_ms_max = GREATEST(cdp_destination_metrics.latency_ms_max, EXCLUDED.latency_ms_max),
      updated_at = now()
  `);
}

// Task #3017 — per-customer aktiverings-historikk.
export interface CustomerActivationLogInput {
  tenantId: string | null;
  customerId: string;
  destinationId: string;
  destinationType: string;
  eventName: string;
  eventId: string;
  status: "sent" | "failed" | "dropped";
  reason: string | null;
  latencyMs: number;
}

export async function logCustomerActivation(input: CustomerActivationLogInput): Promise<void> {
  await db.execute(sql`
    INSERT INTO cdp_customer_activation_log (
      tenant_id, customer_id, destination_id, destination_type,
      event_name, event_id, status, reason, latency_ms, occurred_at
    ) VALUES (
      ${input.tenantId}, ${input.customerId}, ${input.destinationId}, ${input.destinationType},
      ${input.eventName}, ${input.eventId}, ${input.status}, ${input.reason},
      ${Math.max(0, Math.round(input.latencyMs))}, now()
    )
  `);
}

export interface CustomerActivationEntry {
  id: string;
  destinationId: string;
  destinationName: string;
  destinationType: string;
  eventName: string;
  eventId: string;
  status: "sent" | "failed" | "dropped";
  reason: string | null;
  latencyMs: number;
  occurredAt: string;
}

export interface CustomerActivationFilters {
  destinationId?: string | null;
  since?: Date | null;
  until?: Date | null;
  limitPerDestination?: number;
}

// Returnerer siste N events pr. destinasjon for én kunde, slått sammen
// og sortert nyest først. Bruker LATERAL JOIN slik at vi kan begrense
// pr. destinasjon (ellers kunne én "støyete" destinasjon spise hele
// kvota og skjule andre).
export async function getCustomerActivationLog(
  customerId: string,
  tenantId: string | null,
  filters: CustomerActivationFilters = {},
): Promise<CustomerActivationEntry[]> {
  const limit = Math.min(Math.max(filters.limitPerDestination ?? 50, 1), 200);
  const destinationId = filters.destinationId ?? null;
  const since = filters.since ?? null;
  const until = filters.until ?? null;
  const rows = (await db.execute<{
    id: string;
    destination_id: string;
    destination_type: string;
    name: string | null;
    event_name: string;
    event_id: string;
    status: string;
    reason: string | null;
    latency_ms: number;
    occurred_at: string;
  }>(sql`
    WITH dests AS (
      SELECT DISTINCT destination_id
        FROM cdp_customer_activation_log
       WHERE customer_id = ${customerId}
         AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId} OR tenant_id IS NULL)
         AND (${destinationId}::text IS NULL OR destination_id = ${destinationId})
         AND (${since}::timestamp IS NULL OR occurred_at >= ${since})
         AND (${until}::timestamp IS NULL OR occurred_at <= ${until})
    )
    SELECT l.id, l.destination_id, l.destination_type,
           d.name, l.event_name, l.event_id, l.status, l.reason,
           l.latency_ms, l.occurred_at
      FROM dests x
      LEFT JOIN cdp_destinations d ON d.id = x.destination_id
      CROSS JOIN LATERAL (
        SELECT id, destination_id, destination_type, event_name, event_id,
               status, reason, latency_ms, occurred_at
          FROM cdp_customer_activation_log
         WHERE customer_id = ${customerId}
           AND destination_id = x.destination_id
           AND (${since}::timestamp IS NULL OR occurred_at >= ${since})
           AND (${until}::timestamp IS NULL OR occurred_at <= ${until})
         ORDER BY occurred_at DESC
         LIMIT ${limit}
      ) l
     ORDER BY l.occurred_at DESC
  `)).rows ?? [];
  return rows.map((r) => ({
    id: r.id,
    destinationId: r.destination_id,
    destinationName: r.name ?? r.destination_type,
    destinationType: r.destination_type,
    eventName: r.event_name,
    eventId: r.event_id,
    status: r.status as "sent" | "failed" | "dropped",
    reason: r.reason,
    latencyMs: Number(r.latency_ms ?? 0),
    occurredAt: typeof r.occurred_at === "string" ? r.occurred_at : new Date(r.occurred_at).toISOString(),
  }));
}

export interface DestinationMetricsSummary {
  destinationId: string;
  destinationName: string;
  destinationType: string;
  windowMinutes: number;
  eventsSent: number;
  eventsDropped: number;
  eventsFailed: number;
  successRate: number;
  dropRate: number;
  p95LatencyMs: number;
  avgLatencyMs: number;
}

// Task #3036 — Watchdog-data: siste vellykkede levering, totalt volum og
// delivery_rate pr. destinasjon. Brukes både av scheduler-jobben (for
// silent/critical-deteksjon) og Tracking-konsollen (for å vise status pr.
// destinasjon). Vi leser fra `cdp_destination_metrics`-buckets:
//   - lastSuccessAt ≈ MAX(bucket_start) WHERE events_sent > 0
//     (5-min granularitet — godt nok for 6t-terskel)
//   - eventsTotal  = sent + alle drop-typer + failed
//   - deliveryRate = sent / total (1 hvis ingen trafikk)
export interface DestinationDeliveryHealth {
  destinationId: string;
  destinationName: string;
  destinationType: string;
  tenantId: string | null;
  windowMinutes: number;
  eventsSent: number;
  eventsDropped: number;
  eventsFailed: number;
  eventsTotal: number;
  deliveryRate: number;
  lastSuccessAt: string | null;
  hoursSinceLastSuccess: number | null;
}

export async function getDestinationDeliveryHealth(
  tenantId: string | null,
  windowMinutes = 24 * 60,
): Promise<DestinationDeliveryHealth[]> {
  const since = new Date(Date.now() - windowMinutes * 60_000);
  const rows = (await db.execute<{
    destination_id: string;
    name: string;
    type: string;
    tenant_id: string | null;
    sent: number; consent: number; dedupe: number; fraud: number; failed: number;
    last_success_at: string | null;
  }>(sql`
    SELECT d.id AS destination_id,
           d.name,
           d.type,
           d.tenant_id,
           COALESCE(SUM(m.events_sent), 0) AS sent,
           COALESCE(SUM(m.events_dropped_consent), 0) AS consent,
           COALESCE(SUM(m.events_dropped_dedupe), 0) AS dedupe,
           COALESCE(SUM(m.events_dropped_fraud), 0) AS fraud,
           COALESCE(SUM(m.events_failed), 0) AS failed,
           MAX(CASE WHEN m.events_sent > 0 THEN m.bucket_start END) AS last_success_at
      FROM cdp_destinations d
      LEFT JOIN cdp_destination_metrics m
        ON m.destination_id = d.id AND m.bucket_start >= ${since}
     WHERE d.status = 'active'
       AND (${tenantId}::text IS NULL OR d.tenant_id = ${tenantId})
     GROUP BY d.id, d.name, d.type, d.tenant_id
     ORDER BY d.name
  `)).rows ?? [];

  const now = Date.now();
  return rows.map((r) => {
    const sent = Number(r.sent);
    const dropped = Number(r.consent) + Number(r.dedupe) + Number(r.fraud);
    const failed = Number(r.failed);
    const total = sent + dropped + failed;
    const lastSuccessAtIso = r.last_success_at
      ? (typeof r.last_success_at === "string" ? r.last_success_at : new Date(r.last_success_at).toISOString())
      : null;
    const lastTs = lastSuccessAtIso ? Date.parse(lastSuccessAtIso) : NaN;
    const hoursSinceLastSuccess = Number.isFinite(lastTs)
      ? (now - lastTs) / 3_600_000
      : null;
    return {
      destinationId: r.destination_id,
      destinationName: r.name,
      destinationType: r.type,
      tenantId: r.tenant_id,
      windowMinutes,
      eventsSent: sent,
      eventsDropped: dropped,
      eventsFailed: failed,
      eventsTotal: total,
      deliveryRate: total === 0 ? 1 : sent / total,
      lastSuccessAt: lastSuccessAtIso,
      hoursSinceLastSuccess,
    };
  });
}

export async function getActivationTelemetry(
  tenantId: string | null,
  windowMinutes = 60,
): Promise<DestinationMetricsSummary[]> {
  const since = new Date(Date.now() - windowMinutes * 60_000);
  const rows = (await db.execute<{
    destination_id: string;
    name: string;
    type: string;
    sent: number; consent: number; dedupe: number; fraud: number; failed: number;
    latency_sum: number; latency_count: number; latency_max: number;
  }>(sql`
    SELECT m.destination_id,
           d.name,
           d.type,
           COALESCE(SUM(m.events_sent), 0) AS sent,
           COALESCE(SUM(m.events_dropped_consent), 0) AS consent,
           COALESCE(SUM(m.events_dropped_dedupe), 0) AS dedupe,
           COALESCE(SUM(m.events_dropped_fraud), 0) AS fraud,
           COALESCE(SUM(m.events_failed), 0) AS failed,
           COALESCE(SUM(m.latency_ms_sum), 0) AS latency_sum,
           COALESCE(SUM(m.latency_ms_count), 0) AS latency_count,
           COALESCE(MAX(m.latency_ms_max), 0) AS latency_max
      FROM cdp_destination_metrics m
      JOIN cdp_destinations d ON d.id = m.destination_id
     WHERE m.bucket_start >= ${since}
       AND (${tenantId}::text IS NULL OR d.tenant_id = ${tenantId})
     GROUP BY m.destination_id, d.name, d.type
     ORDER BY d.name
  `)).rows ?? [];

  return rows.map((r) => {
    const sent = Number(r.sent);
    const dropped = Number(r.consent) + Number(r.dedupe) + Number(r.fraud);
    const failed = Number(r.failed);
    const total = sent + dropped + failed;
    const count = Number(r.latency_count) || 1;
    return {
      destinationId: r.destination_id,
      destinationName: r.name,
      destinationType: r.type,
      windowMinutes,
      eventsSent: sent,
      eventsDropped: dropped,
      eventsFailed: failed,
      successRate: total === 0 ? 1 : sent / total,
      dropRate: total === 0 ? 0 : dropped / total,
      // p95 ≈ max innen 5-min-buckets (se kommentar i schema).
      p95LatencyMs: Number(r.latency_max),
      avgLatencyMs: Math.round(Number(r.latency_sum) / count),
    };
  });
}
