import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { isDataForSEOConfigured } from "../dataforseo";
import { db } from "../db";
import { contentPlanItems, pipelineSettings, keywordSuggestions, articles, categories, pageViews, sessions, conversions, touchpoints, keywordRankings } from "@shared/schema";
import { eq, and, gte, lte, inArray, sql, desc } from "drizzle-orm";
import { logger } from "../logger";

export function registerPipelineSettingsRoutes(app: Express) {

  app.get("/api/admin/dataforseo/status", requireAdmin, async (_req, res) => {
    res.json({ configured: isDataForSEOConfigured() });
  });

  app.get("/api/admin/pipeline/settings", requireAdmin, async (req, res) => {
    try {
      let settings = await storage.getPipelineSettings();
      if (!settings) {
        settings = await storage.upsertPipelineSettings({});
      }
      res.json(settings);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.put("/api/admin/pipeline/settings", requireAdmin, async (req, res) => {
    try {
      const settings = await storage.upsertPipelineSettings(req.body);
      res.json(settings);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/calendar", requireAdmin, async (req, res) => {
    try {
      const { start, end } = req.query;
      if (!start || !end) return res.status(400).json({ error: "start og end påkrevd" });
      const proposals = await storage.getContentProposalsByDateRange(
        new Date(start as string),
        new Date(end as string)
      );
      res.json(proposals);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/autopilot-status", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const active = settings?.autoGenerateProposals === true;

      const missingRequirements: string[] = [];
      const focusKeywords = settings?.focusKeywords?.trim();
      if (!focusKeywords) {
        missingRequirements.push("Fokus-nøkkelord er ikke satt");
      }

      let publishDays: string[] = [];
      try {
        publishDays = settings?.publishDays ? JSON.parse(settings.publishDays) : [];
      } catch { publishDays = []; }
      if (publishDays.length === 0) {
        missingRequirements.push("Publiseringsdager er ikke valgt");
      }

      if (!process.env.PEXELS_API_KEY) {
        missingRequirements.push("Pexels API-nøkkel mangler for automatiske bilder (valgfritt)");
      }

      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay());
      weekStart.setHours(0, 0, 0, 0);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 7);

      const thisWeekItems = await db
        .select({ id: contentPlanItems.id, track: contentPlanItems.track })
        .from(contentPlanItems)
        .where(
          and(
            gte(contentPlanItems.publishDate, weekStart),
            lte(contentPlanItems.publishDate, weekEnd),
            inArray(contentPlanItems.status, ["approved", "generating", "generated"])
          )
        );

      const pillarThisWeek = thisWeekItems.filter(i => i.track !== "research").length;
      const researchThisWeek = thisWeekItems.filter(i => i.track === "research").length;

      const pillarTargetPerWeek = settings?.pillarFrequency ?? settings?.articlesPerWeek ?? 2;
      const researchTargetPerWeek = settings?.researchFrequency ?? 1;
      const targetPerWeek = pillarTargetPerWeek + (settings?.researchEnabled ? researchTargetPerWeek : 0);

      const [discoveredCount] = await db
        .select({ count: sql<number>`count(*)` })
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.source, "auto_research"));

      let nextPublishDate: string | null = null;
      if (publishDays.length > 0) {
        const dayMap: Record<string, number> = {
          sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
          thursday: 4, friday: 5, saturday: 6,
        };
        const targetDayNums = publishDays.map(d => dayMap[d.toLowerCase()]).filter(d => d !== undefined);
        for (let offset = 0; offset <= 14; offset++) {
          const d = new Date(now);
          d.setDate(now.getDate() + offset);
          if (targetDayNums.includes(d.getDay())) {
            nextPublishDate = d.toISOString().split("T")[0];
            break;
          }
        }
      }

      res.json({
        active,
        articlesThisWeek: thisWeekItems.length,
        targetPerWeek,
        pillarArticlesThisWeek: pillarThisWeek,
        pillarTargetPerWeek,
        researchEnabled: settings?.researchEnabled ?? false,
        researchArticlesThisWeek: researchThisWeek,
        researchTargetPerWeek,
        lastResearchRunAt: settings?.lastResearchRunAt?.toISOString() ?? null,
        discoveredKeywordsCount: Number(discoveredCount?.count ?? 0),
        nextPublishDate,
        publishDays,
        generationHour: settings?.generationHour ?? 6,
        missingRequirements,
        hasImageKey: !!process.env.PEXELS_API_KEY,
      });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Autopilot status error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/autopilot/toggle", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const newValue = !(settings?.autoGenerateProposals ?? false);
      const updated = await storage.upsertPipelineSettings({ autoGenerateProposals: newValue });
      res.json({ active: updated.autoGenerateProposals, message: newValue ? "Automatikken er startet" : "Automatikken er stoppet" });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Autopilot toggle error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/autopilot/run-now", requireAdmin, async (_req, res) => {
    try {
      const { processAutoPipeline } = await import("../scheduler/index");
      await processAutoPipeline(true);
      res.json({ success: true, message: "Auto-pipeline kjørt manuelt" });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Autopilot run-now error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/research/discover", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const focusKeywords = settings?.focusKeywords
        ? settings.focusKeywords.split(",").map((k: string) => k.trim()).filter((k: string) => k.length > 0)
        : [];
      if (focusKeywords.length === 0) {
        return res.status(400).json({ error: "Ingen kjerneord konfigurert. Sett fokus-nøkkelord først." });
      }

      const { discoverOpportunityKeywords, saveDiscoveredKeywords } = await import("../keyword-research");
      const opportunities = await discoverOpportunityKeywords(focusKeywords);

      if (opportunities.length > 0) {
        await saveDiscoveredKeywords(opportunities);
      }

      if (settings) {
        await db.update(pipelineSettings).set({ lastResearchRunAt: new Date() }).where(eq(pipelineSettings.id, settings.id));
      }

      res.json({ opportunities, count: opportunities.length });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Research discover error", { error: String(error) });
      res.status(500).json({ error: "Feil ved nøkkelord-research" });
    }
  });

  app.get("/api/admin/pipeline/research/latest", requireAdmin, async (_req, res) => {
    try {
      const keywords = await db
        .select()
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.source, "auto_research"))
        .orderBy(desc(keywordSuggestions.createdAt))
        .limit(20);
      res.json(keywords);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Research latest error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/wizard/recommendations", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);

      const allArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        categoryId: articles.categoryId,
        views: articles.views,
        seoScore: articles.seoScore,
        llmScore: articles.llmScore,
        readabilityScore: articles.readabilityScore,
        status: articles.status,
        publishedAt: articles.publishedAt,
        content: articles.content,
        keywords: articles.keywords,
      }).from(articles);

      const publishedArticles = allArticles.filter(a => a.status === "published");

      const allCategories = await db.select().from(categories);

      const topKeywords = await db.select()
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.used, false))
        .orderBy(sql`COALESCE(${keywordSuggestions.relevanceScore}, 0) * COALESCE(${keywordSuggestions.estimatedTraffic}, 100) DESC`)
        .limit(15);

      const risingKeywords = await db.select()
        .from(keywordRankings)
        .where(and(
          sql`${keywordRankings.position} IS NOT NULL`,
          sql`${keywordRankings.previousPosition} IS NOT NULL`,
          sql`${keywordRankings.position} < ${keywordRankings.previousPosition}`
        ))
        .orderBy(sql`(${keywordRankings.previousPosition} - ${keywordRankings.position}) DESC`)
        .limit(10);

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const pvByDay = await db.select({
        dayOfWeek: sql<number>`EXTRACT(DOW FROM ${pageViews.createdAt})`.as("dow"),
        count: sql<number>`count(*)`.as("cnt"),
      }).from(pageViews)
        .where(gte(pageViews.createdAt, thirtyDaysAgo))
        .groupBy(sql`EXTRACT(DOW FROM ${pageViews.createdAt})`);

      const convByDay = await db.select({
        dayOfWeek: sql<number>`EXTRACT(DOW FROM ${conversions.createdAt})`.as("dow"),
        count: sql<number>`count(*)`.as("cnt"),
        totalValue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`.as("val"),
      }).from(conversions)
        .where(gte(conversions.createdAt, thirtyDaysAgo))
        .groupBy(sql`EXTRACT(DOW FROM ${conversions.createdAt})`);

      const pvByHour = await db.select({
        hour: sql<number>`EXTRACT(HOUR FROM ${pageViews.createdAt})`.as("hr"),
        count: sql<number>`count(*)`.as("cnt"),
      }).from(pageViews)
        .where(gte(pageViews.createdAt, thirtyDaysAgo))
        .groupBy(sql`EXTRACT(HOUR FROM ${pageViews.createdAt})`)
        .orderBy(sql`count(*) DESC`)
        .limit(5);

      const convByLanding = await db.select({
        landingPage: conversions.landingPage,
        count: sql<number>`count(*)`.as("cnt"),
        totalValue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`.as("val"),
      }).from(conversions)
        .where(and(
          gte(conversions.createdAt, thirtyDaysAgo),
          sql`${conversions.landingPage} LIKE '/artikkel/%' OR ${conversions.landingPage} LIKE '/blogg/%'`
        ))
        .groupBy(conversions.landingPage)
        .orderBy(sql`count(*) DESC`)
        .limit(10);

      const convertingArticleSlugs = convByLanding
        .filter(c => c.landingPage)
        .map(c => {
          const parts = c.landingPage!.split("/");
          return parts[parts.length - 1];
        });
      const convertingArticles = publishedArticles.filter(a => convertingArticleSlugs.includes(a.slug));

      const categoryPerformance = allCategories.map(cat => {
        const catArticles = publishedArticles.filter(a => a.categoryId === cat.id);
        const catConversions = convByLanding.filter(c => {
          if (!c.landingPage) return false;
          const slug = c.landingPage.split("/").pop();
          return catArticles.some(a => a.slug === slug);
        });
        return {
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          articleCount: catArticles.length,
          avgSeoScore: catArticles.length > 0 ? Math.round(catArticles.reduce((s, a) => s + (a.seoScore || 0), 0) / catArticles.length) : 0,
          totalViews: catArticles.reduce((s, a) => s + (a.views || 0), 0),
          conversions: catConversions.reduce((s, c) => s + Number(c.count), 0),
          revenue: catConversions.reduce((s, c) => s + Number(c.totalValue), 0),
        };
      }).sort((a, b) => b.conversions - a.conversions || b.totalViews - a.totalViews);

      const engagementData = await db.select({
        avgScrollDepth: sql<number>`AVG(${touchpoints.scrollDepthMax})`.as("asd"),
        avgTimeOnPage: sql<number>`AVG(${touchpoints.timeOnPageMs})`.as("atp"),
        totalTouchpoints: sql<number>`count(*)`.as("cnt"),
        avgCtaClicks: sql<number>`AVG(${touchpoints.ctaClickCount})`.as("acc"),
        bounceRate: sql<number>`AVG(CASE WHEN ${touchpoints.bounced} THEN 1 ELSE 0 END)`.as("br"),
      }).from(touchpoints)
        .where(gte(touchpoints.createdAt, thirtyDaysAgo));

      const deviceBreakdown = await db.select({
        deviceType: touchpoints.deviceType,
        count: sql<number>`count(*)`.as("cnt"),
      }).from(touchpoints)
        .where(and(
          gte(touchpoints.createdAt, thirtyDaysAgo),
          sql`${touchpoints.deviceType} IS NOT NULL`
        ))
        .groupBy(touchpoints.deviceType);

      const countryBreakdown = await db.select({
        country: sessions.country,
        count: sql<number>`count(*)`.as("cnt"),
      }).from(sessions)
        .where(and(
          gte(sessions.firstSeen, thirtyDaysAgo),
          sql`${sessions.country} IS NOT NULL`
        ))
        .groupBy(sessions.country)
        .orderBy(sql`count(*) DESC`)
        .limit(5);

      const totalArticles = publishedArticles.length;
      const firstPublishedAt = publishedArticles
        .filter(a => a.publishedAt)
        .sort((a, b) => new Date(a.publishedAt!).getTime() - new Date(b.publishedAt!).getTime())[0]?.publishedAt;
      const weeksActive = firstPublishedAt
        ? Math.max(1, Math.floor((Date.now() - new Date(firstPublishedAt).getTime()) / (7 * 24 * 60 * 60 * 1000)))
        : 0;
      const contentPhase = totalArticles < 10 || weeksActive < 4 ? "cold_start"
        : totalArticles < 30 || weeksActive < 12 ? "learning"
        : "optimizing";

      const wordCountBuckets = publishedArticles.map(a => {
        const wordCount = a.content ? a.content.split(/\s+/).length : 0;
        return {
          ...a,
          wordCount,
          bucket: wordCount < 800 ? "short" : wordCount < 1500 ? "medium" : wordCount < 2500 ? "long" : "extra-long",
        };
      });
      const bucketStats: Record<string, { count: number; avgSeo: number; totalViews: number }> = {};
      for (const a of wordCountBuckets) {
        if (!bucketStats[a.bucket]) bucketStats[a.bucket] = { count: 0, avgSeo: 0, totalViews: 0 };
        bucketStats[a.bucket].count++;
        bucketStats[a.bucket].avgSeo += (a.seoScore || 0);
        bucketStats[a.bucket].totalViews += (a.views || 0);
      }
      for (const key of Object.keys(bucketStats)) {
        if (bucketStats[key].count > 0) bucketStats[key].avgSeo = Math.round(bucketStats[key].avgSeo / bucketStats[key].count);
      }

      const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

      const recommendedDays = pvByDay
        .sort((a, b) => Number(b.count) - Number(a.count))
        .slice(0, 3)
        .map(d => dayNames[Number(d.dayOfWeek)]);

      const recommendedFrequency = contentPhase === "cold_start" ? 3
        : contentPhase === "learning" ? 2
        : Math.max(2, Math.min(5, Math.round(totalArticles / weeksActive)));

      const topPeakHour = pvByHour.length > 0 ? Number(pvByHour[0].hour) : 6;

      const topConvertingKeywords = convertingArticles
        .filter(a => a.keywords)
        .map(a => a.keywords!.split(",").map(k => k.trim()))
        .flat()
        .filter(k => k.length > 0);

      const topConvertingCategories = categoryPerformance
        .filter(c => c.conversions > 0)
        .map(c => c.name);

      const recommendedKeywords = Array.from(new Set([
        ...topConvertingKeywords.slice(0, 5),
        ...topKeywords.slice(0, 5).map(k => k.keyword),
      ])).slice(0, 8);

      const bestLength = Object.entries(bucketStats)
        .sort(([, a], [, b]) => (b.totalViews / (b.count || 1)) - (a.totalViews / (a.count || 1)))[0]?.[0] || "medium";

      const recommendedCategoryDist: Record<string, number> = {};
      const totalCatConversions = categoryPerformance.reduce((s, c) => s + c.conversions, 0);
      for (const cat of categoryPerformance) {
        if (totalCatConversions > 0) {
          recommendedCategoryDist[cat.slug] = Math.max(5, Math.round((cat.conversions / totalCatConversions) * 100));
        } else if (cat.articleCount > 0) {
          recommendedCategoryDist[cat.slug] = Math.round((cat.articleCount / Math.max(1, totalArticles)) * 100);
        } else {
          recommendedCategoryDist[cat.slug] = Math.round(100 / Math.max(1, allCategories.length));
        }
      }
      const distTotal = Object.values(recommendedCategoryDist).reduce((s, v) => s + v, 0);
      if (distTotal > 0 && distTotal !== 100) {
        const scale = 100 / distTotal;
        for (const key of Object.keys(recommendedCategoryDist)) {
          recommendedCategoryDist[key] = Math.round(recommendedCategoryDist[key] * scale);
        }
      }

      res.json({
        keywords: {
          recommended: recommendedKeywords,
          topUnused: topKeywords.map(k => ({
            id: k.id,
            keyword: k.keyword,
            searchVolume: k.searchVolume,
            difficulty: k.difficulty,
            relevanceScore: k.relevanceScore,
            estimatedTraffic: k.estimatedTraffic,
            searchIntent: k.searchIntent,
          })),
          rising: risingKeywords.map(k => ({
            keyword: k.keyword,
            position: k.position,
            previousPosition: k.previousPosition,
            improvement: (k.previousPosition || 0) - (k.position || 0),
          })),
          topConverting: topConvertingKeywords.slice(0, 8),
          topConvertingCategories,
          convertingArticles: convByLanding.slice(0, 5).map(c => ({
            page: c.landingPage,
            conversions: Number(c.count),
            revenue: Number(c.totalValue),
          })),
        },
        schedule: {
          recommendedDays,
          recommendedFrequency,
          peakHour: topPeakHour,
          peakHours: pvByHour.map(h => ({ hour: Number(h.hour), views: Number(h.count) })),
          trafficByDay: pvByDay.map(d => ({
            day: dayNames[Number(d.dayOfWeek)],
            dayIndex: Number(d.dayOfWeek),
            views: Number(d.count),
          })).sort((a, b) => b.views - a.views),
          conversionsByDay: convByDay.map(d => ({
            day: dayNames[Number(d.dayOfWeek)],
            dayIndex: Number(d.dayOfWeek),
            conversions: Number(d.count),
            revenue: Number(d.totalValue),
          })).sort((a, b) => b.conversions - a.conversions),
          recommendedDaysBeforePublish: contentPhase === "cold_start" ? 1 : contentPhase === "learning" ? 2 : 3,
        },
        strategy: {
          recommendedTone: "informativ",
          recommendedLength: bestLength,
          recommendedAudience: "Voksne 25-55 år interessert i helse, hudpleie og naturlige kosttilskudd",
          contentPhase,
          weeksActive,
          totalArticles,
          avgSeoScore: publishedArticles.length > 0
            ? Math.round(publishedArticles.reduce((s, a) => s + (a.seoScore || 0), 0) / publishedArticles.length)
            : 0,
          engagement: {
            avgScrollDepth: Math.round(Number(engagementData[0]?.avgScrollDepth || 0)),
            avgTimeOnPageSec: Math.round(Number(engagementData[0]?.avgTimeOnPage || 0) / 1000),
            bounceRate: Math.round(Number(engagementData[0]?.bounceRate || 0) * 100),
            avgCtaClicks: Number(engagementData[0]?.avgCtaClicks || 0).toFixed(1),
          },
          devices: deviceBreakdown.map(d => ({ type: d.deviceType, count: Number(d.count) })),
          countries: countryBreakdown.map(c => ({ country: c.country, count: Number(c.count) })),
          lengthPerformance: bucketStats,
        },
        categories: {
          performance: categoryPerformance,
          recommendedDistribution: recommendedCategoryDist,
        },
        automation: {
          contentPhase,
          recommendAutoPublish: contentPhase === "cold_start",
          recommendResearch: true,
          recommendedPillarFrequency: contentPhase === "cold_start" ? 3 : 2,
          recommendedResearchFrequency: 1,
          avgRecentSeoScore: (() => {
            const recent = publishedArticles
              .filter(a => a.publishedAt && new Date(a.publishedAt) > thirtyDaysAgo)
              .map(a => a.seoScore || 0);
            return recent.length > 0 ? Math.round(recent.reduce((s, v) => s + v, 0) / recent.length) : 0;
          })(),
          missingRequirements: [
            ...(!process.env.PEXELS_API_KEY ? ["PEXELS_API_KEY mangler (bilder)"] : []),
            ...(!process.env.OPENAI_API_KEY ? ["OPENAI_API_KEY mangler (AI-bilder)"] : []),
          ],
        },
        current: {
          promptNoveltyThreshold: settings?.promptNoveltyThreshold ?? null,
          articleNoveltyThreshold: settings?.articleNoveltyThreshold ?? null,
          noveltyRedAlertPct: settings?.noveltyRedAlertPct ?? null,
          autoRegenSuccessFloor: settings?.autoRegenSuccessFloor ?? null,
          noveltyAlertCooldownHours: settings?.noveltyAlertCooldownHours ?? null,
        },
      });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Wizard recommendations error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/wizard/complete", requireAdmin, async (req, res) => {
    try {
      const {
        focusKeywords, focusTopics, publishDays, articlesPerWeek,
        generationHour, daysBeforePublish, defaultTone, defaultAudience,
        defaultLength, brandMentionLevel, styleGuide, categoryDistribution,
        articleTypeDistribution,
        autoGenerateProposals, autoPublish, researchEnabled,
        pillarFrequency, researchFrequency,
        promptNoveltyThreshold, articleNoveltyThreshold,
        noveltyRedAlertPct, autoRegenSuccessFloor, noveltyAlertCooldownHours,
      } = req.body;

      // Task #665 — clamp kvalitets-varsel-tersklene til fornuftige verdier.
      const clampUnit = (v: unknown): number | undefined => {
        const n = Number(v);
        if (!Number.isFinite(n)) return undefined;
        return Math.max(0, Math.min(1, n));
      };
      const clampCooldown = (v: unknown): number | undefined => {
        const n = Number(v);
        if (!Number.isFinite(n)) return undefined;
        return Math.max(1, Math.min(168, Math.round(n)));
      };

      const settingsData: Record<string, unknown> = {};
      if (focusKeywords !== undefined) settingsData.focusKeywords = focusKeywords;
      if (focusTopics !== undefined) settingsData.focusTopics = focusTopics;
      if (publishDays !== undefined) settingsData.publishDays = JSON.stringify(publishDays);
      if (articlesPerWeek !== undefined) settingsData.articlesPerWeek = articlesPerWeek;
      if (generationHour !== undefined) settingsData.generationHour = generationHour;
      if (daysBeforePublish !== undefined) settingsData.daysBeforePublish = daysBeforePublish;
      if (defaultTone !== undefined) settingsData.defaultTone = defaultTone;
      if (defaultAudience !== undefined) settingsData.defaultAudience = defaultAudience;
      if (defaultLength !== undefined) settingsData.defaultLength = defaultLength;
      if (brandMentionLevel !== undefined) settingsData.brandMentionLevel = brandMentionLevel;
      if (styleGuide !== undefined) settingsData.styleGuide = styleGuide;
      if (categoryDistribution !== undefined) settingsData.categoryDistribution = JSON.stringify(categoryDistribution);
      if (articleTypeDistribution !== undefined) settingsData.articleTypeDistribution = JSON.stringify(articleTypeDistribution);
      if (autoGenerateProposals !== undefined) settingsData.autoGenerateProposals = autoGenerateProposals;
      if (autoPublish !== undefined) settingsData.autoPublish = autoPublish;
      if (researchEnabled !== undefined) settingsData.researchEnabled = researchEnabled;
      if (pillarFrequency !== undefined) settingsData.pillarFrequency = pillarFrequency;
      if (researchFrequency !== undefined) settingsData.researchFrequency = researchFrequency;
      if (promptNoveltyThreshold !== undefined) settingsData.promptNoveltyThreshold = promptNoveltyThreshold;
      if (articleNoveltyThreshold !== undefined) settingsData.articleNoveltyThreshold = articleNoveltyThreshold;
      if (noveltyRedAlertPct !== undefined) {
        const v = clampUnit(noveltyRedAlertPct);
        if (v !== undefined) settingsData.noveltyRedAlertPct = v;
      }
      if (autoRegenSuccessFloor !== undefined) {
        const v = clampUnit(autoRegenSuccessFloor);
        if (v !== undefined) settingsData.autoRegenSuccessFloor = v;
      }
      if (noveltyAlertCooldownHours !== undefined) {
        const v = clampCooldown(noveltyAlertCooldownHours);
        if (v !== undefined) settingsData.noveltyAlertCooldownHours = v;
      }

      const saved = await storage.upsertPipelineSettings(settingsData);

      if (autoGenerateProposals) {
        try {
          const { processAutoPipeline } = await import("../scheduler/index");
          await processAutoPipeline(true);
        } catch (pipeErr: unknown) {
          logger.error("ContentPipeline", "Wizard auto-pipeline trigger error", { error: String(pipeErr) });
        }
      }

      res.json({ success: true, settings: saved });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Wizard complete error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });
}
