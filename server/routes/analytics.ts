import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt, parseDateRange } from "./shared";
import { db } from "../db";
import { productEconomics, products, orders } from "@shared/schema";
import { eq, sql, gte, count, desc } from "drizzle-orm";
import { generateOrdersCSV, generateAnalyticsCSV, generateDashboardHTML, generateReportPDF } from "../export";
import { invalidateAllStatsCaches } from "../cache";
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
} from "../google-analytics";

export function registerAnalyticsRoutes(app: Express) {
  // Top products by revenue/units in selected range, with 7-day trend.
  // Royal Tan is a single-SKU subscription site: when exactly one active product exists
  // we attribute all order rows to it (this is correct, not synthetic). With more than
  // one active SKU we fail loud since order line items aren't tracked yet.
  app.get("/api/analytics/top-products", requireAdmin, async (req, res) => {
    try {
      const range = (req.query.range as string | undefined)?.toLowerCase() || "week";
      const limit = clampInt(req.query.limit as string | undefined, 10, 1, 100);
      const days = range === "today" ? 1 : range === "month" ? 30 : 7;
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const activeProducts = await db.select({
        id: products.id,
        name: products.name,
        slug: products.slug,
      }).from(products).where(eq(products.status, "active"));

      if (activeProducts.length === 0) {
        return res.json({ range, days, products: [] });
      }

      if (activeProducts.length > 1) {
        return res.status(501).json({
          error: "Per-produkt salgstall krever ordre-linjeelementer (order_items-tabellen). Royal Tan har i dag ett aktivt produkt — denne feilen kommer når flere SKU-er er aktive samtidig. Se oppfølgingsoppgave #166.",
          activeProductCount: activeProducts.length,
        });
      }

      const product = activeProducts[0];

      const [agg] = await db.select({
        units: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders).where(
        sql`${orders.createdAt} >= ${startDate} AND ${orders.status} NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')`,
      );

      const trendRows = await db.execute(sql`
        SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS units,
               COALESCE(SUM(order_value), 0)::int AS revenue
        FROM orders
        WHERE created_at >= NOW() - INTERVAL '7 days'
          AND status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')
        GROUP BY day
        ORDER BY day ASC
      `);
      const trend = (trendRows.rows as Array<{ day: string; units: number; revenue: number }>).map(r => ({
        day: String(r.day),
        units: Number(r.units),
        revenue: Number(r.revenue),
      }));

      const result = [{
        id: product.id,
        name: product.name,
        slug: product.slug,
        category: "Kosttilskudd",
        units: Number(agg?.units ?? 0),
        revenue: Number(agg?.revenue ?? 0),
        trend,
        stockStatus: "unknown" as const,
      }];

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

  app.get("/api/analytics/funnel", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const stats = await storage.getFunnelStats(days);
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
      const result = await getDailySnapshot(days);
      res.json(result);
    } catch (error) {
      console.error("Daily snapshot error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglig oversikt" });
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
        return res.json({ connected: false, propertyId: null, propertyName: null, hasAnalyticsScope: false });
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
}
