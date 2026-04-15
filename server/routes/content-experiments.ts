import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { contentExperiments, insertContentExperimentSchema, articles, contentProposals, contentPlanItems, pageViews, pipelineSettings } from "@shared/schema";
import { eq, desc, and, gte, lte, sql, count, isNotNull, inArray } from "drizzle-orm";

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
          const publishedAfterStart = await db.select({
            avgViews: sql<number>`COALESCE(AVG(${articles.views}), 0)`,
            avgSeo: sql<number>`COALESCE(AVG(${articles.seoScore}), 0)`,
            count: sql<number>`COUNT(*)`,
          }).from(articles)
            .where(and(
              eq(articles.status, "published"),
              gte(articles.publishedAt, activeExp.startDate),
            ));

          const expMetrics = {
            avgViews: Math.round(Number(publishedAfterStart[0]?.avgViews) || 0),
            avgSeoScore: Math.round(Number(publishedAfterStart[0]?.avgSeo) || 0),
            articleCount: Number(publishedAfterStart[0]?.count) || 0,
          };

          let recommendation = "Utilstrekkelig data for anbefaling";
          if (expMetrics.articleCount >= 3) {
            const baselineMetrics = activeExp.baselineMetrics as Record<string, number> | null;
            if (baselineMetrics?.avgViews) {
              const viewDiff = ((expMetrics.avgViews - baselineMetrics.avgViews) / baselineMetrics.avgViews) * 100;
              if (viewDiff > 10) recommendation = `Behold — ${Math.round(viewDiff)}% økning i trafikk`;
              else if (viewDiff < -10) recommendation = `Rull tilbake — ${Math.round(Math.abs(viewDiff))}% nedgang i trafikk`;
              else recommendation = "Juster videre — ingen signifikant endring observert";
            }
          }

          await db.update(contentExperiments).set({
            status: "completed",
            experimentMetrics: expMetrics,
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

      if (approvedItems.length === 0) {
        const allApproved = await db.select().from(contentPlanItems)
          .where(eq(contentPlanItems.status, "approved"))
          .limit(5);

        if (allApproved.length === 0) {
          return res.json({ triggered: 0, experimentApplied, message: "Ingen godkjente artikler å generere" });
        }

        for (const item of allApproved) {
          await db.update(contentPlanItems)
            .set({ status: "generating" })
            .where(eq(contentPlanItems.id, item.id));
        }
        return res.json({ triggered: allApproved.length, experimentApplied, message: `${allApproved.length} artikler satt til generering` });
      }

      for (const item of approvedItems) {
        await db.update(contentPlanItems)
          .set({ status: "generating" })
          .where(eq(contentPlanItems.id, item.id));
      }

      res.json({ triggered: approvedItems.length, experimentApplied, message: `${approvedItems.length} ukens artikler satt til generering` });
    } catch (error) {
      console.error("Generate week error:", error);
      res.status(500).json({ error: "Kunne ikke starte ukesgenerering" });
    }
  });

  app.get("/api/admin/content-experiments", requireAdmin, async (_req, res) => {
    try {
      const experiments = await db.select().from(contentExperiments).orderBy(desc(contentExperiments.createdAt));
      res.json(experiments);
    } catch (error) {
      console.error("Get content experiments error:", error);
      res.status(500).json({ error: "Could not fetch experiments" });
    }
  });

  app.post("/api/admin/content-experiments", requireAdmin, async (req, res) => {
    try {
      const body = { ...req.body };
      if (typeof body.startDate === "string") body.startDate = new Date(body.startDate);
      if (typeof body.endDate === "string") body.endDate = new Date(body.endDate);

      const [currentSettings] = await db.select().from(pipelineSettings).limit(1);
      if (currentSettings) {
        body.baselineSettings = {
          defaultTone: currentSettings.defaultTone,
          defaultLength: currentSettings.defaultLength,
          articlesPerWeek: currentSettings.articlesPerWeek,
          imagePreference: currentSettings.imagePreference,
          brandMentionLevel: currentSettings.brandMentionLevel,
        };
      }

      const recentMetrics = await db.select({
        avgViews: sql<number>`COALESCE(AVG(${articles.views}), 0)`,
        avgSeo: sql<number>`COALESCE(AVG(${articles.seoScore}), 0)`,
        articleCount: sql<number>`COUNT(*)`,
      }).from(articles)
        .where(and(
          eq(articles.status, "published"),
          gte(articles.publishedAt, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)),
        ));

      body.baselineMetrics = {
        avgViews: Math.round(Number(recentMetrics[0]?.avgViews) || 0),
        avgSeoScore: Math.round(Number(recentMetrics[0]?.avgSeo) || 0),
        articleCount: Number(recentMetrics[0]?.articleCount) || 0,
      };

      const parsed = insertContentExperimentSchema.parse(body);
      const [experiment] = await db.insert(contentExperiments).values(parsed).returning();
      res.json(experiment);
    } catch (error: unknown) {
      console.error("Create content experiment error:", error);
      const zodError = error as { issues?: unknown[] };
      if (zodError?.issues) {
        return res.status(400).json({ error: "Ugyldig data", details: zodError.issues });
      }
      res.status(500).json({ error: "Could not create experiment" });
    }
  });

  app.patch("/api/admin/content-experiments/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { userDecision, status } = req.body;
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (userDecision) updates.userDecision = userDecision;
      if (status) updates.status = status;

      const [updated] = await db.update(contentExperiments)
        .set(updates)
        .where(eq(contentExperiments.id, id))
        .returning();
      res.json(updated);
    } catch (error) {
      console.error("Update content experiment error:", error);
      res.status(500).json({ error: "Could not update experiment" });
    }
  });

  app.delete("/api/admin/content-experiments/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(contentExperiments).where(eq(contentExperiments.id, req.params.id));
      res.json({ success: true });
    } catch (error) {
      console.error("Delete content experiment error:", error);
      res.status(500).json({ error: "Could not delete experiment" });
    }
  });

  app.post("/api/admin/content-experiments/:id/complete", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [experiment] = await db.select().from(contentExperiments)
        .where(eq(contentExperiments.id, id));
      if (!experiment) return res.status(404).json({ error: "Eksperiment ikke funnet" });

      const publishedAfterStart = await db.select({
        avgViews: sql<number>`COALESCE(AVG(${articles.views}), 0)`,
        avgSeo: sql<number>`COALESCE(AVG(${articles.seoScore}), 0)`,
        count: sql<number>`COUNT(*)`,
      }).from(articles)
        .where(and(
          eq(articles.status, "published"),
          gte(articles.publishedAt, experiment.startDate),
          lte(articles.publishedAt, experiment.endDate),
        ));

      const experimentMetrics = {
        avgViews: Math.round(Number(publishedAfterStart[0]?.avgViews) || 0),
        avgSeoScore: Math.round(Number(publishedAfterStart[0]?.avgSeo) || 0),
        articleCount: Number(publishedAfterStart[0]?.count) || 0,
      };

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
        const baseline = experiment.baselineSettings as Record<string, unknown>;
        const settingsUpdate: Record<string, unknown> = { updatedAt: new Date() };
        if (baseline.defaultTone) settingsUpdate.defaultTone = baseline.defaultTone;
        if (baseline.defaultLength) settingsUpdate.defaultLength = baseline.defaultLength;
        if (baseline.articlesPerWeek) settingsUpdate.articlesPerWeek = baseline.articlesPerWeek;
        if (baseline.imagePreference) settingsUpdate.imagePreference = baseline.imagePreference;

        const [current] = await db.select().from(pipelineSettings).limit(1);
        if (current) {
          await db.update(pipelineSettings).set(settingsUpdate).where(eq(pipelineSettings.id, current.id));
        }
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
