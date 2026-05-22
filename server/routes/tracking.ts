import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { trackingLimiter, publicLimiter, pageviewSchema, conversionSchema, fbTrackSchema, funnelSchema, touchpointSchema, clampInt, parseIncludeAdmin } from "./shared";
import { trackViewContent, trackInitiateCheckout, trackAddPaymentInfo, trackSubscribe, trackPurchase, trackLead, trackPageView, generateEventId } from "../facebook";
import { uploadEnhancedConversion, isGoogleAdsConfigured } from "../google-ads";
import { closeHypothesisLoop } from "../dropout-analyzer";
import geoip from "geoip-lite";
import { UAParser } from "ua-parser-js";
import { db } from "../db";
import { abTests, abTestImpressions, insertAbTestSchema, pageViews, sessions } from "@shared/schema";
import { eq, gte, and, sql, desc, count } from "drizzle-orm";
import { classifyTraffic } from "../traffic-classifier";
import { z as zod } from "zod";
import { ensureBehavioralTables } from "../services/behavior-engine";

export function registerTrackingRoutes(app: Express) {
  app.post("/api/analytics/pageview", trackingLimiter, async (req, res) => {
    try {
      // Task #333 — admin-trafikk telles, men flagges via sessions.is_admin
      // slik at rapporter kan filtrere bort intern aktivitet. Tidligere
      // early-return skjulte at admin brukte appen og gjorde det umulig
      // å feilsøke "ingenting blir tracket"-problemer i admin-pålogget kontekst.
      const isAdminTraffic = !!(req.session as any)?.isAdmin;
      const parsed = pageviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { url, title, referrer, visitorId, sessionId, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, utmId, gclid, fbclid, device, browser } = parsed.data;

      const traffic = classifyTraffic(referrer, utmSource, utmMedium);

      let session = sessionId ? await storage.getSession(sessionId) : undefined;
      if (!session) {
        session = await storage.createSession({
          visitorId,
          referrer: referrer || null,
          utmSource: utmSource || null,
          utmMedium: utmMedium || null,
          utmCampaign: utmCampaign || null,
          utmContent: utmContent || null,
          utmTerm: utmTerm || null,
          utmId: utmId || null,
          landingPage: url,
          device: device || null,
          browser: browser || null,
          trafficType: traffic.type,
          isAdmin: isAdminTraffic,
        });
      } else {
        if (!session.utmSource && utmSource) {
          await storage.updateSessionAttribution(session.id, {
            utmSource, utmMedium, utmCampaign, utmContent, utmTerm, utmId,
          });
        }
        await storage.updateSessionLastSeen(session.id);
      }

      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
      const enrichedFields = {
        language: parsed.data.language, languages: parsed.data.languages,
        timezone: parsed.data.timezone, os: parsed.data.os,
        platform: parsed.data.platform,
        screenWidth: parsed.data.screenWidth, screenHeight: parsed.data.screenHeight,
        screenColorDepth: parsed.data.screenColorDepth,
        viewportWidth: parsed.data.viewportWidth, viewportHeight: parsed.data.viewportHeight,
        devicePixelRatio: parsed.data.devicePixelRatio ? String(parsed.data.devicePixelRatio) : null,
        connectionType: parsed.data.connectionType,
        connectionDownlink: parsed.data.connectionDownlink ? String(parsed.data.connectionDownlink) : null,
        connectionRtt: parsed.data.connectionRtt,
        cpuCores: parsed.data.cpuCores, deviceMemory: parsed.data.deviceMemory ? String(parsed.data.deviceMemory) : null,
        touchSupport: parsed.data.touchSupport, maxTouchPoints: parsed.data.maxTouchPoints,
        cookiesEnabled: parsed.data.cookiesEnabled, doNotTrack: parsed.data.doNotTrack,
        gpuVendor: parsed.data.gpuVendor, gpuRenderer: parsed.data.gpuRenderer,
        adBlocker: parsed.data.adBlocker,
        visitCount: parsed.data.visitCount, pluginCount: parsed.data.pluginCount,
        ipAddress: clientIp,
        userAgent: req.headers['user-agent'] || null,
      };

      if (clientIp) {
        try {
          const geo = geoip.lookup(clientIp);
          if (geo) {
            (enrichedFields as Record<string, unknown>).ipCity = geo.city || null;
            (enrichedFields as Record<string, unknown>).ipRegion = geo.region || null;
            (enrichedFields as Record<string, unknown>).ipCountry = geo.country || null;
            (enrichedFields as Record<string, unknown>).ipTimezone = geo.timezone || null;
            (enrichedFields as Record<string, unknown>).ipLat = geo.ll ? String(geo.ll[0]) : null;
            (enrichedFields as Record<string, unknown>).ipLon = geo.ll ? String(geo.ll[1]) : null;
          }
        } catch (e) {
          console.error("GeoIP lookup failed:", e);
        }
      }

      const browserTz = parsed.data.timezone;
      const ipTz = (enrichedFields as Record<string, unknown>).ipTimezone as string | null;
      const ipCountry = (enrichedFields as Record<string, unknown>).ipCountry as string | null;
      let vpnSuspected = false;
      let vpnReason: string | null = null;

      if (browserTz && ipTz && browserTz !== ipTz) {
        vpnSuspected = true;
        vpnReason = `Tidssone-mismatch: nettleser=${browserTz}, IP=${ipTz}`;
      }

      if (ipCountry && ipCountry !== 'NO' && browserTz && browserTz.includes('Europe/Oslo')) {
        vpnSuspected = true;
        const countryMsg = `IP-land=${ipCountry} men nettleser-tidssone=${browserTz}`;
        vpnReason = vpnReason ? `${vpnReason}; ${countryMsg}` : countryMsg;
      }

      (enrichedFields as Record<string, unknown>).vpnSuspected = vpnSuspected;
      (enrichedFields as Record<string, unknown>).vpnReason = vpnReason;

      const rawUA = req.headers['user-agent'] || '';
      if (rawUA) {
        try {
          const uaParser = new UAParser(rawUA);
          const uaBrowser = uaParser.getBrowser();
          const uaOS = uaParser.getOS();
          const uaDevice = uaParser.getDevice();
          (enrichedFields as Record<string, unknown>).browserName = uaBrowser.name || null;
          (enrichedFields as Record<string, unknown>).browserVersion = uaBrowser.version || null;
          (enrichedFields as Record<string, unknown>).osVersion = uaOS.version || null;
          if (!enrichedFields.os && uaOS.name) {
            (enrichedFields as Record<string, unknown>).os = uaOS.name;
          }
          (enrichedFields as Record<string, unknown>).deviceBrand = uaDevice.vendor || null;
          (enrichedFields as Record<string, unknown>).deviceModel = uaDevice.model || null;
        } catch (e) {
          console.error("UA parsing failed:", e);
        }
      }
      const hasEnrichedData = Object.values(enrichedFields).some(v => v !== undefined && v !== null);
      if (hasEnrichedData) {
        try {
          await storage.upsertVisitorProfile(visitorId, enrichedFields);
        } catch (e) {
          console.error("Visitor profile upsert error:", e);
        }
      }

      const pageView = await storage.createPageView({
        sessionId: session.id,
        visitorId,
        url,
        title: title || null,
        referrer: referrer || null,
        trafficType: traffic.type,
      });

      // Task #3019 — Publiser `page_view` til CDP-aktiveringsbussen så
      // segment-/recommendations-/Orb-motorene kan reagere i sanntid.
      // Deterministisk eventId basert på pageView.id sikrer dedupe.
      if (!isAdminTraffic) {
        try {
          const { publishCustomerEvent } = await import("../services/cdp/customer-event-bus");
          const { readConsentState } = await import("../services/cdp/consent-gate");
          const sessCustomerId = (req.session as { customerId?: string | null } | undefined)?.customerId ?? null;
          const consent = await readConsentState(sessCustomerId);
          await publishCustomerEvent({
            customerId: sessCustomerId,
            anonymousId: visitorId,
            eventName: "page_view",
            eventId: `pageview:${pageView.id}`,
            payload: {
              url,
              title: title ?? null,
              referrer: referrer ?? null,
              sessionId: session.id,
              trafficType: traffic.type,
            },
            consent,
          });
        } catch (err) {
          console.warn("CDP publish page_view feilet (soft):", err instanceof Error ? err.message : String(err));
        }
      }

      res.json({ success: true, sessionId: session.id, pageViewId: pageView.id });
    } catch (error) {
      console.error("Analytics pageview error:", error);
      res.status(500).json({ error: "Could not track page view" });
    }
  });

  app.post("/api/analytics/conversion", trackingLimiter, async (req, res) => {
    try {
      // Task #333 — admin-konverteringer telles. Filtrer ut i rapporter
      // ved å joine sessions WHERE is_admin = false.
      const parsed = conversionSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { sessionId, visitorId, orderId, value, utmSource, utmMedium, utmCampaign, landingPage } = parsed.data;

      const conversion = await storage.createConversion({
        sessionId: sessionId || null,
        visitorId,
        orderId: orderId || null,
        value: value || null,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        landingPage: landingPage || null,
      });

      res.json({ success: true, conversionId: conversion.id });
    } catch (error) {
      console.error("Analytics conversion error:", error);
      res.status(500).json({ error: "Could not track conversion" });
    }
  });

  app.post("/api/fb/track", trackingLimiter, async (req, res) => {
    try {
      if ((req.session as any)?.isAdmin) return res.json({ ok: true });
      const parsed = fbTrackSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid event data" });
      const { eventName, eventId, url, email, phone, firstName, lastName, city, zipCode, gender, value, orderId, subscriptionId, fbc, fbp } = parsed.data;

      const fbVisitorId = req.body.visitorId as string | undefined;
      if (fbVisitorId) {
        const fbVisitorProfile = await storage.getVisitorProfileByVisitorId(fbVisitorId);
        if (fbVisitorProfile?.adBlocker) {
          console.log(`[Facebook] Server-side only event for ad-blocked visitor: ${eventName}`);
        }
      }

      const clientIp = req.headers['x-forwarded-for']?.toString().split(',')[0] || req.socket.remoteAddress || '';
      const userAgent = req.headers['user-agent'] || '';
      const eventUrl = url || req.headers.referer || 'https://betakaroten.plus';

      const userData = {
        email,
        phone,
        firstName,
        lastName,
        city,
        zipCode,
        gender,
        country: 'no',
        clientIpAddress: clientIp,
        clientUserAgent: userAgent,
        fbc,
        fbp,
        subscriptionId,
      };

      let result;
      // Task #448 — For events med stabilt entitets-id (Purchase, Subscribe)
      // pre-genererer vi IKKE en tilfeldig id. trackPurchase/trackSubscribe
      // beregner deterministisk event_id fra orderId/subscriptionId, slik
      // at retries og pixel-side event dedupes mot samme id.
      const id = eventId || generateEventId();

      switch (eventName) {
        case 'PageView':
          result = await trackPageView(eventUrl, userData, id);
          break;
        case 'ViewContent':
          result = await trackViewContent(eventUrl, userData, req.body.contentName, id);
          break;
        case 'InitiateCheckout':
          // Pass cartId/sessionId hvis vi har det; ellers tilfeldig id.
          result = await trackInitiateCheckout(eventUrl, userData, value, eventId, req.body.cartId || req.body.sessionId);
          break;
        case 'AddPaymentInfo':
          result = await trackAddPaymentInfo(eventUrl, userData, id);
          break;
        case 'Subscribe':
          result = await trackSubscribe(eventUrl, userData, value || 0, subscriptionId, eventId);
          break;
        case 'Purchase':
          if (orderId) {
            const purchaseOrder = await storage.getOrderByWooOrderId(orderId.toString());
            if (!purchaseOrder) {
              const localPurchaseOrder = await storage.getOrderById(orderId.toString());
              if (localPurchaseOrder?.status === 'fraud_held') {
                console.log(`[Facebook] Blocked Purchase event for fraud-held order ${orderId}`);
                return res.json({ success: true, eventId: id, blocked: true });
              }
            } else if (purchaseOrder.status === 'fraud_held') {
              console.log(`[Facebook] Blocked Purchase event for fraud-held order ${orderId}`);
              return res.json({ success: true, eventId: id, blocked: true });
            }
          }
          // Task #1758 — Tracking-firewall: alle Purchase-events MÅ gå
          // gjennom dispatcher.fire() som leser orders.tracking_gate_status.
          // Vi resolver intern orderId (UUID) først; hvis ordren ikke finnes
          // i admin-DB, faller vi tilbake til legacy direkte-kall (woo-only).
          const { fire: dispatcherFire } = await import('../services/tracking-dispatcher');
          let internalOrderId: string | null = null;
          if (orderId) {
            const wooOrder = await storage.getOrderByWooOrderId(orderId.toString());
            const localOrder = wooOrder || await storage.getOrderById(orderId.toString());
            internalOrderId = localOrder?.id ?? null;
          }

          if (internalOrderId) {
            const fbPayload = {
              eventName: 'Purchase' as const,
              eventTime: Math.floor(Date.now() / 1000),
              eventId: id,
              eventSourceUrl: eventUrl,
              actionSource: 'website' as const,
              userData,
              customData: { value: value || 0, currency: 'NOK', orderId: orderId?.toString() },
            };
            const fbOutcome = await dispatcherFire({
              orderId: internalOrderId,
              eventKind: 'purchase_capi',
              payload: fbPayload as unknown as Record<string, unknown>,
              providerCall: async () => {
                const r = await trackPurchase(eventUrl, userData, value || 0, orderId?.toString() || '', id);
                if (!r.success) throw new Error(r.error || 'fb_purchase_failed');
              },
            }).catch((err: unknown) => {
              console.error(`[Tracking] dispatcher.fire failed for order ${orderId}:`, err);
              return null;
            });
            if (fbOutcome?.status === 'queued') {
              return res.json({ success: true, eventId: id, queued: true, reason: 'tracking_gate_pending_review' });
            }
            if (fbOutcome?.status === 'discarded') {
              return res.json({ success: true, eventId: id, blocked: true, reason: 'tracking_gate_rejected' });
            }
            result = { success: fbOutcome?.status === 'fired' };

            if (isGoogleAdsConfigured()) {
              const googleOrder = await storage.getOrderById(internalOrderId);
              const googlePayload = {
                orderId: orderId?.toString() || internalOrderId,
                orderValue: value || 0,
                currency: 'NOK',
                email: email || undefined,
                phone: phone || undefined,
                firstName: firstName || undefined,
                lastName: lastName || undefined,
                gclid: googleOrder?.gclid || undefined,
              };
              await dispatcherFire({
                orderId: internalOrderId,
                eventKind: 'purchase_gads',
                payload: googlePayload as unknown as Record<string, unknown>,
                providerCall: async () => {
                  const r = await uploadEnhancedConversion(googlePayload);
                  if (!r.success) throw new Error(r.error || 'gads_failed');
                },
              }).catch((err: unknown) => {
                console.error(`[Tracking] gads dispatcher.fire failed for order ${orderId}:`, err);
              });
            }
          } else {
            // Legacy: ingen intern ordre (woo-only) → behold gammel adferd.
            result = await trackPurchase(eventUrl, userData, value || 0, orderId || '', eventId);
            if (isGoogleAdsConfigured() && orderId) {
              try {
                await uploadEnhancedConversion({
                  orderId: orderId.toString(),
                  orderValue: value || 0,
                  currency: 'NOK',
                  email: email || undefined,
                  phone: phone || undefined,
                  firstName: firstName || undefined,
                  lastName: lastName || undefined,
                });
              } catch (googleErr) {
                console.error(`[Tracking] Google Enhanced Conversion error for order ${orderId}:`, googleErr);
              }
            }
          }

          if (orderId) {
            try {
              const hypothesisOrder = await storage.getOrderById(orderId.toString()) || await storage.getOrderByWooOrderId(orderId.toString());
              const hypothesisVisitorId = fbVisitorId || hypothesisOrder?.visitorId;
              if (hypothesisVisitorId) {
                await closeHypothesisLoop(hypothesisVisitorId, orderId.toString());
                console.log(`[Tracking] Hypothesis loop closed for visitor ${hypothesisVisitorId}, order ${orderId}`);
              }
            } catch (hypothesisErr) {
              console.error(`[Tracking] Hypothesis loop close error for order ${orderId}:`, hypothesisErr);
            }
          }
          break;
        case 'Lead':
          result = await trackLead(eventUrl, userData, id);
          break;
        default:
          return res.status(400).json({ error: `Unknown event: ${eventName}` });
      }

      res.json({ success: result.success, eventId: result.eventId });
    } catch (error) {
      console.error("Facebook tracking error:", error);
      res.status(500).json({ error: "Could not track event" });
    }
  });

  app.get("/api/analytics/overview", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      // Task #361 — admin-trafikk filtreres ut som standard. Send
      // ?includeAdmin=true for å vise alt (toggle "Inkluder admin-trafikk").
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const overview = await storage.getAnalyticsOverview(days, { excludeAdmin: !includeAdmin });
      res.json(overview);
    } catch (error) {
      console.error("Analytics overview error:", error);
      res.status(500).json({ error: "Could not get analytics overview" });
    }
  });

  app.get("/api/analytics/pageviews", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 1000);
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pageViews = await storage.getPageViews({ startDate, limit, excludeAdmin: !includeAdmin });
      res.json(pageViews);
    } catch (error) {
      console.error("Analytics pageviews error:", error);
      res.status(500).json({ error: "Could not get page views" });
    }
  });

  app.get("/api/analytics/conversions", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const conversionsList = await storage.getConversions({ startDate, excludeAdmin: !includeAdmin });
      res.json(conversionsList);
    } catch (error) {
      console.error("Analytics conversions error:", error);
      res.status(500).json({ error: "Could not get conversions" });
    }
  });

  app.post("/api/analytics/funnel", trackingLimiter, async (req, res) => {
    try {
      // Task #333 — admin-funnelhendelser telles. Sessions-tabellen har
      // is_admin-flagget for å skille intern trafikk i rapporter.
      const parsed = funnelSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { step, visitorId, sessionId, page, utmSource, utmMedium, utmCampaign } = parsed.data;
      const event = await storage.createFunnelEvent({
        step,
        visitorId,
        sessionId: sessionId || null,
        page: page || null,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
      });
      res.json({ success: true, eventId: event.id });
    } catch (error) {
      console.error("Funnel tracking error:", error);
      res.status(500).json({ error: "Could not track funnel event" });
    }
  });

  app.post("/api/analytics/duration", trackingLimiter, async (req, res) => {
    try {
      // Task #333 — varigheten oppdateres alltid; intern trafikk filtreres
      // bort på rapport-siden via sessions.is_admin.
      const { url, duration, visitorId, sessionId } = req.body;
      if (!url || typeof duration !== 'number' || duration < 1 || duration > 1800) {
        return res.status(400).json({ error: "Invalid data" });
      }
      await storage.updatePageViewDuration(url, visitorId || null, sessionId || null, duration);
      res.json({ success: true });
    } catch (error) {
      console.error("Could not update duration:", error);
      res.status(500).json({ error: "Could not update duration" });
    }
  });

  app.get("/api/analytics/funnel", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const stats = await storage.getFunnelStats(days, { excludeAdmin: !includeAdmin });
      res.json(stats);
    } catch (error) {
      console.error("Funnel stats error:", error);
      res.status(500).json({ error: "Could not get funnel stats" });
    }
  });

  app.post("/api/touchpoint", trackingLimiter, async (req, res) => {
    try {
      // Task #333 — admin-touchpoints telles. Filtreres ut i rapporter
      // ved å joine sessions WHERE is_admin = false.
      const parsed = touchpointSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { visitorId, sessionId, page, scrollDepthMax, scrollDepthAvg, timeOnPageMs, ctaClicks, ctaClickCount, formInteractions, exitIntent, exitIntentCount, bounced, screenWidth, screenHeight, deviceType } = parsed.data;
      const touchpoint = await storage.createTouchpoint({
        visitorId,
        sessionId: sessionId || null,
        page,
        scrollDepthMax: scrollDepthMax || null,
        scrollDepthAvg: scrollDepthAvg || null,
        timeOnPageMs: timeOnPageMs || null,
        ctaClicks: ctaClicks ? JSON.stringify(ctaClicks) : null,
        ctaClickCount: ctaClickCount || 0,
        formInteractions: formInteractions || 0,
        exitIntent: exitIntent || false,
        exitIntentCount: exitIntentCount || 0,
        bounced: bounced || false,
        screenWidth: screenWidth || null,
        screenHeight: screenHeight || null,
        deviceType: deviceType || null,
      });
      res.json({ success: true, id: touchpoint.id });
    } catch (error) {
      console.error("Touchpoint error:", error);
      res.status(500).json({ error: "Kunne ikke lagre touchpoint" });
    }
  });

  app.get("/api/admin/touchpoints/:visitorId", requireAdmin, async (req, res) => {
    try {
      const touchpointList = await storage.getTouchpointsByVisitor(req.params.visitorId);
      res.json(touchpointList);
    } catch (error) {
      console.error("Kunne ikke hente touchpoints:", error);
      res.status(500).json({ error: "Kunne ikke hente touchpoints" });
    }
  });

  app.get("/api/admin/ab-tests", requireAdmin, async (req, res) => {
    try {
      const tests = await db.select().from(abTests).orderBy(desc(abTests.createdAt));
      res.json(tests);
    } catch (error) {
      console.error("List AB tests error:", error);
      res.status(500).json({ error: "Kunne ikke hente A/B-tester" });
    }
  });

  app.post("/api/admin/ab-tests", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAbTestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const [test] = await db.insert(abTests).values(parsed.data).returning();
      res.status(201).json(test);
    } catch (error) {
      console.error("Create AB test error:", error);
      res.status(500).json({ error: "Kunne ikke opprette A/B-test" });
    }
  });

  app.put("/api/admin/ab-tests/:id/status", requireAdmin, async (req, res) => {
    try {
      const { status } = req.body;
      const validStatuses = ["draft", "running", "paused", "completed"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: "Ugyldig status. Tillatte verdier: draft, running, paused, completed" });
      }

      const updates: Record<string, any> = { status };
      if (status === "running") {
        updates.startedAt = new Date();
      }
      if (status === "completed") {
        updates.endedAt = new Date();
      }

      const [updated] = await db.update(abTests).set(updates).where(eq(abTests.id, req.params.id)).returning();
      if (!updated) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Update AB test status error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere A/B-test status" });
    }
  });

  app.put("/api/admin/ab-tests/:id/winner", requireAdmin, async (req, res) => {
    try {
      const { winnerVariant } = req.body;
      if (!winnerVariant) {
        return res.status(400).json({ error: "winnerVariant er påkrevd" });
      }
      const [updated] = await db.update(abTests).set({ winnerVariant }).where(eq(abTests.id, req.params.id)).returning();
      if (!updated) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Set AB test winner error:", error);
      res.status(500).json({ error: "Kunne ikke sette vinner for A/B-test" });
    }
  });

  app.delete("/api/admin/ab-tests/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(abTestImpressions).where(eq(abTestImpressions.testId, req.params.id));
      const [deleted] = await db.delete(abTests).where(eq(abTests.id, req.params.id)).returning();
      if (!deleted) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Delete AB test error:", error);
      res.status(500).json({ error: "Kunne ikke slette A/B-test" });
    }
  });

  app.get("/api/admin/ab-tests/:id/stats", requireAdmin, async (req, res) => {
    try {
      const testId = req.params.id;
      const [test] = await db.select().from(abTests).where(eq(abTests.id, testId));
      if (!test) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }

      const stats = await db
        .select({
          variant: abTestImpressions.variant,
          impressions: count(),
          conversions: sql<number>`SUM(CASE WHEN ${abTestImpressions.converted} = true THEN 1 ELSE 0 END)`,
        })
        .from(abTestImpressions)
        .where(eq(abTestImpressions.testId, testId))
        .groupBy(abTestImpressions.variant);

      const result = stats.map(s => ({
        variant: s.variant,
        impressions: Number(s.impressions),
        conversions: Number(s.conversions),
        conversionRate: Number(s.impressions) > 0 ? Math.round((Number(s.conversions) / Number(s.impressions)) * 10000) / 100 : 0,
      }));

      res.json({ test, variants: result });
    } catch (error) {
      console.error("AB test stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente A/B-test statistikk" });
    }
  });

  app.get("/api/ab-test/active", async (req, res) => {
    try {
      const page = req.query.page as string;
      if (!page) {
        return res.status(400).json({ error: "page parameter er påkrevd" });
      }

      const activeTests = await db
        .select()
        .from(abTests)
        .where(and(eq(abTests.page, page), eq(abTests.status, "running")));

      if (activeTests.length === 0) {
        return res.json([]);
      }

      const result = activeTests.map((test) => {
        let parsedVariants: unknown;
        try {
          parsedVariants = JSON.parse(test.variants);
        } catch {
          parsedVariants = [test.variants];
        }

        let variants: Array<{ id: string; name: string; content: string }>;

        if (Array.isArray(parsedVariants) && parsedVariants.length > 0 && typeof parsedVariants[0] === 'object' && parsedVariants[0] !== null && 'id' in (parsedVariants[0] as object)) {
          variants = parsedVariants as Array<{ id: string; name: string; content: string }>;
        } else if (Array.isArray(parsedVariants)) {
          variants = (parsedVariants as string[]).map((v, i) => {
            const variantId = String.fromCharCode(97 + i);
            return { id: variantId, name: `Variant ${variantId.toUpperCase()}`, content: String(v) };
          });
        } else {
          variants = [{ id: 'a', name: 'Variant A', content: String(parsedVariants) }];
        }

        return {
          id: test.id,
          element: test.element,
          variants,
          trafficSplit: test.trafficSplit || 50,
        };
      });

      res.json(result);
    } catch (error) {
      console.error("Active AB test error:", error);
      res.status(500).json({ error: "Kunne ikke hente aktiv A/B-test" });
    }
  });

  // Task #301 + Task #303 — Behavioral signal-batch fra frontend
  // behaviorTracker. Skriver til signal_event_buffer; aggregeres til
  // behavioral_session_metrics av processBehavioralSessionAggregation
  // hvert 5. minutt. Per-visitor rate-limit (1 req/sek) lagt på i Task
  // #303 — matcher §"Done" i task-303 og §6.2 i 13-behavioral-fraud-
  // and-pattern-engine.md.
  // Task #303 — vi godtar fortsatt et tenantId-felt i payload for å være
  // bakoverkompatibel, men det IGNORERES på serversiden. tenant_id i
  // signal_event_buffer settes alltid til "matrixcore" jf. task-303 §Done
  // ("skriver til signal_event_buffer med tenant_id='matrixcore'") for å
  // hindre at en angriper poisoner andre tenants ved å forfalske feltet.
  const behaviorEventSchema = zod.object({
    visitorId: zod.string().min(1).max(200),
    sessionId: zod.string().min(1).max(200).optional().nullable(),
    tenantId: zod.string().max(60).optional(),
    events: zod.array(zod.object({
      kind: zod.string().min(1).max(60),
      occurredAt: zod.union([zod.string(), zod.number()]).optional(),
      context: zod.record(zod.unknown()).optional(),
      metrics: zod.record(zod.unknown()).optional(),
    })).max(200),
  });
  const BEHAVIOR_TENANT_ID = "matrixcore";

  // Task #303 — in-memory per-visitor throttle. Beskytter buffer-tabellen
  // mot at en enkelt visitor (eller en angriper som forfalsker visitorId)
  // hamrer endepunktet. 1 req/sek/visitor; eldre entries ryddes lat ved
  // ny request hvis vi nærmer oss MAX_TRACKED_VISITORS.
  const visitorBehaviorThrottle = new Map<string, number>();
  const VISITOR_THROTTLE_WINDOW_MS = 1000;
  const MAX_TRACKED_VISITORS = 5000;

  app.post("/api/tracking/behavior", trackingLimiter, async (req, res) => {
    try {
      const parsed = behaviorEventSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "invalid behavior batch" });
      const { visitorId, sessionId, events } = parsed.data;
      // tenantId fra payload IGNORERES med vilje — alltid "matrixcore" i
      // denne motoren (Task #303). Se kommentar over schemaet.
      const tenantId = BEHAVIOR_TENANT_ID;
      if (events.length === 0) return res.json({ ok: true, accepted: 0 });

      // Per-visitor throttle (Task #303). Returnerer 429 m/ retryAfterMs
      // slik at klienten kan respektere vinduet og ikke retry-storme.
      // Klienten har egne reserve-flushes ved blur/submit.
      const throttleKey = `${tenantId}|${visitorId}`;
      const nowMs = Date.now();
      const lastSeenAt = visitorBehaviorThrottle.get(throttleKey) ?? 0;
      if (nowMs - lastSeenAt < VISITOR_THROTTLE_WINDOW_MS) {
        return res.status(429).json({
          ok: false,
          throttled: true,
          retryAfterMs: VISITOR_THROTTLE_WINDOW_MS - (nowMs - lastSeenAt),
        });
      }
      visitorBehaviorThrottle.set(throttleKey, nowMs);
      // Lat opprydding av gamle entries for å holde minnet i sjakk.
      if (visitorBehaviorThrottle.size > MAX_TRACKED_VISITORS) {
        const cutoff = nowMs - 5 * VISITOR_THROTTLE_WINDOW_MS;
        for (const [k, v] of visitorBehaviorThrottle) {
          if (v < cutoff) visitorBehaviorThrottle.delete(k);
        }
      }

      await ensureBehavioralTables();

      const now = Date.now();
      const values = events.map((e) => {
        const occMs = typeof e.occurredAt === "number"
          ? e.occurredAt
          : (e.occurredAt ? Date.parse(String(e.occurredAt)) : now);
        return {
          tenant_id: tenantId,
          visitor_id: visitorId,
          session_id: sessionId ?? null,
          event_kind: String(e.kind),
          context: JSON.stringify(e.context ?? {}),
          metrics: JSON.stringify(e.metrics ?? {}),
          occurred_at: new Date(Number.isFinite(occMs) ? occMs : now).toISOString(),
        };
      });

      await db.execute(sql`
        INSERT INTO signal_event_buffer (tenant_id, visitor_id, session_id, event_kind, context, metrics, occurred_at)
        SELECT x.tenant_id, x.visitor_id, x.session_id, x.event_kind,
               x.context::jsonb, x.metrics::jsonb, x.occurred_at::timestamp
          FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
            AS x(tenant_id text, visitor_id text, session_id varchar, event_kind text,
                 context text, metrics text, occurred_at text)
      `);

      res.json({ ok: true, accepted: events.length });
    } catch (error) {
      console.error("Behavior tracking error:", error);
      res.status(500).json({ error: "Kunne ikke registrere adferdsdata" });
    }
  });

  app.post("/api/ab-test/impression", trackingLimiter, async (req, res) => {
    try {
      const { testId, visitorId, variant } = req.body;
      if (!testId || !visitorId || !variant) {
        return res.status(400).json({ error: "testId, visitorId og variant er påkrevd" });
      }

      const [existing] = await db
        .select()
        .from(abTestImpressions)
        .where(and(eq(abTestImpressions.testId, testId), eq(abTestImpressions.visitorId, visitorId)))
        .limit(1);

      if (existing) {
        return res.json({ success: true, impressionId: existing.id, existing: true });
      }

      const [impression] = await db.insert(abTestImpressions).values({ testId, visitorId, variant }).returning();
      res.json({ success: true, impressionId: impression.id });
    } catch (error) {
      console.error("AB test impression error:", error);
      res.status(500).json({ error: "Kunne ikke registrere visning" });
    }
  });

  app.post("/api/ab-test/convert", trackingLimiter, async (req, res) => {
    try {
      const { testId, visitorId } = req.body;
      if (!testId || !visitorId) {
        return res.status(400).json({ error: "testId og visitorId er påkrevd" });
      }

      const [updated] = await db
        .update(abTestImpressions)
        .set({ converted: true })
        .where(and(eq(abTestImpressions.testId, testId), eq(abTestImpressions.visitorId, visitorId)))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Ingen visning funnet for denne besøkende" });
      }

      res.json({ success: true });
    } catch (error) {
      console.error("AB test convert error:", error);
      res.status(500).json({ error: "Kunne ikke registrere konvertering" });
    }
  });
}
