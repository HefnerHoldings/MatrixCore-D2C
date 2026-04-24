import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { contentExperiments, insertContentExperimentSchema, articles, contentProposals, contentPlanItems, pageViews, pipelineSettings, EXPERIMENT_TYPES, EXPERIMENT_STATUSES } from "@shared/schema";
import { eq, desc, and, lt, lte, gte, sql, count, isNotNull, inArray } from "drizzle-orm";
import { z } from "zod";
import { storage } from "../storage";

interface UnifiedItem {
  id: string;
  source: "proposal" | "planItem";
  title: string;
  keyword: string;
  category: string | null;
  scheduledDate: Date | string | null;
  status: string;
  column: string;
  keywordVolume: number | null;
  keywordDifficulty: number | null;
  articleId: string | null;
  featuredImageUrl: string | null;
  views: number;
  seoScore: number | null;
  createdAt: Date | string;
}

interface AiSuggestion {
  id: string;
  type: string;
  articleId: string;
  articleTitle: string;
  message: string;
  severity: "warning" | "opportunity" | "suggestion";
  action: string;
}

const createExperimentSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.enum(EXPERIMENT_TYPES),
  experimentSettings: z.record(z.any()),
  durationDays: z.number().int().min(1).max(90),
});

const decisionSchema = z.object({
  decision: z.enum(["keep", "revert", "adjust"]),
});

const SETTING_FIELD_MAP: Record<string, string> = {
  defaultTone: "defaultTone",
  defaultLength: "defaultLength",
  defaultAudience: "defaultAudience",
  articlesPerWeek: "articlesPerWeek",
  imageStyleDirective: "imageStyleDirective",
  imagePreference: "imagePreference",
  brandMentionLevel: "brandMentionLevel",
};

async function captureBaselineSettings(): Promise<Record<string, any>> {
  try {
    const rows = await db.select().from(pipelineSettings).limit(1);
    if (rows.length > 0) {
      const s = rows[0];
      return {
        settingsId: s.id,
        articlesPerWeek: s.articlesPerWeek,
        defaultTone: s.defaultTone,
        defaultLength: s.defaultLength,
        defaultAudience: s.defaultAudience,
        imageStyleDirective: s.imageStyleDirective,
      };
    }
  } catch {}
  return {};
}

async function captureMetricsForWindow(from: Date, to: Date, exclusiveEnd = false): Promise<Record<string, any>> {
  try {
    const result = await db
      .select({
        count: sql<number>`count(*)`,
        avgSeoScore: sql<number>`avg(${articles.seoScore})`,
        avgQualityScore: sql<number>`avg(${articles.aiQualityScore})`,
        avgViews: sql<number>`COALESCE(AVG(${articles.views}), 0)`,
      })
      .from(articles)
      .where(
        and(
          eq(articles.status, "published"),
          gte(articles.publishedAt, from),
          exclusiveEnd ? lt(articles.publishedAt, to) : lte(articles.publishedAt, to)
        )
      );

    return {
      articleCount: Number(result[0]?.count || 0),
      avgSeoScore: Number(result[0]?.avgSeoScore || 0),
      avgQualityScore: Number(result[0]?.avgQualityScore || 0),
      avgViews: Math.round(Number(result[0]?.avgViews || 0)),
      windowStart: from.toISOString(),
      windowEnd: to.toISOString(),
    };
  } catch {
    return { windowStart: from.toISOString(), windowEnd: to.toISOString() };
  }
}

async function applyExperimentSettings(experimentSettings: Record<string, any>, settingsId?: string): Promise<void> {
  const targetId = settingsId || (await db.select({ id: pipelineSettings.id }).from(pipelineSettings).limit(1))[0]?.id;
  if (!targetId) return;

  const updateFields: Record<string, any> = {};
  for (const [key, value] of Object.entries(experimentSettings)) {
    if (key in SETTING_FIELD_MAP && value !== undefined && value !== null) {
      updateFields[SETTING_FIELD_MAP[key]] = value;
    }
  }

  if (Object.keys(updateFields).length > 0) {
    await db
      .update(pipelineSettings)
      .set(updateFields)
      .where(eq(pipelineSettings.id, targetId));
    console.log(`[Experiments] Applied experiment settings:`, Object.keys(updateFields));
  }
}

async function revertToBaselineSettings(baseline: Record<string, any>): Promise<void> {
  try {
    const targetId = baseline.settingsId || (await db.select({ id: pipelineSettings.id }).from(pipelineSettings).limit(1))[0]?.id;
    if (!targetId) return;

    const updateFields: Record<string, any> = {};
    for (const [key, value] of Object.entries(baseline)) {
      if (key in SETTING_FIELD_MAP && value !== undefined && value !== null) {
        updateFields[SETTING_FIELD_MAP[key]] = value;
      }
    }

    if (Object.keys(updateFields).length > 0) {
      await db
        .update(pipelineSettings)
        .set(updateFields)
        .where(eq(pipelineSettings.id, targetId));
      console.log(`[Experiments] Reverted to baseline settings:`, Object.keys(updateFields));
    }
  } catch (err) {
    console.error("[Experiments] Failed to revert settings:", err);
  }
}

export async function checkExpiredExperiments(): Promise<void> {
  try {
    const now = new Date();
    const expired = await db
      .select()
      .from(contentExperiments)
      .where(
        and(
          eq(contentExperiments.status, "active"),
          lte(contentExperiments.endDate, now)
        )
      );

    for (const experiment of expired) {
      const startDate = new Date(experiment.startDate);
      const endDate = new Date(experiment.endDate);
      const durationMs = endDate.getTime() - startDate.getTime();

      const baselineWindowStart = new Date(startDate.getTime() - durationMs);
      const baselineWindowEnd = startDate;
      const baselineMetricsRecalc = await captureMetricsForWindow(baselineWindowStart, baselineWindowEnd, true);
      const experimentMetrics = await captureMetricsForWindow(startDate, endDate);

      const baselineSeo = baselineMetricsRecalc.avgSeoScore || 0;
      const experimentSeo = experimentMetrics.avgSeoScore || 0;
      const baselineQuality = baselineMetricsRecalc.avgQualityScore || 0;
      const experimentQuality = experimentMetrics.avgQualityScore || 0;

      const seoDiff = baselineSeo > 0 ? ((experimentSeo - baselineSeo) / baselineSeo * 100) : 0;
      const qualityDiff = baselineQuality > 0 ? ((experimentQuality - baselineQuality) / baselineQuality * 100) : 0;

      let recommendation = "keep";
      let aiText = `Eksperimentet "${experiment.name}" er fullført. `;
      aiText += `Baseline-periode: ${baselineMetricsRecalc.articleCount} artikler, snitt SEO ${baselineSeo.toFixed(1)}. `;
      aiText += `Eksperiment-periode: ${experimentMetrics.articleCount} artikler, snitt SEO ${experimentSeo.toFixed(1)}. `;

      if (experimentMetrics.articleCount < 2 || baselineMetricsRecalc.articleCount < 2) {
        aiText += `For få artikler til å trekke sikre konklusjoner. Vurder å kjøre et lengre eksperiment.`;
        recommendation = "adjust";
      } else if (seoDiff > 5) {
        aiText += `SEO-score økte med ${seoDiff.toFixed(1)}%. Anbefaler å beholde de nye innstillingene.`;
        recommendation = "keep";
      } else if (seoDiff < -5) {
        aiText += `SEO-score falt med ${Math.abs(seoDiff).toFixed(1)}%. Anbefaler å rulle tilbake.`;
        recommendation = "revert";
      } else {
        aiText += `Ingen signifikant endring i SEO-score (${seoDiff.toFixed(1)}%). Vurder å justere videre.`;
        recommendation = "adjust";
      }

      await db
        .update(contentExperiments)
        .set({
          status: "completed",
          baselineMetrics: baselineMetricsRecalc,
          experimentMetrics,
          aiRecommendation: JSON.stringify({ recommendation, text: aiText }),
          updatedAt: new Date(),
        })
        .where(eq(contentExperiments.id, experiment.id));

      console.log(`[Experiments] Completed experiment "${experiment.name}" — recommendation: ${recommendation}`);
    }
  } catch (err) {
    console.error("[Experiments] Error checking expired experiments:", err);
  }
}

export function registerContentExperimentRoutes(app: Express) {
  app.get("/api/admin/pipeline/unified-status", requireAdmin, async (_req, res) => {
    try {
      const proposals = await db.select().from(contentProposals).orderBy(desc(contentProposals.createdAt));
      const planItems = await db.select().from(contentPlanItems).orderBy(desc(contentPlanItems.createdAt));

      const articleIds = [
        ...proposals.filter(p => p.articleId).map(p => p.articleId!),
        ...planItems.filter(i => i.articleId).map(i => i.articleId!),
      ];

      let articleMap = new Map<string, { views: number; seoScore: number | null; featuredImageUrl: string | null }>();
      if (articleIds.length > 0) {
        const uniqueIds = [...new Set(articleIds)];
        const articleData = await db.select({
          id: articles.id,
          views: articles.views,
          seoScore: articles.seoScore,
          featuredImageUrl: articles.featuredImageUrl,
        }).from(articles)
          .where(inArray(articles.id, uniqueIds));
        for (const a of articleData) {
          articleMap.set(a.id, { views: a.views, seoScore: a.seoScore, featuredImageUrl: a.featuredImageUrl });
        }
      }

      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay() + 1);
      weekStart.setHours(0, 0, 0, 0);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);

      const columns = {
        planned: 0,
        ready: 0,
        inProgress: 0,
        review: 0,
        published: 0,
      };

      const unifiedItems: UnifiedItem[] = [];

      for (const p of proposals) {
        let column = "planned";
        if (p.status === "suggested") column = "planned";
        else if (p.status === "approved") column = "ready";
        else if (p.status === "structured") column = "inProgress";
        else if (p.status === "written") column = "review";
        else if (p.status === "published") column = "published";
        else if (p.status === "rejected") continue;

        columns[column as keyof typeof columns]++;

        const articleInfo = p.articleId ? articleMap.get(p.articleId) : null;

        unifiedItems.push({
          id: p.id,
          source: "proposal",
          title: p.title,
          keyword: p.keyword,
          category: p.categoryId,
          scheduledDate: p.scheduledDate,
          status: p.status,
          column,
          keywordVolume: p.keywordVolume,
          keywordDifficulty: p.keywordDifficulty,
          articleId: p.articleId,
          featuredImageUrl: p.featuredImageUrl,
          views: articleInfo?.views || 0,
          seoScore: articleInfo?.seoScore || null,
          createdAt: p.createdAt,
        });
      }

      for (const item of planItems) {
        let column = "planned";
        if (item.status === "planned") column = "planned";
        else if (item.status === "approved") column = "ready";
        else if (item.status === "generating") column = "inProgress";
        else if (item.status === "generated") column = "review";
        else if (item.status === "published") column = "published";
        else continue;

        columns[column as keyof typeof columns]++;

        const articleInfo = item.articleId ? articleMap.get(item.articleId) : null;

        unifiedItems.push({
          id: item.id,
          source: "planItem",
          title: item.searchPhrase,
          keyword: item.searchPhrase,
          category: item.categoryId,
          scheduledDate: item.publishDate,
          status: item.status,
          column,
          keywordVolume: item.estimatedVolume,
          keywordDifficulty: null,
          articleId: item.articleId,
          featuredImageUrl: articleInfo?.featuredImageUrl || null,
          views: articleInfo?.views || 0,
          seoScore: articleInfo?.seoScore || null,
          createdAt: item.createdAt,
        });
      }

      const weekItems = unifiedItems.filter(item => {
        if (!item.scheduledDate) return false;
        const d = new Date(item.scheduledDate);
        return d >= weekStart && d <= weekEnd;
      });

      const weekSummary = {
        planned: weekItems.filter(i => i.column === "planned").length,
        inProgress: weekItems.filter(i => i.column === "inProgress").length,
        review: weekItems.filter(i => i.column === "review").length,
        published: weekItems.filter(i => i.column === "published").length,
        totalVolume: weekItems.reduce((sum, i) => sum + (i.keywordVolume || 0), 0),
      };

      res.json({ columns, items: unifiedItems, weekSummary });
    } catch (error) {
      console.error("Unified status error:", error);
      res.status(500).json({ error: "Could not fetch unified status" });
    }
  });

  app.get("/api/admin/pipeline/article-performance", requireAdmin, async (_req, res) => {
    try {
      const publishedArticles = await db.select().from(articles)
        .where(eq(articles.status, "published"))
        .orderBy(desc(articles.publishedAt))
        .limit(100);

      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      const allPublished = publishedArticles;
      const avgViews30d = allPublished
        .filter(a => a.publishedAt && new Date(a.publishedAt) >= thirtyDaysAgo)
        .reduce((s, a) => s + (a.views || 0), 0) / Math.max(1, allPublished.filter(a => a.publishedAt && new Date(a.publishedAt) >= thirtyDaysAgo).length);

      const results = publishedArticles.map(article => {
        const content = article.content || "";
        const textContent = content.replace(/<[^>]+>/g, "");
        const words = textContent.split(/\s+/).filter(Boolean);
        const wordCount = words.length;
        const sentences = textContent.split(/[.!?]+/).filter(s => s.trim().length > 0);
        const longWords = words.filter(w => w.length > 6).length;
        const lix = sentences.length > 0
          ? Math.round((wordCount / sentences.length) + (longWords / wordCount) * 100)
          : 0;

        const internalLinks = (content.match(/href=["'][^"']*betakaroten/gi) || []).length +
          (content.match(/href=["']\//g) || []).length;
        const hasCTA = /kjøp|bestill|prøv|les mer|handle/i.test(content);
        const engagementScore = Math.min(100, Math.round(
          (article.views || 0 > 0 ? 30 : 0) +
          (internalLinks > 0 ? Math.min(internalLinks * 10, 30) : 0) +
          (hasCTA ? 20 : 0) +
          ((article.seoScore || 0) >= 60 ? 20 : (article.seoScore || 0) >= 40 ? 10 : 0)
        ));

        const viewsTrend = avgViews30d > 0
          ? Math.round(((article.views || 0) - avgViews30d) / avgViews30d * 100)
          : 0;

        return {
          id: article.id,
          title: article.title,
          slug: article.slug,
          publishedAt: article.publishedAt,
          keyword: article.keywords,
          views: article.views || 0,
          seoScore: article.seoScore || 0,
          readabilityScore: article.readabilityScore || 0,
          llmScore: article.llmScore || 0,
          wordCount,
          lix,
          featuredImageUrl: article.featuredImageUrl,
          categoryId: article.categoryId,
          engagementScore,
          internalLinks,
          viewsTrend,
        };
      });

      res.json(results);
    } catch (error) {
      console.error("Article performance error:", error);
      res.status(500).json({ error: "Could not fetch article performance" });
    }
  });

  app.get("/api/admin/pipeline/ai-suggestions", requireAdmin, async (_req, res) => {
    try {
      const publishedArticles = await db.select().from(articles)
        .where(eq(articles.status, "published"))
        .orderBy(desc(articles.publishedAt))
        .limit(50);

      const suggestions: AiSuggestion[] = [];

      for (const article of publishedArticles) {
        const wordCount = article.content ? article.content.replace(/<[^>]+>/g, "").split(/\s+/).length : 0;

        if (article.seoScore && article.seoScore < 60) {
          suggestions.push({
            id: `seo-${article.id}`,
            type: "seo_improvement",
            articleId: article.id,
            articleTitle: article.title,
            message: `"${article.title}" har lav SEO-score (${article.seoScore}/100) — Foreslår å optimalisere meta-tags og overskrifter`,
            severity: "warning",
            action: "optimize_seo",
          });
        }

        if (article.views > 100 && (!article.seoScore || article.seoScore < 50)) {
          suggestions.push({
            id: `traffic-seo-${article.id}`,
            type: "high_traffic_low_seo",
            articleId: article.id,
            articleTitle: article.title,
            message: `"${article.title}" har høy trafikk (${article.views} visninger) men lav SEO — Foreslår sterkere CTA og intern lenking`,
            severity: "opportunity",
            action: "add_cta",
          });
        }

        if (wordCount < 500 && article.views < 20) {
          suggestions.push({
            id: `short-${article.id}`,
            type: "short_content",
            articleId: article.id,
            articleTitle: article.title,
            message: `"${article.title}" er kort (${wordCount} ord) og har lav trafikk — Foreslår innholdsutvidelse`,
            severity: "suggestion",
            action: "expand_content",
          });
        }

        if (wordCount > 2000 && article.views > 50) {
          suggestions.push({
            id: `long-perf-${article.id}`,
            type: "length_insight",
            articleId: article.id,
            articleTitle: article.title,
            message: `Lange artikler (${wordCount} ord) som "${article.title}" har god trafikk — Vurder lignende lengde for fremtidige artikler`,
            severity: "suggestion",
            action: "adjust_length",
          });
        }
      }

      suggestions.sort((a, b) => {
        const severityOrder: Record<string, number> = { warning: 0, opportunity: 1, suggestion: 2 };
        return (severityOrder[a.severity] || 3) - (severityOrder[b.severity] || 3);
      });

      res.json(suggestions.slice(0, 20));
    } catch (error) {
      console.error("AI suggestions error:", error);
      res.status(500).json({ error: "Could not generate suggestions" });
    }
  });

  app.post("/api/admin/content-plan/generate-week", requireAdmin, async (_req, res) => {
    try {
      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay() + 1);
      weekStart.setHours(0, 0, 0, 0);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);

      const activeExperiments = await db.select().from(contentExperiments)
        .where(eq(contentExperiments.status, "active"));
      let experimentApplied: string | null = null;

      if (activeExperiments.length > 0) {
        const activeExp = activeExperiments[0];
        const expSettings = activeExp.experimentSettings as Record<string, unknown> | null;
        if (expSettings && Object.keys(expSettings).length > 0) {
          const [currentSettings] = await db.select().from(pipelineSettings).limit(1);
          if (currentSettings) {
            const updates: Record<string, unknown> = { updatedAt: new Date() };
            if (expSettings.defaultTone) updates.defaultTone = expSettings.defaultTone;
            if (expSettings.defaultLength) updates.defaultLength = expSettings.defaultLength;
            if (expSettings.articlesPerWeek) updates.articlesPerWeek = expSettings.articlesPerWeek;
            if (expSettings.imagePreference) updates.imagePreference = expSettings.imagePreference;
            if (expSettings.brandMentionLevel) updates.brandMentionLevel = expSettings.brandMentionLevel;

            if (Object.keys(updates).length > 1) {
              await db.update(pipelineSettings).set(updates).where(eq(pipelineSettings.id, currentSettings.id));
              experimentApplied = activeExp.name;
            }
          }
        }

        const expEnd = new Date(activeExp.endDate);
        if (now >= expEnd) {
          const startDate = new Date(activeExp.startDate);
          const endDate = new Date(activeExp.endDate);
          const experimentMetrics = await captureMetricsForWindow(startDate, endDate);

          let recommendation = "Utilstrekkelig data for anbefaling";
          if (experimentMetrics.articleCount >= 3) {
            const baselineMetrics = activeExp.baselineMetrics as Record<string, number> | null;
            if (baselineMetrics?.avgViews) {
              const viewDiff = ((experimentMetrics.avgViews - baselineMetrics.avgViews) / baselineMetrics.avgViews) * 100;
              if (viewDiff > 10) recommendation = `Behold — ${Math.round(viewDiff)}% økning i trafikk`;
              else if (viewDiff < -10) recommendation = `Rull tilbake — ${Math.round(Math.abs(viewDiff))}% nedgang i trafikk`;
              else recommendation = "Juster videre — ingen signifikant endring observert";
            }
          }

          await db.update(contentExperiments).set({
            status: "completed",
            experimentMetrics,
            aiRecommendation: recommendation,
            updatedAt: new Date(),
          }).where(eq(contentExperiments.id, activeExp.id));
        }
      }

      const approvedItems = await db.select().from(contentPlanItems)
        .where(and(
          eq(contentPlanItems.status, "approved"),
          gte(contentPlanItems.publishDate, weekStart),
          lte(contentPlanItems.publishDate, weekEnd),
        ));

      const [snapshotSettings] = await db.select().from(pipelineSettings).limit(1);
      const settingsSnapshot: Record<string, unknown> = {
        defaultTone: snapshotSettings?.defaultTone ?? null,
        defaultLength: snapshotSettings?.defaultLength ?? null,
        defaultAudience: snapshotSettings?.defaultAudience ?? null,
        articlesPerWeek: snapshotSettings?.articlesPerWeek ?? null,
        brandMentionLevel: snapshotSettings?.brandMentionLevel ?? null,
        imagePreference: snapshotSettings?.imagePreference ?? null,
        autoPublish: snapshotSettings?.autoPublish ?? null,
        weekStart: weekStart.toISOString(),
        weekEnd: weekEnd.toISOString(),
        experimentApplied,
      };
      const estimatedPerArticle = await storage.getEstimatedRunCostNok();

      const triggerItems = approvedItems.length > 0
        ? approvedItems
        : await db.select().from(contentPlanItems)
            .where(eq(contentPlanItems.status, "approved"))
            .limit(5);

      if (triggerItems.length === 0) {
        return res.json({ triggered: 0, experimentApplied, message: "Ingen godkjente artikler å generere" });
      }

      // Create one schedule_runs row representing the whole weekly batch.
      const weeklyEstimate = estimatedPerArticle * triggerItems.length;
      try {
        await storage.createScheduleRun({
          scheduleId: null,
          status: "running",
          articleId: null,
          keyword: triggerItems.map(i => i.searchPhrase).slice(0, 5).join(", "),
          categoryId: null,
          imageGenerated: false,
          errorMessage: null,
          mode: "weekly",
          settingsSnapshot: { ...settingsSnapshot, plannedItemIds: triggerItems.map(i => i.id) },
          costEstimatedNok: weeklyEstimate > 0 ? weeklyEstimate : null,
          costActualNok: null,
          qualityAvg: null,
          imageQualityAvg: null,
          manualEditsCount: 0,
          suggestionsGenerated: [],
          suggestionsAccepted: [],
        });
      } catch (snapshotErr) {
        console.warn("Generate-week: snapshot run insert failed", snapshotErr);
      }

      for (const item of triggerItems) {
        await db.update(contentPlanItems)
          .set({ status: "generating" })
          .where(eq(contentPlanItems.id, item.id));
      }

      const message = approvedItems.length > 0
        ? `${triggerItems.length} ukens artikler satt til generering`
        : `${triggerItems.length} artikler satt til generering`;
      res.json({ triggered: triggerItems.length, experimentApplied, message });
    } catch (error) {
      console.error("Generate week error:", error);
      res.status(500).json({ error: "Kunne ikke starte ukesgenerering" });
    }
  });

  app.get("/api/admin/content-experiments", requireAdmin, async (_req, res) => {
    try {
      const experiments = await db
        .select()
        .from(contentExperiments)
        .orderBy(desc(contentExperiments.createdAt));
      res.json(experiments);
    } catch (err) {
      console.error("Error fetching experiments:", err);
      res.status(500).json({ error: "Kunne ikke hente eksperimenter" });
    }
  });

  app.get("/api/admin/content-experiments/active", requireAdmin, async (_req, res) => {
    try {
      const active = await db
        .select()
        .from(contentExperiments)
        .where(eq(contentExperiments.status, "active"))
        .orderBy(desc(contentExperiments.createdAt))
        .limit(1);
      res.json(active[0] || null);
    } catch (err) {
      console.error("Error fetching active experiment:", err);
      res.status(500).json({ error: "Kunne ikke hente aktivt eksperiment" });
    }
  });

  app.get("/api/admin/content-experiments/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const rows = await db
        .select()
        .from(contentExperiments)
        .where(eq(contentExperiments.id, id));
      if (rows.length === 0) {
        return res.status(404).json({ error: "Eksperiment ikke funnet" });
      }
      res.json(rows[0]);
    } catch (err) {
      console.error("Error fetching experiment:", err);
      res.status(500).json({ error: "Kunne ikke hente eksperiment" });
    }
  });

  app.post("/api/admin/content-experiments", requireAdmin, async (req, res) => {
    try {
      const parsed = createExperimentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
      }

      const { name, type, experimentSettings, durationDays } = parsed.data;

      if (durationDays <= 0) {
        return res.status(400).json({ error: "Varighet må være minst 1 dag" });
      }

      const existingActive = await db
        .select()
        .from(contentExperiments)
        .where(eq(contentExperiments.status, "active"))
        .limit(1);

      if (existingActive.length > 0) {
        return res.status(409).json({
          error: "Det kjører allerede et aktivt eksperiment. Fullfør eller avbryt det først.",
        });
      }

      const baselineSettings = await captureBaselineSettings();
      const startDate = new Date();
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + durationDays);

      const baselineWindowStart = new Date(startDate.getTime() - (durationDays * 24 * 60 * 60 * 1000));
      const baselineMetrics = await captureMetricsForWindow(baselineWindowStart, startDate, true);

      const [experiment] = await db
        .insert(contentExperiments)
        .values({
          name,
          type,
          baselineSettings,
          experimentSettings,
          startDate,
          endDate,
          status: "active",
          baselineMetrics,
        })
        .returning();

      await applyExperimentSettings(experimentSettings, baselineSettings.settingsId);

      res.status(201).json(experiment);
    } catch (err) {
      console.error("Error creating experiment:", err);
      res.status(500).json({ error: "Kunne ikke opprette eksperiment" });
    }
  });

  app.post("/api/admin/content-experiments/:id/decision", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = decisionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig beslutning" });
      }

      const rows = await db
        .select()
        .from(contentExperiments)
        .where(eq(contentExperiments.id, id));

      if (rows.length === 0) {
        return res.status(404).json({ error: "Eksperiment ikke funnet" });
      }

      const experiment = rows[0];
      const { decision } = parsed.data;

      if (experiment.status === "active") {
        return res.status(400).json({ error: "Eksperimentet er fortsatt aktivt. Vent til det er fullført." });
      }

      if (experiment.userDecision) {
        return res.status(400).json({ error: "En beslutning er allerede tatt for dette eksperimentet." });
      }

      if (decision === "revert" && experiment.baselineSettings) {
        await revertToBaselineSettings(experiment.baselineSettings as Record<string, any>);
      }

      const newStatus = decision === "revert" ? "reverted" : "completed";

      const [updated] = await db
        .update(contentExperiments)
        .set({
          userDecision: decision,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(contentExperiments.id, id))
        .returning();

      res.json(updated);
    } catch (err) {
      console.error("Error updating experiment decision:", err);
      res.status(500).json({ error: "Kunne ikke oppdatere eksperiment" });
    }
  });

  app.delete("/api/admin/content-experiments/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;

      const rows = await db
        .select()
        .from(contentExperiments)
        .where(eq(contentExperiments.id, id));

      if (rows.length > 0 && rows[0].status === "active") {
        await revertToBaselineSettings((rows[0].baselineSettings as Record<string, any>) || {});
      }

      await db.delete(contentExperiments).where(eq(contentExperiments.id, id));
      res.json({ success: true });
    } catch (err) {
      console.error("Error deleting experiment:", err);
      res.status(500).json({ error: "Kunne ikke slette eksperiment" });
    }
  });

  app.post("/api/admin/content-experiments/:id/complete", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select().from(contentExperiments)
        .where(eq(contentExperiments.id, id));
      if (!experiment) return res.status(404).json({ error: "Eksperiment ikke funnet" });

      const startDate = new Date(experiment.startDate);
      const endDate = new Date(experiment.endDate);
      const experimentMetrics = await captureMetricsForWindow(startDate, endDate);

      let recommendation = "Utilstrekkelig data for anbefaling";
      if (experimentMetrics.articleCount >= 3) {
        const baselineMetrics = experiment.baselineMetrics as Record<string, number> | null;
        if (baselineMetrics?.avgViews) {
          const viewDiff = ((experimentMetrics.avgViews - baselineMetrics.avgViews) / baselineMetrics.avgViews) * 100;
          if (viewDiff > 10) recommendation = `Behold — ${Math.round(viewDiff)}% økning i trafikk`;
          else if (viewDiff < -10) recommendation = `Rull tilbake — ${Math.round(Math.abs(viewDiff))}% nedgang i trafikk`;
          else recommendation = "Juster videre — ingen signifikant endring observert";
        }
      }

      const [updated] = await db.update(contentExperiments).set({
        status: "completed",
        experimentMetrics,
        aiRecommendation: recommendation,
        updatedAt: new Date(),
      }).where(eq(contentExperiments.id, id)).returning();

      res.json(updated);
    } catch (error) {
      console.error("Complete experiment error:", error);
      res.status(500).json({ error: "Could not complete experiment" });
    }
  });

  app.post("/api/admin/content-experiments/:id/revert", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select().from(contentExperiments)
        .where(eq(contentExperiments.id, id));
      if (!experiment) return res.status(404).json({ error: "Eksperiment ikke funnet" });

      if (experiment.baselineSettings) {
        await revertToBaselineSettings(experiment.baselineSettings as Record<string, any>);
      }

      const [updated] = await db.update(contentExperiments).set({
        status: "reverted",
        userDecision: "reverted",
        updatedAt: new Date(),
      }).where(eq(contentExperiments.id, id)).returning();

      res.json(updated);
    } catch (error) {
      console.error("Revert experiment error:", error);
      res.status(500).json({ error: "Could not revert experiment" });
    }
  });
}
