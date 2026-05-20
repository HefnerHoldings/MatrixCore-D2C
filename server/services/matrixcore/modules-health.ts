// Task #2937 — Aggregator for modul-helse på matrixCORE-modul-siden.
// Lager et lett, lese-bare snapshot pr. modul-ID med siste run-info,
// env-vars-OK-flagg og per-tenant aktivering. Cacher pr. (tenantId,
// frontId) i shared cache (postgres-notify i prod) for å unngå hyppige
// DB-spørringer og samtidig støtte cross-process invalidering.
//
// Endepunktet er fail-soft: hver underspørring er try/catched og
// degraderer feltet til null/false uten å feile hele responsen.

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { withTenantScope, PLATFORM_SUPERADMIN_TENANT_SENTINEL } from "../../db-scope";
import { SharedCache } from "../../cache/shared-cache";
import { MODULE_HEALTH_META, getModuleIds } from "./modules-health-meta";

const TAG = "MatrixCoreModulesHealth";
const CACHE_TTL_MS = 45_000;

export interface ModuleHealthEntry {
  lastRunAt: string | null;
  lastError: string | null;
  envOk: boolean;
  perTenantEnabled: boolean | null;
}

export interface ModulesHealthResponse {
  modules: Record<string, ModuleHealthEntry>;
}

// SharedCache → postgres-notify i prod (CACHE_TRANSPORT=postgres-notify),
// in-memory ellers. Cross-process invalidering går via samme kanal når
// scheduler eller connector-routes kaller invalidateModulesHealthCache().
const healthCache = new SharedCache<ModulesHealthResponse>({
  name: "matrixcore-modules-health",
  channel: "matrixcore_modules_health_invalidate",
  ttlMs: CACHE_TTL_MS,
});

function cacheKey(tenantId: string, frontId: string | null): string {
  return `${tenantId}::${frontId ?? "*"}`;
}

export function invalidateModulesHealthCache(
  tenantId?: string,
  frontId?: string | null,
): void {
  if (!tenantId) {
    healthCache.invalidate(null);
    return;
  }
  // Mest presist: invalider eksakt nøkkel når vi vet frontId. Ellers
  // tømmer vi cachen pr. tenant ved å publisere en wildcard som vi
  // selv tolker — SharedCache støtter ikke prefiks, så vi gjør et
  // best-effort fullstendig clear når frontId ikke er kjent. Det er
  // greit her: cachen er liten og repopuleres raskt.
  if (frontId !== undefined) {
    healthCache.invalidate(cacheKey(tenantId, frontId ?? null));
  } else {
    healthCache.invalidate(null);
  }
}

function checkEnvOk(envVars: string[]): boolean {
  if (envVars.length === 0) return true;
  return envVars.every((name) => {
    const v = process.env[name];
    return typeof v === "string" && v.length > 0;
  });
}

interface LastRun {
  lastRunAt: string | null;
  lastError: string | null;
}

async function fetchLastRunsByKind(
  tenantId: string,
  kinds: string[],
): Promise<Map<string, LastRun>> {
  const out = new Map<string, LastRun>();
  if (kinds.length === 0) return out;
  try {
    const rows = await withTenantScope(tenantId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT DISTINCT ON (kind)
          kind,
          started_at,
          status,
          error_message
        FROM automation_runs
        WHERE kind = ANY(${kinds}::text[])
        ORDER BY kind, started_at DESC
      `);
      return (
        (res as { rows?: Array<{
          kind: string;
          started_at: string | Date | null;
          status: string | null;
          error_message: string | null;
        }> }).rows ??
        (res as unknown as Array<{
          kind: string;
          started_at: string | Date | null;
          status: string | null;
          error_message: string | null;
        }>)
      );
    });
    for (const r of rows) {
      const startedAt = r.started_at
        ? typeof r.started_at === "string"
          ? r.started_at
          : r.started_at.toISOString()
        : null;
      const isFailed = r.status === "failed";
      out.set(r.kind, {
        lastRunAt: startedAt,
        lastError: isFailed ? r.error_message ?? "failed" : null,
      });
    }
  } catch (err) {
    logger.warn(TAG, "automation_runs lookup feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return out;
}

async function fetchConnectorEnabledByKind(
  tenantId: string,
  frontId: string | null,
  kinds: string[],
): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  if (kinds.length === 0) return out;
  try {
    const rows = await withTenantScope(tenantId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT kind, status, front_id
        FROM connectors_installed
        WHERE kind = ANY(${kinds}::text[])
          AND (
            front_id IS NULL
            ${frontId ? sql`OR front_id = ${frontId}` : sql``}
          )
      `);
      return (
        (res as { rows?: Array<{ kind: string; status: string | null; front_id: string | null }> }).rows ??
        (res as unknown as Array<{ kind: string; status: string | null; front_id: string | null }>)
      );
    });
    const seen = new Map<string, { hasAny: boolean; hasActive: boolean }>();
    for (const r of rows) {
      const cur = seen.get(r.kind) ?? { hasAny: false, hasActive: false };
      cur.hasAny = true;
      if (r.status === "active") cur.hasActive = true;
      seen.set(r.kind, cur);
    }
    for (const [kind, s] of seen) {
      out.set(kind, s.hasAny && s.hasActive);
    }
  } catch (err) {
    logger.warn(TAG, "connectors_installed lookup feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return out;
}

// Henter modul-overrides fra `feature_toggles` (scope='admin_module').
// "on" → tvinger enabled=true, "off" → tvinger enabled=false. Hvis
// ingen rad finnes returnerer vi `undefined` for modul-ID-en og lar
// connector-statusen avgjøre. `rollout`/`test` regnes som "potensielt
// på" og overstyrer ikke connector-statusen.
async function fetchModuleToggleOverrides(
  tenantId: string,
  moduleIds: string[],
): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  if (moduleIds.length === 0) return out;
  try {
    const rows = await withTenantScope(tenantId, async (tx) => {
      const res = await tx.execute(sql`
        SELECT key, mode
        FROM feature_toggles
        WHERE scope = 'admin_module'
          AND key = ANY(${moduleIds}::text[])
      `);
      return (
        (res as { rows?: Array<{ key: string; mode: string | null }> }).rows ??
        (res as unknown as Array<{ key: string; mode: string | null }>)
      );
    });
    for (const r of rows) {
      if (r.mode === "on") out.set(r.key, true);
      else if (r.mode === "off") out.set(r.key, false);
    }
  } catch (err) {
    logger.warn(TAG, "feature_toggles lookup feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return out;
}

export interface ComputeOptions {
  tenantId: string;
  frontId: string | null;
  // Test-hook: overstyrer cache-lesing/skriving.
  bypassCache?: boolean;
}

export async function computeModulesHealth(
  opts: ComputeOptions,
): Promise<ModulesHealthResponse> {
  const key = cacheKey(opts.tenantId, opts.frontId);
  if (!opts.bypassCache) {
    const hit = healthCache.get(key);
    if (hit) return hit;
  }

  const moduleIds = getModuleIds();

  const allKinds = new Set<string>();
  const allConnectorKinds = new Set<string>();
  for (const id of moduleIds) {
    const meta = MODULE_HEALTH_META[id];
    for (const k of meta.automationKinds) allKinds.add(k);
    if (meta.connectorKind) allConnectorKinds.add(meta.connectorKind);
  }

  const [runsByKind, connectorByKind, toggleOverrides] = await Promise.all([
    fetchLastRunsByKind(opts.tenantId, Array.from(allKinds)),
    fetchConnectorEnabledByKind(
      opts.tenantId,
      opts.frontId,
      Array.from(allConnectorKinds),
    ),
    fetchModuleToggleOverrides(opts.tenantId, moduleIds),
  ]);

  const modules: Record<string, ModuleHealthEntry> = {};
  for (const id of moduleIds) {
    const meta = MODULE_HEALTH_META[id];
    // Finn NYESTE run pr. modul først, deretter knytt lastError til den
    // samme run-en. Ellers risikerer vi å vise en gammel feil samtidig
    // som lastRunAt peker på et nyere vellykket run.
    let latestRunAt: string | null = null;
    let latestRunError: string | null = null;
    for (const kind of meta.automationKinds) {
      const r = runsByKind.get(kind);
      if (!r || !r.lastRunAt) continue;
      // `>=` slik at en feilet run vinner over en eldre/lik vellykket
      // run når tidsstemplene tangerer — vi vil heller flagge en feil
      // enn å vise null.
      if (!latestRunAt || r.lastRunAt >= latestRunAt) {
        latestRunAt = r.lastRunAt;
        latestRunError = r.lastError;
      }
    }
    const envOk = checkEnvOk(meta.envVars);
    // Per-tenant aktivering: feature_toggles-override vinner hvis satt,
    // ellers connector-status, ellers null (ingen kobling konfigurert).
    let perTenantEnabled: boolean | null;
    if (toggleOverrides.has(id)) {
      perTenantEnabled = toggleOverrides.get(id) ?? null;
    } else if (meta.connectorKind) {
      perTenantEnabled = connectorByKind.get(meta.connectorKind) ?? false;
    } else {
      perTenantEnabled = null;
    }
    modules[id] = {
      lastRunAt: latestRunAt,
      lastError: latestRunError,
      envOk,
      perTenantEnabled,
    };
  }

  const payload: ModulesHealthResponse = { modules };
  healthCache.set(key, payload);
  return payload;
}

export function resolveTenantScopeForRequest(
  ctx:
    | { tenantId?: string | null; roles?: string[] }
    | null
    | undefined,
  frontIdFromSession: string | null = null,
): { tenantId: string; frontId: string | null } | null {
  if (!ctx) return null;
  const isSuper = ctx.roles?.includes("platform_super_admin") ?? false;
  if (isSuper) {
    return {
      tenantId: PLATFORM_SUPERADMIN_TENANT_SENTINEL,
      frontId: frontIdFromSession,
    };
  }
  if (!ctx.tenantId) return null;
  return { tenantId: ctx.tenantId, frontId: frontIdFromSession };
}
