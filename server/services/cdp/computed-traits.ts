// Task #3014 — Computed Traits builder.
//
// Henter siste snapshot fra `traits_snapshot` og — hvis den mangler
// eller er over 24 t gammel — bygger en frisk versjon fra eksisterende
// tjenester (customers, customer_health, audience_segment_members,
// cdp_predictions). Skriver oppdatert snapshot tilbake (upsert).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  computedTraitsSchema,
  type ComputedTraits,
  type PreferredChannel,
} from "@shared/contracts/cdp-activation";

const TAG = "CDP/ComputedTraits";
const SNAPSHOT_TTL_MS = 24 * 60 * 60_000;

interface CustomerRow {
  id: string;
  tenant_id: string | null;
  clv: number | null;
  rfm_segment: string | null;
  last_order_at: Date | null;
  total_orders: number | null;
  preferred_channel: string | null;
  email: string | null;
  phone: string | null;
}

interface SnapshotRow {
  tenant_id: string;
  customer_id: string;
  profile_id: string | null;
  clv_predicted_ore: number;
  churn_risk: number;
  next_order_at: Date | null;
  preferred_channel: string | null;
  rfm_segment: string | null;
  segment_memberships: string[];
  audience_memberships: string[];
  extras: Record<string, unknown>;
  updated_at: Date;
}

export async function getComputedTraits(customerId: string): Promise<ComputedTraits | null> {
  // Prøv snapshot først.
  const snapshotResult = await db.execute<SnapshotRow>(sql`
    SELECT * FROM traits_snapshot WHERE customer_id = ${customerId} LIMIT 1
  `);
  const snap = ((snapshotResult as unknown as { rows: SnapshotRow[] }).rows ?? [])[0];

  if (snap && Date.now() - new Date(snap.updated_at).getTime() < SNAPSHOT_TTL_MS) {
    return toContract(snap);
  }

  const fresh = await buildTraitsFromSources(customerId);
  if (!fresh) return snap ? toContract(snap) : null;
  await upsertSnapshot(fresh);
  return fresh;
}

export async function refreshTraitsFor(customerId: string): Promise<ComputedTraits | null> {
  const fresh = await buildTraitsFromSources(customerId);
  if (!fresh) return null;
  await upsertSnapshot(fresh);
  return fresh;
}

async function buildTraitsFromSources(customerId: string): Promise<ComputedTraits | null> {
  const custResult = await db.execute<CustomerRow>(sql`
    SELECT c.id, c.tenant_id, c.clv, c.rfm_segment, c.last_order_at,
           c.total_orders, c.preferred_channel, c.email, c.phone
      FROM customers c WHERE c.id = ${customerId} LIMIT 1
  `);
  const cust = ((custResult as unknown as { rows: CustomerRow[] }).rows ?? [])[0];
  if (!cust) return null;

  // Profil-id via identity_links.
  const profileResult = await db.execute<{ profile_id: string | null }>(sql`
    SELECT up.id AS profile_id
      FROM unified_profiles up
     WHERE up.customer_id = ${customerId} AND up.merged_into_id IS NULL
     LIMIT 1
  `);
  const profileId = ((profileResult as unknown as { rows: Array<{ profile_id: string | null }> }).rows ?? [])[0]?.profile_id ?? null;

  // Churn-risk + next-order fra cdp_predictions.
  let churnRisk = 0;
  let nextOrderAt: Date | null = null;
  try {
    // cdp_predictions har én rad pr. (profile_id, model) med
    // `score` (heltall) og `outcome` jsonb. churn-modellen lagrer
    // score som 0–100 (bp/100), next-order lagrer dager i score eller
    // outcome.days alt etter writer.
    const preds = await db.execute<{ model: string; score: number; outcome: Record<string, unknown> }>(sql`
      SELECT model, score, outcome
        FROM cdp_predictions
       WHERE profile_id = ${profileId}
       ORDER BY computed_at DESC
       LIMIT 20
    `);
    const rows = (preds as unknown as { rows: Array<{ model: string; score: number; outcome: Record<string, unknown> }> }).rows ?? [];
    for (const r of rows) {
      if ((r.model === "churn_risk" || r.model === "churn") && churnRisk === 0) {
        churnRisk = Number(r.score) || 0;
      }
      if ((r.model === "next_order_days" || r.model === "next_order") && !nextOrderAt) {
        const days = Number(r.score ?? (r.outcome as { days?: number })?.days ?? 0) || 0;
        if (days > 0) nextOrderAt = new Date(Date.now() + days * 24 * 60 * 60_000);
      }
    }
  } catch (err) {
    logger.warn(TAG, "kunne ikke lese cdp_predictions", { error: String(err) });
  }

  // Segment-/audience-medlemskap.
  const segments = await loadSegmentMemberships(profileId);
  const audiences = await loadAudienceMemberships(customerId);

  const traits: ComputedTraits = computedTraitsSchema.parse({
    customerId: cust.id,
    tenantId: cust.tenant_id,
    profileId,
    clvPredictedOre: Math.max(0, Math.round(Number(cust.clv ?? 0))),
    churnRisk: Math.max(0, Math.min(1, churnRisk > 1 ? churnRisk / 100 : churnRisk)),
    nextOrderAt: nextOrderAt ? nextOrderAt.toISOString() : null,
    preferredChannel: derivePreferredChannel(cust.preferred_channel, cust.email, cust.phone),
    rfmSegment: cust.rfm_segment,
    segmentMemberships: segments,
    audienceMemberships: audiences,
    extras: { totalOrders: cust.total_orders ?? 0, lastOrderAt: cust.last_order_at?.toISOString() ?? null },
    updatedAt: new Date().toISOString(),
  });
  return traits;
}

function derivePreferredChannel(
  raw: string | null,
  email: string | null,
  phone: string | null,
): PreferredChannel {
  const r = (raw ?? "").toLowerCase();
  if (r === "email" || r === "sms" || r === "push") return r;
  if (email) return "email";
  if (phone) return "sms";
  return "none";
}

async function loadSegmentMemberships(profileId: string | null): Promise<string[]> {
  if (!profileId) return [];
  try {
    const rows = await db.execute<{ name: string }>(sql`
      SELECT s.name
        FROM cdp_segment_memberships m
        JOIN cdp_segments s ON s.id = m.segment_id
       WHERE m.profile_id = ${profileId}
       ORDER BY s.name
    `);
    return ((rows as unknown as { rows: Array<{ name: string }> }).rows ?? []).map((r) => r.name);
  } catch {
    return [];
  }
}

async function loadAudienceMemberships(customerId: string): Promise<string[]> {
  // Faller tilbake til tom liste hvis audience_segment_members ikke
  // finnes i denne installasjonen.
  try {
    const rows = await db.execute<{ name: string }>(sql`
      SELECT DISTINCT seg.name
        FROM audience_segment_members m
        JOIN audience_segments seg ON seg.id = m.segment_id
       WHERE m.customer_id = ${customerId}
       ORDER BY seg.name
    `);
    return ((rows as unknown as { rows: Array<{ name: string }> }).rows ?? []).map((r) => r.name);
  } catch {
    return [];
  }
}

async function upsertSnapshot(traits: ComputedTraits): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO traits_snapshot (
        tenant_id, customer_id, profile_id, clv_predicted_ore, churn_risk,
        next_order_at, preferred_channel, rfm_segment,
        segment_memberships, audience_memberships, extras, updated_at
      ) VALUES (
        ${traits.tenantId ?? "__null__"}, ${traits.customerId}, ${traits.profileId},
        ${traits.clvPredictedOre}, ${Math.round(traits.churnRisk * 100)},
        ${traits.nextOrderAt}, ${traits.preferredChannel}, ${traits.rfmSegment},
        ${JSON.stringify(traits.segmentMemberships)}::jsonb,
        ${JSON.stringify(traits.audienceMemberships)}::jsonb,
        ${JSON.stringify(traits.extras)}::jsonb, now()
      )
      ON CONFLICT (tenant_id, customer_id) DO UPDATE SET
        profile_id = EXCLUDED.profile_id,
        clv_predicted_ore = EXCLUDED.clv_predicted_ore,
        churn_risk = EXCLUDED.churn_risk,
        next_order_at = EXCLUDED.next_order_at,
        preferred_channel = EXCLUDED.preferred_channel,
        rfm_segment = EXCLUDED.rfm_segment,
        segment_memberships = EXCLUDED.segment_memberships,
        audience_memberships = EXCLUDED.audience_memberships,
        extras = EXCLUDED.extras,
        updated_at = now()
    `);
  } catch (err) {
    logger.warn(TAG, "upsert traits_snapshot feilet", { error: String(err) });
  }
}

function toContract(row: SnapshotRow): ComputedTraits {
  return computedTraitsSchema.parse({
    customerId: row.customer_id,
    tenantId: row.tenant_id === "__null__" ? null : row.tenant_id,
    profileId: row.profile_id,
    clvPredictedOre: Number(row.clv_predicted_ore ?? 0),
    churnRisk: Math.max(0, Math.min(1, Number(row.churn_risk ?? 0) / 100)),
    nextOrderAt: row.next_order_at ? new Date(row.next_order_at).toISOString() : null,
    preferredChannel: (row.preferred_channel as PreferredChannel) ?? "none",
    rfmSegment: row.rfm_segment,
    segmentMemberships: Array.isArray(row.segment_memberships) ? row.segment_memberships : [],
    audienceMemberships: Array.isArray(row.audience_memberships) ? row.audience_memberships : [],
    extras: (row.extras ?? {}) as Record<string, unknown>,
    updatedAt: new Date(row.updated_at).toISOString(),
  });
}
