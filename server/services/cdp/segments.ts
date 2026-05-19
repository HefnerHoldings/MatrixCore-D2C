// Task #2300 — Segment-evaluering for CDP MVP.
//
// Segment-definisjoner er JSONB-trær med boolean-kombinasjoner over
// trait-felter, computed-attributter og event-aggregater.
//
// Eksempel:
// {
//   "op": "and",
//   "filters": [
//     { "kind": "trait", "key": "primaryEmail", "op": "exists" },
//     { "kind": "event", "eventName": "order_placed", "op": "count_gte",
//       "value": 3, "withinDays": 90 },
//     { "kind": "computed", "key": "rfmSegment", "op": "eq", "value": "champions" }
//   ]
// }
//
// Evalueringen oversetter treet til SQL-WHERE som kjører mot
// `unified_profiles` JOIN aggregat-subqueries fra `cdp_events`. Kjøres
// både ved live-count (admin-builder) og av cron (materialiser
// memberships).
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db";
import {
  cdpSegments,
  cdpSegmentMemberships,
  unifiedProfiles,
  type CdpSegment,
} from "@shared/schema";
import { z } from "zod";
import { logger } from "../../logger";
import { runRealtimeDelta } from "./reverse-etl";

// ---------------------------------------------------------------------
// Definisjons-schema (validert på write).
// ---------------------------------------------------------------------
const traitFilter = z.object({
  kind: z.literal("trait"),
  key: z.string().min(1),
  op: z.enum(["exists", "missing", "eq", "neq", "contains"]),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

const computedFilter = z.object({
  kind: z.literal("computed"),
  key: z.string().min(1),
  op: z.enum(["eq", "neq", "gte", "lte", "exists"]),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

// Event-property-predikat: filtrer på en JSONB-nøkkel inni `properties`-blob,
// f.eks. `properties.product_id = 'sku-123'` eller `properties.price >= 199`.
// Brukes for å smalne "har gjort X med Y" i segment-bygger.
const eventPropertyPredicate = z.object({
  key: z.string().min(1),
  op: z.enum(["eq", "neq", "gte", "lte", "contains", "exists"]),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

const eventFilter = z.object({
  kind: z.literal("event"),
  eventName: z.string().min(1),
  op: z.enum(["performed", "not_performed", "count_gte", "count_lte"]),
  value: z.number().int().nonnegative().optional(),
  withinDays: z.number().int().positive().max(3650).optional(),
  properties: z.array(eventPropertyPredicate).max(8).optional(),
});

// Task #2761 — Prediction-filter. Filtrer profiler basert på en
// CDP-prediksjon (churn, clv, next_purchase, ...). `value` er den rå
// score-en lagret i `cdp_predictions.score` (probability-modeller bruker
// 0..10000 = 0..100 %; clv/next_purchase bruker kroner/dager direkte).
const predictionFilter = z.object({
  kind: z.literal("prediction"),
  model: z.enum(["churn", "clv", "next_purchase", "best_channel", "best_send_time"]),
  op: z.enum(["gte", "lte", "eq", "neq", "exists"]),
  value: z.union([z.string(), z.number()]).optional(),
});

const filter = z.union([traitFilter, computedFilter, eventFilter, predictionFilter]);

export const segmentDefinitionSchema: z.ZodType<SegmentDefinition> = z.lazy(() =>
  z.object({
    op: z.enum(["and", "or"]).default("and"),
    filters: z.array(z.union([filter, segmentDefinitionSchema])).min(1),
  }),
);

export type TraitFilter = z.infer<typeof traitFilter>;
export type ComputedFilter = z.infer<typeof computedFilter>;
export type EventFilter = z.infer<typeof eventFilter>;
export type PredictionFilter = z.infer<typeof predictionFilter>;
export type LeafFilter = TraitFilter | ComputedFilter | EventFilter | PredictionFilter;
export interface SegmentDefinition {
  op: "and" | "or";
  filters: (LeafFilter | SegmentDefinition)[];
}

// ---------------------------------------------------------------------
// SQL-bygger.
// ---------------------------------------------------------------------
function isLeaf(node: LeafFilter | SegmentDefinition): node is LeafFilter {
  return (node as LeafFilter).kind !== undefined;
}

function buildLeaf(node: LeafFilter): SQL {
  if (node.kind === "trait") {
    const path = sql`${unifiedProfiles.traits} -> ${node.key}`;
    switch (node.op) {
      case "exists": return sql`(${path}) IS NOT NULL`;
      case "missing": return sql`(${path}) IS NULL`;
      case "eq": return sql`(${unifiedProfiles.traits} ->> ${node.key}) = ${String(node.value ?? "")}`;
      case "neq": return sql`(${unifiedProfiles.traits} ->> ${node.key}) IS DISTINCT FROM ${String(node.value ?? "")}`;
      case "contains": return sql`(${unifiedProfiles.traits} ->> ${node.key}) ILIKE ${`%${String(node.value ?? "")}%`}`;
    }
  }
  if (node.kind === "prediction") {
    const exists = sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model})`;
    if (node.op === "exists") return exists;
    const num = Number(node.value ?? 0);
    const str = String(node.value ?? "");
    switch (node.op) {
      case "gte": return sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model} AND cp.score >= ${num})`;
      case "lte": return sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model} AND cp.score <= ${num})`;
      case "eq": {
        if (node.model === "best_channel" || node.model === "best_send_time") {
          return sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model} AND (cp.outcome ->> 'value') = ${str})`;
        }
        return sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model} AND cp.score = ${num})`;
      }
      case "neq": {
        if (node.model === "best_channel" || node.model === "best_send_time") {
          return sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model} AND (cp.outcome ->> 'value') IS DISTINCT FROM ${str})`;
        }
        return sql`EXISTS (SELECT 1 FROM cdp_predictions cp WHERE cp.profile_id = ${unifiedProfiles.id} AND cp.model = ${node.model} AND cp.score <> ${num})`;
      }
    }
  }
  if (node.kind === "computed") {
    // computed_attributes JSONB. eq/neq/gte/lte caster til text/number.
    switch (node.op) {
      case "exists": return sql`(${unifiedProfiles.computedAttributes} -> ${node.key}) IS NOT NULL`;
      case "eq": return sql`(${unifiedProfiles.computedAttributes} ->> ${node.key}) = ${String(node.value ?? "")}`;
      case "neq": return sql`(${unifiedProfiles.computedAttributes} ->> ${node.key}) IS DISTINCT FROM ${String(node.value ?? "")}`;
      case "gte": return sql`((${unifiedProfiles.computedAttributes} ->> ${node.key})::numeric) >= ${Number(node.value ?? 0)}`;
      case "lte": return sql`((${unifiedProfiles.computedAttributes} ->> ${node.key})::numeric) <= ${Number(node.value ?? 0)}`;
    }
  }
  // event-filter — subquery på cdp_events.
  const within = node.withinDays
    ? sql` AND e.occurred_at >= now() - (${node.withinDays} || ' days')::interval`
    : sql``;
  // Property-predikater på e.properties (JSONB). Hver predikat AND-es på.
  const propertyParts: SQL[] = [];
  for (const p of node.properties ?? []) {
    switch (p.op) {
      case "exists":
        propertyParts.push(sql`(e.properties -> ${p.key}) IS NOT NULL`);
        break;
      case "eq":
        propertyParts.push(sql`(e.properties ->> ${p.key}) = ${String(p.value ?? "")}`);
        break;
      case "neq":
        propertyParts.push(sql`(e.properties ->> ${p.key}) IS DISTINCT FROM ${String(p.value ?? "")}`);
        break;
      case "contains":
        propertyParts.push(sql`(e.properties ->> ${p.key}) ILIKE ${`%${String(p.value ?? "")}%`}`);
        break;
      case "gte":
        propertyParts.push(sql`((e.properties ->> ${p.key})::numeric) >= ${Number(p.value ?? 0)}`);
        break;
      case "lte":
        propertyParts.push(sql`((e.properties ->> ${p.key})::numeric) <= ${Number(p.value ?? 0)}`);
        break;
    }
  }
  const propertyFilter = propertyParts.length > 0
    ? sql` AND ${sql.join(propertyParts, sql` AND `)}`
    : sql``;
  const sub = sql`(
    SELECT COUNT(*) FROM cdp_events e
    WHERE e.profile_id = ${unifiedProfiles.id} AND e.event_name = ${node.eventName}${within}${propertyFilter}
  )`;
  switch (node.op) {
    case "performed": return sql`${sub} > 0`;
    case "not_performed": return sql`${sub} = 0`;
    case "count_gte": return sql`${sub} >= ${Number(node.value ?? 1)}`;
    case "count_lte": return sql`${sub} <= ${Number(node.value ?? 0)}`;
  }
}

function buildWhere(node: SegmentDefinition): SQL {
  const parts = node.filters.map((f) => isLeaf(f) ? buildLeaf(f) : sql`(${buildWhere(f)})`);
  const joiner = node.op === "or" ? sql` OR ` : sql` AND `;
  return sql.join(parts, joiner);
}

export function buildSegmentWhere(definition: SegmentDefinition): SQL {
  return sql`(${buildWhere(definition)}) AND ${unifiedProfiles.mergedIntoId} IS NULL`;
}

// ---------------------------------------------------------------------
// Live count + materialisering.
// ---------------------------------------------------------------------
export async function countSegmentMembers(definition: SegmentDefinition, tenantId?: string | null): Promise<number> {
  const where = buildSegmentWhere(definition);
  const tenantFilter = tenantId
    ? sql` AND ${unifiedProfiles.tenantId} = ${tenantId}`
    : sql``;
  const result = await db.execute<{ count: string }>(sql`
    SELECT COUNT(*)::text AS count FROM unified_profiles
    WHERE ${where}${tenantFilter}
  `);
  // drizzle-orm execute returnerer { rows } i node-postgres
  const rows = (result as unknown as { rows: { count: string }[] }).rows
    ?? (result as unknown as { count: string }[]);
  const first = Array.isArray(rows) ? rows[0] : (rows as { count: string });
  return Number(first?.count ?? 0);
}

export async function rebuildSegmentMembership(segmentId: string): Promise<{ count: number }> {
  const seg = await db
    .select()
    .from(cdpSegments)
    .where(sql`${cdpSegments.id} = ${segmentId}`)
    .limit(1);
  const row = seg[0];
  if (!row) return { count: 0 };
  let definition: SegmentDefinition;
  try {
    definition = segmentDefinitionSchema.parse(row.definition);
  } catch (err) {
    logger.warn("CDP", "Segment definition invalid", { segmentId, error: String(err) });
    return { count: 0 };
  }
  const where = buildSegmentWhere(definition);
  const tenantFilter = row.tenantId
    ? sql` AND ${unifiedProfiles.tenantId} = ${row.tenantId}`
    : sql``;

  // Task #2325 — beregn diff før nuke+rebuild slik at realtime-
  // destinasjoner får vite hvem som flyttet inn/ut. Vi tar et snapshot
  // av eksisterende members og av det nye match-settet, sammenligner,
  // og fyrer fire-and-forget mot reverse-ETL.
  const prevRows = await db.execute<{ profile_id: string }>(sql`
    SELECT profile_id FROM cdp_segment_memberships WHERE segment_id = ${segmentId}
  `);
  const nextRows = await db.execute<{ id: string }>(sql`
    SELECT id FROM unified_profiles WHERE ${where}${tenantFilter}
  `);
  const prevSet = new Set(
    ((prevRows as unknown as { rows?: { profile_id: string }[] }).rows
      ?? (prevRows as unknown as { profile_id: string }[]))
      .map((r) => r.profile_id),
  );
  const nextSet = new Set(
    ((nextRows as unknown as { rows?: { id: string }[] }).rows
      ?? (nextRows as unknown as { id: string }[]))
      .map((r) => r.id),
  );
  const addedProfileIds: string[] = [];
  const removedProfileIds: string[] = [];
  for (const id of nextSet) if (!prevSet.has(id)) addedProfileIds.push(id);
  for (const id of prevSet) if (!nextSet.has(id)) removedProfileIds.push(id);

  // Nuke + rebuild (lite volum i MVP — V2 vurderer diff).
  await db.execute(sql`DELETE FROM cdp_segment_memberships WHERE segment_id = ${segmentId}`);
  await db.execute(sql`
    INSERT INTO cdp_segment_memberships (segment_id, profile_id)
    SELECT ${segmentId}, id FROM unified_profiles WHERE ${where}${tenantFilter}
    ON CONFLICT DO NOTHING
  `);
  const count = await countSegmentMembers(definition, row.tenantId);
  await db.execute(sql`
    UPDATE cdp_segments
    SET member_count = ${count}, last_built_at = now(), updated_at = now()
    WHERE id = ${segmentId}
  `);

  if (addedProfileIds.length > 0 || removedProfileIds.length > 0) {
    // Fire-and-forget — realtime-pushen skal ikke blokkere segment-
    // recompute (eller velte den hvis adapter feiler).
    void runRealtimeDelta({ segmentId, addedProfileIds, removedProfileIds })
      .catch((err) => logger.warn("CDP", "realtime delta dispatch failed", {
        segmentId, error: String(err),
      }));
  }
  return { count };
}

export async function rebuildAllSegments(): Promise<{ rebuilt: number }> {
  const segs = await db
    .select({ id: cdpSegments.id })
    .from(cdpSegments)
    .where(sql`${cdpSegments.status} = 'active'`);
  let rebuilt = 0;
  for (const s of segs) {
    try {
      await rebuildSegmentMembership(s.id);
      rebuilt++;
    } catch (err) {
      logger.warn("CDP", "Segment rebuild failed", { segmentId: s.id, error: String(err) });
    }
  }
  return { rebuilt };
}

export async function listSegments(tenantId?: string | null): Promise<CdpSegment[]> {
  if (tenantId) {
    return db
      .select()
      .from(cdpSegments)
      .where(sql`${cdpSegments.tenantId} = ${tenantId}`)
      .orderBy(sql`${cdpSegments.updatedAt} DESC`);
  }
  return db.select().from(cdpSegments).orderBy(sql`${cdpSegments.updatedAt} DESC`);
}

export async function getSegment(id: string): Promise<CdpSegment | null> {
  const rows = await db.select().from(cdpSegments).where(sql`${cdpSegments.id} = ${id}`).limit(1);
  return rows[0] ?? null;
}

export async function listSegmentMembers(segmentId: string, opts: { limit?: number; offset?: number } = {}): Promise<string[]> {
  const limit = Math.min(opts.limit ?? 100, 1000);
  const rows = await db
    .select({ profileId: cdpSegmentMemberships.profileId })
    .from(cdpSegmentMemberships)
    .where(sql`${cdpSegmentMemberships.segmentId} = ${segmentId}`)
    .limit(limit)
    .offset(opts.offset ?? 0);
  return rows.map((r) => r.profileId);
}
