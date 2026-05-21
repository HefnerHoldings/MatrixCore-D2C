// Task #3014 — Per-destinasjon telemetri (events sent/dropped/feilet,
// p95-latens). 5-minutters buckets i `cdp_destination_metrics`.
import { sql } from "drizzle-orm";
import { db } from "../../db";

export type ActivationOutcome = "sent" | "consent" | "dedupe" | "fraud" | "failed";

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
  const latency = Math.max(0, Math.round(input.latencyMs));
  const hasLatency = input.kind === "sent" || input.kind === "failed" ? 1 : 0;
  await db.execute(sql`
    INSERT INTO cdp_destination_metrics (
      destination_id, tenant_id, bucket_start,
      events_sent, events_dropped_consent, events_dropped_dedupe,
      events_dropped_fraud, events_failed,
      latency_ms_sum, latency_ms_count, latency_ms_max, updated_at
    ) VALUES (
      ${input.destinationId}, ${tenantId}, ${bucket},
      ${sent}, ${consent}, ${dedupe}, ${fraud}, ${failed},
      ${latency * hasLatency}, ${hasLatency}, ${latency * hasLatency}, now()
    )
    ON CONFLICT (destination_id, bucket_start) DO UPDATE SET
      events_sent = cdp_destination_metrics.events_sent + EXCLUDED.events_sent,
      events_dropped_consent = cdp_destination_metrics.events_dropped_consent + EXCLUDED.events_dropped_consent,
      events_dropped_dedupe = cdp_destination_metrics.events_dropped_dedupe + EXCLUDED.events_dropped_dedupe,
      events_dropped_fraud = cdp_destination_metrics.events_dropped_fraud + EXCLUDED.events_dropped_fraud,
      events_failed = cdp_destination_metrics.events_failed + EXCLUDED.events_failed,
      latency_ms_sum = cdp_destination_metrics.latency_ms_sum + EXCLUDED.latency_ms_sum,
      latency_ms_count = cdp_destination_metrics.latency_ms_count + EXCLUDED.latency_ms_count,
      latency_ms_max = GREATEST(cdp_destination_metrics.latency_ms_max, EXCLUDED.latency_ms_max),
      updated_at = now()
  `);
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
