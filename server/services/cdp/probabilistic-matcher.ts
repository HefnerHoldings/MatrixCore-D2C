// Task #2500 — Probabilistic identity-matcher.
//
// Ser etter overlappende signaler (IP, user-agent, fingerprint) mellom
// anonyme profiler (uten customer_id og uten primary_email/phone) og
// kjente profiler (med customer_id eller e-post/telefon) innenfor
// samme tenant. Beregner en score 0..1 og foreslår merge til admin-køen
// `cdp_identity_match_candidates` når score >= terskel.
//
// Score-modell (heuristisk, dokumentert):
//   - delt IP-adresse innen 14 dager:        +0.45
//   - delt user-agent innen 14 dager:        +0.20
//   - delt fingerprint innen 30 dager:       +0.55
//   - flere felles signaler bonus:           +0.05 pr ekstra signal-type
//
// Caps på 1.0. Resultatet rundes til basis-punkter og lagres som
// score_bp (0..10000). Standard terskel = 8000 (0.80).
//
// Kjøres nattlig av scheduler. Idempotent: ON CONFLICT (anonym, kjent)
// bumper kun score hvis ny er høyere, og lar status='pending' stå urørt.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

const TAG = "CDP/ProbMatch";
export const DEFAULT_THRESHOLD_BP = 8000;
const NULL_TENANT = "__null__";

// Lookback-vinduer.
const IP_UA_DAYS = 14;
const FINGERPRINT_DAYS = 30;
// Maks anonyme profiler vi prosesserer pr. kjøring (per tenant).
const ANON_BATCH = 500;

interface SignalRow {
  anon_profile_id: string;
  known_profile_id: string;
  tenant_id: string | null;
  ip_count: number;
  ua_count: number;
  fp_count: number;
  shared_ips: string[] | null;
  shared_uas: string[] | null;
  shared_fps: string[] | null;
  sample_event_ids: string[] | null;
}

export interface ProbabilisticMatchResult {
  scanned: number;
  candidatesCreated: number;
  candidatesUpdated: number;
  durationMs: number;
}

function computeScoreBp(row: SignalRow): number {
  let score = 0;
  let signalTypes = 0;
  if (row.ip_count > 0) { score += 0.45; signalTypes++; }
  if (row.ua_count > 0) { score += 0.20; signalTypes++; }
  if (row.fp_count > 0) { score += 0.55; signalTypes++; }
  if (signalTypes > 1) score += 0.05 * (signalTypes - 1);
  if (score > 1) score = 1;
  return Math.round(score * 10000);
}

/**
 * Hovedjobb. Kjør for én tenant (eller null = alle tenanter).
 * Returnerer aggregert telling.
 */
export async function runProbabilisticIdentityMatch(
  tenantId: string | null = null,
  options: { thresholdBp?: number } = {},
): Promise<ProbabilisticMatchResult> {
  const startedAt = Date.now();
  const threshold = options.thresholdBp ?? DEFAULT_THRESHOLD_BP;

  // Tenant-filter — vi opererer KUN innenfor én tenant pr. spørring for
  // å aldri risikere cross-tenant merge. Når null = vi kjører for alle
  // tenanter sekvensielt.
  let tenants: Array<string | null> = [];
  if (tenantId === null) {
    const r = await db.execute<{ tenant_id: string | null }>(sql`
      SELECT DISTINCT tenant_id FROM unified_profiles
      WHERE merged_into_id IS NULL
    `);
    const rows = (r as unknown as { rows: Array<{ tenant_id: string | null }> }).rows ?? [];
    tenants = rows.map((row) => row.tenant_id);
  } else {
    tenants = [tenantId];
  }

  let scanned = 0;
  let created = 0;
  let updated = 0;

  for (const t of tenants) {
    try {
      const result = await runForTenant(t, threshold, ANON_BATCH);
      scanned += result.scanned;
      created += result.candidatesCreated;
      updated += result.candidatesUpdated;
    } catch (err) {
      logger.warn(TAG, "tenant scan failed", {
        tenantId: t,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const durationMs = Date.now() - startedAt;
  logger.info(TAG, "scan complete", { scanned, created, updated, durationMs });
  return { scanned, candidatesCreated: created, candidatesUpdated: updated, durationMs };
}

async function runForTenant(
  tenantId: string | null,
  threshold: number,
  batchSize: number,
): Promise<ProbabilisticMatchResult> {
  const tenantClause = tenantId === null
    ? sql`up.tenant_id IS NULL`
    : sql`up.tenant_id = ${tenantId}`;
  const tenantClauseEvents = tenantId === null
    ? sql`e.tenant_id IS NULL`
    : sql`e.tenant_id = ${tenantId}`;

  // SQL: finn anonyme profiler (uten customer_id + uten e-post/telefon)
  // som har events siste IP_UA_DAYS dager. Slå opp signaler i
  // context-JSON og join mot kjente profiler som deler de signalene.
  const result = await db.execute<SignalRow>(sql`
    WITH anon_profiles AS (
      SELECT up.id AS profile_id, up.tenant_id
      FROM unified_profiles up
      WHERE ${tenantClause}
        AND up.merged_into_id IS NULL
        AND up.customer_id IS NULL
        AND up.primary_email IS NULL
        AND up.primary_phone IS NULL
        AND up.last_seen_at >= now() - interval '${sql.raw(String(IP_UA_DAYS))} days'
      ORDER BY up.last_seen_at DESC
      LIMIT ${batchSize}
    ),
    anon_signals AS (
      SELECT
        ap.profile_id,
        ap.tenant_id,
        e.context->>'ip'              AS ip,
        e.context->>'userAgent'       AS user_agent,
        e.context->>'fingerprint'     AS fingerprint,
        e.id                          AS event_id,
        e.occurred_at
      FROM anon_profiles ap
      JOIN cdp_events e ON e.profile_id = ap.profile_id
      WHERE e.occurred_at >= now() - interval '${sql.raw(String(FINGERPRINT_DAYS))} days'
    ),
    known_signals AS (
      SELECT
        up.id AS profile_id,
        e.context->>'ip'          AS ip,
        e.context->>'userAgent'   AS user_agent,
        e.context->>'fingerprint' AS fingerprint
      FROM unified_profiles up
      JOIN cdp_events e ON e.profile_id = up.id
      WHERE ${tenantClause}
        AND up.merged_into_id IS NULL
        AND (up.customer_id IS NOT NULL OR up.primary_email IS NOT NULL OR up.primary_phone IS NOT NULL)
        AND e.occurred_at >= now() - interval '${sql.raw(String(FINGERPRINT_DAYS))} days'
        AND ${tenantClauseEvents}
    ),
    matches AS (
      SELECT
        a.profile_id AS anon_profile_id,
        k.profile_id AS known_profile_id,
        a.tenant_id,
        a.ip, a.user_agent, a.fingerprint, a.event_id,
        CASE WHEN a.ip IS NOT NULL AND a.ip = k.ip
              AND a.occurred_at >= now() - interval '${sql.raw(String(IP_UA_DAYS))} days' THEN 1 ELSE 0 END AS ip_hit,
        CASE WHEN a.user_agent IS NOT NULL AND a.user_agent = k.user_agent
              AND a.occurred_at >= now() - interval '${sql.raw(String(IP_UA_DAYS))} days' THEN 1 ELSE 0 END AS ua_hit,
        CASE WHEN a.fingerprint IS NOT NULL AND a.fingerprint = k.fingerprint THEN 1 ELSE 0 END AS fp_hit
      FROM anon_signals a
      JOIN known_signals k ON
        (a.ip IS NOT NULL AND a.ip = k.ip)
        OR (a.user_agent IS NOT NULL AND a.user_agent = k.user_agent)
        OR (a.fingerprint IS NOT NULL AND a.fingerprint = k.fingerprint)
      WHERE a.profile_id <> k.profile_id
    )
    SELECT
      anon_profile_id,
      known_profile_id,
      MAX(tenant_id::text) AS tenant_id,
      SUM(ip_hit)::int AS ip_count,
      SUM(ua_hit)::int AS ua_count,
      SUM(fp_hit)::int AS fp_count,
      ARRAY_AGG(DISTINCT ip)         FILTER (WHERE ip_hit = 1)        AS shared_ips,
      ARRAY_AGG(DISTINCT user_agent) FILTER (WHERE ua_hit = 1)        AS shared_uas,
      ARRAY_AGG(DISTINCT fingerprint)FILTER (WHERE fp_hit = 1)        AS shared_fps,
      (ARRAY_AGG(event_id))[1:5]                                       AS sample_event_ids
    FROM matches
    GROUP BY anon_profile_id, known_profile_id
  `);

  const rows = (result as unknown as { rows: SignalRow[] }).rows ?? [];

  let created = 0;
  let updated = 0;
  for (const row of rows) {
    const scoreBp = computeScoreBp(row);
    if (scoreBp < threshold) continue;
    const signals = {
      ipMatches: row.ip_count,
      uaMatches: row.ua_count,
      fingerprintMatches: row.fp_count,
      sharedIps: (row.shared_ips ?? []).slice(0, 5),
      sharedUserAgents: (row.shared_uas ?? []).slice(0, 3),
      sharedFingerprints: (row.shared_fps ?? []).slice(0, 3),
      sampleEventIds: (row.sample_event_ids ?? []).slice(0, 5),
    };
    const tenantValue = row.tenant_id;
    const r = await db.execute<{ id: string; was_inserted: boolean }>(sql`
      INSERT INTO cdp_identity_match_candidates
        (tenant_id, anonymous_profile_id, known_profile_id, score_bp, signals, status)
      VALUES (${tenantValue}, ${row.anon_profile_id}, ${row.known_profile_id}, ${scoreBp},
              ${JSON.stringify(signals)}::jsonb, 'pending')
      ON CONFLICT (anonymous_profile_id, known_profile_id) DO UPDATE
        SET score_bp = GREATEST(cdp_identity_match_candidates.score_bp, EXCLUDED.score_bp),
            signals = EXCLUDED.signals
        WHERE cdp_identity_match_candidates.status = 'pending'
      RETURNING id, (xmax = 0) AS was_inserted
    `);
    const out = (r as unknown as { rows: Array<{ id: string; was_inserted: boolean }> }).rows ?? [];
    if (out[0]?.was_inserted) created++;
    else if (out[0]) updated++;
  }

  return {
    scanned: rows.length,
    candidatesCreated: created,
    candidatesUpdated: updated,
    durationMs: 0,
  };
}

/**
 * Marker en kandidat som behandlet etter merge/reject. Brukes av
 * admin-route etter `manualMergeProfiles` har fullført.
 */
export async function markCandidateStatus(
  candidateId: string,
  status: "approved" | "rejected" | "merged" | "expired",
  byUserId: string | null,
  note: string | null = null,
  mergeLogId: string | null = null,
): Promise<void> {
  await db.execute(sql`
    UPDATE cdp_identity_match_candidates
    SET status = ${status},
        reviewed_by_user_id = ${byUserId},
        reviewed_at = now(),
        review_note = COALESCE(${note}, review_note),
        merge_log_id = COALESCE(${mergeLogId}, merge_log_id)
    WHERE id = ${candidateId}
  `);
}

/**
 * Behold tenant-key-formen som identity-resolver bruker (sentinel for NULL).
 */
export function tenantKeyFor(tenantId: string | null | undefined): string {
  return tenantId && tenantId.length > 0 ? tenantId : NULL_TENANT;
}
