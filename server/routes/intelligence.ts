import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt } from "./shared";
import { db } from "../db";
import { orders, audienceSegments, audienceSyncRuns, insertAudienceSegmentSchema } from "@shared/schema";
import { eq, sql, count, gte, and, desc } from "drizzle-orm";
import { createSubscriptionOrder } from "../woocommerce";
import { recordFraudSignal, computeAddressHash } from "../fraud-engine";
import { createPendingConversion as createPendingConversionFn } from "../delayed-conversion";
import Anthropic from "@anthropic-ai/sdk";
import crypto from "crypto";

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
          return res.status(500).json({ error: wooResult.error || "WooCommerce-opprettelse feilet ved godkjenning" });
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
      console.error("Kunne ikke deaktivere profil:", error);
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

      const nameMismatch = new Set(orderHistory.map((o: any) => o.name)).size > 1;
      const addrMismatch = new Set(orderHistory.map((o: any) => o.address)).size > 1;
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
      const customers = await querySegmentCustomers(segment.rules as any);
      const hashedPreview = customers.slice(0, 10).map(c => ({
        phoneMasked: c.phone ? c.phone.replace(/(\d{2})\d{4}(\d{2})/, "$1****$2") : null,
        emailMasked: c.email ? c.email.replace(/(.{2}).+(@.+)/, "$1***$2") : null,
        phoneHash: c.phone ? sha256Hash(c.phone) : null,
        emailHash: c.email ? sha256Hash(c.email) : null,
        orders: c.orderCount,
        revenue: c.totalRevenue,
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

      const customers = await querySegmentCustomers(segment.rules as any);
      const userDataList = customers.map(c => ({
        email: c.email || "",
        phone: c.phone || "",
        firstName: c.firstName || "",
        lastName: c.lastName || "",
        zipCode: c.zipCode || "",
        city: c.city || "",
        country: "NO",
      })).filter(u => u.email || u.phone);

      let remoteAudienceId: string | null = null;
      let exported = 0;
      const errors: string[] = [];

      let googleJobResourceName: string | null = null;

      if (platform === "meta" || platform === "both") {
        try {
          const { createCustomAudience, uploadCustomAudienceUsers } = await import("../meta-ads");
          let metaAudienceId = segment.remoteMetaAudienceId;
          if (!metaAudienceId) {
            const audience = await createCustomAudience(audienceName, segment.description || "");
            metaAudienceId = audience.id;
            await db.update(audienceSegments).set({ remoteMetaAudienceId: metaAudienceId }).where(eq(audienceSegments.id, segment.id));
          }
          if (metaAudienceId) {
            remoteAudienceId = metaAudienceId;
            const result = await uploadCustomAudienceUsers(metaAudienceId, userDataList);
            exported += result.numReceived || 0;
            console.log(`[sync] Meta audience ${metaAudienceId}: ${result.numReceived} users uploaded`);
          }
        } catch (err: any) {
          console.error("[sync] Meta upload error:", err.message);
          errors.push(`Meta: ${err.message}`);
        }
      }

      if (platform === "google" || platform === "both") {
        try {
          const { createCustomerMatchAudience, uploadCustomerMatchList, hashUserDataForCustomerMatch } = await import("../google-ads");
          let googleResourceName = segment.remoteGoogleAudienceId;
          if (!googleResourceName) {
            const audience = await createCustomerMatchAudience(audienceName);
            googleResourceName = audience.userListResourceName;
            await db.update(audienceSegments).set({ remoteGoogleAudienceId: googleResourceName }).where(eq(audienceSegments.id, segment.id));
          }
          if (googleResourceName) {
            const hashedUsers = userDataList.map(u => hashUserDataForCustomerMatch({
              email: u.email, phone: u.phone,
              firstName: u.firstName, lastName: u.lastName,
              zipCode: u.zipCode, countryCode: u.country,
            }));
            const uploadResult = await uploadCustomerMatchList(googleResourceName, hashedUsers);
            googleJobResourceName = uploadResult.jobResourceName;
            exported += userDataList.length;
            console.log(`[sync] Google audience ${googleResourceName}: ${userDataList.length} users uploaded`);
          }
        } catch (err: any) {
          console.error("[sync] Google upload error:", err.message);
          errors.push(`Google: ${err.message}`);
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

      res.json({
        runId: run.id,
        matched: customers.length,
        exported,
        platform,
        status,
        errors: errors.length > 0 ? errors : undefined,
        remoteAudienceId,
      });
    } catch (error) {
      console.error("Segment sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere segment" });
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
        const [inserted] = await db.insert(audienceSegments).values({
          name: seg.name,
          description: seg.description,
          rules: seg.rules,
          platforms: seg.platforms,
          syncFrequency: seg.syncFrequency,
          estimatedSize: estimated,
          isActive: true,
        }).returning();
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
}

const ALLOWED_FIELDS: Record<string, typeof orders[keyof typeof orders]> = {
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

const ALLOWED_OPERATORS = new Set(["equals", "not_equals", "contains", "greater_than", "less_than", "in_last_days", "is_not_null"]);

function buildSegmentCondition(rules: any): ReturnType<typeof sql> | null {
  if (!rules || !Array.isArray(rules.conditions) || rules.conditions.length === 0) return null;

  const validConditions = rules.conditions
    .filter((c: any) => ALLOWED_FIELDS[c.field] && ALLOWED_OPERATORS.has(c.operator))
    .map((c: any) => {
      const col = ALLOWED_FIELDS[c.field] as any;
      const val = String(c.value || "");
      switch (c.operator) {
        case "equals": return eq(col, val);
        case "not_equals": return sql`${col} != ${val}`;
        case "contains": return sql`${col} ILIKE ${"%" + val + "%"}`;
        case "greater_than": return sql`${col} > ${parseFloat(val) || 0}`;
        case "less_than": return sql`${col} < ${parseFloat(val) || 0}`;
        case "in_last_days": {
          const d = Math.max(1, Math.min(3650, parseInt(val) || 30));
          return sql`${col} >= NOW() - make_interval(days => ${d})`;
        }
        case "is_not_null": return sql`${col} IS NOT NULL AND ${col} != ''`;
        default: return null;
      }
    })
    .filter(Boolean);

  if (validConditions.length === 0) return null;

  if (rules.match === "any") {
    return sql.join(validConditions, sql` OR `);
  }
  return and(...validConditions) ?? null;
}

async function estimateSegmentSize(rules: any): Promise<number> {
  try {
    const condition = buildSegmentCondition(rules);
    const baseQuery = db
      .select({ cnt: sql<number>`COUNT(DISTINCT ${orders.phone})` })
      .from(orders);
    const result = condition
      ? await baseQuery.where(condition)
      : await baseQuery;
    return Number(result[0]?.cnt) || 0;
  } catch {
    return 0;
  }
}

async function querySegmentCustomers(rules: any): Promise<any[]> {
  try {
    const condition = buildSegmentCondition(rules);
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
  } catch (e) {
    console.error("querySegmentCustomers error:", e);
    return [];
  }
}
