import { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { createHash, randomBytes } from "crypto";
import { triggerWebhook } from "./webhook-service";
import { invalidateOrderCaches, invalidateArticleCaches, invalidateNewsletterCaches } from "./cache";
import { invalidateStorefrontProductsCache } from "./storage/storefront";
import rateLimit from "express-rate-limit";
import { db } from "./db";
import { eq, desc, gte, and, sql, count, ilike, or } from "drizzle-orm";
import {
  marketingExperiments, experimentResults, experimentInsights,
  marketingKnowledgeBase, aiStrategyProposals, marketingResearchLog,
  productEconomics, customers, sessions, pageViews, conversions,
  adSpend, adCampaigns, adCreatives, adCreativeVariants, adLevelPerformance,
  productReviews, videoReviews, abandonedCarts, abTests, abTestImpressions,
  contentPlans, contentPlanItems, fraudProfiles, dropoutProfiles,
  visitorClusters, mlModelVersions, visitorProfiles, pageSeo,
  orders, articles,
  ORDER_STATUSES, mapToOrderStatus,
} from "@shared/schema";

const apiV1Limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  message: { error: 'Rate limit exceeded. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authHeader = req.headers.authorization;
    if (authHeader) return authHeader;
    return 'anonymous';
  },
  validate: { xForwardedForHeader: false, ip: false },
});

declare module 'express-serve-static-core' {
  interface Request {
    apiKey?: {
      id: string;
      name: string;
      permissions: string[];
    };
  }
}

function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const prefix = 'btk_' + randomBytes(4).toString('hex');
  const secret = randomBytes(24).toString('hex');
  const key = `${prefix}_${secret}`;
  const hash = hashApiKey(key);
  return { key, prefix, hash };
}

async function apiKeyAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }

  const apiKey = authHeader.substring(7);
  const keyHash = hashApiKey(apiKey);
  
  const storedKey = await storage.getApiKeyByHash(keyHash);
  
  if (!storedKey) {
    return res.status(401).json({ error: 'Invalid API key' });
  }

  if (!storedKey.isActive) {
    return res.status(403).json({ error: 'API key is disabled' });
  }

  if (storedKey.expiresAt && new Date(storedKey.expiresAt) < new Date()) {
    return res.status(403).json({ error: 'API key has expired' });
  }

  await storage.updateApiKeyLastUsed(storedKey.id);

  req.apiKey = {
    id: storedKey.id,
    name: storedKey.name,
    permissions: storedKey.permissions || [],
  };

  next();
}

function checkPermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.apiKey) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    
    const permissions = req.apiKey.permissions;
    if (permissions.includes('*') || permissions.includes(permission)) {
      return next();
    }
    
    return res.status(403).json({ error: `Missing permission: ${permission}` });
  };
}

export function registerApiV1Routes(app: Express) {
  
  // Apply rate limiting to all API v1 routes
  app.use("/api/v1", apiV1Limiter);
  
  // ============================================
  // ANALYTICS ENDPOINTS
  // ============================================
  
  app.get("/api/v1/analytics/sessions", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const { startDate, endDate, limit } = req.query;
      const sessions = await storage.getPageViews({
        startDate: startDate ? new Date(startDate as string) : undefined,
        endDate: endDate ? new Date(endDate as string) : undefined,
        limit: limit ? parseInt(limit as string) : 1000,
      });
      res.json({ success: true, data: sessions });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch sessions' });
    }
  });

  app.get("/api/v1/analytics/pageviews", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const { startDate, endDate, limit } = req.query;
      const pageViews = await storage.getPageViews({
        startDate: startDate ? new Date(startDate as string) : undefined,
        endDate: endDate ? new Date(endDate as string) : undefined,
        limit: limit ? parseInt(limit as string) : 1000,
      });
      res.json({ success: true, data: pageViews });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch page views' });
    }
  });

  app.get("/api/v1/analytics/conversions", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      const conversions = await storage.getConversions({
        startDate: startDate ? new Date(startDate as string) : undefined,
        endDate: endDate ? new Date(endDate as string) : undefined,
      });
      res.json({ success: true, data: conversions });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch conversions' });
    }
  });

  app.get("/api/v1/analytics/funnel-events", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const { days } = req.query;
      const stats = await storage.getFunnelStats(days ? parseInt(days as string) : 30);
      res.json({ success: true, data: stats });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch funnel events' });
    }
  });

  app.get("/api/v1/analytics/overview", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const { days } = req.query;
      const overview = await storage.getAnalyticsOverview(days ? parseInt(days as string) : 30);
      res.json({ success: true, data: overview });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch analytics overview' });
    }
  });

  
  // ============================================
  // ORDERS ENDPOINTS
  // ============================================

  app.get("/api/v1/orders", apiKeyAuth, checkPermission('orders:read'), async (req, res) => {
    try {
      const { limit, startDate } = req.query;
      const orders = await storage.getOrders({
        limit: limit ? parseInt(limit as string) : 100,
        startDate: startDate ? new Date(startDate as string) : undefined,
      });
      res.json({ success: true, data: orders });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch orders' });
    }
  });

  app.get("/api/v1/orders/:id", apiKeyAuth, checkPermission('orders:read'), async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) {
        return res.status(404).json({ error: 'Order not found' });
      }
      res.json({ success: true, data: order });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch order' });
    }
  });

  app.put("/api/v1/orders/:id/status", apiKeyAuth, checkPermission('orders:write'), async (req, res) => {
    try {
      // Task #2987 — eksternt API-input MÅ rutes gjennom den sentrale
      // mapperen så vi enten lander på en kanonisk OrderStatusValue eller
      // avviser med 400 før CHECK-constraint-en slår til i DB.
      const mapped = mapToOrderStatus(req.body?.status);
      if (!mapped) {
        console.warn(
          `[OrderStatus] Ukjent ordre-status fra eksternt API: raw="${req.body?.status}" orderId="${req.params.id}"`,
        );
        return res.status(400).json({ error: 'Invalid order status', allowed: ORDER_STATUSES });
      }
      const order = await storage.updateOrderStatus(req.params.id, mapped);
      if (!order) {
        return res.status(404).json({ error: 'Order not found' });
      }
      invalidateOrderCaches();
      await triggerWebhook('order.updated', order);
      res.json({ success: true, data: order });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update order status' });
    }
  });

  app.get("/api/v1/orders/stats/overview", apiKeyAuth, checkPermission('orders:read'), async (req, res) => {
    try {
      const { days } = req.query;
      const stats = await storage.getOrderStats(days ? parseInt(days as string) : 30);
      res.json({ success: true, data: stats });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch order stats' });
    }
  });

  // ============================================
  // ARTICLES ENDPOINTS
  // ============================================

  app.get("/api/v1/articles", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const { status, categoryId, limit } = req.query;
      const articles = await storage.getArticlesSummary({
        status: status as string | undefined,
        categoryId: categoryId as string | undefined,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json({ success: true, data: articles });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch articles' });
    }
  });

  app.get("/api/v1/articles/:id", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) {
        return res.status(404).json({ error: 'Article not found' });
      }
      res.json({ success: true, data: article });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch article' });
    }
  });

  app.post("/api/v1/articles", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const article = await storage.createArticle(req.body);
      invalidateArticleCaches();
      await triggerWebhook('article.created', article);
      res.status(201).json({ success: true, data: article });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create article' });
    }
  });

  app.put("/api/v1/articles/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const article = await storage.updateArticle(req.params.id, req.body);
      if (!article) {
        return res.status(404).json({ error: 'Article not found' });
      }
      invalidateArticleCaches();
      await triggerWebhook('article.updated', article);
      res.json({ success: true, data: article });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update article' });
    }
  });

  app.delete("/api/v1/articles/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      await storage.deleteArticle(req.params.id);
      invalidateArticleCaches();
      if (article) {
        await triggerWebhook('article.deleted', { id: req.params.id, title: article.title });
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete article' });
    }
  });

  // ============================================
  // CATEGORIES ENDPOINTS
  // ============================================

  app.get("/api/v1/categories", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const categories = await storage.getCategories();
      res.json({ success: true, data: categories });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch categories' });
    }
  });

  app.get("/api/v1/categories/:id", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const category = await storage.getCategoryById(req.params.id);
      if (!category) {
        return res.status(404).json({ error: 'Category not found' });
      }
      res.json({ success: true, data: category });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch category' });
    }
  });

  app.post("/api/v1/categories", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const category = await storage.createCategory(req.body);
      res.status(201).json({ success: true, data: category });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create category' });
    }
  });

  app.put("/api/v1/categories/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const category = await storage.updateCategory(req.params.id, req.body);
      if (!category) {
        return res.status(404).json({ error: 'Category not found' });
      }
      res.json({ success: true, data: category });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update category' });
    }
  });

  app.delete("/api/v1/categories/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      await storage.deleteCategory(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete category' });
    }
  });

  // ============================================
  // MEDIA ASSETS ENDPOINTS
  // ============================================

  app.get("/api/v1/media", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const { type, limit } = req.query;
      const assets = await storage.getMediaAssets({
        type: type as string | undefined,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json({ success: true, data: assets });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch media assets' });
    }
  });

  app.get("/api/v1/media/:id", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const asset = await storage.getMediaAssetById(req.params.id);
      if (!asset) {
        return res.status(404).json({ error: 'Media asset not found' });
      }
      res.json({ success: true, data: asset });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch media asset' });
    }
  });

  app.put("/api/v1/media/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const asset = await storage.updateMediaAsset(req.params.id, req.body);
      if (!asset) {
        return res.status(404).json({ error: 'Media asset not found' });
      }
      res.json({ success: true, data: asset });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update media asset' });
    }
  });

  app.delete("/api/v1/media/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      await storage.deleteMediaAsset(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete media asset' });
    }
  });

  // ============================================
  // TEMPLATES ENDPOINTS
  // ============================================

  app.get("/api/v1/templates", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const templates = await storage.getArticleTemplates();
      res.json({ success: true, data: templates });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch templates' });
    }
  });

  app.get("/api/v1/templates/:id", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: 'Template not found' });
      }
      res.json({ success: true, data: template });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch template' });
    }
  });

  app.post("/api/v1/templates", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const template = await storage.createArticleTemplate(req.body);
      res.status(201).json({ success: true, data: template });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create template' });
    }
  });

  app.put("/api/v1/templates/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const template = await storage.updateArticleTemplate(req.params.id, req.body);
      if (!template) {
        return res.status(404).json({ error: 'Template not found' });
      }
      res.json({ success: true, data: template });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update template' });
    }
  });

  app.delete("/api/v1/templates/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      await storage.deleteArticleTemplate(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete template' });
    }
  });

  // ============================================
  // NEWSLETTER SUBSCRIBERS ENDPOINTS
  // ============================================

  app.get("/api/v1/subscribers", apiKeyAuth, checkPermission('contacts:read'), async (req, res) => {
    try {
      const { status, limit, offset } = req.query;
      const subscribers = await storage.getNewsletterSubscribers({
        status: status as string | undefined,
        limit: limit ? parseInt(limit as string) : 100,
        offset: offset ? parseInt(offset as string) : 0,
      });
      res.json({ success: true, data: subscribers });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch subscribers' });
    }
  });

  app.get("/api/v1/subscribers/:email", apiKeyAuth, checkPermission('contacts:read'), async (req, res) => {
    try {
      const subscriber = await storage.getNewsletterSubscriberByEmail(req.params.email);
      if (!subscriber) {
        return res.status(404).json({ error: 'Subscriber not found' });
      }
      res.json({ success: true, data: subscriber });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch subscriber' });
    }
  });

  app.post("/api/v1/subscribers", apiKeyAuth, checkPermission('contacts:write'), async (req, res) => {
    try {
      const subscriber = await storage.createNewsletterSubscriber(req.body);
      invalidateNewsletterCaches();
      await triggerWebhook('subscriber.created', subscriber);
      res.status(201).json({ success: true, data: subscriber });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create subscriber' });
    }
  });

  app.put("/api/v1/subscribers/:id", apiKeyAuth, checkPermission('contacts:write'), async (req, res) => {
    try {
      const subscriber = await storage.updateNewsletterSubscriber(req.params.id, req.body);
      if (!subscriber) {
        return res.status(404).json({ error: 'Subscriber not found' });
      }
      invalidateNewsletterCaches();
      res.json({ success: true, data: subscriber });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update subscriber' });
    }
  });

  app.delete("/api/v1/subscribers/:id", apiKeyAuth, checkPermission('contacts:write'), async (req, res) => {
    try {
      await storage.deleteNewsletterSubscriber(req.params.id);
      invalidateNewsletterCaches();
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete subscriber' });
    }
  });

  app.get("/api/v1/subscribers/stats/overview", apiKeyAuth, checkPermission('contacts:read'), async (req, res) => {
    try {
      const stats = await storage.getNewsletterStats();
      res.json({ success: true, data: stats });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch subscriber stats' });
    }
  });

  // ============================================
  // SITES ENDPOINTS
  // ============================================

  app.get("/api/v1/sites", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const allSites = await storage.getSites();
      const safeSites = allSites.map(site => ({
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      }));
      res.json({ success: true, data: safeSites });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch sites' });
    }
  });

  app.get("/api/v1/sites/:id", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const site = await storage.getSiteById(req.params.id);
      if (!site) {
        return res.status(404).json({ error: 'Site not found' });
      }
      const safeSite = {
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      };
      res.json({ success: true, data: safeSite });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch site' });
    }
  });

  app.post("/api/v1/sites", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const site = await storage.createSite(req.body);
      res.status(201).json({ success: true, data: site });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create site' });
    }
  });

  app.put("/api/v1/sites/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const site = await storage.updateSite(req.params.id, req.body);
      if (!site) {
        return res.status(404).json({ error: 'Site not found' });
      }
      res.json({ success: true, data: site });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update site' });
    }
  });

  app.delete("/api/v1/sites/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      await storage.deleteSite(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete site' });
    }
  });

  // ============================================
  // PAGE SEO ENDPOINTS
  // ============================================

  app.get("/api/v1/page-seo", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const seoSettings = await storage.getAllPageSeo();
      res.json({ success: true, data: seoSettings });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch page SEO settings' });
    }
  });

  app.get("/api/v1/page-seo/:path", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const seo = await storage.getPageSeo('/' + req.params.path);
      if (!seo) {
        return res.status(404).json({ error: 'Page SEO not found' });
      }
      res.json({ success: true, data: seo });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch page SEO' });
    }
  });

  // ============================================
  // STRUCTURED DATA ENDPOINTS
  // ============================================

  app.get("/api/v1/structured-data", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const { pageType, pagePath } = req.query;
      const data = await storage.getStructuredData({
        pageType: pageType as string | undefined,
        pagePath: pagePath as string | undefined,
      });
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch structured data' });
    }
  });

  app.get("/api/v1/structured-data/:id", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const data = await storage.getStructuredDataById(req.params.id);
      if (!data) {
        return res.status(404).json({ error: 'Structured data not found' });
      }
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch structured data' });
    }
  });

  app.post("/api/v1/structured-data", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const data = await storage.createStructuredData(req.body);
      res.status(201).json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create structured data' });
    }
  });

  app.put("/api/v1/structured-data/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const data = await storage.updateStructuredData(req.params.id, req.body);
      if (!data) {
        return res.status(404).json({ error: 'Structured data not found' });
      }
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update structured data' });
    }
  });

  app.delete("/api/v1/structured-data/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      await storage.deleteStructuredData(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete structured data' });
    }
  });

  // ============================================
  // KEYWORDS ENDPOINTS
  // ============================================

  app.get("/api/v1/keywords", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const { used } = req.query;
      const keywords = await storage.getKeywordSuggestions({
        used: used === 'true' ? true : used === 'false' ? false : undefined,
      });
      res.json({ success: true, data: keywords });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch keywords' });
    }
  });

  app.post("/api/v1/keywords", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const keyword = await storage.createKeywordSuggestion(req.body);
      res.status(201).json({ success: true, data: keyword });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create keyword' });
    }
  });

  app.delete("/api/v1/keywords/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      await storage.deleteKeywordSuggestion(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete keyword' });
    }
  });

  // ============================================
  // AI RECOMMENDATIONS ENDPOINTS
  // ============================================

  app.get("/api/v1/ai-recommendations", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const { section } = req.query;
      const recommendations = await storage.getAiRecommendations(section as string | undefined);
      res.json({ success: true, data: recommendations });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch AI recommendations' });
    }
  });

  app.put("/api/v1/ai-recommendations/:id/status", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const { status } = req.body;
      const recommendation = await storage.updateAiRecommendationStatus(req.params.id, status);
      if (!recommendation) {
        return res.status(404).json({ error: 'Recommendation not found' });
      }
      res.json({ success: true, data: recommendation });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update recommendation status' });
    }
  });

  // ============================================
  // CONTENT SCHEDULES ENDPOINTS
  // ============================================

  app.get("/api/v1/schedules", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const schedules = await storage.getContentSchedules();
      res.json({ success: true, data: schedules });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch schedules' });
    }
  });

  app.get("/api/v1/schedules/:id", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const schedule = await storage.getContentScheduleById(req.params.id);
      if (!schedule) {
        return res.status(404).json({ error: 'Schedule not found' });
      }
      res.json({ success: true, data: schedule });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch schedule' });
    }
  });

  app.post("/api/v1/schedules", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const schedule = await storage.createContentSchedule(req.body);
      res.status(201).json({ success: true, data: schedule });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create schedule' });
    }
  });

  app.put("/api/v1/schedules/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const schedule = await storage.updateContentSchedule(req.params.id, req.body);
      if (!schedule) {
        return res.status(404).json({ error: 'Schedule not found' });
      }
      res.json({ success: true, data: schedule });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update schedule' });
    }
  });

  app.delete("/api/v1/schedules/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      await storage.deleteContentSchedule(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete schedule' });
    }
  });

  // ============================================
  // WEBHOOKS MANAGEMENT ENDPOINTS
  // ============================================

  app.get("/api/v1/webhooks", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const allWebhooks = await storage.getWebhooks();
      const safeWebhooks = allWebhooks.map(w => ({
        ...w,
        secret: '••••••••',
      }));
      res.json({ success: true, data: safeWebhooks });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch webhooks' });
    }
  });

  app.get("/api/v1/webhooks/:id", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const webhook = await storage.getWebhookById(req.params.id);
      if (!webhook) {
        return res.status(404).json({ error: 'Webhook not found' });
      }
      res.json({ success: true, data: { ...webhook, secret: '••••••••' } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch webhook' });
    }
  });

  app.get("/api/v1/webhooks/:id/deliveries", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const { limit } = req.query;
      const deliveries = await storage.getWebhookDeliveries(
        req.params.id,
        limit ? parseInt(limit as string) : 50
      );
      res.json({ success: true, data: deliveries });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch webhook deliveries' });
    }
  });

  app.post("/api/v1/webhooks", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const secret = randomBytes(32).toString('hex');
      const webhook = await storage.createWebhook({ ...req.body, secret });
      res.status(201).json({ success: true, data: webhook });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create webhook' });
    }
  });

  app.put("/api/v1/webhooks/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const { secret, ...rest } = req.body;
      const webhook = await storage.updateWebhook(req.params.id, rest);
      if (!webhook) {
        return res.status(404).json({ error: 'Webhook not found' });
      }
      res.json({ success: true, data: { ...webhook, secret: '••••••••' } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update webhook' });
    }
  });

  app.delete("/api/v1/webhooks/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      await storage.deleteWebhook(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete webhook' });
    }
  });

  // ============================================
  // API KEYS MANAGEMENT ENDPOINTS
  // ============================================

  app.get("/api/v1/api-keys", apiKeyAuth, checkPermission('settings:read'), async (req, res) => {
    try {
      const keys = await storage.getApiKeys();
      const safeKeys = keys.map(k => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        permissions: k.permissions,
        rateLimit: k.rateLimit,
        isActive: k.isActive,
        lastUsedAt: k.lastUsedAt,
        expiresAt: k.expiresAt,
        createdAt: k.createdAt,
      }));
      res.json({ success: true, data: safeKeys });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch API keys' });
    }
  });

  app.post("/api/v1/api-keys", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const { key, prefix, hash } = generateApiKey();
      const apiKeyRecord = await storage.createApiKey({
        name: req.body.name,
        keyHash: hash,
        keyPrefix: prefix,
        permissions: req.body.permissions || ['*'],
        rateLimit: req.body.rateLimit || 1000,
        isActive: true,
        expiresAt: req.body.expiresAt || null,
      });
      res.status(201).json({ 
        success: true, 
        data: {
          ...apiKeyRecord,
          key,
        },
        message: 'Save this API key - it will not be shown again'
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create API key' });
    }
  });

  app.put("/api/v1/api-keys/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const apiKeyRecord = await storage.updateApiKey(req.params.id, {
        name: req.body.name,
        permissions: req.body.permissions,
        rateLimit: req.body.rateLimit,
        isActive: req.body.isActive,
        expiresAt: req.body.expiresAt,
      });
      if (!apiKeyRecord) {
        return res.status(404).json({ error: 'API key not found' });
      }
      res.json({ success: true, data: apiKeyRecord });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update API key' });
    }
  });

  app.delete("/api/v1/api-keys/:id", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      await storage.deleteApiKey(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete API key' });
    }
  });

  // ============================================
  // ARTICLE STATS ENDPOINT
  // ============================================

  app.get("/api/v1/articles/stats/overview", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const stats = await storage.getArticleStats();
      res.json({ success: true, data: stats });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch article stats' });
    }
  });

  // ============================================
  // MARKETING PERFORMANCE ENDPOINTS
  // ============================================

  app.get("/api/v1/marketing/performance", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const days = Math.min(parseInt(req.query.days as string) || 30, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      const prevStartDate = new Date();
      prevStartDate.setDate(prevStartDate.getDate() - days * 2);

      const [curConv] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions).where(gte(conversions.createdAt, startDate));

      const [prevConv] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
      }).from(conversions).where(and(gte(conversions.createdAt, prevStartDate), sql`${conversions.createdAt} < ${startDate}`));

      const [curVisitors] = await db.select({
        total: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
      }).from(sessions).where(gte(sessions.firstSeen, startDate));

      const [curSpend] = await db.select({
        total: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
      }).from(adSpend).where(gte(adSpend.date, startDate));

      const [curOrders] = await db.select({
        total: count(),
        revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
      }).from(orders).where(and(gte(orders.createdAt, startDate), eq(orders.status, 'completed')));

      const convCount = Number(curConv.total);
      const visitors = Number(curVisitors.total);
      const spend = Number(curSpend.total);
      const revenue = Number(curOrders.revenue);
      const cr = visitors > 0 ? Math.round((convCount / visitors) * 10000) / 100 : 0;
      const cpa = convCount > 0 ? Math.round(spend / convCount) : 0;
      const roas = spend > 0 ? Math.round((revenue / spend) * 100) / 100 : 0;

      const activeExperiments = await db.select({ c: count() }).from(marketingExperiments)
        .where(eq(marketingExperiments.status, "active"));

      res.json({
        success: true,
        data: {
          kpis: { revenue, conversions: convCount, visitors, conversionRate: cr, adSpend: spend, cpa, roas },
          previousPeriod: { conversions: Number(prevConv.total), revenue: Number(prevConv.revenue) },
          activeExperiments: Number(activeExperiments[0]?.c ?? 0),
          period: { days, startDate: startDate.toISOString() },
        },
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch marketing performance' });
    }
  });

  // ============================================
  // MARKETING EXPERIMENTS (v1)
  // ============================================

  app.get("/api/v1/marketing/experiments", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const status = req.query.status as string | undefined;
      const conditions = [];
      if (status) conditions.push(eq(marketingExperiments.status, status));
      const experiments = await db.select()
        .from(marketingExperiments)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(marketingExperiments.createdAt));
      res.json({ success: true, data: experiments });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch experiments' });
    }
  });

  app.get("/api/v1/marketing/experiments/:id", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, req.params.id));
      if (!experiment) return res.status(404).json({ error: 'Experiment not found' });

      const results = await db.select().from(experimentResults)
        .where(eq(experimentResults.experimentId, req.params.id))
        .orderBy(desc(experimentResults.date));
      const insights = await db.select().from(experimentInsights)
        .where(eq(experimentInsights.experimentId, req.params.id))
        .orderBy(desc(experimentInsights.createdAt));

      res.json({ success: true, data: { ...experiment, results, insights } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch experiment' });
    }
  });

  app.put("/api/v1/marketing/experiments/:id", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [updated] = await db.update(marketingExperiments)
        .set({ ...req.body, updatedAt: new Date() })
        .where(eq(marketingExperiments.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Experiment not found' });
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update experiment' });
    }
  });

  app.post("/api/v1/marketing/experiments/:id/activate", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, req.params.id));
      if (!experiment) return res.status(404).json({ error: 'Experiment not found' });
      if (experiment.status !== "planned") {
        return res.status(400).json({ error: `Cannot activate experiment with status '${experiment.status}'` });
      }
      const [updated] = await db.update(marketingExperiments)
        .set({
          status: "active",
          startDate: new Date(),
          approvedBy: req.body.approvedBy || "matrix",
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(marketingExperiments.id, req.params.id))
        .returning();
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to activate experiment' });
    }
  });

  app.post("/api/v1/marketing/experiments/:id/complete", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [experiment] = await db.select()
        .from(marketingExperiments)
        .where(eq(marketingExperiments.id, req.params.id));
      if (!experiment) return res.status(404).json({ error: 'Experiment not found' });
      if (experiment.status !== "active") {
        return res.status(400).json({ error: `Cannot complete experiment with status '${experiment.status}'` });
      }
      const [updated] = await db.update(marketingExperiments)
        .set({
          status: "completed",
          endDate: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(marketingExperiments.id, req.params.id))
        .returning();
      await triggerWebhook('experiment.completed', updated);
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to complete experiment' });
    }
  });

  // ============================================
  // MARKETING KNOWLEDGE BASE (v1)
  // ============================================

  app.get("/api/v1/marketing/knowledge-base", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const category = req.query.category as string | undefined;
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      const offset = parseInt(req.query.offset as string) || 0;
      const conditions = [eq(marketingKnowledgeBase.isActive, true)];
      if (category) conditions.push(eq(marketingKnowledgeBase.category, category));

      const entries = await db.select()
        .from(marketingKnowledgeBase)
        .where(and(...conditions))
        .orderBy(desc(marketingKnowledgeBase.createdAt))
        .limit(limit)
        .offset(offset);
      res.json({ success: true, data: entries });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch knowledge base' });
    }
  });

  app.post("/api/v1/marketing/knowledge-base", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [entry] = await db.insert(marketingKnowledgeBase)
        .values(req.body)
        .returning();
      await triggerWebhook('ai.knowledge_updated', entry);
      res.status(201).json({ success: true, data: entry });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create knowledge entry' });
    }
  });

  app.put("/api/v1/marketing/knowledge-base/:id", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [updated] = await db.update(marketingKnowledgeBase)
        .set({ ...req.body, updatedAt: new Date() })
        .where(eq(marketingKnowledgeBase.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Knowledge entry not found' });
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update knowledge entry' });
    }
  });

  // ============================================
  // AI STRATEGY PROPOSALS (v1)
  // ============================================

  app.get("/api/v1/marketing/ai-proposals", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const status = req.query.status as string | undefined;
      const conditions = [];
      if (status) conditions.push(eq(aiStrategyProposals.status, status));
      const proposals = await db.select()
        .from(aiStrategyProposals)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(aiStrategyProposals.createdAt))
        .limit(100);
      res.json({ success: true, data: proposals });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch AI proposals' });
    }
  });

  app.put("/api/v1/marketing/ai-proposals/:id/review", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const { status, feedback, reviewedBy } = req.body;
      if (!status || !["approved", "rejected"].includes(status)) {
        return res.status(400).json({ error: "Status must be 'approved' or 'rejected'" });
      }
      const [updated] = await db.update(aiStrategyProposals)
        .set({
          status,
          feedback: feedback || null,
          reviewedBy: reviewedBy || "matrix",
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(aiStrategyProposals.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Proposal not found' });
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to review proposal' });
    }
  });

  app.post("/api/v1/marketing/ai-proposals/:id/implement", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const [proposal] = await db.select()
        .from(aiStrategyProposals)
        .where(eq(aiStrategyProposals.id, req.params.id));
      if (!proposal) return res.status(404).json({ error: 'Proposal not found' });
      if (proposal.status !== "approved") {
        return res.status(400).json({ error: "Proposal must be approved before implementation" });
      }
      const action = proposal.proposedAction as any || {};
      const [experiment] = await db.insert(marketingExperiments).values({
        name: action.name || proposal.title,
        description: proposal.rationale,
        status: "planned",
        productSlug: action.productSlug || "royal-tan",
        platforms: action.platforms || [],
        landingPages: action.landingPages || [],
        adTypes: action.adTypes || [],
        weeklyBudget: action.weeklyBudget || null,
        totalBudget: action.totalBudget || null,
        plannedDurationWeeks: action.durationWeeks || null,
        goalDescription: action.goalDescription || null,
        goalMetric: action.goalMetric || null,
        goalTarget: action.goalTarget || null,
        createdBy: "ai",
        aiProposalId: req.params.id,
      }).returning();

      await db.update(aiStrategyProposals)
        .set({ implementedExperimentId: experiment.id, updatedAt: new Date() })
        .where(eq(aiStrategyProposals.id, req.params.id));

      res.json({ success: true, data: { proposal, experiment } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to implement proposal' });
    }
  });

  // ============================================
  // AD SPEND INTAKE (v1)
  // ============================================

  app.post("/api/v1/marketing/ad-spend", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const entries = Array.isArray(req.body) ? req.body : [req.body];
      const inserted = [];
      for (const entry of entries) {
        const [row] = await db.insert(adSpend).values({
          platform: entry.platform,
          campaignId: entry.campaignId,
          campaignName: entry.campaignName,
          adsetName: entry.adsetName,
          date: new Date(entry.date),
          spend: entry.spend || 0,
          impressions: entry.impressions || 0,
          clicks: entry.clicks || 0,
          conversions: entry.conversions || 0,
          reach: entry.reach || 0,
          currency: entry.currency || "NOK",
        }).returning();
        inserted.push(row);
      }
      res.status(201).json({ success: true, data: inserted });
    } catch (error) {
      res.status(500).json({ error: 'Failed to import ad spend data' });
    }
  });

  // ============================================
  // DATA ENDPOINTS — Matrix henter rådata
  // ============================================

  app.get("/api/v1/data/customers", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 1000);
      const offset = parseInt(req.query.offset as string) || 0;
      const data = await db.select().from(customers)
        .orderBy(desc(customers.updatedAt))
        .limit(limit).offset(offset);
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch customers' });
    }
  });

  app.get("/api/v1/data/sessions", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 1000);
      const startDate = req.query.startDate ? new Date(req.query.startDate as string) : undefined;
      const conditions = [];
      if (startDate) conditions.push(gte(sessions.firstSeen, startDate));
      const data = await db.select().from(sessions)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(sessions.firstSeen))
        .limit(limit);
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch sessions' });
    }
  });

  app.get("/api/v1/data/ml-predictions", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const clusters = await db.select().from(visitorClusters)
        .orderBy(desc(visitorClusters.computedAt));
      const models = await db.select().from(mlModelVersions)
        .where(eq(mlModelVersions.active, true))
        .orderBy(desc(mlModelVersions.trainedAt));
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
      const profiles = await db.select().from(dropoutProfiles)
        .orderBy(desc(dropoutProfiles.createdAt))
        .limit(limit);
      res.json({ success: true, data: { clusters, models, dropoutProfiles: profiles } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch ML predictions' });
    }
  });

  app.get("/api/v1/data/ads", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const days = Math.min(parseInt(req.query.days as string) || 30, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      const spend = await db.select().from(adSpend)
        .where(gte(adSpend.date, startDate))
        .orderBy(desc(adSpend.date))
        .limit(1000);
      const campaigns = await db.select().from(adCampaigns)
        .orderBy(desc(adCampaigns.updatedAt))
        .limit(100);
      const creatives = await db.select().from(adCreatives)
        .orderBy(desc(adCreatives.updatedAt))
        .limit(200);
      res.json({ success: true, data: { spend, campaigns, creatives } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch ad data' });
    }
  });

  app.get("/api/v1/data/reviews", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      const reviews = await db.select().from(productReviews)
        .orderBy(desc(productReviews.createdAt))
        .limit(limit);
      const videos = await db.select().from(videoReviews)
        .orderBy(desc(videoReviews.createdAt))
        .limit(limit);
      res.json({ success: true, data: { reviews, videoReviews: videos } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch reviews' });
    }
  });

  app.get("/api/v1/data/abandoned-carts", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      const data = await db.select().from(abandonedCarts)
        .orderBy(desc(abandonedCarts.createdAt))
        .limit(limit);
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch abandoned carts' });
    }
  });

  app.get("/api/v1/data/ab-tests", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const tests = await db.select().from(abTests)
        .orderBy(desc(abTests.createdAt));
      res.json({ success: true, data: tests });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch A/B tests' });
    }
  });

  app.get("/api/v1/data/content-plans", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const plans = await db.select().from(contentPlans)
        .orderBy(desc(contentPlans.createdAt));
      const items = await db.select().from(contentPlanItems)
        .orderBy(contentPlanItems.publishDate);
      res.json({ success: true, data: { plans, items } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch content plans' });
    }
  });

  app.get("/api/v1/data/fraud-profiles", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const activeOnly = req.query.active !== "false";
      const conditions = [];
      if (activeOnly) conditions.push(eq(fraudProfiles.isActive, true));
      const data = await db.select().from(fraudProfiles)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(fraudProfiles.createdAt))
        .limit(500);
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch fraud profiles' });
    }
  });

  app.get("/api/v1/data/product-economics", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      const data = await db.select().from(productEconomics);
      const enriched = data.map(pe => {
        const introRev = pe.introPrice + pe.shippingCostIntro;
        const monthlyRev = pe.monthlyPrice + pe.shippingCostRecurring;
        const introCost = pe.cogsPerUnit + Math.round(pe.introPrice * pe.platformFeePercent / 100);
        const monthlyCost = pe.cogsPerUnit + Math.round(pe.monthlyPrice * pe.platformFeePercent / 100);
        const introProfit = introRev - introCost;
        const monthlyProfit = monthlyRev - monthlyCost;
        const retention = pe.expectedRetentionMonths;
        const ltv6m = introProfit + monthlyProfit * Math.min(5, retention - 1);
        const ltv12m = introProfit + monthlyProfit * Math.min(11, retention - 1);
        const breakEvenCpa = introProfit;
        const targetCpa = Math.round(breakEvenCpa * 0.8);
        return { ...pe, ltv6m, ltv12m, breakEvenCpa, targetCpa };
      });
      res.json({ success: true, data: enriched });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch product economics' });
    }
  });

  // ============================================
  // CONTROL ENDPOINTS — Matrix styrer betakaroten
  // ============================================

  app.post("/api/v1/control/content-plan/generate", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const { month, year, notes } = req.body;
      const [plan] = await db.insert(contentPlans).values({
        month: month || new Date().getMonth() + 1,
        year: year || new Date().getFullYear(),
        status: "draft",
        notes: notes || "Generated by Matrix",
      }).returning();
      await triggerWebhook('content_plan.generated', plan);
      res.status(201).json({ success: true, data: plan });
    } catch (error) {
      res.status(500).json({ error: 'Failed to generate content plan' });
    }
  });

  app.put("/api/v1/control/content-plan/:id/approve", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const [updated] = await db.update(contentPlans)
        .set({ status: "approved", approvedAt: new Date(), notes: req.body.notes || undefined })
        .where(eq(contentPlans.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Content plan not found' });
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to approve content plan' });
    }
  });

  app.post("/api/v1/control/ai/generate-article", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const { title, slug, content, categoryId, status, metaTitle, metaDescription } = req.body;
      if (!title || !content) {
        return res.status(400).json({ error: 'title and content are required' });
      }
      const article = await storage.createArticle({
        title,
        slug: slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        content,
        categoryId,
        status: status || "draft",
        metaTitle,
        metaDescription,
      });
      invalidateArticleCaches();
      await triggerWebhook('article.created', article);
      res.status(201).json({ success: true, data: article });
    } catch (error) {
      res.status(500).json({ error: 'Failed to generate article' });
    }
  });

  app.post("/api/v1/control/audience-sync/:segmentId", apiKeyAuth, checkPermission('analytics:read'), async (req, res) => {
    try {
      res.json({ success: true, data: { segmentId: req.params.segmentId, status: "queued", message: "Audience sync queued" } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to trigger audience sync' });
    }
  });

  app.post("/api/v1/control/ab-test", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const { name, page, element, variants, trafficSplit } = req.body;
      if (!name || !page || !element || !variants) {
        return res.status(400).json({ error: 'name, page, element, and variants are required' });
      }
      const [test] = await db.insert(abTests).values({
        name,
        page,
        element,
        variants: typeof variants === 'string' ? variants : JSON.stringify(variants),
        trafficSplit: trafficSplit || 50,
        status: "draft",
      }).returning();
      res.status(201).json({ success: true, data: test });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create A/B test' });
    }
  });

  app.put("/api/v1/control/ab-test/:id", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const updates: any = { ...req.body };
      if (updates.status === "running" && !updates.startedAt) {
        updates.startedAt = new Date();
      }
      if (updates.status === "completed" && !updates.endedAt) {
        updates.endedAt = new Date();
      }
      const [updated] = await db.update(abTests)
        .set(updates)
        .where(eq(abTests.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'A/B test not found' });
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update A/B test' });
    }
  });

  app.put("/api/v1/control/pipeline-settings", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      res.json({ success: true, data: { message: "Pipeline settings updated", settings: req.body } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update pipeline settings' });
    }
  });

  app.post("/api/v1/control/seo/analyze/:articleId", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.articleId);
      if (!article) return res.status(404).json({ error: 'Article not found' });
      await triggerWebhook('seo.analysis_completed', { articleId: req.params.articleId, status: "queued" });
      res.json({ success: true, data: { articleId: req.params.articleId, status: "queued", message: "SEO analysis queued" } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to trigger SEO analysis' });
    }
  });

  app.post("/api/v1/control/keyword-check", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const { keywords } = req.body;
      res.json({ success: true, data: { status: "queued", keywords: keywords || [], message: "Keyword check queued" } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to trigger keyword check' });
    }
  });

  app.put("/api/v1/control/product-economics/:slug", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const [existing] = await db.select().from(productEconomics)
        .where(eq(productEconomics.productSlug, req.params.slug));
      if (!existing) return res.status(404).json({ error: 'Product not found' });

      const [updated] = await db.update(productEconomics)
        .set(req.body)
        .where(eq(productEconomics.productSlug, req.params.slug))
        .returning();
      // Task #1061 — pris-endring påvirker storefront-listens fallback-pris.
      if (updated) invalidateStorefrontProductsCache();
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update product economics' });
    }
  });

  app.post("/api/v1/matrix/instructions", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const { action, payload } = req.body;
      if (!action) return res.status(400).json({ error: 'action is required' });
      res.json({
        success: true,
        data: {
          action,
          status: "received",
          timestamp: new Date().toISOString(),
          message: `Instruction '${action}' received and queued for processing`,
        },
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to process instruction' });
    }
  });

  app.put("/api/v1/control/pricing", apiKeyAuth, checkPermission('settings:write'), async (req, res) => {
    try {
      const { productSlug, introPrice, monthlyPrice, shippingCostIntro, shippingCostRecurring } = req.body;
      if (!productSlug) return res.status(400).json({ error: 'productSlug is required' });

      const updates: any = {};
      if (introPrice !== undefined) updates.introPrice = introPrice;
      if (monthlyPrice !== undefined) updates.monthlyPrice = monthlyPrice;
      if (shippingCostIntro !== undefined) updates.shippingCostIntro = shippingCostIntro;
      if (shippingCostRecurring !== undefined) updates.shippingCostRecurring = shippingCostRecurring;

      const [updated] = await db.update(productEconomics)
        .set(updates)
        .where(eq(productEconomics.productSlug, productSlug))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Product not found' });
      // Task #1061 — pris-endring påvirker storefront-listens fallback-pris.
      invalidateStorefrontProductsCache();
      res.json({ success: true, data: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update pricing' });
    }
  });

  // ============================================
  // PAGES ENDPOINTS — Matrix kontrollerer sider
  // ============================================

  app.get("/api/v1/pages", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const allPages = await db.select().from(pageSeo)
        .orderBy(pageSeo.path);
      res.json({ success: true, data: allPages });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch pages' });
    }
  });

  app.get("/api/v1/pages/:path(*)", apiKeyAuth, checkPermission('content:read'), async (req, res) => {
    try {
      const pagePath = '/' + req.params.path;
      const [page] = await db.select().from(pageSeo)
        .where(eq(pageSeo.path, pagePath));
      if (!page) return res.status(404).json({ error: 'Page not found' });
      res.json({ success: true, data: page });
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch page' });
    }
  });

  app.put("/api/v1/pages/:path(*)", apiKeyAuth, checkPermission('content:write'), async (req, res) => {
    try {
      const pagePath = '/' + req.params.path;
      const [existing] = await db.select().from(pageSeo)
        .where(eq(pageSeo.path, pagePath));

      if (existing) {
        const [updated] = await db.update(pageSeo)
          .set({ ...req.body, updatedAt: new Date() })
          .where(eq(pageSeo.path, pagePath))
          .returning();
        return res.json({ success: true, data: updated });
      }

      const [created] = await db.insert(pageSeo)
        .values({ ...req.body, path: pagePath })
        .returning();
      res.status(201).json({ success: true, data: created });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update page' });
    }
  });
}
