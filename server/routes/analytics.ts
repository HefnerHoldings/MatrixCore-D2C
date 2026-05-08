import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt, parseDateRange, parseIncludeAdmin } from "./shared";
import { db } from "../db";
import { productEconomics, products, orders } from "@shared/schema";
import { eq, sql, gte, count, desc } from "drizzle-orm";
import { generateOrdersCSV, generateAnalyticsCSV, generateDashboardHTML, generateReportPDF } from "../export";
import { invalidateAllStatsCaches } from "../cache";
import { invalidateStorefrontProductsCache } from "../storage/storefront";
import { dashboardSettings } from "@shared/schema";
import {
  getComparisonStats,
  getDailyTrends,
  getDailySnapshot,
  getMonthlyRevenue,
  getPagesByConversion,
  getSourcesByConversion,
  getPurchaseJourneys,
  getPagePerformance,
  getSourceAttribution,
  getCohorts,
  getGeoAnalytics,
  getAttribution,
  getBehavior,
  getRetention,
  getCustomerIntelligence,
  getDemographics,
  getOrderJourney,
  getConversionRateSnapshot,
  getRepurchaseSnapshot,
} from "../services/analytics-service";
import {
  getSalesDashboard,
  computeEconomics,
  productEconomicsSchema,
  seedProductEconomics,
} from "../services/sales-dashboard-service";
import {
  isGA4Configured,
  getGA4Status,
  listGA4Properties,
  setSelectedPropertyId,
  fetchGA4Metrics,
  getCachedGA4Data,
  syncGA4DailyData,
  disconnectGA4,
  getGa4SyncHistory,
} from "../google-analytics";

export function registerAnalyticsRoutes(app: Express) {
  // Top products by revenue/units in selected range, aggregated from
  // order_items joined to orders. Each line item carries the real product_id,
  // quantity and unit price so the split is correct regardless of how many
  // SKUs exist in the catalog.
  app.get("/api/analytics/top-products", requireAdmin, async (req, res) => {
    try {
      const range = (req.query.range as string | undefined)?.toLowerCase() || "week";
      const limit = clampInt(req.query.limit as string | undefined, 10, 1, 100);
      const days = range === "today" ? 1 : range === "month" ? 30 : 7;
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      const trendStart = new Date();
      trendStart.setDate(trendStart.getDate() - 7);

      const excludedStatuses = [
        "cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent",
      ];

      const [aggregates, trendRows] = await Promise.all([
        storage.getTopProductsBySales(startDate, excludedStatuses),
        storage.getProductSalesTrend(trendStart, excludedStatuses),
      ]);

      // Group trend rows by product id so each product gets its own daily series.
      const trendByProduct = new Map<string, Array<{ day: string; units: number; revenue: number }>>();
      for (const r of trendRows) {
        const key = r.productId || `__slug:${r.productSlug || ""}`;
        const list = trendByProduct.get(key) || [];
        list.push({ day: r.day, units: r.units, revenue: r.revenue });
        trendByProduct.set(key, list);
      }

      const result = aggregates.map(p => {
        const key = p.productId || `__slug:${p.productSlug || ""}`;
        return {
          id: p.productId || p.productSlug || p.productName,
          name: p.productName,
          slug: p.productSlug,
          category: "Kosttilskudd",
          units: p.units,
          revenue: p.revenue,
          trend: trendByProduct.get(key) || [],
          stockStatus: "unknown" as const,
        };
      });

      res.json({ range, days, products: result.slice(0, limit) });
    } catch (error) {
      console.error("Top products error:", error);
      res.status(500).json({ error: "Kunne ikke hente toppprodukter" });
    }
  });

  // Channel split — orders/revenue per traffic source with delta vs previous period
  app.get("/api/analytics/channel-split", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      const prevEndDate = new Date(startDate.getTime() - 1);
      const prevStartDate = new Date(prevEndDate.getTime() - days * 24 * 60 * 60 * 1000);

      function classify(source: string | null, medium: string | null): string {
        const s = (source || "").toLowerCase();
        const m = (medium || "").toLowerCase();
        if (!s && !m) return "Direkte";
        if (s.includes("google") || s === "adwords") return "Google";
        if (s.includes("facebook") || s.includes("instagram") || s.includes("meta")) return "Meta/Instagram";
        if (s.includes("klarna")) return "Klarna";
        if (m === "email" || s.includes("mail") || s.includes("newsletter") || s.includes("klaviyo")) return "E-post";
        if (m === "organic" || s.includes("organic") || s.includes("seo")) return "Organisk";
        if (m === "direct") return "Direkte";
        return s.charAt(0).toUpperCase() + s.slice(1);
      }

      type Row = { utmSource: string | null; utmMedium: string | null; orderCount: number; revenue: number };
      const currentRows = await db.select({
        utmSource: orders.utmSource,
        utmMedium: orders.utmMedium,
        orderCount: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders)
        .where(sql`${orders.createdAt} >= ${startDate} AND ${orders.status} NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')`)
        .groupBy(orders.utmSource, orders.utmMedium);

      const prevRows = await db.select({
        utmSource: orders.utmSource,
        utmMedium: orders.utmMedium,
        orderCount: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders)
        .where(sql`${orders.createdAt} >= ${prevStartDate} AND ${orders.createdAt} < ${startDate} AND ${orders.status} NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')`)
        .groupBy(orders.utmSource, orders.utmMedium);

      const aggregate = (rows: Row[]) => {
        const out = new Map<string, { orders: number; revenue: number }>();
        for (const r of rows) {
          const channel = classify(r.utmSource, r.utmMedium);
          const cur = out.get(channel) || { orders: 0, revenue: 0 };
          cur.orders += Number(r.orderCount);
          cur.revenue += Number(r.revenue);
          out.set(channel, cur);
        }
        return out;
      };

      const cur = aggregate(currentRows as Row[]);
      const prev = aggregate(prevRows as Row[]);

      const totalOrders = Array.from(cur.values()).reduce((s, v) => s + v.orders, 0);
      const totalRevenue = Array.from(cur.values()).reduce((s, v) => s + v.revenue, 0);

      const channels = Array.from(cur.entries()).map(([channel, data]) => {
        const prevData = prev.get(channel) || { orders: 0, revenue: 0 };
        const deltaRevenue = prevData.revenue > 0
          ? Math.round(((data.revenue - prevData.revenue) / prevData.revenue) * 10000) / 100
          : (data.revenue > 0 ? 100 : 0);
        return {
          channel,
          orders: data.orders,
          revenue: data.revenue,
          share: totalRevenue > 0 ? Math.round((data.revenue / totalRevenue) * 10000) / 100 : 0,
          deltaRevenue,
        };
      }).sort((a, b) => b.revenue - a.revenue);

      res.json({ days, totalOrders, totalRevenue, channels });
    } catch (error) {
      console.error("Channel split error:", error);
      res.status(500).json({ error: "Kunne ikke hente kanalfordeling" });
    }
  });

  // Task #922 — Per-produkt View → Cart → Purchase-trakt. Drives av
  // `storefront_product_events` (view_item / add_to_cart / begin_checkout)
  // joined med `order_items` for autoritative kjøpstall. Brukes av
  // "Konverteringstrakt per produkt"-kortet i Salgs-rapporten.
  app.get("/api/analytics/product-funnel", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const { getProductFunnel } = await import("../services/storefront-analytics");
      const result = await getProductFunnel(days);
      res.json(result);
    } catch (error) {
      console.error("Product funnel error:", error);
      res.status(500).json({ error: "Kunne ikke hente produkt-trakten" });
    }
  });

  // Task #1411 — Scroll-engasjement per produkt. Aggregerer
  // `view_item_scroll_50` / `view_item_scroll_90` mot `view_item` slik
  // at innholds-teamet kan se hvilke produkt-sider som "bouncer" tidlig.
  // Støtter både `days` (default 30) og eksplisitt `from`/`to` for
  // dato-filter i UI.
  app.get("/api/analytics/product-scroll-engagement", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const fromRaw = typeof req.query.from === "string" ? req.query.from : undefined;
      const toRaw = typeof req.query.to === "string" ? req.query.to : undefined;
      const fromDate = fromRaw ? new Date(fromRaw) : undefined;
      const toDate = toRaw ? new Date(toRaw) : undefined;
      if (fromDate && Number.isNaN(fromDate.getTime())) {
        return res.status(400).json({ error: "Ugyldig from-dato" });
      }
      if (toDate && Number.isNaN(toDate.getTime())) {
        return res.status(400).json({ error: "Ugyldig to-dato" });
      }
      const { getProductScrollEngagement } = await import("../services/storefront-analytics");
      const result = await getProductScrollEngagement(days, {
        from: fromDate,
        to: toDate,
      });
      // Korte cache-perioder; tallene oppdateres når nye events kommer inn.
      res.setHeader("Cache-Control", "no-store");
      res.json(result);
    } catch (error) {
      console.error("Product scroll engagement error:", error);
      res.status(500).json({ error: "Kunne ikke hente scroll-engasjement" });
    }
  });

  // Task #1514 — Scroll-engasjement per artikkel. Speiler
  // /product-scroll-engagement (Task #1411), men aggregerer over
  // `storefront_article_events` slik at innholds-teamet kan rangere
  // artikler etter "lese-fullføring" og finne artikler som mister
  // leseren tidlig.
  app.get("/api/analytics/article-scroll-engagement", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const fromRaw = typeof req.query.from === "string" ? req.query.from : undefined;
      const toRaw = typeof req.query.to === "string" ? req.query.to : undefined;
      const fromDate = fromRaw ? new Date(fromRaw) : undefined;
      const toDate = toRaw ? new Date(toRaw) : undefined;
      if (fromDate && Number.isNaN(fromDate.getTime())) {
        return res.status(400).json({ error: "Ugyldig from-dato" });
      }
      if (toDate && Number.isNaN(toDate.getTime())) {
        return res.status(400).json({ error: "Ugyldig to-dato" });
      }
      const { getArticleScrollEngagement } = await import("../services/storefront-analytics");
      const result = await getArticleScrollEngagement(days, {
        from: fromDate,
        to: toDate,
      });
      res.setHeader("Cache-Control", "no-store");
      res.json(result);
    } catch (error) {
      console.error("Article scroll engagement error:", error);
      res.status(500).json({ error: "Kunne ikke hente scroll-engasjement for artikler" });
    }
  });

  app.get("/api/analytics/funnel", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      // Task #361 — admin-trafikk filtreres som standard.
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const stats = await storage.getFunnelStats(days, { excludeAdmin: !includeAdmin });
      res.json(stats);
    } catch (error) {
      console.error("Funnel stats error:", error);
      res.status(500).json({ error: "Could not get funnel stats" });
    }
  });

  app.get("/api/analytics/comparison", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate, prevStartDate, prevEndDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string }
      );
      const result = await getComparisonStats(startDate, endDate, prevStartDate, prevEndDate);
      res.json(result);
    } catch (error) {
      console.error("Comparison stats error:", error);
      res.status(500).json({ error: "Could not get comparison stats" });
    }
  });

  app.get("/api/admin/export/orders-csv", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const csv = await generateOrdersCSV(days);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-ordrer-${new Date().toISOString().split('T')[0]}.csv"`);
      res.send('\ufeff' + csv);
    } catch (error) {
      res.status(500).json({ error: "Eksport feilet" });
    }
  });

  app.get("/api/admin/export/analytics-csv", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const csv = await generateAnalyticsCSV(days);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-analyse-${new Date().toISOString().split('T')[0]}.csv"`);
      res.send('\ufeff' + csv);
    } catch (error) {
      res.status(500).json({ error: "Eksport feilet" });
    }
  });

  app.get("/api/admin/export/dashboard-pdf", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const html = await generateDashboardHTML(days);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-rapport-${new Date().toISOString().split('T')[0]}.html"`);
      res.send(html);
    } catch (error) {
      res.status(500).json({ error: "Rapport feilet" });
    }
  });

  app.get("/api/admin/export/report-pdf", requireAdmin, async (req, res) => {
    try {
      const type = (req.query.type as string) || "dashboard";
      const days = parseInt(req.query.period as string) || parseInt(req.query.days as string) || 30;
      const validTypes = ["dashboard", "orders", "campaigns"];
      if (!validTypes.includes(type)) {
        return res.status(400).json({ error: "Ugyldig rapporttype. Velg: dashboard, orders, campaigns" });
      }
      const pdfBuffer = await generateReportPDF(type, days);
      const typeLabels: Record<string, string> = { dashboard: "dashboard", orders: "ordrer", campaigns: "kampanjer" };
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-${typeLabels[type]}-${new Date().toISOString().split('T')[0]}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      console.error("PDF report error:", error);
      res.status(500).json({ error: "PDF-rapport feilet" });
    }
  });

  app.post("/api/admin/cache/refresh", requireAdmin, async (_req, res) => {
    invalidateAllStatsCaches();
    res.json({ success: true, message: "Cache invalidert" });
  });

  app.get("/api/orders/stats", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const stats = await storage.getOrderStats(days);
      res.json(stats);
    } catch (error) {
      console.error("Order stats error:", error);
      res.status(500).json({ error: "Could not get order stats" });
    }
  });

  app.get("/api/analytics/daily-trends", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getDailyTrends(days);
      res.json(result);
    } catch (error) {
      console.error("Daily trends error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  app.get("/api/analytics/daily-snapshot", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 30);
      const endDateRaw = (req.query.endDate as string | undefined) || undefined;
      let endDate: Date | undefined;
      if (endDateRaw) {
        // Parser eksplisitt som YYYY-MM-DD i lokal tidssone for å unngå
        // TZ-skliing (new Date("2025-05-01") tolkes som UTC midnatt og kan
        // ende opp én dag før/etter på ikke-UTC servere).
        const m = endDateRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) {
          const y = Number(m[1]);
          const mo = Number(m[2]);
          const d = Number(m[3]);
          const parsed = new Date(y, mo - 1, d);
          if (!Number.isNaN(parsed.getTime())) {
            endDate = parsed;
          }
        }
      }
      const result = await getDailySnapshot(days, endDate);
      res.json(result);
    } catch (error) {
      console.error("Daily snapshot error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglig oversikt" });
    }
  });

  // Task #608 — Pulse-toppen: Konverteringsrate
  // GA4 sessions vs completed orders for siste N dager. Når GA4 ikke
  // er koblet, returneres `ga4Connected:false` slik at UI kan vise
  // CTA-en "Koble GA4 nå" i stedet for et tomt tall.
  app.get("/api/analytics/conversion-rate", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getConversionRateSnapshot(days);
      res.json(result);
    } catch (error: any) {
      console.error("Conversion rate snapshot error:", error);
      res.status(500).json({ error: "Kunne ikke hente konverteringsrate" });
    }
  });

  // Task #608 — Pulse-toppen: Gjenkjøpsandel
  // Andel kunder med ≥2 ordre i valgte vindu. Standardvindu 90 dager —
  // klamper [30..365] for å unngå overraskelser fra rekvirenten.
  app.get("/api/analytics/repurchase-rate", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 90, 30, 365);
      const result = await getRepurchaseSnapshot(days);
      res.json(result);
    } catch (error: any) {
      console.error("Repurchase rate snapshot error:", error);
      res.status(500).json({ error: "Kunne ikke hente gjenkjøpsandel" });
    }
  });

  app.get("/api/analytics/monthly-revenue", requireAdmin, async (req, res) => {
    try {
      const months = clampInt(req.query.months as string | undefined, 12, 1, 24);
      const result = await getMonthlyRevenue(months);
      res.json(result);
    } catch (error) {
      console.error("Monthly revenue error:", error);
      res.status(500).json({ error: "Kunne ikke hente månedsomsetning" });
    }
  });

  app.get("/api/analytics/pages-by-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getPagesByConversion(days);
      res.json(result);
    } catch (error) {
      console.error("Pages by conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente sider etter konvertering" });
    }
  });

  app.get("/api/analytics/sources-by-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getSourcesByConversion(days);
      res.json(result);
    } catch (error) {
      console.error("Sources by conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente kilder etter konvertering" });
    }
  });

  app.get("/api/analytics/purchase-journeys", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const result = await getPurchaseJourneys(days);
      res.json(result);
    } catch (error) {
      console.error("Purchase journeys error:", error);
      res.status(500).json({ error: "Kunne ikke hente kjøpsbaner" });
    }
  });

  app.get("/api/analytics/page-performance", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getPagePerformance(days);
      res.json(result);
    } catch (error) {
      console.error("Page performance error:", error);
      res.status(500).json({ error: "Kunne ikke hente sideytelse" });
    }
  });

  app.get("/api/analytics/source-attribution", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getSourceAttribution(days);
      res.json(result);
    } catch (error) {
      console.error("Source attribution error:", error);
      res.status(500).json({ error: "Kunne ikke hente kildeattribusjon" });
    }
  });

  app.get("/api/admin/settings/:key", requireAdmin, async (req, res) => {
    try {
      const rows = await db.select().from(dashboardSettings).where(eq(dashboardSettings.key, req.params.key)).limit(1);
      if (rows.length === 0) {
        return res.json({ key: req.params.key, value: null });
      }
      res.json({ key: rows[0].key, value: rows[0].value });
    } catch (error) {
      console.error("Get setting error:", error);
      res.status(500).json({ error: "Kunne ikke hente innstilling" });
    }
  });

  app.put("/api/admin/settings/:key", requireAdmin, async (req, res) => {
    try {
      const { value } = req.body;
      if (value === undefined) {
        return res.status(400).json({ error: "Verdi er påkrevd" });
      }
      if (req.params.key === "conversion_events") {
        if (!Array.isArray(value) || !value.every((v: any) => typeof v === "string" && /^[a-z_]+$/.test(v))) {
          return res.status(400).json({ error: "conversion_events må være en liste med gyldige stegnavn (a-z og underscore)" });
        }
      }
      const existing = await db.select().from(dashboardSettings).where(eq(dashboardSettings.key, req.params.key)).limit(1);
      if (existing.length > 0) {
        await db.update(dashboardSettings)
          .set({ value, updatedAt: new Date() })
          .where(eq(dashboardSettings.key, req.params.key));
      } else {
        await db.insert(dashboardSettings).values({ key: req.params.key, value });
      }
      res.json({ key: req.params.key, value });
    } catch (error) {
      console.error("Update setting error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere innstilling" });
    }
  });

  app.get("/api/analytics/cohorts", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 90, 7, 365);
      const result = await getCohorts(days);
      res.json(result);
    } catch (error) {
      console.error("Cohort analysis error:", error);
      res.status(500).json({ error: "Kunne ikke hente kohorteanalyse" });
    }
  });

  app.get("/api/analytics/geo", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getGeoAnalytics(days);
      res.json(result);
    } catch (error) {
      console.error("Geo analytics error:", error);
      res.status(500).json({ error: "Kunne ikke hente geografisk data" });
    }
  });

  app.get("/api/analytics/traffic-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      // Task #1163 — multi-tenant filter. Standard er den fronten admin
      // er logget inn på (session-frontId). Super-admin uten aktiv front
      // ser «alle fronter» (frontId=null) og kan eksplisitt velge én via
      // `?frontId=<id>` eller tvinge "alle" med `?frontId=all`.
      const role = req.session.role;
      const sessionFrontId = req.session.frontId ?? null;
      const queryFrontId = (req.query.frontId as string | undefined) ?? null;
      let frontId: string | null;
      if (role === "superadmin") {
        if (queryFrontId === null) frontId = sessionFrontId;
        else if (queryFrontId === "" || queryFrontId === "all") frontId = null;
        else frontId = queryFrontId;
      } else {
        // Vanlig admin: alltid bundet til sin egen aktive front. Ignorer
        // klient-overstyringer for å unngå cross-tenant data-lekkasje.
        // Hvis sesjonen mangler frontId vil et `null`-filter degenerere
        // til "alle fronter" inne i tjenesten — som er broken access
        // control. Vi avviser i stedet eksplisitt med 403.
        if (!sessionFrontId) {
          return res.status(403).json({
            error: "Ingen aktiv front for denne brukeren — kan ikke vise rapporten",
          });
        }
        frontId = sessionFrontId;
      }
      const { getTrafficConversionReport } = await import("../services/traffic-conversion-service");
      const result = await getTrafficConversionReport(days, frontId);
      res.json({ ...result, frontId });
    } catch (error) {
      console.error("Traffic-conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente trafikk-konverterings-rapport" });
    }
  });

  // Task #1161 — CSV-eksport av samme rapport. Markedsteamet bruker den
  // til styre-møter og månedsrapporter. Gjenbruker access-control-logikken
  // og vindu-clampet fra JSON-endepunktet over for å unngå drift.
  app.get("/api/analytics/traffic-conversion.csv", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const role = req.session.role;
      const sessionFrontId = req.session.frontId ?? null;
      const queryFrontId = (req.query.frontId as string | undefined) ?? null;
      let frontId: string | null;
      if (role === "superadmin") {
        if (queryFrontId === null) frontId = sessionFrontId;
        else if (queryFrontId === "" || queryFrontId === "all") frontId = null;
        else frontId = queryFrontId;
      } else {
        if (!sessionFrontId) {
          return res.status(403).json({
            error: "Ingen aktiv front for denne brukeren — kan ikke eksportere rapporten",
          });
        }
        frontId = sessionFrontId;
      }
      const { getTrafficConversionReport, buildTrafficConversionCsv } = await import(
        "../services/traffic-conversion-service"
      );
      const report = await getTrafficConversionReport(days, frontId);
      const csv = buildTrafficConversionCsv(report);
      // Filnavn: `seo-llm-konvertering-30d-2026-05-05.csv`. Datoen er
      // siste dag i vinduet (i dag, UTC) — gir en tydelig "snapshot per
      // dato"-konvensjon for arkivering.
      const today = new Date().toISOString().slice(0, 10);
      const filename = `seo-llm-konvertering-${days}d-${today}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (error) {
      console.error("Traffic-conversion CSV error:", error);
      res.status(500).json({ error: "Kunne ikke eksportere trafikk-konverterings-rapport" });
    }
  });

  app.get("/api/analytics/attribution", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getAttribution(days);
      res.json(result);
    } catch (error) {
      console.error("Attribution analysis error:", error);
      res.status(500).json({ error: "Kunne ikke hente attribusjonsdata" });
    }
  });

  app.get("/api/analytics/behavior", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getBehavior(days);
      res.json(result);
    } catch (error) {
      console.error("Behavior analytics error:", error);
      res.status(500).json({ error: "Kunne ikke hente atferdsdata" });
    }
  });

  app.get("/api/analytics/retention", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 180, 30, 730);
      const result = await getRetention(days);
      res.json(result);
    } catch (error) {
      console.error("Retention analytics error:", error);
      res.status(500).json({ error: "Kunne ikke hente retensjonsdata" });
    }
  });

  app.get("/api/analytics/customer-intelligence", requireAdmin, async (req, res) => {
    try {
      const result = await getCustomerIntelligence();
      res.json(result);
    } catch (error) {
      console.error("Customer intelligence error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundeintelligens" });
    }
  });

  app.get("/api/analytics/demographics", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const result = await getDemographics(days);
      res.json(result);
    } catch (error) {
      console.error("Demographics error:", error);
      res.status(500).json({ error: "Kunne ikke hente demografidata" });
    }
  });

  app.get("/api/orders/:id/journey", requireAdmin, async (req, res) => {
    try {
      const result = await getOrderJourney(req.params.id);
      if (!result) {
        return res.status(404).json({ error: "Ordre ikke funnet" });
      }
      res.json(result);
    } catch (error) {
      console.error("Customer journey error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundereise" });
    }
  });

  app.get("/api/admin/product-economics", requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(productEconomics).orderBy(productEconomics.productName);
      res.json(rows.map(computeEconomics));
    } catch (error) {
      console.error("Product economics list error:", error);
      res.status(500).json({ error: "Kunne ikke hente produktregnskap" });
    }
  });

  app.post("/api/admin/product-economics", requireAdmin, async (req, res) => {
    try {
      const parsed = productEconomicsSchema.parse(req.body);
      const [row] = await db.insert(productEconomics).values(parsed).returning();
      // Task #1061 — pris/økonomi-rad påvirker storefront-listens
      // pris-fallback (introPrice/monthlyPrice).
      invalidateStorefrontProductsCache();
      res.status(201).json(computeEconomics(row));
    } catch (error: any) {
      if (error?.name === "ZodError") {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      if (error?.code === "23505") {
        return res.status(409).json({ error: "Produkt med denne slug finnes allerede" });
      }
      console.error("Product economics create error:", error);
      res.status(500).json({ error: "Kunne ikke opprette produktregnskap" });
    }
  });

  app.put("/api/admin/product-economics/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = productEconomicsSchema.partial().parse(req.body);
      const [existing] = await db.select().from(productEconomics).where(eq(productEconomics.id, id));
      if (!existing) {
        return res.status(404).json({ error: "Produktregnskap ikke funnet" });
      }
      const [updated] = await db.update(productEconomics).set(parsed).where(eq(productEconomics.id, id)).returning();
      // Task #1061 — pris-endring påvirker storefront-listens fallback-pris.
      invalidateStorefrontProductsCache();
      res.json(computeEconomics(updated));
    } catch (error: any) {
      if (error?.name === "ZodError") {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      if (error?.code === "23505") {
        return res.status(409).json({ error: "Produkt med denne slug finnes allerede" });
      }
      console.error("Product economics update error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere produktregnskap" });
    }
  });

  app.get("/api/orders/sales-dashboard", requireAdmin, async (req, res) => {
    try {
      const query = req.query as { from?: string; to?: string; compareFrom?: string; compareTo?: string; days?: string };
      const result = await getSalesDashboard(query, clampInt);
      res.json(result);
    } catch (error) {
      console.error("Sales dashboard error:", error);
      res.status(500).json({ error: "Kunne ikke hente salgsdashboard" });
    }
  });

  seedProductEconomics();

  app.get("/api/ga4/status", requireAdmin, async (_req, res) => {
    try {
      if (!isGA4Configured()) {
        // Task #392 — returner samme shape som getGA4Status() for å unngå
        // `undefined` i KPI-kortene på den nye GA4-konfig-siden.
        return res.json({
          connected: false,
          propertyId: null,
          propertyName: null,
          hasAnalyticsScope: false,
          lastSyncAt: null,
          rowsLast24h: 0,
        });
      }
      const status = await getGA4Status();
      res.json(status);
    } catch (error: any) {
      console.error("GA4 status error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/ga4/properties", requireAdmin, async (_req, res) => {
    try {
      const properties = await listGA4Properties();
      res.json({ properties });
    } catch (error: any) {
      console.error("GA4 properties error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ga4/select-property", requireAdmin, async (req, res) => {
    try {
      const { propertyId, propertyName } = req.body;
      if (!propertyId || typeof propertyId !== "string" || !/^\d+$/.test(propertyId)) {
        return res.status(400).json({ error: "propertyId er påkrevd og må være et numerisk GA4 property-ID" });
      }
      await setSelectedPropertyId(propertyId);

      if (propertyName) {
        const existing = await db.select().from(dashboardSettings)
          .where(eq(dashboardSettings.key, "ga4_property_name"))
          .limit(1);
        if (existing.length > 0) {
          await db.update(dashboardSettings)
            .set({ value: propertyName, updatedAt: new Date() })
            .where(eq(dashboardSettings.key, "ga4_property_name"));
        } else {
          await db.insert(dashboardSettings).values({ key: "ga4_property_name", value: propertyName });
        }
      }

      res.json({ success: true, propertyId });
    } catch (error: any) {
      console.error("GA4 select property error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/ga4/metrics", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const startStr = startDate.toISOString().split("T")[0];
      const endStr = endDate.toISOString().split("T")[0];

      const metrics = await fetchGA4Metrics(startStr, endStr);
      const cached = await getCachedGA4Data(days);

      res.json({ metrics, daily: cached, period: { start: startStr, end: endStr, days } });
    } catch (error: any) {
      console.error("GA4 metrics error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ga4/sync", requireAdmin, async (_req, res) => {
    try {
      const result = await syncGA4DailyData();
      res.json(result);
    } catch (error: any) {
      console.error("GA4 sync error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Frakoble GA4 — sletter property-konfig og setter disconnected-flagg
  // slik at status går til "ikke koblet". Tokens i adPlatformConnections
  // beholdes fordi de deles med Google Search Console (samme OAuth-flyt).
  app.delete("/api/ga4/connection", requireAdmin, async (_req, res) => {
    try {
      await disconnectGA4();
      res.json({ success: true });
    } catch (error: any) {
      console.error("GA4 disconnect error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Sync-historikk — siste 30 dager fra ga4_daily_cache. En rad per dag
  // hvor data ble importert; sortert nyeste først.
  app.get("/api/ga4/sync-history", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 90);
      const history = await getGa4SyncHistory(days);
      res.json({ history, days });
    } catch (error: any) {
      console.error("GA4 sync history error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Task #448 — Topp-sider fra gsc_metrics (fyller "ekte" Search Console-data
  // i SeoRadar). Aggregerer siste 7 dager og returnerer topp 10 etter klikk.
  app.get("/api/admin/gsc-metrics/top-pages", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 90);
      const { db } = await import("../db");
      const { gscMetrics } = await import("@shared/schema");
      const { sql } = await import("drizzle-orm");
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const rows = await db
        .select({
          pageUrl: gscMetrics.pageUrl,
          clicks: sql<number>`SUM(${gscMetrics.clicks})`,
          impressions: sql<number>`SUM(${gscMetrics.impressions})`,
          position: sql<number>`AVG(${gscMetrics.position})`,
        })
        .from(gscMetrics)
        .where(sql`${gscMetrics.date} >= ${since}`)
        .groupBy(gscMetrics.pageUrl)
        .orderBy(sql`SUM(${gscMetrics.clicks}) DESC`)
        .limit(10);
      res.json({
        days,
        rows: rows.map((r) => ({
          pageUrl: r.pageUrl,
          clicks: Number(r.clicks ?? 0),
          impressions: Number(r.impressions ?? 0),
          ctr: Number(r.impressions ?? 0) > 0 ? Math.round((Number(r.clicks ?? 0) / Number(r.impressions ?? 1)) * 1000) / 10 : 0,
          position: Math.round(Number(r.position ?? 0) * 10) / 10,
        })),
      });
    } catch (error: any) {
      console.error("GSC top pages error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Task #448 — Kanal-fordeling fra ga4_metrics for RapportBygger.
  // Aggregerer sesjoner over de siste N dagene per dimensjonsverdi.
  app.get("/api/admin/ga4-metrics/by-channel", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 90);
      const dimension = String(req.query.dimension ?? "sessionDefaultChannelGroup");
      const { db } = await import("../db");
      const { ga4Metrics } = await import("@shared/schema");
      const { sql, eq, and, gte } = await import("drizzle-orm");
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const rows = await db
        .select({
          dimensionValue: ga4Metrics.dimensionValue,
          sessions: sql<number>`SUM(${ga4Metrics.sessions})`,
          users: sql<number>`SUM(${ga4Metrics.users})`,
          pageViews: sql<number>`SUM(${ga4Metrics.pageViews})`,
          conversions: sql<number>`SUM(${ga4Metrics.conversions})`,
          revenue: sql<number>`SUM(${ga4Metrics.revenue})`,
        })
        .from(ga4Metrics)
        .where(and(eq(ga4Metrics.dimension, dimension), gte(ga4Metrics.date, since)))
        .groupBy(ga4Metrics.dimensionValue)
        .orderBy(sql`SUM(${ga4Metrics.sessions}) DESC`);
      res.json({
        days,
        dimension,
        rows: rows.map((r) => ({
          dimensionValue: r.dimensionValue,
          sessions: Number(r.sessions ?? 0),
          users: Number(r.users ?? 0),
          pageViews: Number(r.pageViews ?? 0),
          conversions: Number(r.conversions ?? 0),
          revenue: Number(r.revenue ?? 0),
        })),
      });
    } catch (error: any) {
      console.error("GA4 by-channel error:", error);
      res.status(500).json({ error: error.message });
    }
  });
}
