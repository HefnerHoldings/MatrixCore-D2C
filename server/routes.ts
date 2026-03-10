import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, adminLogin, adminLogout, checkAdminSession, seedSuperAdmin, requireAdmin } from "./auth";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { registerApiV1Routes } from "./api-v1";
import { handleWooWebhook } from "./woo-webhook";
import { loginLimiter } from "./routes/shared";
import { db, pool } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

import {
  generateSitemapIndex, generatePagesSitemap, generateBlogSitemap,
  generateCategoriesSitemap, generateImagesSitemap, generateLandingSitemap,
  generateVideoSitemap, generateRobotsTxt, generateLlmsTxt,
  getCachedSitemap, setCachedSitemap
} from "./sitemap";
import { getIndexNowKey, pushAllSitemapUrls, getPushHistory } from "./indexnow";
import { runFullAudit, fixCheck } from "./seo-audit";
import { registerContentRoutes } from "./routes/content";
import { registerOrderRoutes } from "./routes/orders";
import { registerTrackingRoutes } from "./routes/tracking";
import { registerAnalyticsRoutes } from "./routes/analytics";
import { registerIntelligenceRoutes } from "./routes/intelligence";
import { registerAdminRoutes } from "./routes/admin";
import { registerMediaSeoRoutes } from "./routes/media-seo";
import { registerReviewsPipelineRoutes } from "./routes/reviews-pipeline";
import { registerMarketingRoutes } from "./routes/marketing";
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

function csrfProtection(req: any, res: any, next: any) {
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
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return res.status(403).json({ error: "Forbidden: Cross-origin request" });
      }
    } catch {
      return res.status(403).json({ error: "Forbidden: Invalid origin" });
    }
  }
  return next();
}

async function ensurePerformanceIndexes(): Promise<void> {
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_page_views_visitor_created ON page_views(visitor_id, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_page_views_session_created ON page_views(session_id, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_page_views_visitor_id ON page_views(visitor_id)',
    'CREATE INDEX IF NOT EXISTS idx_funnel_events_step_created ON funnel_events(step, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_conversions_visitor_created ON conversions(visitor_id, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_orders_phone_created ON orders(phone, created_at)',
    'CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email)',
    'CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone)',
    'CREATE INDEX IF NOT EXISTS idx_pending_conversions_status ON pending_conversions(status)',
  ];

  for (const idx of indexes) {
    try {
      await db.execute(sql.raw(idx));
    } catch (err: any) {
      if (!err.message?.includes('already exists')) {
        console.error(`[Indexes] Failed to create index: ${err.message}`);
      }
    }
  }
  console.log('[Indexes] Performance indexes verified');
}

async function ensureRetryCountColumn(): Promise<void> {
  try {
    await db.execute(sql.raw('ALTER TABLE orders ADD COLUMN IF NOT EXISTS retry_count INTEGER DEFAULT 0'));
  } catch (err: any) {
    if (!err.message?.includes('already exists')) {
      console.error('[Schema] Failed to add retry_count column:', err.message);
    }
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupAuth(app);
  app.use(csrfProtection);

  await seedSuperAdmin();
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
    'sitemap-landing.xml': generateLandingSitemap,
    'sitemap-video.xml': generateVideoSitemap,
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
        console.error(`[Sitemap] Error generating ${filename}:`, error);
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
      console.error('[Robots] Generation error:', error);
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
      console.error('[llms.txt] Generation error:', error);
      res.status(500).send('llms.txt generation failed');
    }
  });

  app.get("/api/admin/seo-audit", requireAdmin, async (_req, res) => {
    try {
      const result = await runFullAudit();
      res.json(result);
    } catch (error) {
      console.error('[SEO Audit] Error:', error);
      res.status(500).json({ error: "SEO-revisjon feilet" });
    }
  });

  app.post("/api/admin/seo-audit/fix/:checkId", requireAdmin, async (req, res) => {
    try {
      const result = await fixCheck(req.params.checkId);
      res.json(result);
    } catch (error) {
      console.error('[SEO Audit Fix] Error:', error);
      res.status(500).json({ error: "Fiks feilet" });
    }
  });

  app.post("/api/admin/indexnow/push-all", requireAdmin, async (_req, res) => {
    try {
      const result = await pushAllSitemapUrls();
      res.json(result);
    } catch (error) {
      console.error('[IndexNow] Push all error:', error);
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

  registerAdminRoutes(app);
  registerContentRoutes(app);
  registerAnalyticsRoutes(app);
  registerTrackingRoutes(app);
  registerOrderRoutes(app);
  registerIntelligenceRoutes(app);
  registerMediaSeoRoutes(app);
  registerReviewsPipelineRoutes(app);
  registerMarketingRoutes(app);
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
        console.log(`[cleanup] Removed ${total} old records: ${result.pageViews} page views, ${result.fbEvents} FB events, ${result.touchpoints} touchpoints, ${result.sessions} sessions`);
      }
    } catch (error) {
      console.error("[cleanup] Error during data cleanup:", error);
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

function globalErrorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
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
