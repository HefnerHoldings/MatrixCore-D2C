import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt, parseDateRange } from "./shared";
import { db } from "../db";
import { pageViews, sessions, conversions, orders, funnelEvents } from "@shared/schema";
import { eq, gte, and, sql, desc, count } from "drizzle-orm";
import { generateOrdersCSV, generateAnalyticsCSV, generateDashboardHTML } from "../export";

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

      async function getPeriodStats(periodStart: Date, periodEnd: Date) {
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
              sql`${orders.status} = 'completed'`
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

      for (const conv of purchaseConversions) {
        const vid = conv.visitorId;
        if (!vid) continue;

        const pvs = await db
          .select({ url: pageViews.url, createdAt: pageViews.createdAt })
          .from(pageViews)
          .where(and(
            eq(pageViews.visitorId, vid),
            sql`${pageViews.createdAt} <= ${conv.conversionTime}`
          ))
          .orderBy(pageViews.createdAt);

        const sess = conv.sessionId ? await db
          .select({ utmSource: sessions.utmSource, referrer: sessions.referrer, landingPage: sessions.landingPage, firstSeen: sessions.firstSeen })
          .from(sessions)
          .where(eq(sessions.id, conv.sessionId))
          .limit(1) : [];

        const session = sess[0];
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

      const conversionsBySource = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`,
          convCount: count(),
          revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`);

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
        return {
          source: src,
          medium: String(s.medium),
          sessions: sessCount,
          uniqueVisitors: Number(s.uniqueVisitors),
          conversions: conv.conversions,
          conversionRate: sessCount > 0 ? Math.round((conv.conversions / sessCount) * 10000) / 100 : 0,
          orders: ord.orders,
          revenue: ord.revenue,
          avgOrderValue: ord.avgOrderValue,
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
}
