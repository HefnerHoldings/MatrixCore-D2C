// Task #937 — Admin-rapport for on-site søk.
//
// Slår sammen `search_performed` (impressions) og `search_click` (klikk
// fra søkeresultat) fra `search_analytics_events` slik at editorer ser
// hvilke spørringer som faktisk leder til klikk og hvilke som returnerer
// treff men ingen klikker.
//
// Endepunkter:
//   GET /api/admin/reports/search-analytics
//     Returnerer topp-spørringer (siste 30 dager) med søk, klikk og CTR.
//
//   GET /api/admin/reports/search-analytics/queries/:queryNorm
//     Drill-down: hvilke produkter ble klikket for en gitt spørring.

import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin, currentSessionFrontId, userCanAccessFront } from "../auth";
import { logger } from "../logger";
import { ensureSearchAnalyticsEventsTable } from "../services/search-analytics-events-ensure";

interface TopQueryRow {
  queryNorm: string;
  queryText: string;
  searches: number;
  clicks: number;
  uniqueClickedProducts: number;
  ctr: number;
  lastSeen: string | null;
}

interface SearchAnalyticsResponse {
  rangeFrom: string;
  rangeTo: string;
  totals: {
    searches: number;
    clicks: number;
    uniqueQueries: number;
    ctr: number;
  };
  topQueries: TopQueryRow[];
  zeroClickQueries: TopQueryRow[];
}

interface QueryDrillDownRow {
  productSlug: string | null;
  productId: string | null;
  clicks: number;
  lastClickAt: string | null;
}

interface QueryDrillDownResponse {
  queryNorm: string;
  queryText: string;
  rangeFrom: string;
  rangeTo: string;
  searches: number;
  clicks: number;
  ctr: number;
  products: QueryDrillDownRow[];
}

function parseDate(value: unknown, fallback: Date): Date {
  if (typeof value === "string" && value.length > 0) {
    const parsed = new Date(value);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

function clampLimit(value: unknown, def: number, max: number): number {
  const n = typeof value === "string" ? parseInt(value, 10) : NaN;
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.min(n, max);
}

export function registerAdminSearchAnalyticsRoutes(app: Express): void {
  app.get("/api/admin/reports/search-analytics", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureSearchAnalyticsEventsTable();

      const now = new Date();
      const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const from = parseDate(req.query.from, defaultFrom);
      const to = parseDate(req.query.to, now);
      const limit = clampLimit(req.query.limit, 25, 200);

      // Front-scoping: en front-bundet admin ser kun events fra sin egen
      // front. Superadmin (uten frontId) ser alt, men kan eksplisitt
      // filtrere via ?frontId=<id> — vi validerer at hen faktisk har
      // tilgang før vi bruker verdien.
      const sessionFrontId = currentSessionFrontId(req);
      const requestedFrontId = typeof req.query.frontId === "string" && req.query.frontId.length > 0
        ? req.query.frontId
        : null;
      let frontFilter: string | null = sessionFrontId;
      if (requestedFrontId) {
        if (!userCanAccessFront(req, requestedFrontId)) {
          return res.status(403).json({ error: "front_access_denied" });
        }
        frontFilter = requestedFrontId;
      }

      const rowsResult = await db.execute(sql`
        SELECT query_norm,
               (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
               COUNT(DISTINCT product_slug) FILTER (WHERE event_name = 'search_click' AND product_slug IS NOT NULL)::int AS unique_clicked_products,
               MAX(created_at) AS last_seen
          FROM search_analytics_events
         WHERE created_at >= ${from} AND created_at < ${to}
           ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
         GROUP BY query_norm
      `);
      const rows = ((rowsResult as { rows?: Array<Record<string, unknown>> }).rows
        ?? (rowsResult as Array<Record<string, unknown>>)) as Array<Record<string, unknown>>;

      let totalSearches = 0;
      let totalClicks = 0;
      const allRows: TopQueryRow[] = rows.map((r) => {
        const searches = Number(r.searches ?? 0);
        const clicks = Number(r.clicks ?? 0);
        totalSearches += searches;
        totalClicks += clicks;
        const ctr = searches > 0 ? clicks / searches : 0;
        return {
          queryNorm: String(r.query_norm ?? r.queryNorm ?? ""),
          queryText: String(r.query_text ?? r.queryText ?? r.query_norm ?? ""),
          searches,
          clicks,
          uniqueClickedProducts: Number(r.unique_clicked_products ?? r.uniqueClickedProducts ?? 0),
          ctr,
          lastSeen: r.last_seen ? new Date(String(r.last_seen)).toISOString() : null,
        };
      });

      const topQueries = [...allRows]
        .sort((a, b) => (b.searches + b.clicks) - (a.searches + a.clicks))
        .slice(0, limit);

      // "No-click"-spørringer: hadde ≥ 1 søk, men 0 klikk. Sortert
      // synkende på antall søk så editorer ser de mest besøkte tomme
      // resultatene først (kandidater for synonym/ny kategori).
      const zeroClickQueries = allRows
        .filter((r) => r.searches > 0 && r.clicks === 0)
        .sort((a, b) => b.searches - a.searches)
        .slice(0, limit);

      const response: SearchAnalyticsResponse = {
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        totals: {
          searches: totalSearches,
          clicks: totalClicks,
          uniqueQueries: allRows.length,
          ctr: totalSearches > 0 ? totalClicks / totalSearches : 0,
        },
        topQueries,
        zeroClickQueries,
      };
      res.json(response);
    } catch (err) {
      logger.error("AdminSearchAnalytics", "report failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_report_failed" });
    }
  });

  app.get(
    "/api/admin/reports/search-analytics/queries/:queryNorm",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        await ensureSearchAnalyticsEventsTable();

        const now = new Date();
        const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        const from = parseDate(req.query.from, defaultFrom);
        const to = parseDate(req.query.to, now);
        const limit = clampLimit(req.query.limit, 50, 500);

        const queryNormRaw = String(req.params.queryNorm ?? "").trim().toLowerCase();
        if (!queryNormRaw || queryNormRaw.length > 256) {
          return res.status(400).json({ error: "invalid_query" });
        }

        // Samme front-scoping som summary-endepunktet.
        const sessionFrontId = currentSessionFrontId(req);
        const requestedFrontId = typeof req.query.frontId === "string" && req.query.frontId.length > 0
          ? req.query.frontId
          : null;
        let frontFilter: string | null = sessionFrontId;
        if (requestedFrontId) {
          if (!userCanAccessFront(req, requestedFrontId)) {
            return res.status(403).json({ error: "front_access_denied" });
          }
          frontFilter = requestedFrontId;
        }

        const totalsResult = await db.execute(sql`
          SELECT COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
                 (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text
            FROM search_analytics_events
           WHERE query_norm = ${queryNormRaw}
             AND created_at >= ${from} AND created_at < ${to}
             ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
        `);
        const totalsRows = ((totalsResult as { rows?: Array<Record<string, unknown>> }).rows
          ?? (totalsResult as Array<Record<string, unknown>>)) as Array<Record<string, unknown>>;
        const totals = totalsRows[0] ?? {};
        const searches = Number(totals.searches ?? 0);
        const clicks = Number(totals.clicks ?? 0);
        const queryText = String(totals.query_text ?? totals.queryText ?? queryNormRaw);

        const productsResult = await db.execute(sql`
          SELECT product_slug,
                 (ARRAY_AGG(product_id ORDER BY created_at DESC) FILTER (WHERE product_id IS NOT NULL))[1] AS product_id,
                 COUNT(*)::int AS clicks,
                 MAX(created_at) AS last_click_at
            FROM search_analytics_events
           WHERE query_norm = ${queryNormRaw}
             AND event_name = 'search_click'
             AND created_at >= ${from} AND created_at < ${to}
             ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
           GROUP BY product_slug
           ORDER BY clicks DESC
           LIMIT ${limit}
        `);
        const productRows = ((productsResult as { rows?: Array<Record<string, unknown>> }).rows
          ?? (productsResult as Array<Record<string, unknown>>)) as Array<Record<string, unknown>>;
        const products: QueryDrillDownRow[] = productRows.map((r) => ({
          productSlug: r.product_slug ? String(r.product_slug) : null,
          productId: r.product_id ? String(r.product_id) : null,
          clicks: Number(r.clicks ?? 0),
          lastClickAt: r.last_click_at ? new Date(String(r.last_click_at)).toISOString() : null,
        }));

        const response: QueryDrillDownResponse = {
          queryNorm: queryNormRaw,
          queryText,
          rangeFrom: from.toISOString(),
          rangeTo: to.toISOString(),
          searches,
          clicks,
          ctr: searches > 0 ? clicks / searches : 0,
          products,
        };
        res.json(response);
      } catch (err) {
        logger.error("AdminSearchAnalytics", "drill-down failed", { err: err instanceof Error ? err.message : String(err) });
        res.status(500).json({ error: "search_analytics_drill_down_failed" });
      }
    },
  );
}
