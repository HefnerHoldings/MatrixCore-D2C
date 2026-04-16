import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt, parseDateRange } from "./shared";
import { db } from "../db";
import { productEconomics } from "@shared/schema";
import { eq } from "drizzle-orm";
import { generateOrdersCSV, generateAnalyticsCSV, generateDashboardHTML, generateReportPDF } from "../export";
import { invalidateAllStatsCaches } from "../cache";
import { dashboardSettings } from "@shared/schema";
import {
  getComparisonStats,
  getDailyTrends,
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
