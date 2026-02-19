import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt } from "./shared";
import { db } from "../db";
import { orders } from "@shared/schema";
import { eq, sql, count, gte, and } from "drizzle-orm";
import { createSubscriptionOrder } from "../woocommerce";
import { recordFraudSignal, computeAddressHash } from "../fraud-engine";
import { createPendingConversion as createPendingConversionFn } from "../delayed-conversion";
import Anthropic from "@anthropic-ai/sdk";

export function registerIntelligenceRoutes(app: Express) {
  // === E-Commerce Intelligence API Routes ===

  // Customers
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
      res.status(500).json({ error: "Kunne ikke oppdatere kunde" });
    }
  });

  // Fraud
  app.get("/api/admin/fraud/profiles", requireAdmin, async (req, res) => {
    try {
      const { isActive, limit } = req.query;
      const profiles = await storage.getFraudProfiles({
        isActive: isActive !== undefined ? isActive === 'true' : true,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json(profiles);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente svindelprofiler" });
    }
  });

  app.get("/api/admin/fraud/high-risk-orders", requireAdmin, async (req, res) => {
    try {
      const minScore = parseInt(req.query.minScore as string) || 31;
      const highRisk = await storage.getHighRiskOrders(minScore);
      res.json(highRisk);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente høyrisiko-ordrer" });
    }
  });

  app.post("/api/admin/fraud/review/:orderId", requireAdmin, async (req, res) => {
    try {
      const { action } = req.body;
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });

      if (action === 'approve') {
        await storage.updateOrderStatus(order.id, 'woo_created');
        if (order.phone) {
          const orderWithUtm = {
            firstName: order.firstName,
            lastName: order.lastName,
            address: order.address || '',
            zipCode: order.zipCode || '',
            city: order.city || '',
            email: order.email,
            phone: order.phone,
          };
          const wooResult = await createSubscriptionOrder(orderWithUtm);
          if (wooResult.success && wooResult.orderId) {
            await storage.updateOrderWooStatus(order.id, 'processing');
            const baseUrl = `https://${req.headers.host}`;
            await createPendingConversionFn({
              orderId: order.id,
              wooOrderId: wooResult.orderId.toString(),
              eventSourceUrl: `${baseUrl}/bestill`,
              email: order.email,
              phone: order.phone,
              firstName: order.firstName,
              lastName: order.lastName,
              city: order.city || undefined,
              zipCode: order.zipCode || undefined,
              clientIpAddress: order.ipAddress || undefined,
              clientUserAgent: order.userAgent || undefined,
              orderValue: order.orderValue || 22800,
              fraudScore: order.fraudScore || 0,
              fraudBlocked: false,
            });
          }
        }
        res.json({ success: true, action: 'approved' });
      } else if (action === 'reject') {
        await storage.updateOrderStatus(order.id, 'cancelled');
        const pending = await storage.getPendingConversionByOrderId(order.id);
        if (pending) {
          await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: 'Fraud review rejected' });
        }
        if (order.phone) {
          await recordFraudSignal(
            order.phone,
            order.email,
            order.ipAddress || undefined,
            order.address && order.zipCode && order.city
              ? computeAddressHash(order.address, order.zipCode, order.city) : '',
            'admin_rejected',
            'high',
            'admin_review',
            order.wooOrderId || undefined,
            `Admin rejected order ${order.id}`,
          );
        }
        res.json({ success: true, action: 'rejected' });
      } else {
        res.status(400).json({ error: "Ugyldig handling" });
      }
    } catch (error) {
      console.error("Fraud review error:", error);
      res.status(500).json({ error: "Kunne ikke behandle svindelgjennomgang" });
    }
  });

  app.post("/api/admin/fraud/deactivate/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deactivateFraudProfile(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke deaktivere profil" });
    }
  });

  // Badge counts for admin sidebar
  app.get("/api/admin/badge-counts", requireAdmin, async (req, res) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const [orderCount] = await db.select({ count: count() }).from(orders).where(
        and(eq(orders.status, 'pending'), gte(orders.createdAt, today))
      );
      const [fraudCount] = await db.select({ count: count() }).from(orders).where(
        eq(orders.status, 'fraud_held')
      );
      const [customerCount] = await db.select({ count: count() }).from(orders).where(
        gte(orders.createdAt, today)
      );

      res.json({
        orders: orderCount?.count || 0,
        fraud: fraudCount?.count || 0,
        customers: customerCount?.count || 0,
      });
    } catch (error) {
      console.error("Badge counts error:", error);
      res.json({ orders: 0, fraud: 0, customers: 0 });
    }
  });

  // Visitor profiles list (admin)
  app.get("/api/admin/visitor-profiles", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 200);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 100000);
      const profiles = await storage.getVisitorProfiles(limit, offset);
      const totalCount = await storage.getVisitorProfileCount();
      const mapped = profiles.map(p => ({
        id: p.id,
        visitorId: p.visitorId,
        deviceType: p.os === 'Android' || p.os === 'iOS' ? (p.touchSupport ? 'mobile' : 'tablet') : 'desktop',
        screenResolution: p.screenWidth && p.screenHeight ? `${p.screenWidth}x${p.screenHeight}` : null,
        viewportSize: p.viewportWidth && p.viewportHeight ? `${p.viewportWidth}x${p.viewportHeight}` : null,
        pixelRatio: p.devicePixelRatio ? parseFloat(p.devicePixelRatio) : null,
        colorDepth: p.screenColorDepth,
        touchSupport: p.touchSupport,
        gpu: [p.gpuVendor, p.gpuRenderer].filter(Boolean).join(' — ') || null,
        browserName: p.browserName,
        browserVersion: p.browserVersion,
        osName: p.os,
        osVersion: p.osVersion,
        platform: p.platform,
        language: p.language,
        timezone: p.timezone,
        cookiesEnabled: p.cookiesEnabled,
        doNotTrack: p.doNotTrack,
        plugins: p.pluginCount != null ? `${p.pluginCount} plugins` : null,
        adBlocker: p.adBlocker,
        connectionType: p.connectionType,
        downlink: p.connectionDownlink ? parseFloat(p.connectionDownlink) : null,
        rtt: p.connectionRtt,
        cpuCores: p.cpuCores,
        deviceMemory: p.deviceMemory ? parseFloat(p.deviceMemory) : null,
        ipAddress: p.ipAddress,
        city: p.ipCity,
        region: p.ipRegion,
        country: p.ipCountry,
        ipTimezone: p.ipTimezone,
        latitude: p.ipLat ? parseFloat(p.ipLat) : null,
        longitude: p.ipLon ? parseFloat(p.ipLon) : null,
        isp: p.ipIsp,
        userAgent: p.userAgent,
        visitCount: p.visitCount,
        deviceBrand: p.deviceBrand,
        deviceModel: p.deviceModel,
        vpnSuspected: p.vpnSuspected,
        vpnReason: p.vpnReason,
        lastSeenAt: p.updatedAt,
        createdAt: p.createdAt,
      }));
      res.json({ visitors: mapped, total: totalCount });
    } catch (error) {
      console.error("Visitor profiles error:", error);
      res.status(500).json({ error: "Could not get visitor profiles" });
    }
  });

  // Single visitor profile (admin)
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

  // FB Event Log / EMQ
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
      res.status(500).json({ error: "Kunne ikke hente FB-hendelser" });
    }
  });

  app.get("/api/admin/fb/emq", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 365);
      const stats = await storage.getFbEmqStats(days);
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente EMQ-statistikk" });
    }
  });

  // Ad blocker stats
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
      res.status(500).json({ error: "Failed to get VPN stats" });
    }
  });

  // Pending Conversions
  app.get("/api/admin/conversions/pending", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string;
      const pending = await storage.getPendingConversions(status);
      res.json(pending);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente ventende konverteringer" });
    }
  });

  // WooCommerce Sync Log
  app.get("/api/admin/woo/sync-log", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 1000);
      const logs = await storage.getWooSyncLogs(limit);
      res.json(logs);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente synkroniseringslogg" });
    }
  });

  app.post("/api/admin/rfm/recompute", requireAdmin, async (req, res) => {
    try {
      const { recomputeAllRFM } = await import("../rfm-engine");
      const result = await recomputeAllRFM();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke beregne RFM" });
    }
  });

  app.post("/api/admin/ai/customer-insights", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getCustomerStats();
      const customers = await storage.getCustomers({ limit: 100 });
      const segments: Record<string, number> = {};
      customers.forEach(c => {
        const seg = c.rfmSegment || 'unknown';
        segments[seg] = (segments[seg] || 0) + 1;
      });
      const topCustomers = customers
        .filter(c => (c.totalRevenue || 0) > 0)
        .sort((a, b) => (b.totalRevenue || 0) - (a.totalRevenue || 0))
        .slice(0, 5)
        .map(c => ({ name: `${c.firstName || ''} ${c.lastName || ''}`.trim(), orders: c.totalOrders, revenue: (c.totalRevenue || 0) / 100, segment: c.rfmSegment }));

      const anthropic = new Anthropic();
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 800,
        messages: [{
          role: "user",
          content: `Du er en e-handelsanalytiker for Royal Tan (norsk kosttilskudd). Gi en kort kundeanalyse på norsk (maks 200 ord).

Data:
- Totalt: ${stats.total} kunder
- Champions: ${stats.champions}, Lojale: ${stats.loyal}, I fare: ${stats.atRisk}, Blokkert: ${stats.blocked}
- RFM-segmenter: ${JSON.stringify(segments)}
- Topp 5 kunder: ${JSON.stringify(topCustomers)}

Inkluder: 1) Oppsummering av kundebasen, 2) Anbefalinger for å beholde "at risk" kunder, 3) Vekstmuligheter. Bruk norsk.`
        }]
      });
      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      res.json({ analysis: text, stats, segments });
    } catch (error) {
      console.error("AI customer insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere kundeinnsikt" });
    }
  });

  app.post("/api/admin/ai/fraud-insights", requireAdmin, async (req, res) => {
    try {
      const profiles = await storage.getFraudProfiles({ limit: 50 });
      const highRiskOrders = await storage.getHighRiskOrders(20);
      const totalProfiles = profiles.length;
      const severityCounts: Record<string, number> = {};
      profiles.forEach(p => {
        const sev = p.severity || 'unknown';
        severityCounts[sev] = (severityCounts[sev] || 0) + 1;
      });
      const activeCount = profiles.filter(p => p.isActive).length;

      const riskTypeSummary: Record<string, number> = {};
      profiles.forEach(p => {
        if (p.riskType) {
          riskTypeSummary[p.riskType] = (riskTypeSummary[p.riskType] || 0) + 1;
        }
      });

      const anthropic = new Anthropic();
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 800,
        messages: [{
          role: "user",
          content: `Du er en svindelanalytiker for Royal Tan (norsk kosttilskudd, faktura-betaling). Gi en svindelanalyse på norsk (maks 200 ord).

Data:
- ${totalProfiles} svindelprofiler, ${activeCount} aktive
- Alvorlighetsfordeling: ${JSON.stringify(severityCounts)}
- ${highRiskOrders.length} høyrisiko-ordrer
- Risikotyper: ${JSON.stringify(riskTypeSummary)}

Inkluder: 1) Risikovurdering, 2) Vanligste svindelmønstre, 3) Anbefalte tiltak. Bruk norsk.`
        }]
      });
      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      res.json({ analysis: text, stats: { totalProfiles, activeCount, severityCounts, riskTypeSummary } });
    } catch (error) {
      console.error("AI fraud insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelinnsikt" });
    }
  });
}
