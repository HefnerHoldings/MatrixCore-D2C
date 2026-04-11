import type { Express, Request, Response } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt } from "./shared";
import { db } from "../db";
import { orders, articles, audienceSegments, audienceSyncRuns, insertAudienceSegmentSchema, subscriptions, customers, customerHistory, contentPlans, fraudProfiles } from "@shared/schema";
import { eq, sql, count, gte, and, desc, ne, isNull, or, inArray } from "drizzle-orm";
import { createSubscriptionOrder } from "../woocommerce";
import { recordFraudSignal, computeAddressHash } from "../fraud-engine";
import { createPendingConversion as createPendingConversionFn } from "../delayed-conversion";
import { unblockFraudOrder } from "./orders";
import Anthropic from "@anthropic-ai/sdk";
import crypto from "crypto";
import multer from "multer";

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
        if (!order.phone) {
          return res.status(400).json({ error: "Ordre mangler telefonnummer, kan ikke godkjennes" });
        }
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
          await storage.updateOrderStatus(order.id, 'woo_created');
          await storage.updateOrderWooStatus(order.id, 'processing');
          await storage.markOrderFraudReviewed(order.id);
          unblockFraudOrder(order.id);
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
            orderValue: order.orderValue || 228,
            fraudScore: order.fraudScore || 0,
            fraudBlocked: false,
          });
        } else {
          await storage.updateOrderStatus(order.id, 'woo_failed');
          try {
            const { createAdminNotification } = await import('../notifications');
            await createAdminNotification(
              'woo_error',
              `WooCommerce-feil ved godkjenning: ordre ${order.id}`,
              `Kunne ikke opprette ordre i WooCommerce etter svindelgodkjenning: ${wooResult.error || 'ukjent feil'}`,
              '/admin/system?sub=drift',
            );
          } catch {}
          return res.status(500).json({ error: wooResult.error || "WooCommerce-opprettelse feilet ved godkjenning" });
        }
        res.json({ success: true, action: 'approved' });
      } else if (action === 'reject') {
        await storage.updateOrderStatus(order.id, 'cancelled');
        await storage.markOrderFraudReviewed(order.id);
        unblockFraudOrder(order.id);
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

  app.post("/api/admin/orders/bulk-action", requireAdmin, async (req, res) => {
    try {
      const { orderIds, action } = req.body;
      if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
        return res.status(400).json({ error: "Ingen ordrer valgt" });
      }
      if (!["approve", "reject", "retry"].includes(action)) {
        return res.status(400).json({ error: "Ugyldig handling" });
      }

      const results: { orderId: string; success: boolean; error?: string }[] = [];

      for (const orderId of orderIds) {
        try {
          const order = await storage.getOrderById(orderId);
          if (!order) {
            results.push({ orderId, success: false, error: "Ordre ikke funnet" });
            continue;
          }

          if (action === "approve") {
            if (order.status !== "fraud_held") {
              results.push({ orderId, success: false, error: "Ordre er ikke i svindelsjekk-status" });
              continue;
            }
            if (!order.phone) {
              results.push({ orderId, success: false, error: "Ordre mangler telefonnummer" });
              continue;
            }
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
              await storage.updateOrderStatus(order.id, 'woo_created');
              await storage.updateOrderWooStatus(order.id, 'processing');
              await storage.markOrderFraudReviewed(order.id);
              unblockFraudOrder(order.id);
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
                orderValue: order.orderValue || 228,
                fraudScore: order.fraudScore || 0,
                fraudBlocked: false,
              });
              results.push({ orderId, success: true });
            } else {
              await storage.updateOrderStatus(order.id, 'woo_failed');
              results.push({ orderId, success: false, error: wooResult.error || "WooCommerce feilet" });
            }
          } else if (action === "reject") {
            if (order.status !== "fraud_held") {
              results.push({ orderId, success: false, error: "Ordre er ikke i svindelsjekk-status" });
              continue;
            }
            await storage.updateOrderStatus(order.id, 'cancelled');
            await storage.markOrderFraudReviewed(order.id);
            unblockFraudOrder(order.id);
            const pending = await storage.getPendingConversionByOrderId(order.id);
            if (pending) {
              await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: 'Bulk fraud review rejected' });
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
                `Bulk reject order ${order.id}`,
              );
            }
            results.push({ orderId, success: true });
          } else if (action === "retry") {
            if (order.status !== "woo_failed" && order.status !== "woo_failed_permanent") {
              results.push({ orderId, success: false, error: "Ordre har ikke feilet WooCommerce-status" });
              continue;
            }
            const orderData = {
              firstName: order.firstName,
              lastName: order.lastName,
              address: order.address || "",
              zipCode: order.zipCode || "",
              city: order.city || "",
              email: order.email,
              phone: order.phone,
              utmSource: order.utmSource,
              utmMedium: order.utmMedium,
              utmCampaign: order.utmCampaign,
              utmTerm: order.utmTerm,
              utmContent: order.utmContent,
              referrer: order.referrer,
              landingPage: order.landingPage,
              gclid: order.gclid,
              fbclid: order.fbclid,
            };
            const wooResult = await createSubscriptionOrder(orderData);
            if (wooResult.success && wooResult.orderId) {
              await storage.updateOrderStatus(order.id, "woo_created");
              await storage.updateOrderWooId(order.id, wooResult.orderId.toString());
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
                orderValue: order.orderValue || 228,
                fraudScore: order.fraudScore || 0,
                fraudBlocked: false,
              });
              results.push({ orderId, success: true });
            } else {
              results.push({ orderId, success: false, error: wooResult.error || "WooCommerce feilet" });
            }
          }
        } catch (err: any) {
          console.error(`Bulk action error for order ${orderId}:`, err);
          results.push({ orderId, success: false, error: err.message || "Ukjent feil" });
        }
      }

      const successCount = results.filter(r => r.success).length;
      const failCount = results.filter(r => !r.success).length;
      res.json({ success: true, results, summary: { total: orderIds.length, succeeded: successCount, failed: failCount } });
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

  // Badge counts for admin sidebar
  let badgeCache: { data: any; timestamp: number } | null = null;
  const BADGE_CACHE_TTL = 30_000;

  app.get("/api/admin/badge-counts", requireAdmin, async (req, res) => {
    try {
      if (badgeCache && Date.now() - badgeCache.timestamp < BADGE_CACHE_TTL) {
        return res.json(badgeCache.data);
      }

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
      const [reviewCount] = await db.select({ count: count() }).from(articles).where(
        eq(articles.reviewStatus, 'pending_review')
      );

      const result = {
        orders: orderCount?.count || 0,
        fraud: fraudCount?.count || 0,
        customers: customerCount?.count || 0,
        pendingReviews: reviewCount?.count || 0,
      };
      badgeCache = { data: result, timestamp: Date.now() };
      res.json(result);
    } catch (error) {
      console.error("Badge counts error:", error);
      res.json({ orders: 0, fraud: 0, customers: 0, pendingReviews: 0 });
    }
  });

  app.get("/api/admin/action-items", requireAdmin, async (req, res) => {
    try {
      const pendingReviewArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        createdAt: articles.createdAt,
        updatedAt: articles.updatedAt,
        categoryId: articles.categoryId,
      }).from(articles).where(
        eq(articles.reviewStatus, 'pending_review')
      ).orderBy(desc(articles.createdAt)).limit(10);

      const fraudHeldOrders = await db.select({
        id: orders.id,
        firstName: orders.firstName,
        lastName: orders.lastName,
        email: orders.email,
        phone: orders.phone,
        fraudScore: orders.fraudScore,
        fraudFlags: orders.fraudFlags,
        orderValue: orders.orderValue,
        createdAt: orders.createdAt,
      }).from(orders).where(
        and(
          eq(orders.status, 'fraud_held'),
          eq(orders.fraudReviewed, false)
        )
      ).orderBy(desc(orders.createdAt)).limit(10);

      const pendingContentPlans = await db.select({
        id: contentPlans.id,
        month: contentPlans.month,
        year: contentPlans.year,
        status: contentPlans.status,
        totalArticles: contentPlans.totalArticles,
        createdAt: contentPlans.createdAt,
      }).from(contentPlans).where(
        eq(contentPlans.status, 'draft')
      ).orderBy(desc(contentPlans.createdAt)).limit(5);

      res.json({
        pendingReviewArticles,
        fraudHeldOrders,
        pendingContentPlans,
      });
    } catch (error) {
      console.error("Action items error:", error);
      res.json({ pendingReviewArticles: [], fraudHeldOrders: [] });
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
      console.error("Failed to get VPN stats:", error);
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
      console.error("Kunne ikke hente ventende konverteringer:", error);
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
        .map(c => ({ name: `${c.firstName || ''} ${c.lastName || ''}`.trim(), orders: c.totalOrders, revenue: c.totalRevenue || 0, segment: c.rfmSegment }));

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

      const orderHistory = (customerOrders || []).map((o: any) => ({
        date: o.createdAt,
        name: `${o.firstName} ${o.lastName}`,
        address: `${o.address || ""}, ${o.zipCode || ""} ${o.city || ""}`.trim(),
        ip: o.ipAddress || "ukjent",
        score: o.fraudScore || 0,
        status: o.status || "ukjent",
        value: o.orderValue || 0,
        flags: o.fraudFlags || "ingen",
      }));

      const nameMismatch = new Set(orderHistory.map((o: any) => o.name.toLowerCase())).size > 1;
      const addrMismatch = new Set(orderHistory.map((o: any) => o.address.toLowerCase())).size > 1;
      const ipMismatch = new Set(orderHistory.map((o: any) => o.ip)).size > 1;

      const anthropic = new Anthropic();
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        messages: [{
          role: "user",
          content: `Du er en svindelanalytiker for Royal Tan (norsk betakaroten-kosttilskudd, faktura-betaling, 228 kr/mnd).

Analyser denne spesifikke ordren og kundens historikk. Svar ALLTID med dette JSON-formatet (ingen annen tekst):
{
  "riskLevel": "lav" | "medium" | "høy" | "kritisk",
  "summary": "1-2 setninger oppsummering",
  "concerns": ["bekymring 1", "bekymring 2"],
  "recommendation": "godkjenn" | "avvis" | "undersøk nærmere",
  "reasoning": "Detaljert begrunnelse for anbefalingen (2-4 setninger)"
}

ORDRE UNDER VURDERING:
- Navn: ${order.firstName} ${order.lastName}
- Telefon: ${order.phone}
- E-post: ${order.email || "ingen"}
- Adresse: ${order.address || "ingen"}, ${order.zipCode || ""} ${order.city || ""}
- IP: ${order.ipAddress || "ukjent"}
- Svindelscore: ${order.fraudScore}
- Svindelflagg: ${order.fraudFlags || "ingen"}
- Status: ${order.status}
- Opprettet: ${order.createdAt}

KUNDEHISTORIKK (${orderHistory.length} ordrer totalt):
${JSON.stringify(orderHistory, null, 2)}

AVVIK OPPDAGET:
- Ulike navn brukt: ${nameMismatch ? "JA" : "NEI"}
- Ulike adresser: ${addrMismatch ? "JA" : "NEI"}  
- Ulike IP-adresser: ${ipMismatch ? "JA" : "NEI"}

Vurder: ordrefrekvens, avvik mellom ordrer, flagg-alvorlighet, VPN-bruk, gjentatte avvisninger.`
        }]
      });

      const text = message.content[0].type === 'text' ? message.content[0].text : '{}';
      try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        const assessment = jsonMatch ? JSON.parse(jsonMatch[0]) : { riskLevel: "medium", summary: text, concerns: [], recommendation: "undersøk nærmere", reasoning: text };
        res.json(assessment);
      } catch {
        res.json({ riskLevel: "medium", summary: text, concerns: [], recommendation: "undersøk nærmere", reasoning: text });
      }
    } catch (error) {
      console.error("AI fraud assessment error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelvurdering" });
    }
  });

  const sha256Hash = (val: string) => crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");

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
      const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (!segment) return res.status(404).json({ error: "Segment ikke funnet" });
      const customers = await querySegmentCustomers(segment.rules as any, segment.includeCustomerValue ?? false);
      const hashedPreview = customers.slice(0, 10).map(c => ({
        phoneMasked: c.phone ? c.phone.replace(/(\d{2})\d{4}(\d{2})/, "$1****$2") : null,
        emailMasked: c.email ? c.email.replace(/(.{2}).+(@.+)/, "$1***$2") : null,
        phoneHash: c.phone ? sha256Hash(c.phone) : null,
        emailHash: c.email ? sha256Hash(c.email) : null,
        orders: c.orderCount,
        revenue: c.totalRevenue,
        clv: c.clv ?? undefined,
      }));
      res.json({ totalMatched: customers.length, preview: hashedPreview });
    } catch (error) {
      console.error("Segment preview error:", error);
      res.status(500).json({ error: "Kunne ikke forhåndsvise segment" });
    }
  });

  app.post("/api/admin/segments/:id/sync", requireAdmin, async (req, res) => {
    try {
      const { platform } = req.body;
      if (!platform) return res.status(400).json({ error: "Plattform påkrevd" });
      const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (!segment) return res.status(404).json({ error: "Segment ikke funnet" });

      const audienceName = `${segment.name} - ${new Date().toISOString().split("T")[0]}`;
      const [run] = await db.insert(audienceSyncRuns).values({
        segmentId: segment.id,
        platform,
        status: "running",
        audienceName,
      }).returning();

      const includeValue = segment.includeCustomerValue ?? false;
      const isLookalike = segment.segmentType === "lookalike_seed";
      const customers = await querySegmentCustomers(segment.rules as any, includeValue);
      const userDataList = customers.map(c => ({
        email: c.email || "",
        phone: c.phone || "",
        firstName: c.firstName || "",
        lastName: c.lastName || "",
        zipCode: c.zipCode || "",
        city: c.city || "",
        country: "NO",
        value: includeValue ? (c.clv || 0) : undefined,
      })).filter(u => u.email || u.phone);

      let remoteAudienceId: string | null = null;
      let exported = 0;
      const errors: string[] = [];

      let googleJobResourceName: string | null = null;

      if (platform === "meta" || platform === "both") {
        try {
          console.log(`[sync] Meta: uploading ${userDataList.length} users to audience "${audienceName}"`);
          const { createCustomAudience, uploadCustomAudienceUsers, createLookalikeAudience } = await import("../meta-ads");
          let metaAudienceId = segment.remoteMetaAudienceId;
          if (!metaAudienceId) {
            const audience = await createCustomAudience(audienceName, segment.description || "");
            metaAudienceId = audience.id;
            await db.update(audienceSegments).set({ remoteMetaAudienceId: metaAudienceId }).where(eq(audienceSegments.id, segment.id));
            console.log(`[sync] Meta: created new Custom Audience ${metaAudienceId}`);
          }
          if (metaAudienceId) {
            remoteAudienceId = metaAudienceId;
            const result = await uploadCustomAudienceUsers(metaAudienceId, userDataList, includeValue);
            exported += result.numReceived || 0;
            console.log(`[sync] Meta audience ${metaAudienceId}: ${result.numReceived}/${userDataList.length} users uploaded, invalidEntries=${result.numInvalidEntries || 0}`);

            if (isLookalike && !segment.remoteLookalikeAudienceId) {
              try {
                const lookalikeRatio = (segment.lookalikePercentage || 1) / 100;
                const lookalike = await createLookalikeAudience(
                  metaAudienceId,
                  `${segment.name} - Lookalike ${segment.lookalikePercentage || 1}%`,
                  lookalikeRatio,
                  "NO"
                );
                await db.update(audienceSegments).set({
                  remoteLookalikeAudienceId: lookalike.id,
                }).where(eq(audienceSegments.id, segment.id));
                console.log(`[sync] Created Meta Lookalike audience: ${lookalike.id}`);
              } catch (err: any) {
                console.warn(`[sync] Lookalike creation failed: ${err.message}`);
                errors.push(`Meta Lookalike: ${err.message}`);
              }
            }
          }
        } catch (err: any) {
          const isAuthError = /token|auth|permission|oauth/i.test(err.message);
          console.error(`[sync] Meta upload ${isAuthError ? "AUTH " : ""}error:`, err.message);
          if (isAuthError) {
            errors.push(`Meta auth error (token may be expired/invalid): ${err.message}`);
          } else {
            errors.push(`Meta: ${err.message}`);
          }
        }
      }

      if (platform === "google" || platform === "both") {
        try {
          console.log(`[sync] Google: uploading ${userDataList.length} users to audience "${audienceName}"`);
          const { createCustomerMatchAudience, uploadCustomerMatchList, hashUserDataForCustomerMatch } = await import("../google-ads");
          let googleResourceName = segment.remoteGoogleAudienceId;
          if (!googleResourceName) {
            const audience = await createCustomerMatchAudience(audienceName);
            googleResourceName = audience.userListResourceName;
            await db.update(audienceSegments).set({ remoteGoogleAudienceId: googleResourceName }).where(eq(audienceSegments.id, segment.id));
            console.log(`[sync] Google: created new Customer Match List ${googleResourceName}`);
          }
          if (googleResourceName) {
            const hashedUsers = userDataList.map(u => hashUserDataForCustomerMatch({
              email: u.email, phone: u.phone,
              firstName: u.firstName, lastName: u.lastName,
              zipCode: u.zipCode, countryCode: u.country,
            }));
            const clvValues = includeValue ? userDataList.map(u => u.value || 0) : undefined;
            const uploadResult = await uploadCustomerMatchList(googleResourceName, hashedUsers, clvValues);
            googleJobResourceName = uploadResult.jobResourceName;
            exported += userDataList.length;
            console.log(`[sync] Google audience ${googleResourceName}: ${userDataList.length} users queued, jobResourceName=${googleJobResourceName}`);
          }
        } catch (err: any) {
          const isAuthError = /oauth|token|auth|permission|credentials/i.test(err.message);
          console.error(`[sync] Google upload ${isAuthError ? "AUTH " : ""}error:`, err.message);
          if (isAuthError) {
            errors.push(`Google auth error (OAuth token may need refresh): ${err.message}`);
          } else {
            errors.push(`Google: ${err.message}`);
          }
        }
      }

      const syncStatus = errors.length > 0 ? (exported > 0 ? "partial" : "failed") : (googleJobResourceName ? "running" : "completed");

      await db.update(audienceSyncRuns).set({
        status: syncStatus,
        audienceId: remoteAudienceId,
        matchedUsers: customers.length,
        exportedUsers: exported,
        errorMessage: errors.length > 0 ? errors.join("; ") : null,
        remoteJobResourceName: googleJobResourceName,
        completedAt: syncStatus === "running" ? null : new Date(),
      }).where(eq(audienceSyncRuns.id, run.id));

      await db.update(audienceSegments).set({
        lastSyncAt: new Date(),
        estimatedSize: customers.length,
        updatedAt: new Date(),
      }).where(eq(audienceSegments.id, segment.id));

      try {
        const { dropoutProfiles } = await import("@shared/schema");
        const segmentRules = segment.rules as any;
        if (segmentRules?.hypothesis_category) {
          await db.update(dropoutProfiles).set({
            treatmentDelivered: segment.name,
            treatmentPlatform: platform,
          }).where(
            and(
              eq(dropoutProfiles.hypothesisCategory, segmentRules.hypothesis_category),
              isNull(dropoutProfiles.treatmentDelivered)
            )
          );
        }
      } catch {}

      console.log(`[Segment Sync] ${segment.name}: status=${syncStatus}, exported=${exported}/${customers.length}, platform=${platform}`);

      res.json({
        runId: run.id,
        matched: customers.length,
        exported,
        platform,
        status: syncStatus,
        errors: errors.length > 0 ? errors : undefined,
        remoteAudienceId,
      });
    } catch (error) {
      console.error("Segment sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere segment" });
    }
  });

  app.get("/api/admin/segments/:id/export-csv", requireAdmin, async (req, res) => {
    try {
      const [segment] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (!segment) return res.status(404).json({ error: "Segment ikke funnet" });

      const customerRows = await querySegmentCustomers(segment.rules as any, segment.includeCustomerValue ?? false);

      const sha256 = (val: string) => crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");
      const normalizePhone = (phone: string) => {
        let p = phone.replace(/[\s\-().]/g, "");
        if (p.startsWith("00")) p = "+" + p.slice(2);
        if (!p.startsWith("+")) {
          if (/^\d{8}$/.test(p)) p = "+47" + p;
          else if (p.startsWith("47") && p.length === 10) p = "+" + p;
        }
        return p;
      };

      const headers = ["hashed_email", "hashed_phone"];
      if (segment.includeCustomerValue) headers.push("ltv");

      const csvLines = [headers.join(",")];
      for (const c of customerRows) {
        const hashedEmail = c.email ? sha256(c.email) : "";
        const hashedPhone = c.phone ? sha256(normalizePhone(c.phone)) : "";
        const row = [hashedEmail, hashedPhone];
        if (segment.includeCustomerValue) row.push(String(c.clv || 0));
        csvLines.push(row.join(","));
      }

      const csvContent = csvLines.join("\n");
      const filename = `segment_${segment.name.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_${new Date().toISOString().split("T")[0]}.csv`;

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csvContent);

      console.log(`[CSV Export] Segment "${segment.name}": ${customerRows.length} rows exported`);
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
      const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

      if (lines.length === 0) return res.status(400).json({ error: "Filen er tom" });

      const isEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
      const isPhone = (val: string) => /^[\+\d\s\-().]{7,20}$/.test(val);
      const normalizePhone = (phone: string) => {
        let p = phone.replace(/[\s\-().]/g, "");
        if (p.startsWith("00")) p = "+" + p.slice(2);
        if (!p.startsWith("+")) {
          if (/^\d{8}$/.test(p)) p = "+47" + p;
          else if (p.startsWith("47") && p.length === 10) p = "+" + p;
        }
        return p;
      };

      let headerSkipped = false;
      const emails: string[] = [];
      const phones: string[] = [];
      let invalidLineCount = 0;

      for (const line of lines) {
        const parts = line.split(/[,;\t]/);
        const values = parts.map(p => p.trim().replace(/^["']|["']$/g, "")).filter(Boolean);

        if (!headerSkipped) {
          const isHeaderRow = values.some(v =>
            v.toLowerCase().includes("email") ||
            v.toLowerCase().includes("phone") ||
            v.toLowerCase().includes("telefon") ||
            v.toLowerCase().includes("epost")
          );
          if (isHeaderRow) { headerSkipped = true; continue; }
        }

        let foundAny = false;
        for (const val of values) {
          if (!val) continue;
          if (isEmail(val)) { emails.push(val.toLowerCase()); foundAny = true; }
          else if (isPhone(val)) { phones.push(normalizePhone(val)); foundAny = true; }
        }
        if (!foundAny) invalidLineCount++;
      }

      const uniqueEmails = [...new Set(emails)];
      const uniquePhones = [...new Set(phones)];

      let added = 0;
      let duplicates = 0;

      for (const email of uniqueEmails) {
        const existing = await db.select({ id: fraudProfiles.id })
          .from(fraudProfiles)
          .where(and(eq(fraudProfiles.email, email), eq(fraudProfiles.isActive, true)))
          .limit(1);
        if (existing.length > 0) { duplicates++; continue; }
        await db.insert(fraudProfiles).values({
          email,
          source: "manual_csv_import",
          riskType: "blacklist",
          severity: "high",
          details: "Importert via CSV-bulk-import",
          isActive: true,
        });
        added++;
      }

      for (const phone of uniquePhones) {
        const existing = await db.select({ id: fraudProfiles.id })
          .from(fraudProfiles)
          .where(and(eq(fraudProfiles.phone, phone), eq(fraudProfiles.isActive, true)))
          .limit(1);
        if (existing.length > 0) { duplicates++; continue; }
        await db.insert(fraudProfiles).values({
          phone,
          source: "manual_csv_import",
          riskType: "blacklist",
          severity: "high",
          details: "Importert via CSV-bulk-import",
          isActive: true,
        });
        added++;
      }

      console.log(`[Fraud Import] CSV import: ${added} added, ${duplicates} duplicates, ${invalidLineCount} invalid lines`);

      res.json({
        success: true,
        added,
        duplicates,
        invalidLines: invalidLineCount,
        totalParsed: uniqueEmails.length + uniquePhones.length,
        emails: uniqueEmails.length,
        phones: uniquePhones.length,
      });
    } catch (error) {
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

      const orderData = {
        firstName: order.firstName,
        lastName: order.lastName,
        address: order.address || "",
        zipCode: order.zipCode || "",
        city: order.city || "",
        email: order.email,
        phone: order.phone,
        utmSource: order.utmSource,
        utmMedium: order.utmMedium,
        utmCampaign: order.utmCampaign,
        utmTerm: order.utmTerm,
        utmContent: order.utmContent,
        referrer: order.referrer,
        landingPage: order.landingPage,
        gclid: order.gclid,
        fbclid: order.fbclid,
      };

      const wooResult = await createSubscriptionOrder(orderData);

      if (wooResult.success && wooResult.orderId) {
        await storage.updateOrderStatus(order.id, "woo_created");
        await storage.updateOrderWooId(order.id, wooResult.orderId.toString());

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
          orderValue: order.orderValue || 228,
          fraudScore: order.fraudScore || 0,
          fraudBlocked: false,
        });

        res.json({ success: true, wooOrderId: wooResult.orderId });
      } else {
        res.status(500).json({ error: wooResult.error || "WooCommerce-opprettelse feilet" });
      }
    } catch (error) {
      console.error("Retry WooCommerce order error:", error);
      res.status(500).json({ error: "Kunne ikke prøve på nytt" });
    }
  });

  app.post("/api/admin/segments/seed-defaults", requireAdmin, async (req, res) => {
    try {
      const defaultSegments = [
        {
          name: "Mangel: Sosial bevis",
          description: "Avhoppere som manglet sosiale bevis (anmeldelser, testimonials, influencer-innhold)",
          rules: {
            type: "dropout_hypothesis",
            hypothesis_category: "sosial_bevis",
            recommended_ad_angle: "Vis kundeanmeldelser, influencer-resultater og antall fornøyde kunder",
            recommended_landing_variant: "sosial_bevis",
            conditions: [{ field: "hypothesis_category", operator: "equals", value: "sosial_bevis" }],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Mangel: Pris-usikkerhet",
          description: "Avhoppere som var usikre på pris/verdi-forholdet",
          rules: {
            type: "dropout_hypothesis",
            hypothesis_category: "pris_usikkerhet",
            recommended_ad_angle: "Fremhev verdi per dag, sammenlign med alternativer, vis ingredienskvalitet",
            recommended_landing_variant: "pris_usikkerhet",
            conditions: [{ field: "hypothesis_category", operator: "equals", value: "pris_usikkerhet" }],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Mangel: Troverdighet",
          description: "Avhoppere som manglet tillit til merke eller produkt",
          rules: {
            type: "dropout_hypothesis",
            hypothesis_category: "troverdighet",
            recommended_ad_angle: "Vis vitenskapelig dokumentasjon, EU-godkjenning, produksjonsfasiliteter",
            recommended_landing_variant: "troverdighet",
            conditions: [{ field: "hypothesis_category", operator: "equals", value: "troverdighet" }],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Mangel: Resultat-tvil",
          description: "Avhoppere som tvilte på om produktet faktisk virker",
          rules: {
            type: "dropout_hypothesis",
            hypothesis_category: "resultat_tvil",
            recommended_ad_angle: "Før/etter-historier, tidslinjer for resultater, vitenskapelig mekanisme",
            recommended_landing_variant: "resultat_tvil",
            conditions: [{ field: "hypothesis_category", operator: "equals", value: "resultat_tvil" }],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Mangel: Praktisk info",
          description: "Avhoppere som manglet praktisk informasjon (dosering, levering, abonnement)",
          rules: {
            type: "dropout_hypothesis",
            hypothesis_category: "praktisk_info",
            recommended_ad_angle: "Enkel daglig rutine, rask levering, fleksibelt abonnement",
            recommended_landing_variant: "praktisk_info",
            conditions: [{ field: "hypothesis_category", operator: "equals", value: "praktisk_info" }],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Mangel: Generell",
          description: "Avhoppere uten spesifikk identifisert mangel",
          rules: {
            type: "dropout_hypothesis",
            hypothesis_category: "generell",
            recommended_ad_angle: "Generell merkevarebygging med sterkeste USP-er og bred appell",
            recommended_landing_variant: "generell",
            conditions: [{ field: "hypothesis_category", operator: "equals", value: "generell" }],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Adferd: Hot leads",
          description: "Besøkende med høy kjøpsintensjon (besøkt bestillingsside, CTA-klikk, lang tid)",
          rules: {
            type: "behavior_segment",
            behavior: "hot_leads",
            recommended_ad_angle: "Direkte CTA, tidsbegrenset tilbud, enkel bestillingsprosess",
            recommended_landing_variant: "hot_leads",
            conditions: [
              { field: "status", operator: "equals", value: "pending" },
              { field: "created_at", operator: "in_last_days", value: "7" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Adferd: Warm leads",
          description: "Besøkende med moderat interesse (flere sidevisninger, scroll, men ingen bestilling)",
          rules: {
            type: "behavior_segment",
            behavior: "warm_leads",
            recommended_ad_angle: "Utdypende innhold, ingredienshistorie, sosiale bevis",
            recommended_landing_variant: "warm_leads",
            conditions: [
              { field: "created_at", operator: "in_last_days", value: "14" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Adferd: Returnerende",
          description: "Besøkende som har kommet tilbake etter dropout, men ikke konvertert ennå",
          rules: {
            type: "behavior_segment",
            behavior: "returning",
            recommended_ad_angle: "Velkommen tilbake, forsterket verdiargument, begrenset tilbud",
            recommended_landing_variant: "returning",
            conditions: [
              { field: "created_at", operator: "in_last_days", value: "30" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Adferd: Konverterte",
          description: "Kunder som har kjøpt — for lookalike-audiences og upsell",
          rules: {
            type: "behavior_segment",
            behavior: "converted",
            recommended_ad_angle: "Abonnement-fordeler, tilleggsprodukter, del-opplevelsen",
            recommended_landing_variant: "converted",
            conditions: [
              { field: "status", operator: "equals", value: "woo_created" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "weekly",
        },
        {
          name: "Aktive langvarige abonnenter → Lookalike",
          description: "Abonnenter med aktiv status i over 90 dager — brukes som seed for lookalike-publikum med kundeverdi",
          rules: {
            conditions: [
              { field: "subscription_status", operator: "equals", value: "active" },
              { field: "subscription_duration_days", operator: "greater_than", value: "90" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
          segmentType: "lookalike_seed",
          includeCustomerValue: true,
          lookalikePercentage: 2,
        },
        {
          name: "Nylig kansellert → Win-back",
          description: "Abonnenter som kansellerte tidlig (under 60 dager) — win-back med forsterket verdiargument",
          rules: {
            conditions: [
              { field: "subscription_status", operator: "equals", value: "cancelled" },
              { field: "subscription_duration_days", operator: "less_than", value: "60" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Langvarig kansellert → Win-back",
          description: "Tidligere lojale abonnenter (over 120 dager) som sluttet — win-back med lojalitetsbudskap",
          rules: {
            conditions: [
              { field: "subscription_status", operator: "equals", value: "cancelled" },
              { field: "subscription_duration_days", operator: "greater_than", value: "120" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Checkout-forlatt",
          description: "Besøkende som startet checkout men ikke fullførte ordre siste 30 dager",
          rules: {
            conditions: [
              { field: "funnel_step", operator: "equals", value: "checkout_start" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Høy-engasjement ikke-kjøpere",
          description: "Besøkende med dypt engasjement (scroll > 70%, CTA-klikk, flere besøk) men ingen kjøp",
          rules: {
            conditions: [
              { field: "max_scroll_depth", operator: "greater_than", value: "70" },
              { field: "cta_click_count", operator: "greater_than", value: "0" },
              { field: "visit_count", operator: "greater_than", value: "1" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
        {
          name: "Champions → Verdibasert lookalike",
          description: "RFM Champions-kunder brukt som seed for verdibasert lookalike-publikum",
          rules: {
            conditions: [
              { field: "rfm_segment", operator: "equals", value: "champion" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "weekly",
          segmentType: "lookalike_seed",
          includeCustomerValue: true,
          lookalikePercentage: 1,
        },
        {
          name: "Høy LTV → Lookalike",
          description: "Kunder med høy livstidsverdi (CLV > 2000 kr) som seed for lookalike-publikum",
          rules: {
            conditions: [
              { field: "clv", operator: "greater_than", value: "2000" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "weekly",
          segmentType: "lookalike_seed",
          includeCustomerValue: true,
          lookalikePercentage: 2,
        },
        {
          name: "Churn-risiko",
          description: "Aktive abonnenter i tidlig fase (≤ 2 fornyelser) med høy sannsynlighet for å kansellere",
          rules: {
            conditions: [
              { field: "subscription_status", operator: "equals", value: "active" },
              { field: "total_renewals", operator: "less_than_or_equal", value: "2" },
            ],
            match: "all",
          },
          platforms: ["meta", "google"],
          syncFrequency: "daily",
        },
      ];

      const created = [];
      for (const seg of defaultSegments) {
        const existing = await db.select().from(audienceSegments)
          .where(eq(audienceSegments.name, seg.name)).limit(1);
        if (existing.length > 0) {
          created.push({ ...existing[0], _skipped: true });
          continue;
        }
        const estimated = await estimateSegmentSize(seg.rules);
        const insertValues: any = {
          name: seg.name,
          description: seg.description,
          rules: seg.rules,
          platforms: seg.platforms,
          syncFrequency: seg.syncFrequency,
          estimatedSize: estimated,
          isActive: true,
        };
        if ((seg as any).segmentType) insertValues.segmentType = (seg as any).segmentType;
        if ((seg as any).includeCustomerValue) insertValues.includeCustomerValue = (seg as any).includeCustomerValue;
        if ((seg as any).lookalikePercentage) insertValues.lookalikePercentage = (seg as any).lookalikePercentage;
        const [inserted] = await db.insert(audienceSegments).values(insertValues).returning();
        created.push(inserted);
      }

      res.json({
        total: created.length,
        segments: created,
        message: `${created.filter((c: any) => !c._skipped).length} nye segmenter opprettet, ${created.filter((c: any) => c._skipped).length} allerede eksisterende`,
      });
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

type FieldSource = "order" | "customer" | "behavior" | "funnel" | "ml";

interface FieldDef {
  source: FieldSource;
  column: string;
}

const FIELD_MAP: Record<string, FieldDef> = {
  phone: { source: "order", column: "phone" },
  email: { source: "order", column: "email" },
  city: { source: "order", column: "city" },
  order_value: { source: "order", column: "order_value" },
  created_at: { source: "order", column: "created_at" },
  utm_source: { source: "order", column: "utm_source" },
  utm_medium: { source: "order", column: "utm_medium" },
  utm_campaign: { source: "order", column: "utm_campaign" },
  fraud_score: { source: "order", column: "fraud_score" },
  status: { source: "order", column: "status" },

  subscription_status: { source: "customer", column: "subscription_status" },
  subscription_duration_days: { source: "customer", column: "subscription_duration_days" },
  total_renewals: { source: "customer", column: "total_renewals" },
  clv: { source: "customer", column: "clv" },
  rfm_segment: { source: "customer", column: "rfm_segment" },
  total_orders: { source: "customer", column: "total_orders" },
  total_revenue: { source: "customer", column: "total_revenue" },
  first_utm_source: { source: "customer", column: "first_utm_source" },

  max_scroll_depth: { source: "behavior", column: "max_scroll_depth" },
  cta_click_count: { source: "behavior", column: "cta_click_count" },
  visit_count: { source: "behavior", column: "visit_count" },

  funnel_step: { source: "funnel", column: "step" },

  visitor_cluster: { source: "ml", column: "visitor_cluster" },
  conversion_probability: { source: "ml", column: "conversion_probability" },
};

const ORDER_COLUMNS: Record<string, any> = {
  phone: orders.phone,
  email: orders.email,
  city: orders.city,
  order_value: orders.orderValue,
  created_at: orders.createdAt,
  utm_source: orders.utmSource,
  utm_medium: orders.utmMedium,
  utm_campaign: orders.utmCampaign,
  fraud_score: orders.fraudScore,
  status: orders.status,
};

const CUSTOMER_COLUMNS: Record<string, any> = {
  subscription_status: customers.subscriptionStatus,
  subscription_duration_days: customers.subscriptionDurationDays,
  total_renewals: customers.totalRenewals,
  clv: customers.clv,
  rfm_segment: customers.rfmSegment,
  total_orders: customers.totalOrders,
  total_revenue: customers.totalRevenue,
  first_utm_source: customers.firstUtmSource,
};

const ALLOWED_OPERATORS = new Set(["equals", "not_equals", "contains", "greater_than", "less_than", "in_last_days", "is_not_null", "in_list"]);

interface SegmentQuery {
  conditions: ReturnType<typeof sql>[];
  needsCustomerJoin: boolean;
  behaviorConditions: ReturnType<typeof sql>[];
  funnelConditions: ReturnType<typeof sql>[];
  mlConditions: ReturnType<typeof sql>[];
  matchMode: "all" | "any";
}

function applyOperator(colExpr: ReturnType<typeof sql>, operator: string, value: string): ReturnType<typeof sql> | null {
  switch (operator) {
    case "equals": return sql`${colExpr} = ${value}`;
    case "not_equals": return sql`${colExpr} != ${value}`;
    case "contains": return sql`${colExpr} ILIKE ${"%" + value + "%"}`;
    case "greater_than": return sql`${colExpr} > ${parseFloat(value) || 0}`;
    case "less_than": return sql`${colExpr} < ${parseFloat(value) || 0}`;
    case "in_last_days": {
      const d = Math.max(1, Math.min(3650, parseInt(value) || 30));
      return sql`${colExpr} >= NOW() - make_interval(days => ${d})`;
    }
    case "is_not_null": return sql`${colExpr} IS NOT NULL AND ${colExpr} != ''`;
    case "in_list": {
      const items = value.split(",").map(s => s.trim()).filter(Boolean);
      if (items.length === 0) return null;
      const placeholders = items.map(item => sql`${item}`);
      return sql`${colExpr} IN (${sql.join(placeholders, sql`, `)})`;
    }
    default: return null;
  }
}

function parseSegmentRules(rules: any): SegmentQuery {
  const result: SegmentQuery = {
    conditions: [],
    needsCustomerJoin: false,
    behaviorConditions: [],
    funnelConditions: [],
    mlConditions: [],
    matchMode: rules?.match === "any" ? "any" : "all",
  };

  if (!rules || !Array.isArray(rules.conditions) || rules.conditions.length === 0) return result;

  for (const c of rules.conditions) {
    const fieldDef = FIELD_MAP[c.field];
    if (!fieldDef || !ALLOWED_OPERATORS.has(c.operator)) continue;
    const val = String(c.value || "");

    if (fieldDef.source === "order") {
      const col = ORDER_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(sql`${col}`, c.operator, val);
      if (cond) result.conditions.push(cond);
    } else if (fieldDef.source === "customer") {
      result.needsCustomerJoin = true;
      const col = CUSTOMER_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(sql`${col}`, c.operator, val);
      if (cond) result.conditions.push(cond);
    } else if (fieldDef.source === "behavior") {
      const BEHAVIOR_COLUMNS: Record<string, ReturnType<typeof sql>> = {
        max_scroll_depth: sql`tp_agg.max_scroll`,
        cta_click_count: sql`tp_agg.total_cta_clicks`,
        visit_count: sql`tp_agg.visit_cnt`,
      };
      const col = BEHAVIOR_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(col, c.operator, val);
      if (cond) result.behaviorConditions.push(cond);
    } else if (fieldDef.source === "funnel") {
      const cond = applyOperator(sql`fe_agg.last_step`, c.operator, val);
      if (cond) result.funnelConditions.push(cond);
    } else if (fieldDef.source === "ml") {
      const ML_COLUMNS: Record<string, ReturnType<typeof sql>> = {
        visitor_cluster: sql`dp_agg.visitor_cluster`,
        conversion_probability: sql`dp_agg.conversion_prob`,
      };
      const col = ML_COLUMNS[fieldDef.column];
      if (!col) continue;
      const cond = applyOperator(col, c.operator, val);
      if (cond) result.mlConditions.push(cond);
    }
  }

  return result;
}

function buildAdvancedSegmentSQL(parsed: SegmentQuery, selectFields: ReturnType<typeof sql>, groupByFields: ReturnType<typeof sql>): ReturnType<typeof sql> {
  const joins: ReturnType<typeof sql>[] = [];
  const havingConditions: ReturnType<typeof sql>[] = [];
  const whereConditions = [...parsed.conditions];

  if (parsed.needsCustomerJoin) {
    joins.push(sql`LEFT JOIN customers c ON orders.phone = c.phone`);
  }

  if (parsed.behaviorConditions.length > 0) {
    joins.push(sql`LEFT JOIN LATERAL (
      SELECT
        COALESCE(MAX(t.scroll_depth_max), 0) AS max_scroll,
        COALESCE(SUM(t.cta_click_count), 0) AS total_cta_clicks,
        COUNT(DISTINCT t.session_id) AS visit_cnt
      FROM touchpoints t
      WHERE t.visitor_id = orders.visitor_id
    ) tp_agg ON true`);
    havingConditions.push(...parsed.behaviorConditions);
  }

  if (parsed.funnelConditions.length > 0) {
    joins.push(sql`LEFT JOIN LATERAL (
      SELECT fe.step AS last_step
      FROM funnel_events fe
      WHERE fe.visitor_id = orders.visitor_id
      ORDER BY fe.created_at DESC
      LIMIT 1
    ) fe_agg ON true`);
    havingConditions.push(...parsed.funnelConditions);
  }

  if (parsed.mlConditions.length > 0) {
    joins.push(sql`LEFT JOIN LATERAL (
      SELECT dp.visitor_cluster, dp.conversion_probability AS conversion_prob
      FROM dropout_profiles dp
      WHERE dp.visitor_id = orders.visitor_id
      ORDER BY dp.created_at DESC
      LIMIT 1
    ) dp_agg ON true`);
    havingConditions.push(...parsed.mlConditions);
  }

  const joinClause = joins.length > 0 ? sql.join(joins, sql` `) : sql``;

  let whereClause = sql``;
  let havingClause = sql``;

  if (parsed.matchMode === "any" && whereConditions.length > 0 && havingConditions.length > 0) {
    const allConditions = [...whereConditions, ...havingConditions];
    havingClause = sql`HAVING ${sql.join(allConditions, sql` OR `)}`;
  } else {
    if (whereConditions.length > 0) {
      const joiner = parsed.matchMode === "any" ? sql` OR ` : sql` AND `;
      whereClause = sql`WHERE ${sql.join(whereConditions, joiner)}`;
    }
    if (havingConditions.length > 0) {
      const joiner = parsed.matchMode === "any" ? sql` OR ` : sql` AND `;
      havingClause = sql`HAVING ${sql.join(havingConditions, joiner)}`;
    }
  }

  return sql`SELECT ${selectFields} FROM orders ${joinClause} ${whereClause} GROUP BY ${groupByFields} ${havingClause}`;
}

function buildSegmentCondition(rules: any): ReturnType<typeof sql> | null {
  const parsed = parseSegmentRules(rules);
  const hasAdvanced = parsed.needsCustomerJoin || parsed.behaviorConditions.length > 0 || parsed.funnelConditions.length > 0 || parsed.mlConditions.length > 0;

  if (hasAdvanced) return null;
  if (parsed.conditions.length === 0) return null;

  if (parsed.matchMode === "any") {
    return sql.join(parsed.conditions, sql` OR `);
  }
  return and(...parsed.conditions) ?? null;
}

async function estimateSegmentSize(rules: any): Promise<number> {
  try {
    const parsed = parseSegmentRules(rules);
    const hasAdvanced = parsed.needsCustomerJoin || parsed.behaviorConditions.length > 0 || parsed.funnelConditions.length > 0 || parsed.mlConditions.length > 0;

    if (!hasAdvanced) {
      const condition = buildSegmentCondition(rules);
      const baseQuery = db
        .select({ cnt: sql<number>`COUNT(DISTINCT ${orders.phone})` })
        .from(orders);
      const result = condition
        ? await baseQuery.where(condition)
        : await baseQuery;
      return Number(result[0]?.cnt) || 0;
    }

    const querySql = buildAdvancedSegmentSQL(parsed, sql`orders.phone`, sql`orders.phone`);
    const wrappedSql = sql`SELECT COUNT(*) AS total FROM (${querySql}) sub`;
    const result = await db.execute(wrappedSql);
    const rows = (result as any).rows || result;
    return Number(rows?.[0]?.total) || 0;
  } catch (e) {
    console.error("estimateSegmentSize error:", e);
    return 0;
  }
}

async function querySegmentCustomers(rules: any, includeCustomerValue = false): Promise<any[]> {
  try {
    const parsed = parseSegmentRules(rules);
    const hasAdvanced = parsed.needsCustomerJoin || parsed.behaviorConditions.length > 0 || parsed.funnelConditions.length > 0 || parsed.mlConditions.length > 0;

    if (!hasAdvanced) {
      const condition = buildSegmentCondition(rules);
      if (includeCustomerValue) {
        const baseQuery = db
          .select({
            phone: orders.phone,
            email: orders.email,
            firstName: orders.firstName,
            lastName: orders.lastName,
            city: orders.city,
            orderCount: sql<number>`COUNT(*)`,
            totalRevenue: sql<number>`SUM(${orders.orderValue})`,
            clv: sql<number>`COALESCE((SELECT c.clv FROM customers c WHERE c.phone = ${orders.phone} LIMIT 1), 0)`,
          })
          .from(orders)
          .groupBy(orders.phone, orders.email, orders.firstName, orders.lastName, orders.city);
        const result = condition
          ? await baseQuery.where(condition)
          : await baseQuery;
        return result;
      }
      const baseQuery = db
        .select({
          phone: orders.phone,
          email: orders.email,
          firstName: orders.firstName,
          lastName: orders.lastName,
          city: orders.city,
          orderCount: sql<number>`COUNT(*)`,
          totalRevenue: sql<number>`SUM(${orders.orderValue})`,
        })
        .from(orders)
        .groupBy(orders.phone, orders.email, orders.firstName, orders.lastName, orders.city);
      const result = condition
        ? await baseQuery.where(condition)
        : await baseQuery;
      return result;
    }

    if (!parsed.needsCustomerJoin && includeCustomerValue) {
      parsed.needsCustomerJoin = true;
    }

    const selectFieldsSql = includeCustomerValue && parsed.needsCustomerJoin
      ? sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code, COUNT(*) AS order_count, SUM(orders.order_value) AS total_revenue, COALESCE(c.clv, 0) AS clv`
      : sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code, COUNT(*) AS order_count, SUM(orders.order_value) AS total_revenue`;
    const groupByFieldsSql = includeCustomerValue && parsed.needsCustomerJoin
      ? sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code, c.clv`
      : sql`orders.phone, orders.email, orders.first_name, orders.last_name, orders.city, orders.zip_code`;

    const querySql = buildAdvancedSegmentSQL(parsed, selectFieldsSql, groupByFieldsSql);
    const result = await db.execute(querySql);
    const rows = (result as any).rows || result;
    return (rows as any[]).map(r => ({
      phone: r.phone,
      email: r.email,
      firstName: r.first_name,
      lastName: r.last_name,
      city: r.city,
      zipCode: r.zip_code,
      orderCount: Number(r.order_count) || 0,
      totalRevenue: Number(r.total_revenue) || 0,
      ...(includeCustomerValue ? { clv: Number(r.clv) || 0 } : {}),
    }));
  } catch (e) {
    console.error("querySegmentCustomers error:", e);
    return [];
  }
}
