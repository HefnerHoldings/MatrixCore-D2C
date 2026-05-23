// Task #2373 — Lønnsomhetsmotor Fase 2: rapport-API.
//
// Strict tenant-scoping via req.tenantContext. Superadmin / users med
// hasImplicitCrossOrg ser på tvers av tenants. Andre må ha en
// `tenantId` — uten matcher vi 0 rader (fail-closed).
//
// Aggregeringer over per-LINJE rader i `orders_actual_economics`
// (PK order_id + product_id), så produkt-/brand-rapporter er presise
// for ordre med flere produkter.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { tenantScopeMiddleware } from "../middleware/tenant-scope";
import { logger } from "../logger";
import {
  snapshotOrderEconomics,
  recomputeOrderEconomics,
  attachMarketingCac,
} from "../services/profit-engine/order-economics";

function days(req: Request, def = 30): number {
  const n = parseInt(String(req.query.days ?? def), 10);
  return Math.max(1, Math.min(365, isFinite(n) ? n : def));
}

interface ScopeFilter {
  tenantClause: ReturnType<typeof sql>;
  frontClause: ReturnType<typeof sql>;
  brandClause: ReturnType<typeof sql>;
  channelClause: ReturnType<typeof sql>;
  fulfillmentClause: ReturnType<typeof sql>;
  cycleClause: ReturnType<typeof sql>;
}

function buildScope(req: Request): ScopeFilter {
  const ctx = req.tenantContext;
  // Superadmin / cross-org-implicit ser alle tenants. Ellers strict =.
  const tenantClause = ctx?.hasImplicitCrossOrg
    ? sql`TRUE`
    : ctx?.tenantId
      ? sql`e.tenant_id = ${ctx.tenantId}`
      : sql`FALSE`; // fail-closed
  const frontClause = req.query.frontId ? sql`e.front_id = ${String(req.query.frontId)}` : sql`TRUE`;
  const brandClause = req.query.brandId ? sql`e.brand_id = ${String(req.query.brandId)}` : sql`TRUE`;
  const channelClause = req.query.channel ? sql`e.channel = ${String(req.query.channel)}` : sql`TRUE`;
  const fulfillmentClause = req.query.fulfillmentMethod
    ? sql`e.fulfillment_method = ${String(req.query.fulfillmentMethod)}`
    : sql`TRUE`;
  const cycle = req.query.cycle ? String(req.query.cycle) : "";
  const cycleClause =
    cycle === "1" ? sql`e.cycle_index = 1` :
    cycle === "2+" ? sql`e.cycle_index >= 2` :
    cycle === "none" ? sql`e.cycle_index IS NULL` :
    sql`TRUE`;
  return { tenantClause, frontClause, brandClause, channelClause, fulfillmentClause, cycleClause };
}

async function getProductsReport(req: Request, res: Response) {
  try {
    const s = buildScope(req);
    const since = new Date(Date.now() - days(req) * 24 * 60 * 60 * 1000);
    const includeAllMissingCost = String(req.query.includeAllMissingCost ?? "") === "true";
    // Task #3100 — flagg per-rad når produktet mangler innkjøpspris.
    // Da blir cogs_ore = 0 og marginen ser kunstig høy ut (ofte ~100%).
    // UI skal vise en eksplisitt advarsel og lenke til PIM i stedet for
    // å late som om tallet er korrekt. Vi sjekker products.cost_price_ore
    // (nåværende verdi) slik at advarselen forsvinner så snart redaktør
    // har fylt inn.
    const rows = await db.execute(sql`
      SELECT
        e.product_id,
        COALESCE(p.name, '(ukjent)') AS name,
        p.slug,
        SUM(e.quantity)::int AS units_sold,
        COUNT(DISTINCT e.order_id)::int AS order_count,
        SUM(e.gross_revenue_ore)::bigint AS revenue,
        SUM(e.total_cost_ore)::bigint AS cost,
        SUM(e.contribution_margin_ore)::bigint AS margin,
        AVG(e.contribution_margin_pct)::numeric(10,2) AS avg_margin_pct,
        SUM(e.return_cost_ore)::bigint AS return_cost,
        SUM(e.estimated_margin_ore)::bigint AS estimated_margin,
        (SUM(e.contribution_margin_ore) - COALESCE(SUM(e.estimated_margin_ore),0))::bigint AS diff_vs_estimate,
        (p.cost_price_ore IS NULL OR p.cost_price_ore <= 0) AS missing_cost_price,
        COALESCE(p.cost_price_ore, 0)::bigint AS current_cost_price_ore
      FROM orders_actual_economics e
      LEFT JOIN products p ON p.id = e.product_id
      WHERE ${s.tenantClause}
        AND ${s.frontClause} AND ${s.brandClause}
        AND ${s.channelClause} AND ${s.fulfillmentClause} AND ${s.cycleClause}
        AND e.computed_at >= ${since}
      GROUP BY e.product_id, p.name, p.slug, p.cost_price_ore
      ORDER BY margin DESC NULLS LAST
      LIMIT 500
    `);
    const all = rows.rows as Array<Record<string, unknown>>;

    // Task #3122 — Inkluder også produkter som mangler innkjøpspris men ikke
    // har salg i rapport-perioden, slik at PIM-listen får komplett katalog-
    // oversikt. Strict tenant-scope (samme regler som buildScope) og
    // valgfritt brand-filter; front-filter gjelder ikke siden products ikke
    // har front_id (produktet kan selges via flere fronts).
    if (includeAllMissingCost) {
      const ctx = req.tenantContext;
      const pTenantClause = ctx?.hasImplicitCrossOrg
        ? sql`TRUE`
        : ctx?.tenantId
          ? sql`p.tenant_id = ${ctx.tenantId}`
          : sql`FALSE`;
      const pBrandClause = req.query.brandId ? sql`p.brand_id = ${String(req.query.brandId)}` : sql`TRUE`;
      const existingIds = new Set(all.map((r) => String(r.product_id)).filter(Boolean));
      const missingExtra = await db.execute(sql`
        SELECT
          p.id AS product_id,
          COALESCE(p.name, '(ukjent)') AS name,
          p.slug,
          0::int AS units_sold,
          0::int AS order_count,
          0::bigint AS revenue,
          0::bigint AS cost,
          0::bigint AS margin,
          NULL::numeric(10,2) AS avg_margin_pct,
          0::bigint AS return_cost,
          0::bigint AS estimated_margin,
          0::bigint AS diff_vs_estimate,
          TRUE AS missing_cost_price,
          COALESCE(p.cost_price_ore, 0)::bigint AS current_cost_price_ore,
          FALSE AS has_sales
        FROM products p
        WHERE ${pTenantClause}
          AND ${pBrandClause}
          AND (p.cost_price_ore IS NULL OR p.cost_price_ore <= 0)
          AND COALESCE(p.master_status, '') <> 'archived'
          AND COALESCE(p.status, '') <> 'archived'
        ORDER BY p.name ASC
        LIMIT 1000
      `);
      for (const row of missingExtra.rows as Array<Record<string, unknown>>) {
        const pid = String(row.product_id ?? "");
        if (pid && !existingIds.has(pid)) {
          all.push(row);
          existingIds.add(pid);
        }
      }
      // Marker eksisterende rader med has_sales=true så UI kan skille.
      for (const row of all) {
        if (row.has_sales === undefined) row.has_sales = Number(row.units_sold ?? 0) > 0;
      }
    }

    const missingCount = all.filter((r) => r.missing_cost_price === true && r.product_id != null).length;
    res.json({
      products: all,
      top10: all.filter((r) => r.has_sales !== false).slice(0, 10),
      bottom10: [...all].filter((r) => r.has_sales !== false).sort((a, b) => Number(a.margin ?? 0) - Number(b.margin ?? 0)).slice(0, 10),
      missingCostPriceCount: missingCount,
    });
  } catch (err) {
    logger.error("ProfitReport", "products failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bygge produkt-rapport" });
  }
}

async function getChannelsReport(req: Request, res: Response) {
  try {
    const s = buildScope(req);
    const since = new Date(Date.now() - days(req) * 24 * 60 * 60 * 1000);
    const rows = await db.execute(sql`
      SELECT
        e.channel,
        CASE
          WHEN e.cycle_index = 1 THEN '1'
          WHEN e.cycle_index >= 2 THEN '2+'
          ELSE NULL
        END AS cycle_bucket,
        COUNT(DISTINCT e.order_id)::int AS order_count,
        SUM(e.gross_revenue_ore)::bigint AS revenue,
        SUM(e.total_cost_ore)::bigint AS cost,
        SUM(e.contribution_margin_ore)::bigint AS margin,
        AVG(e.contribution_margin_pct)::numeric(10,2) AS avg_margin_pct,
        SUM(e.marketing_cac_ore)::bigint AS marketing_cac,
        SUM(e.return_cost_ore)::bigint AS return_cost
      FROM orders_actual_economics e
      WHERE ${s.tenantClause}
        AND ${s.frontClause} AND ${s.brandClause}
        AND ${s.channelClause} AND ${s.fulfillmentClause} AND ${s.cycleClause}
        AND e.computed_at >= ${since}
      GROUP BY e.channel, cycle_bucket
      ORDER BY margin DESC NULLS LAST
    `);
    res.json({ channels: rows.rows });
  } catch (err) {
    logger.error("ProfitReport", "channels failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bygge kanal-rapport" });
  }
}

async function getFulfillmentReport(req: Request, res: Response) {
  try {
    const s = buildScope(req);
    const since = new Date(Date.now() - days(req) * 24 * 60 * 60 * 1000);
    const rows = await db.execute(sql`
      SELECT
        e.fulfillment_method,
        COUNT(DISTINCT e.order_id)::int AS order_count,
        SUM(e.gross_revenue_ore)::bigint AS revenue,
        SUM(e.fulfillment_ore + e.outbound_freight_ore)::bigint AS fulfillment_total,
        SUM(e.contribution_margin_ore)::bigint AS margin,
        AVG(e.contribution_margin_pct)::numeric(10,2) AS avg_margin_pct
      FROM orders_actual_economics e
      WHERE ${s.tenantClause}
        AND ${s.frontClause} AND ${s.brandClause}
        AND ${s.channelClause} AND ${s.fulfillmentClause} AND ${s.cycleClause}
        AND e.computed_at >= ${since}
      GROUP BY e.fulfillment_method
      ORDER BY margin DESC NULLS LAST
    `);
    res.json({ fulfillment: rows.rows });
  } catch (err) {
    logger.error("ProfitReport", "fulfillment failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bygge fulfillment-rapport" });
  }
}

async function getErosionReport(req: Request, res: Response) {
  try {
    const s = buildScope(req);
    const productId = req.query.productId ? String(req.query.productId) : null;
    const since = new Date(Date.now() - days(req, 90) * 24 * 60 * 60 * 1000);
    const rows = await db.execute(sql`
      SELECT
        DATE_TRUNC('day', e.computed_at)::date AS day,
        SUM(e.contribution_margin_ore)::bigint AS actual_margin,
        SUM(COALESCE(e.estimated_margin_ore,0))::bigint AS estimated_margin,
        AVG(e.contribution_margin_pct)::numeric(10,2) AS avg_actual_pct,
        AVG(COALESCE(e.estimated_margin_pct,0))::numeric(10,2) AS avg_estimated_pct,
        COUNT(DISTINCT e.order_id)::int AS order_count
      FROM orders_actual_economics e
      WHERE ${s.tenantClause}
        AND ${s.frontClause} AND ${s.brandClause}
        AND ${s.channelClause} AND ${s.fulfillmentClause} AND ${s.cycleClause}
        AND e.computed_at >= ${since}
        ${productId ? sql`AND e.product_id = ${productId}` : sql``}
      GROUP BY day
      ORDER BY day ASC
    `);
    res.json({ erosion: rows.rows });
  } catch (err) {
    logger.error("ProfitReport", "erosion failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bygge erosjons-rapport" });
  }
}

async function getReturnLossReport(req: Request, res: Response) {
  try {
    const s = buildScope(req);
    const since = new Date(Date.now() - days(req) * 24 * 60 * 60 * 1000);
    const rows = await db.execute(sql`
      SELECT
        e.product_id,
        COALESCE(p.name, '(ukjent)') AS name,
        p.slug,
        SUM(e.return_cost_ore)::bigint AS return_cost,
        SUM(e.return_reserve_ore)::bigint AS return_reserve,
        COUNT(DISTINCT e.order_id)::int AS order_count,
        COUNT(DISTINCT CASE WHEN e.return_cost_ore > 0 THEN e.order_id END)::int AS orders_with_return
      FROM orders_actual_economics e
      LEFT JOIN products p ON p.id = e.product_id
      WHERE ${s.tenantClause}
        AND ${s.frontClause} AND ${s.brandClause}
        AND ${s.channelClause} AND ${s.fulfillmentClause} AND ${s.cycleClause}
        AND e.computed_at >= ${since}
      GROUP BY e.product_id, p.name, p.slug
      HAVING SUM(e.return_cost_ore) > 0
      ORDER BY return_cost DESC
      LIMIT 100
    `);
    res.json({ returns: rows.rows });
  } catch (err) {
    logger.error("ProfitReport", "returns failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bygge retur-rapport" });
  }
}

async function getFiltersMeta(req: Request, res: Response) {
  try {
    const ctx = req.tenantContext;
    const tenantClause = ctx?.hasImplicitCrossOrg
      ? sql`TRUE`
      : ctx?.tenantId
        ? sql`tenant_id = ${ctx.tenantId}`
        : sql`FALSE`;
    const fronts = await db.execute(sql`
      SELECT id, name, slug FROM fronts WHERE ${tenantClause} ORDER BY name ASC LIMIT 100
    `);
    const brands = await db.execute(sql`
      SELECT id, name, slug FROM brands WHERE ${tenantClause} ORDER BY name ASC LIMIT 100
    `);
    res.json({ fronts: fronts.rows, brands: brands.rows });
  } catch (err) {
    logger.error("ProfitReport", "filters-meta failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente filter-data" });
  }
}

async function exportCsv(req: Request, res: Response) {
  try {
    const s = buildScope(req);
    const since = new Date(Date.now() - days(req) * 24 * 60 * 60 * 1000);
    const rows = await db.execute(sql`
      SELECT
        e.order_id,
        o.created_at,
        o.country_code,
        e.front_id,
        e.brand_id,
        e.channel,
        e.fulfillment_method,
        e.cycle_index,
        e.product_id,
        e.quantity,
        e.gross_revenue_ore,
        e.vat_ore,
        e.cogs_ore,
        e.inbound_freight_ore,
        e.fulfillment_ore,
        e.outbound_freight_ore,
        e.psp_fee_ore,
        e.marketing_cac_ore,
        e.return_cost_ore,
        e.contribution_margin_ore,
        e.contribution_margin_pct
      FROM orders_actual_economics e
      LEFT JOIN orders o ON o.id = e.order_id
      WHERE ${s.tenantClause}
        AND ${s.frontClause} AND ${s.brandClause}
        AND ${s.channelClause} AND ${s.fulfillmentClause} AND ${s.cycleClause}
        AND e.computed_at >= ${since}
      ORDER BY o.created_at DESC
      LIMIT 50000
    `);
    const cols: Array<[string, string]> = [
      ["order_id","order_id"], ["created_at","created_at"], ["country","country_code"],
      ["front_id","front_id"], ["brand_id","brand_id"],
      ["channel","channel"], ["fulfillment","fulfillment_method"], ["cycle","cycle_index"],
      ["product_id","product_id"], ["quantity","quantity"],
      ["gross_revenue_ore","gross_revenue_ore"], ["vat_ore","vat_ore"],
      ["cogs_ore","cogs_ore"], ["inbound_freight_ore","inbound_freight_ore"],
      ["fulfillment_ore","fulfillment_ore"], ["outbound_freight_ore","outbound_freight_ore"],
      ["psp_fee_ore","psp_fee_ore"], ["marketing_cac_ore","marketing_cac_ore"],
      ["return_cost_ore","return_cost_ore"],
      ["contribution_margin_ore","contribution_margin_ore"],
      ["contribution_margin_pct","contribution_margin_pct"],
    ];
    const lines = [cols.map(([h]) => h).join(",")];
    for (const r of rows.rows as Record<string, unknown>[]) {
      lines.push(cols.map(([, k]) => {
        const v = r[k];
        if (v == null) return "";
        const sv = String(v);
        return /[",\n]/.test(sv) ? `"${sv.replace(/"/g, '""')}"` : sv;
      }).join(","));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="lonnsomhet-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(lines.join("\n"));
  } catch (err) {
    logger.error("ProfitReport", "csv failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke eksportere CSV" });
  }
}

async function postRecompute(req: Request, res: Response) {
  try {
    const orderId = String(req.body?.orderId ?? "");
    if (!orderId) return res.status(400).json({ error: "orderId mangler" });
    const result = await recomputeOrderEconomics(orderId);
    if (!result) return res.status(404).json({ error: "Ordre ikke funnet" });
    res.json({ snapshot: result });
  } catch (err) {
    logger.error("ProfitReport", "recompute failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke re-snapshotte ordre" });
  }
}

async function postSnapshot(req: Request, res: Response) {
  try {
    const orderId = String(req.body?.orderId ?? "");
    if (!orderId) return res.status(400).json({ error: "orderId mangler" });
    await attachMarketingCac(orderId).catch(() => null);
    const result = await snapshotOrderEconomics(orderId);
    if (!result) return res.status(404).json({ error: "Ordre ikke funnet" });
    res.json({ snapshot: result });
  } catch (err) {
    logger.error("ProfitReport", "snapshot failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke snapshotte ordre" });
  }
}

export function registerAdminProfitEngineReportRoutes(app: Express) {
  app.use("/api/admin/profit-engine/report", tenantScopeMiddleware);
  app.get("/api/admin/profit-engine/report/filters", requireAdmin, getFiltersMeta);
  app.get("/api/admin/profit-engine/report/products", requireAdmin, getProductsReport);
  app.get("/api/admin/profit-engine/report/channels", requireAdmin, getChannelsReport);
  app.get("/api/admin/profit-engine/report/fulfillment", requireAdmin, getFulfillmentReport);
  app.get("/api/admin/profit-engine/report/erosion", requireAdmin, getErosionReport);
  app.get("/api/admin/profit-engine/report/returns", requireAdmin, getReturnLossReport);
  app.get("/api/admin/profit-engine/report/export.csv", requireAdmin, exportCsv);
  app.post("/api/admin/profit-engine/report/snapshot", requireAdmin, postSnapshot);
  app.post("/api/admin/profit-engine/report/recompute", requireAdmin, postRecompute);
}
