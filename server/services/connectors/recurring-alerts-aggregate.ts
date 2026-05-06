// Task #1014 — Felles aggregerings-helper for "topp gjentakende mappinger".
//
// Denne logikken ble tidligere bare brukt av admin-route'n
// `GET /api/admin/connectors/mappings/health-alerts/recurring`. Når den
// ukentlige rapport-jobben (`server/scheduler/connector-weekly-report.ts`)
// nå skal generere samme CSV som UI-en eksporterer, vil vi at begge
// kallere skal hente helt likt aggregat — så drift får nøyaktig det de
// ser på skjermen i mandagens e-post.

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  connectorMappingAlertHistory,
  connectorMappingAlerts,
  webhookMappings,
} from "@shared/schema/connectors";

export const RECURRING_DEFAULT_DAYS = 7;
export const RECURRING_MAX_DAYS = 90;
export const RECURRING_DEFAULT_LIMIT = 10;
export const RECURRING_MAX_LIMIT = 50;

export interface RecurringAlertItem {
  mappingId: string;
  connectorId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  isActive: boolean | null;
  alertCount: number;
  resolvedCount: number;
  ackedCount: number;
  avgDurationMs: number;
  lastResolvedAt: string | null;
  ackedAt: string | null;
  lastEventAt: string;
  status: "friskmeldt" | "kvittert";
}

export interface RecurringAlertsResult {
  items: RecurringAlertItem[];
  days: number;
  limit: number;
  since: Date;
  connectorId: string | null;
  includeAcked: boolean;
}

export interface LoadRecurringAlertsOptions {
  days?: number;
  limit?: number;
  connectorId?: string | null;
  includeAcked?: boolean;
}

type Aggregate = {
  mappingId: string;
  connectorId: string;
  resolvedCount: number;
  ackedCount: number;
  avgDurationSec: number;
  lastResolvedAt: Date | null;
  ackedAt: Date | null;
  ackedTriggeredAt: Date | null;
};

/** Henter samme topp-N-aggregat som admin-UI-en viser. */
export async function loadRecurringAlerts(
  opts: LoadRecurringAlertsOptions = {},
): Promise<RecurringAlertsResult> {
  const days = Number.isFinite(opts.days) && (opts.days ?? 0) > 0
    ? Math.min(RECURRING_MAX_DAYS, Math.floor(opts.days as number))
    : RECURRING_DEFAULT_DAYS;
  const limit = Number.isFinite(opts.limit) && (opts.limit ?? 0) > 0
    ? Math.min(RECURRING_MAX_LIMIT, Math.floor(opts.limit as number))
    : RECURRING_DEFAULT_LIMIT;
  const includeAcked = !!opts.includeAcked;
  const connectorIdFilter = typeof opts.connectorId === "string" && opts.connectorId.trim() !== ""
    ? opts.connectorId.trim()
    : null;

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const whereClause = connectorIdFilter
    ? and(
        gte(connectorMappingAlertHistory.resolvedAt, since),
        eq(connectorMappingAlertHistory.connectorId, connectorIdFilter),
      )
    : gte(connectorMappingAlertHistory.resolvedAt, since);

  const fetchLimit = includeAcked ? Math.min(RECURRING_MAX_LIMIT * 2, limit * 4) : limit;
  const historyRows = await db
    .select({
      mappingId: connectorMappingAlertHistory.mappingId,
      connectorId: connectorMappingAlertHistory.connectorId,
      alertCount: sql<number>`count(*)::int`.as("alert_count"),
      avgDurationSec: sql<number>`coalesce(extract(epoch from avg(${connectorMappingAlertHistory.resolvedAt} - ${connectorMappingAlertHistory.triggeredAt})), 0)::float8`.as("avg_duration_sec"),
      lastResolvedAt: sql<Date>`max(${connectorMappingAlertHistory.resolvedAt})`.as("last_resolved_at"),
    })
    .from(connectorMappingAlertHistory)
    .where(whereClause)
    .groupBy(connectorMappingAlertHistory.mappingId, connectorMappingAlertHistory.connectorId)
    .orderBy(desc(sql`count(*)`), desc(sql`max(${connectorMappingAlertHistory.resolvedAt})`))
    .limit(fetchLimit);

  const aggregates = new Map<string, Aggregate>();
  const keyOf = (connectorId: string, mappingId: string) => `${connectorId}:${mappingId}`;

  for (const r of historyRows) {
    const lastResolved = r.lastResolvedAt instanceof Date
      ? r.lastResolvedAt
      : new Date(r.lastResolvedAt);
    aggregates.set(keyOf(r.connectorId, r.mappingId), {
      mappingId: r.mappingId,
      connectorId: r.connectorId,
      resolvedCount: Number(r.alertCount),
      ackedCount: 0,
      avgDurationSec: Number(r.avgDurationSec),
      lastResolvedAt: lastResolved,
      ackedAt: null,
      ackedTriggeredAt: null,
    });
  }

  if (includeAcked) {
    const ackedWhere = connectorIdFilter
      ? and(
          sql`${connectorMappingAlerts.ackedAt} is not null`,
          gte(connectorMappingAlerts.triggeredAt, since),
          eq(connectorMappingAlerts.connectorId, connectorIdFilter),
        )
      : and(
          sql`${connectorMappingAlerts.ackedAt} is not null`,
          gte(connectorMappingAlerts.triggeredAt, since),
        );
    const ackedRows = await db
      .select({
        mappingId: connectorMappingAlerts.mappingId,
        connectorId: connectorMappingAlerts.connectorId,
        ackedAt: connectorMappingAlerts.ackedAt,
        triggeredAt: connectorMappingAlerts.triggeredAt,
      })
      .from(connectorMappingAlerts)
      .where(ackedWhere);

    for (const a of ackedRows) {
      const k = keyOf(a.connectorId, a.mappingId);
      const ackedAt = a.ackedAt instanceof Date ? a.ackedAt : (a.ackedAt ? new Date(a.ackedAt) : null);
      const triggered = a.triggeredAt instanceof Date ? a.triggeredAt : new Date(a.triggeredAt);
      const existing = aggregates.get(k);
      if (existing) {
        existing.ackedCount = 1;
        existing.ackedAt = ackedAt;
        existing.ackedTriggeredAt = triggered;
      } else {
        aggregates.set(k, {
          mappingId: a.mappingId,
          connectorId: a.connectorId,
          resolvedCount: 0,
          ackedCount: 1,
          avgDurationSec: 0,
          lastResolvedAt: null,
          ackedAt,
          ackedTriggeredAt: triggered,
        });
      }
    }
  }

  const sorted = Array.from(aggregates.values()).sort((a, b) => {
    const aTotal = a.resolvedCount + a.ackedCount;
    const bTotal = b.resolvedCount + b.ackedCount;
    if (bTotal !== aTotal) return bTotal - aTotal;
    const aLast = Math.max(
      a.lastResolvedAt?.getTime() ?? 0,
      a.ackedAt?.getTime() ?? 0,
    );
    const bLast = Math.max(
      b.lastResolvedAt?.getTime() ?? 0,
      b.ackedAt?.getTime() ?? 0,
    );
    return bLast - aLast;
  }).slice(0, limit);

  const mappingIds = Array.from(new Set(sorted.map((r) => r.mappingId)));
  const mappingRows = mappingIds.length > 0
    ? await db.select().from(webhookMappings).where(inArray(webhookMappings.id, mappingIds))
    : [];
  const mappingById = new Map(mappingRows.map((m) => [m.id, m]));

  const items: RecurringAlertItem[] = sorted.map((r) => {
    const m = mappingById.get(r.mappingId) ?? null;
    const status: "friskmeldt" | "kvittert" = r.ackedCount > 0 ? "kvittert" : "friskmeldt";
    const lastEventMs = Math.max(
      r.lastResolvedAt?.getTime() ?? 0,
      r.ackedAt?.getTime() ?? 0,
    );
    return {
      mappingId: r.mappingId,
      connectorId: r.connectorId,
      sourceEventType: m?.sourceEventType ?? null,
      sourcePath: m?.sourcePath ?? null,
      targetEvent: m?.targetEvent ?? null,
      isActive: m?.isActive ?? null,
      alertCount: r.resolvedCount + r.ackedCount,
      resolvedCount: r.resolvedCount,
      ackedCount: r.ackedCount,
      avgDurationMs: Math.max(0, Math.round(r.avgDurationSec * 1000)),
      lastResolvedAt: r.lastResolvedAt ? r.lastResolvedAt.toISOString() : null,
      ackedAt: r.ackedAt ? r.ackedAt.toISOString() : null,
      lastEventAt: new Date(lastEventMs).toISOString(),
      status,
    };
  });

  return { items, days, limit, since, connectorId: connectorIdFilter, includeAcked };
}
