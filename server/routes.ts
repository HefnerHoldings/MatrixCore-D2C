import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, adminLogin, adminLogout, checkAdminSession, seedSuperAdmin, seedAdminKaisa, requireAdmin } from "./auth";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { registerApiV1Routes } from "./api-v1";
import { handleWooWebhook } from "./woo-webhook";
import { loginLimiter } from "./routes/shared";
import { db, pool, ensureSessionTable, ensureImageLogTable, ensureTrackedKeywordsTable, ensurePipelineSettingsColumns, ensurePortalTables, ensurePartnersTable, ensureCreativeStudioTables, ensureArticlesDeletedAt, ensureAdminNotificationsTable, ensureGoogleIndexingLogTable, ensureContentPlanItemsUpdatedAt, ensureJobQueueTable, ensureIntelligenceTables, ensureGenerationEngineTables, ensureAutopilotConfigColumns, ensureAutopilotRunsTable, ensureContentExperimentsTable, ensurePartnerCreativePortalTables, ensureCampaignPacksTable } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

import {
  generateSitemapIndex, generatePagesSitemap, generateBlogSitemap,
  generateCategoriesSitemap, generateImagesSitemap,
  generateVideoSitemap, generateLandingSitemap, generateRobotsTxt, generateLlmsTxt,
  getCachedSitemap, setCachedSitemap
} from "./sitemap";
import { getIndexNowKey, pushAllSitemapUrls, getPushHistory } from "./indexnow";
import { getGoogleIndexingHistory, pushAllArticlesToGoogleIndexing } from "./google-indexing-api";
import { runFullAudit, fixCheck } from "./seo-audit";
import { registerContentCategoryRoutes } from "./routes/content-categories";
import { registerContentArticleRoutes } from "./routes/content-articles";
import { registerOrderRoutes } from "./routes/orders";
import { registerTrackingRoutes } from "./routes/tracking";
import { registerAnalyticsRoutes } from "./routes/analytics";
import { registerIntelligenceRoutes } from "./routes/intelligence";
import { registerAdminUserRoutes } from "./routes/admin-users";
import { registerAdminSettingsRoutes } from "./routes/admin-settings";
import { registerMediaSeoRoutes } from "./routes/media-seo";
import { registerReviewRoutes } from "./routes/reviews";
import { registerPipelineProposalRoutes } from "./routes/pipeline-proposals";
import { registerPipelineSettingsRoutes } from "./routes/pipeline-settings";
import { registerMarketingAdminRoutes } from "./routes/marketing-admin";
import { registerMarketingPlatformRoutes } from "./routes/marketing-platform";
import { registerContentPlanRoutes } from "./routes/content-plans";
import { registerContentReviewRoutes } from "./routes/content-review";
import { registerContentBudgetRoutes } from "./routes/content-budget";
import { registerContentAnalyticsRoutes } from "./routes/content-analytics";
import { registerAdsRoutes } from "./routes/ads";
import { registerPredictionRoutes } from "./routes/prediction";
import { registerHypothesisRoutes } from "./routes/hypothesis";
import { registerChatRoutes } from "./routes/chat";
import { registerExperimentRoutes } from "./routes/experiments";
import { registerMarketingCenterRoutes } from "./routes/marketing-center";
import { registerMarketingAiRoutes } from "./routes/marketing-ai";
import { registerSupportRoutes } from "./routes/support";
import { registerContentIntelligenceRoutes } from "./routes/content-intelligence";
import { registerDriftslederRoutes } from "./routes/driftsleder";
import { registerKapteinRoutes } from "./routes/kaptein";
import { registerArticleAuditRoutes } from "./routes/article-audit";
import { registerArticleOptimizeRoutes } from "./routes/article-optimize";
import { registerCommandChatRoutes } from "./routes/command-chat";
import { registerSeoToolsRoutes } from "./routes/seo-tools";
import { registerOrbRoutes } from "./routes/orb";
import { registerOrbTtsRoutes } from "./routes/orb-tts";
import { registerReportRoutes } from "./routes/reports";
import { registerOrbTranscribeRoutes } from "./routes/orb-transcribe";
import { registerNotificationRoutes } from "./routes/notifications";
import { registerPortalRoutes } from "./routes/portal";
import { registerPartnerRoutes } from "./routes/partner";
import { registerCreativeStudioRoutes } from "./routes/creative-studio";
import { registerStudioRoutes } from "./routes/studio";
import { registerAdTrackingRoutes } from "./routes/ad-tracking";
import { registerAdsPartnerReportRoutes } from "./routes/ads-partner-reports";
import { registerCreativeIntelligenceRoutes } from "./routes/creative-intelligence";
import { registerCampaignPageRoutes } from "./routes/campaign-pages";
import { registerAutopilotRoutes } from "./routes/autopilot";
import { registerContentExperimentRoutes } from "./routes/content-experiments";
import { registerAiVisibilityRoutes } from "./routes/ai-visibility";

function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  if (req.path.startsWith('/api/woo/webhook') || req.path.startsWith('/api/webhooks/') || req.path.startsWith('/api/v1/') || req.path.startsWith('/api/auth/magic/')) {
    return next();
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const originHostname = originUrl.hostname;
      const hostHostname = host.split(":")[0];
      if (originHostname !== hostHostname) {
        const replitDomains = process.env.REPLIT_DOMAINS || process.env.REPLIT_DEV_DOMAIN || "";
        const isReplitOrigin = replitDomains.split(",").some(d => {
          const domain = d.trim();
          return domain && (originHostname === domain || originHostname.endsWith("." + domain));
        });
        if (!isReplitOrigin) {
          return res.status(403).json({ error: "Forbidden: Cross-origin request" });
        }
      }
    } catch {
      return res.status(403).json({ error: "Forbidden: Invalid origin" });
    }
  }
  return next();
}

async function ensurePerformanceIndexes(): Promise<void> {
  const indexes = [
    sql`CREATE INDEX IF NOT EXISTS idx_page_views_visitor_created ON page_views(visitor_id, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_page_views_session_created ON page_views(session_id, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_page_views_visitor_id ON page_views(visitor_id)`,
    sql`CREATE INDEX IF NOT EXISTS idx_funnel_events_step_created ON funnel_events(step, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_conversions_visitor_created ON conversions(visitor_id, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_phone_created ON orders(phone, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email)`,
    sql`CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone)`,
    sql`CREATE INDEX IF NOT EXISTS idx_pending_conversions_status ON pending_conversions(status)`,
    sql`CREATE INDEX IF NOT EXISTS idx_sessions_visitor_lastseen ON sessions(visitor_id, last_seen DESC)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at)`,
  ];

  await Promise.all(indexes.map(async (idx) => {
    try {
      await db.execute(idx);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('already exists')) {
        logger.error("Indexes", "Failed to create index", { error: message });
      }
    }
  }));
  logger.info("Indexes", "Performance indexes verified");
}

async function ensureRetryCountColumn(): Promise<void> {
  try {
    await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS retry_count INTEGER DEFAULT 0`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('already exists')) {
      logger.error("Schema", "Failed to add retry_count column", { error: message });
    }
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  await Promise.all([
    ensureSessionTable(),
    ensureImageLogTable(),
    ensureArticlesDeletedAt(),
    ensureTrackedKeywordsTable(),
    ensurePipelineSettingsColumns(),
    ensurePartnersTable(),
    ensureCreativeStudioTables(),
    ensureAdminNotificationsTable(),
    ensureCampaignPacksTable(),
    ensureGoogleIndexingLogTable(),
    ensureContentPlanItemsUpdatedAt(),
    ensureJobQueueTable(),
    ensureGenerationEngineTables(),
    ensureAutopilotConfigColumns(),
    ensureAutopilotRunsTable(),
    ensureContentExperimentsTable(),
  ]);
  await Promise.all([
    ensurePortalTables(),
    ensurePartnerCreativePortalTables(),
    ensureIntelligenceTables(),
  ]);
  setupAuth(app);
  app.use(csrfProtection);

  await seedSuperAdmin();
  await seedAdminKaisa();
  await ensureRetryCountColumn();
  await ensurePerformanceIndexes();

  app.get("/api/config/tracking", (_req, res) => {
    res.json({
      googleAdsId: 'AW-798362272',
      googleTagId: 'G-D0N8CSE2CC',
      conversionLabel: process.env.GOOGLE_ADS_CONVERSION_LABEL || '',
    });
  });

  const CANONICAL_BASE_URL = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';

  type SitemapGenerator = (baseUrl: string) => Promise<string>;
  const sitemapGenerators: Record<string, SitemapGenerator> = {
    'sitemap.xml': generateSitemapIndex,
    'sitemap-pages.xml': generatePagesSitemap,
    'sitemap-blog.xml': generateBlogSitemap,
    'sitemap-categories.xml': generateCategoriesSitemap,
    'sitemap-images.xml': generateImagesSitemap,
    'sitemap-video.xml': generateVideoSitemap,
    'sitemap-landing.xml': generateLandingSitemap,
  };

  for (const [filename, generator] of Object.entries(sitemapGenerators)) {
    app.get(`/${filename}`, async (_req, res) => {
      try {
        const cached = getCachedSitemap(filename);
        if (cached) {
          res.set('Content-Type', 'application/xml; charset=utf-8');
          res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
          return res.send(cached);
        }
        const xml = await generator(CANONICAL_BASE_URL);
        setCachedSitemap(filename, xml);
        res.set('Content-Type', 'application/xml; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
        res.send(xml);
      } catch (error) {
        logger.error("Sitemap", `Error generating ${filename}`, { error: String(error) });
        res.status(500).send('Sitemap generation failed');
      }
    });
  }

  app.get("/robots.txt", async (_req, res) => {
    try {
      const cached = getCachedSitemap('robots.txt');
      if (cached) {
        res.set('Content-Type', 'text/plain; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=3600');
        return res.send(cached);
      }
      const txt = await generateRobotsTxt(CANONICAL_BASE_URL);
      setCachedSitemap('robots.txt', txt);
      res.set('Content-Type', 'text/plain; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=3600');
      res.send(txt);
    } catch (error) {
      logger.error("Robots", "Generation error", { error: String(error) });
      res.status(500).send('Robots.txt generation failed');
    }
  });

  const indexNowKey = getIndexNowKey();
  if (indexNowKey) {
    app.get(`/${indexNowKey}.txt`, (_req, res) => {
      res.set('Content-Type', 'text/plain; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=86400');
      res.send(indexNowKey);
    });
  }

  app.get("/llms.txt", async (_req, res) => {
    try {
      const cached = getCachedSitemap('llms.txt');
      if (cached) {
        res.set('Content-Type', 'text/markdown; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=3600');
        return res.send(cached);
      }
      const txt = await generateLlmsTxt(CANONICAL_BASE_URL);
      setCachedSitemap('llms.txt', txt);
      res.set('Content-Type', 'text/markdown; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=3600');
      res.send(txt);
    } catch (error) {
      logger.error("LlmsTxt", "Generation error", { error: String(error) });
      res.status(500).send('llms.txt generation failed');
    }
  });

  app.get("/api/admin/seo-audit", requireAdmin, async (_req, res) => {
    try {
      const result = await runFullAudit();
      res.json(result);
    } catch (error) {
      logger.error("SeoAudit", "Audit error", { error: String(error) });
      res.status(500).json({ error: "SEO-revisjon feilet" });
    }
  });

  app.post("/api/admin/seo-audit/fix/:checkId", requireAdmin, async (req, res) => {
    try {
      const result = await fixCheck(req.params.checkId);
      res.json(result);
    } catch (error) {
      logger.error("SeoAudit", "Fix error", { error: String(error) });
      res.status(500).json({ error: "Fiks feilet" });
    }
  });

  app.post("/api/admin/indexnow/push-all", requireAdmin, async (_req, res) => {
    try {
      const result = await pushAllSitemapUrls();
      res.json(result);
    } catch (error) {
      logger.error("IndexNow", "Push all error", { error: String(error) });
      res.status(500).json({ error: "IndexNow push feilet" });
    }
  });

  app.get("/api/admin/indexnow/history", requireAdmin, async (_req, res) => {
    try {
      res.json(getPushHistory());
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  app.get("/api/admin/google-indexing/history", requireAdmin, async (_req, res) => {
    try {
      const history = await getGoogleIndexingHistory(10);
      res.json(history);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente Google Indexing-historikk" });
    }
  });

  app.post("/api/admin/google-indexing/push-all", requireAdmin, async (_req, res) => {
    try {
      const results = await pushAllArticlesToGoogleIndexing();
      const succeeded = results.filter(r => r.success).length;
      const failed = results.filter(r => !r.success).length;
      res.json({ total: results.length, succeeded, failed, results });
    } catch (error) {
      logger.error("GoogleIndexing", "Bulk push error", { error: String(error) });
      res.status(500).json({ error: "Google Indexing bulk push feilet" });
    }
  });

  app.get("/api/admin/ai-citations", requireAdmin, async (_req, res) => {
    try {
      const { getAiCitationSummary } = await import("./ai-citation-monitor");
      const summary = await getAiCitationSummary();
      res.json(summary);
    } catch (error) {
      logger.error("AiCitation", "Error fetching citation data", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente AI-siteringsdata" });
    }
  });

  app.post("/api/admin/ai-citations/run", requireAdmin, async (_req, res) => {
    try {
      const { runAiCitationCheck } = await import("./ai-citation-monitor");
      const result = await runAiCitationCheck();
      res.json(result);
    } catch (error) {
      logger.error("AiCitation", "Run error", { error: String(error) });
      res.status(500).json({ error: "AI-siteringssjekk feilet" });
    }
  });

  app.get("/api/admin/cannibalization", requireAdmin, async (_req, res) => {
    try {
      const { getCannibalizationSummary } = await import("./cannibalization-analyzer");
      const summary = await getCannibalizationSummary();
      res.json(summary);
    } catch (error) {
      logger.error("Cannibalization", "Error fetching data", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kannibaliseringsdata" });
    }
  });

  app.post("/api/admin/cannibalization/run", requireAdmin, async (_req, res) => {
    try {
      const { runCannibalizationAnalysis } = await import("./cannibalization-analyzer");
      const result = await runCannibalizationAnalysis();
      res.json(result);
    } catch (error) {
      logger.error("Cannibalization", "Run error", { error: String(error) });
      res.status(500).json({ error: "Kannibaliseringsanalyse feilet" });
    }
  });

  app.post("/api/admin/cannibalization/:id/dismiss", requireAdmin, async (req, res) => {
    try {
      const { dismissCannibalizationReport } = await import("./cannibalization-analyzer");
      await dismissCannibalizationReport(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke avvise rapport" });
    }
  });

  app.get("/api/admin/content-roi-extended", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query?.days as string) || 90;
      const { articles, orders, categories, contentCosts, pageViews } = await import("@shared/schema");
      const { eq, gte, sql, desc } = await import("drizzle-orm");
      const { db } = await import("./db");

      const since = new Date();
      since.setDate(since.getDate() - days);

      const publishedArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        categoryId: articles.categoryId,
        publishedAt: articles.publishedAt,
        views: articles.views,
      }).from(articles).where(eq(articles.status, "published"));

      const completedOrders = await db.select({
        landingPage: orders.landingPage,
        orderValue: orders.orderValue,
        customerId: orders.customerId,
      }).from(orders).where(
        sql`${orders.status} = 'completed' AND ${orders.createdAt} >= ${since}`
      );

      const allCosts = await db.select({
        articleId: contentCosts.articleId,
        amountNok: contentCosts.amountNok,
      }).from(contentCosts);

      const allCategories = await db.select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
      }).from(categories);

      const categoryMap = new Map(allCategories.map(c => [c.id, c]));

      const categoryStats: Record<string, {
        name: string;
        articles: number;
        totalCost: number;
        totalRevenue: number;
        totalConversions: number;
        uniqueCustomers: Set<string>;
      }> = {};

      for (const art of publishedArticles) {
        const catId = art.categoryId || "uncategorized";
        const cat = categoryMap.get(catId);
        if (!categoryStats[catId]) {
          categoryStats[catId] = {
            name: cat?.name || "Ukategorisert",
            articles: 0,
            totalCost: 0,
            totalRevenue: 0,
            totalConversions: 0,
            uniqueCustomers: new Set(),
          };
        }
        categoryStats[catId].articles++;

        const artCosts = allCosts.filter(c => c.articleId === art.id);
        categoryStats[catId].totalCost += artCosts.reduce((s, c) => s + (c.amountNok || 0), 0);

        const artOrders = completedOrders.filter(o =>
          o.landingPage && (
            o.landingPage.includes(art.slug) ||
            o.landingPage === `/${art.slug}`
          )
        );
        categoryStats[catId].totalConversions += artOrders.length;
        categoryStats[catId].totalRevenue += artOrders.reduce((s, o) => s + (o.orderValue || 0), 0);
        for (const o of artOrders) {
          if (o.customerId) categoryStats[catId].uniqueCustomers.add(o.customerId);
        }
      }

      const categoryRoi = Object.entries(categoryStats).map(([catId, stats]) => {
        const avgRevenuePerCustomer = stats.uniqueCustomers.size > 0
          ? Math.round(stats.totalRevenue / stats.uniqueCustomers.size)
          : 0;
        const ltv = Math.round(avgRevenuePerCustomer * 3);
        const cac = stats.totalConversions > 0
          ? Math.round(stats.totalCost / stats.totalConversions)
          : 0;
        const ltvCacRatio = cac > 0 ? Math.round((ltv / cac) * 10) / 10 : 0;

        return {
          categoryId: catId,
          categoryName: stats.name,
          articles: stats.articles,
          totalCost: stats.totalCost,
          totalRevenue: stats.totalRevenue,
          totalConversions: stats.totalConversions,
          uniqueCustomers: stats.uniqueCustomers.size,
          ltv,
          cac,
          ltvCacRatio,
          roi: stats.totalCost > 0
            ? Math.round(((stats.totalRevenue - stats.totalCost) / stats.totalCost) * 100)
            : 0,
        };
      }).sort((a, b) => b.ltvCacRatio - a.ltvCacRatio);

      const topArticlesByRevenue = publishedArticles.map(art => {
        const artOrders = completedOrders.filter(o =>
          o.landingPage && o.landingPage.includes(art.slug)
        );
        return {
          id: art.id,
          title: art.title,
          slug: art.slug,
          views: art.views || 0,
          conversions: artOrders.length,
          revenue: artOrders.reduce((s, o) => s + (o.orderValue || 0), 0),
        };
      }).filter(a => a.conversions > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 15);

      const totalOrgRevenue = completedOrders.reduce((s, o) => s + (o.orderValue || 0), 0);
      const totalCostAll = allCosts.reduce((s, c) => s + (c.amountNok || 0), 0);

      res.json({
        categoryRoi,
        topArticlesByRevenue,
        summary: {
          totalArticles: publishedArticles.length,
          totalRevenue: totalOrgRevenue,
          totalCost: totalCostAll,
          overallRoi: totalCostAll > 0 ? Math.round(((totalOrgRevenue - totalCostAll) / totalCostAll) * 100) : 0,
        },
      });
    } catch (error) {
      logger.error("ContentROI", "Extended ROI error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente utvidet ROI-data" });
    }
  });

  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({
        status: "ok",
        uptime: process.uptime(),
        dbConnected: true,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: "error",
        uptime: process.uptime(),
        dbConnected: false,
        timestamp: new Date().toISOString(),
      });
    }
  });

  registerObjectStorageRoutes(app);
  registerApiV1Routes(app);

  app.post("/api/woo/webhook", handleWooWebhook);

  app.post("/api/admin/login", loginLimiter, adminLogin);
  app.post("/api/admin/logout", adminLogout);
  app.get("/api/admin/session", checkAdminSession);

  registerAdminUserRoutes(app);
  registerAdminSettingsRoutes(app);
  registerContentCategoryRoutes(app);
  registerContentArticleRoutes(app);
  registerAnalyticsRoutes(app);
  registerTrackingRoutes(app);
  registerOrderRoutes(app);
  registerIntelligenceRoutes(app);
  registerMediaSeoRoutes(app);
  registerReviewRoutes(app);
  registerPipelineProposalRoutes(app);
  registerPipelineSettingsRoutes(app);
  registerMarketingAdminRoutes(app);
  registerMarketingPlatformRoutes(app);
  registerContentPlanRoutes(app);
  registerContentReviewRoutes(app);
  registerContentBudgetRoutes(app);
  registerContentAnalyticsRoutes(app);
  registerAdsRoutes(app);
  registerPredictionRoutes(app);
  registerHypothesisRoutes(app);
  registerChatRoutes(app);
  registerExperimentRoutes(app);
  registerMarketingCenterRoutes(app);
  registerMarketingAiRoutes(app);
  registerSupportRoutes(app);
  registerContentIntelligenceRoutes(app);
  registerDriftslederRoutes(app);
  registerKapteinRoutes(app);
  registerArticleAuditRoutes(app);
  registerArticleOptimizeRoutes(app);
  registerCommandChatRoutes(app); // Legacy: kept for backward-compat; UI now uses OrbWidget
  registerSeoToolsRoutes(app);
  registerOrbRoutes(app);
  registerOrbTtsRoutes(app);
  registerOrbTranscribeRoutes(app);
  registerPortalRoutes(app);
  registerPartnerRoutes(app);
  registerCreativeStudioRoutes(app);
  registerNotificationRoutes(app);
  registerStudioRoutes(app);
  registerAdTrackingRoutes(app);
  registerReportRoutes(app);
  registerAdsPartnerReportRoutes(app);
  registerCreativeIntelligenceRoutes(app);
  registerCampaignPageRoutes(app);
  registerAutopilotRoutes(app);
  registerContentExperimentRoutes(app);
  registerAiVisibilityRoutes(app);

  try {
    const { ensureOrbTables } = await import("./orb-memory");
    await ensureOrbTables();
  } catch {}

  const { startScheduler } = await import("./scheduler/index");
  startScheduler(180);

  let isCleanupRunning = false;
  setInterval(async () => {
    if (isCleanupRunning) return;
    isCleanupRunning = true;
    try {
      const result = await storage.cleanupOldTrackingData(90);
      const total = result.pageViews + result.fbEvents + result.touchpoints + result.sessions;
      if (total > 0) {
        logger.info("Cleanup", `Removed ${total} old records`, { pageViews: result.pageViews, fbEvents: result.fbEvents, touchpoints: result.touchpoints, sessions: result.sessions });
      }
    } catch (error) {
      logger.error("Cleanup", "Error during data cleanup", { error: String(error) });
    } finally {
      isCleanupRunning = false;
    }
  }, 24 * 60 * 60 * 1000);

  const { retryFailedWooOrders } = await import("./woo-retry");
  let isRetryRunning = false;
  setInterval(async () => {
    if (isRetryRunning) return;
    isRetryRunning = true;
    try {
      await retryFailedWooOrders();
    } catch (error) {
      logger.error("WooRetry", "Error in retry interval", { error: String(error) });
    } finally {
      isRetryRunning = false;
    }
  }, 2 * 60 * 1000);

  app.use(globalErrorHandler);

  return httpServer;
}

function globalErrorHandler(err: Error & { status?: number; statusCode?: number }, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) {
    return;
  }

  const status = err.status || err.statusCode || 500;
  const isServerError = status >= 500;

  logger.error("ErrorHandler", err.message || "Unknown error", {
    method: req.method,
    path: req.path,
    status,
    ...(isServerError ? { stack: err.stack } : {}),
  });

  res.status(status).json({
    error: isServerError ? "Internal Server Error" : (err.message || "An error occurred"),
  });
}
