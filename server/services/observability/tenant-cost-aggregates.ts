// Task #2866 — Aggregat-spørringer + budsjett-evaluering for "Kost-
// attribusjon"-dashbordet. Leser primært fra `tenant_cost_rollups` for
// trendlinjer, men kan også gå mot råtabellen for drill-down på enkelt-
// event-nivå.
import { sql, and, eq, gte, lt, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  tenantCostEvents,
  tenantCostRollups,
  tenantCostBudgets,
  tenantCostBudgetAlerts,
  TENANT_COST_CATEGORIES,
  type TenantCostBudget,
} from "@shared/schema";

export interface TrendPoint {
  period: string;
  amountOre: number;
  events: number;
}

export interface CategoryBreakdown {
  category: string;
  amountOre: number;
  events: number;
  quantity: number;
}

export interface CostDashboardSummary {
  tenantId: string | null;
  from: string;
  to: string;
  granularity: "day" | "month";
  totalAmountOre: number;
  totalEvents: number;
  byCategory: CategoryBreakdown[];
  byModule: CategoryBreakdown[];   // sub-category breakdown (alle kategorier)
  byPeriod: TrendPoint[];
}

export async function getTenantCostSummary(opts: {
  tenantId?: string | null;
  from: Date;
  to: Date;
  granularity?: "day" | "month";
}): Promise<CostDashboardSummary> {
  const granularity = opts.granularity ?? "day";
  const trunc = granularity === "month"
    ? sql`date_trunc('month', period_start)`
    : sql`date_trunc('day', period_start)`;
  const tenantFilter = opts.tenantId
    ? sql`AND tenant_id = ${opts.tenantId}`
    : sql``;
  const granularityFilter = sql`AND granularity = 'day'`;
  const whereSql = sql`period_start >= ${opts.from} AND period_start < ${opts.to} ${granularityFilter} ${tenantFilter}`;

  const [byPeriodRows, byCategoryRows, byModuleRows, totalRow] = await Promise.all([
    db.execute<{ period: Date; amount: string; events: string }>(sql`
      SELECT ${trunc} AS period,
             COALESCE(SUM(amount_ore), 0)::text AS amount,
             COALESCE(SUM(event_count), 0)::text AS events
      FROM tenant_cost_rollups
      WHERE ${whereSql}
      GROUP BY period
      ORDER BY period ASC
    `),
    db.execute<{ category: string; amount: string; events: string; qty: string }>(sql`
      SELECT category,
             COALESCE(SUM(amount_ore), 0)::text  AS amount,
             COALESCE(SUM(event_count), 0)::text AS events,
             COALESCE(SUM(quantity), 0)::text    AS qty
      FROM tenant_cost_rollups
      WHERE ${whereSql}
      GROUP BY category
      ORDER BY SUM(amount_ore) DESC
    `),
    db.execute<{ category: string; sub: string | null; amount: string; events: string; qty: string }>(sql`
      SELECT category,
             sub_category AS sub,
             COALESCE(SUM(amount_ore), 0)::text  AS amount,
             COALESCE(SUM(event_count), 0)::text AS events,
             COALESCE(SUM(quantity), 0)::text    AS qty
      FROM tenant_cost_rollups
      WHERE ${whereSql}
      GROUP BY category, sub_category
      ORDER BY SUM(amount_ore) DESC
      LIMIT 50
    `),
    db.execute<{ amount: string; events: string }>(sql`
      SELECT COALESCE(SUM(amount_ore), 0)::text AS amount,
             COALESCE(SUM(event_count), 0)::text AS events
      FROM tenant_cost_rollups
      WHERE ${whereSql}
    `),
  ]);

  const total = totalRow.rows[0] ?? { amount: "0", events: "0" };
  return {
    tenantId: opts.tenantId ?? null,
    from: opts.from.toISOString(),
    to: opts.to.toISOString(),
    granularity,
    totalAmountOre: Number(total.amount),
    totalEvents: Number(total.events),
    byPeriod: byPeriodRows.rows.map((r) => ({
      period: new Date(r.period).toISOString(),
      amountOre: Number(r.amount),
      events: Number(r.events),
    })),
    byCategory: byCategoryRows.rows.map((r) => ({
      category: r.category,
      amountOre: Number(r.amount),
      events: Number(r.events),
      quantity: Number(r.qty),
    })),
    byModule: byModuleRows.rows.map((r) => ({
      category: r.sub ? `${r.category}/${r.sub}` : r.category,
      amountOre: Number(r.amount),
      events: Number(r.events),
      quantity: Number(r.qty),
    })),
  };
}

export interface TopTenantRow {
  tenantId: string | null;
  amountOre: number;
  events: number;
}

export async function getTopTenantsByCost(opts: {
  from: Date;
  to: Date;
  limit?: number;
}): Promise<TopTenantRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 100);
  const rows = await db.execute<{ tenant: string | null; amount: string; events: string }>(sql`
    SELECT tenant_id AS tenant,
           COALESCE(SUM(amount_ore), 0)::text  AS amount,
           COALESCE(SUM(event_count), 0)::text AS events
    FROM tenant_cost_rollups
    WHERE period_start >= ${opts.from}
      AND period_start <  ${opts.to}
      AND granularity = 'day'
    GROUP BY tenant_id
    ORDER BY SUM(amount_ore) DESC
    LIMIT ${limit}
  `);
  return rows.rows.map((r) => ({
    tenantId: r.tenant,
    amountOre: Number(r.amount),
    events: Number(r.events),
  }));
}

export async function getCostEvents(opts: {
  tenantId?: string | null;
  category?: string | null;
  from: Date;
  to: Date;
  limit?: number;
}): Promise<typeof tenantCostEvents.$inferSelect[]> {
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
  const conds = [gte(tenantCostEvents.occurredAt, opts.from), lt(tenantCostEvents.occurredAt, opts.to)];
  if (opts.tenantId) conds.push(eq(tenantCostEvents.tenantId, opts.tenantId));
  if (opts.category) conds.push(eq(tenantCostEvents.category, opts.category));
  return db.select().from(tenantCostEvents).where(and(...conds)).orderBy(desc(tenantCostEvents.occurredAt)).limit(limit);
}

// =====================================================================
// Faktura-CSV. Returnerer rader gruppert pr. (kategori, sub_category)
// for én tenant + én måned (YYYY-MM).
// =====================================================================
export interface InvoiceCsvRow {
  category: string;
  subCategory: string | null;
  events: number;
  quantity: number;
  amountOre: number;
}

export async function getMonthlyInvoiceRows(opts: {
  tenantId: string;
  yearMonth: string; // 'YYYY-MM'
}): Promise<{ from: Date; to: Date; rows: InvoiceCsvRow[]; totalOre: number }> {
  const [y, m] = opts.yearMonth.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) {
    throw new Error("Invalid yearMonth, expected YYYY-MM");
  }
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  const rows = await db.execute<{ category: string; sub: string | null; amount: string; events: string; qty: string }>(sql`
    SELECT category,
           sub_category AS sub,
           COALESCE(SUM(amount_ore), 0)::text  AS amount,
           COALESCE(SUM(event_count), 0)::text AS events,
           COALESCE(SUM(quantity), 0)::text    AS qty
    FROM tenant_cost_rollups
    WHERE tenant_id = ${opts.tenantId}
      AND granularity = 'day'
      AND period_start >= ${from}
      AND period_start <  ${to}
    GROUP BY category, sub_category
    ORDER BY category, sub_category NULLS FIRST
  `);
  const csvRows = rows.rows.map((r) => ({
    category: r.category,
    subCategory: r.sub,
    events: Number(r.events),
    quantity: Number(r.qty),
    amountOre: Number(r.amount),
  }));
  const totalOre = csvRows.reduce((sum, r) => sum + r.amountOre, 0);
  return { from, to, rows: csvRows, totalOre };
}

export function invoiceRowsToCsv(opts: {
  tenantId: string;
  yearMonth: string;
  rows: InvoiceCsvRow[];
  totalOre: number;
}): string {
  const header = "tenant_id,year_month,category,sub_category,events,quantity,amount_nok";
  const body = opts.rows.map((r) => [
    opts.tenantId,
    opts.yearMonth,
    r.category,
    r.subCategory ?? "",
    r.events,
    r.quantity,
    (r.amountOre / 100).toFixed(2),
  ].join(",")).join("\n");
  const totalLine = `${opts.tenantId},${opts.yearMonth},TOTAL,,${opts.rows.reduce((s, r) => s + r.events, 0)},0,${(opts.totalOre / 100).toFixed(2)}`;
  return `${header}\n${body}\n${totalLine}\n`;
}

// =====================================================================
// Budget evaluation. Returnerer status pr. budsjett-rad for én tenant
// for innværende kalender-måned. Brukes både av dashbordet og av
// scheduler-jobben som faktisk sender varslene.
// =====================================================================
export interface BudgetStatus {
  budget: TenantCostBudget;
  spentOre: number;
  pctUsed: number;
  triggered: number[]; // hvilke thresholds som er passert
  periodMonth: string;
}

function currentMonthRange(now: Date = new Date()): { from: Date; to: Date; key: string } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  return {
    from: new Date(Date.UTC(y, m, 1)),
    to: new Date(Date.UTC(y, m + 1, 1)),
    key: `${y}-${String(m + 1).padStart(2, "0")}`,
  };
}

export async function evaluateTenantBudgets(opts: {
  tenantId: string;
  now?: Date;
}): Promise<BudgetStatus[]> {
  const range = currentMonthRange(opts.now);
  const budgets = await db.select().from(tenantCostBudgets).where(eq(tenantCostBudgets.tenantId, opts.tenantId));
  if (budgets.length === 0) return [];

  const out: BudgetStatus[] = [];
  for (const b of budgets) {
    const categoryCond = b.category ? sql`AND category = ${b.category}` : sql``;
    const r = await db.execute<{ amount: string }>(sql`
      SELECT COALESCE(SUM(amount_ore), 0)::text AS amount
      FROM tenant_cost_rollups
      WHERE tenant_id = ${opts.tenantId}
        AND granularity = 'day'
        AND period_start >= ${range.from}
        AND period_start <  ${range.to}
        ${categoryCond}
    `);
    const spentOre = Number(r.rows[0]?.amount ?? "0");
    const pctUsed = b.monthlyBudgetOre > 0 ? (spentOre / b.monthlyBudgetOre) * 100 : 0;
    const triggered = (b.thresholdsPct ?? []).filter((t) => pctUsed >= t).sort((a, b) => a - b);
    out.push({ budget: b, spentOre, pctUsed, triggered, periodMonth: range.key });
  }
  return out;
}

export { TENANT_COST_CATEGORIES };
