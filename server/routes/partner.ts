import type { Express, Request, Response, NextFunction } from "express";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { partners, sessions, pageViews, conversions, orders, funnelEvents, adCampaigns } from "@shared/schema";
import { eq, and, desc, gte, sql, count, inArray } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { loginLimiter } from "./shared";

const TIMING_SAFE_DUMMY_HASH = bcrypt.hashSync("timing_safe_dummy_partner", 12);

async function requirePartnerAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.partnerId) {
    return res.status(401).json({ error: "Ikke autentisert" });
  }
  try {
    const [partner] = await db.select({
      id: partners.id,
      isActive: partners.isActive,
      utmSources: partners.utmSources,
    }).from(partners)
      .where(and(eq(partners.id, req.session.partnerId), eq(partners.isActive, true)))
      .limit(1);
    if (!partner) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: "Partner deaktivert eller slettet" });
    }
    req.session.partnerUtmSources = partner.utmSources || [];
    return next();
  } catch {
    return res.status(500).json({ error: "Autentiseringsfeil" });
  }
}

function clampDays(val: string | undefined, def: number): number {
  const n = parseInt(val || String(def), 10);
  if (isNaN(n) || n < 1) return def;
  if (n > 365) return 365;
  return n;
}

export function registerPartnerRoutes(app: Express) {
  app.post("/api/partner/login", loginLimiter, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "E-post og passord er påkrevd" });
    }
    try {
      const [partner] = await db.select().from(partners)
        .where(and(eq(partners.email, email.toLowerCase().trim()), eq(partners.isActive, true)))
        .limit(1);

      if (!partner) {
        await bcrypt.compare(password, TIMING_SAFE_DUMMY_HASH);
        return res.status(401).json({ error: "Feil e-post eller passord" });
      }

      const valid = await bcrypt.compare(password, partner.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: "Feil e-post eller passord" });
      }

      req.session.regenerate((err) => {
        if (err) return res.status(500).json({ error: "Innloggingsfeil" });
        req.session.partnerId = partner.id;
        req.session.partnerUtmSources = partner.utmSources || [];
        return res.json({
          success: true,
          partner: { id: partner.id, name: partner.name, email: partner.email },
        });
      });
    } catch (error) {
      console.error("[Partner] Login error:", error);
      return res.status(500).json({ error: "Innloggingsfeil" });
    }
  });

  app.post("/api/partner/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ error: "Kunne ikke logge ut" });
      res.json({ success: true });
    });
  });

  app.get("/api/partner/me", async (req, res) => {
    if (!req.session.partnerId) {
      return res.json({ authenticated: false });
    }
    try {
      const [partner] = await db.select({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
      }).from(partners).where(and(eq(partners.id, req.session.partnerId), eq(partners.isActive, true))).limit(1);
      if (!partner) {
        req.session.destroy(() => {});
        return res.json({ authenticated: false });
      }
      return res.json({ authenticated: true, partner });
    } catch {
      return res.json({ authenticated: false });
    }
  });

  app.get("/api/partner/overview", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) {
        return res.json({
          visitors: 0, uniqueVisitors: 0, pageViews: 0, conversions: 0,
          conversionRate: 0, revenue: 0, pagesPerSession: 0,
          avgTimeOnPage: 0, bounceRate: 0,
        });
      }

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const [
        sessionData,
        pvData,
        convData,
        revenueData,
        avgDuration,
        sessionPageCounts,
      ] = await Promise.all([
        db.select({
          total: count(),
          unique: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            inArray(sessions.utmSource, utmSources)
          )),

        db.select({ count: count() }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`
          )),

        db.select({ count: count() }).from(conversions)
          .where(and(
            gte(conversions.createdAt, startDate),
            inArray(conversions.utmSource, utmSources)
          )),

        db.select({
          total: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
        }).from(orders)
          .where(and(
            gte(orders.createdAt, startDate),
            inArray(orders.utmSource, utmSources),
            sql`${orders.status} IN ('completed', 'processing')`
          )),

        db.select({
          avg: sql<number>`COALESCE(AVG(NULLIF(${pageViews.duration}, 0)), 0)`,
        }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`
          )),

        db.select({
          sessionId: pageViews.sessionId,
          pageCount: count(),
        }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`
          ))
          .groupBy(pageViews.sessionId),
      ]);

      const totalSessions = Number(sessionData[0]?.total ?? 0);
      const uniqueVisitors = Number(sessionData[0]?.unique ?? 0);
      const totalPvs = Number(pvData[0]?.count ?? 0);
      const totalConvs = Number(convData[0]?.count ?? 0);
      const totalRevenue = Number(revenueData[0]?.total ?? 0);
      const avgTime = Math.round(Number(avgDuration[0]?.avg ?? 0));

      const pagesPerSession = totalSessions > 0
        ? Math.round((totalPvs / totalSessions) * 10) / 10
        : 0;

      const bounceSessions = sessionPageCounts.filter(s => Number(s.pageCount) === 1).length;
      const bounceRate = totalSessions > 0
        ? Math.round((bounceSessions / totalSessions) * 10000) / 100
        : 0;

      const conversionRate = uniqueVisitors > 0
        ? Math.round((totalConvs / uniqueVisitors) * 10000) / 100
        : 0;

      res.json({
        visitors: totalSessions,
        uniqueVisitors,
        pageViews: totalPvs,
        conversions: totalConvs,
        conversionRate,
        revenue: totalRevenue,
        pagesPerSession,
        avgTimeOnPage: avgTime,
        bounceRate,
      });
    } catch (error) {
      console.error("[Partner] Overview error:", error);
      res.status(500).json({ error: "Kunne ikke hente oversikt" });
    }
  });

  app.get("/api/partner/daily-trends", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) return res.json([]);

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const [sessByDate, convByDate] = await Promise.all([
        db.select({
          date: sql<string>`DATE(${sessions.firstSeen})`,
          count: count(),
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            inArray(sessions.utmSource, utmSources)
          ))
          .groupBy(sql`DATE(${sessions.firstSeen})`)
          .orderBy(sql`DATE(${sessions.firstSeen})`),

        db.select({
          date: sql<string>`DATE(${conversions.createdAt})`,
          count: count(),
        }).from(conversions)
          .where(and(
            gte(conversions.createdAt, startDate),
            inArray(conversions.utmSource, utmSources)
          ))
          .groupBy(sql`DATE(${conversions.createdAt})`)
          .orderBy(sql`DATE(${conversions.createdAt})`),
      ]);

      const dateMap = new Map<string, { date: string; sessions: number; conversions: number }>();
      for (const row of sessByDate) {
        const d = String(row.date);
        dateMap.set(d, { date: d, sessions: Number(row.count), conversions: 0 });
      }
      for (const row of convByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, sessions: 0, conversions: 0 });
        dateMap.get(d)!.conversions = Number(row.count);
      }

      const result = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      res.json(result);
    } catch (error) {
      console.error("[Partner] Daily trends error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  app.get("/api/partner/funnel", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) {
        return res.json({ landing: 0, productView: 0, checkoutStart: 0, checkoutComplete: 0 });
      }

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const funnelData = await db.select({
        step: funnelEvents.step,
        cnt: count(),
      }).from(funnelEvents)
        .where(and(
          gte(funnelEvents.createdAt, startDate),
          inArray(funnelEvents.utmSource, utmSources)
        ))
        .groupBy(funnelEvents.step);

      const gc = (step: string) => Number(funnelData.find(r => r.step === step)?.cnt || 0);

      res.json({
        landing: gc("landing"),
        productView: gc("product_view"),
        checkoutStart: gc("checkout_start"),
        checkoutComplete: gc("checkout_complete"),
      });
    } catch (error) {
      console.error("[Partner] Funnel error:", error);
      res.status(500).json({ error: "Kunne ikke hente traktdata" });
    }
  });

  app.get("/api/partner/top-pages", requirePartnerAuth, async (req, res) => {
    try {
      const utmSources = req.session.partnerUtmSources || [];
      if (utmSources.length === 0) return res.json({ landing: [], content: [] });

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const [landingPages, contentPages] = await Promise.all([
        db.select({
          page: sessions.landingPage,
          count: count(),
        }).from(sessions)
          .where(and(
            gte(sessions.firstSeen, startDate),
            inArray(sessions.utmSource, utmSources),
            sql`${sessions.landingPage} IS NOT NULL`
          ))
          .groupBy(sessions.landingPage)
          .orderBy(desc(count()))
          .limit(10),

        db.select({
          url: pageViews.url,
          views: count(),
        }).from(pageViews)
          .where(and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.sessionId} IN (SELECT id FROM sessions WHERE utm_source = ANY(${utmSources}) AND first_seen >= ${startDate})`,
            sql`${pageViews.url} NOT LIKE '/admin%'`
          ))
          .groupBy(pageViews.url)
          .orderBy(desc(count()))
          .limit(10),
      ]);

      res.json({
        landing: landingPages.map(p => ({ page: p.page, count: Number(p.count) })),
        content: contentPages.map(p => ({ url: p.url, views: Number(p.views) })),
      });
    } catch (error) {
      console.error("[Partner] Top pages error:", error);
      res.status(500).json({ error: "Kunne ikke hente toppsider" });
    }
  });

  app.get("/api/partner/campaigns", requirePartnerAuth, async (req, res) => {
    try {
      const partnerId = req.session.partnerId!;
      const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
      if (!partner) return res.status(404).json({ error: "Partner ikke funnet" });

      const utmSources = partner.utmSources || [];
      const campaignIds = partner.campaignIds || [];

      if (utmSources.length === 0 && campaignIds.length === 0) {
        return res.json({ adCampaigns: [], utmCampaigns: [] });
      }

      const days = clampDays(req.query.days as string, 30);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      let campaignList: (typeof adCampaigns.$inferSelect)[] = [];
      if (campaignIds.length > 0) {
        campaignList = await db.select().from(adCampaigns)
          .where(inArray(adCampaigns.id, campaignIds))
          .orderBy(desc(adCampaigns.createdAt));
      }

      const ordersBySource = utmSources.length > 0 ? await db.select({
        utmSource: orders.utmSource,
        utmCampaign: orders.utmCampaign,
        orderCount: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders)
        .where(and(
          gte(orders.createdAt, startDate),
          inArray(orders.utmSource, utmSources),
        ))
        .groupBy(orders.utmSource, orders.utmCampaign) : [];

      const sessionsBySource = utmSources.length > 0 ? await db.select({
        utmSource: sessions.utmSource,
        utmCampaign: sessions.utmCampaign,
        sessionCount: count(),
      }).from(sessions)
        .where(and(
          gte(sessions.firstSeen, startDate),
          inArray(sessions.utmSource, utmSources),
        ))
        .groupBy(sessions.utmSource, sessions.utmCampaign) : [];

      const campaignResult = campaignList.map(c => ({
        id: c.id,
        name: c.name,
        platform: c.platform,
        status: c.status,
      }));

      const utmCampaigns = new Map<string, {
        campaign: string; source: string; sessions: number; orders: number; revenue: number;
      }>();

      for (const s of sessionsBySource) {
        const key = `${s.utmSource}__${s.utmCampaign || "direct"}`;
        if (!utmCampaigns.has(key)) {
          utmCampaigns.set(key, {
            campaign: s.utmCampaign || "Direkte",
            source: s.utmSource || "",
            sessions: 0, orders: 0, revenue: 0,
          });
        }
        utmCampaigns.get(key)!.sessions += Number(s.sessionCount);
      }

      for (const o of ordersBySource) {
        const key = `${o.utmSource}__${o.utmCampaign || "direct"}`;
        if (!utmCampaigns.has(key)) {
          utmCampaigns.set(key, {
            campaign: o.utmCampaign || "Direkte",
            source: o.utmSource || "",
            sessions: 0, orders: 0, revenue: 0,
          });
        }
        const entry = utmCampaigns.get(key)!;
        entry.orders += Number(o.orderCount);
        entry.revenue += Number(o.revenue);
      }

      res.json({
        adCampaigns: campaignResult,
        utmCampaigns: Array.from(utmCampaigns.values()),
      });
    } catch (error) {
      console.error("[Partner] Campaigns error:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  // === Admin endpoints for managing partners ===
  app.get("/api/admin/partners", requireAdmin, async (_req, res) => {
    try {
      const allPartners = await db.select({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        isActive: partners.isActive,
        createdAt: partners.createdAt,
      }).from(partners).orderBy(desc(partners.createdAt));
      res.json(allPartners);
    } catch (error) {
      console.error("[Partner] List error:", error);
      res.status(500).json({ error: "Kunne ikke hente partnere" });
    }
  });

  app.post("/api/admin/partners", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1, "Navn er påkrevd"),
        email: z.string().email("Ugyldig e-post"),
        password: z.string().min(6, "Passord må være minst 6 tegn"),
        utmSources: z.array(z.string()).default([]),
        campaignIds: z.array(z.string()).default([]),
        campaignAccess: z.array(z.object({
          campaignId: z.string(),
          accessLevel: z.enum(["read", "write"]),
        })).default([]),
        isActive: z.boolean().default(true),
      });
      const parsed = schema.parse(req.body);
      const passwordHash = await bcrypt.hash(parsed.password, 12);

      const [created] = await db.insert(partners).values({
        name: parsed.name,
        email: parsed.email.toLowerCase().trim(),
        passwordHash,
        utmSources: parsed.utmSources,
        campaignIds: parsed.campaignIds,
        campaignAccess: parsed.campaignAccess,
        isActive: parsed.isActive,
      }).returning({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        isActive: partners.isActive,
        createdAt: partners.createdAt,
      });

      res.status(201).json(created);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      if (error?.code === "23505") {
        return res.status(400).json({ error: "En partner med denne e-posten finnes allerede" });
      }
      console.error("[Partner] Create error:", error);
      res.status(500).json({ error: "Kunne ikke opprette partner" });
    }
  });

  app.put("/api/admin/partners/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        name: z.string().min(1).optional(),
        email: z.string().email().optional(),
        password: z.string().min(6).optional(),
        utmSources: z.array(z.string()).optional(),
        campaignIds: z.array(z.string()).optional(),
        campaignAccess: z.array(z.object({
          campaignId: z.string(),
          accessLevel: z.enum(["read", "write"]),
        })).optional(),
        isActive: z.boolean().optional(),
      });
      const parsed = schema.parse(req.body);

      const updateData: Record<string, any> = {};
      if (parsed.name !== undefined) updateData.name = parsed.name;
      if (parsed.email !== undefined) updateData.email = parsed.email.toLowerCase().trim();
      if (parsed.utmSources !== undefined) updateData.utmSources = parsed.utmSources;
      if (parsed.campaignIds !== undefined) updateData.campaignIds = parsed.campaignIds;
      if (parsed.campaignAccess !== undefined) updateData.campaignAccess = parsed.campaignAccess;
      if (parsed.isActive !== undefined) updateData.isActive = parsed.isActive;
      if (parsed.password) {
        updateData.passwordHash = await bcrypt.hash(parsed.password, 12);
      }

      const [updated] = await db.update(partners).set(updateData).where(eq(partners.id, id)).returning({
        id: partners.id,
        name: partners.name,
        email: partners.email,
        utmSources: partners.utmSources,
        campaignIds: partners.campaignIds,
        campaignAccess: partners.campaignAccess,
        isActive: partners.isActive,
        createdAt: partners.createdAt,
      });

      if (!updated) return res.status(404).json({ error: "Partner ikke funnet" });
      res.json(updated);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Ugyldig data" });
      }
      console.error("[Partner] Update error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere partner" });
    }
  });

  app.delete("/api/admin/partners/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await db.delete(partners).where(eq(partners.id, id));
      res.json({ success: true });
    } catch (error) {
      console.error("[Partner] Delete error:", error);
      res.status(500).json({ error: "Kunne ikke slette partner" });
    }
  });
}
