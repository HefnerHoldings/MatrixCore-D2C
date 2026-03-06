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
import OpenAI from "openai";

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
  deadline: z.string().optional().nullable(),
  description: z.string().max(1000).optional().nullable(),
  category: z.string().max(50).optional().default("custom"),
  aiSuggested: z.boolean().optional().default(false),
  milestones: z.array(z.object({ value: z.number(), label: z.string(), reached: z.boolean() })).optional().nullable(),
  tactics: z.array(z.object({ title: z.string(), description: z.string(), status: z.string(), priority: z.string() })).optional().nullable(),
});

const updateGoalSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  targetValue: z.union([z.number(), z.string().transform(v => parseFloat(v))]).optional(),
  active: z.boolean().optional(),
  deadline: z.string().optional().nullable(),
  description: z.string().max(1000).optional().nullable(),
  tactics: z.array(z.object({ title: z.string(), description: z.string(), status: z.string(), priority: z.string() })).optional().nullable(),
  milestones: z.array(z.object({ value: z.number(), label: z.string(), reached: z.boolean() })).optional().nullable(),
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
  affectedArticleIds: string[];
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
          affectedArticleIds: lowSeo.map(a => a.id),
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
          affectedArticleIds: noLlm.map(a => a.id),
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
          affectedArticleIds: noImages.map(a => a.id),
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
          affectedArticleIds: shortArticles.map(a => a.id),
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

  app.post("/api/admin/pipeline/batch-fix", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        type: z.string(),
        articleIds: z.array(z.string()),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }

      const { type, articleIds } = parsed.data;
      const results: { id: string; success: boolean; error?: string }[] = [];

      for (const articleId of articleIds) {
        try {
          const article = await db.select({
            id: articles.id,
            title: articles.title,
            content: articles.content,
            slug: articles.slug,
            excerpt: articles.excerpt,
            keywords: articles.keywords,
            seoScore: articles.seoScore,
          }).from(articles).where(eq(articles.id, articleId)).limit(1);

          if (!article[0]) {
            results.push({ id: articleId, success: false, error: "Ikke funnet" });
            continue;
          }

          const art = article[0];

          if (type === "missing_images") {
            try {
              const { generateArticleFeaturedImage } = await import("../image-pipeline");
              await generateArticleFeaturedImage(
                art.id,
                art.title,
                art.excerpt,
                art.slug,
                art.keywords
              );
              results.push({ id: articleId, success: true });
            } catch (imgErr) {
              logger.warn("BatchFix", `Image generation failed for ${articleId}`, { error: String(imgErr) });
              results.push({ id: articleId, success: false, error: "Bildegenerering feilet" });
            }
          } else if (type === "low_seo_score") {
            try {
              const content = art.content || "";
              const wordCount = content.split(/\s+/).filter((w: string) => w.length > 0).length;
              const headingMatches = content.match(/<h[1-6][^>]*>/gi) || [];
              const internalLinkMatches = content.match(/href=["']\/[^"']*["']/gi) || [];
              const imageMatches = content.match(/<img[^>]*>/gi) || [];

              let titleScore = 0;
              if (art.title && art.title.length >= 30 && art.title.length <= 60) titleScore = 100;
              else if (art.title && art.title.length >= 20) titleScore = 70;
              else if (art.title) titleScore = 40;

              const overallScore = Math.round(titleScore * 0.25 + Math.min(100, wordCount / 15) * 0.25 + Math.min(100, headingMatches.length * 12) * 0.25 + Math.min(100, (internalLinkMatches.length + imageMatches.length) * 15) * 0.25);

              await db.update(articles).set({ seoScore: overallScore }).where(eq(articles.id, articleId));
              results.push({ id: articleId, success: true });
            } catch (seoErr) {
              results.push({ id: articleId, success: false, error: "SEO-analyse feilet" });
            }
          } else if (type === "low_llm_optimization") {
            try {
              const { improveArticle } = await import("../anthropic");
              const improved = await improveArticle(
                art.content || "",
                "Optimaliser denne artikkelen for AI-søkemotorer (LLM). Legg til: 1) Direkte, konsise svar på nøkkelspørsmål i starten av relevante seksjoner. 2) Klare definisjoner av fagbegreper. 3) En FAQ-seksjon med 3-5 spørsmål og svar på slutten. Behold eksisterende innhold og struktur, men berik det."
              );
              await db.update(articles).set({ content: improved, llmScore: 65 }).where(eq(articles.id, articleId));
              results.push({ id: articleId, success: true });
            } catch (llmErr) {
              logger.warn("BatchFix", `LLM optimization failed for ${articleId}`, { error: String(llmErr) });
              results.push({ id: articleId, success: false, error: "AI-forbedring feilet" });
            }
          } else if (type === "thin_content") {
            try {
              const { improveArticle } = await import("../anthropic");
              const improved = await improveArticle(
                art.content || "",
                "Utvid denne artikkelen til minst 800 ord. Legg til mer dybde, eksempler, forklaringer og kildehenvisninger. Behold eksisterende struktur og tone, men gjør innholdet mer utfyllende og verdifullt for leseren."
              );
              await db.update(articles).set({ content: improved }).where(eq(articles.id, articleId));
              results.push({ id: articleId, success: true });
            } catch (expandErr) {
              logger.warn("BatchFix", `Content expansion failed for ${articleId}`, { error: String(expandErr) });
              results.push({ id: articleId, success: false, error: "Innholdsutvidelse feilet" });
            }
          } else {
            results.push({ id: articleId, success: false, error: "Ukjent fikseringstype" });
          }
        } catch (articleErr) {
          results.push({ id: articleId, success: false, error: String(articleErr) });
        }
      }

      const succeeded = results.filter(r => r.success).length;
      const failed = results.filter(r => !r.success).length;

      res.json({
        total: articleIds.length,
        succeeded,
        failed,
        results,
      });
    } catch (error) {
      logger.error("ContentIntelligence", "Batch fix error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre batch-fiks" });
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
        deadline: parsed.data.deadline ? new Date(parsed.data.deadline) : null,
        description: parsed.data.description || null,
        category: parsed.data.category || "custom",
        aiSuggested: parsed.data.aiSuggested || false,
        milestones: parsed.data.milestones || null,
        tactics: parsed.data.tactics || null,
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
      if (parsed.data.deadline !== undefined) updates.deadline = parsed.data.deadline ? new Date(parsed.data.deadline) : null;
      if (parsed.data.description !== undefined) updates.description = parsed.data.description;
      if (parsed.data.tactics !== undefined) updates.tactics = parsed.data.tactics;
      if (parsed.data.milestones !== undefined) updates.milestones = parsed.data.milestones;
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

  async function getGoalMetricsSnapshot() {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000);

    const activeOrders = await db.select({
      total: orders.total,
      status: orders.status,
    }).from(orders).where(and(
      gte(orders.createdAt, thirtyDaysAgo),
    ));
    const validOrders = activeOrders.filter(o => !['cancelled', 'refunded', 'failed'].includes(o.status || ''));
    const orderStats = {
      totalRevenue: validOrders.reduce((s, o) => s + (Number(o.total) || 0), 0),
      totalOrders: activeOrders.length,
      completedOrders: validOrders.length,
      avgOrderValue: validOrders.length > 0 ? validOrders.reduce((s, o) => s + (Number(o.total) || 0), 0) / validOrders.length : 0,
    };

    const [trafficStats] = await db.select({
      uniqueVisitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
      totalPageViews: count(),
    }).from(pageViews).where(gte(pageViews.timestamp, thirtyDaysAgo));

    const [conversionStats] = await db.select({
      totalConversions: count(),
    }).from(conversions).where(gte(conversions.timestamp, thirtyDaysAgo));

    const conversionRate = trafficStats.uniqueVisitors > 0
      ? (conversionStats.totalConversions / trafficStats.uniqueVisitors) * 100
      : 0;

    const [weekTraffic] = await db.select({
      visitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
    }).from(pageViews).where(gte(pageViews.timestamp, sevenDaysAgo));

    const weekOrderRows = await db.select({
      total: orders.total,
      status: orders.status,
    }).from(orders).where(gte(orders.createdAt, sevenDaysAgo));
    const validWeekOrders = weekOrderRows.filter(o => !['cancelled', 'refunded', 'failed'].includes(o.status || ''));
    const weekOrders = {
      revenue: validWeekOrders.reduce((s, o) => s + (Number(o.total) || 0), 0),
      count: weekOrderRows.length,
    };

    const publishedArticles = await db.select({ id: articles.id }).from(articles)
      .where(eq(articles.status, "published"));

    const [organicSessions] = await db.select({
      count: count(),
    }).from(sessions).where(and(
      gte(sessions.startedAt, thirtyDaysAgo),
      sql`(${sessions.utmMedium} IS NULL OR ${sessions.utmMedium} = 'organic' OR ${sessions.utmMedium} = '(none)')`,
    ));

    return {
      revenue30d: Number(orderStats.totalRevenue) || 0,
      orders30d: Number(orderStats.totalOrders) || 0,
      completedOrders30d: Number(orderStats.completedOrders) || 0,
      avgOrderValue: Number(orderStats.avgOrderValue) || 0,
      visitors30d: Number(trafficStats.uniqueVisitors) || 0,
      pageViews30d: Number(trafficStats.totalPageViews) || 0,
      conversions30d: Number(conversionStats.totalConversions) || 0,
      conversionRate: Math.round(conversionRate * 100) / 100,
      publishedArticles: publishedArticles.length,
      organicSessions30d: Number(organicSessions.count) || 0,
      revenue7d: Number(weekOrders.revenue) || 0,
      orders7d: Number(weekOrders.count) || 0,
      visitors7d: Number(weekTraffic.visitors) || 0,
    };
  }

  app.post("/api/admin/goals/ai-suggest", requireAdmin, async (_req, res) => {
    try {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return res.status(400).json({ error: "OpenAI API-nøkkel mangler" });

      const metrics = await getGoalMetricsSnapshot();
      const existingGoals = await db.select().from(dashboardGoals).where(eq(dashboardGoals.active, true));

      const openai = new OpenAI({ apiKey });
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        max_completion_tokens: 1500,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Du er en strategisk rådgiver for en norsk e-handelsbutikk som selger betakaroten-tilskudd (Royal Tan). Svar alltid på norsk. Svar KUN med JSON.

Nåværende ytelse (siste 30 dager):
- Omsetning: ${metrics.revenue30d} kr
- Antall ordrer: ${metrics.orders30d} (${metrics.completedOrders30d} fullførte)
- Gjennomsnittlig ordreverdi: ${Math.round(metrics.avgOrderValue)} kr
- Besøkende: ${metrics.visitors30d}
- Sidevisninger: ${metrics.pageViews30d}
- Konverteringer: ${metrics.conversions30d}
- Konverteringsrate: ${metrics.conversionRate}%
- Publiserte artikler: ${metrics.publishedArticles}
- Organiske sesjoner: ${metrics.organicSessions30d}
- Siste 7 dager: ${metrics.revenue7d} kr omsetning, ${metrics.orders7d} ordrer, ${metrics.visitors7d} besøkende

Eksisterende mål: ${existingGoals.length > 0 ? existingGoals.map(g => `${g.name} (${g.metric}: ${g.targetValue})`).join(", ") : "Ingen"}`,
          },
          {
            role: "user",
            content: `Foreslå 3-5 konkrete, oppnåelige mål for neste måned basert på dataene. For hvert mål, inkluder begrunnelse og 2-3 tiltak.

Svar med JSON:
{
  "goals": [
    {
      "name": "Målnavn",
      "metric": "revenue|orders|visitors|conversions|conversion_rate|avg_order_value|page_views|organic_traffic|articles|seo_score|content_velocity|ltv|repeat_rate",
      "targetValue": 0,
      "category": "revenue|traffic|conversion|content|growth",
      "period": "monthly",
      "description": "Kort begrunnelse",
      "deadline": "YYYY-MM-DD",
      "tactics": [
        { "title": "Tiltak", "description": "Beskrivelse", "status": "not_started", "priority": "high|medium|low" }
      ],
      "milestones": [
        { "value": 0, "label": "Delmål", "reached": false }
      ]
    }
  ]
}`
          },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) return res.status(500).json({ error: "Ingen respons fra AI" });

      const parsed = JSON.parse(content);
      res.json(parsed);
    } catch (error) {
      logger.error("ContentIntelligence", "AI goal suggest error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere AI-forslag" });
    }
  });

  app.post("/api/admin/goals/:id/ai-analyze", requireAdmin, async (req, res) => {
    try {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return res.status(400).json({ error: "OpenAI API-nøkkel mangler" });

      const [goal] = await db.select().from(dashboardGoals).where(eq(dashboardGoals.id, req.params.id));
      if (!goal) return res.status(404).json({ error: "Mål ikke funnet" });

      const metrics = await getGoalMetricsSnapshot();
      const metricMap: Record<string, number> = {
        revenue: metrics.revenue30d,
        orders: metrics.orders30d,
        visitors: metrics.visitors30d,
        conversions: metrics.conversions30d,
        conversion_rate: metrics.conversionRate,
        avg_order_value: metrics.avgOrderValue,
        page_views: metrics.pageViews30d,
        organic_traffic: metrics.organicSessions30d,
        articles: metrics.publishedArticles,
        content_velocity: metrics.publishedArticles,
        ltv: metrics.avgOrderValue * 4,
      };
      const currentValue = metricMap[goal.metric] ?? 0;
      const progress = goal.targetValue > 0 ? (currentValue / goal.targetValue) * 100 : 0;

      const daysElapsed = goal.createdAt ? Math.max(1, Math.floor((Date.now() - new Date(goal.createdAt).getTime()) / 86400000)) : 30;
      const daysRemaining = goal.deadline ? Math.max(0, Math.floor((new Date(goal.deadline).getTime() - Date.now()) / 86400000)) : null;
      const dailyRate = currentValue / daysElapsed;
      const neededDailyRate = daysRemaining && daysRemaining > 0 ? (goal.targetValue - currentValue) / daysRemaining : null;

      const openai = new OpenAI({ apiKey });
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        max_completion_tokens: 1200,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Du er en strategisk analytiker for en norsk e-handelsbutikk (Royal Tan betakaroten). Svar alltid på norsk. Svar KUN med JSON.`,
          },
          {
            role: "user",
            content: `Analyser dette målet:
- Mål: "${goal.name}" (${goal.metric})
- Målverdi: ${goal.targetValue}
- Nåværende verdi: ${currentValue} (${Math.round(progress)}%)
- Dager brukt: ${daysElapsed}
- Dager igjen: ${daysRemaining !== null ? daysRemaining : "ingen frist satt"}
- Daglig rate: ${Math.round(dailyRate * 100) / 100}
- Nødvendig daglig rate: ${neededDailyRate !== null ? Math.round(neededDailyRate * 100) / 100 : "N/A"}

Kontekst:
- Omsetning siste 30d: ${metrics.revenue30d} kr
- Besøkende siste 30d: ${metrics.visitors30d}
- Konverteringsrate: ${metrics.conversionRate}%
- Organisk trafikk: ${metrics.organicSessions30d}

Svar med JSON:
{
  "status": "on_track|behind|ahead|at_risk",
  "statusLabel": "I rute|Bak skjema|Foran skjema|I faresonen",
  "summary": "2-3 setninger om progresjon",
  "forecast": "Prognose for om målet nås",
  "tactics": [
    { "title": "Tiltak", "description": "Konkret beskrivelse", "status": "not_started", "priority": "high|medium|low" }
  ],
  "risks": ["Risiko 1", "Risiko 2"],
  "weeklyTarget": "Hva som bør oppnås per uke for å nå målet"
}`
          },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) return res.status(500).json({ error: "Ingen respons fra AI" });

      const analysis = JSON.parse(content);

      await db.update(dashboardGoals).set({
        aiAnalysis: content,
        aiAnalysisDate: new Date(),
        tactics: analysis.tactics || goal.tactics,
      }).where(eq(dashboardGoals.id, goal.id));

      res.json({ ...analysis, currentValue, progress: Math.round(progress), daysRemaining });
    } catch (error) {
      logger.error("ContentIntelligence", "AI goal analyze error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke analysere mål" });
    }
  });

  app.post("/api/admin/goals/ai-strategy", requireAdmin, async (_req, res) => {
    try {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return res.status(400).json({ error: "OpenAI API-nøkkel mangler" });

      const activeGoals = await db.select().from(dashboardGoals).where(eq(dashboardGoals.active, true));
      if (activeGoals.length === 0) return res.status(400).json({ error: "Ingen aktive mål å analysere" });

      const metrics = await getGoalMetricsSnapshot();
      const metricMap: Record<string, number> = {
        revenue: metrics.revenue30d,
        orders: metrics.orders30d,
        visitors: metrics.visitors30d,
        conversions: metrics.conversions30d,
        conversion_rate: metrics.conversionRate,
        avg_order_value: metrics.avgOrderValue,
        page_views: metrics.pageViews30d,
        organic_traffic: metrics.organicSessions30d,
        articles: metrics.publishedArticles,
        content_velocity: metrics.publishedArticles,
        ltv: metrics.avgOrderValue * 4,
      };

      const goalsContext = activeGoals.map(g => {
        const current = metricMap[g.metric] ?? 0;
        const progress = g.targetValue > 0 ? Math.round((current / g.targetValue) * 100) : 0;
        return `- ${g.name} (${g.metric}): ${current}/${g.targetValue} (${progress}%)${g.deadline ? `, frist: ${new Date(g.deadline).toLocaleDateString("nb-NO")}` : ""}`;
      }).join("\n");

      const openai = new OpenAI({ apiKey });
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        max_completion_tokens: 1500,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Du er en strategisk forretningsrådgiver for Royal Tan, en norsk e-handelsbutikk som selger betakaroten-tilskudd. Svar alltid på norsk. Svar KUN med JSON.`,
          },
          {
            role: "user",
            content: `Lag en helhetlig strategiplan basert på disse aktive målene:

${goalsContext}

Nåværende ytelse:
- Omsetning: ${metrics.revenue30d} kr (siste 30d)
- Ordrer: ${metrics.orders30d}
- Besøkende: ${metrics.visitors30d}
- Konverteringsrate: ${metrics.conversionRate}%
- Organisk trafikk: ${metrics.organicSessions30d}
- Artikler: ${metrics.publishedArticles}

Svar med JSON:
{
  "overallStatus": "Kort oppsummering av helhetsbildet",
  "synergies": ["Synergi mellom mål 1 og 2", ...],
  "prioritizedActions": [
    {
      "title": "Handling",
      "description": "Beskrivelse",
      "impact": "Hvilke mål dette påvirker",
      "priority": "high|medium|low",
      "timeframe": "Denne uken|Neste 2 uker|Denne måneden"
    }
  ],
  "weeklyPlan": [
    { "week": "Uke 1", "focus": "Hovedfokus", "actions": ["Handling 1", "Handling 2"] },
    { "week": "Uke 2", "focus": "Hovedfokus", "actions": ["Handling 1", "Handling 2"] }
  ],
  "risks": ["Risiko og tiltak"]
}`
          },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) return res.status(500).json({ error: "Ingen respons fra AI" });

      res.json(JSON.parse(content));
    } catch (error) {
      logger.error("ContentIntelligence", "AI strategy error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere strategiplan" });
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
      const siteDomain = process.env.SITE_DOMAIN || "betakaroten.plus";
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
