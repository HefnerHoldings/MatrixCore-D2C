import type { Express, Request, Response } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt } from "./shared";
import { db } from "../db";
import { orders, audienceSegments, audienceSyncRuns, insertAudienceSegmentSchema, subscriptions, customers, customerHistory } from "@shared/schema";
import { eq, sql, count, desc } from "drizzle-orm";
import multer from "multer";

import {
  handleFraudReviewApprove,
  handleFraudReviewReject,
  processBulkOrderAction,
  getBadgeCounts,
  getActionItems,
  mapVisitorProfile,
  generateCustomerInsights,
  generateFraudInsights,
  generateFraudAssessment,
  retryWooCommerceOrder,
  importFraudCsv,
} from "../services/intelligence-service";

import {
  estimateSegmentSize,
  previewSegment,
  syncSegment,
  exportSegmentCsv,
  seedDefaultSegments,
} from "../services/segment-service";

export function registerIntelligenceRoutes(app: Express) {

  app.get("/api/admin/customers", requireAdmin, async (req, res) => {
    try {
      const { search, rfmSegment, minFraudScore, limit } = req.query;
      const customers = await storage.getCustomers({
        search: search as string,
        rfmSegment: rfmSegment as string,
        minFraudScore: minFraudScore ? parseInt(minFraudScore as string) : undefined,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json(customers);
    } catch (error) {
      console.error("Get customers error:", error);
      res.status(500).json({ error: "Kunne ikke hente kunder" });
    }
  });

  app.get("/api/admin/customers/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getCustomerStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente kundestatistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente kundestatistikk" });
    }
  });

  app.get("/api/admin/customers/:id", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const addresses = await storage.getCustomerAddresses(customer.id);
      const customerOrders = await storage.getOrdersByCustomerId(customer.id);
      res.json({ customer, addresses, orders: customerOrders });
    } catch (error) {
      console.error("Kunne ikke hente kunde:", error);
      res.status(500).json({ error: "Kunne ikke hente kunde" });
    }
  });

  app.put("/api/admin/customers/:id/block", requireAdmin, async (req, res) => {
    try {
      const { isBlocked } = req.body;
      const updated = await storage.updateCustomer(req.params.id, { isBlocked: !!isBlocked });
      if (!updated) return res.status(404).json({ error: "Kunde ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Kunne ikke oppdatere kunde:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kunde" });
    }
  });

  app.get("/api/admin/fraud/profiles", requireAdmin, async (req, res) => {
    try {
      const { isActive, limit } = req.query;
      const profiles = await storage.getFraudProfiles({
        isActive: isActive !== undefined ? isActive === 'true' : true,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json(profiles);
    } catch (error) {
      console.error("Kunne ikke hente svindelprofiler:", error);
      res.status(500).json({ error: "Kunne ikke hente svindelprofiler" });
    }
  });

  app.get("/api/admin/fraud/high-risk-orders", requireAdmin, async (req, res) => {
    try {
      const minScore = parseInt(req.query.minScore as string) || 31;
      const highRisk = await storage.getHighRiskOrders(minScore);
      res.json(highRisk);
    } catch (error) {
      console.error("Kunne ikke hente høyrisiko-ordrer:", error);
      res.status(500).json({ error: "Kunne ikke hente høyrisiko-ordrer" });
    }
  });

  app.post("/api/admin/fraud/review/:orderId", requireAdmin, async (req, res) => {
    try {
      const { action } = req.body;
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });

      if (action === 'approve') {
        const baseUrl = `https://${req.headers.host}`;
        const result = await handleFraudReviewApprove(order, baseUrl);
        res.json(result);
      } else if (action === 'reject') {
        const result = await handleFraudReviewReject(order);
        res.json(result);
      } else {
        res.status(400).json({ error: "Ugyldig handling" });
      }
    } catch (error: any) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("Fraud review error:", error);
      res.status(500).json({ error: "Kunne ikke behandle svindelgjennomgang" });
    }
  });

  app.post("/api/admin/orders/bulk-action", requireAdmin, async (req, res) => {
    try {
      const { orderIds, action } = req.body;
      if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
        return res.status(400).json({ error: "Ingen ordrer valgt" });
      }
      if (!["approve", "reject", "retry"].includes(action)) {
        return res.status(400).json({ error: "Ugyldig handling" });
      }

      const baseUrl = `https://${req.headers.host}`;
      const { results, summary } = await processBulkOrderAction(orderIds, action, baseUrl);
      res.json({ success: true, results, summary });
    } catch (error) {
      console.error("Bulk order action error:", error);
      res.status(500).json({ error: "Kunne ikke utføre bulk-handling" });
    }
  });

  app.post("/api/admin/fraud/deactivate/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deactivateFraudProfile(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke deaktivere profil:", error);
      res.status(500).json({ error: "Kunne ikke deaktivere profil" });
    }
  });

  app.get("/api/admin/badge-counts", requireAdmin, async (req, res) => {
    try {
      const result = await getBadgeCounts();
      res.json(result);
    } catch (error) {
      console.error("Badge counts error:", error);
      res.json({ orders: 0, fraud: 0, customers: 0, pendingReviews: 0 });
    }
  });

  app.get("/api/admin/action-items", requireAdmin, async (req, res) => {
    try {
      const result = await getActionItems();
      res.json(result);
    } catch (error) {
      console.error("Action items error:", error);
      res.json({ pendingReviewArticles: [], fraudHeldOrders: [] });
    }
  });

  app.get("/api/admin/visitor-profiles", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 200);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 100000);
      const profiles = await storage.getVisitorProfiles(limit, offset);
      const totalCount = await storage.getVisitorProfileCount();
      const mapped = profiles.map(mapVisitorProfile);
      res.json({ visitors: mapped, total: totalCount });
    } catch (error) {
      console.error("Visitor profiles error:", error);
      res.status(500).json({ error: "Could not get visitor profiles" });
    }
  });

  app.get("/api/admin/visitor-profiles/:visitorId", requireAdmin, async (req, res) => {
    try {
      const profile = await storage.getVisitorProfileByVisitorId(req.params.visitorId);
      if (!profile) return res.status(404).json({ error: "Not found" });
      res.json(profile);
    } catch (error) {
      console.error("Visitor profile error:", error);
      res.status(500).json({ error: "Could not get visitor profile" });
    }
  });

  app.get("/api/admin/fb/events", requireAdmin, async (req, res) => {
    try {
      const { eventName, success, limit, days } = req.query;
      const startDate = days ? new Date(Date.now() - parseInt(days as string) * 86400000) : undefined;
      const events = await storage.getFbEventLogs({
        eventName: eventName as string,
        success: success !== undefined ? success === 'true' : undefined,
        limit: limit ? parseInt(limit as string) : 100,
        startDate,
      });
      res.json(events);
    } catch (error) {
      console.error("Kunne ikke hente FB-hendelser:", error);
      res.status(500).json({ error: "Kunne ikke hente FB-hendelser" });
    }
  });

  app.get("/api/admin/fb/emq", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 365);
      const stats = await storage.getFbEmqStats(days);
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente EMQ-statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente EMQ-statistikk" });
    }
  });

  app.get("/api/admin/adblocker-stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAdBlockerStats();
      res.json(stats);
    } catch (error) {
      console.error("Ad blocker stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente annonseblokkering-statistikk" });
    }
  });

  app.get("/api/admin/vpn-stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getVpnStats();
      res.json(stats);
    } catch (error) {
      console.error("Failed to get VPN stats:", error);
      res.status(500).json({ error: "Failed to get VPN stats" });
    }
  });

  app.get("/api/admin/conversions/pending", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string;
      const pending = await storage.getPendingConversions(status);
      res.json(pending);
    } catch (error) {
      console.error("Kunne ikke hente ventende konverteringer:", error);
      res.status(500).json({ error: "Kunne ikke hente ventende konverteringer" });
    }
  });

  app.get("/api/admin/woo/sync-log", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 1000);
      const logs = await storage.getWooSyncLogs(limit);
      res.json(logs);
    } catch (error) {
      console.error("Kunne ikke hente synkroniseringslogg:", error);
      res.status(500).json({ error: "Kunne ikke hente synkroniseringslogg" });
    }
  });

  app.post("/api/admin/rfm/recompute", requireAdmin, async (req, res) => {
    try {
      const { recomputeAllRFM } = await import("../rfm-engine");
      const result = await recomputeAllRFM();
      res.json(result);
    } catch (error) {
      console.error("Kunne ikke beregne RFM:", error);
      res.status(500).json({ error: "Kunne ikke beregne RFM" });
    }
  });

  app.post("/api/admin/ai/customer-insights", requireAdmin, async (req, res) => {
    try {
      const result = await generateCustomerInsights();
      res.json(result);
    } catch (error) {
      console.error("AI customer insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere kundeinnsikt" });
    }
  });

  app.post("/api/admin/ai/fraud-insights", requireAdmin, async (req, res) => {
    try {
      const result = await generateFraudInsights();
      res.json(result);
    } catch (error) {
      console.error("AI fraud insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelinnsikt" });
    }
  });

  app.get("/api/admin/orders/by-phone/:phone", requireAdmin, async (req, res) => {
    try {
      const phone = decodeURIComponent(req.params.phone);
      const phoneOrders = await db.select()
        .from(orders)
        .where(eq(orders.phone, phone))
        .orderBy(desc(orders.createdAt));
      res.json(phoneOrders);
    } catch (error) {
      console.error("Get orders by phone error:", error);
      res.status(500).json({ error: "Kunne ikke hente ordrer for telefonnummer" });
    }
  });

  app.post("/api/admin/ai/fraud-assessment", requireAdmin, async (req, res) => {
    try {
      const { order, customerOrders } = req.body;
      if (!order) return res.status(400).json({ error: "Ordredata påkrevd" });
      const assessment = await generateFraudAssessment(order, customerOrders);
      res.json(assessment);
    } catch (error) {
      console.error("AI fraud assessment error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelvurdering" });
    }
  });

  app.get("/api/admin/segments", requireAdmin, async (_req, res) => {
    try {
      const segments = await db.select().from(audienceSegments).orderBy(desc(audienceSegments.createdAt));
      res.json(segments);
    } catch (error) {
      console.error("Get segments error:", error);
      res.status(500).json({ error: "Kunne ikke hente segmenter" });
    }
  });

  app.post("/api/admin/segments", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAudienceSegmentSchema.parse(req.body);
      const estimated = await estimateSegmentSize(parsed.rules as any);
      const [segment] = await db.insert(audienceSegments).values({
        ...parsed,
        estimatedSize: estimated,
      }).returning();
      res.json(segment);
    } catch (error) {
      console.error("Create segment error:", error);
      res.status(500).json({ error: "Kunne ikke opprette segment" });
    }
  });

  app.put("/api/admin/segments/:id", requireAdmin, async (req, res) => {
    try {
      const { name, description, rules, platforms, syncFrequency, isActive } = req.body;
      const estimated = rules ? await estimateSegmentSize(rules) : undefined;
      const updateData: any = { updatedAt: new Date() };
      if (name !== undefined) updateData.name = name;
      if (description !== undefined) updateData.description = description;
      if (rules !== undefined) updateData.rules = rules;
      if (platforms !== undefined) updateData.platforms = platforms;
      if (syncFrequency !== undefined) updateData.syncFrequency = syncFrequency;
      if (isActive !== undefined) updateData.isActive = isActive;
      if (estimated !== undefined) updateData.estimatedSize = estimated;
      const [updated] = await db.update(audienceSegments)
        .set(updateData)
        .where(eq(audienceSegments.id, req.params.id))
        .returning();
      res.json(updated);
    } catch (error) {
      console.error("Update segment error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere segment" });
    }
  });

  app.delete("/api/admin/segments/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(audienceSyncRuns).where(eq(audienceSyncRuns.segmentId, req.params.id));
      await db.delete(audienceSegments).where(eq(audienceSegments.id, req.params.id));
      res.json({ ok: true });
    } catch (error) {
      console.error("Delete segment error:", error);
      res.status(500).json({ error: "Kunne ikke slette segment" });
    }
  });

  app.get("/api/admin/segments/:id/preview", requireAdmin, async (req, res) => {
    try {
      const result = await previewSegment(req.params.id);
      if (!result) return res.status(404).json({ error: "Segment ikke funnet" });
      res.json(result);
    } catch (error) {
      console.error("Segment preview error:", error);
      res.status(500).json({ error: "Kunne ikke forhåndsvise segment" });
    }
  });

  app.post("/api/admin/segments/:id/sync", requireAdmin, async (req, res) => {
    try {
      const { platform } = req.body;
      if (!platform) return res.status(400).json({ error: "Plattform påkrevd" });
      const result = await syncSegment(req.params.id, platform);
      if (!result) return res.status(404).json({ error: "Segment ikke funnet" });
      res.json(result);
    } catch (error) {
      console.error("Segment sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere segment" });
    }
  });

  app.get("/api/admin/segments/:id/export-csv", requireAdmin, async (req, res) => {
    try {
      const result = await exportSegmentCsv(req.params.id);
      if (!result) return res.status(404).json({ error: "Segment ikke funnet" });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
      res.send(result.csvContent);
    } catch (error) {
      console.error("Segment CSV export error:", error);
      res.status(500).json({ error: "Kunne ikke eksportere segment som CSV" });
    }
  });

  const uploadMiddleware = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

  app.post("/api/admin/fraud/import-csv", requireAdmin, uploadMiddleware.single("file"), async (req: Request, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Ingen fil lastet opp" });
      const content = req.file.buffer.toString("utf-8");
      const result = await importFraudCsv(content);
      res.json(result);
    } catch (error: any) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("Fraud CSV import error:", error);
      res.status(500).json({ error: "Kunne ikke importere CSV-fil" });
    }
  });

  app.post("/api/admin/orders/:id/retry-woo", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });

      if (order.status !== "woo_failed" && order.status !== "woo_failed_permanent") {
        return res.status(400).json({ error: "Ordre har ikke feilet WooCommerce-status" });
      }

      const baseUrl = `https://${req.headers.host}`;
      const result = await retryWooCommerceOrder(order, baseUrl);
      res.json(result);
    } catch (error: any) {
      console.error("Retry WooCommerce order error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke prøve på nytt" });
    }
  });

  app.post("/api/admin/segments/seed-defaults", requireAdmin, async (req, res) => {
    try {
      const result = await seedDefaultSegments();
      res.json(result);
    } catch (error) {
      console.error("Seed default segments error:", error);
      res.status(500).json({ error: "Kunne ikke opprette standard-segmenter" });
    }
  });

  app.get("/api/admin/sync-runs", requireAdmin, async (req, res) => {
    try {
      const runs = await db.select().from(audienceSyncRuns).orderBy(desc(audienceSyncRuns.startedAt)).limit(50);
      res.json(runs);
    } catch (error) {
      console.error("Get sync runs error:", error);
      res.status(500).json({ error: "Kunne ikke hente synkroniseringslogg" });
    }
  });

  app.get("/api/admin/subscriptions/stats", requireAdmin, async (req, res) => {
    try {
      const [totals] = await db.select({
        active: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'active')`,
        cancelled: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'cancelled')`,
        onHold: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'on-hold')`,
        expired: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'expired')`,
        pendingCancel: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'pending-cancel')`,
        total: sql<number>`COUNT(*)`,
        avgDurationDays: sql<number>`COALESCE(AVG(
          EXTRACT(EPOCH FROM (COALESCE(${subscriptions.cancelledDate}, NOW()) - ${subscriptions.startDate})) / 86400
        ) FILTER (WHERE ${subscriptions.startDate} IS NOT NULL), 0)`,
        avgRenewals: sql<number>`COALESCE(AVG(${subscriptions.totalRenewals}), 0)`,
        avgRecurringAmount: sql<number>`COALESCE(AVG(${subscriptions.recurringAmount}), 0)`,
      }).from(subscriptions);

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const [recentChurn] = await db.select({
        churned: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.cancelledDate} >= ${thirtyDaysAgo})`,
      }).from(subscriptions);

      const activeCount = Number(totals.active) || 0;
      const churnedCount = Number(recentChurn.churned) || 0;
      const churnRate = activeCount > 0 ? Math.round((churnedCount / (activeCount + churnedCount)) * 10000) / 100 : 0;

      const [ltv] = await db.select({
        avgClv: sql<number>`COALESCE(AVG(${customers.clv}) FILTER (WHERE ${customers.subscriptionStatus} IS NOT NULL), 0)`,
      }).from(customers);

      res.json({
        active: activeCount,
        cancelled: Number(totals.cancelled) || 0,
        onHold: Number(totals.onHold) || 0,
        expired: Number(totals.expired) || 0,
        pendingCancel: Number(totals.pendingCancel) || 0,
        total: Number(totals.total) || 0,
        avgDurationDays: Math.round(Number(totals.avgDurationDays) || 0),
        avgRenewals: Math.round((Number(totals.avgRenewals) || 0) * 10) / 10,
        churnRate30d: churnRate,
        churned30d: churnedCount,
        avgClv: Math.round(Number(ltv.avgClv) || 0),
        avgRecurringAmount: Math.round(Number(totals.avgRecurringAmount) || 0),
      });
    } catch (error) {
      console.error("Subscription stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente abonnementsstatistikk" });
    }
  });

  app.post("/api/admin/subscriptions/sync", requireAdmin, async (_req, res) => {
    try {
      const { syncSubscriptions } = await import("../woocommerce");
      const result = await syncSubscriptions();
      res.json({ ...result, message: `Synkronisert ${result.synced} abonnementer (${result.errors} feil)` });
    } catch (error) {
      console.error("Subscription sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere abonnementer" });
    }
  });

  app.get("/api/admin/customer-intelligence/stats", requireAdmin, async (_req, res) => {
    try {
      const { getCustomerHistoryStats } = await import("../customer-intelligence");
      const stats = await getCustomerHistoryStats();
      res.json(stats);
    } catch (error) {
      console.error("Customer intelligence stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundehistorikk-statistikk" });
    }
  });

  app.get("/api/admin/customer-intelligence/high-risk", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 200);
      const { getHighRiskCustomers } = await import("../customer-intelligence");
      const customers = await getHighRiskCustomers(limit);
      res.json(customers);
    } catch (error) {
      console.error("High risk customers error:", error);
      res.status(500).json({ error: "Kunne ikke hente høyrisikokunder" });
    }
  });

  app.get("/api/admin/customer-intelligence/lookup/:phone", requireAdmin, async (req, res) => {
    try {
      const { getCustomerHistoryByPhone } = await import("../customer-intelligence");
      const history = await getCustomerHistoryByPhone(req.params.phone);
      if (!history) {
        return res.json(null);
      }
      let riskFlags: string[] = [];
      try { riskFlags = history.riskFlags ? JSON.parse(history.riskFlags) : []; } catch { riskFlags = []; }
      res.json({
        ...history,
        riskFlags,
      });
    } catch (error) {
      console.error("Customer lookup error:", error);
      res.status(500).json({ error: "Kunne ikke slå opp kundehistorikk" });
    }
  });

  app.post("/api/admin/customer-intelligence/sync", requireAdmin, async (req, res) => {
    try {
      const incremental = req.body?.incremental === true;
      const { syncCustomerHistory } = await import("../customer-intelligence");
      const result = await syncCustomerHistory(incremental);
      res.json({
        ...result,
        message: `Synkronisert ${result.total} kunder (${result.newCustomers} nye, ${result.updated} oppdatert, ${result.highRisk} høyrisiko, ${result.criticalRisk} kritisk)`,
      });
    } catch (error) {
      console.error("Customer intelligence sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere kundehistorikk" });
    }
  });

  app.get("/api/admin/customer-intelligence/all", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 500);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 100000);
      const riskFilter = req.query.risk as string | undefined;

      let query = db.select().from(customerHistory).orderBy(desc(customerHistory.riskScore)).limit(limit).offset(offset);

      if (riskFilter && ["low", "medium", "high", "critical"].includes(riskFilter)) {
        const results = await db.select().from(customerHistory)
          .where(eq(customerHistory.riskLevel, riskFilter))
          .orderBy(desc(customerHistory.riskScore)).limit(limit).offset(offset);
        const countResult = await db.select({ count: count() }).from(customerHistory)
          .where(eq(customerHistory.riskLevel, riskFilter));
        const safeParseFlags = (f: string | null) => { try { return f ? JSON.parse(f) : []; } catch { return []; } };
        return res.json({
          customers: results.map(c => ({ ...c, riskFlags: safeParseFlags(c.riskFlags) })),
          total: countResult[0]?.count || 0,
        });
      }

      const results = await query;
      const countResult = await db.select({ count: count() }).from(customerHistory);
      const safeParseFlags = (f: string | null) => { try { return f ? JSON.parse(f) : []; } catch { return []; } };
      res.json({
        customers: results.map(c => ({ ...c, riskFlags: safeParseFlags(c.riskFlags) })),
        total: countResult[0]?.count || 0,
      });
    } catch (error) {
      console.error("Customer intelligence list error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundeliste" });
    }
  });
}
