import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import {
  articles, categories, pageViews, sessions, conversions, orders,
  keywordRankings, keywordSuggestions, contentTuningLog, pipelineSettings,
  systemEvents, dashboardGoals
} from "@shared/schema";
import { eq, and, gte, lte, sql, desc, asc, count, sum, avg, ne, isNotNull, inArray } from "drizzle-orm";
import { z } from "zod";
import { logger } from "../logger";

const systemEventSchema = z.object({
  type: z.string().min(1, "type er påkrevd").max(100),
  title: z.string().min(1, "title er påkrevd").max(500),
  detail: z.string().max(5000).optional().nullable(),
  severity: z.enum(["info", "warning", "error", "critical"]).optional().nullable(),
});

const createGoalSchema = z.object({
  name: z.string().min(1, "name er påkrevd").max(200),
  metric: z.string().min(1, "metric er påkrevd").max(100),
  targetValue: z.union([z.number(), z.string().transform(v => parseFloat(v))]).refine(v => !isNaN(v), "targetValue må være et tall"),
  period: z.enum(["daily", "weekly", "monthly", "quarterly"]).optional().default("monthly"),
});

const updateGoalSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  targetValue: z.union([z.number(), z.string().transform(v => parseFloat(v))]).optional(),
  active: z.boolean().optional(),
});

interface StructureInsight {
  pattern: string;
  avgConversionRate: number;
  articleCount: number;
  recommendation: string;
}

interface TopicInsight {
  category: string;
  avgSeoScore: number;
  avgLlmScore: number;
  avgReadability: number;
  articleCount: number;
  totalViews: number;
  avgConversion: number;
}

interface Weakness {
  type: string;
  severity: "critical" | "high" | "medium" | "low";
  description: string;
  affectedArticles: number;
  suggestion: string;
}

function determinePhase(publishedCount: number, weeksActive: number): string {
  if (publishedCount < 10 || weeksActive < 4) return "cold_start";
  if (publishedCount < 30 || weeksActive < 12) return "learning";
  return "optimizing";
}

export function registerContentIntelligenceRoutes(app: Express) {

  app.get("/api/admin/pipeline/content-intelligence", requireAdmin, async (_req, res) => {
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);

      const allArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        status: articles.status,
        categoryId: articles.categoryId,
        seoScore: articles.seoScore,
        readabilityScore: articles.readabilityScore,
        llmScore: articles.llmScore,
        views: articles.views,
        content: articles.content,
        publishedAt: articles.publishedAt,
        createdAt: articles.createdAt,
      }).from(articles);

      const published = allArticles.filter(a => a.status === "published");
      const firstPublished = published.reduce((min, a) => {
        const d = a.publishedAt || a.createdAt;
        return d && (!min || d < min) ? d : min;
      }, null as Date | null);
      const weeksActive = firstPublished
        ? Math.floor((Date.now() - firstPublished.getTime()) / (7 * 86400000))
        : 0;
      const phase = determinePhase(published.length, weeksActive);

      const allCategories = await db.select().from(categories);
      const catMap = new Map(allCategories.map(c => [c.id, c.name]));

      const recentViews = await db.select({
        url: pageViews.url,
        cnt: count(),
      }).from(pageViews)
        .where(gte(pageViews.createdAt, thirtyDaysAgo))
        .groupBy(pageViews.url);

      const viewsByUrl = new Map(recentViews.map(v => [v.url, Number(v.cnt)]));

      const recentConversions = await db.select({
        landingPage: sessions.landingPage,
        cnt: count(),
      }).from(conversions)
        .innerJoin(sessions, eq(conversions.sessionId, sessions.id))
        .where(gte(conversions.createdAt, thirtyDaysAgo))
        .groupBy(sessions.landingPage);

      const convByLanding = new Map(recentConversions.map(c => [c.landingPage, Number(c.cnt)]));

      const topicInsights: TopicInsight[] = [];
      const catGroups = new Map<string, typeof published>();
      for (const art of published) {
        const catName = art.categoryId ? (catMap.get(art.categoryId) || "Ukategorisert") : "Ukategorisert";
        if (!catGroups.has(catName)) catGroups.set(catName, []);
        catGroups.get(catName)!.push(art);
      }

      for (const [catName, arts] of catGroups) {
        const seoScores = arts.filter(a => a.seoScore).map(a => a.seoScore!);
        const llmScores = arts.filter(a => a.llmScore).map(a => a.llmScore!);
        const readScores = arts.filter(a => a.readabilityScore).map(a => a.readabilityScore!);

        let totalViews = 0;
        let totalConv = 0;
        for (const art of arts) {
          const artUrl = `/artikkel/${art.slug}`;
          totalViews += viewsByUrl.get(artUrl) || art.views || 0;
          totalConv += convByLanding.get(artUrl) || 0;
        }

        topicInsights.push({
          category: catName,
          avgSeoScore: seoScores.length ? Math.round(seoScores.reduce((a, b) => a + b, 0) / seoScores.length) : 0,
          avgLlmScore: llmScores.length ? Math.round(llmScores.reduce((a, b) => a + b, 0) / llmScores.length) : 0,
          avgReadability: readScores.length ? Math.round(readScores.reduce((a, b) => a + b, 0) / readScores.length) : 0,
          articleCount: arts.length,
          totalViews,
          avgConversion: totalViews > 0 ? Math.round((totalConv / totalViews) * 10000) / 100 : 0,
        });
      }

      const structureInsights: StructureInsight[] = [];
      const wordCountBuckets: Record<string, { articles: typeof published; convRate: number }> = {};

      for (const art of published) {
        const wordCount = art.content ? art.content.split(/\s+/).length : 0;
        let bucket: string;
        if (wordCount < 800) bucket = "Kort (<800 ord)";
        else if (wordCount < 1400) bucket = "Middels (800-1400 ord)";
        else if (wordCount < 2000) bucket = "Lang (1400-2000 ord)";
        else bucket = "Dybdeartikkel (2000+ ord)";

        if (!wordCountBuckets[bucket]) wordCountBuckets[bucket] = { articles: [], convRate: 0 };
        wordCountBuckets[bucket].articles.push(art);
      }

      for (const [bucket, data] of Object.entries(wordCountBuckets)) {
        let totalViews = 0, totalConv = 0;
        for (const art of data.articles) {
          const artUrl = `/artikkel/${art.slug}`;
          totalViews += viewsByUrl.get(artUrl) || art.views || 0;
          totalConv += convByLanding.get(artUrl) || 0;
        }
        const convRate = totalViews > 0 ? Math.round((totalConv / totalViews) * 10000) / 100 : 0;

        let recommendation = "";
        if (convRate > 2) recommendation = "Denne lengden konverterer godt — produser flere";
        else if (convRate > 0.5) recommendation = "God balanse, men test dypere innhold";
        else recommendation = "Vurder å forbedre CTA-plassering eller endre struktur";

        structureInsights.push({
          pattern: bucket,
          avgConversionRate: convRate,
          articleCount: data.articles.length,
          recommendation,
        });
      }

      const weaknesses: Weakness[] = [];

      const lowSeo = published.filter(a => a.seoScore !== null && a.seoScore < 50);
      if (lowSeo.length > 0) {
        weaknesses.push({
          type: "low_seo_score",
          severity: lowSeo.length > 5 ? "critical" : "high",
          description: `${lowSeo.length} artikler har SEO-score under 50`,
          affectedArticles: lowSeo.length,
          suggestion: "Forbedre meta-titler, meta-beskrivelser og interne lenker",
        });
      }

      const noLlm = published.filter(a => !a.llmScore || a.llmScore < 40);
      if (noLlm.length > 0) {
        weaknesses.push({
          type: "low_llm_optimization",
          severity: noLlm.length > 5 ? "high" : "medium",
          description: `${noLlm.length} artikler er dårlig optimalisert for AI-søk`,
          affectedArticles: noLlm.length,
          suggestion: "Legg til direkte svar, definisjoner og FAQ-schema",
        });
      }

      const noImages = published.filter(a => !a.content?.includes("<img") && !a.content?.includes("!["));
      if (noImages.length > 0) {
        weaknesses.push({
          type: "missing_images",
          severity: "medium",
          description: `${noImages.length} artikler mangler bilder`,
          affectedArticles: noImages.length,
          suggestion: "Legg til relevante bilder med alt-tekst for SEO og brukeropplevelse",
        });
      }

      const shortArticles = published.filter(a => a.content && a.content.split(/\s+/).length < 600);
      if (shortArticles.length > 0) {
        weaknesses.push({
          type: "thin_content",
          severity: shortArticles.length > 3 ? "high" : "medium",
          description: `${shortArticles.length} artikler har under 600 ord`,
          affectedArticles: shortArticles.length,
          suggestion: "Utvid med mer dybde, eksempler og kildehenvisninger",
        });
      }

      res.json({
        phase,
        weeksActive,
        publishedCount: published.length,
        totalArticles: allArticles.length,
        structureInsights: structureInsights.sort((a, b) => b.avgConversionRate - a.avgConversionRate),
        topicInsights: topicInsights.sort((a, b) => b.avgConversion - a.avgConversion),
        weaknesses: weaknesses.sort((a, b) => {
          const sev = { critical: 0, high: 1, medium: 2, low: 3 };
          return sev[a.severity] - sev[b.severity];
        }),
      });
    } catch (error) {
      console.error("Content intelligence error:", error);
      res.status(500).json({ error: "Kunne ikke generere innholdsintelligens" });
    }
  });

  app.get("/api/admin/system-health", requireAdmin, async (_req, res) => {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 86400000);

      const [latestArticle] = await db.select({
        title: articles.title,
        publishedAt: articles.publishedAt,
      }).from(articles)
        .where(eq(articles.status, "published"))
        .orderBy(desc(articles.publishedAt))
        .limit(1);

      const [latestRanking] = await db.select({
        checkedAt: keywordRankings.checkedAt,
      }).from(keywordRankings)
        .orderBy(desc(keywordRankings.checkedAt))
        .limit(1);

      const [settingsRow] = await db.select().from(pipelineSettings).limit(1);

      const [recentOrderCount] = await db.select({
        cnt: count(),
      }).from(orders)
        .where(gte(orders.createdAt, oneDayAgo));

      res.json({
        wooSync: {
          status: Number(recentOrderCount?.cnt || 0) > 0 ? "ok" : "warning",
          lastSync: null,
          ordersPast24h: Number(recentOrderCount?.cnt || 0),
        },
        contentEngine: {
          status: settingsRow ? "ok" : "inactive",
          lastArticle: latestArticle ? {
            title: latestArticle.title,
            publishedAt: latestArticle.publishedAt,
          } : null,
        },
        rankTracking: {
          status: latestRanking ? "ok" : "inactive",
          lastCheck: latestRanking?.checkedAt || null,
        },
        scheduler: {
          status: "ok",
        },
      });
    } catch (error) {
      console.error("System health error:", error);
      res.status(500).json({ error: "Kunne ikke hente systemhelse" });
    }
  });

  app.get("/api/admin/system-events", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 10, 50);
      const events = await db.select().from(systemEvents)
        .orderBy(desc(systemEvents.createdAt))
        .limit(limit);
      res.json(events);
    } catch (error) {
      console.error("System events error:", error);
      res.status(500).json({ error: "Kunne ikke hente hendelser" });
    }
  });

  app.post("/api/admin/system-events", requireAdmin, async (req, res) => {
    try {
      const parsed = systemEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const [event] = await db.insert(systemEvents).values(parsed.data).returning();
      res.json(event);
    } catch (error) {
      logger.error("ContentIntelligence", "Create system event error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette hendelse" });
    }
  });

  app.get("/api/admin/dashboard-goals", requireAdmin, async (_req, res) => {
    try {
      const goals = await db.select().from(dashboardGoals).where(eq(dashboardGoals.active, true));
      res.json(goals);
    } catch (error) {
      console.error("Dashboard goals error:", error);
      res.status(500).json({ error: "Kunne ikke hente mål" });
    }
  });

  app.post("/api/admin/dashboard-goals", requireAdmin, async (req, res) => {
    try {
      const parsed = createGoalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const [goal] = await db.insert(dashboardGoals).values({
        name: parsed.data.name,
        metric: parsed.data.metric,
        targetValue: parsed.data.targetValue as number,
        period: parsed.data.period,
      }).returning();
      res.json(goal);
    } catch (error) {
      logger.error("ContentIntelligence", "Create goal error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette mål" });
    }
  });

  app.put("/api/admin/dashboard-goals/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = updateGoalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const updates: Record<string, any> = {};
      if (parsed.data.name !== undefined) updates.name = parsed.data.name;
      if (parsed.data.targetValue !== undefined) updates.targetValue = parsed.data.targetValue;
      if (parsed.data.active !== undefined) updates.active = parsed.data.active;
      const [goal] = await db.update(dashboardGoals).set(updates).where(eq(dashboardGoals.id, req.params.id)).returning();
      res.json(goal);
    } catch (error) {
      logger.error("ContentIntelligence", "Update goal error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere mål" });
    }
  });

  app.delete("/api/admin/dashboard-goals/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(dashboardGoals).where(eq(dashboardGoals.id, req.params.id));
      res.json({ ok: true });
    } catch (error) {
      console.error("Delete goal error:", error);
      res.status(500).json({ error: "Kunne ikke slette mål" });
    }
  });

  app.get("/api/admin/content-tuning-log", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
      const logs = await db.select().from(contentTuningLog)
        .orderBy(desc(contentTuningLog.appliedAt))
        .limit(limit);
      res.json(logs);
    } catch (error) {
      console.error("Content tuning log error:", error);
      res.status(500).json({ error: "Kunne ikke hente auto-tuning logg" });
    }
  });

  app.get("/api/admin/integration-status", requireAdmin, async (_req, res) => {
    try {
      const siteDomain = process.env.SITE_DOMAIN || "betakaroten.pro";
      const siteUrl = process.env.SITE_URL || `https://${siteDomain}`;

      const hasWoo = !!(process.env.WOO_KEY && process.env.WOO_SECRET);
      const hasDataForSEO = !!(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD);
      const hasOpenAI = !!process.env.OPENAI_API_KEY;
      const hasAnthropic = !!process.env.ANTHROPIC_API_KEY;
      const hasPexels = !!process.env.PEXELS_API_KEY;
      const hasGoogleAds = !!(process.env.GOOGLE_ADS_CLIENT_ID && process.env.GOOGLE_ADS_DEVELOPER_TOKEN);
      const hasResend = !!process.env.RESEND_API_KEY;

      const services = [
        { name: "WooCommerce", key: "woocommerce", configured: hasWoo, description: "E-handel og ordrehåndtering" },
        { name: "DataForSEO", key: "dataforseo", configured: hasDataForSEO, description: "Søkeord- og rangeringsdata" },
        { name: "OpenAI", key: "openai", configured: hasOpenAI, description: "FAQ-matching og AI-assistanse" },
        { name: "Anthropic Claude", key: "anthropic", configured: hasAnthropic, description: "Innholdsproduksjon" },
        { name: "Pexels", key: "pexels", configured: hasPexels, description: "Stockbilder" },
        { name: "Google Ads", key: "google_ads", configured: hasGoogleAds, description: "Annonsekampanjer" },
        { name: "Resend", key: "resend", configured: hasResend, description: "E-postutsendelse" },
      ];

      res.json({
        domain: siteDomain,
        siteUrl,
        services,
        activeCount: services.filter(s => s.configured).length,
        totalCount: services.length,
      });
    } catch (error) {
      console.error("Integration status error:", error);
      res.status(500).json({ error: "Kunne ikke hente integrasjonsstatus" });
    }
  });

  app.get("/api/admin/keyword-rankings/article/:articleId", requireAdmin, async (req, res) => {
    try {
      const rankings = await db.select().from(keywordRankings)
        .where(eq(keywordRankings.articleId, req.params.articleId))
        .orderBy(desc(keywordRankings.checkedAt))
        .limit(100);
      res.json(rankings);
    } catch (error) {
      console.error("Article rankings error:", error);
      res.status(500).json({ error: "Kunne ikke hente artikkelrangeringer" });
    }
  });

  app.get("/api/admin/keyword-rankings/daily-summary", requireAdmin, async (req, res) => {
    try {
      const days = Math.min(parseInt(req.query.days as string) || 7, 90);
      const since = new Date(Date.now() - days * 86400000);

      const rankings = await db.select({
        date: sql<string>`DATE(${keywordRankings.checkedAt})`,
        totalKeywords: count(),
        avgPosition: avg(keywordRankings.position),
        improved: sql<number>`COUNT(CASE WHEN ${keywordRankings.position} < ${keywordRankings.previousPosition} THEN 1 END)`,
        declined: sql<number>`COUNT(CASE WHEN ${keywordRankings.position} > ${keywordRankings.previousPosition} THEN 1 END)`,
        unchanged: sql<number>`COUNT(CASE WHEN ${keywordRankings.position} = ${keywordRankings.previousPosition} THEN 1 END)`,
      }).from(keywordRankings)
        .where(gte(keywordRankings.checkedAt, since))
        .groupBy(sql`DATE(${keywordRankings.checkedAt})`)
        .orderBy(desc(sql`DATE(${keywordRankings.checkedAt})`));

      res.json(rankings);
    } catch (error) {
      console.error("Daily summary error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglig oppsummering" });
    }
  });
}
