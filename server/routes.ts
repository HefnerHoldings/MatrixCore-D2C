import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, adminLogin, adminLogout, checkAdminSession, seedSuperAdmin } from "./auth";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { registerApiV1Routes } from "./api-v1";
import { handleWooWebhook } from "./woo-webhook";
import { loginLimiter } from "./routes/shared";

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

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupAuth(app);
  app.use(csrfProtection);

  await seedSuperAdmin();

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

  const { startScheduler } = await import("./scheduler");
  startScheduler(1);

  let isPublishingScheduled = false;
  setInterval(async () => {
    if (isPublishingScheduled) return;
    isPublishingScheduled = true;
    try {
      const count = await storage.publishScheduledArticles();
      if (count > 0) {
        console.log(`[scheduler] Published ${count} scheduled article(s)`);
      }
    } catch (error) {
      console.error("[scheduler] Error publishing scheduled articles:", error);
    } finally {
      isPublishingScheduled = false;
    }
  }, 60000);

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

  return httpServer;
}
