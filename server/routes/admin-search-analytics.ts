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
import { ensureSearchNoResultsTasksTable } from "../services/search-no-results-tasks-ensure";
// Task #2016 (SS-6) — AB-eksperimenter, bot-flagg og personalisering.
import {
  ensureSearchAbExperimentsTable,
  invalidateAbCache,
} from "../services/search-ab-experiments";
import {
  computeSearchAbVariantStats,
  SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
  SEARCH_AB_SIGNIFICANCE_ALPHA,
  twoPropZTest,
} from "../services/search-ab-significance";
import {
  searchAbExperiments,
  searchBotFlags,
  insertSearchAbExperimentSchema,
  SEARCH_AB_EXPERIMENT_STATUSES,
} from "@shared/schema/admin-modules";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import {
  getAutopilotNoResultsSettings,
  updateAutopilotNoResultsSettings,
  autopilotNoResultsSettingsInputSchema,
  runAutopilotNoResultsLoop,
} from "../scheduler/autopilot-no-results";

interface TopQueryRow {
  queryNorm: string;
  queryText: string;
  searches: number;
  clicks: number;
  uniqueClickedProducts: number;
  ctr: number;
  lastSeen: string | null;
  // Task #2076 — antall søk fra trending-widgetene (`trending` +
  // `trending_suggest`). Vises som egen kolonne i Topp-spørringer-fanen
  // slik at editorer ser hvilke spørringer trending-trafikken faktisk
  // konverterer på, uten å pivotere CSV.
  trendingSearches: number;
}

// Task #2076 — kilder som teller som "trending-trafikk" når vi
// aggregerer trendingSearches. Holdt sentralt så frontend og CSV deler
// definisjon.
const TRENDING_SOURCES = ["trending", "trending_suggest"] as const;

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

// ---------------------------------------------------------------------
// Task #2015 (SS-5) helpers — felles range/front-parsing for de utvidede
// dashbord-endepunktene. Periode-sammenligning støttes via valgfrie
// `compareFrom`/`compareTo` (samme format som `from`/`to`).
// ---------------------------------------------------------------------
function parseRangeFromQuery(req: Request, defaultDays = 30): { from: Date; to: Date } {
  const now = new Date();
  const def = new Date(now.getTime() - defaultDays * 24 * 60 * 60 * 1000);
  return { from: parseDate(req.query.from, def), to: parseDate(req.query.to, now) };
}
function parseCompareRangeFromQuery(req: Request): { from: Date; to: Date } | null {
  const f = req.query.compareFrom;
  const t = req.query.compareTo;
  if (typeof f !== "string" || typeof t !== "string" || !f || !t) return null;
  const from = parseDate(f, new Date(0));
  const to = parseDate(t, new Date(0));
  if (from.getTime() === 0 || to.getTime() === 0 || from >= to) return null;
  return { from, to };
}
function resolveFrontFilter(req: Request): { frontFilter: string | null; denied: boolean } {
  const sessionFrontId = currentSessionFrontId(req);
  const requested = typeof req.query.frontId === "string" && req.query.frontId.length > 0
    ? req.query.frontId : null;
  if (requested) {
    if (!userCanAccessFront(req, requested)) return { frontFilter: null, denied: true };
    return { frontFilter: requested, denied: false };
  }
  return { frontFilter: sessionFrontId, denied: false };
}
function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
interface SiteSearchOrdersAggregate { orders: number; revenue_ore: number }
async function fetchSiteSearchOrders(
  from: Date,
  to: Date,
  frontFilter: string | null,
): Promise<SiteSearchOrdersAggregate> {
  try {
    const r = await db.execute<SiteSearchOrdersAggregate>(sql`
      SELECT COUNT(*)::int AS orders,
             COALESCE(SUM(order_value), 0)::bigint AS revenue_ore
        FROM orders
       WHERE attribution_source = 'site_search'
         AND created_at >= ${from} AND created_at < ${to}
         ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
    `);
    const row = r.rows[0];
    return { orders: Number(row?.orders ?? 0), revenue_ore: Number(row?.revenue_ore ?? 0) };
  } catch (err) {
    logger.warn("AdminSearchAnalytics", "site_search attribution unavailable — degrading to zero", {
      err: err instanceof Error ? err.message : String(err),
    });
    return { orders: 0, revenue_ore: 0 };
  }
}

interface AuthedRequest extends Request {
  user?: { username?: string | null };
  session?: { user?: { username?: string | null } };
}
function getAckBy(req: Request): string | null {
  const r = req as AuthedRequest;
  return r.user?.username ?? r.session?.user?.username ?? null;
}

function csvRows(rows: Array<Record<string, unknown>>, columns: string[]): string {
  const head = columns.map(csvEscape).join(",");
  const body = rows.map((r) => columns.map((c) => csvEscape(r[c])).join(",")).join("\n");
  return `${head}\n${body}`;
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

      // Task #2076 — valgfritt `?source=`-filter. `trending` matcher både
      // Home-widgeten og modal-suggest-trendingene; alle andre verdier
      // brukes som eksakt match. `direct` mappes til NULL/`direct`-rader
      // siden eldre events ikke alltid satte `source`.
      const rawSource = typeof req.query.source === "string" ? req.query.source.trim() : "";
      const sourceFilterValues: string[] | null = rawSource
        ? (rawSource === "trending" ? [...TRENDING_SOURCES]
          : rawSource === "direct" ? ["direct"]
          : [rawSource])
        : null;
      const sourceFilterIncludesNull = sourceFilterValues?.includes("direct") ?? false;
      const sourceFilterSql = sourceFilterValues
        ? sql`AND (source = ANY(${sourceFilterValues}) ${sourceFilterIncludesNull ? sql`OR source IS NULL` : sql``})`
        : sql``;

      const rowsResult = await db.execute(sql`
        SELECT query_norm,
               (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
               COUNT(DISTINCT product_slug) FILTER (WHERE event_name = 'search_click' AND product_slug IS NOT NULL)::int AS unique_clicked_products,
               COUNT(*) FILTER (
                 WHERE event_name = 'search_performed'
                   AND source = ANY(${[...TRENDING_SOURCES]})
               )::int AS trending_searches,
               MAX(created_at) AS last_seen
          FROM search_analytics_events
         WHERE created_at >= ${from} AND created_at < ${to}
           ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
           ${sourceFilterSql}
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
          trendingSearches: Number(r.trending_searches ?? r.trendingSearches ?? 0),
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

        // Task #2076 — speil topp-listens kilde-filter slik at drill-
        // down-tallene matcher det editor ser i listen.
        const rawSource = typeof req.query.source === "string" ? req.query.source.trim() : "";
        const sourceFilterValues: string[] | null = rawSource
          ? (rawSource === "trending" ? [...TRENDING_SOURCES]
            : rawSource === "direct" ? ["direct"]
            : [rawSource])
          : null;
        const sourceFilterIncludesNull = sourceFilterValues?.includes("direct") ?? false;
        const sourceFilterSql = sourceFilterValues
          ? sql`AND (source = ANY(${sourceFilterValues}) ${sourceFilterIncludesNull ? sql`OR source IS NULL` : sql``})`
          : sql``;

        const totalsResult = await db.execute(sql`
          SELECT COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
                 (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text
            FROM search_analytics_events
           WHERE query_norm = ${queryNormRaw}
             AND created_at >= ${from} AND created_at < ${to}
             ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
             ${sourceFilterSql}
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
             ${sourceFilterSql}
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

  // -------------------------------------------------------------------
  // Task #2015 (SS-5) — utvidede dashbord-endepunkter:
  //   /timeseries          — søk/klikk/CTR pr. dag (UTC)
  //   /funnel              — search→click→product-view→purchase
  //   /frustration         — refined>2, abandoned, bounce-rate
  //   /position-bias       — CTR pr. resultat-posisjon
  //   /no-results-tasks    — autopilot-kø (list + ack)
  //   /autopilot-no-results-settings — config GET/PUT + force-run
  //   /export.csv?tab=...  — CSV-eksport for hver fane
  // -------------------------------------------------------------------

  // 1) Tidsserie pr. dag (med valgfri compareFrom/compareTo).
  app.get("/api/admin/reports/search-analytics/timeseries", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const compare = parseCompareRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      const series = async (a: Date, b: Date) => {
        const r = await db.execute<{
          day: string; searches: number; clicks: number; no_results: number;
        }>(sql`
          SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
                 COUNT(DISTINCT query_norm) FILTER (
                   WHERE event_name = 'search_performed' AND COALESCE(result_count, 0) = 0
                 )::int AS no_results
            FROM search_analytics_events
           WHERE created_at >= ${a} AND created_at < ${b}
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY 1
           ORDER BY 1
        `);
        return r.rows.map((row) => ({
          day: String(row.day),
          searches: Number(row.searches ?? 0),
          clicks: Number(row.clicks ?? 0),
          noResults: Number(row.no_results ?? 0),
          ctr: Number(row.searches) > 0 ? Number(row.clicks) / Number(row.searches) : 0,
        }));
      };

      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        series: await series(from, to),
        compare: compare ? {
          rangeFrom: compare.from.toISOString(),
          rangeTo: compare.to.toISOString(),
          series: await series(compare.from, compare.to),
        } : null,
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "timeseries failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_timeseries_failed" });
    }
  });

  // 2) Funnel: search → click → product-view → purchase. Bruker SS-4
  // attribution: ordre med attribution_source='site_search' i perioden,
  // joinet på order_items for omsetning.
  app.get("/api/admin/reports/search-analytics/funnel", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      // Søke-events for periode. NB: `product_view`-steget måles som
      // antall DISTINCT (visitor, product_slug) blant `search_click`-rader
      // — hvert klikk lander på et PDP, så unike (visitor × produkt)-kombo
      // er en god proxy for unike PDP-besøk fra søk uten å trekke inn
      // separate page-view-tabeller.
      const ev = await db.execute<{ searches: number; clicks: number; product_views: number }>(sql`
        SELECT
          COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
          COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
          COUNT(DISTINCT (visitor_id, product_slug))
            FILTER (WHERE event_name = 'search_click' AND product_slug IS NOT NULL)::int AS product_views
        FROM search_analytics_events
        WHERE created_at >= ${from} AND created_at < ${to}
          ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
      `);
      const e = ev.rows[0] ?? { searches: 0, clicks: 0, product_views: 0 };

      // Site-search-attribuerte ordre.
      // Hvis SS-4-attribusjons-kolonnene mangler i `orders` (legacy-DB),
      // får vi ikke krasj — vi degraderer pent til 0 ordre/0 omsetning.
      const o = await fetchSiteSearchOrders(from, to, front.frontFilter);

      const searches = Number(e.searches ?? 0);
      const clicks = Number(e.clicks ?? 0);
      const productViews = Number(e.product_views ?? 0);
      const orders = Number(o.orders ?? 0);
      const revenueOre = Number(o.revenue_ore ?? 0);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        steps: { searches, clicks, productViews, orders },
        rates: {
          searchToClick: searches > 0 ? clicks / searches : 0,
          clickToProductView: clicks > 0 ? productViews / clicks : 0,
          productViewToOrder: productViews > 0 ? orders / productViews : 0,
          searchToOrder: searches > 0 ? orders / searches : 0,
        },
        revenueOre,
        revenuePerSearchOre: searches > 0 ? Math.round(revenueOre / searches) : 0,
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "funnel failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_funnel_failed" });
    }
  });

  // 3) Frustrasjon: andelen sesjoner med >2 refinements, andelen søk
  // uten påfølgende klikk i samme sesjon, gjennomsnittlig søketid (ms).
  app.get("/api/admin/reports/search-analytics/frustration", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      // Refinements: search_performed-rader med from_query satt = en
      // omformulering. Tell pr. session_id; >2 = "frustrert".
      const refRes = await db.execute<{
        sessions: number; refined_sessions: number; abandoned_sessions: number;
        avg_took_ms: number | null; typo_rate: number | null;
      }>(sql`
        WITH per_session AS (
          SELECT session_id,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed') AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed' AND from_query IS NOT NULL) AS refinements,
                 COUNT(*) FILTER (WHERE event_name = 'search_click') AS clicks
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             AND session_id IS NOT NULL
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY session_id
        )
        SELECT COUNT(*)::int AS sessions,
               COUNT(*) FILTER (WHERE refinements > 2)::int AS refined_sessions,
               COUNT(*) FILTER (WHERE searches > 0 AND clicks = 0)::int AS abandoned_sessions,
               (SELECT AVG(took_ms)::float FROM search_analytics_events
                 WHERE event_name = 'search_performed' AND took_ms IS NOT NULL
                   AND created_at >= ${from} AND created_at < ${to}
                   ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}) AS avg_took_ms,
               (SELECT AVG(CASE WHEN had_typo_correction THEN 1.0 ELSE 0.0 END)::float
                  FROM search_analytics_events
                 WHERE event_name = 'search_performed'
                   AND created_at >= ${from} AND created_at < ${to}
                   ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}) AS typo_rate
          FROM per_session
      `);
      const r = refRes.rows[0] ?? {
        sessions: 0, refined_sessions: 0, abandoned_sessions: 0, avg_took_ms: null, typo_rate: null,
      };
      const sessions = Number(r.sessions ?? 0);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        sessions,
        refinedSessions: Number(r.refined_sessions ?? 0),
        abandonedSessions: Number(r.abandoned_sessions ?? 0),
        refinedRate: sessions > 0 ? Number(r.refined_sessions ?? 0) / sessions : 0,
        abandonedRate: sessions > 0 ? Number(r.abandoned_sessions ?? 0) / sessions : 0,
        avgTookMs: r.avg_took_ms != null ? Number(r.avg_took_ms) : null,
        typoCorrectionRate: r.typo_rate != null ? Number(r.typo_rate) : null,
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "frustration failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_frustration_failed" });
    }
  });

  // 3b) Query-level frustrasjons-liste: hvilke spørringer driver
  // refinement-spiraler eller blir forlatt mest? En spørring teller som
  // "frustrasjons-driver" i en sesjon hvis enten:
  //   - `from_query` peker tilbake til den (omformulering FRA), eller
  //   - sesjonen hadde >2 omformuleringer totalt og spørringen var med, eller
  //   - sesjonen hadde >0 søk-events for spørringen og 0 klikk i sesjonen.
  app.get("/api/admin/reports/search-analytics/frustration-queries", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const limit = Math.max(1, Math.min(200, Number(req.query.limit ?? 50)));

      const r = await db.execute<{
        query_norm: string; query_text: string;
        searches: number; refined_from: number; abandoned_sessions: number; total_sessions: number;
      }>(sql`
        WITH base AS (
          SELECT query_norm, query_text, session_id, event_name, from_query
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             AND query_norm IS NOT NULL
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
        ),
        per_session_q AS (
          SELECT query_norm, session_id,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed') AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click') AS clicks
            FROM base
           WHERE session_id IS NOT NULL
           GROUP BY query_norm, session_id
        )
        SELECT b.query_norm,
               (ARRAY_AGG(b.query_text))[1] AS query_text,
               COUNT(*) FILTER (WHERE b.event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE b.from_query IS NOT NULL AND b.from_query = b.query_norm)::int AS refined_from,
               COALESCE((SELECT COUNT(*) FROM per_session_q ps
                          WHERE ps.query_norm = b.query_norm AND ps.searches > 0 AND ps.clicks = 0)::int, 0) AS abandoned_sessions,
               COUNT(DISTINCT b.session_id)::int AS total_sessions
          FROM base b
         GROUP BY b.query_norm
         HAVING COUNT(*) FILTER (WHERE b.event_name = 'search_performed') > 0
         ORDER BY abandoned_sessions DESC, refined_from DESC, searches DESC
         LIMIT ${limit}
      `);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        queries: r.rows.map((row) => ({
          queryNorm: String(row.query_norm),
          queryText: String(row.query_text ?? row.query_norm),
          searches: Number(row.searches ?? 0),
          refinedFrom: Number(row.refined_from ?? 0),
          abandonedSessions: Number(row.abandoned_sessions ?? 0),
          totalSessions: Number(row.total_sessions ?? 0),
          abandonRate: Number(row.total_sessions ?? 0) > 0
            ? Number(row.abandoned_sessions ?? 0) / Number(row.total_sessions ?? 0) : 0,
        })),
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "frustration-queries failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_frustration_queries_failed" });
    }
  });

  // 3c) By-source — Task #2068. Splitter søk/klikk/CTR pr. `source`-felt
  // (`trending`, `suggest`, `direct`, …) og joiner med
  // attribution_meta->>'search_source' for konvertering. Dette lar admin
  // se om trending-widgeten faktisk gir høyere CTR/konvertering enn
  // organiske søk.
  app.get("/api/admin/reports/search-analytics/by-source", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      const evRes = await db.execute<{
        source: string | null; searches: number; clicks: number;
      }>(sql`
        SELECT COALESCE(source, 'direct') AS source,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks
          FROM search_analytics_events
         WHERE created_at >= ${from} AND created_at < ${to}
           AND bot_flagged = FALSE
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         GROUP BY 1
      `);

      // Konvertering pr. kilde: ordre der søke-attribusjons-jobben har
      // satt `attribution_meta->>'search_source' = '<kilde>'`. Hvis
      // kolonnene mangler (legacy-DB) faller vi pent tilbake til 0.
      let orderRows: Array<{ source: string | null; orders: number; revenue_ore: number }> = [];
      try {
        const oRes = await db.execute<{ source: string | null; orders: number; revenue_ore: number }>(sql`
          SELECT COALESCE(attribution_meta->>'search_source', 'direct') AS source,
                 COUNT(*)::int AS orders,
                 COALESCE(SUM(order_value), 0)::bigint AS revenue_ore
            FROM orders
           WHERE attribution_source = 'site_search'
             AND created_at >= ${from} AND created_at < ${to}
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY 1
        `);
        orderRows = oRes.rows;
      } catch (err) {
        logger.warn("AdminSearchAnalytics", "by-source orders unavailable — degrading", {
          err: err instanceof Error ? err.message : String(err),
        });
      }

      const orderBySource = new Map<string, { orders: number; revenueOre: number }>();
      for (const r of orderRows) {
        orderBySource.set(String(r.source ?? "direct"), {
          orders: Number(r.orders ?? 0),
          revenueOre: Number(r.revenue_ore ?? 0),
        });
      }

      const sources = new Set<string>([
        ...evRes.rows.map((r) => String(r.source ?? "direct")),
        ...orderBySource.keys(),
      ]);
      const segments = Array.from(sources).map((source) => {
        const ev = evRes.rows.find((r) => String(r.source ?? "direct") === source);
        const searches = Number(ev?.searches ?? 0);
        const clicks = Number(ev?.clicks ?? 0);
        const ord = orderBySource.get(source) ?? { orders: 0, revenueOre: 0 };
        return {
          source,
          searches,
          clicks,
          ctr: searches > 0 ? clicks / searches : 0,
          orders: ord.orders,
          revenueOre: ord.revenueOre,
          conversionRate: clicks > 0 ? ord.orders / clicks : 0,
          revenuePerSearchOre: searches > 0 ? Math.round(ord.revenueOre / searches) : 0,
        };
      }).sort((a, b) => b.searches - a.searches);

      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        segments,
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "by-source failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_by_source_failed" });
    }
  });

  // 3d) By-source-timeseries — Task #2071. Daglig tidsserie pr. kilde
  // (søk, klikk, ordre) slik at Pr. kilde-fanen kan plotte trending vs.
  // direkte over siste 30 dager. Begrenser til top-N kilder for å unngå
  // svært brede payloads.
  app.get("/api/admin/reports/search-analytics/by-source-timeseries", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      const evRes = await db.execute<{
        day: string; source: string | null; searches: number; clicks: number;
      }>(sql`
        SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
               COALESCE(source, 'direct') AS source,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks
          FROM search_analytics_events
         WHERE created_at >= ${from} AND created_at < ${to}
           AND bot_flagged = FALSE
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         GROUP BY 1, 2
         ORDER BY 1
      `);

      let orderRows: Array<{ day: string; source: string | null; orders: number; revenue_ore: number }> = [];
      try {
        const oRes = await db.execute<{ day: string; source: string | null; orders: number; revenue_ore: number }>(sql`
          SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                 COALESCE(attribution_meta->>'search_source', 'direct') AS source,
                 COUNT(*)::int AS orders,
                 COALESCE(SUM(order_value), 0)::bigint AS revenue_ore
            FROM orders
           WHERE attribution_source = 'site_search'
             AND created_at >= ${from} AND created_at < ${to}
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY 1, 2
           ORDER BY 1
        `);
        orderRows = oRes.rows;
      } catch (err) {
        logger.warn("AdminSearchAnalytics", "by-source-timeseries orders unavailable — degrading", {
          err: err instanceof Error ? err.message : String(err),
        });
      }

      // Bygg samlet sett av dager + kilder.
      const dayKey = (d: string) => d;
      const days = new Set<string>();
      const sourceTotals = new Map<string, number>();
      for (const r of evRes.rows) {
        const day = String(r.day);
        const src = String(r.source ?? "direct");
        days.add(day);
        sourceTotals.set(src, (sourceTotals.get(src) ?? 0) + Number(r.searches ?? 0));
      }
      for (const r of orderRows) {
        const day = String(r.day);
        const src = String(r.source ?? "direct");
        days.add(day);
        if (!sourceTotals.has(src)) sourceTotals.set(src, 0);
      }

      const sources = Array.from(sourceTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([s]) => s);

      // Map (day, source) → metrics.
      type Cell = { searches: number; clicks: number; orders: number; revenueOre: number };
      const cells = new Map<string, Cell>();
      const cellKey = (d: string, s: string) => `${d}::${s}`;
      const ensureCell = (d: string, s: string): Cell => {
        const k = cellKey(d, s);
        let c = cells.get(k);
        if (!c) { c = { searches: 0, clicks: 0, orders: 0, revenueOre: 0 }; cells.set(k, c); }
        return c;
      };
      for (const r of evRes.rows) {
        const c = ensureCell(String(r.day), String(r.source ?? "direct"));
        c.searches += Number(r.searches ?? 0);
        c.clicks += Number(r.clicks ?? 0);
      }
      for (const r of orderRows) {
        const c = ensureCell(String(r.day), String(r.source ?? "direct"));
        c.orders += Number(r.orders ?? 0);
        c.revenueOre += Number(r.revenue_ore ?? 0);
      }

      const sortedDays = Array.from(days).sort();
      const series = sources.map((source) => ({
        source,
        points: sortedDays.map((day) => {
          const c = cells.get(cellKey(day, source)) ?? { searches: 0, clicks: 0, orders: 0, revenueOre: 0 };
          return {
            day: dayKey(day),
            searches: c.searches,
            clicks: c.clicks,
            orders: c.orders,
            revenueOre: c.revenueOre,
            ctr: c.searches > 0 ? c.clicks / c.searches : 0,
            purchaseRate: c.searches > 0 ? c.orders / c.searches : 0,
          };
        }),
      }));

      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        days: sortedDays,
        series,
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "by-source-timeseries failed", {
        err: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: "search_analytics_by_source_timeseries_failed" });
    }
  });

  // 4) Position bias: klikk-fordeling pr. resultat-posisjon.
  app.get("/api/admin/reports/search-analytics/position-bias", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      const r = await db.execute<{ position: number; clicks: number; impressions: number }>(sql`
        SELECT position::int AS position,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks,
               COUNT(*) FILTER (WHERE event_name = 'search_impression')::int AS impressions
          FROM search_analytics_events
         WHERE created_at >= ${from} AND created_at < ${to}
           AND position IS NOT NULL
           AND position BETWEEN 0 AND 49
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         GROUP BY position
         ORDER BY position
      `);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        positions: r.rows.map((row) => {
          const clicks = Number(row.clicks ?? 0);
          const imp = Number(row.impressions ?? 0);
          return { position: Number(row.position), clicks, impressions: imp, ctr: imp > 0 ? clicks / imp : 0 };
        }),
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "position-bias failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_position_bias_failed" });
    }
  });

  // 5) No-results autopilot-tasks (list + ack).
  app.get("/api/admin/reports/search-analytics/no-results-tasks", requireAdmin, async (req, res) => {
    try {
      await ensureSearchNoResultsTasksTable();
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const status = typeof req.query.status === "string" ? req.query.status : "open";
      const limit = clampLimit(req.query.limit, 100, 500);

      const r = await db.execute<{
        id: string; week_key: string; front_id: string | null; query_norm: string;
        query_text: string; search_count: number; status: string; ack_at: string | null;
        ack_by: string | null; created_at: string;
      }>(sql`
        SELECT id, week_key, front_id, query_norm, query_text, search_count,
               status, ack_at, ack_by, created_at
          FROM search_no_results_tasks
         WHERE status = ${status}
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         ORDER BY search_count DESC, created_at DESC
         LIMIT ${limit}
      `);
      res.json({
        tasks: r.rows.map((t) => ({
          id: t.id,
          weekKey: t.week_key,
          frontId: t.front_id,
          queryNorm: t.query_norm,
          queryText: t.query_text,
          searchCount: Number(t.search_count ?? 0),
          status: t.status,
          ackAt: t.ack_at ? new Date(t.ack_at).toISOString() : null,
          ackBy: t.ack_by,
          createdAt: new Date(t.created_at).toISOString(),
        })),
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "no-results-tasks list failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "no_results_tasks_list_failed" });
    }
  });

  app.patch(
    "/api/admin/reports/search-analytics/no-results-tasks/:id",
    requireAdmin,
    async (req, res) => {
      try {
        await ensureSearchNoResultsTasksTable();
        const id = String(req.params.id ?? "");
        const body = (req.body ?? {}) as { status?: unknown };
        const status = typeof body.status === "string" ? body.status : "";
        if (!id || !["done", "dismissed", "open"].includes(status)) {
          return res.status(400).json({ error: "invalid_payload" });
        }
        // Hent task først så vi kan verifisere at innlogget admin har
        // tilgang til den aktuelle front-en (motvirker IDOR — en
        // front-bundet admin må ikke kunne kvittere ut tasks for andre
        // fronter ved å gjette/skaffe en annen task-id).
        const existing = await db.execute<{ front_id: string | null }>(sql`
          SELECT front_id FROM search_no_results_tasks WHERE id = ${id} LIMIT 1
        `);
        const taskRow = existing.rows[0];
        if (!taskRow) return res.status(404).json({ error: "task_not_found" });
        if (taskRow.front_id && !userCanAccessFront(req, taskRow.front_id)) {
          return res.status(403).json({ error: "front_access_denied" });
        }
        // En front-bundet admin (sessionFrontId satt) må ikke kunne
        // røre globale tasks (front_id = NULL) heller — kun
        // superadmin (uten session-front) kan det.
        if (!taskRow.front_id && currentSessionFrontId(req)) {
          return res.status(403).json({ error: "front_access_denied" });
        }
        const ackBy = getAckBy(req);
        await db.execute(sql`
          UPDATE search_no_results_tasks
             SET status = ${status},
                 ack_at = CASE WHEN ${status} = 'open' THEN NULL ELSE NOW() END,
                 ack_by = CASE WHEN ${status} = 'open' THEN NULL ELSE ${ackBy} END
           WHERE id = ${id}
        `);
        res.json({ ok: true });
      } catch (err) {
        logger.error("AdminSearchAnalytics", "no-results-task patch failed", { err: err instanceof Error ? err.message : String(err) });
        res.status(500).json({ error: "no_results_task_patch_failed" });
      }
    },
  );

  // 6) Autopilot no-results — settings GET/PUT + manuell trigg.
  app.get("/api/admin/reports/search-analytics/autopilot-no-results-settings", requireAdmin, async (_req, res) => {
    try {
      res.json(await getAutopilotNoResultsSettings());
    } catch (err) {
      logger.error("AdminSearchAnalytics", "autopilot settings GET failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "autopilot_settings_get_failed" });
    }
  });
  app.put("/api/admin/reports/search-analytics/autopilot-no-results-settings", requireAdmin, async (req, res) => {
    try {
      const parsed = autopilotNoResultsSettingsInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "invalid_payload", issues: parsed.error.flatten() });
      const next = await updateAutopilotNoResultsSettings(parsed.data, getAckBy(req));
      res.json(next);
    } catch (err) {
      logger.error("AdminSearchAnalytics", "autopilot settings PUT failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "autopilot_settings_put_failed" });
    }
  });
  app.post("/api/admin/reports/search-analytics/autopilot-no-results-run", requireAdmin, async (req, res) => {
    try {
      // Manuell trigg er kun tillatt for superadmin (ingen session-front).
      // Front-bundne admins må be sin superadmin om en kjøring så vi
      // ikke ender med per-front-trigger som plutselig oppretter tasks
      // utenfor egen front.
      if (currentSessionFrontId(req)) {
        return res.status(403).json({ error: "superadmin_only" });
      }
      const result = await runAutopilotNoResultsLoop({ forceRun: true });
      res.json(result);
    } catch (err) {
      logger.error("AdminSearchAnalytics", "autopilot manual run failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "autopilot_manual_run_failed" });
    }
  });

  // 7) CSV-eksport. ?tab=top|no-results|timeseries|tasks|funnel|frustration|position-bias
  app.get("/api/admin/reports/search-analytics/export.csv", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      await ensureSearchNoResultsTasksTable();
      const tab = String(req.query.tab ?? "top");
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });

      let csv = "";
      const filename = `search-analytics-${tab}.csv`;
      if (tab === "funnel") {
        // Oversikt + Konvertering deler funnel-CSV. Speiler /funnel
        // (DISTINCT visitor+slug for product_view-step).
        const ev = await db.execute<{ searches: number; clicks: number; product_views: number }>(sql`
          SELECT
            COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
            COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks,
            COUNT(DISTINCT (visitor_id, product_slug))
              FILTER (WHERE event_name = 'search_click' AND product_slug IS NOT NULL)::int AS product_views
          FROM search_analytics_events
          WHERE created_at >= ${from} AND created_at < ${to}
            ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
        `);
        const e = ev.rows[0] ?? { searches: 0, clicks: 0, product_views: 0 };
        const o = await fetchSiteSearchOrders(from, to, front.frontFilter);
        const searches = Number(e.searches ?? 0);
        const rateOrZero = (n: number, d: number) => (d > 0 ? (n / d).toFixed(4) : "0");
        csv = csvRows([
          { step: "search", count: searches, rate: "1.0000" },
          { step: "click", count: Number(e.clicks ?? 0), rate: rateOrZero(Number(e.clicks ?? 0), searches) },
          { step: "product_view", count: Number(e.product_views ?? 0), rate: rateOrZero(Number(e.product_views ?? 0), searches) },
          { step: "order", count: o.orders, rate: rateOrZero(o.orders, searches) },
          { step: "revenue_ore", count: o.revenue_ore, rate: rateOrZero(o.revenue_ore, searches) },
        ], ["step", "count", "rate"]);
      } else if (tab === "frustration") {
        const r = await db.execute<{ session_id: string; searches: number; refinements: number; clicks: number }>(sql`
          SELECT session_id,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed' AND from_query IS NOT NULL)::int AS refinements,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             AND session_id IS NOT NULL
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY session_id
           ORDER BY refinements DESC, searches DESC
           LIMIT 5000
        `);
        csv = csvRows(r.rows, ["session_id", "searches", "refinements", "clicks"]);
      } else if (tab === "position-bias") {
        const r = await db.execute<{ position: number; clicks: number; impressions: number }>(sql`
          SELECT position::int AS position,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks,
                 COUNT(*) FILTER (WHERE event_name = 'search_impression')::int AS impressions
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             AND position IS NOT NULL AND position BETWEEN 0 AND 49
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY position ORDER BY position
        `);
        csv = csvRows(
          r.rows.map((row) => ({
            position: Number(row.position),
            impressions: Number(row.impressions ?? 0),
            clicks: Number(row.clicks ?? 0),
            ctr: Number(row.impressions) > 0 ? (Number(row.clicks) / Number(row.impressions)).toFixed(4) : "0",
          })),
          ["position", "impressions", "clicks", "ctr"],
        );
      } else if (tab === "timeseries") {
        const r = await db.execute<{ day: string; searches: number; clicks: number }>(sql`
          SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY 1 ORDER BY 1
        `);
        csv = csvRows(
          r.rows.map((row) => ({
            day: row.day,
            searches: Number(row.searches),
            clicks: Number(row.clicks),
            ctr: Number(row.searches) > 0 ? (Number(row.clicks) / Number(row.searches)).toFixed(4) : "0",
          })),
          ["day", "searches", "clicks", "ctr"],
        );
      } else if (tab === "by-source") {
        // Task #2080 — CSV-eksport for Pr. kilde-fanen. Speiler
        // /by-source-endepunktet (samme front-scoping, samme bot-filter)
        // og inkluderer både event-aggregat (søk/klikk) og ordre-tall
        // (site_search-attribuerte ordre joinet på search_source).
        const evRes = await db.execute<{
          source: string | null; searches: number; clicks: number;
        }>(sql`
          SELECT COALESCE(source, 'direct') AS source,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             AND bot_flagged = FALSE
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY 1
        `);
        let orderRows: Array<{ source: string | null; orders: number; revenue_ore: number }> = [];
        try {
          const oRes = await db.execute<{ source: string | null; orders: number; revenue_ore: number }>(sql`
            SELECT COALESCE(attribution_meta->>'search_source', 'direct') AS source,
                   COUNT(*)::int AS orders,
                   COALESCE(SUM(order_value), 0)::bigint AS revenue_ore
              FROM orders
             WHERE attribution_source = 'site_search'
               AND created_at >= ${from} AND created_at < ${to}
               ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
             GROUP BY 1
          `);
          orderRows = oRes.rows;
        } catch (err) {
          logger.warn("AdminSearchAnalytics", "by-source CSV orders unavailable — degrading", {
            err: err instanceof Error ? err.message : String(err),
          });
        }
        const orderBySource = new Map<string, { orders: number; revenueOre: number }>();
        for (const r of orderRows) {
          orderBySource.set(String(r.source ?? "direct"), {
            orders: Number(r.orders ?? 0),
            revenueOre: Number(r.revenue_ore ?? 0),
          });
        }
        const sources = new Set<string>([
          ...evRes.rows.map((r) => String(r.source ?? "direct")),
          ...orderBySource.keys(),
        ]);
        const segments = Array.from(sources).map((source) => {
          const ev = evRes.rows.find((r) => String(r.source ?? "direct") === source);
          const searches = Number(ev?.searches ?? 0);
          const clicks = Number(ev?.clicks ?? 0);
          const ord = orderBySource.get(source) ?? { orders: 0, revenueOre: 0 };
          return {
            source,
            searches,
            clicks,
            ctr: searches > 0 ? (clicks / searches).toFixed(4) : "0",
            orders: ord.orders,
            revenue_ore: ord.revenueOre,
            purchase_rate: searches > 0 ? (ord.orders / searches).toFixed(4) : "0",
            conversion_rate: clicks > 0 ? (ord.orders / clicks).toFixed(4) : "0",
            revenue_per_search_ore: searches > 0 ? Math.round(ord.revenueOre / searches) : 0,
          };
        }).sort((a, b) => b.searches - a.searches);
        csv = csvRows(segments, [
          "source", "searches", "clicks", "ctr",
          "orders", "purchase_rate", "conversion_rate",
          "revenue_ore", "revenue_per_search_ore",
        ]);
      } else if (tab === "by-source-timeseries") {
        // Task #2080 — Daglig tidsserie pr. kilde, long-format (en rad
        // pr. dag × kilde) slik at den lett kan pivoteres i regneark.
        const evRes = await db.execute<{
          day: string; source: string | null; searches: number; clicks: number;
        }>(sql`
          SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                 COALESCE(source, 'direct') AS source,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int     AS clicks
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             AND bot_flagged = FALSE
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           GROUP BY 1, 2
           ORDER BY 1, 2
        `);
        let orderRows: Array<{ day: string; source: string | null; orders: number; revenue_ore: number }> = [];
        try {
          const oRes = await db.execute<{ day: string; source: string | null; orders: number; revenue_ore: number }>(sql`
            SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                   COALESCE(attribution_meta->>'search_source', 'direct') AS source,
                   COUNT(*)::int AS orders,
                   COALESCE(SUM(order_value), 0)::bigint AS revenue_ore
              FROM orders
             WHERE attribution_source = 'site_search'
               AND created_at >= ${from} AND created_at < ${to}
               ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
             GROUP BY 1, 2
             ORDER BY 1, 2
          `);
          orderRows = oRes.rows;
        } catch (err) {
          logger.warn("AdminSearchAnalytics", "by-source-timeseries CSV orders unavailable — degrading", {
            err: err instanceof Error ? err.message : String(err),
          });
        }
        type Cell = { searches: number; clicks: number; orders: number; revenueOre: number };
        const cells = new Map<string, Cell>();
        const cellKey = (d: string, s: string) => `${d}::${s}`;
        const ensureCell = (d: string, s: string): Cell => {
          const k = cellKey(d, s);
          let c = cells.get(k);
          if (!c) { c = { searches: 0, clicks: 0, orders: 0, revenueOre: 0 }; cells.set(k, c); }
          return c;
        };
        for (const r of evRes.rows) {
          const c = ensureCell(String(r.day), String(r.source ?? "direct"));
          c.searches += Number(r.searches ?? 0);
          c.clicks += Number(r.clicks ?? 0);
        }
        for (const r of orderRows) {
          const c = ensureCell(String(r.day), String(r.source ?? "direct"));
          c.orders += Number(r.orders ?? 0);
          c.revenueOre += Number(r.revenue_ore ?? 0);
        }
        const flat = Array.from(cells.entries())
          .map(([key, c]) => {
            const [day, source] = key.split("::");
            return {
              day,
              source,
              searches: c.searches,
              clicks: c.clicks,
              ctr: c.searches > 0 ? (c.clicks / c.searches).toFixed(4) : "0",
              orders: c.orders,
              revenue_ore: c.revenueOre,
              purchase_rate: c.searches > 0 ? (c.orders / c.searches).toFixed(4) : "0",
            };
          })
          .sort((a, b) => (a.day === b.day ? a.source.localeCompare(b.source) : a.day.localeCompare(b.day)));
        csv = csvRows(flat, ["day", "source", "searches", "clicks", "ctr", "orders", "purchase_rate", "revenue_ore"]);
      } else if (tab === "ab-products") {
        // Task #2073 — CSV-eksport for AB-variant produkt-drill-down.
        // Speiler /api/admin/reports/search-ab/:experimentId/products
        // (samme variant vs control sammenligning, samme front-scoping
        // og bot-filter). Krever ?experimentId=...&variantKey=....
        const experimentId = typeof req.query.experimentId === "string" ? req.query.experimentId.trim() : "";
        const variantKey = typeof req.query.variantKey === "string" ? req.query.variantKey.trim() : "";
        if (!experimentId || !variantKey) {
          return res.status(400).json({ error: "missing_params" });
        }
        const variantTag = `${experimentId}::${variantKey}`;
        const controlTag = `${experimentId}::control`;
        const r = await db.execute<{
          ab_variant: string;
          product_slug: string | null;
          impressions: number;
          clicks: number;
        }>(sql`
          SELECT ab_variant,
                 product_slug,
                 COUNT(*) FILTER (WHERE event_name = 'search_impression')::int AS impressions,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks
            FROM search_analytics_events
            WHERE ab_variant IN (${variantTag}, ${controlTag})
              AND product_slug IS NOT NULL
              AND created_at >= ${from} AND created_at < ${to}
              AND COALESCE(bot_flagged, FALSE) = FALSE
              ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
            GROUP BY ab_variant, product_slug
        `);
        type Row = { impressions: number; clicks: number };
        const variantBySlug = new Map<string, Row>();
        const controlBySlug = new Map<string, Row>();
        let variantTotalClicks = 0;
        let controlTotalClicks = 0;
        for (const row of r.rows) {
          const slug = String(row.product_slug);
          const impressions = Number(row.impressions ?? 0);
          const clicks = Number(row.clicks ?? 0);
          if (row.ab_variant === variantTag) {
            variantBySlug.set(slug, { impressions, clicks });
            variantTotalClicks += clicks;
          } else if (row.ab_variant === controlTag) {
            controlBySlug.set(slug, { impressions, clicks });
            controlTotalClicks += clicks;
          }
        }
        const slugs = new Set<string>([...variantBySlug.keys(), ...controlBySlug.keys()]);
        const products = Array.from(slugs).map((slug) => {
          const v = variantBySlug.get(slug) ?? { impressions: 0, clicks: 0 };
          const c = controlBySlug.get(slug) ?? { impressions: 0, clicks: 0 };
          const variantClickShare = variantTotalClicks > 0 ? v.clicks / variantTotalClicks : 0;
          const controlClickShare = controlTotalClicks > 0 ? c.clicks / controlTotalClicks : 0;
          return {
            product_slug: slug,
            variant_impressions: v.impressions,
            variant_clicks: v.clicks,
            variant_ctr: v.impressions > 0 ? (v.clicks / v.impressions).toFixed(4) : "0",
            variant_click_share: variantClickShare.toFixed(4),
            control_impressions: c.impressions,
            control_clicks: c.clicks,
            control_ctr: c.impressions > 0 ? (c.clicks / c.impressions).toFixed(4) : "0",
            control_click_share: controlClickShare.toFixed(4),
            diff_click_share: (variantClickShare - controlClickShare).toFixed(4),
          };
        }).sort((a, b) =>
          (b.variant_clicks + b.variant_impressions) - (a.variant_clicks + a.variant_impressions),
        );
        csv = csvRows(products, [
          "product_slug",
          "variant_impressions", "variant_clicks", "variant_ctr", "variant_click_share",
          "control_impressions", "control_clicks", "control_ctr", "control_click_share",
          "diff_click_share",
        ]);
      } else if (tab === "tasks") {
        const r = await db.execute<Record<string, unknown>>(sql`
          SELECT week_key, front_id, query_norm, query_text, search_count, status, ack_at, ack_by, created_at
            FROM search_no_results_tasks
           WHERE 1=1 ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
           ORDER BY created_at DESC
        `);
        csv = csvRows(r.rows, ["week_key", "front_id", "query_norm", "query_text", "search_count", "status", "ack_at", "ack_by", "created_at"]);
      } else {
        // 'top' eller 'no-results'
        // Task #2076 — speil `?source=`-filteret og `trending_searches`-
        // kolonnen fra JSON-endepunktet slik at CSV-eksporten matcher
        // det editor ser i tabellen.
        const rawSource = typeof req.query.source === "string" ? req.query.source.trim() : "";
        const sourceFilterValues: string[] | null = rawSource
          ? (rawSource === "trending" ? [...TRENDING_SOURCES]
            : rawSource === "direct" ? ["direct"]
            : [rawSource])
          : null;
        const sourceFilterIncludesNull = sourceFilterValues?.includes("direct") ?? false;
        const sourceFilterSql = sourceFilterValues
          ? sql`AND (source = ANY(${sourceFilterValues}) ${sourceFilterIncludesNull ? sql`OR source IS NULL` : sql``})`
          : sql``;
        const r = await db.execute<Record<string, unknown>>(sql`
          SELECT query_norm,
                 (ARRAY_AGG(query_text ORDER BY created_at DESC))[1] AS query_text,
                 COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
                 COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks,
                 COUNT(*) FILTER (
                   WHERE event_name = 'search_performed'
                     AND source = ANY(${[...TRENDING_SOURCES]})
                 )::int AS trending_searches
            FROM search_analytics_events
           WHERE created_at >= ${from} AND created_at < ${to}
             ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
             ${sourceFilterSql}
           GROUP BY query_norm
           ${tab === "no-results" ? sql`HAVING COUNT(*) FILTER (WHERE event_name='search_click') = 0` : sql``}
           ORDER BY searches DESC
           LIMIT 1000
        `);
        csv = csvRows(
          r.rows.map((row) => ({
            query_norm: row.query_norm,
            query_text: row.query_text,
            searches: Number(row.searches),
            clicks: Number(row.clicks),
            ctr: Number(row.searches) > 0 ? (Number(row.clicks) / Number(row.searches)).toFixed(4) : "0",
            trending_searches: Number(row.trending_searches ?? 0),
          })),
          ["query_norm", "query_text", "searches", "clicks", "ctr", "trending_searches"],
        );
      }
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      logger.error("AdminSearchAnalytics", "csv export failed", { err: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "search_analytics_csv_export_failed" });
    }
  });

  // -------------------------------------------------------------------
  // Task #2016 (SS-6) — AB-eksperimenter for søke-ranking + bot-flagg.
  // -------------------------------------------------------------------

  // List AB-eksperimenter (front-scopet for front-bundet admin).
  app.get("/api/admin/search-ab-experiments", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAbExperimentsTable();
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const rows = front.frontFilter
        ? await db.select().from(searchAbExperiments).where(eq(searchAbExperiments.frontId, front.frontFilter)).orderBy(desc(searchAbExperiments.createdAt))
        : await db.select().from(searchAbExperiments).orderBy(desc(searchAbExperiments.createdAt));
      res.json({ experiments: rows });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "list ab failed", { err: String(err) });
      res.status(500).json({ error: "list_ab_failed" });
    }
  });

  // Opprett AB-eksperiment.
  app.post("/api/admin/search-ab-experiments", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAbExperimentsTable();
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const body = { ...(req.body ?? {}) };
      // Front-bundet admin kan ikke opprette eksperimenter for andre fronter.
      if (currentSessionFrontId(req)) body.frontId = currentSessionFrontId(req);
      // Task #2074 — system-only felter kan aldri settes via API.
      const createSchema = insertSearchAbExperimentSchema.omit({
        autoStopWinnerKey: true,
        autoStopDecidedAt: true,
        autoRolloutAppliedAt: true,
      });
      const parsed = createSchema.safeParse(body);
      if (!parsed.success) return res.status(400).json({ error: "invalid_payload", issues: parsed.error.issues });
      const [row] = await db.insert(searchAbExperiments).values({
        ...parsed.data,
        createdBy: getAckBy(req),
      }).returning();
      invalidateAbCache();
      res.status(201).json(row);
    } catch (err) {
      logger.error("AdminSearchAnalytics", "create ab failed", { err: String(err) });
      res.status(500).json({ error: "create_ab_failed" });
    }
  });

  // Patch (status/trafficSplit/varianter).
  app.patch("/api/admin/search-ab-experiments/:id", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAbExperimentsTable();
      const id = String(req.params.id);
      const [existing] = await db.select().from(searchAbExperiments).where(eq(searchAbExperiments.id, id));
      if (!existing) return res.status(404).json({ error: "not_found" });
      // Front-tilgangs-sjekk.
      if (existing.frontId && !userCanAccessFront(req, existing.frontId)) {
        return res.status(403).json({ error: "front_access_denied" });
      }
      // Task #2074 — `autoStopWinnerKey`/`autoStopDecidedAt` settes
      // KUN av auto-stopp-jobben (system). Klienter får lov å sette
      // `autoStopOnWinner` (toggle), men vi stripper system-feltene
      // fra payloaden så ingen kan forfalske en "vinner".
      const patchSchema = insertSearchAbExperimentSchema.partial().omit({
        autoStopWinnerKey: true,
        autoStopDecidedAt: true,
        autoRolloutAppliedAt: true,
      }).extend({
        frontId: z.string().optional().nullable(),
      });
      const parsed = patchSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "invalid_payload", issues: parsed.error.issues });
      const [row] = await db.update(searchAbExperiments)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(searchAbExperiments.id, id))
        .returning();
      invalidateAbCache();
      res.json(row);
    } catch (err) {
      logger.error("AdminSearchAnalytics", "patch ab failed", { err: String(err) });
      res.status(500).json({ error: "patch_ab_failed" });
    }
  });

  app.delete("/api/admin/search-ab-experiments/:id", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAbExperimentsTable();
      const id = String(req.params.id);
      const [existing] = await db.select().from(searchAbExperiments).where(eq(searchAbExperiments.id, id));
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (existing.frontId && !userCanAccessFront(req, existing.frontId)) {
        return res.status(403).json({ error: "front_access_denied" });
      }
      await db.delete(searchAbExperiments).where(eq(searchAbExperiments.id, id));
      invalidateAbCache();
      res.json({ ok: true });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "delete ab failed", { err: String(err) });
      res.status(500).json({ error: "delete_ab_failed" });
    }
  });

  // AB-rapport: CTR + konv-rate per variant (siste 30 dager default).
  app.get("/api/admin/reports/search-ab", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      await ensureSearchAbExperimentsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const r = await db.execute<{
        ab_variant: string;
        searches: number;
        clicks: number;
        impressions: number;
      }>(sql`
        SELECT ab_variant,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks,
               COUNT(*) FILTER (WHERE event_name = 'search_impression')::int AS impressions
          FROM search_analytics_events
          WHERE ab_variant IS NOT NULL
            AND created_at >= ${from} AND created_at < ${to}
            AND COALESCE(bot_flagged, FALSE) = FALSE
            ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
          GROUP BY ab_variant
          ORDER BY searches DESC
      `);
      // Task #2064/#2074 — signifikans-mat ligger nå i
      // `services/search-ab-significance.ts` så auto-stopp-jobben kan
      // gjenbruke nøyaktig samme regler.
      const raw = r.rows.map((row) => {
        const [experimentId, variantKey] = String(row.ab_variant).split("::");
        return {
          experimentId,
          variantKey,
          searches: Number(row.searches ?? 0),
          clicks: Number(row.clicks ?? 0),
          impressions: Number(row.impressions ?? 0),
        };
      });
      const variants = computeSearchAbVariantStats(raw);

      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        variants,
        config: {
          minSamplePerVariant: SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
          significanceAlpha: SEARCH_AB_SIGNIFICANCE_ALPHA,
        },
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "ab report failed", { err: String(err) });
      res.status(500).json({ error: "ab_report_failed" });
    }
  });

  // Task #2075 — daglig CTR pr. variant for å se om vinneren holder seg.
  // Returnerer én rad pr. (dag × variant) i samme periode/front-filter
  // som hovedrapporten, sortert på dag stigende.
  app.get("/api/admin/reports/search-ab/timeseries", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      await ensureSearchAbExperimentsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const r = await db.execute<{
        day: string;
        ab_variant: string;
        searches: number;
        clicks: number;
      }>(sql`
        SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
               ab_variant,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks
          FROM search_analytics_events
         WHERE ab_variant IS NOT NULL
           AND created_at >= ${from} AND created_at < ${to}
           AND COALESCE(bot_flagged, FALSE) = FALSE
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         GROUP BY 1, ab_variant
         ORDER BY 1 ASC
      `);
      const points = r.rows.map((row) => {
        const tag = String(row.ab_variant);
        const [experimentId, variantKey] = tag.split("::");
        const searches = Number(row.searches ?? 0);
        const clicks = Number(row.clicks ?? 0);
        return {
          day: String(row.day),
          experimentId: experimentId ?? "",
          variantKey: variantKey ?? "",
          tag,
          searches,
          clicks,
          ctr: searches > 0 ? clicks / searches : 0,
        };
      });
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        points,
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "ab timeseries failed", { err: String(err) });
      res.status(500).json({ error: "ab_timeseries_failed" });
    }
  });

  // Task #2063 — drill-down: hvilke produkter ble vist (impressions) og
  // klikket per AB-variant + samme topp for control som baseline.
  // Diff = variant-andel av klikk minus control-andel av klikk.
  app.get("/api/admin/reports/search-ab/:experimentId/products", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      await ensureSearchAbExperimentsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const experimentId = String(req.params.experimentId ?? "").trim();
      const variantKey = typeof req.query.variantKey === "string" ? req.query.variantKey.trim() : "";
      if (!experimentId || !variantKey) return res.status(400).json({ error: "missing_params" });
      const limit = clampLimit(req.query.limit, 20, 100);

      const variantTag = `${experimentId}::${variantKey}`;
      const controlTag = `${experimentId}::control`;

      const r = await db.execute<{
        ab_variant: string;
        product_slug: string | null;
        impressions: number;
        clicks: number;
      }>(sql`
        SELECT ab_variant,
               product_slug,
               COUNT(*) FILTER (WHERE event_name = 'search_impression')::int AS impressions,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks
          FROM search_analytics_events
          WHERE ab_variant IN (${variantTag}, ${controlTag})
            AND product_slug IS NOT NULL
            AND created_at >= ${from} AND created_at < ${to}
            AND COALESCE(bot_flagged, FALSE) = FALSE
            ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
          GROUP BY ab_variant, product_slug
      `);

      type Row = { impressions: number; clicks: number };
      const variantBySlug = new Map<string, Row>();
      const controlBySlug = new Map<string, Row>();
      let variantTotalClicks = 0;
      let controlTotalClicks = 0;
      for (const row of r.rows) {
        const slug = String(row.product_slug);
        const impressions = Number(row.impressions ?? 0);
        const clicks = Number(row.clicks ?? 0);
        if (row.ab_variant === variantTag) {
          variantBySlug.set(slug, { impressions, clicks });
          variantTotalClicks += clicks;
        } else if (row.ab_variant === controlTag) {
          controlBySlug.set(slug, { impressions, clicks });
          controlTotalClicks += clicks;
        }
      }
      // Task #2072 — per-produkt signifikans: two-proportion z-test pa
      // klikk-andel (clicks/impressions) variant vs control. Krever minimum
      // antall visninger pr. side for a unnga falske positiver pa sma tall.
      const PRODUCT_MIN_IMPRESSIONS = 50;
      const PRODUCT_ALPHA = 0.05;
      const slugs = new Set<string>([...variantBySlug.keys(), ...controlBySlug.keys()]);
      const products = Array.from(slugs).map((slug) => {
        const v = variantBySlug.get(slug) ?? { impressions: 0, clicks: 0 };
        const c = controlBySlug.get(slug) ?? { impressions: 0, clicks: 0 };
        const variantClickShare = variantTotalClicks > 0 ? v.clicks / variantTotalClicks : 0;
        const controlClickShare = controlTotalClicks > 0 ? c.clicks / controlTotalClicks : 0;
        const enoughData = v.impressions >= PRODUCT_MIN_IMPRESSIONS
          && c.impressions >= PRODUCT_MIN_IMPRESSIONS;
        const pValue: number | null = enoughData
          ? twoPropZTest(v.clicks, v.impressions, c.clicks, c.impressions).pValue
          : null;
        const significant = pValue !== null && pValue < PRODUCT_ALPHA;
        return {
          productSlug: slug,
          variant: {
            impressions: v.impressions,
            clicks: v.clicks,
            ctr: v.impressions > 0 ? v.clicks / v.impressions : 0,
            clickShare: variantClickShare,
          },
          control: {
            impressions: c.impressions,
            clicks: c.clicks,
            ctr: c.impressions > 0 ? c.clicks / c.impressions : 0,
            clickShare: controlClickShare,
          },
          diffClickShare: variantClickShare - controlClickShare,
          pValue,
          significant,
          minImpressions: PRODUCT_MIN_IMPRESSIONS,
          significanceAlpha: PRODUCT_ALPHA,
        };
      })
      .sort((a, b) => (b.variant.clicks + b.variant.impressions) - (a.variant.clicks + a.variant.impressions))
      .slice(0, limit);

      res.json({
        experimentId,
        variantKey,
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        variantTotals: { clicks: variantTotalClicks },
        controlTotals: { clicks: controlTotalClicks },
        products,
        config: {
          minImpressionsPerProduct: PRODUCT_MIN_IMPRESSIONS,
          significanceAlpha: PRODUCT_ALPHA,
        },
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "ab products drill-down failed", { err: String(err) });
      res.status(500).json({ error: "ab_products_failed" });
    }
  });

  // -------------------------------------------------------------------
  // Task #2517 — Lift-rapport for anbefalings-widgets per AB-variant.
  //
  // Aggregerer `recommendation_events` (impression / click / add_to_cart /
  // purchase) per (variant_key, block_type) for et gitt eksperiment, og
  // beregner CTR, lift og signifikans pr blokk (bought_together, similar,
  // personalized, trending, bestseller). Re-bruker
  // computeSearchAbVariantStats ved å mappe `impressions -> searches`,
  // siden CTR = clicks / impressions for rec-blokker.
  // -------------------------------------------------------------------
  app.get("/api/admin/reports/recommendations/ab/:experimentId", requireAdmin, async (req, res) => {
    try {
      const { ensureRecEvents } = await import("../services/recommendations/personalized");
      await ensureRecEvents();
      await ensureSearchAbExperimentsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const experimentId = String(req.params.experimentId ?? "").trim();
      if (!experimentId) return res.status(400).json({ error: "missing_experiment_id" });

      const r = await db.execute<{
        variant_key: string | null;
        block_type: string;
        impressions: number;
        clicks: number;
        add_to_carts: number;
        purchases: number;
      }>(sql`
        SELECT variant_key,
               block_type,
               COUNT(*) FILTER (WHERE event_name = 'impression')::int   AS impressions,
               COUNT(*) FILTER (WHERE event_name = 'click')::int        AS clicks,
               COUNT(*) FILTER (WHERE event_name = 'add_to_cart')::int  AS add_to_carts,
               COUNT(*) FILTER (WHERE event_name = 'purchase')::int     AS purchases
          FROM recommendation_events
         WHERE experiment_id = ${experimentId}
           AND variant_key IS NOT NULL
           AND created_at >= ${from} AND created_at < ${to}
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         GROUP BY variant_key, block_type
      `);

      type ExtraRow = { addToCarts: number; purchases: number };
      const blocks = new Map<string, Array<{
        experimentId: string; variantKey: string;
        searches: number; clicks: number; impressions: number;
        addToCarts: number; purchases: number;
      }>>();
      for (const row of r.rows) {
        const blockType = String(row.block_type);
        const variantKey = String(row.variant_key);
        const impressions = Number(row.impressions ?? 0);
        const clicks = Number(row.clicks ?? 0);
        const arr = blocks.get(blockType) ?? [];
        arr.push({
          experimentId,
          variantKey,
          // Mapper impressions -> "searches" så vi kan reuse
          // computeSearchAbVariantStats (CTR = clicks/impressions).
          searches: impressions,
          clicks,
          impressions,
          addToCarts: Number(row.add_to_carts ?? 0),
          purchases: Number(row.purchases ?? 0),
        });
        blocks.set(blockType, arr);
      }

      const blockReports = Array.from(blocks.entries()).map(([blockType, rows]) => {
        const extras = new Map<string, ExtraRow>();
        for (const row of rows) {
          extras.set(row.variantKey, { addToCarts: row.addToCarts, purchases: row.purchases });
        }
        const stats = computeSearchAbVariantStats(rows.map((r) => ({
          experimentId: r.experimentId,
          variantKey: r.variantKey,
          searches: r.searches,
          clicks: r.clicks,
          impressions: r.impressions,
        })));
        const variants = stats.map((s) => {
          const extra = extras.get(s.variantKey) ?? { addToCarts: 0, purchases: 0 };
          const conversionRate = s.impressions > 0 ? extra.purchases / s.impressions : 0;
          return {
            tag: s.tag,
            variantKey: s.variantKey,
            impressions: s.impressions,
            clicks: s.clicks,
            ctr: s.ctr,
            addToCarts: extra.addToCarts,
            purchases: extra.purchases,
            conversionRate,
            isControl: s.isControl,
            controlCtr: s.controlCtr,
            lift: s.lift,
            pValue: s.pValue,
            confidenceLow: s.confidenceLow,
            confidenceHigh: s.confidenceHigh,
            recommendation: s.recommendation,
          };
        });
        return { blockType, variants };
      }).sort((a, b) => a.blockType.localeCompare(b.blockType));

      res.json({
        experimentId,
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        blocks: blockReports,
        config: {
          minSamplePerVariant: SEARCH_AB_MIN_SAMPLE_PER_VARIANT,
          significanceAlpha: SEARCH_AB_SIGNIFICANCE_ALPHA,
        },
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "rec-ab report failed", { err: String(err) });
      res.status(500).json({ error: "rec_ab_report_failed" });
    }
  });

  // Hjelpe-endepunkt: liste over eksperimenter som faktisk har
  // rec-events i perioden, slik at frontend kan vise et drop-down uten å
  // måtte joine selv.
  app.get("/api/admin/reports/recommendations/ab", requireAdmin, async (req, res) => {
    try {
      const { ensureRecEvents } = await import("../services/recommendations/personalized");
      await ensureRecEvents();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const r = await db.execute<{
        experiment_id: string;
        impressions: number;
        clicks: number;
        variant_count: number;
      }>(sql`
        SELECT experiment_id,
               COUNT(*) FILTER (WHERE event_name = 'impression')::int AS impressions,
               COUNT(*) FILTER (WHERE event_name = 'click')::int      AS clicks,
               COUNT(DISTINCT variant_key)::int                       AS variant_count
          FROM recommendation_events
         WHERE experiment_id IS NOT NULL
           AND variant_key IS NOT NULL
           AND created_at >= ${from} AND created_at < ${to}
           ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
         GROUP BY experiment_id
         ORDER BY impressions DESC
      `);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        experiments: r.rows.map((row) => ({
          experimentId: String(row.experiment_id),
          impressions: Number(row.impressions ?? 0),
          clicks: Number(row.clicks ?? 0),
          variantCount: Number(row.variant_count ?? 0),
        })),
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "rec-ab list failed", { err: String(err) });
      res.status(500).json({ error: "rec_ab_list_failed" });
    }
  });

  // List bot-flagg (front-scopet).
  app.get("/api/admin/search-bot-flags", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAbExperimentsTable();
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const rows = front.frontFilter
        ? await db.select().from(searchBotFlags).where(eq(searchBotFlags.frontId, front.frontFilter)).orderBy(desc(searchBotFlags.lastSeenAt)).limit(200)
        : await db.select().from(searchBotFlags).orderBy(desc(searchBotFlags.lastSeenAt)).limit(200);
      res.json({ flags: rows });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "list bot flags failed", { err: String(err) });
      res.status(500).json({ error: "list_bot_flags_failed" });
    }
  });

  // Slett (un-flag) en visitor.
  app.delete("/api/admin/search-bot-flags/:id", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAbExperimentsTable();
      const id = String(req.params.id);
      const [existing] = await db.select().from(searchBotFlags).where(eq(searchBotFlags.id, id));
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (existing.frontId && !userCanAccessFront(req, existing.frontId)) {
        return res.status(403).json({ error: "front_access_denied" });
      }
      await db.delete(searchBotFlags).where(eq(searchBotFlags.id, id));
      res.json({ ok: true });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "delete bot flag failed", { err: String(err) });
      res.status(500).json({ error: "delete_bot_flag_failed" });
    }
  });

  // Per-front-aggregat for superadmin (search/click/CTR + bot-flagg-tellere).
  app.get("/api/admin/reports/search-analytics/by-front", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const sessionFrontId = currentSessionFrontId(req);
      // Kun superadmin (uten frontId-binding) ser hele tverrsnittet.
      if (sessionFrontId) return res.status(403).json({ error: "superadmin_only" });
      const { from, to } = parseRangeFromQuery(req);
      const r = await db.execute<{
        front_id: string | null;
        searches: number; clicks: number; bot_searches: number;
      }>(sql`
        SELECT front_id,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches,
               COUNT(*) FILTER (WHERE event_name = 'search_click')::int AS clicks,
               COUNT(*) FILTER (WHERE event_name = 'search_performed' AND bot_flagged = TRUE)::int AS bot_searches
          FROM search_analytics_events
          WHERE created_at >= ${from} AND created_at < ${to}
          GROUP BY front_id
          ORDER BY searches DESC
      `);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        fronts: r.rows.map((row) => {
          const searches = Number(row.searches ?? 0);
          const clicks = Number(row.clicks ?? 0);
          return {
            frontId: row.front_id,
            searches,
            clicks,
            botSearches: Number(row.bot_searches ?? 0),
            ctr: searches > 0 ? clicks / searches : 0,
          };
        }),
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "by-front failed", { err: String(err) });
      res.status(500).json({ error: "by_front_failed" });
    }
  });

  // Språk-distribusjon (siste 30 dager default).
  app.get("/api/admin/reports/search-analytics/languages", requireAdmin, async (req, res) => {
    try {
      await ensureSearchAnalyticsEventsTable();
      const { from, to } = parseRangeFromQuery(req);
      const front = resolveFrontFilter(req);
      if (front.denied) return res.status(403).json({ error: "front_access_denied" });
      const r = await db.execute<{ language: string | null; searches: number }>(sql`
        SELECT COALESCE(language, 'unknown') AS language,
               COUNT(*) FILTER (WHERE event_name = 'search_performed')::int AS searches
          FROM search_analytics_events
          WHERE created_at >= ${from} AND created_at < ${to}
            AND COALESCE(bot_flagged, FALSE) = FALSE
            ${front.frontFilter ? sql`AND front_id = ${front.frontFilter}` : sql``}
          GROUP BY COALESCE(language, 'unknown')
          ORDER BY searches DESC
      `);
      res.json({
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        languages: r.rows.map((row) => ({
          language: String(row.language ?? "unknown"),
          searches: Number(row.searches ?? 0),
        })),
      });
    } catch (err) {
      logger.error("AdminSearchAnalytics", "languages failed", { err: String(err) });
      res.status(500).json({ error: "languages_failed" });
    }
  });
}
