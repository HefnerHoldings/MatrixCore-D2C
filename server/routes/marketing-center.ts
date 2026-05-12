import type { Express } from "express";
import { requireAdmin } from "../auth";
import { clampInt, parseIncludeAdmin } from "./shared";
import { db } from "../db";
import {
  marketingExperiments,
  experimentResults,
  experimentInsights,
  productEconomics,
  orders,
  conversions,
  sessions,
  pageViews,
  adSpend,
  articles,
  adPlatformConnections,
  adCampaigns,
  crossChannelSends,
  liveShows,
  subscriptionCampaigns,
  contentPlans,
  contentPlanItems,
} from "@shared/schema";
import { eq, gte, and, lt, lte, or, isNotNull, sql, desc, count, inArray } from "drizzle-orm";

function getStartDate(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d;
}

function experimentFilter(query: any) {
  return query.experimentId ? String(query.experimentId) : null;
}

// Task #361 — felles SQL-fragmenter som ekskluderer admin-trafikk fra
// aggregeringer. Tabeller med nullable session_id beholder NULL-rader
// (legacy) — vi filtrerer kun bort sesjoner vi vet er admin.
function pvAdminFilter(includeAdmin: boolean) {
  return includeAdmin
    ? sql``
    : sql`AND (${pageViews.sessionId} IS NULL OR ${pageViews.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`;
}
function convAdminFilter(includeAdmin: boolean) {
  return includeAdmin
    ? sql``
    : sql`AND (${conversions.sessionId} IS NULL OR ${conversions.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`;
}
function sessionsAdminFilter(includeAdmin: boolean) {
  return includeAdmin ? sql`` : sql`AND ${sessions.isAdmin} = false`;
}

export function registerMarketingCenterRoutes(app: Express) {

  app.get("/api/admin/marketing-center/overview", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const expId = experimentFilter(req.query);
      const startDate = getStartDate(days);
      const prevStartDate = getStartDate(days * 2);
      // Task #361 — admin-trafikk filtreres ut som standard. Brukeren
      // kan slå på "Inkluder admin-trafikk"-toggle for å se rådata.
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const convAdmin = convAdminFilter(includeAdmin);
      const sessAdmin = sessionsAdminFilter(includeAdmin);

      let utmCampaignFilter: string | null = null;
      if (expId) {
        const [exp] = await db.select({ utmCampaign: marketingExperiments.utmCampaign })
          .from(marketingExperiments).where(eq(marketingExperiments.id, expId));
        utmCampaignFilter = exp?.utmCampaign || null;
      }

      const campaignCondition = utmCampaignFilter
        ? sql`AND ${conversions.utmCampaign} = ${utmCampaignFilter}`
        : sql``;
      const orderCampaignCondition = utmCampaignFilter
        ? sql`AND ${orders.utmCampaign} = ${utmCampaignFilter}`
        : sql``;
      const sessionCampaignCondition = utmCampaignFilter
        ? sql`AND ${sessions.utmCampaign} = ${utmCampaignFilter}`
        : sql``;

      const [currentConv] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions).where(sql`${conversions.createdAt} >= ${startDate} ${campaignCondition} ${convAdmin}`);

      const [prevConv] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions).where(sql`${conversions.createdAt} >= ${prevStartDate} AND ${conversions.createdAt} < ${startDate} ${campaignCondition} ${convAdmin}`);

      // Ordrer er forretningsdata og påvirkes ikke av admin-browsing,
      // så vi lar dem stå uten admin-filter.
      const [currentOrders] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders).where(sql`${orders.createdAt} >= ${startDate} AND ${orders.status} = 'completed' ${orderCampaignCondition}`);

      const [prevOrders] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders).where(sql`${orders.createdAt} >= ${prevStartDate} AND ${orders.createdAt} < ${startDate} AND ${orders.status} = 'completed' ${orderCampaignCondition}`);

      const [currentVisitors] = await db.select({
        total: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
      }).from(sessions).where(sql`${sessions.firstSeen} >= ${startDate} ${sessionCampaignCondition} ${sessAdmin}`);

      const [prevVisitors] = await db.select({
        total: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
      }).from(sessions).where(sql`${sessions.firstSeen} >= ${prevStartDate} AND ${sessions.firstSeen} < ${startDate} ${sessionCampaignCondition} ${sessAdmin}`);

      // Task #361 — sanity-tellere så frontend kan vise "kun reell
      // trafikk" vs "inkl. admin" ved siden av KPI-ene.
      const [adminVisitorsRow] = await db.select({
        total: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
      }).from(sessions).where(sql`${sessions.firstSeen} >= ${startDate} ${sessionCampaignCondition} AND ${sessions.isAdmin} = true`);
      const [adminConvRow] = await db.select({ total: count() }).from(conversions)
        .where(sql`${conversions.createdAt} >= ${startDate} ${campaignCondition} AND ${conversions.sessionId} IN (SELECT id FROM sessions WHERE is_admin = true)`);

      const adCondition = utmCampaignFilter
        ? sql`AND ${adSpend.campaignName} = ${utmCampaignFilter}`
        : sql``;

      const [currentSpend] = await db.select({
        total: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
        clicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
        impressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
      }).from(adSpend).where(sql`${adSpend.date} >= ${startDate} ${adCondition}`);

      const [prevSpend] = await db.select({
        total: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
        clicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
        impressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
      }).from(adSpend).where(sql`${adSpend.date} >= ${prevStartDate} AND ${adSpend.date} < ${startDate} ${adCondition}`);

      const curConvCount = Number(currentConv.total);
      const curRevenue = Number(currentOrders.revenue);
      const curVisitors = Number(currentVisitors.total);
      const curSpend = Number(currentSpend.total);
      const prevConvCount = Number(prevConv.total);
      const prRevenue = Number(prevOrders.revenue);
      const prVisitors = Number(prevVisitors.total);
      const prSpend = Number(prevSpend.total);

      const cr = curVisitors > 0 ? Math.round((curConvCount / curVisitors) * 10000) / 100 : 0;
      const prevCr = prVisitors > 0 ? Math.round((prevConvCount / prVisitors) * 10000) / 100 : 0;
      const cpa = curConvCount > 0 ? Math.round(curSpend / curConvCount) : 0;
      const prevCpa = prevConvCount > 0 ? Math.round(prSpend / prevConvCount) : 0;
      const roas = curSpend > 0 ? Math.round((curRevenue / curSpend) * 100) / 100 : 0;
      const prevRoas = prSpend > 0 ? Math.round((prRevenue / prSpend) * 100) / 100 : 0;

      const trend = (cur: number, prev: number) => {
        if (prev === 0) return cur > 0 ? 100 : 0;
        return Math.round(((cur - prev) / prev) * 10000) / 100;
      };

      const activeExperiments = await db.select({ c: count() }).from(marketingExperiments)
        .where(eq(marketingExperiments.status, "active"));

      const anomalies: { type: string; message: string }[] = [];
      if (cpa > 0 && prevCpa > 0 && cpa > prevCpa * 1.5) {
        anomalies.push({ type: "warning", message: `CPA økt ${trend(cpa, prevCpa).toFixed(0)}% fra forrige periode` });
      }
      if (cr > 0 && prevCr > 0 && cr < prevCr * 0.5) {
        anomalies.push({ type: "warning", message: `Konverteringsrate falt ${Math.abs(trend(cr, prevCr)).toFixed(0)}%` });
      }

      const connections = await db.select({
        platform: adPlatformConnections.platform,
        status: adPlatformConnections.status,
        lastSuccessfulSync: adPlatformConnections.lastSuccessfulSync,
        accountName: adPlatformConnections.accountName,
      }).from(adPlatformConnections);

      const connectedPlatforms = connections.filter(c => c.status === "connected");
      const latestSync = connectedPlatforms
        .map(c => c.lastSuccessfulSync)
        .filter(Boolean)
        .sort((a, b) => new Date(b!).getTime() - new Date(a!).getTime())[0];

      // Task #361 — sanity-tall som vises ved siden av KPI-ene så
      // brukeren ser hvor mye admin-browsing utgjør i perioden.
      const adminVisitorsCount = Number(adminVisitorsRow?.total ?? 0);
      const adminConversionsCount = Number(adminConvRow?.total ?? 0);
      const adminTraffic = {
        excludeAdmin: !includeAdmin,
        realVisitors: includeAdmin ? Math.max(0, curVisitors - adminVisitorsCount) : curVisitors,
        adminVisitors: adminVisitorsCount,
        totalVisitorsInclAdmin: includeAdmin ? curVisitors : curVisitors + adminVisitorsCount,
        realConversions: includeAdmin ? Math.max(0, curConvCount - adminConversionsCount) : curConvCount,
        adminConversions: adminConversionsCount,
        totalConversionsInclAdmin: includeAdmin ? curConvCount : curConvCount + adminConversionsCount,
      };

      res.json({
        kpis: {
          revenue: { current: curRevenue, previous: prRevenue, trend: trend(curRevenue, prRevenue) },
          conversions: { current: curConvCount, previous: prevConvCount, trend: trend(curConvCount, prevConvCount) },
          visitors: { current: curVisitors, previous: prVisitors, trend: trend(curVisitors, prVisitors) },
          conversionRate: { current: cr, previous: prevCr, trend: trend(cr, prevCr) },
          adSpend: { current: curSpend, previous: prSpend, trend: trend(curSpend, prSpend) },
          cpa: { current: cpa, previous: prevCpa, trend: trend(cpa, prevCpa) },
          roas: { current: roas, previous: prevRoas, trend: trend(roas, prevRoas) },
        },
        activeExperiments: Number(activeExperiments[0]?.c ?? 0),
        anomalies,
        dataFreshness: latestSync ? new Date(latestSync).toISOString() : null,
        connectionStatus: {
          connected: connectedPlatforms.length > 0,
          platforms: connectedPlatforms.map(c => ({ platform: c.platform, accountName: c.accountName })),
          lastSync: latestSync ? new Date(latestSync).toISOString() : null,
        },
        days,
        experimentId: expId,
        adminTraffic,
      });
    } catch (error) {
      console.error("Marketing center overview error:", error);
      res.status(500).json({ error: "Kunne ikke hente oversikt" });
    }
  });

  app.get("/api/admin/marketing-center/landing-pages", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const expId = experimentFilter(req.query);
      const startDate = getStartDate(days);
      // Task #361 — admin-trafikk filtreres som standard.
      const includeAdmin = parseIncludeAdmin(req.query as any);

      let utmCampaignFilter: string | null = null;
      if (expId) {
        const [exp] = await db.select({ utmCampaign: marketingExperiments.utmCampaign })
          .from(marketingExperiments).where(eq(marketingExperiments.id, expId));
        utmCampaignFilter = exp?.utmCampaign || null;
      }

      if (expId && utmCampaignFilter) {
        const results = await db.select()
          .from(experimentResults)
          .where(eq(experimentResults.experimentId, expId));

        const byLP: Record<string, { visits: number; conversions: number; spend: number; revenue: number; byAdType: Record<string, { visits: number; conversions: number; spend: number; revenue: number }> }> = {};
        for (const r of results) {
          const lp = r.landingPage || "/";
          if (!byLP[lp]) byLP[lp] = { visits: 0, conversions: 0, spend: 0, revenue: 0, byAdType: {} };
          byLP[lp].visits += r.visits || 0;
          byLP[lp].conversions += r.conversions || 0;
          byLP[lp].spend += r.spend || 0;
          byLP[lp].revenue += r.revenue || 0;
          const at = r.adType || "standard";
          if (!byLP[lp].byAdType[at]) byLP[lp].byAdType[at] = { visits: 0, conversions: 0, spend: 0, revenue: 0 };
          byLP[lp].byAdType[at].visits += r.visits || 0;
          byLP[lp].byAdType[at].conversions += r.conversions || 0;
          byLP[lp].byAdType[at].spend += r.spend || 0;
          byLP[lp].byAdType[at].revenue += r.revenue || 0;
        }

        const landingPages = Object.entries(byLP).map(([page, data]) => ({
          page,
          visits: data.visits,
          conversions: data.conversions,
          conversionRate: data.visits > 0 ? Math.round((data.conversions / data.visits) * 10000) / 100 : 0,
          spend: data.spend,
          revenue: data.revenue,
          cpa: data.conversions > 0 ? Math.round(data.spend / data.conversions) : 0,
          roas: data.spend > 0 ? Math.round((data.revenue / data.spend) * 100) / 100 : 0,
          byAdType: Object.entries(data.byAdType).map(([adType, ad]) => ({
            adType,
            visits: ad.visits,
            conversions: ad.conversions,
            conversionRate: ad.visits > 0 ? Math.round((ad.conversions / ad.visits) * 10000) / 100 : 0,
            spend: ad.spend,
            revenue: ad.revenue,
          })),
        })).sort((a, b) => b.revenue - a.revenue);

        return res.json({ landingPages, experimentId: expId, days });
      }

      const lpData = await db.select({
        landingPage: conversions.landingPage,
        convCount: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions)
        .where(sql`${conversions.createdAt} >= ${startDate} ${convAdminFilter(includeAdmin)}`)
        .groupBy(conversions.landingPage)
        .orderBy(desc(sql`COALESCE(SUM(${conversions.value}), 0)`));

      const lpViews = await db.select({
        url: pageViews.url,
        viewCount: count(),
        uniqueVisitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
      }).from(pageViews)
        .where(sql`${pageViews.createdAt} >= ${startDate} ${pvAdminFilter(includeAdmin)}`)
        .groupBy(pageViews.url);

      const viewsMap = new Map(lpViews.map(v => [v.url, { views: Number(v.viewCount), unique: Number(v.uniqueVisitors) }]));

      const landingPages = lpData.map(lp => {
        const page = lp.landingPage || "/";
        const views = viewsMap.get(page) || { views: 0, unique: 0 };
        const convCount = Number(lp.convCount);
        const revenue = Number(lp.revenue);
        return {
          page,
          visits: views.unique,
          conversions: convCount,
          conversionRate: views.unique > 0 ? Math.round((convCount / views.unique) * 10000) / 100 : 0,
          revenue,
          pageViews: views.views,
        };
      });

      res.json({ landingPages, experimentId: null, days });
    } catch (error) {
      console.error("Marketing center landing pages error:", error);
      res.status(500).json({ error: "Kunne ikke hente landingssider" });
    }
  });

  app.get("/api/admin/marketing-center/ad-creatives", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const expId = experimentFilter(req.query);
      const startDate = getStartDate(days);

      if (expId) {
        const results = await db.select()
          .from(experimentResults)
          .where(eq(experimentResults.experimentId, expId));

        const byAdType: Record<string, { visits: number; conversions: number; spend: number; revenue: number; platforms: Set<string> }> = {};
        for (const r of results) {
          const at = r.adType || "standard";
          if (!byAdType[at]) byAdType[at] = { visits: 0, conversions: 0, spend: 0, revenue: 0, platforms: new Set() };
          byAdType[at].visits += r.visits || 0;
          byAdType[at].conversions += r.conversions || 0;
          byAdType[at].spend += r.spend || 0;
          byAdType[at].revenue += r.revenue || 0;
          if (r.platform) byAdType[at].platforms.add(r.platform);
        }

        const creatives = Object.entries(byAdType).map(([adType, data]) => ({
          adType,
          visits: data.visits,
          conversions: data.conversions,
          conversionRate: data.visits > 0 ? Math.round((data.conversions / data.visits) * 10000) / 100 : 0,
          spend: data.spend,
          revenue: data.revenue,
          cpa: data.conversions > 0 ? Math.round(data.spend / data.conversions) : 0,
          roas: data.spend > 0 ? Math.round((data.revenue / data.spend) * 100) / 100 : 0,
          platforms: Array.from(data.platforms),
        })).sort((a, b) => b.revenue - a.revenue);

        return res.json({ creatives, experimentId: expId, days });
      }

      const campaignData = await db.select({
        campaignName: adSpend.campaignName,
        platform: adSpend.platform,
        totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
        totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
        totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
        totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
      }).from(adSpend)
        .where(gte(adSpend.date, startDate))
        .groupBy(adSpend.campaignName, adSpend.platform)
        .orderBy(desc(sql`COALESCE(SUM(${adSpend.spend}), 0)`));

      const creatives = campaignData.map(c => ({
        campaignName: c.campaignName || "Ukjent",
        platform: c.platform,
        spend: Number(c.totalSpend),
        clicks: Number(c.totalClicks),
        impressions: Number(c.totalImpressions),
        conversions: Number(c.totalConversions),
        cpc: Number(c.totalClicks) > 0 ? Math.round(Number(c.totalSpend) / Number(c.totalClicks)) : 0,
        ctr: Number(c.totalImpressions) > 0 ? Math.round((Number(c.totalClicks) / Number(c.totalImpressions)) * 10000) / 100 : 0,
        cpa: Number(c.totalConversions) > 0 ? Math.round(Number(c.totalSpend) / Number(c.totalConversions)) : 0,
      }));

      res.json({ creatives, experimentId: null, days });
    } catch (error) {
      console.error("Marketing center ad creatives error:", error);
      res.status(500).json({ error: "Kunne ikke hente annonsekreativer" });
    }
  });

  app.get("/api/admin/marketing-center/cross-matrix", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const expId = experimentFilter(req.query);

      // Task #333 — ikke returner tom matrise og lyv om "alt er greit".
      // Krev gyldig experimentId og verifiser at eksperimentet finnes,
      // ellers svar 400 så frontend kan vise tydelig feilmelding.
      if (!expId) {
        return res.status(400).json({
          error: "experimentId er påkrevd for kryssmatrise",
          code: "missing_experiment_id",
        });
      }

      const [experiment] = await db.select({ id: marketingExperiments.id })
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, expId))
        .limit(1);
      if (!experiment) {
        return res.status(400).json({
          error: "Ukjent experimentId",
          code: "invalid_experiment_id",
          experimentId: expId,
        });
      }

      const results = await db.select()
        .from(experimentResults)
        .where(eq(experimentResults.experimentId, expId))
        .orderBy(experimentResults.date);

      const matrix: Record<string, Record<string, { visits: number; conversions: number; spend: number; revenue: number }>> = {};
      for (const r of results) {
        const lp = r.landingPage || "/";
        const at = r.adType || "standard";
        if (!matrix[lp]) matrix[lp] = {};
        if (!matrix[lp][at]) matrix[lp][at] = { visits: 0, conversions: 0, spend: 0, revenue: 0 };
        matrix[lp][at].visits += r.visits || 0;
        matrix[lp][at].conversions += r.conversions || 0;
        matrix[lp][at].spend += r.spend || 0;
        matrix[lp][at].revenue += r.revenue || 0;
      }

      const allAdTypes = new Set<string>();
      Object.values(matrix).forEach(lp => Object.keys(lp).forEach(at => allAdTypes.add(at)));

      const matrixRows = Object.entries(matrix).map(([landingPage, adTypes]) => ({
        landingPage,
        adTypes: Object.entries(adTypes).map(([adType, data]) => ({
          adType,
          visits: data.visits,
          conversions: data.conversions,
          conversionRate: data.visits > 0 ? Math.round((data.conversions / data.visits) * 10000) / 100 : 0,
          spend: data.spend,
          revenue: data.revenue,
          cpa: data.conversions > 0 ? Math.round(data.spend / data.conversions) : 0,
          roas: data.spend > 0 ? Math.round((data.revenue / data.spend) * 100) / 100 : 0,
        })),
      }));

      let winner: { landingPage: string; adType: string; conversionRate: number } | null = null;
      let bestCR = 0;
      for (const row of matrixRows) {
        for (const at of row.adTypes) {
          if (at.visits >= 10 && at.conversionRate > bestCR) {
            bestCR = at.conversionRate;
            winner = { landingPage: row.landingPage, adType: at.adType, conversionRate: at.conversionRate };
          }
        }
      }

      const timeSeries = results.map(r => ({
        date: r.date?.toISOString().split("T")[0] || "",
        landingPage: r.landingPage,
        adType: r.adType,
        platform: r.platform,
        visits: r.visits || 0,
        conversions: r.conversions || 0,
        spend: r.spend || 0,
        revenue: r.revenue || 0,
      }));

      res.json({
        matrix: matrixRows,
        adTypes: Array.from(allAdTypes),
        winner,
        timeSeries,
        experimentId: expId,
        days,
      });
    } catch (error) {
      console.error("Marketing center cross-matrix error:", error);
      res.status(500).json({ error: "Kunne ikke hente kryssmatrise" });
    }
  });

  app.get("/api/admin/marketing-center/articles", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = getStartDate(days);
      // Task #361 — admin-trafikk filtreres som standard så artikkel-
      // statistikken viser reelle lesere.
      const includeAdmin = parseIncludeAdmin(req.query as any);

      const publishedArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        views: articles.views,
        publishedAt: articles.publishedAt,
        seoScore: articles.seoScore,
        status: articles.status,
      }).from(articles)
        .where(eq(articles.status, "published"))
        .orderBy(desc(articles.views));

      const articleSlugs = publishedArticles.map(a => `/artikkel/${a.slug}`).concat(
        publishedArticles.map(a => `/blogg/${a.slug}`)
      );

      const articlePageViews = articleSlugs.length > 0
        ? await db.select({
            url: pageViews.url,
            viewCount: count(),
            uniqueVisitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
          }).from(pageViews)
            .where(and(
              gte(pageViews.createdAt, startDate),
              inArray(pageViews.url, articleSlugs),
              includeAdmin
                ? sql`true`
                : sql`(${pageViews.sessionId} IS NULL OR ${pageViews.sessionId} NOT IN (SELECT id FROM sessions WHERE is_admin = true))`,
            ))
            .groupBy(pageViews.url)
        : [];

      const pvMap = new Map(articlePageViews.map(pv => [pv.url, { views: Number(pv.viewCount), unique: Number(pv.uniqueVisitors) }]));

      const conversionsByLP = await db.select({
        landingPage: conversions.landingPage,
        convCount: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions)
        .where(sql`${conversions.createdAt} >= ${startDate} ${convAdminFilter(includeAdmin)}`)
        .groupBy(conversions.landingPage);

      const convMap = new Map(conversionsByLP.map(c => [c.landingPage, { count: Number(c.convCount), revenue: Number(c.revenue) }]));

      const articlePerformance = publishedArticles.map(a => {
        const slug1 = `/artikkel/${a.slug}`;
        const slug2 = `/blogg/${a.slug}`;
        const pv1 = pvMap.get(slug1) || { views: 0, unique: 0 };
        const pv2 = pvMap.get(slug2) || { views: 0, unique: 0 };
        const totalViews = pv1.views + pv2.views;
        const totalUnique = pv1.unique + pv2.unique;
        const conv1 = convMap.get(slug1) || { count: 0, revenue: 0 };
        const conv2 = convMap.get(slug2) || { count: 0, revenue: 0 };
        const totalConv = conv1.count + conv2.count;
        const totalRev = conv1.revenue + conv2.revenue;

        const publishedDays = a.publishedAt
          ? Math.floor((Date.now() - new Date(a.publishedAt).getTime()) / (1000 * 60 * 60 * 24))
          : 0;

        let milestone = "ny";
        if (publishedDays >= 182) milestone = "26u+";
        else if (publishedDays >= 98) milestone = "14u";
        else if (publishedDays >= 56) milestone = "8u";
        else if (publishedDays >= 42) milestone = "6u";
        else if (publishedDays >= 28) milestone = "4u";

        return {
          id: a.id,
          title: a.title,
          slug: a.slug,
          pageViews: totalViews,
          uniqueVisitors: totalUnique,
          conversions: totalConv,
          revenue: totalRev,
          conversionRate: totalUnique > 0 ? Math.round((totalConv / totalUnique) * 10000) / 100 : 0,
          seoScore: a.seoScore || 0,
          publishedAt: a.publishedAt,
          publishedDays,
          milestone,
          contentProfit: totalRev,
        };
      }).sort((a, b) => b.revenue - a.revenue);

      res.json({ articles: articlePerformance, days });
    } catch (error) {
      console.error("Marketing center articles error:", error);
      res.status(500).json({ error: "Kunne ikke hente artikkelytelse" });
    }
  });

  app.get("/api/admin/marketing-center/time-periods", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const expId = experimentFilter(req.query);
      const startDate = getStartDate(days);
      // Task #361 — admin-trafikk filtreres som standard.
      const includeAdmin = parseIncludeAdmin(req.query as any);

      if (expId) {
        const results = await db.select()
          .from(experimentResults)
          .where(eq(experimentResults.experimentId, expId))
          .orderBy(experimentResults.date);

        const byDate: Record<string, { visits: number; conversions: number; spend: number; revenue: number }> = {};
        for (const r of results) {
          const d = r.date?.toISOString().split("T")[0] || "unknown";
          if (!byDate[d]) byDate[d] = { visits: 0, conversions: 0, spend: 0, revenue: 0 };
          byDate[d].visits += r.visits || 0;
          byDate[d].conversions += r.conversions || 0;
          byDate[d].spend += r.spend || 0;
          byDate[d].revenue += r.revenue || 0;
        }

        const periods = Object.entries(byDate).map(([date, data]) => ({
          date,
          visits: data.visits,
          conversions: data.conversions,
          conversionRate: data.visits > 0 ? Math.round((data.conversions / data.visits) * 10000) / 100 : 0,
          spend: data.spend,
          revenue: data.revenue,
          cpa: data.conversions > 0 ? Math.round(data.spend / data.conversions) : 0,
          roas: data.spend > 0 ? Math.round((data.revenue / data.spend) * 100) / 100 : 0,
        })).sort((a, b) => a.date.localeCompare(b.date));

        return res.json({ periods, experimentId: expId, days });
      }

      const dailyConv = await db.select({
        date: sql<string>`DATE(${conversions.createdAt})`,
        convCount: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions)
        .where(sql`${conversions.createdAt} >= ${startDate} ${convAdminFilter(includeAdmin)}`)
        .groupBy(sql`DATE(${conversions.createdAt})`)
        .orderBy(sql`DATE(${conversions.createdAt})`);

      const dailySess = await db.select({
        date: sql<string>`DATE(${sessions.firstSeen})`,
        visitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
      }).from(sessions)
        .where(sql`${sessions.firstSeen} >= ${startDate} ${sessionsAdminFilter(includeAdmin)}`)
        .groupBy(sql`DATE(${sessions.firstSeen})`);

      const dailyAd = await db.select({
        date: sql<string>`DATE(${adSpend.date})`,
        spend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
      }).from(adSpend)
        .where(gte(adSpend.date, startDate))
        .groupBy(sql`DATE(${adSpend.date})`);

      const sessMap = new Map(dailySess.map(s => [String(s.date), Number(s.visitors)]));
      const adMap = new Map(dailyAd.map(a => [String(a.date), Number(a.spend)]));

      const periods = dailyConv.map(c => {
        const d = String(c.date);
        const visitors = sessMap.get(d) || 0;
        const spend = adMap.get(d) || 0;
        const convCount = Number(c.convCount);
        const revenue = Number(c.revenue);
        return {
          date: d,
          visitors,
          conversions: convCount,
          conversionRate: visitors > 0 ? Math.round((convCount / visitors) * 10000) / 100 : 0,
          spend,
          revenue,
          cpa: convCount > 0 ? Math.round(spend / convCount) : 0,
          roas: spend > 0 ? Math.round((revenue / spend) * 100) / 100 : 0,
        };
      });

      res.json({ periods, experimentId: null, days });
    } catch (error) {
      console.error("Marketing center time periods error:", error);
      res.status(500).json({ error: "Kunne ikke hente tidsperioder" });
    }
  });

  app.get("/api/admin/marketing-center/cpa-scaling", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const startDate = getStartDate(days);

      const weeklyData = await db.select({
        week: sql<string>`TO_CHAR(DATE_TRUNC('week', ${adSpend.date}), 'YYYY-MM-DD')`,
        totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
        totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
        totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
      }).from(adSpend)
        .where(gte(adSpend.date, startDate))
        .groupBy(sql`DATE_TRUNC('week', ${adSpend.date})`)
        .orderBy(sql`DATE_TRUNC('week', ${adSpend.date})`);

      const scalingCurve = weeklyData.map(w => {
        const spend = Number(w.totalSpend);
        const conversions = Number(w.totalConversions);
        const cpa = conversions > 0 ? Math.round(spend / conversions) : 0;
        return {
          week: String(w.week),
          spend,
          conversions,
          cpa,
          marginalCpa: cpa,
        };
      });

      for (let i = 1; i < scalingCurve.length; i++) {
        const prev = scalingCurve[i - 1];
        const curr = scalingCurve[i];
        const deltaSpend = curr.spend - prev.spend;
        const deltaConv = curr.conversions - prev.conversions;
        curr.marginalCpa = deltaConv > 0 ? Math.round(deltaSpend / deltaConv) : 0;
      }

      const economics = await db.select().from(productEconomics).limit(1);
      let breakEvenCpa = 0;
      if (economics.length > 0) {
        const pe = economics[0];
        const introNet = pe.introPrice - pe.shippingCostIntro - pe.cogsPerUnit - Math.round(pe.introPrice * pe.platformFeePercent / 100);
        const monthlyNet = pe.monthlyPrice - pe.shippingCostRecurring - pe.cogsPerUnit - Math.round(pe.monthlyPrice * pe.platformFeePercent / 100);
        const ltv = introNet + monthlyNet * Math.max(0, pe.expectedRetentionMonths - 1);
        breakEvenCpa = ltv;
      }

      res.json({
        scalingCurve,
        breakEvenCpa,
        targetCpa: Math.round(breakEvenCpa * 0.8),
        days,
      });
    } catch (error) {
      console.error("Marketing center CPA scaling error:", error);
      res.status(500).json({ error: "Kunne ikke hente CPA-skalering" });
    }
  });

  app.get("/api/admin/marketing-center/target-suggestions", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = getStartDate(days);

      const platformPerf = await db.select({
        platform: adSpend.platform,
        totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
        totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
        totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
        totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
      }).from(adSpend)
        .where(gte(adSpend.date, startDate))
        .groupBy(adSpend.platform);

      const suggestions = platformPerf.map(p => {
        const spend = Number(p.totalSpend);
        const clicks = Number(p.totalClicks);
        const impressions = Number(p.totalImpressions);
        const conversions = Number(p.totalConversions);
        const cpa = conversions > 0 ? Math.round(spend / conversions) : 0;
        const ctr = impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0;

        let recommendation = "Fortsett nåværende strategi";
        if (cpa > 0 && cpa < 200) recommendation = "Øk budsjett — god CPA";
        else if (cpa > 500) recommendation = "Optimaliser targeting — høy CPA";
        else if (ctr < 1) recommendation = "Test nye kreativtyper — lav CTR";

        return {
          platform: p.platform,
          spend,
          clicks,
          impressions,
          conversions,
          cpa,
          ctr,
          recommendation,
        };
      }).sort((a, b) => a.cpa - b.cpa);

      res.json({ suggestions, days });
    } catch (error) {
      console.error("Marketing center target suggestions error:", error);
      res.status(500).json({ error: "Kunne ikke hente targeting-forslag" });
    }
  });

  app.get("/api/admin/marketing-center/budget-recommendation", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = getStartDate(days);

      const [spendData] = await db.select({
        totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
        totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
      }).from(adSpend).where(gte(adSpend.date, startDate));

      const [convData] = await db.select({
        totalConversions: count(),
        totalRevenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions).where(gte(conversions.createdAt, startDate));

      const totalSpend = Number(spendData.totalSpend);
      const adConversions = Number(spendData.totalConversions);
      const totalConversions = Number(convData.totalConversions);
      const totalRevenue = Number(convData.totalRevenue);

      const economics = await db.select().from(productEconomics).limit(1);
      let breakEvenCpa = 0;
      let targetCpa = 0;
      if (economics.length > 0) {
        const pe = economics[0];
        const introNet = pe.introPrice - pe.shippingCostIntro - pe.cogsPerUnit - Math.round(pe.introPrice * pe.platformFeePercent / 100);
        const monthlyNet = pe.monthlyPrice - pe.shippingCostRecurring - pe.cogsPerUnit - Math.round(pe.monthlyPrice * pe.platformFeePercent / 100);
        const ltv = introNet + monthlyNet * Math.max(0, pe.expectedRetentionMonths - 1);
        breakEvenCpa = ltv;
        targetCpa = Math.round(ltv * 0.8);
      }

      const currentCpa = adConversions > 0 ? Math.round(totalSpend / adConversions) : 0;
      const roas = totalSpend > 0 ? Math.round((totalRevenue / totalSpend) * 100) / 100 : 0;
      const dailyBudget = Math.round(totalSpend / days);

      let action = "hold";
      let rationale = "Data utilstrekkelig for anbefaling";
      if (currentCpa > 0 && targetCpa > 0) {
        if (currentCpa <= targetCpa * 0.7) {
          action = "increase";
          rationale = `CPA (${currentCpa} kr) er godt under target (${targetCpa} kr). Anbefaler å øke budsjettet med 20-30%.`;
        } else if (currentCpa > breakEvenCpa) {
          action = "decrease";
          rationale = `CPA (${currentCpa} kr) er over break-even (${breakEvenCpa} kr). Anbefaler å redusere og optimalisere.`;
        } else {
          action = "hold";
          rationale = `CPA (${currentCpa} kr) er innenfor target (${targetCpa} kr). Fortsett nåværende budsjett.`;
        }
      }

      res.json({
        currentDailyBudget: dailyBudget,
        currentWeeklyBudget: dailyBudget * 7,
        currentCpa,
        targetCpa,
        breakEvenCpa,
        roas,
        totalSpend,
        totalConversions,
        totalRevenue,
        recommendation: { action, rationale },
        days,
      });
    } catch (error) {
      console.error("Marketing center budget recommendation error:", error);
      res.status(500).json({ error: "Kunne ikke hente budsjettanbefaling" });
    }
  });

  app.get("/api/admin/marketing-center/hypotheses", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const expId = experimentFilter(req.query);

      const insights = expId
        ? await db.select({
            insight: experimentInsights,
            experimentName: marketingExperiments.name,
          })
            .from(experimentInsights)
            .leftJoin(marketingExperiments, eq(experimentInsights.experimentId, marketingExperiments.id))
            .where(eq(experimentInsights.experimentId, expId))
            .orderBy(desc(experimentInsights.createdAt))
        : await db.select({
            insight: experimentInsights,
            experimentName: marketingExperiments.name,
          })
            .from(experimentInsights)
            .leftJoin(marketingExperiments, eq(experimentInsights.experimentId, marketingExperiments.id))
            .orderBy(desc(experimentInsights.createdAt))
            .limit(100);

      const allInsights = insights.map(r => ({
        ...r.insight,
        experimentName: r.experimentName,
      }));

      const hypotheses: { type: string; title: string; description: string; confidence: number; source: string }[] = [];

      const winners = allInsights.filter(i => i.insightType === "winner");
      const losers = allInsights.filter(i => i.insightType === "loser");
      const opportunities = allInsights.filter(i => i.insightType === "opportunity");

      if (winners.length > 0) {
        hypotheses.push({
          type: "confirmed",
          title: `${winners.length} vinnende strategier identifisert`,
          description: `Basert på ${winners.length} eksperimenter som nådde målene sine.`,
          confidence: 0.85,
          source: "experiment_data",
        });
      }

      if (losers.length > 0) {
        hypotheses.push({
          type: "disproven",
          title: `${losers.length} strategier som ikke fungerte`,
          description: `${losers.length} eksperimenter nådde ikke målene. Unngå å gjenta disse.`,
          confidence: 0.8,
          source: "experiment_data",
        });
      }

      if (opportunities.length > 0) {
        for (const opp of opportunities.slice(0, 5)) {
          hypotheses.push({
            type: "untested",
            title: opp.title || "Mulighet identifisert",
            description: opp.description || "",
            confidence: opp.confidence || 0.5,
            source: opp.experimentName || "ukjent",
          });
        }
      }

      res.json({
        hypotheses,
        insights: allInsights,
        experimentId: expId,
        days,
      });
    } catch (error) {
      console.error("Marketing center hypotheses error:", error);
      res.status(500).json({ error: "Kunne ikke hente hypoteser" });
    }
  });

  // Task #2115 — Markedsføringskalender med faktisk markedsføring.
  // Aggregerer events på tvers av kanaler for et gitt vindu (default måned).
  // Forsinket-flagget settes per type basert på status og start-tid.
  app.get("/api/admin/marketing-center/calendar-events", requireAdmin, async (req, res) => {
    try {
      const now = new Date();
      const yearRaw = Number(req.query.year);
      const monthRaw = Number(req.query.month);
      const year = Number.isFinite(yearRaw) && yearRaw >= 2000 && yearRaw <= 2100 ? yearRaw : now.getUTCFullYear();
      const month = Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12 ? monthRaw : now.getUTCMonth() + 1;
      const from = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
      const to = new Date(Date.UTC(year, month, 1, 0, 0, 0));

      type EventType = "content" | "ad_flight" | "message" | "live" | "experiment" | "campaign";
      interface CalendarEvent {
        id: string;
        type: EventType;
        title: string;
        start: string;
        end: string | null;
        status: string;
        overdue: boolean;
        link: string | null;
        sub?: string | null;
      }

      const events: CalendarEvent[] = [];
      const nowMs = now.getTime();
      const overlapsWindow = (start: Date | null, end: Date | null) => {
        const s = start ?? end;
        const e = end ?? start;
        if (!s || !e) return false;
        return s.getTime() < to.getTime() && e.getTime() >= from.getTime();
      };

      // Innhold — content_plan_items innenfor måneden.
      try {
        const plan = await db
          .select({ id: contentPlans.id })
          .from(contentPlans)
          .where(and(eq(contentPlans.year, year), eq(contentPlans.month, month)))
          .limit(1);
        if (plan.length > 0) {
          const items = await db
            .select()
            .from(contentPlanItems)
            .where(and(
              eq(contentPlanItems.planId, plan[0].id),
              gte(contentPlanItems.publishDate, from),
              lt(contentPlanItems.publishDate, to),
            ));
          for (const it of items) {
            const startMs = new Date(it.publishDate).getTime();
            const overdue = startMs < nowMs && it.status !== "published";
            events.push({
              id: `content:${it.id}`,
              type: "content",
              title: it.searchPhrase,
              start: new Date(it.publishDate).toISOString(),
              end: null,
              status: it.status,
              overdue,
              link: it.articleId ? `/admin/innhold/article-hub/${it.articleId}` : `/admin/blueprint/${it.id}`,
              sub: it.track ?? null,
            });
          }
        }
      } catch (err) {
        console.error("calendar-events content error:", err);
      }

      // Annonse-flighter — ad_campaigns med start_date eller end_date i vinduet.
      try {
        const flights = await db
          .select()
          .from(adCampaigns)
          .where(and(
            or(isNotNull(adCampaigns.startDate), isNotNull(adCampaigns.endDate)),
            or(
              and(isNotNull(adCampaigns.startDate), gte(adCampaigns.startDate, from), lt(adCampaigns.startDate, to)),
              and(isNotNull(adCampaigns.endDate), gte(adCampaigns.endDate, from), lt(adCampaigns.endDate, to)),
              and(
                isNotNull(adCampaigns.startDate),
                isNotNull(adCampaigns.endDate),
                lte(adCampaigns.startDate, from),
                gte(adCampaigns.endDate, to),
              ),
            ),
          ));
        for (const c of flights) {
          if (!overlapsWindow(c.startDate, c.endDate)) continue;
          const startMs = c.startDate ? new Date(c.startDate).getTime() : null;
          // Forsinket: skulle startet før nå men status er ikke aktiv (paused/draft/scheduled).
          const overdue = startMs !== null && startMs < nowMs && c.status !== "active" && c.status !== "completed" && c.status !== "ended";
          events.push({
            id: `ad_flight:${c.id}`,
            type: "ad_flight",
            title: c.name,
            start: (c.startDate ?? c.endDate ?? from).toISOString(),
            end: c.endDate ? new Date(c.endDate).toISOString() : null,
            status: c.status,
            overdue,
            link: `/admin/marked/kampanje-hub/${c.id}`,
            sub: c.platform ?? null,
          });
        }
      } catch (err) {
        console.error("calendar-events ad_flight error:", err);
      }

      // Planlagte meldings-sendinger — cross_channel_sends med scheduled_at.
      try {
        const sends = await db
          .select()
          .from(crossChannelSends)
          .where(and(
            isNotNull(crossChannelSends.scheduledAt),
            gte(crossChannelSends.scheduledAt, from),
            lt(crossChannelSends.scheduledAt, to),
          ));
        for (const s of sends) {
          const startMs = s.scheduledAt ? new Date(s.scheduledAt).getTime() : 0;
          const overdue = startMs < nowMs && s.status !== "sent" && s.status !== "sending";
          events.push({
            id: `message:${s.id}`,
            type: "message",
            title: s.name,
            start: new Date(s.scheduledAt as Date).toISOString(),
            end: null,
            status: s.status,
            overdue,
            link: `/admin/marked/kryss`,
            sub: Array.isArray(s.priority) ? (s.priority as string[]).join("/") : null,
          });
        }
      } catch (err) {
        console.error("calendar-events message error:", err);
      }

      // Live-events — live_shows med start_at i vinduet.
      try {
        const shows = await db
          .select()
          .from(liveShows)
          .where(and(gte(liveShows.startAt, from), lt(liveShows.startAt, to)));
        for (const sh of shows) {
          const startMs = new Date(sh.startAt).getTime();
          const overdue = startMs < nowMs && sh.status === "scheduled";
          events.push({
            id: `live:${sh.id}`,
            type: "live",
            title: sh.title,
            start: new Date(sh.startAt).toISOString(),
            end: sh.endAt ? new Date(sh.endAt).toISOString() : null,
            status: sh.status,
            overdue,
            link: `/admin/marked/live`,
            sub: sh.discountCode ?? null,
          });
        }
      } catch (err) {
        console.error("calendar-events live error:", err);
      }

      // Eksperiment-vinduer — marketing_experiments.
      try {
        const exps = await db
          .select()
          .from(marketingExperiments)
          .where(or(
            and(isNotNull(marketingExperiments.startDate), gte(marketingExperiments.startDate, from), lt(marketingExperiments.startDate, to)),
            and(isNotNull(marketingExperiments.endDate), gte(marketingExperiments.endDate, from), lt(marketingExperiments.endDate, to)),
            and(
              isNotNull(marketingExperiments.startDate),
              isNotNull(marketingExperiments.endDate),
              lte(marketingExperiments.startDate, from),
              gte(marketingExperiments.endDate, to),
            ),
          ));
        for (const e of exps) {
          if (!overlapsWindow(e.startDate, e.endDate)) continue;
          const startMs = e.startDate ? new Date(e.startDate).getTime() : null;
          const overdue = startMs !== null && startMs < nowMs && e.status === "planned";
          events.push({
            id: `experiment:${e.id}`,
            type: "experiment",
            title: e.name,
            start: (e.startDate ?? e.endDate ?? from).toISOString(),
            end: e.endDate ? new Date(e.endDate).toISOString() : null,
            status: e.status,
            overdue,
            link: `/admin/marked/abtest`,
            sub: e.utmCampaign ?? null,
          });
        }
      } catch (err) {
        console.error("calendar-events experiment error:", err);
      }

      // Store kampanje-perioder — subscription_campaigns med valid_from/valid_until.
      try {
        const camps = await db
          .select()
          .from(subscriptionCampaigns)
          .where(or(
            and(isNotNull(subscriptionCampaigns.validFrom), gte(subscriptionCampaigns.validFrom, from), lt(subscriptionCampaigns.validFrom, to)),
            and(isNotNull(subscriptionCampaigns.validUntil), gte(subscriptionCampaigns.validUntil, from), lt(subscriptionCampaigns.validUntil, to)),
            and(
              isNotNull(subscriptionCampaigns.validFrom),
              isNotNull(subscriptionCampaigns.validUntil),
              lte(subscriptionCampaigns.validFrom, from),
              gte(subscriptionCampaigns.validUntil, to),
            ),
          ));
        for (const c of camps) {
          if (!overlapsWindow(c.validFrom, c.validUntil)) continue;
          const startMs = c.validFrom ? new Date(c.validFrom).getTime() : null;
          const overdue = startMs !== null && startMs < nowMs && c.status !== "active";
          events.push({
            id: `campaign:${c.id}`,
            type: "campaign",
            title: c.name,
            start: (c.validFrom ?? c.validUntil ?? from).toISOString(),
            end: c.validUntil ? new Date(c.validUntil).toISOString() : null,
            status: c.status,
            overdue,
            link: `/admin/marked/kamp`,
            sub: c.slug,
          });
        }
      } catch (err) {
        console.error("calendar-events campaign error:", err);
      }

      events.sort((a, b) => a.start.localeCompare(b.start));

      res.json({
        year,
        month,
        from: from.toISOString(),
        to: to.toISOString(),
        events,
      });
    } catch (error) {
      console.error("Marketing center calendar-events error:", error);
      res.status(500).json({ error: "Kunne ikke hente kalender-events" });
    }
  });
}
