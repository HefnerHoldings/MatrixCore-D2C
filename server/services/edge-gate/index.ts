// Task #2864 — MatrixCORE Edge-gate service.
//
// Sentral konfig + telemetri-helpers for edge-runtimen. Edge-noden
// snakker mot disse helperne (via `/api/internal/edge-gate/*`) for å
// hente sin per-domene konfig og rapportere metrikker/events tilbake.
//
// Cache-invalidering: når intern admin oppdaterer produkter/priser
// bumpes `storefront-list-cache`-bussen. Edge-noden subscriber til
// samme bus via `/api/internal/edge-gate/cache-version` slik at
// foran-cachen kastes uten å vente på TTL.

import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  edgeGateConfigs,
  edgeGateRouteRules,
  edgeGateMetrics5m,
  edgeGateEvents,
  type EdgeGateConfig,
  type EdgeGateRouteRule,
  type EdgeGateEventKind,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "EdgeGate";

export interface RouteRuleMatch {
  rule: EdgeGateRouteRule;
}

/**
 * Hent komplett konfig + sorterte regler for et domene. Brukes av
 * edge-runtimen ved oppstart og ved cache-version-bump.
 */
export async function getEdgeGateConfigByDomain(domain: string): Promise<
  { config: EdgeGateConfig; rules: EdgeGateRouteRule[] } | null
> {
  const normalized = domain.trim().toLowerCase();
  if (!normalized) return null;

  const [config] = await db
    .select()
    .from(edgeGateConfigs)
    .where(eq(edgeGateConfigs.domain, normalized))
    .limit(1);

  if (!config) return null;

  const rules = await db
    .select()
    .from(edgeGateRouteRules)
    .where(and(
      eq(edgeGateRouteRules.configId, config.id),
      eq(edgeGateRouteRules.enabled, true),
    ))
    .orderBy(asc(edgeGateRouteRules.priority));

  return { config, rules };
}

export async function listEdgeGateConfigsForTenant(tenantId: string): Promise<EdgeGateConfig[]> {
  return db
    .select()
    .from(edgeGateConfigs)
    .where(eq(edgeGateConfigs.tenantId, tenantId))
    .orderBy(desc(edgeGateConfigs.updatedAt));
}

export async function getEdgeGateConfigForTenant(
  tenantId: string,
  configId: string,
): Promise<{ config: EdgeGateConfig; rules: EdgeGateRouteRule[] } | null> {
  const [config] = await db
    .select()
    .from(edgeGateConfigs)
    .where(and(eq(edgeGateConfigs.id, configId), eq(edgeGateConfigs.tenantId, tenantId)))
    .limit(1);
  if (!config) return null;

  const rules = await db
    .select()
    .from(edgeGateRouteRules)
    .where(eq(edgeGateRouteRules.configId, config.id))
    .orderBy(asc(edgeGateRouteRules.priority));

  return { config, rules };
}

/**
 * Match path mot regelsettet. Lengste prefix vinner ved likt priority.
 * Glob-støtte: `*` på slutten av path-pattern.
 */
export function matchEdgeRoute(
  rules: EdgeGateRouteRule[],
  method: string,
  path: string,
): EdgeGateRouteRule | null {
  const upper = method.toUpperCase();
  let best: EdgeGateRouteRule | null = null;
  let bestSpecificity = -1;

  for (const r of rules) {
    if (!r.enabled) continue;
    if (r.method !== "ANY" && r.method !== upper) continue;

    const pattern = r.pathPattern;
    let matched = false;
    if (pattern.endsWith("*")) {
      const prefix = pattern.slice(0, -1);
      matched = path.startsWith(prefix);
    } else {
      matched = path === pattern;
    }
    if (!matched) continue;

    // Lavere priority først; ved samme priority vinner lengste pattern.
    const specificity = pattern.length;
    if (
      best === null ||
      r.priority < best.priority ||
      (r.priority === best.priority && specificity > bestSpecificity)
    ) {
      best = r;
      bestSpecificity = specificity;
    }
  }
  return best;
}

// =====================================================================
// Metrikk-ingest. Edge-noden poster aggregerte 5-min-buckets hit.
// Vi UPSERT-er på (configId, bucketStart, handler, action).
// =====================================================================
export interface MetricsIngestBucket {
  bucketStart: Date | string;
  handler: string | null;
  action: string;
  requests: number;
  cacheHits?: number;
  cacheMisses?: number;
  originFallbacks?: number;
  errors?: number;
  botBlocks?: number;
  latencyP50Ms?: number | null;
  latencyP95Ms?: number | null;
  latencyP99Ms?: number | null;
}

export async function ingestEdgeMetrics(
  configId: string,
  tenantId: string,
  buckets: MetricsIngestBucket[],
): Promise<{ inserted: number }> {
  if (buckets.length === 0) return { inserted: 0 };

  let inserted = 0;
  for (const b of buckets) {
    const bucketStart = typeof b.bucketStart === "string" ? new Date(b.bucketStart) : b.bucketStart;
    try {
      await db
        .insert(edgeGateMetrics5m)
        .values({
          configId,
          tenantId,
          bucketStart,
          handler: b.handler,
          action: b.action,
          requests: b.requests,
          cacheHits: b.cacheHits ?? 0,
          cacheMisses: b.cacheMisses ?? 0,
          originFallbacks: b.originFallbacks ?? 0,
          errors: b.errors ?? 0,
          botBlocks: b.botBlocks ?? 0,
          latencyP50Ms: b.latencyP50Ms ?? null,
          latencyP95Ms: b.latencyP95Ms ?? null,
          latencyP99Ms: b.latencyP99Ms ?? null,
        })
        .onConflictDoUpdate({
          target: [
            edgeGateMetrics5m.configId,
            edgeGateMetrics5m.bucketStart,
            edgeGateMetrics5m.handler,
            edgeGateMetrics5m.action,
          ],
          set: {
            requests: sql`${edgeGateMetrics5m.requests} + ${b.requests}`,
            cacheHits: sql`${edgeGateMetrics5m.cacheHits} + ${b.cacheHits ?? 0}`,
            cacheMisses: sql`${edgeGateMetrics5m.cacheMisses} + ${b.cacheMisses ?? 0}`,
            originFallbacks: sql`${edgeGateMetrics5m.originFallbacks} + ${b.originFallbacks ?? 0}`,
            errors: sql`${edgeGateMetrics5m.errors} + ${b.errors ?? 0}`,
            botBlocks: sql`${edgeGateMetrics5m.botBlocks} + ${b.botBlocks ?? 0}`,
            latencyP50Ms: b.latencyP50Ms ?? edgeGateMetrics5m.latencyP50Ms,
            latencyP95Ms: b.latencyP95Ms ?? edgeGateMetrics5m.latencyP95Ms,
            latencyP99Ms: b.latencyP99Ms ?? edgeGateMetrics5m.latencyP99Ms,
          },
        });
      inserted++;
    } catch (err) {
      logger.warn(TAG, "metrics upsert failed", { configId, err: String(err) });
    }
  }
  return { inserted };
}

export async function recordEdgeGateEvent(input: {
  configId: string;
  tenantId: string;
  kind: EdgeGateEventKind;
  path: string;
  method?: string;
  status?: number;
  latencyMs?: number;
  handler?: string;
  message?: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(edgeGateEvents).values({
      configId: input.configId,
      tenantId: input.tenantId,
      kind: input.kind,
      path: input.path,
      method: input.method ?? null,
      status: input.status ?? null,
      latencyMs: input.latencyMs ?? null,
      handler: input.handler ?? null,
      message: input.message ?? null,
      meta: (input.meta as object) ?? {},
    });
  } catch (err) {
    logger.warn(TAG, "event insert failed", { err: String(err) });
  }
}

export async function summarizeEdgeMetrics(
  tenantId: string,
  configId: string,
  sinceMinutes = 60,
): Promise<{
  windowMinutes: number;
  totalRequests: number;
  cacheHitRate: number;
  fallbackRate: number;
  errorRate: number;
  botBlocks: number;
  p95LatencyMs: number | null;
}> {
  const since = new Date(Date.now() - sinceMinutes * 60_000);
  const rows = await db
    .select({
      requests: edgeGateMetrics5m.requests,
      cacheHits: edgeGateMetrics5m.cacheHits,
      cacheMisses: edgeGateMetrics5m.cacheMisses,
      originFallbacks: edgeGateMetrics5m.originFallbacks,
      errors: edgeGateMetrics5m.errors,
      botBlocks: edgeGateMetrics5m.botBlocks,
      p95: edgeGateMetrics5m.latencyP95Ms,
    })
    .from(edgeGateMetrics5m)
    .where(and(
      eq(edgeGateMetrics5m.tenantId, tenantId),
      eq(edgeGateMetrics5m.configId, configId),
      gte(edgeGateMetrics5m.bucketStart, since),
    ));

  let totalRequests = 0;
  let cacheHits = 0;
  let cacheable = 0;
  let fallbacks = 0;
  let errors = 0;
  let botBlocks = 0;
  let p95Max: number | null = null;

  for (const r of rows) {
    totalRequests += r.requests;
    cacheHits += r.cacheHits;
    cacheable += r.cacheHits + r.cacheMisses;
    fallbacks += r.originFallbacks;
    errors += r.errors;
    botBlocks += r.botBlocks;
    if (r.p95 != null && (p95Max === null || r.p95 > p95Max)) p95Max = r.p95;
  }

  return {
    windowMinutes: sinceMinutes,
    totalRequests,
    cacheHitRate: cacheable > 0 ? cacheHits / cacheable : 0,
    fallbackRate: totalRequests > 0 ? fallbacks / totalRequests : 0,
    errorRate: totalRequests > 0 ? errors / totalRequests : 0,
    botBlocks,
    p95LatencyMs: p95Max,
  };
}

// =====================================================================
// Cache-version-bus. Edge-noden poller eller subscriber til version-
// nummeret; en bump = "invalider foran-cachen for produktlister".
// Vi piggybacker på `storefront-list-cache`-bussen ved å lytte etter
// invalideringer i `cache-invalidation.ts` og bumpe vår egen teller.
// =====================================================================
let edgeCacheVersion = Date.now();

export function bumpEdgeCacheVersion(): void {
  edgeCacheVersion = Date.now();
}

export function getEdgeCacheVersion(): number {
  return edgeCacheVersion;
}
