// Task #2489 — Aggregat-spørringer for "Kost & forbruk"-dashbordet.
import { sql, and, eq, gte, lte, desc } from "drizzle-orm";
import { db } from "../../db";
import { aiCostEvents, tenants } from "@shared/schema";

export type Granularity = "day" | "week" | "month";

function truncExpr(granularity: Granularity) {
  switch (granularity) {
    case "day":   return sql`date_trunc('day',   created_at)`;
    case "week":  return sql`date_trunc('week',  created_at)`;
    case "month": return sql`date_trunc('month', created_at)`;
  }
}

export interface CostByPeriod {
  period: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  events: number;
}

export interface CostByDimension {
  key: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  events: number;
}

export interface CostSummary {
  totalCostUsd: number;
  totalEvents: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  byPeriod: CostByPeriod[];
  byModule: CostByDimension[];
  byModel: CostByDimension[];
  byProvider: CostByDimension[];
}

interface QueryOpts {
  tenantId?: string | null;
  from: Date;
  to: Date;
  granularity?: Granularity;
}

export async function getCostSummary(opts: QueryOpts): Promise<CostSummary> {
  const granularity = opts.granularity ?? "day";
  const trunc = truncExpr(granularity);
  const tenantFilter = opts.tenantId
    ? sql`AND tenant_id = ${opts.tenantId}`
    : sql``;
  const whereSql = sql`created_at >= ${opts.from} AND created_at <= ${opts.to} ${tenantFilter}`;

  const [byPeriodRows, byModuleRows, byModelRows, byProviderRows, totalRow] = await Promise.all([
    db.execute<{ period: Date; in_t: string; out_t: string; cost: string; n: string }>(sql`
      SELECT ${trunc} AS period,
             COALESCE(SUM(input_tokens), 0)::text  AS in_t,
             COALESCE(SUM(output_tokens), 0)::text AS out_t,
             COALESCE(SUM(cost_usd), 0)::text      AS cost,
             COUNT(*)::text                        AS n
      FROM ai_cost_events
      WHERE ${whereSql}
      GROUP BY period
      ORDER BY period ASC
    `),
    db.execute<{ k: string; in_t: string; out_t: string; cost: string; n: string }>(sql`
      SELECT module AS k,
             COALESCE(SUM(input_tokens), 0)::text  AS in_t,
             COALESCE(SUM(output_tokens), 0)::text AS out_t,
             COALESCE(SUM(cost_usd), 0)::text      AS cost,
             COUNT(*)::text                        AS n
      FROM ai_cost_events
      WHERE ${whereSql}
      GROUP BY module
      ORDER BY SUM(cost_usd) DESC
    `),
    db.execute<{ k: string; in_t: string; out_t: string; cost: string; n: string }>(sql`
      SELECT model AS k,
             COALESCE(SUM(input_tokens), 0)::text  AS in_t,
             COALESCE(SUM(output_tokens), 0)::text AS out_t,
             COALESCE(SUM(cost_usd), 0)::text      AS cost,
             COUNT(*)::text                        AS n
      FROM ai_cost_events
      WHERE ${whereSql}
      GROUP BY model
      ORDER BY SUM(cost_usd) DESC
    `),
    db.execute<{ k: string; in_t: string; out_t: string; cost: string; n: string }>(sql`
      SELECT provider AS k,
             COALESCE(SUM(input_tokens), 0)::text  AS in_t,
             COALESCE(SUM(output_tokens), 0)::text AS out_t,
             COALESCE(SUM(cost_usd), 0)::text      AS cost,
             COUNT(*)::text                        AS n
      FROM ai_cost_events
      WHERE ${whereSql}
      GROUP BY provider
      ORDER BY SUM(cost_usd) DESC
    `),
    db.execute<{ in_t: string; out_t: string; cost: string; n: string }>(sql`
      SELECT COALESCE(SUM(input_tokens), 0)::text  AS in_t,
             COALESCE(SUM(output_tokens), 0)::text AS out_t,
             COALESCE(SUM(cost_usd), 0)::text      AS cost,
             COUNT(*)::text                        AS n
      FROM ai_cost_events
      WHERE ${whereSql}
    `),
  ]);

  function rows<T>(r: unknown): T[] {
    return ((r as { rows?: T[] }).rows ?? []) as T[];
  }
  const total = rows<{ in_t: string; out_t: string; cost: string; n: string }>(totalRow)[0] ?? {
    in_t: "0", out_t: "0", cost: "0", n: "0",
  };
  return {
    totalCostUsd: Number(total.cost),
    totalEvents: Number(total.n),
    totalInputTokens: Number(total.in_t),
    totalOutputTokens: Number(total.out_t),
    byPeriod: rows<{ period: Date; in_t: string; out_t: string; cost: string; n: string }>(byPeriodRows).map((r) => ({
      period: (r.period instanceof Date ? r.period : new Date(r.period as unknown as string)).toISOString(),
      inputTokens: Number(r.in_t),
      outputTokens: Number(r.out_t),
      costUsd: Number(r.cost),
      events: Number(r.n),
    })),
    byModule: rows<{ k: string; in_t: string; out_t: string; cost: string; n: string }>(byModuleRows).map((r) => ({
      key: r.k,
      inputTokens: Number(r.in_t),
      outputTokens: Number(r.out_t),
      costUsd: Number(r.cost),
      events: Number(r.n),
    })),
    byModel: rows<{ k: string; in_t: string; out_t: string; cost: string; n: string }>(byModelRows).map((r) => ({
      key: r.k,
      inputTokens: Number(r.in_t),
      outputTokens: Number(r.out_t),
      costUsd: Number(r.cost),
      events: Number(r.n),
    })),
    byProvider: rows<{ k: string; in_t: string; out_t: string; cost: string; n: string }>(byProviderRows).map((r) => ({
      key: r.k,
      inputTokens: Number(r.in_t),
      outputTokens: Number(r.out_t),
      costUsd: Number(r.cost),
      events: Number(r.n),
    })),
  };
}

export interface TopTenantSpend {
  tenantId: string | null;
  tenantSlug: string | null;
  tenantName: string | null;
  costUsd: number;
  events: number;
  inputTokens: number;
  outputTokens: number;
}

export async function getTopTenantsByCost(from: Date, to: Date, limit = 10): Promise<TopTenantSpend[]> {
  const r = await db.execute<{
    tenant_id: string | null;
    cost: string;
    n: string;
    in_t: string;
    out_t: string;
    slug: string | null;
    name: string | null;
  }>(sql`
    SELECT e.tenant_id            AS tenant_id,
           COALESCE(SUM(e.cost_usd), 0)::text     AS cost,
           COUNT(*)::text                          AS n,
           COALESCE(SUM(e.input_tokens), 0)::text  AS in_t,
           COALESCE(SUM(e.output_tokens), 0)::text AS out_t,
           t.slug                  AS slug,
           t.name                  AS name
    FROM ai_cost_events e
    LEFT JOIN tenants t ON t.id = e.tenant_id
    WHERE e.created_at >= ${from} AND e.created_at <= ${to}
    GROUP BY e.tenant_id, t.slug, t.name
    ORDER BY SUM(e.cost_usd) DESC
    LIMIT ${limit}
  `);
  const rows = ((r as { rows?: typeof r extends { rows: infer R } ? R : never }).rows ?? []) as Array<{
    tenant_id: string | null;
    cost: string;
    n: string;
    in_t: string;
    out_t: string;
    slug: string | null;
    name: string | null;
  }>;
  return rows.map((row) => ({
    tenantId: row.tenant_id,
    tenantSlug: row.slug,
    tenantName: row.name,
    costUsd: Number(row.cost),
    events: Number(row.n),
    inputTokens: Number(row.in_t),
    outputTokens: Number(row.out_t),
  }));
}

void and; void eq; void gte; void lte; void desc;
