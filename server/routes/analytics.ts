import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt, parseDateRange } from "./shared";
import { db } from "../db";
import { pageViews, sessions, conversions, orders, funnelEvents, productEconomics } from "@shared/schema";
import { eq, gte, and, sql, desc, count, lte, inArray } from "drizzle-orm";
import { generateOrdersCSV, generateAnalyticsCSV, generateDashboardHTML, generateReportPDF } from "../export";
import { dashboardSettings } from "@shared/schema";
import { z } from "zod";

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

      const getPeriodStats = async (periodStart: Date, periodEnd: Date) => {
        const [revenueResult, ordersResult, visitorsResult, pageViewsResult, conversionsResult] = await Promise.all([
          db
            .select({
              total: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
              completedCount: count(),
            })
            .from(orders)
            .where(and(
              gte(orders.createdAt, periodStart),
              sql`${orders.createdAt} <= ${periodEnd}`,
              sql`${orders.status} NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')`
            )),
          db
            .select({ count: count() })
            .from(orders)
            .where(and(
              gte(orders.createdAt, periodStart),
              sql`${orders.createdAt} <= ${periodEnd}`
            )),
          db
            .select({
              count: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
            })
            .from(pageViews)
            .where(and(
              gte(pageViews.createdAt, periodStart),
              sql`${pageViews.createdAt} <= ${periodEnd}`
            )),
          db
            .select({ count: count() })
            .from(pageViews)
            .where(and(
              gte(pageViews.createdAt, periodStart),
              sql`${pageViews.createdAt} <= ${periodEnd}`
            )),
          db
            .select({ count: count() })
            .from(conversions)
            .where(and(
              gte(conversions.createdAt, periodStart),
              sql`${conversions.createdAt} <= ${periodEnd}`
            )),
        ]);

        const revenue = Number(revenueResult[0]?.total ?? 0);
        const completedOrders = Number(revenueResult[0]?.completedCount ?? 0);
        const ordersCount = Number(ordersResult[0]?.count ?? 0);
        const visitors = Number(visitorsResult[0]?.count ?? 0);
        const pvCount = Number(pageViewsResult[0]?.count ?? 0);
        const convsCount = Number(conversionsResult[0]?.count ?? 0);
        const conversionRate = visitors > 0 ? Math.round((convsCount / visitors) * 10000) / 100 : 0;
        const avgOrderValue = completedOrders > 0 ? Math.round(revenue / completedOrders) : 0;

        return {
          revenue,
          orders: ordersCount,
          visitors,
          pageViews: pvCount,
          conversionRate,
          avgOrderValue,
        };
      }

      const [current, previous] = await Promise.all([
        getPeriodStats(startDate, endDate),
        getPeriodStats(prevStartDate, prevEndDate),
      ]);

      res.json({ current, previous });
    } catch (error) {
      console.error("Comparison stats error:", error);
      res.status(500).json({ error: "Could not get comparison stats" });
    }
  });

  // Export endpoints (admin only)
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

  // Order Stats (admin only)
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

  // Daily Trends (admin only)
  app.get("/api/analytics/daily-trends", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pvByDate = await db
        .select({
          date: sql<string>`DATE(${pageViews.createdAt})`,
          count: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate))
        .groupBy(sql`DATE(${pageViews.createdAt})`)
        .orderBy(sql`DATE(${pageViews.createdAt})`);

      const sessByDate = await db
        .select({
          date: sql<string>`DATE(${sessions.firstSeen})`,
          count: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`DATE(${sessions.firstSeen})`)
        .orderBy(sql`DATE(${sessions.firstSeen})`);

      const convByDate = await db
        .select({
          date: sql<string>`DATE(${conversions.createdAt})`,
          count: count(),
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`DATE(${conversions.createdAt})`)
        .orderBy(sql`DATE(${conversions.createdAt})`);

      const dateMap = new Map<string, { date: string; pageViews: number; sessions: number; conversions: number }>();

      for (const row of pvByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
        dateMap.get(d)!.pageViews = Number(row.count);
      }
      for (const row of sessByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
        dateMap.get(d)!.sessions = Number(row.count);
      }
      for (const row of convByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
        dateMap.get(d)!.conversions = Number(row.count);
      }

      const result = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      res.json(result);
    } catch (error) {
      console.error("Daily trends error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  // Pages by Conversion Rate (admin only)
  app.get("/api/analytics/pages-by-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pagesData = await db
        .select({
          url: pageViews.url,
          views: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate))
        .groupBy(pageViews.url)
        .orderBy(desc(count()));

      const conversionsByVisitor = await db
        .select({
          visitorId: conversions.visitorId,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate));

      const convertedVisitors = new Set(conversionsByVisitor.map(c => c.visitorId));

      const pageViewsWithVisitors = await db
        .select({
          url: pageViews.url,
          visitorId: pageViews.visitorId,
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate));

      const pageConversions = new Map<string, Set<string>>();
      for (const pv of pageViewsWithVisitors) {
        if (convertedVisitors.has(pv.visitorId)) {
          if (!pageConversions.has(pv.url)) pageConversions.set(pv.url, new Set());
          pageConversions.get(pv.url)!.add(pv.visitorId);
        }
      }

      const result = pagesData.map(p => {
        const convCount = pageConversions.get(p.url)?.size || 0;
        const views = Number(p.views);
        return {
          url: p.url,
          views,
          conversions: convCount,
          conversionRate: views > 0 ? Math.round((convCount / views) * 10000) / 100 : 0,
        };
      }).sort((a, b) => b.conversionRate - a.conversionRate);

      res.json(result);
    } catch (error) {
      console.error("Pages by conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente sider etter konvertering" });
    }
  });

  // Sources by Conversion Rate (admin only)
  app.get("/api/analytics/sources-by-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const sourcesData = await db
        .select({
          source: sql<string>`COALESCE(${sessions.utmSource}, 'direct')`,
          sessionCount: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(${sessions.utmSource}, 'direct')`)
        .orderBy(desc(count()));

      const conversionData = await db
        .select({
          source: sql<string>`COALESCE(${conversions.utmSource}, 'direct')`,
          conversionCount: count(),
          revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`COALESCE(${conversions.utmSource}, 'direct')`);

      const convMap = new Map(conversionData.map(c => [c.source, { count: Number(c.conversionCount), revenue: Number(c.revenue) }]));

      const result = sourcesData.map(s => {
        const conv = convMap.get(s.source) || { count: 0, revenue: 0 };
        const sessCount = Number(s.sessionCount);
        return {
          source: s.source,
          sessions: sessCount,
          conversions: conv.count,
          conversionRate: sessCount > 0 ? Math.round((conv.count / sessCount) * 10000) / 100 : 0,
          revenue: conv.revenue,
        };
      }).sort((a, b) => b.conversionRate - a.conversionRate);

      res.json(result);
    } catch (error) {
      console.error("Sources by conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente kilder etter konvertering" });
    }
  });

  app.get("/api/analytics/purchase-journeys", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const purchaseConversions = await db
        .select({
          sessionId: conversions.sessionId,
          visitorId: conversions.visitorId,
          value: conversions.value,
          conversionTime: conversions.createdAt,
        })
        .from(conversions)
        .where(and(
          gte(conversions.createdAt, startDate),
          sql`${conversions.value} > 0`
        ));

      const journeys: Array<{
        visitorId: string;
        sessionId: string | null;
        value: number;
        pages: string[];
        pageCount: number;
        source: string;
        landingPage: string;
        timeToConvert: number | null;
        lastPageBeforeCheckout: string | null;
      }> = [];

      const validConversions = purchaseConversions.filter(c => c.visitorId);
      const uniqueVisitorIds = Array.from(new Set(validConversions.map(c => c.visitorId!)));
      const uniqueSessionIds = Array.from(new Set(validConversions.map(c => c.sessionId).filter(Boolean))) as string[];

      const [allPageViews, allSessions] = await Promise.all([
        uniqueVisitorIds.length > 0
          ? db
              .select({ visitorId: pageViews.visitorId, url: pageViews.url, createdAt: pageViews.createdAt })
              .from(pageViews)
              .where(inArray(pageViews.visitorId, uniqueVisitorIds))
              .orderBy(pageViews.createdAt)
          : Promise.resolve([]),
        uniqueSessionIds.length > 0
          ? db
              .select({ id: sessions.id, utmSource: sessions.utmSource, referrer: sessions.referrer, landingPage: sessions.landingPage, firstSeen: sessions.firstSeen })
              .from(sessions)
              .where(inArray(sessions.id, uniqueSessionIds))
          : Promise.resolve([]),
      ]);

      const pvsByVisitor = new Map<string, Array<{ url: string; createdAt: Date | null }>>();
      for (const pv of allPageViews) {
        if (!pv.visitorId) continue;
        if (!pvsByVisitor.has(pv.visitorId)) pvsByVisitor.set(pv.visitorId, []);
        pvsByVisitor.get(pv.visitorId)!.push({ url: pv.url, createdAt: pv.createdAt });
      }

      const sessionsById = new Map(allSessions.map(s => [s.id, s]));

      for (const conv of validConversions) {
        const vid = conv.visitorId!;

        const visitorPvs = pvsByVisitor.get(vid) || [];
        const pvs = visitorPvs.filter(p => !p.createdAt || !conv.conversionTime || new Date(p.createdAt) <= new Date(conv.conversionTime));

        const session = conv.sessionId ? sessionsById.get(conv.sessionId) : undefined;
        const pages = pvs.map(p => p.url);
        const dedupedPages = pages.filter((p, i) => i === 0 || p !== pages[i - 1]);

        const checkoutIdx = dedupedPages.lastIndexOf("/bestill");
        const lastBeforeCheckout = checkoutIdx > 0 ? dedupedPages[checkoutIdx - 1] : null;

        let timeToConvert: number | null = null;
        if (session?.firstSeen && conv.conversionTime) {
          timeToConvert = Math.round((new Date(conv.conversionTime).getTime() - new Date(session.firstSeen).getTime()) / 1000);
        }

        journeys.push({
          visitorId: vid,
          sessionId: conv.sessionId,
          value: Number(conv.value) || 0,
          pages: dedupedPages,
          pageCount: dedupedPages.length,
          source: session?.utmSource || (session?.referrer ? "referral" : "direct"),
          landingPage: session?.landingPage || dedupedPages[0] || "/",
          timeToConvert,
          lastPageBeforeCheckout: lastBeforeCheckout,
        });
      }

      const allPagesBeforeCheckout = journeys
        .map(j => j.lastPageBeforeCheckout)
        .filter(Boolean) as string[];
      const persuasionPages = allPagesBeforeCheckout.reduce((acc, p) => {
        acc[p] = (acc[p] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

      const avgPagesBeforePurchase = journeys.length > 0
        ? Math.round((journeys.reduce((s, j) => s + j.pageCount, 0) / journeys.length) * 10) / 10
        : 0;

      const avgTimeToConvert = journeys.filter(j => j.timeToConvert !== null).length > 0
        ? Math.round(journeys.filter(j => j.timeToConvert !== null).reduce((s, j) => s + (j.timeToConvert || 0), 0) / journeys.filter(j => j.timeToConvert !== null).length)
        : null;

      res.json({
        journeys,
        summary: {
          totalPurchases: journeys.length,
          avgPagesBeforePurchase,
          avgTimeToConvert,
          persuasionPages: Object.entries(persuasionPages)
            .sort((a, b) => b[1] - a[1])
            .map(([page, count]) => ({ page, count })),
        },
      });
    } catch (error) {
      console.error("Purchase journeys error:", error);
      res.status(500).json({ error: "Kunne ikke hente kjøpsbaner" });
    }
  });

  app.get("/api/analytics/page-performance", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pagesData = await db
        .select({
          url: pageViews.url,
          totalViews: count(),
          uniqueSessions: sql<number>`COUNT(DISTINCT ${pageViews.sessionId})`,
          uniqueVisitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
          avgDuration: sql<number>`COALESCE(AVG(NULLIF(${pageViews.duration}, 0)), 0)`,
        })
        .from(pageViews)
        .where(and(
          gte(pageViews.createdAt, startDate),
          sql`${pageViews.url} NOT LIKE '/admin%'`
        ))
        .groupBy(pageViews.url)
        .orderBy(desc(count()));

      const sessionPageCounts = await db
        .select({
          sessionId: pageViews.sessionId,
          pageCount: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate))
        .groupBy(pageViews.sessionId);

      const bounceSessions = new Set(
        sessionPageCounts.filter(s => Number(s.pageCount) === 1).map(s => s.sessionId)
      );
      const totalSessions = sessionPageCounts.length;
      const bounceRate = totalSessions > 0
        ? Math.round((bounceSessions.size / totalSessions) * 10000) / 100
        : 0;

      const avgPagesPerSession = totalSessions > 0
        ? Math.round((sessionPageCounts.reduce((s, c) => s + Number(c.pageCount), 0) / totalSessions) * 10) / 10
        : 0;

      const exitToCheckout = await db
        .select({
          url: sql<string>`pv1.url`,
          exitCount: count(),
        })
        .from(sql`page_views pv1`)
        .where(sql`pv1.created_at >= ${startDate}
          AND EXISTS (
            SELECT 1 FROM page_views pv2
            WHERE pv2.session_id = pv1.session_id
            AND pv2.url = '/bestill'
            AND pv2.created_at > pv1.created_at
            AND NOT EXISTS (
              SELECT 1 FROM page_views pv3
              WHERE pv3.session_id = pv1.session_id
              AND pv3.created_at > pv1.created_at
              AND pv3.created_at < pv2.created_at
              AND pv3.url != pv1.url
            )
          )
          AND pv1.url != '/bestill'
          AND pv1.url NOT LIKE '/admin%'`)
        .groupBy(sql`pv1.url`)
        .orderBy(desc(count()));

      res.json({
        pages: pagesData.map(p => ({
          url: p.url,
          totalViews: Number(p.totalViews),
          uniqueSessions: Number(p.uniqueSessions),
          uniqueVisitors: Number(p.uniqueVisitors),
          avgDuration: Math.round(Number(p.avgDuration)),
        })),
        siteMetrics: {
          bounceRate,
          avgPagesPerSession,
          totalSessions,
        },
        exitToCheckout: exitToCheckout.map(e => ({
          page: String(e.url),
          count: Number(e.exitCount),
        })),
      });
    } catch (error) {
      console.error("Page performance error:", error);
      res.status(500).json({ error: "Kunne ikke hente sideytelse" });
    }
  });

  app.get("/api/analytics/source-attribution", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const sourceSessionData = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${sessions.utmSource}, ''), 
            CASE WHEN ${sessions.referrer} IS NOT NULL AND ${sessions.referrer} != '' THEN 'referral' ELSE 'direct' END)`,
          medium: sql<string>`COALESCE(NULLIF(${sessions.utmMedium}, ''), 'none')`,
          sessionCount: count(),
          uniqueVisitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(
          sql`COALESCE(NULLIF(${sessions.utmSource}, ''), 
            CASE WHEN ${sessions.referrer} IS NOT NULL AND ${sessions.referrer} != '' THEN 'referral' ELSE 'direct' END)`,
          sql`COALESCE(NULLIF(${sessions.utmMedium}, ''), 'none')`
        )
        .orderBy(desc(count()));

      const ordersBySource = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(o.utm_source, ''), 
            CASE WHEN o.referrer IS NOT NULL AND o.referrer != '' THEN 'referral' ELSE 'direct' END)`,
          orderCount: count(),
          totalRevenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
          avgOrderValue: sql<number>`COALESCE(AVG(o.order_value), 0)`,
        })
        .from(sql`orders o`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`COALESCE(NULLIF(o.utm_source, ''), 
            CASE WHEN o.referrer IS NOT NULL AND o.referrer != '' THEN 'referral' ELSE 'direct' END)`);

      const settingsRow = await db.select().from(dashboardSettings).where(eq(dashboardSettings.key, "conversion_events")).limit(1);
      const conversionSteps: string[] = settingsRow.length > 0 ? (settingsRow[0].value as string[]) : ["checkout_start", "checkout_complete"];

      const funnelBySource = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${funnelEvents.utmSource}, ''), 'direct')`,
          step: funnelEvents.step,
          stepCount: count(),
        })
        .from(funnelEvents)
        .where(and(
          gte(funnelEvents.createdAt, startDate),
          inArray(funnelEvents.step, conversionSteps)
        ))
        .groupBy(sql`COALESCE(NULLIF(${funnelEvents.utmSource}, ''), 'direct')`, funnelEvents.step);

      const conversionsBySource = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`,
          convCount: count(),
          revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`);

      const funnelBreakdownMap = new Map<string, Record<string, number>>();
      for (const row of funnelBySource) {
        const src = String(row.source);
        if (!funnelBreakdownMap.has(src)) funnelBreakdownMap.set(src, {});
        funnelBreakdownMap.get(src)![String(row.step)] = Number(row.stepCount);
      }

      const orderMap = new Map(ordersBySource.map(o => [String(o.source), {
        orders: Number(o.orderCount),
        revenue: Number(o.totalRevenue),
        avgOrderValue: Math.round(Number(o.avgOrderValue)),
      }]));

      const convMap = new Map(conversionsBySource.map(c => [String(c.source), {
        conversions: Number(c.convCount),
        convRevenue: Number(c.revenue),
      }]));

      const deviceBreakdown = await db
        .select({
          device: sql<string>`COALESCE(NULLIF(${sessions.device}, ''), 'unknown')`,
          sessionCount: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(NULLIF(${sessions.device}, ''), 'unknown')`)
        .orderBy(desc(count()));

      const browserBreakdown = await db
        .select({
          browser: sql<string>`COALESCE(NULLIF(${sessions.browser}, ''), 'unknown')`,
          sessionCount: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(NULLIF(${sessions.browser}, ''), 'unknown')`)
        .orderBy(desc(count()));

      const result = sourceSessionData.map(s => {
        const src = String(s.source);
        const ord = orderMap.get(src) || { orders: 0, revenue: 0, avgOrderValue: 0 };
        const conv = convMap.get(src) || { conversions: 0, convRevenue: 0 };
        const sessCount = Number(s.sessionCount);
        const funnelTotal = funnelBreakdownMap.get(src) || {};
        const funnelConvCount = Object.values(funnelTotal).reduce((a, b) => a + b, 0);
        const totalConv = conv.conversions + funnelConvCount;
        return {
          source: src,
          medium: String(s.medium),
          sessions: sessCount,
          uniqueVisitors: Number(s.uniqueVisitors),
          conversions: totalConv,
          conversionRate: sessCount > 0 ? Math.round((totalConv / sessCount) * 10000) / 100 : 0,
          orders: ord.orders,
          revenue: ord.revenue,
          avgOrderValue: ord.avgOrderValue,
          conversionBreakdown: {
            ...funnelTotal,
            ...(conv.conversions > 0 ? { purchase: conv.conversions } : {}),
          },
        };
      });

      res.json({
        sources: result,
        deviceBreakdown: deviceBreakdown.map(d => ({ device: String(d.device), sessions: Number(d.sessionCount) })),
        browserBreakdown: browserBreakdown.map(b => ({ browser: String(b.browser), sessions: Number(b.sessionCount) })),
      });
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
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const cohortData = await db
        .select({
          cohortWeek: sql<string>`TO_CHAR(DATE_TRUNC('week', ${sessions.firstSeen}), 'YYYY-MM-DD')`,
          source: sql<string>`COALESCE(NULLIF(${sessions.utmSource}, ''), 'direct')`,
          totalSessions: count(),
          uniqueVisitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`DATE_TRUNC('week', ${sessions.firstSeen})`, sql`COALESCE(NULLIF(${sessions.utmSource}, ''), 'direct')`)
        .orderBy(sql`DATE_TRUNC('week', ${sessions.firstSeen})`);

      const orderCohorts = await db
        .select({
          cohortWeek: sql<string>`TO_CHAR(DATE_TRUNC('week', s.first_seen), 'YYYY-MM-DD')`,
          source: sql<string>`COALESCE(NULLIF(s.utm_source, ''), 'direct')`,
          orderCount: count(),
          revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
        })
        .from(sql`orders o JOIN sessions s ON o.session_id = s.id`)
        .where(sql`s.first_seen >= ${startDate}`)
        .groupBy(sql`DATE_TRUNC('week', s.first_seen)`, sql`COALESCE(NULLIF(s.utm_source, ''), 'direct')`)
        .orderBy(sql`DATE_TRUNC('week', s.first_seen)`);

      const orderMap = new Map<string, { orders: number; revenue: number }>();
      for (const o of orderCohorts) {
        orderMap.set(`${o.cohortWeek}_${o.source}`, { orders: Number(o.orderCount), revenue: Number(o.revenue) });
      }

      const cohorts = cohortData.map(c => {
        const key = `${c.cohortWeek}_${c.source}`;
        const ord = orderMap.get(key) || { orders: 0, revenue: 0 };
        const visitors = Number(c.uniqueVisitors);
        return {
          week: c.cohortWeek,
          source: c.source,
          sessions: Number(c.totalSessions),
          visitors,
          orders: ord.orders,
          revenue: ord.revenue,
          conversionRate: visitors > 0 ? Math.round((ord.orders / visitors) * 10000) / 100 : 0,
        };
      });

      res.json({ cohorts });
    } catch (error) {
      console.error("Cohort analysis error:", error);
      res.status(500).json({ error: "Kunne ikke hente kohorteanalyse" });
    }
  });

  app.get("/api/analytics/geo", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const geoData = await db
        .select({
          country: sql<string>`COALESCE(vp.ip_country, 'Ukjent')`,
          city: sql<string>`COALESCE(vp.ip_city, 'Ukjent')`,
          region: sql<string>`COALESCE(vp.ip_region, 'Ukjent')`,
          visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
          sessions: count(),
        })
        .from(sql`visitor_profiles vp`)
        .where(sql`vp.created_at >= ${startDate}`)
        .groupBy(sql`vp.ip_country`, sql`vp.ip_city`, sql`vp.ip_region`)
        .orderBy(desc(count()));

      const orderGeo = await db
        .select({
          city: sql<string>`COALESCE(o.city, 'Ukjent')`,
          orderCount: count(),
          revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
        })
        .from(sql`orders o`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`o.city`)
        .orderBy(desc(count()));

      res.json({
        regions: geoData.map(g => ({
          country: g.country,
          city: g.city,
          region: g.region,
          visitors: Number(g.visitors),
          sessions: Number(g.sessions),
        })),
        ordersByCity: orderGeo.map(o => ({
          city: o.city,
          orders: Number(o.orderCount),
          revenue: Number(o.revenue),
        })),
      });
    } catch (error) {
      console.error("Geo analytics error:", error);
      res.status(500).json({ error: "Kunne ikke hente geografisk data" });
    }
  });

  app.get("/api/analytics/attribution", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const firstTouch = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(first_session.utm_source, ''), 'direct')`,
          orderCount: count(),
          revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
        })
        .from(sql`orders o
          JOIN LATERAL (
            SELECT s.utm_source FROM sessions s
            WHERE s.visitor_id = o.visitor_id
            ORDER BY s.first_seen ASC LIMIT 1
          ) first_session ON TRUE`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`COALESCE(NULLIF(first_session.utm_source, ''), 'direct')`);

      const lastTouch = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(last_session.utm_source, ''), 'direct')`,
          orderCount: count(),
          revenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
        })
        .from(sql`orders o
          JOIN LATERAL (
            SELECT s.utm_source FROM sessions s
            WHERE s.visitor_id = o.visitor_id AND s.first_seen <= o.created_at
            ORDER BY s.first_seen DESC LIMIT 1
          ) last_session ON TRUE`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`COALESCE(NULLIF(last_session.utm_source, ''), 'direct')`);

      const timeToConvertByChannel = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(s.utm_source, ''), 'direct')`,
          avgTimeMs: sql<number>`AVG(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)) * 1000)`,
          minTimeMs: sql<number>`MIN(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)) * 1000)`,
          maxTimeMs: sql<number>`MAX(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)) * 1000)`,
          orderCount: count(),
        })
        .from(sql`orders o JOIN sessions s ON o.session_id = s.id`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`COALESCE(NULLIF(s.utm_source, ''), 'direct')`);

      const returnRateByChannel = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${sessions.utmSource}, ''), 'direct')`,
          totalVisitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
          returningVisitors: sql<number>`COUNT(DISTINCT CASE WHEN visitor_counts.cnt > 1 THEN ${sessions.visitorId} END)`,
        })
        .from(sql`sessions
          JOIN (SELECT visitor_id, COUNT(*) as cnt FROM sessions WHERE first_seen >= ${startDate} GROUP BY visitor_id) visitor_counts
          ON sessions.visitor_id = visitor_counts.visitor_id`)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(NULLIF(${sessions.utmSource}, ''), 'direct')`);

      res.json({
        firstTouch: firstTouch.map(f => ({ source: f.source, orders: Number(f.orderCount), revenue: Number(f.revenue) })),
        lastTouch: lastTouch.map(l => ({ source: l.source, orders: Number(l.orderCount), revenue: Number(l.revenue) })),
        timeToConvert: timeToConvertByChannel.map(t => ({
          source: t.source,
          avgTimeMs: Number(t.avgTimeMs),
          minTimeMs: Number(t.minTimeMs),
          maxTimeMs: Number(t.maxTimeMs),
          orders: Number(t.orderCount),
        })),
        returnRate: returnRateByChannel.map(r => ({
          source: r.source,
          totalVisitors: Number(r.totalVisitors),
          returningVisitors: Number(r.returningVisitors),
          returnRate: Number(r.totalVisitors) > 0 ? Math.round((Number(r.returningVisitors) / Number(r.totalVisitors)) * 10000) / 100 : 0,
        })),
      });
    } catch (error) {
      console.error("Attribution analysis error:", error);
      res.status(500).json({ error: "Kunne ikke hente attribusjonsdata" });
    }
  });

  app.get("/api/analytics/behavior", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const timeOnPage = await db
        .select({
          page: sql<string>`COALESCE(pv.url, '/')`,
          avgDuration: sql<number>`AVG(pv.duration)`,
          totalViews: count(),
          converterAvgDuration: sql<number>`AVG(CASE WHEN o.id IS NOT NULL THEN pv.duration END)`,
          nonConverterAvgDuration: sql<number>`AVG(CASE WHEN o.id IS NULL THEN pv.duration END)`,
        })
        .from(sql`page_views pv LEFT JOIN orders o ON pv.visitor_id = o.visitor_id`)
        .where(sql`pv.created_at >= ${startDate}`)
        .groupBy(sql`pv.url`)
        .orderBy(desc(count()));

      const scrollDepth = await db
        .select({
          page: sql<string>`COALESCE(t.page, '/')`,
          avgScrollDepth: sql<number>`COALESCE(AVG(t.scroll_depth_max), 0)`,
          totalEvents: count(),
        })
        .from(sql`touchpoints t`)
        .where(sql`t.created_at >= ${startDate} AND t.scroll_depth_max IS NOT NULL`)
        .groupBy(sql`t.page`)
        .orderBy(desc(sql`AVG(t.scroll_depth_max)`));

      const ctaClicks = await db
        .select({
          ctaId: sql<string>`'cta'`,
          page: sql<string>`COALESCE(t.page, '/')`,
          clicks: sql<number>`COALESCE(SUM(t.cta_click_count), 0)`,
        })
        .from(sql`touchpoints t`)
        .where(sql`t.created_at >= ${startDate} AND t.cta_click_count > 0`)
        .groupBy(sql`t.page`)
        .orderBy(desc(sql`SUM(t.cta_click_count)`));

      res.json({
        timeOnPage: timeOnPage.slice(0, 20).map(t => ({
          page: t.page,
          avgDuration: Number(t.avgDuration) || 0,
          views: Number(t.totalViews),
          converterAvg: Number(t.converterAvgDuration) || 0,
          nonConverterAvg: Number(t.nonConverterAvgDuration) || 0,
        })),
        scrollDepth: scrollDepth.slice(0, 15).map(s => ({
          page: s.page,
          avgScrollDepth: Math.round(Number(s.avgScrollDepth) || 0),
          events: Number(s.totalEvents),
        })),
        ctaClicks: ctaClicks.slice(0, 20).map(c => ({
          ctaId: c.ctaId,
          page: c.page,
          clicks: Number(c.clicks),
        })),
      });
    } catch (error) {
      console.error("Behavior analytics error:", error);
      res.status(500).json({ error: "Kunne ikke hente atferdsdata" });
    }
  });

  app.get("/api/analytics/retention", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 180, 30, 730);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const repurchaseData = await db
        .select({
          phone: sql<string>`o.phone`,
          orderCount: count(),
          totalRevenue: sql<number>`SUM(o.order_value)`,
          firstOrder: sql<string>`MIN(o.created_at)::text`,
          lastOrder: sql<string>`MAX(o.created_at)::text`,
          avgDaysBetween: sql<number>`CASE WHEN COUNT(*) > 1 THEN
            EXTRACT(EPOCH FROM (MAX(o.created_at) - MIN(o.created_at))) / (COUNT(*) - 1) / 86400
          ELSE NULL END`,
        })
        .from(sql`orders o`)
        .where(sql`o.created_at >= ${startDate} AND o.phone IS NOT NULL AND o.phone != ''`)
        .groupBy(sql`o.phone`);

      const totalCustomers = repurchaseData.length;
      const repeatCustomers = repurchaseData.filter(r => Number(r.orderCount) > 1).length;
      const avgOrdersPerCustomer = totalCustomers > 0 ? repurchaseData.reduce((s, r) => s + Number(r.orderCount), 0) / totalCustomers : 0;
      const avgDaysBetweenOrders = repurchaseData
        .filter(r => r.avgDaysBetween !== null)
        .reduce((s, r, _, arr) => s + Number(r.avgDaysBetween) / arr.length, 0);

      const monthlyRetention = await db
        .select({
          month: sql<string>`TO_CHAR(DATE_TRUNC('month', o.created_at), 'YYYY-MM')`,
          newCustomers: sql<number>`COUNT(DISTINCT CASE WHEN first_orders.first_month = DATE_TRUNC('month', o.created_at) THEN o.phone END)`,
          returningCustomers: sql<number>`COUNT(DISTINCT CASE WHEN first_orders.first_month < DATE_TRUNC('month', o.created_at) THEN o.phone END)`,
          totalOrders: count(),
          revenue: sql<number>`SUM(o.order_value)`,
        })
        .from(sql`orders o
          JOIN (SELECT phone, DATE_TRUNC('month', MIN(created_at)) as first_month FROM orders WHERE phone IS NOT NULL GROUP BY phone) first_orders
          ON o.phone = first_orders.phone`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`DATE_TRUNC('month', o.created_at)`)
        .orderBy(sql`DATE_TRUNC('month', o.created_at)`);

      const seasonalData = await db
        .select({
          dayOfWeek: sql<number>`EXTRACT(DOW FROM o.created_at)`,
          hourOfDay: sql<number>`EXTRACT(HOUR FROM o.created_at)`,
          orderCount: count(),
          revenue: sql<number>`SUM(o.order_value)`,
        })
        .from(sql`orders o`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`EXTRACT(DOW FROM o.created_at)`, sql`EXTRACT(HOUR FROM o.created_at)`)
        .orderBy(sql`EXTRACT(DOW FROM o.created_at)`, sql`EXTRACT(HOUR FROM o.created_at)`);

      res.json({
        summary: {
          totalCustomers,
          repeatCustomers,
          repeatRate: totalCustomers > 0 ? Math.round((repeatCustomers / totalCustomers) * 10000) / 100 : 0,
          avgOrdersPerCustomer: Math.round(avgOrdersPerCustomer * 10) / 10,
          avgDaysBetweenOrders: Math.round(avgDaysBetweenOrders),
        },
        monthlyRetention: monthlyRetention.map(m => ({
          month: m.month,
          newCustomers: Number(m.newCustomers),
          returningCustomers: Number(m.returningCustomers),
          orders: Number(m.totalOrders),
          revenue: Number(m.revenue),
        })),
        seasonal: seasonalData.map(s => ({
          dayOfWeek: Number(s.dayOfWeek),
          hour: Number(s.hourOfDay),
          orders: Number(s.orderCount),
          revenue: Number(s.revenue),
        })),
        topCustomers: repurchaseData
          .sort((a, b) => Number(b.totalRevenue) - Number(a.totalRevenue))
          .slice(0, 10)
          .map(c => ({
            phone: String(c.phone).replace(/(\d{2})\d{4}(\d{2})/, "$1****$2"),
            orders: Number(c.orderCount),
            revenue: Number(c.totalRevenue),
            firstOrder: c.firstOrder,
            lastOrder: c.lastOrder,
            avgDaysBetween: c.avgDaysBetween ? Math.round(Number(c.avgDaysBetween)) : null,
          })),
      });
    } catch (error) {
      console.error("Retention analytics error:", error);
      res.status(500).json({ error: "Kunne ikke hente retensjonsdata" });
    }
  });

  app.get("/api/analytics/customer-intelligence", requireAdmin, async (req, res) => {
    try {
      const lookalike = await db
        .select({
          device: sql<string>`COALESCE(vp.device_type, 'ukjent')`,
          os: sql<string>`COALESCE(vp.os, 'ukjent')`,
          browser: sql<string>`COALESCE(vp.browser_name, 'ukjent')`,
          country: sql<string>`COALESCE(vp.ip_country, 'ukjent')`,
          city: sql<string>`COALESCE(vp.ip_city, 'ukjent')`,
          source: sql<string>`COALESCE(s.utm_source, 'direct')`,
          avgPagesBeforePurchase: sql<number>`AVG(page_counts.page_count)`,
          avgTimeOnSite: sql<number>`AVG(EXTRACT(EPOCH FROM (o.created_at - s.first_seen)))`,
          customerCount: sql<number>`COUNT(DISTINCT o.phone)`,
        })
        .from(sql`orders o
          JOIN sessions s ON o.session_id = s.id
          LEFT JOIN visitor_profiles vp ON o.visitor_id = vp.visitor_id
          LEFT JOIN (
            SELECT visitor_id, COUNT(*) as page_count FROM page_views GROUP BY visitor_id
          ) page_counts ON o.visitor_id = page_counts.visitor_id`)
        .where(sql`o.order_value > 0`)
        .groupBy(sql`vp.device_type, vp.os, vp.browser_name, vp.ip_country, vp.ip_city, s.utm_source`)
        .orderBy(desc(sql`COUNT(DISTINCT o.phone)`));

      const rfmSegments = await db
        .select({
          segment: sql<string>`CASE
            WHEN COUNT(*) >= 3 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Champions'
            WHEN COUNT(*) >= 2 AND MAX(o.created_at) > NOW() - INTERVAL '60 days' THEN 'Lojale'
            WHEN COUNT(*) = 1 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Nye'
            WHEN MAX(o.created_at) > NOW() - INTERVAL '90 days' THEN 'I fare'
            ELSE 'Tapte'
          END`,
          customerCount: sql<number>`COUNT(DISTINCT o.phone)`,
          avgRevenue: sql<number>`AVG(total_rev.rev)`,
          avgOrders: sql<number>`AVG(total_rev.cnt)`,
        })
        .from(sql`orders o
          JOIN (SELECT phone, SUM(order_value) as rev, COUNT(*) as cnt FROM orders WHERE phone IS NOT NULL GROUP BY phone) total_rev
          ON o.phone = total_rev.phone`)
        .where(sql`o.phone IS NOT NULL AND o.phone != ''`)
        .groupBy(sql`CASE
            WHEN COUNT(*) >= 3 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Champions'
            WHEN COUNT(*) >= 2 AND MAX(o.created_at) > NOW() - INTERVAL '60 days' THEN 'Lojale'
            WHEN COUNT(*) = 1 AND MAX(o.created_at) > NOW() - INTERVAL '30 days' THEN 'Nye'
            WHEN MAX(o.created_at) > NOW() - INTERVAL '90 days' THEN 'I fare'
            ELSE 'Tapte'
          END`);

      res.json({
        lookalike: lookalike.slice(0, 15).map(l => ({
          device: l.device,
          os: l.os,
          browser: l.browser,
          country: l.country,
          city: l.city,
          source: l.source,
          avgPages: Math.round(Number(l.avgPagesBeforePurchase) || 0),
          avgTimeOnSite: Math.round(Number(l.avgTimeOnSite) || 0),
          customers: Number(l.customerCount),
        })),
        rfmSegments: rfmSegments.map(r => ({
          segment: r.segment,
          customers: Number(r.customerCount),
          avgRevenue: Math.round(Number(r.avgRevenue) || 0),
          avgOrders: Math.round(Number(r.avgOrders) * 10) / 10,
        })),
      });
    } catch (error) {
      console.error("Customer intelligence error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundeintelligens" });
    }
  });

  app.get("/api/analytics/demographics", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const deviceData = await db.select({
        device: sql<string>`CASE
          WHEN vp.device_brand IS NOT NULL AND vp.device_brand != '' THEN 'Mobil'
          WHEN vp.screen_width < 768 THEN 'Mobil'
          WHEN vp.screen_width < 1024 THEN 'Nettbrett'
          ELSE 'Desktop'
        END`,
        visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
      }).from(sql`visitor_profiles vp`)
        .where(sql`vp.created_at >= ${startDate}`)
        .groupBy(sql`CASE
          WHEN vp.device_brand IS NOT NULL AND vp.device_brand != '' THEN 'Mobil'
          WHEN vp.screen_width < 768 THEN 'Mobil'
          WHEN vp.screen_width < 1024 THEN 'Nettbrett'
          ELSE 'Desktop'
        END`);

      const osData = await db.select({
        os: sql<string>`COALESCE(NULLIF(vp.os, ''), 'Ukjent')`,
        visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
      }).from(sql`visitor_profiles vp`)
        .where(sql`vp.created_at >= ${startDate}`)
        .groupBy(sql`vp.os`)
        .orderBy(desc(sql`COUNT(DISTINCT vp.visitor_id)`));

      const browserData = await db.select({
        browser: sql<string>`COALESCE(NULLIF(vp.browser_name, ''), 'Ukjent')`,
        visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
      }).from(sql`visitor_profiles vp`)
        .where(sql`vp.created_at >= ${startDate}`)
        .groupBy(sql`vp.browser_name`)
        .orderBy(desc(sql`COUNT(DISTINCT vp.visitor_id)`));

      const geoWithCoords = await db.select({
        city: sql<string>`COALESCE(NULLIF(vp.ip_city, ''), 'Ukjent')`,
        region: sql<string>`COALESCE(NULLIF(vp.ip_region, ''), 'Ukjent')`,
        country: sql<string>`COALESCE(NULLIF(vp.ip_country, ''), 'NO')`,
        lat: sql<number>`AVG(vp.ip_lat)`,
        lon: sql<number>`AVG(vp.ip_lon)`,
        visitors: sql<number>`COUNT(DISTINCT vp.visitor_id)`,
        sessions: count(),
      }).from(sql`visitor_profiles vp`)
        .where(sql`vp.created_at >= ${startDate} AND vp.ip_city IS NOT NULL AND vp.ip_city != '' AND vp.ip_lat IS NOT NULL`)
        .groupBy(sql`vp.ip_city, vp.ip_region, vp.ip_country`)
        .orderBy(desc(sql`COUNT(DISTINCT vp.visitor_id)`));

      const trafficSources = await db.select({
        source: sql<string>`COALESCE(NULLIF(s.utm_source, ''), 'direct')`,
        visitors: sql<number>`COUNT(DISTINCT s.visitor_id)`,
        sessions: sql<number>`COUNT(DISTINCT s.id)`,
        orders: sql<number>`COUNT(DISTINCT CASE WHEN o.id IS NOT NULL THEN o.id END)`,
        revenue: sql<number>`COALESCE(SUM(DISTINCT o.order_value), 0)`,
      }).from(sql`sessions s LEFT JOIN orders o ON s.id = o.session_id`)
        .where(sql`s.first_seen >= ${startDate}`)
        .groupBy(sql`s.utm_source`)
        .orderBy(desc(sql`COUNT(DISTINCT s.visitor_id)`));

      const hourlyActivity = await db.select({
        hour: sql<number>`EXTRACT(HOUR FROM pv.created_at)`,
        views: count(),
      }).from(sql`page_views pv`)
        .where(sql`pv.created_at >= ${startDate}`)
        .groupBy(sql`EXTRACT(HOUR FROM pv.created_at)`)
        .orderBy(sql`EXTRACT(HOUR FROM pv.created_at)`);

      res.json({
        devices: deviceData.map(d => ({ name: d.device, value: Number(d.visitors) })),
        os: osData.slice(0, 6).map(o => ({ name: o.os, value: Number(o.visitors) })),
        browsers: browserData.slice(0, 6).map(b => ({ name: b.browser, value: Number(b.visitors) })),
        geoPoints: geoWithCoords.map(g => ({
          city: g.city, region: g.region, country: g.country,
          lat: Number(g.lat), lon: Number(g.lon),
          visitors: Number(g.visitors), sessions: Number(g.sessions),
        })),
        trafficSources: trafficSources.map(t => ({
          source: t.source, visitors: Number(t.visitors), sessions: Number(t.sessions),
          orders: Number(t.orders), revenue: Number(t.revenue),
        })),
        hourlyActivity: hourlyActivity.map(h => ({
          hour: Number(h.hour), views: Number(h.views),
        })),
      });
    } catch (error) {
      console.error("Demographics error:", error);
      res.status(500).json({ error: "Kunne ikke hente demografidata" });
    }
  });

  // Customer Journey for an Order (admin only)
  app.get("/api/orders/:id/journey", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) {
        return res.status(404).json({ error: "Ordre ikke funnet" });
      }

      let customerPageViews: any[] = [];
      let customerFunnelEvents: any[] = [];
      let session = null;
      let timeToConvert: number | null = null;

      if (order.visitorId) {
        customerPageViews = await db
          .select()
          .from(pageViews)
          .where(eq(pageViews.visitorId, order.visitorId))
          .orderBy(pageViews.createdAt);

        customerFunnelEvents = await db
          .select()
          .from(funnelEvents)
          .where(eq(funnelEvents.visitorId, order.visitorId))
          .orderBy(funnelEvents.createdAt);

        if (order.sessionId) {
          session = await storage.getSession(order.sessionId);
        } else {
          session = await storage.getSessionByVisitorId(order.visitorId);
        }

        if (customerPageViews.length > 0) {
          const firstPageView = customerPageViews[0];
          timeToConvert = order.createdAt.getTime() - firstPageView.createdAt.getTime();
        }
      }

      res.json({
        order,
        pageViews: customerPageViews,
        funnelEvents: customerFunnelEvents,
        session: session || null,
        timeToConvert,
      });
    } catch (error) {
      console.error("Customer journey error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundereise" });
    }
  });

  const productEconomicsSchema = z.object({
    productName: z.string().min(1).max(200),
    productSlug: z.string().min(1).max(200),
    introPrice: z.number().int().min(0),
    monthlyPrice: z.number().int().min(0),
    shippingCostIntro: z.number().int().min(0).default(0),
    shippingCostRecurring: z.number().int().min(0).default(0),
    cogsPerUnit: z.number().int().min(0).default(0),
    platformFeePercent: z.number().min(0).max(100).default(0),
    expectedRetentionMonths: z.number().int().min(1).default(1),
    notes: z.string().max(2000).optional().nullable(),
  });

  function computeEconomics(row: typeof productEconomics.$inferSelect) {
    const introRevenue = row.introPrice + row.shippingCostIntro;
    const monthlyRevenue = row.monthlyPrice + row.shippingCostRecurring;
    const platformFee = row.platformFeePercent / 100;

    const introMargin = introRevenue * (1 - platformFee) - row.cogsPerUnit;

    const calcLtv = (months: number) => {
      const recurringMonths = Math.max(0, Math.min(months, row.expectedRetentionMonths) - 1);
      const totalRevenue = introRevenue + (monthlyRevenue * recurringMonths);
      const totalCogs = row.cogsPerUnit * (1 + recurringMonths);
      const totalPlatformFees = totalRevenue * platformFee;
      return Math.round(totalRevenue - totalCogs - totalPlatformFees);
    };

    const ltv6m = calcLtv(6);
    const ltv12m = calcLtv(12);

    const fullLtvMonths = row.expectedRetentionMonths;
    const fullLtv = calcLtv(fullLtvMonths);
    const breakEvenCpa = Math.max(0, fullLtv);
    const targetCpa = Math.round(breakEvenCpa * 0.8);

    return {
      ...row,
      ltv6m,
      ltv12m,
      breakEvenCpa,
      targetCpa,
      introMargin: Math.round(introMargin),
    };
  }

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

      let startDate: Date;
      let endDate: Date;
      let prevStartDate: Date;
      let prevEndDate: Date;

      if (query.from && query.to) {
        startDate = new Date(query.from);
        endDate = new Date(query.to);
        endDate.setHours(23, 59, 59, 999);
      } else {
        const days = clampInt(query.days, 30, 1, 365);
        endDate = new Date();
        startDate = new Date();
        startDate.setDate(startDate.getDate() - days);
      }

      if (query.compareFrom && query.compareTo) {
        prevStartDate = new Date(query.compareFrom);
        prevEndDate = new Date(query.compareTo);
        prevEndDate.setHours(23, 59, 59, 999);
      } else {
        const periodMs = endDate.getTime() - startDate.getTime();
        prevEndDate = new Date(startDate.getTime() - 1);
        prevStartDate = new Date(prevEndDate.getTime() - periodMs);
      }

      const periodDays = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));

      const computeKpis = async (from: Date, to: Date) => {
        const [orderRows] = await Promise.all([
          db
            .select({
              id: orders.id,
              orderValue: orders.orderValue,
              status: orders.status,
              sessionId: orders.sessionId,
              visitorId: orders.visitorId,
              utmSource: orders.utmSource,
              utmMedium: orders.utmMedium,
              utmCampaign: orders.utmCampaign,
              utmContent: orders.utmContent,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .where(and(gte(orders.createdAt, from), lte(orders.createdAt, to))),
        ]);

        const allOrders = orderRows;
        const activeOrders = allOrders.filter(o => o.status !== "cancelled" && o.status !== "failed");
        const cancelledOrders = allOrders.filter(o => o.status === "cancelled");

        const grossRevenue = activeOrders.reduce((s, o) => s + (Number(o.orderValue) || 0), 0);
        const shippingRevenue = activeOrders.length * 49;
        const productRevenue = grossRevenue - shippingRevenue;
        const avgOrderValue = activeOrders.length > 0 ? Math.round(grossRevenue / activeOrders.length) : 0;
        const daysInPeriod = Math.max(1, Math.ceil((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24)));
        const ordersPerDay = Math.round((activeOrders.length / daysInPeriod) * 10) / 10;

        return {
          totalSales: activeOrders.length,
          cancelledOrders: cancelledOrders.length,
          netSales: activeOrders.length - cancelledOrders.length,
          grossRevenue,
          shippingRevenue,
          productRevenue,
          avgOrderValue,
          ordersPerDay,
          _allOrders: allOrders,
        };
      };

      const [currentKpis, prevKpis] = await Promise.all([
        computeKpis(startDate, endDate),
        computeKpis(prevStartDate, prevEndDate),
      ]);

      const pctChange = (curr: number, prev: number) => prev === 0 ? (curr > 0 ? 100 : 0) : Math.round(((curr - prev) / prev) * 10000) / 100;

      const comparison = {
        totalSales: pctChange(currentKpis.totalSales, prevKpis.totalSales),
        grossRevenue: pctChange(currentKpis.grossRevenue, prevKpis.grossRevenue),
        productRevenue: pctChange(currentKpis.productRevenue, prevKpis.productRevenue),
        shippingRevenue: pctChange(currentKpis.shippingRevenue, prevKpis.shippingRevenue),
        avgOrderValue: pctChange(currentKpis.avgOrderValue, prevKpis.avgOrderValue),
        ordersPerDay: pctChange(currentKpis.ordersPerDay, prevKpis.ordersPerDay),
      };

      const sessionRows = await db
        .select({
          id: sessions.id,
          visitorId: sessions.visitorId,
          utmSource: sessions.utmSource,
          utmMedium: sessions.utmMedium,
          utmCampaign: sessions.utmCampaign,
          utmContent: sessions.utmContent,
          firstSeen: sessions.firstSeen,
          lastSeen: sessions.lastSeen,
          landingPage: sessions.landingPage,
        })
        .from(sessions)
        .where(and(gte(sessions.firstSeen, startDate), lte(sessions.firstSeen, endDate)));

      const pvRows = await db
        .select({
          sessionId: pageViews.sessionId,
          url: pageViews.url,
        })
        .from(pageViews)
        .where(and(gte(pageViews.createdAt, startDate), lte(pageViews.createdAt, endDate)));

      const pvCountBySession = new Map<string, number>();
      for (const pv of pvRows) {
        if (pv.sessionId) {
          pvCountBySession.set(pv.sessionId, (pvCountBySession.get(pv.sessionId) || 0) + 1);
        }
      }

      const sourceForSession = new Map<string, string>();
      const sessionsBySource = new Map<string, typeof sessionRows>();
      for (const s of sessionRows) {
        const src = s.utmSource || "direct";
        sourceForSession.set(s.id, src);
        if (!sessionsBySource.has(src)) sessionsBySource.set(src, []);
        sessionsBySource.get(src)!.push(s);
      }

      const ordersBySource = new Map<string, typeof currentKpis._allOrders>();
      for (const o of currentKpis._allOrders) {
        let src = o.utmSource || "direct";
        if (o.sessionId && sourceForSession.has(o.sessionId)) {
          src = sourceForSession.get(o.sessionId)!;
        }
        if (!ordersBySource.has(src)) ordersBySource.set(src, []);
        ordersBySource.get(src)!.push(o);
      }

      const allSources = new Set([...sessionsBySource.keys(), ...ordersBySource.keys()]);

      const channelQualityRaw: Array<{
        source: string;
        totalSessions: number;
        orders: number;
        cancelledOrders: number;
        revenue: number;
        conversionRate: number;
        cancellationRate: number;
        avgPagesPerSession: number;
        avgSessionDuration: number;
        bounceRate: number;
        qualityScore: number;
      }> = [];

      for (const source of allSources) {
        const srcSessions = sessionsBySource.get(source) || [];
        const srcOrders = ordersBySource.get(source) || [];

        const totalSessions = srcSessions.length;
        const activeOrders = srcOrders.filter(o => o.status !== "cancelled" && o.status !== "failed");
        const cancelled = srcOrders.filter(o => o.status === "cancelled");
        const revenue = activeOrders.reduce((s, o) => s + (Number(o.orderValue) || 0), 0);

        let totalPages = 0;
        let totalDuration = 0;
        let bouncedCount = 0;
        for (const s of srcSessions) {
          const pc = pvCountBySession.get(s.id) || 0;
          totalPages += pc;
          if (pc <= 1) bouncedCount++;
          const dur = (new Date(s.lastSeen).getTime() - new Date(s.firstSeen).getTime()) / 1000;
          totalDuration += Math.max(0, dur);
        }

        const avgPages = totalSessions > 0 ? Math.round((totalPages / totalSessions) * 10) / 10 : 0;
        const avgDuration = totalSessions > 0 ? Math.round(totalDuration / totalSessions) : 0;
        const bounceRate = totalSessions > 0 ? Math.round((bouncedCount / totalSessions) * 10000) / 100 : 0;
        const convRate = totalSessions > 0 ? Math.round((activeOrders.length / totalSessions) * 10000) / 100 : 0;
        const cancelRate = activeOrders.length > 0 ? Math.round((cancelled.length / (activeOrders.length + cancelled.length)) * 10000) / 100 : 0;

        channelQualityRaw.push({
          source,
          totalSessions,
          orders: activeOrders.length,
          cancelledOrders: cancelled.length,
          revenue,
          conversionRate: convRate,
          cancellationRate: cancelRate,
          avgPagesPerSession: avgPages,
          avgSessionDuration: avgDuration,
          bounceRate,
          qualityScore: 0,
        });
      }

      const maxConv = Math.max(...channelQualityRaw.map(c => c.conversionRate), 0.01);
      const maxPages = Math.max(...channelQualityRaw.map(c => c.avgPagesPerSession), 0.01);
      const maxDuration = Math.max(...channelQualityRaw.map(c => c.avgSessionDuration), 0.01);

      for (const ch of channelQualityRaw) {
        const convNorm = (ch.conversionRate / maxConv) * 100;
        const cancelNorm = Math.max(0, 100 - ch.cancellationRate);
        const pagesNorm = (ch.avgPagesPerSession / maxPages) * 100;
        const durNorm = (ch.avgSessionDuration / maxDuration) * 100;

        ch.qualityScore = Math.round(convNorm * 0.4 + cancelNorm * 0.2 + pagesNorm * 0.2 + durNorm * 0.2);
      }

      const channelQuality = channelQualityRaw.sort((a, b) => b.qualityScore - a.qualityScore);

      const campaignMap = new Map<string, { orders: number; cancelled: number; revenue: number; sessions: number }>();
      for (const s of sessionRows) {
        if (s.utmCampaign) {
          if (!campaignMap.has(s.utmCampaign)) campaignMap.set(s.utmCampaign, { orders: 0, cancelled: 0, revenue: 0, sessions: 0 });
          campaignMap.get(s.utmCampaign)!.sessions++;
        }
      }
      for (const o of currentKpis._allOrders) {
        const camp = o.utmCampaign;
        if (camp) {
          if (!campaignMap.has(camp)) campaignMap.set(camp, { orders: 0, cancelled: 0, revenue: 0, sessions: 0 });
          const entry = campaignMap.get(camp)!;
          if (o.status === "cancelled") {
            entry.cancelled++;
          } else if (o.status !== "failed") {
            entry.orders++;
            entry.revenue += Number(o.orderValue) || 0;
          }
        }
      }

      const salesByCampaign = Array.from(campaignMap.entries()).map(([campaign, data]) => ({
        campaign,
        orders: data.orders,
        cancelledOrders: data.cancelled,
        revenue: data.revenue,
        conversionRate: data.sessions > 0 ? Math.round((data.orders / data.sessions) * 10000) / 100 : 0,
        cancellationRate: (data.orders + data.cancelled) > 0 ? Math.round((data.cancelled / (data.orders + data.cancelled)) * 10000) / 100 : 0,
      })).sort((a, b) => b.revenue - a.revenue);

      const mediumMap = new Map<string, { orders: number; revenue: number }>();
      const contentMap = new Map<string, { orders: number; revenue: number }>();
      for (const o of currentKpis._allOrders) {
        if (o.status === "cancelled" || o.status === "failed") continue;
        const med = o.utmMedium || "none";
        const cont = o.utmContent || "none";
        if (!mediumMap.has(med)) mediumMap.set(med, { orders: 0, revenue: 0 });
        mediumMap.get(med)!.orders++;
        mediumMap.get(med)!.revenue += Number(o.orderValue) || 0;
        if (!contentMap.has(cont)) contentMap.set(cont, { orders: 0, revenue: 0 });
        contentMap.get(cont)!.orders++;
        contentMap.get(cont)!.revenue += Number(o.orderValue) || 0;
      }
      const salesByMedium = Array.from(mediumMap.entries()).map(([medium, d]) => ({ medium, ...d })).sort((a, b) => b.revenue - a.revenue);
      const salesByContent = Array.from(contentMap.entries()).map(([content, d]) => ({ content, ...d })).sort((a, b) => b.revenue - a.revenue);

      const purchaseSessionIds = new Set(
        currentKpis._allOrders
          .filter(o => o.status !== "cancelled" && o.status !== "failed" && o.sessionId)
          .map(o => o.sessionId!)
      );

      const purchaseVisitorIds = new Set(
        currentKpis._allOrders
          .filter(o => o.status !== "cancelled" && o.status !== "failed" && o.visitorId)
          .map(o => o.visitorId!)
      );

      let avgPagesBeforePurchase = 0;
      const pageCountDist: Record<string, number> = {};
      const pageCounts: number[] = [];
      for (const sid of purchaseSessionIds) {
        const pc = pvCountBySession.get(sid) || 0;
        pageCounts.push(pc);
        const bucket = pc >= 10 ? "10+" : String(pc);
        pageCountDist[bucket] = (pageCountDist[bucket] || 0) + 1;
      }
      if (pageCounts.length > 0) {
        avgPagesBeforePurchase = Math.round((pageCounts.reduce((s, v) => s + v, 0) / pageCounts.length) * 10) / 10;
      }

      const conversionTimes: number[] = [];
      for (const o of currentKpis._allOrders) {
        if (o.status === "cancelled" || o.status === "failed") continue;
        if (!o.sessionId) continue;
        const sess = sessionRows.find(s => s.id === o.sessionId);
        if (sess) {
          const seconds = Math.round((new Date(o.createdAt).getTime() - new Date(sess.firstSeen).getTime()) / 1000);
          if (seconds >= 0 && seconds < 86400) conversionTimes.push(seconds);
        }
      }
      const avgTimeToConvert = conversionTimes.length > 0 ? Math.round(conversionTimes.reduce((s, v) => s + v, 0) / conversionTimes.length) : 0;
      const timeDistribution: Record<string, number> = {};
      for (const t of conversionTimes) {
        const bucket = t < 60 ? "<1min" : t < 300 ? "1-5min" : t < 900 ? "5-15min" : t < 1800 ? "15-30min" : t < 3600 ? "30-60min" : "60min+";
        timeDistribution[bucket] = (timeDistribution[bucket] || 0) + 1;
      }

      const lastPageBeforeCheckout = new Map<string, number>();
      const purchasePvs = await db
        .select({ sessionId: pageViews.sessionId, url: pageViews.url, createdAt: pageViews.createdAt })
        .from(pageViews)
        .where(and(
          gte(pageViews.createdAt, startDate),
          lte(pageViews.createdAt, endDate),
          sql`${pageViews.sessionId} IS NOT NULL`
        ))
        .orderBy(pageViews.createdAt);

      const pvsBySessionOrdered = new Map<string, string[]>();
      for (const pv of purchasePvs) {
        if (!pv.sessionId || !purchaseSessionIds.has(pv.sessionId)) continue;
        if (!pvsBySessionOrdered.has(pv.sessionId)) pvsBySessionOrdered.set(pv.sessionId, []);
        pvsBySessionOrdered.get(pv.sessionId)!.push(pv.url);
      }
      for (const [, pages] of pvsBySessionOrdered) {
        const checkoutIdx = pages.lastIndexOf("/bestill");
        if (checkoutIdx > 0) {
          const prevPage = pages[checkoutIdx - 1];
          if (prevPage && prevPage !== "/bestill") {
            lastPageBeforeCheckout.set(prevPage, (lastPageBeforeCheckout.get(prevPage) || 0) + 1);
          }
        }
      }
      const persuasionPages = Array.from(lastPageBeforeCheckout.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([page, count]) => ({ page, count }));

      const dailyMap = new Map<string, { date: string; orders: number; revenue: number }>();
      for (const o of currentKpis._allOrders) {
        if (o.status === "cancelled" || o.status === "failed") continue;
        const d = new Date(o.createdAt).toISOString().split("T")[0];
        if (!dailyMap.has(d)) dailyMap.set(d, { date: d, orders: 0, revenue: 0 });
        const entry = dailyMap.get(d)!;
        entry.orders++;
        entry.revenue += Number(o.orderValue) || 0;
      }
      const dailySales = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

      const prevDailyMap = new Map<string, { date: string; orders: number; revenue: number }>();
      for (const o of prevKpis._allOrders) {
        if (o.status === "cancelled" || o.status === "failed") continue;
        const d = new Date(o.createdAt).toISOString().split("T")[0];
        if (!prevDailyMap.has(d)) prevDailyMap.set(d, { date: d, orders: 0, revenue: 0 });
        const entry = prevDailyMap.get(d)!;
        entry.orders++;
        entry.revenue += Number(o.orderValue) || 0;
      }
      const prevDailySales = Array.from(prevDailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

      const { _allOrders: _c, ...currentClean } = currentKpis;
      const { _allOrders: _p, ...prevClean } = prevKpis;

      res.json({
        period: { from: startDate.toISOString(), to: endDate.toISOString(), days: periodDays },
        current: currentClean,
        previous: prevClean,
        comparison,
        channelQuality,
        salesByCampaign,
        salesByMedium,
        salesByContent,
        userPatterns: {
          avgPagesBeforePurchase,
          pageCountDistribution: Object.entries(pageCountDist).map(([pages, count]) => ({ pages, count })),
          avgTimeToConvert,
          timeDistribution: Object.entries(timeDistribution).map(([bucket, count]) => ({ bucket, count })),
          persuasionPages,
        },
        dailySales,
        prevDailySales,
      });
    } catch (error) {
      console.error("Sales dashboard error:", error);
      res.status(500).json({ error: "Kunne ikke hente salgsdashboard" });
    }
  });

  seedProductEconomics();
}

async function seedProductEconomics() {
  try {
    const [existing] = await db.select().from(productEconomics).where(eq(productEconomics.productSlug, "royal-tan"));
    if (!existing) {
      await db.insert(productEconomics).values({
        productName: "Royal Tan",
        productSlug: "royal-tan",
        introPrice: 179,
        monthlyPrice: 299,
        shippingCostIntro: 49,
        shippingCostRecurring: 0,
        cogsPerUnit: 45,
        platformFeePercent: 3.5,
        expectedRetentionMonths: 5,
        notes: "Standard Royal Tan abonnement. Intro-tilbud 179kr + 49kr frakt, deretter 299kr/mnd fri frakt.",
      });
      console.log("[Seed] Royal Tan product economics seeded");
    }
  } catch (error) {
    console.error("[Seed] Product economics seed error:", error);
  }
}
