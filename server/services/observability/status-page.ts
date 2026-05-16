// Task #2489 — Status-page-data per tenant. Resultat caches 60 s pr
// tenant-slug så public-endepunktet ikke kan brukes som DDoS-vektor mot
// DB-en.
import { sql, and, eq, gte, isNull, desc, isNotNull } from "drizzle-orm";
import { db } from "../../db";
import { tenantUptimeIncidents, tenants } from "@shared/schema";

const CACHE_TTL_MS = 60_000;

interface StatusPageData {
  tenant: { id: string; slug: string; name: string } | null;
  generatedAt: string;
  uptimeWindowDays: number;
  uptimePercent: number;
  totalIncidents: number;
  totalDowntimeMinutes: number;
  ongoing: Array<{
    id: string;
    component: string;
    title: string;
    description: string | null;
    status: string;
    severity: string;
    startedAt: string;
  }>;
  recent: Array<{
    id: string;
    component: string;
    title: string;
    description: string | null;
    status: string;
    severity: string;
    startedAt: string;
    resolvedAt: string | null;
    durationMinutes: number | null;
  }>;
}

interface CacheEntry {
  data: StatusPageData;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export function clearStatusPageCache(slug?: string): void {
  if (slug) cache.delete(slug);
  else cache.clear();
}

export async function getStatusPageDataForSlug(
  slug: string,
  opts: { now?: Date; bypassCache?: boolean } = {},
): Promise<StatusPageData | null> {
  if (!opts.bypassCache) {
    const cached = cache.get(slug);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
  }
  const tenantRows = await db
    .select({ id: tenants.id, slug: tenants.slug, name: tenants.name })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1);
  const tenant = tenantRows[0];
  if (!tenant) return null;

  const data = await buildStatusPageData(tenant, opts.now ?? new Date());
  cache.set(slug, { data, expiresAt: Date.now() + CACHE_TTL_MS });
  return data;
}

export async function buildStatusPageData(
  tenant: { id: string; slug: string; name: string },
  now: Date,
): Promise<StatusPageData> {
  const windowDays = 90;
  const windowStart = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);

  const [ongoingRows, recentRows] = await Promise.all([
    db
      .select()
      .from(tenantUptimeIncidents)
      .where(and(eq(tenantUptimeIncidents.tenantId, tenant.id), isNull(tenantUptimeIncidents.resolvedAt)))
      .orderBy(desc(tenantUptimeIncidents.startedAt)),
    db
      .select()
      .from(tenantUptimeIncidents)
      .where(
        and(
          eq(tenantUptimeIncidents.tenantId, tenant.id),
          gte(tenantUptimeIncidents.startedAt, windowStart),
        ),
      )
      .orderBy(desc(tenantUptimeIncidents.startedAt)),
  ]);

  // Down-tid bare for løste hendelser i vinduet (åpne hendelser regnes
  // som pågående, ikke historisk down-tid).
  let totalDowntimeMs = 0;
  for (const inc of recentRows) {
    if (inc.resolvedAt) {
      totalDowntimeMs += inc.resolvedAt.getTime() - inc.startedAt.getTime();
    }
  }
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const uptimePercent = Math.max(0, Math.min(100, (1 - totalDowntimeMs / windowMs) * 100));

  return {
    tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
    generatedAt: now.toISOString(),
    uptimeWindowDays: windowDays,
    uptimePercent: Number(uptimePercent.toFixed(4)),
    totalIncidents: recentRows.length,
    totalDowntimeMinutes: Math.round(totalDowntimeMs / 60_000),
    ongoing: ongoingRows.map((r) => ({
      id: r.id,
      component: r.component,
      title: r.title,
      description: r.description,
      status: r.status,
      severity: r.severity,
      startedAt: r.startedAt.toISOString(),
    })),
    recent: recentRows.map((r) => ({
      id: r.id,
      component: r.component,
      title: r.title,
      description: r.description,
      status: r.status,
      severity: r.severity,
      startedAt: r.startedAt.toISOString(),
      resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
      durationMinutes: r.resolvedAt
        ? Math.round((r.resolvedAt.getTime() - r.startedAt.getTime()) / 60_000)
        : null,
    })),
  };
}

// Eksportert for tester.
export const STATUS_PAGE_CACHE_TTL_MS = CACHE_TTL_MS;
export function _peekCacheSizeForTests(): number {
  return cache.size;
}

// Re-eksporter bruk av isNotNull for mulig fremtidig caller-bruk uten
// å skygge advarsler om ubrukt import.
void isNotNull;
void sql;
