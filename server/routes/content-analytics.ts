import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { articles, categories, pageViews, sessions, conversions, orders, keywordRankings } from "@shared/schema";
import { eq, and, gte, lte, sql, desc, asc, count, sum, ne, isNotNull, inArray } from "drizzle-orm";
import { scoreArticle } from "../seo-scorer";
import { getInternalLinkSuggestions } from "../internal-linker";
import Anthropic from '@anthropic-ai/sdk';

const AI_REFERRER_DOMAINS = [
  'chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'claude.ai',
  'gemini.google.com', 'bard.google.com', 'copilot.microsoft.com',
  'meta.ai', 'you.com', 'deepseek.com', 'poe.com', 'mistral.ai',
];

export function registerContentAnalyticsRoutes(app: Express) {
  app.post("/api/content/score", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.body;
      if (!articleId) return res.status(400).json({ error: "articleId required" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId));
      if (!article) return res.status(404).json({ error: "Article not found" });

      const result = scoreArticle({
        content: article.content,
        title: article.title,
        metaTitle: article.metaTitle,
        metaDescription: article.metaDescription,
        keywords: article.keywords,
        featuredImageUrl: article.featuredImageUrl,
        featuredImageAlt: article.featuredImageAlt,
        faqSchema: article.faqSchema,
        shortAnswer: article.shortAnswer,
        definitions: article.definitions,
        howToSteps: article.howToSteps,
        citations: article.citations,
      });

      await db.update(articles).set({
        seoScore: result.seoScore,
        readabilityScore: result.readabilityScore,
        llmScore: result.llmScore,
        seoDetails: result.seoDetails as any,
        llmDetails: result.llmDetails as any,
        lastScoredAt: new Date(),
      }).where(eq(articles.id, articleId));

      res.json(result);
    } catch (error) {
      console.error("Score article error:", error);
      res.status(500).json({ error: "Could not score article" });
    }
  });

  app.post("/api/content/score-preview", requireAdmin, async (req, res) => {
    try {
      const { content, title, metaTitle, metaDescription, keywords, featuredImageUrl, featuredImageAlt, faqSchema, shortAnswer, definitions, howToSteps, citations, articleTemplate } = req.body;
      if (!content || !title) return res.status(400).json({ error: "content and title required" });

      const result = scoreArticle({ content, title, metaTitle, metaDescription, keywords, featuredImageUrl, featuredImageAlt, faqSchema, shortAnswer, definitions, howToSteps, citations, articleTemplate });
      res.json(result);
    } catch (error) {
      console.error("Score preview error:", error);
      res.status(500).json({ error: "Could not score content" });
    }
  });

  app.get("/api/content/internal-links/:articleId", requireAdmin, async (req, res) => {
    try {
      const [article] = await db.select().from(articles).where(eq(articles.id, req.params.articleId));
      if (!article) return res.status(404).json({ error: "Article not found" });

      const suggestions = await getInternalLinkSuggestions(
        article.id, article.content, article.categoryId, article.keywords
      );
      res.json({ suggestions });
    } catch (error) {
      console.error("Internal links error:", error);
      res.status(500).json({ error: "Could not get link suggestions" });
    }
  });

  app.get("/api/content-analytics/overview", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const since = new Date();
      since.setDate(since.getDate() - days);

      const [publishedCount] = await db.select({ count: count() }).from(articles).where(eq(articles.status, 'published'));
      const [draftCount] = await db.select({ count: count() }).from(articles).where(eq(articles.status, 'draft'));

      const avgScores = await db.select({
        avgSeo: sql<number>`COALESCE(AVG(${articles.seoScore}), 0)`,
        avgLix: sql<number>`COALESCE(AVG(${articles.readabilityScore}), 0)`,
        avgLlm: sql<number>`COALESCE(AVG(${articles.llmScore}), 0)`,
      }).from(articles).where(and(eq(articles.status, 'published'), isNotNull(articles.seoScore)));

      const blogViews = await db.select({
        totalViews: count(),
      }).from(pageViews).where(
        and(
          sql`${pageViews.url} LIKE '/blogg/%'`,
          gte(pageViews.createdAt, since),
        )
      );

      const trafficBreakdown = await db.select({
        trafficType: sql<string>`COALESCE(${pageViews.trafficType}, 'direct')`,
        viewCount: count(),
      }).from(pageViews).where(
        and(
          sql`${pageViews.url} LIKE '/blogg/%'`,
          gte(pageViews.createdAt, since),
        )
      ).groupBy(sql`COALESCE(${pageViews.trafficType}, 'direct')`);

      const dailyViews = await db.select({
        date: sql<string>`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`,
        viewCount: count(),
      }).from(pageViews).where(
        and(
          sql`${pageViews.url} LIKE '/blogg/%'`,
          gte(pageViews.createdAt, since),
        )
      ).groupBy(sql`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`).orderBy(asc(sql`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`));

      const topArticles = await db.select({
        url: pageViews.url,
        viewCount: count(),
      }).from(pageViews).where(
        and(
          sql`${pageViews.url} LIKE '/blogg/%'`,
          gte(pageViews.createdAt, since),
        )
      ).groupBy(pageViews.url).orderBy(desc(count())).limit(10);

      const publishVelocity = await db.select({
        week: sql<string>`TO_CHAR(DATE_TRUNC('week', ${articles.publishedAt}), 'YYYY-MM-DD')`,
        articleCount: count(),
      }).from(articles).where(
        and(
          eq(articles.status, 'published'),
          isNotNull(articles.publishedAt),
          gte(articles.publishedAt!, since),
        )
      ).groupBy(sql`DATE_TRUNC('week', ${articles.publishedAt})`).orderBy(asc(sql`DATE_TRUNC('week', ${articles.publishedAt})`));

      res.json({
        published: publishedCount?.count || 0,
        drafts: draftCount?.count || 0,
        avgSeoScore: Math.round(avgScores[0]?.avgSeo || 0),
        avgReadabilityScore: Math.round(avgScores[0]?.avgLix || 0),
        avgLlmScore: Math.round(avgScores[0]?.avgLlm || 0),
        totalBlogViews: blogViews[0]?.totalViews || 0,
        trafficBreakdown: trafficBreakdown.map(t => ({ type: t.trafficType, count: Number(t.viewCount) })),
        dailyViews: dailyViews.map(d => ({ date: d.date, views: Number(d.viewCount) })),
        topArticles: topArticles.map(a => ({ url: a.url, views: Number(a.viewCount) })),
        publishVelocity: publishVelocity.map(v => ({ week: v.week, count: Number(v.articleCount) })),
      });
    } catch (error) {
      console.error("Content analytics overview error:", error);
      res.status(500).json({ error: "Could not get content analytics" });
    }
  });

  app.get("/api/content-analytics/ai-traffic", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const since = new Date();
      since.setDate(since.getDate() - days);

      const aiTraffic = await db.select({
        date: sql<string>`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`,
        viewCount: count(),
      }).from(pageViews).where(
        and(
          eq(pageViews.trafficType, 'ai_search'),
          gte(pageViews.createdAt, since),
        )
      ).groupBy(sql`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`).orderBy(asc(sql`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`));

      const byPlatform = await db.select({
        referrer: pageViews.referrer,
        viewCount: count(),
      }).from(pageViews).where(
        and(
          eq(pageViews.trafficType, 'ai_search'),
          gte(pageViews.createdAt, since),
          isNotNull(pageViews.referrer),
        )
      ).groupBy(pageViews.referrer).orderBy(desc(count()));

      const platformMap: Record<string, number> = {};
      byPlatform.forEach(r => {
        const ref = (r.referrer || '').toLowerCase();
        let platform = 'Other';
        if (ref.includes('chatgpt') || ref.includes('openai')) platform = 'ChatGPT';
        else if (ref.includes('perplexity')) platform = 'Perplexity';
        else if (ref.includes('claude') || ref.includes('anthropic')) platform = 'Claude';
        else if (ref.includes('gemini') || ref.includes('bard')) platform = 'Gemini';
        else if (ref.includes('copilot')) platform = 'Copilot';
        else if (ref.includes('meta.ai')) platform = 'Meta AI';
        else if (ref.includes('deepseek')) platform = 'DeepSeek';
        platformMap[platform] = (platformMap[platform] || 0) + Number(r.viewCount);
      });

      const topAiArticles = await db.select({
        url: pageViews.url,
        viewCount: count(),
      }).from(pageViews).where(
        and(
          eq(pageViews.trafficType, 'ai_search'),
          sql`${pageViews.url} LIKE '/blogg/%'`,
          gte(pageViews.createdAt, since),
        )
      ).groupBy(pageViews.url).orderBy(desc(count())).limit(10);

      const totalAi = await db.select({ count: count() }).from(pageViews).where(
        and(eq(pageViews.trafficType, 'ai_search'), gte(pageViews.createdAt, since))
      );
      const totalAll = await db.select({ count: count() }).from(pageViews).where(
        gte(pageViews.createdAt, since)
      );

      const aiConversions = await db.select({ count: count() }).from(conversions)
        .innerJoin(sessions, eq(conversions.sessionId, sessions.id))
        .where(and(eq(sessions.trafficType, 'ai_search'), gte(conversions.createdAt, since)));

      const totalConversions = await db.select({ count: count() }).from(conversions)
        .where(gte(conversions.createdAt, since));

      res.json({
        dailyAiTraffic: aiTraffic.map(d => ({ date: d.date, views: Number(d.viewCount) })),
        byPlatform: Object.entries(platformMap).map(([platform, count]) => ({ platform, count })).sort((a, b) => b.count - a.count),
        topArticles: topAiArticles.map(a => ({ url: a.url, views: Number(a.viewCount) })),
        totalAiViews: Number(totalAi[0]?.count || 0),
        totalViews: Number(totalAll[0]?.count || 0),
        aiSharePercent: totalAll[0]?.count ? ((Number(totalAi[0]?.count || 0) / Number(totalAll[0]?.count)) * 100).toFixed(2) : '0',
        aiConversions: Number(aiConversions[0]?.count || 0),
        totalConversions: Number(totalConversions[0]?.count || 0),
        aiConversionRate: totalAi[0]?.count ? ((Number(aiConversions[0]?.count || 0) / Number(totalAi[0]?.count || 1)) * 100).toFixed(2) : '0',
      });
    } catch (error) {
      console.error("AI traffic analytics error:", error);
      res.status(500).json({ error: "Could not get AI traffic data" });
    }
  });

  app.get("/api/content-analytics/article/:slug", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const since = new Date();
      since.setDate(since.getDate() - days);

      const [article] = await db.select().from(articles).where(eq(articles.slug, req.params.slug));
      if (!article) return res.status(404).json({ error: "Article not found" });

      const articleUrl = `/blogg/${article.slug}`;

      const dailyViews = await db.select({
        date: sql<string>`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`,
        viewCount: count(),
      }).from(pageViews).where(
        and(eq(pageViews.url, articleUrl), gte(pageViews.createdAt, since))
      ).groupBy(sql`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`).orderBy(asc(sql`TO_CHAR(${pageViews.createdAt}, 'YYYY-MM-DD')`));

      const trafficBreakdown = await db.select({
        trafficType: sql<string>`COALESCE(${pageViews.trafficType}, 'direct')`,
        viewCount: count(),
      }).from(pageViews).where(
        and(eq(pageViews.url, articleUrl), gte(pageViews.createdAt, since))
      ).groupBy(sql`COALESCE(${pageViews.trafficType}, 'direct')`);

      const referrers = await db.select({
        referrer: pageViews.referrer,
        viewCount: count(),
      }).from(pageViews).where(
        and(eq(pageViews.url, articleUrl), gte(pageViews.createdAt, since), isNotNull(pageViews.referrer))
      ).groupBy(pageViews.referrer).orderBy(desc(count())).limit(20);

      const prevSince = new Date(since);
      prevSince.setDate(prevSince.getDate() - days);
      const currentViews = await db.select({ count: count() }).from(pageViews).where(
        and(eq(pageViews.url, articleUrl), gte(pageViews.createdAt, since))
      );
      const prevViews = await db.select({ count: count() }).from(pageViews).where(
        and(eq(pageViews.url, articleUrl), gte(pageViews.createdAt, prevSince), lte(pageViews.createdAt, since))
      );

      const currentCount = Number(currentViews[0]?.count || 0);
      const prevCount = Number(prevViews[0]?.count || 0);
      const growthPercent = prevCount > 0 ? ((currentCount - prevCount) / prevCount * 100).toFixed(1) : null;
      const decayAlert = prevCount > 10 && currentCount < prevCount * 0.8;

      res.json({
        article: {
          id: article.id, title: article.title, slug: article.slug,
          publishedAt: article.publishedAt, views: article.views,
          seoScore: article.seoScore, readabilityScore: article.readabilityScore, llmScore: article.llmScore,
          keywords: article.keywords, categoryId: article.categoryId,
        },
        dailyViews: dailyViews.map(d => ({ date: d.date, views: Number(d.viewCount) })),
        trafficBreakdown: trafficBreakdown.map(t => ({ type: t.trafficType, count: Number(t.viewCount) })),
        referrers: referrers.map(r => ({ referrer: r.referrer, count: Number(r.viewCount) })),
        totalViews: currentCount,
        previousPeriodViews: prevCount,
        growthPercent,
        decayAlert,
      });
    } catch (error) {
      console.error("Article analytics error:", error);
      res.status(500).json({ error: "Could not get article analytics" });
    }
  });

  app.get("/api/content-analytics/category-performance", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const since = new Date();
      since.setDate(since.getDate() - days);

      const allCategories = await db.select().from(categories);

      const categoryArticles = await db.select({
        categoryId: articles.categoryId,
        articleCount: count(),
        avgSeoScore: sql<number>`COALESCE(AVG(${articles.seoScore}), 0)`,
        avgLlmScore: sql<number>`COALESCE(AVG(${articles.llmScore}), 0)`,
      }).from(articles).where(eq(articles.status, 'published')).groupBy(articles.categoryId);

      const result = allCategories.map(cat => {
        const stats = categoryArticles.find(a => a.categoryId === cat.id);
        return {
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          articleCount: Number(stats?.articleCount || 0),
          avgSeoScore: Math.round(stats?.avgSeoScore || 0),
          avgLlmScore: Math.round(stats?.avgLlmScore || 0),
        };
      });

      res.json({ categories: result });
    } catch (error) {
      console.error("Category performance error:", error);
      res.status(500).json({ error: "Could not get category performance" });
    }
  });

  app.get("/api/content-analytics/scores-overview", requireAdmin, async (req, res) => {
    try {
      const scoredArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        seoScore: articles.seoScore,
        readabilityScore: articles.readabilityScore,
        llmScore: articles.llmScore,
        lastScoredAt: articles.lastScoredAt,
        publishedAt: articles.publishedAt,
        views: articles.views,
        refreshedAt: articles.refreshedAt,
        refreshCount: articles.refreshCount,
      }).from(articles).where(
        and(eq(articles.status, 'published'), isNotNull(articles.seoScore))
      ).orderBy(desc(articles.seoScore));

      const needsScoring = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
      }).from(articles).where(
        and(eq(articles.status, 'published'), sql`${articles.seoScore} IS NULL`)
      );

      res.json({
        scored: scoredArticles,
        needsScoring: needsScoring,
      });
    } catch (error) {
      console.error("Scores overview error:", error);
      res.status(500).json({ error: "Could not get scores overview" });
    }
  });

  app.post("/api/content-analytics/score-all", requireAdmin, async (req, res) => {
    try {
      const allPublished = await db.select().from(articles).where(eq(articles.status, 'published'));
      let scored = 0;

      for (const article of allPublished) {
        try {
          const result = scoreArticle({
            content: article.content,
            title: article.title,
            metaTitle: article.metaTitle,
            metaDescription: article.metaDescription,
            keywords: article.keywords,
            featuredImageUrl: article.featuredImageUrl,
            featuredImageAlt: article.featuredImageAlt,
            faqSchema: article.faqSchema,
            shortAnswer: article.shortAnswer,
            definitions: article.definitions,
            howToSteps: article.howToSteps,
            citations: article.citations,
          });

          await db.update(articles).set({
            seoScore: result.seoScore,
            readabilityScore: result.readabilityScore,
            llmScore: result.llmScore,
            seoDetails: result.seoDetails as any,
            llmDetails: result.llmDetails as any,
            lastScoredAt: new Date(),
          }).where(eq(articles.id, article.id));
          scored++;
        } catch (e) {
          console.error(`Score error for ${article.slug}:`, e);
        }
      }

      res.json({ scored, total: allPublished.length });
    } catch (error) {
      console.error("Score all error:", error);
      res.status(500).json({ error: "Could not score articles" });
    }
  });

  app.get("/api/content-analytics/improvement-candidates", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const publishedArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        seoScore: articles.seoScore,
        readabilityScore: articles.readabilityScore,
        llmScore: articles.llmScore,
        seoDetails: articles.seoDetails,
        llmDetails: articles.llmDetails,
        publishedAt: articles.publishedAt,
        categoryId: articles.categoryId,
      }).from(articles).where(eq(articles.status, 'published'));

      const midDate = new Date(startDate);
      midDate.setDate(midDate.getDate() + Math.floor(days / 2));

      const slugs = publishedArticles.map(a => `/${a.slug}`);
      
      const currentViewsBatch = slugs.length > 0 ? await db.select({
        url: pageViews.url,
        viewCount: count(),
      }).from(pageViews)
        .where(and(
          inArray(pageViews.url, slugs),
          gte(pageViews.createdAt, midDate)
        ))
        .groupBy(pageViews.url) : [];

      const previousViewsBatch = slugs.length > 0 ? await db.select({
        url: pageViews.url,
        viewCount: count(),
      }).from(pageViews)
        .where(and(
          inArray(pageViews.url, slugs),
          gte(pageViews.createdAt, startDate),
          lte(pageViews.createdAt, midDate)
        ))
        .groupBy(pageViews.url) : [];

      const currentMap = new Map(currentViewsBatch.map(v => [v.url, v.viewCount]));
      const previousMap = new Map(previousViewsBatch.map(v => [v.url, v.viewCount]));

      const articleViewsMap = new Map<string, { current: number; previous: number }>();
      for (const article of publishedArticles) {
        articleViewsMap.set(article.id, {
          current: currentMap.get(`/${article.slug}`) || 0,
          previous: previousMap.get(`/${article.slug}`) || 0,
        });
      }

      const candidates = publishedArticles.map(article => {
        const views = articleViewsMap.get(article.id) || { current: 0, previous: 0 };
        const trafficDecline = views.previous > 0
          ? ((views.current - views.previous) / views.previous) * 100
          : 0;

        const issues: string[] = [];
        if ((article.seoScore || 0) < 60) issues.push("Lav SEO-score");
        if ((article.readabilityScore || 0) > 45) issues.push("For vanskelig lesbarhet (LIX)");
        if ((article.readabilityScore || 0) < 25) issues.push("For enkelt spr\u00e5k (LIX)");
        if ((article.llmScore || 0) < 50) issues.push("Lav LLM/GEO-score");
        if (trafficDecline < -20) issues.push(`Trafikknedgang ${Math.round(trafficDecline)}%`);

        const improvementScore = (
          Math.max(0, 100 - (article.seoScore || 0)) * 0.3 +
          Math.max(0, 100 - (article.llmScore || 0)) * 0.3 +
          Math.abs(Math.min(0, trafficDecline)) * 0.4
        );

        return {
          ...article,
          views,
          trafficDecline: Math.round(trafficDecline),
          issues,
          improvementScore: Math.round(improvementScore),
        };
      })
        .filter(a => a.issues.length > 0)
        .sort((a, b) => b.improvementScore - a.improvementScore)
        .slice(0, 20);

      res.json(candidates);
    } catch (error) {
      console.error("Improvement candidates error:", error);
      res.status(500).json({ error: "Could not get improvement candidates" });
    }
  });

  app.post("/api/content-analytics/ai-improve", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.body;
      if (!articleId) return res.status(400).json({ error: "articleId required" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId));
      if (!article) return res.status(404).json({ error: "Article not found" });

      const scores = scoreArticle({
        content: article.content,
        title: article.title,
        metaTitle: article.metaTitle,
        metaDescription: article.metaDescription,
        keywords: article.keywords,
        featuredImageUrl: article.featuredImageUrl,
        featuredImageAlt: article.featuredImageAlt,
        faqSchema: article.faqSchema,
        shortAnswer: article.shortAnswer,
        definitions: article.definitions,
        howToSteps: article.howToSteps,
        citations: article.citations,
      });

      const seoWeaknesses = Object.entries(scores.seoDetails || {})
        .filter(([, v]: [string, any]) => v.score < v.max * 0.6)
        .map(([k, v]: [string, any]) => `${k}: ${v.score}/${v.max} - ${v.suggestion || "Trenger forbedring"}`);

      const llmWeaknesses = Object.entries(scores.llmDetails || {})
        .filter(([, v]: [string, any]) => v.score < v.max * 0.6)
        .map(([k, v]: [string, any]) => `${k}: ${v.score}/${v.max} - ${v.suggestion || "Trenger forbedring"}`);

      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 2000,
        messages: [{
          role: "user",
          content: `Du er en norsk SEO- og innholdsekspert. Analyser denne artikkelen og gi konkrete forbedringsforslag.

**Artikkel:** "${article.title}"
**Slug:** ${article.slug}
**Nøkkelord:** ${article.keywords || "Ingen"}

**Gjeldende poengsum:**
- SEO: ${scores.seoScore}/100
- LIX (lesbarhet): ${scores.readabilityScore}
- LLM/GEO: ${scores.llmScore}/100

**SEO-svakheter:**
${seoWeaknesses.length > 0 ? seoWeaknesses.join("\n") : "Ingen alvorlige svakheter"}

**LLM/GEO-svakheter:**
${llmWeaknesses.length > 0 ? llmWeaknesses.join("\n") : "Ingen alvorlige svakheter"}

**Innhold (forkortet):**
${(article.content || "").substring(0, 3000)}

Gi 5-8 konkrete, prioriterte forbedringsforslag på norsk. For hvert forslag:
1. Kategori (SEO/Lesbarhet/LLM/Innhold)
2. Prioritet (Høy/Medium/Lav)
3. Hva som bør endres (spesifikt)
4. Forventet påvirkning på poengsum

Svar i JSON-format:
{
  "suggestions": [
    {
      "category": "SEO",
      "priority": "Høy",
      "title": "Kort tittel",
      "description": "Detaljert forklaring",
      "expectedImpact": "+10 SEO-poeng"
    }
  ],
  "summary": "Kort oppsummering av artikkelen sin tilstand"
}`
        }],
      });

      const textBlock = response.content.find((c: any) => c.type === 'text');
      let parsed;
      try {
        const jsonStr = (textBlock as any)?.text?.match(/\{[\s\S]*\}/)?.[0] || '{}';
        parsed = JSON.parse(jsonStr);
      } catch {
        parsed = { suggestions: [], summary: (textBlock as any)?.text || "" };
      }

      res.json({
        articleId: article.id,
        title: article.title,
        currentScores: {
          seo: scores.seoScore,
          lix: scores.readabilityScore,
          llm: scores.llmScore,
        },
        ...parsed,
      });
    } catch (error) {
      console.error("AI improve error:", error);
      res.status(500).json({ error: "Could not generate improvements" });
    }
  });

  app.get("/api/content-analytics/monthly-report", requireAdmin, async (req, res) => {
    try {
      const now = new Date();
      const month = parseInt(req.query.month as string) || now.getMonth() + 1;
      const year = parseInt(req.query.year as string) || now.getFullYear();

      const startDate = new Date(year, month - 1, 1);
      const endDate = new Date(year, month, 0, 23, 59, 59);

      const prevStartDate = new Date(year, month - 2, 1);
      const prevEndDate = new Date(year, month - 1, 0, 23, 59, 59);

      const [currentViews] = await db.select({ count: count() }).from(pageViews)
        .where(and(
          sql`${pageViews.url} LIKE '/blogg%' OR (${pageViews.url} LIKE '/%' AND LENGTH(${pageViews.url}) > 5)`,
          gte(pageViews.createdAt, startDate),
          lte(pageViews.createdAt, endDate)
        ));

      const [prevViews] = await db.select({ count: count() }).from(pageViews)
        .where(and(
          sql`${pageViews.url} LIKE '/blogg%' OR (${pageViews.url} LIKE '/%' AND LENGTH(${pageViews.url}) > 5)`,
          gte(pageViews.createdAt, prevStartDate),
          lte(pageViews.createdAt, prevEndDate)
        ));

      const [currentAiViews] = await db.select({ count: count() }).from(pageViews)
        .where(and(
          eq(pageViews.trafficType, 'ai_search'),
          gte(pageViews.createdAt, startDate),
          lte(pageViews.createdAt, endDate)
        ));

      const [prevAiViews] = await db.select({ count: count() }).from(pageViews)
        .where(and(
          eq(pageViews.trafficType, 'ai_search'),
          gte(pageViews.createdAt, prevStartDate),
          lte(pageViews.createdAt, prevEndDate)
        ));

      const publishedThisMonth = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        seoScore: articles.seoScore,
        readabilityScore: articles.readabilityScore,
        llmScore: articles.llmScore,
      }).from(articles).where(and(
        eq(articles.status, 'published'),
        gte(articles.publishedAt, startDate),
        lte(articles.publishedAt, endDate)
      ));

      const allPublished = await db.select({
        seoScore: articles.seoScore,
        readabilityScore: articles.readabilityScore,
        llmScore: articles.llmScore,
      }).from(articles).where(eq(articles.status, 'published'));

      const avgSeo = allPublished.length > 0
        ? Math.round(allPublished.reduce((s, a) => s + (a.seoScore || 0), 0) / allPublished.length)
        : 0;
      const avgLix = allPublished.length > 0
        ? Math.round(allPublished.reduce((s, a) => s + (a.readabilityScore || 0), 0) / allPublished.length)
        : 0;
      const avgLlm = allPublished.length > 0
        ? Math.round(allPublished.reduce((s, a) => s + (a.llmScore || 0), 0) / allPublished.length)
        : 0;

      const topArticles = await db.select({
        title: articles.title,
        slug: articles.slug,
        views: sql<number>`(SELECT COUNT(*) FROM page_views WHERE url = '/' || ${articles.slug} AND created_at >= ${startDate} AND created_at <= ${endDate})`,
      }).from(articles)
        .where(eq(articles.status, 'published'))
        .orderBy(desc(sql`(SELECT COUNT(*) FROM page_views WHERE url = '/' || ${articles.slug} AND created_at >= ${startDate} AND created_at <= ${endDate})`))
        .limit(10);

      const viewsChange = (prevViews?.count || 0) > 0
        ? Math.round(((currentViews?.count || 0) - (prevViews?.count || 0)) / (prevViews?.count || 1) * 100)
        : 0;

      const aiViewsChange = (prevAiViews?.count || 0) > 0
        ? Math.round(((currentAiViews?.count || 0) - (prevAiViews?.count || 0)) / (prevAiViews?.count || 1) * 100)
        : 0;

      const monthNames = ["januar", "februar", "mars", "april", "mai", "juni",
        "juli", "august", "september", "oktober", "november", "desember"];

      res.json({
        period: `${monthNames[month - 1]} ${year}`,
        month,
        year,
        overview: {
          totalViews: currentViews?.count || 0,
          viewsChange,
          aiViews: currentAiViews?.count || 0,
          aiViewsChange,
          aiTrafficShare: (currentViews?.count || 0) > 0
            ? Math.round(((currentAiViews?.count || 0) / (currentViews?.count || 1)) * 100)
            : 0,
          publishedCount: publishedThisMonth.length,
          totalPublished: allPublished.length,
        },
        scores: {
          avgSeo,
          avgLix,
          avgLlm,
        },
        newArticles: publishedThisMonth,
        topArticles,
      });
    } catch (error) {
      console.error("Monthly report error:", error);
      res.status(500).json({ error: "Could not generate monthly report" });
    }
  });

  app.post("/api/content-analytics/monthly-report/ai-summary", requireAdmin, async (req, res) => {
    try {
      const { reportData } = req.body;
      if (!reportData) return res.status(400).json({ error: "reportData required" });

      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1500,
        messages: [{
          role: "user",
          content: `Du er en norsk innholdsanalytiker. Lag en kort m\u00e5nedlig oppsummering med forbedringsforslag basert p\u00e5 denne rapporten.

**Periode:** ${reportData.period}
**Totale visninger:** ${reportData.overview.totalViews} (${reportData.overview.viewsChange > 0 ? "+" : ""}${reportData.overview.viewsChange}% fra forrige m\u00e5ned)
**AI-trafikk:** ${reportData.overview.aiViews} (${reportData.overview.aiTrafficShare}% av total)
**Publiserte artikler denne m\u00e5neden:** ${reportData.overview.publishedCount}
**Gjennomsnittlige poeng:** SEO ${reportData.scores.avgSeo}, LIX ${reportData.scores.avgLix}, LLM ${reportData.scores.avgLlm}
**Topp 5 artikler:** ${reportData.topArticles?.slice(0, 5).map((a: any) => `${a.title} (${a.views} visninger)`).join(", ")}

Gi:
1. En kort oppsummering (2-3 setninger)
2. 3 viktigste positive trender
3. 3 forbedringsomr\u00e5der med konkrete tiltak
4. M\u00e5l for neste m\u00e5ned

Svar p\u00e5 norsk i JSON:
{
  "summary": "...",
  "positives": ["...", "...", "..."],
  "improvements": [{"area": "...", "action": "..."}],
  "goals": ["...", "...", "..."]
}`
        }],
      });

      const textBlock = response.content.find((c: any) => c.type === 'text');
      let parsed;
      try {
        const jsonStr = (textBlock as any)?.text?.match(/\{[\s\S]*\}/)?.[0] || '{}';
        parsed = JSON.parse(jsonStr);
      } catch {
        parsed = { summary: (textBlock as any)?.text || "", positives: [], improvements: [], goals: [] };
      }

      res.json(parsed);
    } catch (error) {
      console.error("AI summary error:", error);
      res.status(500).json({ error: "Could not generate AI summary" });
    }
  });

  app.get("/api/content-analytics/refreshed-articles", requireAdmin, async (req, res) => {
    try {
      const refreshedArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        refreshedAt: articles.refreshedAt,
        refreshCount: articles.refreshCount,
        seoScore: articles.seoScore,
        llmScore: articles.llmScore,
        readabilityScore: articles.readabilityScore,
        status: articles.status,
        reviewStatus: articles.reviewStatus,
        publishedAt: articles.publishedAt,
      }).from(articles)
        .where(isNotNull(articles.refreshedAt))
        .orderBy(desc(articles.refreshedAt))
        .limit(20);

      res.json(refreshedArticles);
    } catch (error) {
      console.error("Refreshed articles error:", error);
      res.status(500).json({ error: "Could not get refreshed articles" });
    }
  });

  app.get("/api/content-analytics/keyword-revenue", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 90;
      const since = new Date();
      since.setDate(since.getDate() - days);

      const rankings = await db
        .select({
          keyword: keywordRankings.keyword,
          rank: keywordRankings.position,
          url: keywordRankings.url,
          searchVolume: keywordRankings.searchVolume,
          checkedAt: keywordRankings.checkedAt,
        })
        .from(keywordRankings)
        .orderBy(desc(keywordRankings.checkedAt));

      const latestByKeyword = new Map<string, { keyword: string; rank: number | null; url: string | null; searchVolume: number | null }>();
      for (const r of rankings) {
        if (!latestByKeyword.has(r.keyword)) {
          latestByKeyword.set(r.keyword, r);
        }
      }

      const completedOrders = await db
        .select({
          landingPage: orders.landingPage,
          orderValue: orders.orderValue,
        })
        .from(orders)
        .where(and(
          eq(orders.status, "completed"),
          gte(orders.createdAt, since),
          isNotNull(orders.landingPage)
        ));

      const allArticles = await db
        .select({ slug: articles.slug, title: articles.title })
        .from(articles)
        .where(eq(articles.status, "published"));

      const articleSlugs = new Set(allArticles.map(a => a.slug));

      const pageViewCounts = await db
        .select({
          url: pageViews.url,
          views: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, since))
        .groupBy(pageViews.url);

      const viewsByUrl = new Map<string, number>();
      for (const pv of pageViewCounts) {
        if (pv.url) viewsByUrl.set(pv.url, Number(pv.views));
      }

      const revenueBySlug = new Map<string, { conversions: number; revenue: number }>();
      for (const o of completedOrders) {
        if (!o.landingPage) continue;
        const slug = o.landingPage.replace(/^\/artikkel\//, "").replace(/^\/blogg\//, "");
        if (!articleSlugs.has(slug) && !o.landingPage.includes("/artikkel/") && !o.landingPage.includes("/blogg/")) continue;
        const existing = revenueBySlug.get(slug) || { conversions: 0, revenue: 0 };
        existing.conversions++;
        existing.revenue += o.orderValue || 0;
        revenueBySlug.set(slug, existing);
      }

      const results: Array<{
        keyword: string;
        position: number | null;
        searchVolume: number | null;
        url: string | null;
        articleTitle: string | null;
        traffic: number;
        conversions: number;
        revenue: number;
        roi: number | null;
      }> = [];

      for (const [keyword, rankData] of latestByKeyword) {
        let matchedSlug: string | null = null;
        let articleTitle: string | null = null;
        if (rankData.url) {
          const urlPath = rankData.url.replace(/^https?:\/\/[^/]+/, "");
          matchedSlug = urlPath.replace(/^\/artikkel\//, "").replace(/^\/blogg\//, "").replace(/\/$/, "");
          const art = allArticles.find(a => a.slug === matchedSlug);
          if (art) articleTitle = art.title;
        }

        const traffic = rankData.url ? (viewsByUrl.get(rankData.url.replace(/^https?:\/\/[^/]+/, "")) || 0) : 0;
        const convData = matchedSlug ? (revenueBySlug.get(matchedSlug) || { conversions: 0, revenue: 0 }) : { conversions: 0, revenue: 0 };

        results.push({
          keyword,
          position: rankData.rank,
          searchVolume: rankData.searchVolume,
          url: rankData.url,
          articleTitle,
          traffic,
          conversions: convData.conversions,
          revenue: convData.revenue,
          roi: traffic > 0 && convData.conversions > 0 ? Math.round((convData.conversions / traffic) * 10000) / 100 : null,
        });
      }

      results.sort((a, b) => b.revenue - a.revenue);
      res.json(results);
    } catch (error) {
      console.error("Keyword revenue error:", error);
      res.status(500).json({ error: "Kunne ikke hente søkeord-inntekt" });
    }
  });

  app.get("/api/content-analytics/article-stats", requireAdmin, async (req, res) => {
    try {
      const days = 90;
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const allArticles = await db
        .select({ id: articles.id, slug: articles.slug })
        .from(articles);

      const articleSlugs = allArticles.map(a => `/${a.slug}`);

      const conversionsByVisitor = await db
        .select({
          visitorId: conversions.visitorId,
          value: conversions.value,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate));

      const convertedVisitors = new Map<string, number>();
      for (const c of conversionsByVisitor) {
        const existing = convertedVisitors.get(c.visitorId) || 0;
        convertedVisitors.set(c.visitorId, existing + (c.value || 0));
      }

      const articlePageViews = await db
        .select({
          url: pageViews.url,
          visitorId: pageViews.visitorId,
        })
        .from(pageViews)
        .where(
          and(
            gte(pageViews.createdAt, startDate),
            sql`${pageViews.url} LIKE '/%'`
          )
        );

      const statsMap: Record<string, { revenue: number; conversions: number; views: number }> = {};

      for (const slug of articleSlugs) {
        statsMap[slug] = { revenue: 0, conversions: 0, views: 0 };
      }

      const slugVisitors = new Map<string, Set<string>>();
      for (const pv of articlePageViews) {
        if (articleSlugs.includes(pv.url)) {
          if (!statsMap[pv.url]) statsMap[pv.url] = { revenue: 0, conversions: 0, views: 0 };
          statsMap[pv.url].views++;

          if (!slugVisitors.has(pv.url)) slugVisitors.set(pv.url, new Set());
          slugVisitors.get(pv.url)!.add(pv.visitorId);
        }
      }

      for (const [slug, visitors] of slugVisitors) {
        for (const visitorId of visitors) {
          if (convertedVisitors.has(visitorId)) {
            statsMap[slug].conversions++;
            statsMap[slug].revenue += convertedVisitors.get(visitorId)!;
          }
        }
      }

      const result: Record<string, { revenue: number; conversions: number; conversionRate: number }> = {};
      for (const article of allArticles) {
        const slug = `/${article.slug}`;
        const stats = statsMap[slug];
        if (stats) {
          result[article.id] = {
            revenue: Math.round(stats.revenue),
            conversions: stats.conversions,
            conversionRate: stats.views > 0 ? Math.round((stats.conversions / stats.views) * 10000) / 100 : 0,
          };
        }
      }

      res.json(result);
    } catch (error) {
      console.error("Article stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente artikkelstatistikk" });
    }
  });
}
