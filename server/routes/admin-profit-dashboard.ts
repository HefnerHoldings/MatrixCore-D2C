// Task #3015 — Lønnsomhets-konsoll API.
//
// Endepunkter under /api/admin/profit-dashboard/*. Tenant-scoping via
// `req.tenantContext`: KUN `platform_super_admin` kan se på tvers av
// tenants — `hasImplicitCrossOrg` betyr cross-org INNENFOR samme tenant
// (f.eks. tenant_owner / org_admin), IKKE cross-tenant. Alle andre
// brukere får strict `tenant_id = ${ctx.tenantId}` med fail-closed-default.
//
// Lesninger går via `withTenantScope` for å sette `app.current_tenant_id`
// så RLS-policy-en kicker inn der den er på (orders/customers/...).
// profit_facts er per-tenant og filtreres alltid manuelt på tenant_id
// (RLS er ikke aktivert på tabellen — vi fail-closer i WHERE i stedet).
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { tenantScopeMiddleware } from "../middleware/tenant-scope";
import { withTenantScope } from "../db-scope";
import { logger } from "../logger";
import { z } from "zod";
import PDFDocument from "pdfkit";
import { insertProfitAlertRuleSchema, PROFIT_ALERT_METRICS, PROFIT_ALERT_OPERATORS, PROFIT_ALERT_SCOPES, ATTRIBUTION_MODELS } from "@shared/schema/profit-engine";
import { snapshotProfitFactsForTenantDay } from "../services/profit-engine/profit-facts-snapshot";
import { generateInsightsForTenant } from "../services/profit-engine/profit-insights-ai";

function clampDays(req: Request, def = 30, max = 365): number {
  const n = parseInt(String(req.query.days ?? def), 10);
  return Math.max(1, Math.min(max, Number.isFinite(n) ? n : def));
}

function isPlatformSuperadmin(req: Request): boolean {
  return req.tenantContext?.roles?.includes("platform_super_admin") ?? false;
}

function tenantFilter(req: Request): { clause: ReturnType<typeof sql>; tenantId: string | null } {
  const ctx = req.tenantContext;
  // KUN platform_super_admin kan se på tvers av tenants. hasImplicitCrossOrg
  // = cross-org innenfor egen tenant og må fortsatt scopes til ctx.tenantId.
  if (isPlatformSuperadmin(req)) {
    return { clause: sql`TRUE`, tenantId: ctx?.tenantId ?? null };
  }
  if (ctx?.tenantId) {
    return { clause: sql`pf.tenant_id = ${ctx.tenantId}`, tenantId: ctx.tenantId };
  }
  return { clause: sql`FALSE`, tenantId: null };
}

// ---------------------------------------------------------------------------
// Blended attribution-vy: MER, nCAC, ROAS per kanal/kampanje.
// ---------------------------------------------------------------------------
async function getBlendedReport(req: Request, res: Response) {
  try {
    const days = clampDays(req, 30);
    const channel = req.query.channel ? String(req.query.channel) : null;
    const groupBy = String(req.query.groupBy ?? "channel"); // channel | campaign | day
    const { clause } = tenantFilter(req);

    const channelClause = channel ? sql`AND pf.channel = ${channel}` : sql``;
    const groupExpr =
      groupBy === "campaign" ? sql`COALESCE(pf.campaign_id, '(ingen)')` :
      groupBy === "day" ? sql`pf.day::text` :
      sql`pf.channel`;

    const rows = (await db.execute(sql`
      SELECT
        ${groupExpr} AS bucket,
        pf.channel AS channel,
        MAX(pf.campaign_name) AS campaign_name,
        COALESCE(SUM(pf.revenue_ore), 0)::bigint AS revenue_ore,
        COALESCE(SUM(pf.cogs_ore + pf.shipping_cost_ore + pf.psp_fee_ore + pf.returns_cost_ore), 0)::bigint AS variable_cost_ore,
        COALESCE(SUM(pf.attributed_ad_spend_ore), 0)::bigint AS ad_spend_ore,
        COALESCE(SUM(pf.refunds_ore), 0)::bigint AS refunds_ore,
        COALESCE(SUM(pf.units), 0)::int AS units,
        COALESCE(SUM(pf.orders_count), 0)::int AS orders
      FROM profit_facts pf
      WHERE ${clause}
        AND pf.day >= (now()::date - (${days} || ' days')::interval)::date
        ${channelClause}
      GROUP BY bucket, pf.channel
      ORDER BY revenue_ore DESC
      LIMIT 500
    `)).rows as unknown as Array<Record<string, string | number>>;

    const items = rows.map((r) => {
      const revenue = Number(r.revenue_ore);
      const cost = Number(r.variable_cost_ore);
      const ad = Number(r.ad_spend_ore);
      const refunds = Number(r.refunds_ore);
      const orders = Number(r.orders);
      const contribOre = revenue - cost - refunds;
      const netOre = contribOre - ad;
      return {
        bucket: r.bucket,
        channel: r.channel,
        campaignName: r.campaign_name,
        revenueOre: revenue,
        variableCostOre: cost,
        refundsOre: refunds,
        adSpendOre: ad,
        contributionMarginOre: contribOre,
        netProfitOre: netOre,
        orders,
        units: Number(r.units),
        roas: ad > 0 ? revenue / ad : null,
        mer: ad > 0 ? revenue / ad : null,
        ncacOre: orders > 0 ? Math.round(ad / orders) : null,
      };
    });

    res.json({ days, groupBy, items });
  } catch (err) {
    logger.error("ProfitDashboard", "blended failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente blended-rapport" });
  }
}

// ---------------------------------------------------------------------------
// SKU-profitt-tabell — netto-profitt per SKU siste N uker.
// ---------------------------------------------------------------------------
async function getSkuProfit(req: Request, res: Response) {
  try {
    const days = clampDays(req, 28);
    const { clause } = tenantFilter(req);
    const rows = (await db.execute(sql`
      SELECT
        pf.product_id,
        MAX(pf.sku) AS sku,
        MAX(pf.product_name) AS product_name,
        COALESCE(SUM(pf.units), 0)::int AS units,
        COALESCE(SUM(pf.orders_count), 0)::int AS orders,
        COALESCE(SUM(pf.revenue_ore), 0)::bigint AS revenue_ore,
        COALESCE(SUM(pf.cogs_ore), 0)::bigint AS cogs_ore,
        COALESCE(SUM(pf.shipping_cost_ore), 0)::bigint AS shipping_ore,
        COALESCE(SUM(pf.psp_fee_ore), 0)::bigint AS psp_fee_ore,
        COALESCE(SUM(pf.refunds_ore), 0)::bigint AS refunds_ore,
        COALESCE(SUM(pf.returns_cost_ore), 0)::bigint AS returns_cost_ore,
        COALESCE(SUM(pf.attributed_ad_spend_ore), 0)::bigint AS ad_spend_ore
      FROM profit_facts pf
      WHERE ${clause}
        AND pf.product_id IS NOT NULL
        AND pf.day >= (now()::date - (${days} || ' days')::interval)::date
      GROUP BY pf.product_id
    `)).rows as unknown as Array<Record<string, string | number | null>>;

    const items = rows.map((r) => {
      const revenue = Number(r.revenue_ore);
      const cogs = Number(r.cogs_ore);
      const ship = Number(r.shipping_ore);
      const psp = Number(r.psp_fee_ore);
      const refunds = Number(r.refunds_ore);
      const retCost = Number(r.returns_cost_ore);
      const ad = Number(r.ad_spend_ore);
      const netOre = revenue - cogs - ship - psp - refunds - retCost - ad;
      return {
        productId: r.product_id,
        sku: r.sku,
        productName: r.product_name,
        units: Number(r.units),
        orders: Number(r.orders),
        revenueOre: revenue,
        cogsOre: cogs,
        shippingOre: ship,
        pspFeeOre: psp,
        refundsOre: refunds,
        returnsCostOre: retCost,
        adSpendOre: ad,
        netProfitOre: netOre,
        marginPct: revenue > 0 ? (netOre / revenue) * 100 : 0,
      };
    });
    items.sort((a, b) => b.netProfitOre - a.netProfitOre);
    res.json({ days, items });
  } catch (err) {
    logger.error("ProfitDashboard", "sku failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente SKU-profitt" });
  }
}

// ---------------------------------------------------------------------------
// Cohort-LTV — kohorter etter første-kjøp-måned, kumulativ revenue pr.
// måned-siden. Lest fra orders direkte (vi har RLS der), filtrert via
// withTenantScope.
// ---------------------------------------------------------------------------
async function getCohortLtv(req: Request, res: Response) {
  try {
    const ctx = req.tenantContext;
    if (!ctx?.tenantId && !isPlatformSuperadmin(req)) return res.json({ cohorts: [] });
    const channel = req.query.channel ? String(req.query.channel) : null;
    const firstProduct = req.query.firstProduct ? String(req.query.firstProduct) : null;
    const months = Math.max(3, Math.min(24, parseInt(String(req.query.months ?? 12), 10) || 12));

    // Vi bygger CTE-en for "første ordre per kunde" og filtrerer på
    // akkvisisjons-kanal og første-produkt (krav i task #3015 "Done looks like").
    const tenantClause = isPlatformSuperadmin(req) ? sql`TRUE` : sql`o.tenant_id = ${ctx!.tenantId}`;
    const channelClause = channel ? sql`AND o.utm_source = ${channel}` : sql``;
    const firstProductJoin = firstProduct
      ? sql`JOIN order_items oi_first ON oi_first.order_id = fo.first_order_id AND oi_first.product_id = ${firstProduct}`
      : sql``;

    const result = ctx?.tenantId
      ? await withTenantScope(ctx.tenantId, async (tx) => tx.execute(sql`
          WITH first_order AS (
            SELECT
              o.customer_id,
              DATE_TRUNC('month', MIN(o.created_at))::date AS cohort_month,
              (ARRAY_AGG(o.id ORDER BY o.created_at ASC))[1] AS first_order_id
            FROM orders o
            WHERE ${tenantClause} AND o.customer_id IS NOT NULL
              ${channelClause}
              AND o.created_at >= (now()::date - (${months} || ' months')::interval)
            GROUP BY o.customer_id
          ),
          first_order_filtered AS (
            SELECT fo.customer_id, fo.cohort_month, fo.first_order_id
            FROM first_order fo
            ${firstProductJoin}
          )
          SELECT
            fo.cohort_month::text AS cohort,
            FLOOR(EXTRACT(EPOCH FROM (o.created_at - fo.cohort_month::timestamp)) / (86400 * 30))::int AS months_since,
            COUNT(DISTINCT o.customer_id)::int AS customers,
            COALESCE(SUM(o.order_value), 0)::bigint AS revenue_ore
          FROM first_order_filtered fo
          JOIN orders o ON o.customer_id = fo.customer_id
          WHERE ${tenantClause}
          GROUP BY fo.cohort_month, months_since
          ORDER BY fo.cohort_month DESC, months_since ASC
        `))
      : await db.execute(sql`
          WITH first_order AS (
            SELECT
              o.customer_id,
              DATE_TRUNC('month', MIN(o.created_at))::date AS cohort_month,
              (ARRAY_AGG(o.id ORDER BY o.created_at ASC))[1] AS first_order_id
            FROM orders o WHERE o.customer_id IS NOT NULL
              ${channelClause}
              AND o.created_at >= (now()::date - (${months} || ' months')::interval)
            GROUP BY o.customer_id
          ),
          first_order_filtered AS (
            SELECT fo.customer_id, fo.cohort_month, fo.first_order_id
            FROM first_order fo
            ${firstProductJoin}
          )
          SELECT fo.cohort_month::text AS cohort,
                 FLOOR(EXTRACT(EPOCH FROM (o.created_at - fo.cohort_month::timestamp)) / (86400 * 30))::int AS months_since,
                 COUNT(DISTINCT o.customer_id)::int AS customers,
                 COALESCE(SUM(o.order_value), 0)::bigint AS revenue_ore
          FROM first_order_filtered fo
          JOIN orders o ON o.customer_id = fo.customer_id
          GROUP BY fo.cohort_month, months_since ORDER BY fo.cohort_month DESC, months_since ASC
        `);
    const rows = result.rows as unknown as Array<{ cohort: string; months_since: number; customers: number; revenue_ore: string }>;

    const cohorts = new Map<string, { cohort: string; customers: number; cells: Record<number, number> }>();
    for (const r of rows) {
      const c = cohorts.get(r.cohort) ?? { cohort: r.cohort, customers: 0, cells: {} };
      if (r.months_since === 0) c.customers = Number(r.customers);
      c.cells[r.months_since] = Number(r.revenue_ore);
      cohorts.set(r.cohort, c);
    }
    // Kumulativ revenue per kunde.
    const out = Array.from(cohorts.values()).map((c) => {
      const cumulativeOre: Record<number, number> = {};
      let running = 0;
      const indices = Object.keys(c.cells).map(Number).sort((a, b) => a - b);
      for (const i of indices) {
        running += c.cells[i];
        cumulativeOre[i] = c.customers > 0 ? Math.round(running / c.customers) : 0;
      }
      return { cohort: c.cohort, customers: c.customers, cumulativeRevenuePerCustomerOre: cumulativeOre };
    });
    res.json({ months, channel, firstProduct, cohorts: out });
  } catch (err) {
    logger.error("ProfitDashboard", "cohort-ltv failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente cohort-LTV" });
  }
}

// ---------------------------------------------------------------------------
// AI-insights: hent siste versjonerte artefakt + støtte for manuell re-gen.
// ---------------------------------------------------------------------------
async function getInsights(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId) return res.json({ items: [] });
  const rows = (await db.execute(sql`
    SELECT id, period_start, period_end, version, model, body_md, created_at
    FROM ai_artifacts
    WHERE tenant_id = ${ctx.tenantId} AND kind = 'profit_insights_weekly'
    ORDER BY period_end DESC, version DESC
    LIMIT 8
  `)).rows;
  res.json({ items: rows });
}

async function postRegenInsights(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId) return res.status(400).json({ error: "Mangler tenant-kontekst" });
  try {
    const r = await generateInsightsForTenant(ctx.tenantId);
    res.json({ ok: true, ...r });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
}

// ---------------------------------------------------------------------------
// Alarm-regler — CRUD.
// ---------------------------------------------------------------------------
const ruleInputSchema = z.object({
  name: z.string().min(1).max(120),
  metric: z.enum(PROFIT_ALERT_METRICS),
  operator: z.enum(PROFIT_ALERT_OPERATORS),
  threshold: z.coerce.number(),
  windowDays: z.coerce.number().int().min(1).max(90).default(7),
  scope: z.enum(PROFIT_ALERT_SCOPES).default("tenant"),
  scopeFilter: z.record(z.unknown()).optional(),
  consecutivePeriods: z.coerce.number().int().min(1).max(10).default(1),
  active: z.boolean().default(true),
  notes: z.string().max(500).optional(),
});

async function listRules(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId && !isPlatformSuperadmin(req)) return res.json({ rules: [] });
  // Også her: hasImplicitCrossOrg ≠ cross-tenant. Bare platform-superadmin
  // får se rules fra andre tenants.
  const where = isPlatformSuperadmin(req) ? sql`TRUE` : sql`tenant_id = ${ctx!.tenantId}`;
  const rows = (await db.execute(sql`
    SELECT id, tenant_id, name, metric, operator, threshold, window_days, scope,
           scope_filter, consecutive_periods, active, notes,
           created_at, last_evaluated_at, last_triggered_at
    FROM profit_alert_rules
    WHERE ${where}
    ORDER BY active DESC, created_at DESC
  `)).rows;
  res.json({ rules: rows });
}

async function createRule(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId) return res.status(400).json({ error: "Mangler tenant-kontekst" });
  const parsed = ruleInputSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Ugyldig input", details: parsed.error.flatten() });
  const v = parsed.data;
  const userId = (req as Request & { user?: { id?: string } }).user?.id ?? null;
  const result = await db.execute(sql`
    INSERT INTO profit_alert_rules
      (tenant_id, name, metric, operator, threshold, window_days, scope, scope_filter,
       consecutive_periods, active, notes, created_by)
    VALUES
      (${ctx.tenantId}, ${v.name}, ${v.metric}, ${v.operator}, ${v.threshold},
       ${v.windowDays}, ${v.scope}, ${JSON.stringify(v.scopeFilter ?? {})}::jsonb,
       ${v.consecutivePeriods}, ${v.active}, ${v.notes ?? null}, ${userId})
    RETURNING id
  `);
  res.json({ id: (result.rows[0] as { id: string }).id });
}

async function updateRule(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId) return res.status(400).json({ error: "Mangler tenant-kontekst" });
  const id = String(req.params.id);
  const parsed = ruleInputSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Ugyldig input" });
  const v = parsed.data;
  await db.execute(sql`
    UPDATE profit_alert_rules SET
      name = COALESCE(${v.name ?? null}, name),
      metric = COALESCE(${v.metric ?? null}, metric),
      operator = COALESCE(${v.operator ?? null}, operator),
      threshold = COALESCE(${v.threshold ?? null}, threshold),
      window_days = COALESCE(${v.windowDays ?? null}, window_days),
      scope = COALESCE(${v.scope ?? null}, scope),
      scope_filter = COALESCE(${v.scopeFilter ? JSON.stringify(v.scopeFilter) : null}::jsonb, scope_filter),
      consecutive_periods = COALESCE(${v.consecutivePeriods ?? null}, consecutive_periods),
      active = COALESCE(${v.active ?? null}, active),
      notes = COALESCE(${v.notes ?? null}, notes)
    WHERE id = ${id} AND tenant_id = ${ctx.tenantId}
  `);
  res.json({ ok: true });
}

async function deleteRule(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId) return res.status(400).json({ error: "Mangler tenant-kontekst" });
  const id = String(req.params.id);
  await db.execute(sql`DELETE FROM profit_alert_rules WHERE id = ${id} AND tenant_id = ${ctx.tenantId}`);
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
// Manuell re-snapshot (admin trigger).
// ---------------------------------------------------------------------------
async function postSnapshotDay(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx?.tenantId) return res.status(400).json({ error: "Mangler tenant-kontekst" });
  const day = String(req.body?.day ?? "").match(/^\d{4}-\d{2}-\d{2}$/) ? String(req.body.day) : null;
  if (!day) return res.status(400).json({ error: "Mangler/ugyldig 'day' (YYYY-MM-DD)" });
  const modelInput = String(req.body?.model ?? "last_touch");
  const model = (ATTRIBUTION_MODELS as readonly string[]).includes(modelInput) ? modelInput as (typeof ATTRIBUTION_MODELS)[number] : "last_touch";
  try {
    const r = await snapshotProfitFactsForTenantDay({ tenantId: ctx.tenantId, day, model });
    res.json({ ok: true, ...r });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
}

// ---------------------------------------------------------------------------
// CSV-eksport av profit_facts (regnskap).
// ---------------------------------------------------------------------------
async function exportCsv(req: Request, res: Response) {
  const days = clampDays(req, 30, 365);
  const { clause } = tenantFilter(req);
  const rows = (await db.execute(sql`
    SELECT pf.tenant_id, pf.day, pf.channel, pf.campaign_id, pf.campaign_name,
           pf.product_id, pf.sku, pf.product_name,
           pf.units, pf.orders_count, pf.revenue_ore, pf.cogs_ore,
           pf.shipping_cost_ore, pf.psp_fee_ore, pf.refunds_ore, pf.returns_cost_ore,
           pf.attributed_ad_spend_ore, pf.attribution_model
    FROM profit_facts pf
    WHERE ${clause}
      AND pf.day >= (now()::date - (${days} || ' days')::interval)::date
    ORDER BY pf.day DESC, pf.channel
  `)).rows as unknown as Array<Record<string, string | number | null>>;

  const header = [
    "tenant_id","day","channel","campaign_id","campaign_name","product_id","sku","product_name",
    "units","orders_count","revenue_ore","cogs_ore","shipping_cost_ore","psp_fee_ore",
    "refunds_ore","returns_cost_ore","attributed_ad_spend_ore","attribution_model",
  ];
  const escape = (v: string | number | null | undefined) =>
    v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const lines = [header.join(",")];
  for (const r of rows) lines.push(header.map((h) => escape(r[h])).join(","));

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="profit_facts_${days}d.csv"`);
  res.send(lines.join("\n"));
}

// ---------------------------------------------------------------------------
// PDF månedsrapport — sammendrag av blended + topp/bunn-SKUer.
// ---------------------------------------------------------------------------
async function exportPdf(req: Request, res: Response) {
  const days = clampDays(req, 30, 90);
  const { clause } = tenantFilter(req);
  const blended = (await db.execute(sql`
    SELECT pf.channel,
           COALESCE(SUM(pf.revenue_ore), 0)::bigint AS revenue_ore,
           COALESCE(SUM(pf.attributed_ad_spend_ore), 0)::bigint AS ad_spend_ore,
           COALESCE(SUM(pf.orders_count), 0)::int AS orders
    FROM profit_facts pf
    WHERE ${clause}
      AND pf.day >= (now()::date - (${days} || ' days')::interval)::date
    GROUP BY pf.channel ORDER BY revenue_ore DESC
  `)).rows as unknown as Array<{ channel: string; revenue_ore: string; ad_spend_ore: string; orders: number }>;
  const skuTop = (await db.execute(sql`
    SELECT MAX(pf.sku) AS sku, MAX(pf.product_name) AS name,
           COALESCE(SUM(pf.revenue_ore - pf.cogs_ore - pf.shipping_cost_ore - pf.psp_fee_ore
             - pf.refunds_ore - pf.returns_cost_ore - pf.attributed_ad_spend_ore), 0)::bigint AS net_ore
    FROM profit_facts pf
    WHERE ${clause}
      AND pf.product_id IS NOT NULL
      AND pf.day >= (now()::date - (${days} || ' days')::interval)::date
    GROUP BY pf.product_id ORDER BY net_ore DESC LIMIT 10
  `)).rows as unknown as Array<{ sku: string; name: string; net_ore: string }>;

  const doc = new PDFDocument({ size: "A4", margin: 50 });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="lonnsomhets-rapport_${days}d.pdf"`);
  doc.pipe(res);
  doc.fontSize(18).text(`Lønnsomhets-rapport — siste ${days} dager`, { align: "left" });
  doc.moveDown().fontSize(10).text(`Generert ${new Date().toLocaleString("nb-NO")}`);
  doc.moveDown().fontSize(14).text("Per kanal");
  doc.moveDown(0.5).fontSize(10);
  for (const r of blended) {
    const rev = Number(r.revenue_ore) / 100;
    const ad = Number(r.ad_spend_ore) / 100;
    const roas = ad > 0 ? (rev / ad).toFixed(2) : "∞";
    const ncac = r.orders > 0 ? Math.round(ad / r.orders) : 0;
    doc.text(`${r.channel.padEnd(10)}  revenue ${rev.toLocaleString("nb-NO")} kr   ad-spend ${ad.toLocaleString("nb-NO")} kr   ROAS ${roas}   nCAC ${ncac} kr   ordrer ${r.orders}`);
  }
  doc.moveDown().fontSize(14).text("Topp 10 SKUer (netto-profitt)");
  doc.moveDown(0.5).fontSize(10);
  for (const r of skuTop) {
    const net = Number(r.net_ore) / 100;
    doc.text(`${(r.sku ?? "(uten SKU)").padEnd(20)}  ${r.name ?? ""}  ${net.toLocaleString("nb-NO")} kr`);
  }
  doc.end();
}

export function registerAdminProfitDashboardRoutes(app: Express) {
  app.use("/api/admin/profit-dashboard", tenantScopeMiddleware);
  app.get("/api/admin/profit-dashboard/blended", requireAdmin, getBlendedReport);
  app.get("/api/admin/profit-dashboard/sku", requireAdmin, getSkuProfit);
  app.get("/api/admin/profit-dashboard/cohort-ltv", requireAdmin, getCohortLtv);
  app.get("/api/admin/profit-dashboard/insights", requireAdmin, getInsights);
  app.post("/api/admin/profit-dashboard/insights/regenerate", requireAdmin, postRegenInsights);
  app.get("/api/admin/profit-dashboard/rules", requireAdmin, listRules);
  app.post("/api/admin/profit-dashboard/rules", requireAdmin, createRule);
  app.patch("/api/admin/profit-dashboard/rules/:id", requireAdmin, updateRule);
  app.delete("/api/admin/profit-dashboard/rules/:id", requireAdmin, deleteRule);
  app.post("/api/admin/profit-dashboard/snapshot", requireAdmin, postSnapshotDay);
  app.get("/api/admin/profit-dashboard/export.csv", requireAdmin, exportCsv);
  app.get("/api/admin/profit-dashboard/export.pdf", requireAdmin, exportPdf);
}
