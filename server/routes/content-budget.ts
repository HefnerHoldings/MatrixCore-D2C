import type { Express } from "express";
import { requireAdmin } from "../auth";
import { isValidId, parseDateRange } from "./shared";
import { db } from "../db";
import { eq, desc, and, sql, gte, lte, count, sum } from "drizzle-orm";
import { contentCosts, articles, pageViews, orders, conversions, categories } from "@shared/schema";

export function registerContentBudgetRoutes(app: Express) {

  app.post("/api/admin/content-budget/cost", requireAdmin, async (req, res) => {
    try {
      const { articleId, costType, amountTokens, amountNok, description } = req.body;

      if (!articleId || !isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }
      if (!costType || !["ai_generation", "ai_revision", "stock_image"].includes(costType)) {
        return res.status(400).json({ error: "Ugyldig kosttype" });
      }

      const [article] = await db.select({ id: articles.id }).from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      const [created] = await db.insert(contentCosts).values({
        articleId,
        costType,
        amountTokens: amountTokens ? Math.round(Number(amountTokens)) : null,
        amountNok: amountNok ? Math.round(Number(amountNok)) : null,
        description: description || null,
      }).returning();

      if (amountTokens && Number(amountTokens) > 0) {
        await db.update(articles)
          .set({ contentCostTokens: sql`COALESCE(${articles.contentCostTokens}, 0) + ${Math.round(Number(amountTokens))}` })
          .where(eq(articles.id, articleId));
      }

      res.json(created);
    } catch (error) {
      console.error("Content cost create error:", error);
      res.status(500).json({ error: "Kunne ikke registrere kostnad" });
    }
  });

  app.get("/api/admin/content-budget/costs/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const costs = await db.select().from(contentCosts)
        .where(eq(contentCosts.articleId, articleId))
        .orderBy(desc(contentCosts.createdAt));

      const [totals] = await db.select({
        totalNok: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        totalTokens: sql<number>`COALESCE(SUM(${contentCosts.amountTokens}), 0)`,
        count: count(),
      }).from(contentCosts).where(eq(contentCosts.articleId, articleId));

      res.json({
        costs,
        totals: {
          totalNok: Number(totals.totalNok),
          totalTokens: Number(totals.totalTokens),
          count: Number(totals.count),
        },
      });
    } catch (error) {
      console.error("Content costs fetch error:", error);
      res.status(500).json({ error: "Kunne ikke hente kostnader" });
    }
  });

  app.get("/api/admin/content-budget", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string }
      );

      const [totalResult] = await db.select({
        totalCostNok: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        totalCostTokens: sql<number>`COALESCE(SUM(${contentCosts.amountTokens}), 0)`,
      }).from(contentCosts)
        .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate)));

      const [articlesResult] = await db.select({
        count: count(),
      }).from(articles)
        .where(and(gte(articles.createdAt, startDate), lte(articles.createdAt, endDate)));

      const costByType = await db.select({
        costType: contentCosts.costType,
        totalNok: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        totalTokens: sql<number>`COALESCE(SUM(${contentCosts.amountTokens}), 0)`,
        count: count(),
      }).from(contentCosts)
        .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate)))
        .groupBy(contentCosts.costType);

      const totalCostNok = Number(totalResult.totalCostNok);
      const totalCostTokens = Number(totalResult.totalCostTokens);
      const articlesGenerated = Number(articlesResult.count);

      res.json({
        totalCostNok,
        totalCostTokens,
        articlesGenerated,
        costByType: costByType.map(r => ({
          costType: r.costType,
          totalNok: Number(r.totalNok),
          totalTokens: Number(r.totalTokens),
          count: Number(r.count),
        })),
        avgCostPerArticle: articlesGenerated > 0 ? Math.round(totalCostNok / articlesGenerated) : 0,
      });
    } catch (error) {
      console.error("Budget overview error:", error);
      res.status(500).json({ error: "Kunne ikke hente budsjettdata" });
    }
  });

  app.get("/api/admin/content-budget/by-period", requireAdmin, async (req, res) => {
    try {
      const groupBy = (req.query.groupBy as string) === "month" ? "month" : "week";
      const { startDate, endDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string },
        90
      );

      const truncExpr = groupBy === "month"
        ? sql`DATE_TRUNC('month', ${contentCosts.createdAt})`
        : sql`DATE_TRUNC('week', ${contentCosts.createdAt})`;

      const periodData = await db.select({
        period: sql<string>`TO_CHAR(${truncExpr}, 'YYYY-MM-DD')`,
        costNok: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        articles: sql<number>`COUNT(DISTINCT ${contentCosts.articleId})`,
      }).from(contentCosts)
        .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate)))
        .groupBy(truncExpr)
        .orderBy(truncExpr);

      res.json(periodData.map(r => ({
        period: r.period,
        costNok: Number(r.costNok),
        articles: Number(r.articles),
      })));
    } catch (error) {
      console.error("Budget by period error:", error);
      res.status(500).json({ error: "Kunne ikke hente periodedata" });
    }
  });

  app.get("/api/admin/content-budget/by-category", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string },
        90
      );

      const categoryData = await db.select({
        categoryId: articles.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        articleCount: sql<number>`COUNT(DISTINCT ${articles.id})`,
        totalCostNok: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        totalViews: sql<number>`COALESCE(SUM(${articles.views}), 0)`,
      }).from(contentCosts)
        .innerJoin(articles, eq(contentCosts.articleId, articles.id))
        .leftJoin(categories, eq(articles.categoryId, categories.id))
        .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate)))
        .groupBy(articles.categoryId, categories.name, categories.slug);

      const publishedSlugs = await db.select({
        slug: articles.slug,
        categoryId: articles.categoryId,
      }).from(articles)
        .where(eq(articles.status, "published"));

      const slugsByCategory = new Map<string, string[]>();
      for (const a of publishedSlugs) {
        const catId = a.categoryId || "uncategorized";
        if (!slugsByCategory.has(catId)) slugsByCategory.set(catId, []);
        slugsByCategory.get(catId)!.push(a.slug);
      }

      const results = [];
      for (const cat of categoryData) {
        const catId = cat.categoryId || "uncategorized";
        const slugs = slugsByCategory.get(catId) || [];
        let totalConversions = 0;
        let totalRevenue = 0;

        if (slugs.length > 0) {
          const slugConditions = slugs.map(s => `%/blogg/${s}%`);
          const orConditions = slugConditions.map(p => sql`${orders.landingPage} LIKE ${p}`);

          if (orConditions.length > 0) {
            const [orderData] = await db.select({
              convCount: count(),
              revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
            }).from(orders)
              .where(and(
                gte(orders.createdAt, startDate),
                lte(orders.createdAt, endDate),
                sql`(${sql.join(orConditions, sql` OR `)})`
              ));
            totalConversions = Number(orderData.convCount);
            totalRevenue = Number(orderData.revenue);
          }
        }

        const costNok = Number(cat.totalCostNok);
        const roi = costNok > 0 ? Math.round((totalRevenue - costNok) / costNok * 100) : 0;

        results.push({
          categoryName: cat.categoryName || "Ukategorisert",
          categorySlug: cat.categorySlug || "uncategorized",
          articleCount: Number(cat.articleCount),
          totalCostNok: costNok,
          totalViews: Number(cat.totalViews),
          totalConversions,
          totalRevenue,
          roi,
        });
      }

      res.json(results);
    } catch (error) {
      console.error("Budget by category error:", error);
      res.status(500).json({ error: "Kunne ikke hente kategoridata" });
    }
  });

  app.get("/api/admin/content-budget/roi", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string },
        90
      );
      const sortBy = (req.query.sort as string) || "roi";

      const [publishedArticles, allCategories, costsByArticle, viewsBySlug, ordersBySlug] = await Promise.all([
        db.select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          categoryId: articles.categoryId,
          publishedAt: articles.publishedAt,
        }).from(articles)
          .where(and(
            eq(articles.status, "published"),
            gte(articles.publishedAt, startDate),
            lte(articles.publishedAt, endDate),
          )),
        db.select({ id: categories.id, name: categories.name }).from(categories),
        db.select({
          articleId: contentCosts.articleId,
          totalCost: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        }).from(contentCosts).groupBy(contentCosts.articleId),
        db.select({
          url: pageViews.url,
          viewCount: count(),
        }).from(pageViews)
          .where(sql`${pageViews.url} LIKE '%/blogg/%'`)
          .groupBy(pageViews.url),
        db.select({
          landingPage: orders.landingPage,
          convCount: count(),
          revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
        }).from(orders)
          .where(sql`${orders.landingPage} LIKE '%/blogg/%'`)
          .groupBy(orders.landingPage),
      ]);

      const categoryMap = new Map<string, string>();
      for (const c of allCategories) categoryMap.set(c.id, c.name);

      const costMap = new Map<string, number>();
      for (const c of costsByArticle) costMap.set(c.articleId, Number(c.totalCost));

      const viewMap = new Map<string, number>();
      for (const v of viewsBySlug) {
        const slug = v.url.replace(/^.*\/blogg\//, "").replace(/[?#].*$/, "");
        viewMap.set(slug, (viewMap.get(slug) || 0) + Number(v.viewCount));
      }

      const orderMap = new Map<string, { conv: number; rev: number }>();
      for (const o of ordersBySlug) {
        const slug = (o.landingPage || "").replace(/^.*\/blogg\//, "").replace(/[?#].*$/, "");
        const existing = orderMap.get(slug) || { conv: 0, rev: 0 };
        orderMap.set(slug, { conv: existing.conv + Number(o.convCount), rev: existing.rev + Number(o.revenue) });
      }

      const results = publishedArticles.map(article => {
        const cost = costMap.get(article.id) || 0;
        const views = viewMap.get(article.slug) || 0;
        const orderInfo = orderMap.get(article.slug) || { conv: 0, rev: 0 };
        const roi = cost > 0 ? Math.round((orderInfo.rev - cost) / cost * 100) : 0;

        return {
          articleId: article.id,
          title: article.title,
          slug: article.slug,
          category: article.categoryId ? (categoryMap.get(article.categoryId) || null) : null,
          publishedAt: article.publishedAt,
          cost,
          views,
          conversions: orderInfo.conv,
          revenue: orderInfo.rev,
          roi,
        };
      });

      const sortFns: Record<string, (a: any, b: any) => number> = {
        roi: (a, b) => b.roi - a.roi,
        views: (a, b) => b.views - a.views,
        revenue: (a, b) => b.revenue - a.revenue,
        cost: (a, b) => b.cost - a.cost,
      };
      results.sort(sortFns[sortBy] || sortFns.roi);

      res.json(results);
    } catch (error) {
      console.error("ROI calculation error:", error);
      res.status(500).json({ error: "Kunne ikke beregne ROI" });
    }
  });

  app.get("/api/admin/content-budget/top-performers", requireAdmin, async (req, res) => {
    try {
      const metric = (req.query.metric as string) || "views";
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 10, 1), 100);
      const { startDate, endDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string },
        90
      );

      const [publishedArticles, allCategories, costsByArticle, viewsBySlug, ordersBySlug] = await Promise.all([
        db.select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          categoryId: articles.categoryId,
          publishedAt: articles.publishedAt,
        }).from(articles)
          .where(eq(articles.status, "published")),
        db.select({ id: categories.id, name: categories.name }).from(categories),
        db.select({
          articleId: contentCosts.articleId,
          totalCost: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        }).from(contentCosts)
          .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate)))
          .groupBy(contentCosts.articleId),
        db.select({
          url: pageViews.url,
          viewCount: count(),
        }).from(pageViews)
          .where(and(
            sql`${pageViews.url} LIKE '%/blogg/%'`,
            gte(pageViews.createdAt, startDate),
            lte(pageViews.createdAt, endDate),
          ))
          .groupBy(pageViews.url),
        db.select({
          landingPage: orders.landingPage,
          convCount: count(),
          revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
        }).from(orders)
          .where(and(
            sql`${orders.landingPage} LIKE '%/blogg/%'`,
            gte(orders.createdAt, startDate),
            lte(orders.createdAt, endDate),
          ))
          .groupBy(orders.landingPage),
      ]);

      const categoryMap = new Map<string, string>();
      for (const c of allCategories) categoryMap.set(c.id, c.name);

      const costMap = new Map<string, number>();
      for (const c of costsByArticle) costMap.set(c.articleId, Number(c.totalCost));

      const viewMap = new Map<string, number>();
      for (const v of viewsBySlug) {
        const slug = v.url.replace(/^.*\/blogg\//, "").replace(/[?#].*$/, "");
        viewMap.set(slug, (viewMap.get(slug) || 0) + Number(v.viewCount));
      }

      const orderMap = new Map<string, { conv: number; rev: number }>();
      for (const o of ordersBySlug) {
        const slug = (o.landingPage || "").replace(/^.*\/blogg\//, "").replace(/[?#].*$/, "");
        const existing = orderMap.get(slug) || { conv: 0, rev: 0 };
        orderMap.set(slug, { conv: existing.conv + Number(o.convCount), rev: existing.rev + Number(o.revenue) });
      }

      const results = publishedArticles.map(article => {
        const cost = costMap.get(article.id) || 0;
        const views = viewMap.get(article.slug) || 0;
        const orderInfo = orderMap.get(article.slug) || { conv: 0, rev: 0 };
        const roi = cost > 0 ? Math.round((orderInfo.rev - cost) / cost * 100) : 0;

        return {
          articleId: article.id,
          title: article.title,
          slug: article.slug,
          category: article.categoryId ? (categoryMap.get(article.categoryId) || null) : null,
          publishedAt: article.publishedAt,
          cost,
          views,
          conversions: orderInfo.conv,
          revenue: orderInfo.rev,
          roi,
        };
      });

      const sortFns: Record<string, (a: any, b: any) => number> = {
        views: (a, b) => b.views - a.views,
        conversions: (a, b) => b.conversions - a.conversions,
        revenue: (a, b) => b.revenue - a.revenue,
        roi: (a, b) => b.roi - a.roi,
      };
      results.sort(sortFns[metric] || sortFns.views);

      res.json(results.slice(0, limit));
    } catch (error) {
      console.error("Top performers error:", error);
      res.status(500).json({ error: "Kunne ikke hente toppresultater" });
    }
  });

  app.get("/api/admin/content-budget/summary", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(
        req.query as { from?: string; to?: string; days?: string },
        90
      );

      const [investmentResult, trafficResult, convResult, publishedArticles, allCats, costsByArticle, ordersBySlug] = await Promise.all([
        db.select({
          totalInvestment: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        }).from(contentCosts)
          .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate))),
        db.select({
          viewCount: count(),
        }).from(pageViews).where(and(
          gte(pageViews.createdAt, startDate),
          lte(pageViews.createdAt, endDate),
          sql`${pageViews.url} LIKE '%/blogg/%'`,
        )),
        db.select({
          convCount: count(),
          revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
        }).from(orders).where(and(
          gte(orders.createdAt, startDate),
          lte(orders.createdAt, endDate),
          sql`${orders.landingPage} LIKE '%/blogg/%'`,
        )),
        db.select({
          id: articles.id,
          slug: articles.slug,
          categoryId: articles.categoryId,
        }).from(articles).where(eq(articles.status, "published")),
        db.select({ id: categories.id, name: categories.name }).from(categories),
        db.select({
          articleId: contentCosts.articleId,
          totalCost: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)`,
        }).from(contentCosts)
          .where(and(gte(contentCosts.createdAt, startDate), lte(contentCosts.createdAt, endDate)))
          .groupBy(contentCosts.articleId),
        db.select({
          landingPage: orders.landingPage,
          revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
        }).from(orders)
          .where(and(
            gte(orders.createdAt, startDate),
            lte(orders.createdAt, endDate),
            sql`${orders.landingPage} LIKE '%/blogg/%'`,
          ))
          .groupBy(orders.landingPage),
      ]);

      const totalInvestment = Number(investmentResult[0].totalInvestment);
      const totalTraffic = Number(trafficResult[0].viewCount);
      const totalConversions = Number(convResult[0].convCount);
      const totalRevenue = Number(convResult[0].revenue);
      const overallRoi = totalInvestment > 0 ? Math.round((totalRevenue - totalInvestment) / totalInvestment * 100) : 0;
      const costPerVisitor = totalTraffic > 0 ? Math.round(totalInvestment / totalTraffic) : 0;
      const costPerConversion = totalConversions > 0 ? Math.round(totalInvestment / totalConversions) : 0;

      const costMap = new Map<string, number>();
      for (const c of costsByArticle) costMap.set(c.articleId, Number(c.totalCost));

      const orderRevMap = new Map<string, number>();
      for (const o of ordersBySlug) {
        const slug = (o.landingPage || "").replace(/^.*\/blogg\//, "").replace(/[?#].*$/, "");
        orderRevMap.set(slug, (orderRevMap.get(slug) || 0) + Number(o.revenue));
      }

      const articleRois = publishedArticles.map(article => {
        const cost = costMap.get(article.id) || 0;
        const rev = orderRevMap.get(article.slug) || 0;
        const roi = cost > 0 ? Math.round((rev - cost) / cost * 100) : 0;
        return { categoryId: article.categoryId, roi };
      });

      const avgArticleRoi = articleRois.length > 0
        ? Math.round(articleRois.reduce((s, a) => s + a.roi, 0) / articleRois.length)
        : 0;

      const categoryRois = new Map<string, { total: number; count: number }>();
      for (const a of articleRois) {
        const catId = a.categoryId || "uncategorized";
        if (!categoryRois.has(catId)) categoryRois.set(catId, { total: 0, count: 0 });
        const entry = categoryRois.get(catId)!;
        entry.total += a.roi;
        entry.count += 1;
      }

      const categoryMap = new Map<string, string>();
      for (const c of allCats) categoryMap.set(c.id, c.name);

      let bestCategory: { name: string; avgRoi: number } | null = null;
      let worstCategory: { name: string; avgRoi: number } | null = null;

      for (const [catId, data] of Array.from(categoryRois.entries())) {
        const avgRoi = data.count > 0 ? Math.round(data.total / data.count) : 0;
        const name = categoryMap.get(catId) || "Ukategorisert";
        if (!bestCategory || avgRoi > bestCategory.avgRoi) {
          bestCategory = { name, avgRoi };
        }
        if (!worstCategory || avgRoi < worstCategory.avgRoi) {
          worstCategory = { name, avgRoi };
        }
      }

      res.json({
        totalInvestment,
        totalTraffic,
        totalConversions,
        totalRevenue,
        overallRoi,
        costPerVisitor,
        costPerConversion,
        avgArticleRoi,
        bestCategory,
        worstCategory,
      });
    } catch (error) {
      console.error("Summary error:", error);
      res.status(500).json({ error: "Kunne ikke generere sammendrag" });
    }
  });
}
