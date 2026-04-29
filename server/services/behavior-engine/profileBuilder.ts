// Task #301 — Builds en aggregert visitor-profil ut fra siste sesjons-
// metrikk. Skriver/oppdaterer behavioral_profiles. Brukes både fra
// scheduler og direkte i evaluateBehavioralRisk når profilen mangler.
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface ProfileSnapshot {
  id: string;
  tenantId: string;
  visitorId: string;
  sessionCount: number;
  orderCount: number;
  medianDwellMs: number | null;
  medianFlightMs: number | null;
  pasteRatio: number | null;
  correctionRatio: number | null;
  mouseLinearityMedian: number | null;
  manualLabel: string | null;
  lastCompositeScore: number | null;
}

export async function ensureBehavioralProfile(
  tenantId: string,
  visitorId: string,
): Promise<ProfileSnapshot> {
  const rows = await db.execute<{
    id: string;
    tenant_id: string;
    visitor_id: string;
    session_count: number | null;
    order_count: number | null;
    median_dwell_ms: number | null;
    median_flight_ms: number | null;
    paste_ratio: number | null;
    correction_ratio: number | null;
    mouse_linearity_median: number | null;
    manual_label: string | null;
    last_composite_score: number | null;
  }>(sql`
    INSERT INTO behavioral_profiles (tenant_id, visitor_id)
    VALUES (${tenantId}, ${visitorId})
    ON CONFLICT (tenant_id, visitor_id) DO UPDATE
      SET last_seen_at = NOW(),
          updated_at = NOW()
    RETURNING id, tenant_id, visitor_id, session_count, order_count,
              median_dwell_ms, median_flight_ms, paste_ratio, correction_ratio,
              mouse_linearity_median, manual_label, last_composite_score
  `);
  const r = rows.rows[0];
  if (!r) {
    throw new Error(`ensureBehavioralProfile: ingen rad returnert for ${tenantId}/${visitorId}`);
  }
  return {
    id: r.id,
    tenantId: r.tenant_id,
    visitorId: r.visitor_id,
    sessionCount: r.session_count ?? 0,
    orderCount: r.order_count ?? 0,
    medianDwellMs: r.median_dwell_ms,
    medianFlightMs: r.median_flight_ms,
    pasteRatio: r.paste_ratio,
    correctionRatio: r.correction_ratio,
    mouseLinearityMedian: r.mouse_linearity_median,
    manualLabel: r.manual_label,
    lastCompositeScore: r.last_composite_score,
  };
}

/**
 * Rebygger aggregat-feltene i behavioral_profiles ved å lese
 * behavioral_session_metrics for visitor. Idempotent.
 */
export async function rebuildProfileAggregates(
  tenantId: string,
  visitorId: string,
): Promise<void> {
  try {
    await db.execute(sql`
      UPDATE behavioral_profiles bp
        SET session_count = agg.cnt,
            median_dwell_ms = agg.dwell,
            median_flight_ms = agg.flight,
            paste_ratio = agg.paste,
            correction_ratio = agg.correction,
            mouse_linearity_median = agg.linearity,
            last_seen_at = COALESCE(agg.last_seen, bp.last_seen_at),
            updated_at = NOW()
        FROM (
          SELECT
            COUNT(*)::int AS cnt,
            (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY avg_dwell_time_ms))::int AS dwell,
            (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY avg_flight_time_ms))::int AS flight,
            (LEAST(100, ROUND(100.0 * SUM(paste_event_count) / NULLIF(SUM(event_count), 0))))::int AS paste,
            (LEAST(100, ROUND(100.0 * SUM(field_correction_count) / NULLIF(SUM(event_count), 0))))::int AS correction,
            (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY mouse_linearity_score))::int AS linearity,
            MAX(last_event_at) AS last_seen
          FROM behavioral_session_metrics
          WHERE tenant_id = ${tenantId} AND visitor_id = ${visitorId}
        ) agg
        WHERE bp.tenant_id = ${tenantId} AND bp.visitor_id = ${visitorId}
    `);
  } catch (err) {
    logger.error("BehaviorProfile", `rebuildProfileAggregates: ${errMsg(err)}`);
  }
}
