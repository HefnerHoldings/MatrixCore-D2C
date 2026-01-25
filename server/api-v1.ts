import { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { createHash, randomBytes } from "crypto";
import { triggerWebhook } from "./webhook-service";
import rateLimit from "express-rate-limit";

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
      const { status } = req.body;
      const order = await storage.updateOrderStatus(req.params.id, status);
      if (!order) {
        return res.status(404).json({ error: 'Order not found' });
      }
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
      const articles = await storage.getArticles({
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
      res.json({ success: true, data: subscriber });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update subscriber' });
    }
  });

  app.delete("/api/v1/subscribers/:id", apiKeyAuth, checkPermission('contacts:write'), async (req, res) => {
    try {
      await storage.deleteNewsletterSubscriber(req.params.id);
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
}
