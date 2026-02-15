import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { generateArticle, generateKeywordSuggestions, improveArticle, generateArticleCTA, copilotChat, generateTopicProposals, generateArticleOutline, generateFullArticleFromOutline } from "./anthropic";
import { runScheduleNow, startScheduler } from "./scheduler";
import { enrichKeywords, isDataForSEOConfigured } from "./dataforseo";
import { insertArticleSchema, insertCategorySchema, insertKeywordSuggestionSchema, insertMediaAssetSchema, insertNewsletterSubscriberSchema, abTests, abTestImpressions, insertAbTestSchema, pageViews, sessions, conversions, orders, funnelEvents } from "@shared/schema";
import { setupAuth, adminLogin, adminLogout, checkAdminSession, requireAdmin, requireSuperAdmin, seedSuperAdmin } from "./auth";
import bcrypt from "bcryptjs";
import { users } from "@shared/schema";
import { db } from "./db";
import { eq, gte, and, sql, desc, count } from "drizzle-orm";
import { lookupCustomerByPhone, createSubscriptionOrder, type OrderData } from "./woocommerce";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { registerApiV1Routes, generateApiKey } from "./api-v1";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import rateLimit from "express-rate-limit";
import { generateSitemap, generateRobotsTxt } from "./sitemap";
import { trackViewContent, trackInitiateCheckout, trackAddPaymentInfo, trackSubscribe, trackPurchase, trackLead, trackPageView, generateEventId } from "./facebook";
import { runFraudCheck, computeAddressHash, recordFraudSignal } from "./fraud-engine";
import { createPendingConversion as createPendingConversionFn } from "./delayed-conversion";
import { handleWooWebhook } from "./woo-webhook";
import geoip from "geoip-lite";
import { sendFraudAlert } from './email';
import { UAParser } from "ua-parser-js";
import { generateOrdersCSV, generateAnalyticsCSV, generateDashboardHTML } from './export';

const orderDataSchema = z.object({
  firstName: z.string().min(1, "Fornavn er påkrevd"),
  lastName: z.string().min(1, "Etternavn er påkrevd"),
  address: z.string().min(1, "Adresse er påkrevd"),
  zipCode: z.string().regex(/^\d{4}$/, "Postnummer må være 4 siffer"),
  city: z.string().min(1, "Poststed er påkrevd"),
  email: z.string().email("Ugyldig e-postadresse"),
  phone: z.string().regex(/^\d{8}$/, "Telefonnummer må være 8 siffer"),
});

const abandonedCartSchema = z.object({
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z.string().email().max(255).optional(),
  phone: z.string().regex(/^\d{8}$/).optional(),
  address: z.string().max(255).optional(),
  zipCode: z.string().regex(/^\d{4}$/).optional(),
  city: z.string().max(100).optional(),
  visitorId: z.string().max(255).optional(),
  sessionId: z.string().max(255).optional(),
}).refine(data => data.email || data.phone, { message: "E-post eller telefon kreves" });

function csrfProtection(req: any, res: any, next: any) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  if (req.path.startsWith('/api/woo/webhook')) {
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
  
  // Register object storage routes for file uploads
  registerObjectStorageRoutes(app);
  
  // Register external API v1 routes
  registerApiV1Routes(app);

  // WooCommerce webhook receiver (must be before rate limiting)
  app.post("/api/woo/webhook", handleWooWebhook);

  // Rate limiting for sensitive endpoints
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // 5 attempts per window
    message: { error: "For mange innloggingsforsøk. Prøv igjen om 15 minutter." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  const orderLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 10, // 10 orders per minute
    message: { error: "For mange forespørsler. Prøv igjen om litt." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 100, // 100 requests per minute for general API
    message: { error: "Rate limit exceeded. Please slow down." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  const trackingLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    message: { error: "For mange forespørsler. Prøv igjen om litt." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  const publicLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: "For mange forespørsler. Prøv igjen om litt." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function isValidId(id: string): boolean {
    return UUID_REGEX.test(id) || /^[a-zA-Z0-9_-]{1,100}$/.test(id);
  }

  function clampInt(value: string | undefined, defaultVal: number, min: number, max: number): number {
    const parsed = parseInt(value || String(defaultVal));
    if (isNaN(parsed)) return defaultVal;
    return Math.max(min, Math.min(max, parsed));
  }

  const pageviewSchema = z.object({
    url: z.string().max(2000),
    title: z.string().max(500).optional(),
    referrer: z.string().max(2000).optional().nullable(),
    visitorId: z.string().max(200),
    sessionId: z.string().max(200).optional().nullable(),
    eventId: z.string().max(200).optional(),
    utmSource: z.string().max(200).optional().nullable(),
    utmMedium: z.string().max(200).optional().nullable(),
    utmCampaign: z.string().max(500).optional().nullable(),
    utmContent: z.string().max(500).optional().nullable(),
    utmTerm: z.string().max(500).optional().nullable(),
    gclid: z.string().max(200).optional().nullable(),
    fbclid: z.string().max(200).optional().nullable(),
    device: z.string().max(50).optional().nullable(),
    browser: z.string().max(50).optional().nullable(),
    language: z.string().max(50).optional().nullable(),
    languages: z.string().max(500).optional().nullable(),
    timezone: z.string().max(100).optional().nullable(),
    os: z.string().max(50).optional().nullable(),
    platform: z.string().max(100).optional().nullable(),
    screenWidth: z.number().int().optional().nullable(),
    screenHeight: z.number().int().optional().nullable(),
    screenColorDepth: z.number().int().optional().nullable(),
    viewportWidth: z.number().int().optional().nullable(),
    viewportHeight: z.number().int().optional().nullable(),
    devicePixelRatio: z.number().optional().nullable(),
    connectionType: z.string().max(50).optional().nullable(),
    connectionDownlink: z.number().optional().nullable(),
    connectionRtt: z.number().int().optional().nullable(),
    cpuCores: z.number().int().optional().nullable(),
    deviceMemory: z.number().optional().nullable(),
    touchSupport: z.boolean().optional().nullable(),
    maxTouchPoints: z.number().int().optional().nullable(),
    cookiesEnabled: z.boolean().optional().nullable(),
    doNotTrack: z.boolean().optional().nullable(),
    gpuVendor: z.string().max(200).optional().nullable(),
    gpuRenderer: z.string().max(200).optional().nullable(),
    adBlocker: z.boolean().optional().nullable(),
    visitCount: z.number().int().optional().nullable(),
    pluginCount: z.number().int().optional().nullable(),
  });

  const conversionSchema = z.object({
    sessionId: z.string().max(200).optional().nullable(),
    visitorId: z.string().max(200),
    orderId: z.string().max(200).optional().nullable(),
    value: z.number().optional().nullable(),
    type: z.string().max(100).optional(),
    utmSource: z.string().max(200).optional().nullable(),
    utmMedium: z.string().max(200).optional().nullable(),
    utmCampaign: z.string().max(500).optional().nullable(),
    landingPage: z.string().max(2000).optional().nullable(),
  });

  const fbTrackSchema = z.object({
    eventName: z.enum(['PageView', 'ViewContent', 'InitiateCheckout', 'AddPaymentInfo', 'Subscribe', 'Purchase', 'Lead', 'CompleteRegistration']),
    eventId: z.string().max(200).optional(),
    url: z.string().max(2000).optional(),
    email: z.string().max(200).optional(),
    phone: z.string().max(50).optional(),
    firstName: z.string().max(100).optional(),
    lastName: z.string().max(100).optional(),
    city: z.string().max(100).optional(),
    zipCode: z.string().max(20).optional(),
    gender: z.string().max(20).optional(),
    value: z.number().optional(),
    orderId: z.string().max(200).optional(),
    subscriptionId: z.string().max(200).optional(),
    contentName: z.string().max(500).optional(),
    fbc: z.string().max(500).optional(),
    fbp: z.string().max(500).optional(),
  });

  const funnelSchema = z.object({
    step: z.string().max(100),
    visitorId: z.string().max(200),
    sessionId: z.string().max(200).optional().nullable(),
    page: z.string().max(2000).optional().nullable(),
    utmSource: z.string().max(200).optional().nullable(),
    utmMedium: z.string().max(200).optional().nullable(),
    utmCampaign: z.string().max(500).optional().nullable(),
  });

  const touchpointSchema = z.object({
    visitorId: z.string().max(200),
    sessionId: z.string().max(200).optional().nullable(),
    page: z.string().max(2000),
    scrollDepthMax: z.number().min(0).max(100).optional().nullable(),
    scrollDepthAvg: z.number().min(0).max(100).optional().nullable(),
    timeOnPageMs: z.number().min(0).max(3600000).optional().nullable(),
    ctaClicks: z.array(z.string().max(200)).max(50).optional(),
    ctaClickCount: z.number().min(0).max(1000).optional(),
    formInteractions: z.number().min(0).max(1000).optional(),
    exitIntent: z.boolean().optional(),
    exitIntentCount: z.number().min(0).max(100).optional(),
    bounced: z.boolean().optional(),
    screenWidth: z.number().optional().nullable(),
    screenHeight: z.number().optional().nullable(),
    deviceType: z.string().max(50).optional().nullable(),
  });

  const reviewSchema = z.object({
    name: z.string().max(200),
    email: z.string().email().max(200).optional(),
    rating: z.number().min(1).max(5),
    title: z.string().max(500).optional(),
    content: z.string().max(5000),
    location: z.string().max(200).optional(),
    ageGroup: z.string().max(50).optional(),
    skinType: z.string().max(100).optional(),
    usageDuration: z.string().max(100).optional(),
    wouldRecommend: z.boolean().optional(),
    verifiedPurchase: z.boolean().optional(),
  });

  const videoReviewSchema = z.object({
    name: z.string().max(200),
    email: z.string().email().max(200).optional(),
    videoUrl: z.string().url().max(2000),
    thumbnailUrl: z.string().url().max(2000).optional(),
    title: z.string().max(500).optional(),
    description: z.string().max(5000).optional(),
    rating: z.number().min(1).max(5).optional(),
    duration: z.number().optional(),
  });

  const unsubscribeSchema = z.object({
    email: z.string().email().max(200),
  });

  const helpfulVoteSchema = z.object({
    visitorId: z.string().max(200),
    isHelpful: z.boolean(),
  });

  app.post("/api/admin/login", loginLimiter, adminLogin);
  app.post("/api/admin/logout", adminLogout);
  app.get("/api/admin/session", checkAdminSession);

  // User management (superadmin only)
  app.get("/api/admin/users", requireAdmin, async (req, res) => {
    try {
      const allUsers = await db.select({
        id: users.id,
        username: users.username,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      }).from(users).orderBy(users.createdAt);
      res.json(allUsers);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente brukere" });
    }
  });

  app.post("/api/admin/users", requireSuperAdmin, async (req, res) => {
    try {
      const { email, password, displayName, role } = req.body;
      if (!email || !password) {
        return res.status(400).json({ error: "E-post og passord er påkrevd" });
      }
      if (role === "superadmin") {
        return res.status(403).json({ error: "Kan ikke opprette superadmin" });
      }
      const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing.length > 0) {
        return res.status(409).json({ error: "E-postadressen er allerede i bruk" });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      const [newUser] = await db.insert(users).values({
        username: email,
        email,
        password: hashedPassword,
        role: role || "admin",
        displayName: displayName || email.split("@")[0],
        active: true,
      }).returning({
        id: users.id,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
        createdAt: users.createdAt,
      });
      res.json(newUser);
    } catch (error) {
      console.error("Create user error:", error);
      res.status(500).json({ error: "Kunne ikke opprette bruker" });
    }
  });

  app.put("/api/admin/users/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { displayName, role, active, password } = req.body;
      const [targetUser] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return res.status(404).json({ error: "Bruker ikke funnet" });
      }
      if (targetUser.role === "superadmin" && req.session.userId !== targetUser.id) {
        return res.status(403).json({ error: "Kan ikke redigere annen superadmin" });
      }
      const updates: Record<string, any> = {};
      if (displayName !== undefined) updates.displayName = displayName;
      if (role !== undefined && role !== "superadmin") updates.role = role;
      if (active !== undefined) updates.active = active;
      if (password) updates.password = await bcrypt.hash(password, 12);

      const [updated] = await db.update(users).set(updates).where(eq(users.id, id)).returning({
        id: users.id,
        email: users.email,
        role: users.role,
        displayName: users.displayName,
        active: users.active,
      });
      res.json(updated);
    } catch (error) {
      console.error("Update user error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere bruker" });
    }
  });

  app.delete("/api/admin/users/:id", requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const [targetUser] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return res.status(404).json({ error: "Bruker ikke funnet" });
      }
      if (targetUser.role === "superadmin") {
        return res.status(403).json({ error: "Kan ikke slette superadmin" });
      }
      await db.delete(users).where(eq(users.id, id));
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette bruker" });
    }
  });

  app.put("/api/admin/users/:id/password", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { currentPassword, newPassword } = req.body;
      if (req.session.userId !== id && req.session.role !== "superadmin") {
        return res.status(403).json({ error: "Du kan kun endre ditt eget passord" });
      }
      if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: "Passord m\u00e5 v\u00e6re minst 6 tegn" });
      }
      if (req.session.userId === id) {
        const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
        if (!user) return res.status(404).json({ error: "Bruker ikke funnet" });
        if (currentPassword) {
          const valid = await bcrypt.compare(currentPassword, user.password);
          if (!valid) return res.status(401).json({ error: "N\u00e5v\u00e6rende passord er feil" });
        }
      }
      const hashedPassword = await bcrypt.hash(newPassword, 12);
      await db.update(users).set({ password: hashedPassword }).where(eq(users.id, id));
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke endre passord" });
    }
  });

  app.get("/api/categories", async (req, res) => {
    try {
      const { parentId, topLevel } = req.query;
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      if (topLevel === "true") {
        const categories = await storage.getTopLevelCategories();
        return res.json(categories);
      }
      if (parentId && typeof parentId === "string") {
        const categories = await storage.getChildCategories(parentId);
        return res.json(categories);
      }
      const categories = await storage.getCategories();
      res.json(categories);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kategorier" });
    }
  });

  app.get("/api/categories/tree", async (req, res) => {
    try {
      const all = await storage.getCategories();
      const visited = new Set<string>();
      const buildTree = (parentId: string | null, depth: number = 0): any[] => {
        if (depth > 10) return []; // Prevent infinite recursion
        return all
          .filter(c => c.parentId === parentId && !visited.has(c.id))
          .map(c => {
            visited.add(c.id);
            return {
              ...c,
              children: buildTree(c.id, depth + 1)
            };
          });
      };
      res.json(buildTree(null));
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kategorihierarki" });
    }
  });

  app.get("/api/categories/by-id/:id", async (req, res) => {
    try {
      const category = await storage.getCategoryById(req.params.id);
      if (!category) {
        return res.status(404).json({ error: "Kategori ikke funnet" });
      }
      res.json(category);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kategori" });
    }
  });

  app.get("/api/categories/:id/children", async (req, res) => {
    try {
      const children = await storage.getChildCategories(req.params.id);
      res.json(children);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente underkategorier" });
    }
  });

  app.get("/api/categories/:slug", async (req, res) => {
    try {
      const category = await storage.getCategoryBySlug(req.params.slug);
      if (!category) {
        return res.status(404).json({ error: "Kategori ikke funnet" });
      }
      res.json(category);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kategori" });
    }
  });

  app.post("/api/categories", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const category = await storage.createCategory(parsed.data);
      res.status(201).json(category);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette kategori" });
    }
  });

  const updateCategorySchema = insertCategorySchema.partial().strict();

  app.put("/api/categories/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      
      // Validate request body with Zod schema derived from insert schema
      const parsed = updateCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const updateData = parsed.data;

      // Check name uniqueness if name is being updated
      if (updateData.name) {
        const existing = await storage.getCategories();
        const duplicateName = existing.find(c => c.name === updateData.name && c.id !== id);
        if (duplicateName) {
          return res.status(400).json({ error: "En kategori med dette navnet finnes allerede" });
        }
      }

      // Check slug uniqueness if slug is being updated  
      if (updateData.slug) {
        const existingBySlug = await storage.getCategoryBySlug(updateData.slug);
        if (existingBySlug && existingBySlug.id !== id) {
          return res.status(400).json({ error: "En kategori med denne URL-en finnes allerede" });
        }
      }
      
      // Prevent self-parenting
      if (updateData.parentId === id) {
        return res.status(400).json({ error: "En kategori kan ikke være sin egen forelder" });
      }
      
      // Validate parentId exists if provided
      if (updateData.parentId) {
        const parent = await storage.getCategoryById(updateData.parentId);
        if (!parent) {
          return res.status(400).json({ error: "Hovedkategori finnes ikke" });
        }
        // Prevent circular reference - check if parentId would create a cycle
        let currentParent: typeof parent | undefined = parent;
        const visited = new Set([id]);
        while (currentParent?.parentId) {
          if (visited.has(currentParent.parentId)) {
            return res.status(400).json({ error: "Sirkulær referanse oppdaget" });
          }
          visited.add(currentParent.parentId);
          currentParent = await storage.getCategoryById(currentParent.parentId);
        }
      }
      
      const category = await storage.updateCategory(id, updateData);
      if (!category) {
        return res.status(404).json({ error: "Kategori ikke funnet" });
      }
      res.json(category);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere kategori" });
    }
  });

  app.delete("/api/categories/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteCategory(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette kategori" });
    }
  });

  app.get("/api/articles", async (req, res) => {
    try {
      const { status, categoryId, limit } = req.query;
      if (status === 'published') {
        res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=30');
      }
      const articles = await storage.getArticles({
        status: status as string | undefined,
        categoryId: categoryId as string | undefined,
        limit: limit ? clampInt(limit as string | undefined, 100, 1, 1000) : undefined,
      });
      res.json(articles);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente artikler" });
    }
  });

  app.get("/api/articles/exists/:slug", async (req, res) => {
    try {
      const article = await storage.getArticleBySlug(req.params.slug);
      res.json({ exists: !!article });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke sjekke artikkel" });
    }
  });

  app.get("/api/categories/exists/:slug", async (req, res) => {
    try {
      const category = await storage.getCategoryBySlug(req.params.slug);
      res.json({ exists: !!category });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke sjekke kategori" });
    }
  });

  app.get("/api/articles/by-slug/:slug", async (req, res) => {
    try {
      const article = await storage.getArticleBySlug(req.params.slug);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      const updatedViews = await storage.incrementArticleViews(article.id);
      res.json({ ...article, views: updatedViews });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente artikkel" });
    }
  });

  app.get("/api/articles/by-category/:categorySlug", async (req, res) => {
    try {
      const articles = await storage.getArticlesByCategory(req.params.categorySlug);
      res.json(articles);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente artikler" });
    }
  });

  app.get("/api/articles/:id", async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      res.json(article);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente artikkel" });
    }
  });

  app.post("/api/articles", requireAdmin, async (req, res) => {
    try {
      const parsed = insertArticleSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const article = await storage.createArticle(parsed.data);
      res.status(201).json(article);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette artikkel" });
    }
  });

  app.put("/api/articles/:id", requireAdmin, async (req, res) => {
    try {
      const { expectedVersion, ...articleData } = req.body;
      const updateSchema = insertArticleSchema.partial();
      const parsed = updateSchema.safeParse(articleData);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      
      // Check if slug is being changed on a published article
      const existingArticle = await storage.getArticleById(req.params.id);
      if (existingArticle && parsed.data.slug && parsed.data.slug !== existingArticle.slug) {
        // Only create redirect if article was already published
        if (existingArticle.status === 'published' || existingArticle.publishedAt) {
          try {
            await storage.createAutoRedirect(
              `/${existingArticle.slug}`,
              `/${parsed.data.slug}`,
              existingArticle.id,
              undefined
            );
          } catch (redirectError) {
            console.log('Redirect creation skipped (may already exist):', redirectError);
          }
        }
      }
      
      let article;
      if (expectedVersion !== undefined && expectedVersion !== null) {
        const result = await storage.updateArticleWithVersionCheck(req.params.id, parsed.data, expectedVersion);
        if (result.conflict) {
          return res.json({ conflict: true, article: result.article, version: result.article?.version });
        }
        if (!result.success) {
          return res.status(404).json({ error: "Artikkel ikke funnet" });
        }
        article = result.article;
      } else {
        article = await storage.updateArticle(req.params.id, parsed.data);
        if (!article) {
          return res.status(404).json({ error: "Artikkel ikke funnet" });
        }
      }
      
      // Track featured image usage if changed
      if (parsed.data.featuredImageUrl && existingArticle && article) {
        // Remove old usage if featured image changed
        if (existingArticle.featuredImageUrl && existingArticle.featuredImageUrl !== parsed.data.featuredImageUrl) {
          const oldAssets = await storage.getMediaAssets({ search: existingArticle.featuredImageUrl, limit: 1 });
          if (oldAssets.length > 0) {
            await storage.removeMediaUsage(oldAssets[0].id, article.id, 'article');
          }
        }
        // Track new usage
        const newAssets = await storage.getMediaAssets({ search: parsed.data.featuredImageUrl, limit: 1 });
        if (newAssets.length > 0) {
          await storage.trackMediaUsage({
            mediaAssetId: newAssets[0].id,
            entityId: article.id,
            entityType: 'article',
            usageType: 'article_featured'
          });
        }
      }
      
      res.json(article);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere artikkel" });
    }
  });

  app.delete("/api/articles/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteArticle(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette artikkel" });
    }
  });

  // Bulk Operations
  app.post("/api/articles/bulk/publish", requireAdmin, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids)) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }
      
      let updated = 0;
      for (const id of ids) {
        const article = await storage.updateArticle(id, { 
          status: 'published', 
          publishedAt: new Date() 
        });
        if (article) updated++;
      }
      
      res.json({ success: true, updated });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke publisere artikler" });
    }
  });

  app.post("/api/articles/bulk/archive", requireAdmin, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids)) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }
      
      let updated = 0;
      for (const id of ids) {
        const article = await storage.updateArticle(id, { status: 'archived' });
        if (article) updated++;
      }
      
      res.json({ success: true, updated });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke arkivere artikler" });
    }
  });

  app.post("/api/articles/bulk/delete", requireAdmin, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids)) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }
      
      let deleted = 0;
      for (const id of ids) {
        await storage.deleteArticle(id);
        deleted++;
      }
      
      res.json({ success: true, deleted });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette artikler" });
    }
  });

  // Article Versions
  app.get("/api/articles/:id/versions", requireAdmin, async (req, res) => {
    try {
      const versions = await storage.getArticleVersions(req.params.id);
      res.json(versions);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente versjoner" });
    }
  });

  app.post("/api/articles/:id/versions", requireAdmin, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      const versionNumber = await storage.getLatestVersionNumber(req.params.id) + 1;
      const version = await storage.createArticleVersion({
        articleId: req.params.id,
        title: article.title,
        content: article.content,
        excerpt: article.excerpt,
        versionNumber,
      });
      res.status(201).json(version);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette versjon" });
    }
  });

  app.post("/api/articles/:id/restore/:versionId", requireAdmin, async (req, res) => {
    try {
      const version = await storage.getArticleVersionById(req.params.versionId);
      if (!version) {
        return res.status(404).json({ error: "Versjon ikke funnet" });
      }
      const article = await storage.updateArticle(req.params.id, {
        title: version.title,
        content: version.content,
        excerpt: version.excerpt,
      });
      res.json(article);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke gjenopprette versjon" });
    }
  });

  // AI Link Suggestions
  app.post("/api/ai/suggest-links", requireAdmin, async (req, res) => {
    try {
      const { content, articleId } = req.body;
      if (!content || content.length < 100) {
        return res.json({ suggestions: [] });
      }

      const articles = await storage.getArticles({ status: "published", limit: 100 });
      const otherArticles = articles.filter(a => a.id !== articleId);

      if (otherArticles.length === 0) {
        return res.json({ suggestions: [] });
      }

      const articleList = otherArticles.map(a => ({
        id: a.id,
        title: a.title,
        slug: a.slug,
        excerpt: a.excerpt || '',
        keywords: a.keywords || '',
      }));

      const anthropic = new Anthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
      });

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        messages: [
          {
            role: "user",
            content: `Analyser dette innholdet og foreslå interne lenker til relevante artikler.

INNHOLD SOM REDIGERES:
${content.slice(0, 2000)}

TILGJENGELIGE ARTIKLER:
${JSON.stringify(articleList, null, 2)}

Returner et JSON-array med maksimalt 5 forslag. Hvert forslag skal ha:
- title: Tittelen på artikkelen
- slug: Slug for lenken
- url: URL med ledende slash (f.eks. "/artikkel-slug")
- relevance: Kort forklaring på hvorfor denne lenken er relevant

Svar KUN med valid JSON, ingen annen tekst.`
          }
        ],
      });

      const textContent = response.content.find((c: { type: string }) => c.type === 'text');
      if (!textContent || textContent.type !== 'text') {
        return res.json({ suggestions: [] });
      }

      try {
        const suggestions = JSON.parse(textContent.text);
        res.json({ suggestions: Array.isArray(suggestions) ? suggestions : [] });
      } catch (parseError) {
        res.json({ suggestions: [] });
      }
    } catch (error: any) {
      console.error("Link suggestion error:", error);
      res.status(500).json({ error: "Kunne ikke generere lenkeforslag" });
    }
  });

  app.post("/api/articles/:id/publish", requireAdmin, async (req, res) => {
    try {
      const article = await storage.updateArticle(req.params.id, {
        status: "published",
        publishedAt: new Date(),
      });
      res.json(article);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke publisere artikkel" });
    }
  });

  app.post("/api/articles/:id/schedule", requireAdmin, async (req, res) => {
    try {
      const { scheduledAt } = req.body;
      const article = await storage.updateArticle(req.params.id, {
        status: "scheduled",
        scheduledAt: new Date(scheduledAt),
      });
      res.json(article);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke planlegge artikkel" });
    }
  });

  app.post("/api/ai/generate-article", requireAdmin, async (req, res) => {
    try {
      const { keyword, targetAudience, tone, length, additionalContext } = req.body;
      if (!keyword) {
        return res.status(400).json({ error: "Søkeord er påkrevd" });
      }
      const article = await generateArticle({ keyword, targetAudience, tone, length, additionalContext });
      res.json(article);
    } catch (error: any) {
      console.error("AI generation error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke generere artikkel" });
    }
  });

  app.post("/api/ai/generate-keywords", requireAdmin, async (req, res) => {
    try {
      const { topic, count } = req.body;
      if (!topic) {
        return res.status(400).json({ error: "Emne er påkrevd" });
      }
      const keywords = await generateKeywordSuggestions(topic, count || 10);
      res.json(keywords);
    } catch (error: any) {
      console.error("Keyword generation error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke generere søkeord" });
    }
  });

  app.post("/api/ai/improve-article", requireAdmin, async (req, res) => {
    try {
      const { content, instructions } = req.body;
      if (!content || !instructions) {
        return res.status(400).json({ error: "Innhold og instruksjoner er påkrevd" });
      }
      const improved = await improveArticle(content, instructions);
      res.json({ content: improved });
    } catch (error: any) {
      console.error("Article improvement error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke forbedre artikkel" });
    }
  });

  app.post("/api/ai/copilot", requireAdmin, async (req, res) => {
    try {
      const { message, context, history, articleId } = req.body;
      if (!message) {
        return res.status(400).json({ error: "Melding er påkrevd" });
      }
      const response = await copilotChat({
        message,
        context: context || { title: "", content: "", excerpt: "" },
        history: history || [],
      });

      const auditLog = await storage.createAiAuditLog({
        articleId: articleId || null,
        action: "copilot_chat",
        userMessage: message,
        aiResponse: response.response,
        suggestionType: response.suggestion?.type || null,
        suggestionPreview: response.suggestion?.preview || null,
        wasApplied: false,
        metadata: JSON.stringify({ context: { title: context?.title } }),
      });

      res.json({ ...response, auditLogId: auditLog.id });
    } catch (error: any) {
      console.error("Copilot chat error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke behandle forespørsel" });
    }
  });

  app.post("/api/ai/audit-log/:id/applied", requireAdmin, async (req, res) => {
    try {
      await storage.markAuditLogApplied(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Mark audit log applied error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/ai/audit-logs", requireAdmin, async (req, res) => {
    try {
      const articleId = req.query.articleId as string | undefined;
      const logs = await storage.getAiAuditLogs({ articleId, limit: 50 });
      res.json(logs);
    } catch (error: any) {
      console.error("Get audit logs error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ai/generate-cta/:articleId", requireAdmin, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.articleId);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      
      const cta = await generateArticleCTA(
        article.title,
        article.excerpt || "",
        article.content
      );
      
      const updated = await storage.updateArticle(req.params.articleId, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
      
      res.json(updated);
    } catch (error: any) {
      console.error("CTA generation error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke generere oppfordring" });
    }
  });

  app.get("/api/keywords", requireAdmin, async (req, res) => {
    try {
      const { used } = req.query;
      const keywords = await storage.getKeywordSuggestions({
        used: used === "true" ? true : used === "false" ? false : undefined,
      });
      res.json(keywords);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente søkeord" });
    }
  });

  app.post("/api/keywords", requireAdmin, async (req, res) => {
    try {
      const parsed = insertKeywordSuggestionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const keyword = await storage.createKeywordSuggestion(parsed.data);
      res.status(201).json(keyword);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette søkeord" });
    }
  });

  app.post("/api/keywords/:id/use", requireAdmin, async (req, res) => {
    try {
      await storage.markKeywordAsUsed(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke markere søkeord som brukt" });
    }
  });

  app.delete("/api/keywords/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteKeywordSuggestion(req.params.id);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette søkeord" });
    }
  });

  app.get("/api/stats", async (req, res) => {
    try {
      const stats = await storage.getArticleStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.post("/api/publish-scheduled", requireAdmin, async (req, res) => {
    try {
      const count = await storage.publishScheduledArticles();
      res.json({ published: count });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke publisere planlagte artikler" });
    }
  });

  // Automatic scheduled publishing - check every minute
  let isPublishingScheduled = false;
  const publishTimer = setInterval(async () => {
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

  // Daily data retention cleanup - remove tracking data older than 90 days
  let isCleanupRunning = false;
  const cleanupTimer = setInterval(async () => {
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
  }, 24 * 60 * 60 * 1000); // Run once per day

  // WooCommerce Order Integration
  app.post("/api/order/lookup", orderLimiter, async (req, res) => {
    try {
      const { phone } = req.body;
      if (!phone || typeof phone !== "string") {
        return res.status(400).json({ error: "Telefonnummer er påkrevd" });
      }
      const result = await lookupCustomerByPhone(phone);
      res.json(result);
    } catch (error) {
      console.error("Phone lookup error:", error);
      res.status(500).json({ error: "Kunne ikke slå opp telefonnummer" });
    }
  });

  app.post("/api/order/create", orderLimiter, async (req, res) => {
    try {
      const parsed = orderDataSchema.safeParse(req.body);
      
      if (!parsed.success) {
        const firstError = parsed.error.errors[0];
        return res.status(400).json({ error: firstError?.message || "Ugyldig data" });
      }

      const { utmCampaign, utmTerm, utmContent, referrer, landingPage, sessionId, visitorId, gclid, fbclid, fbc, fbp, paymentMethod, screenWidth, scrollDepth, sessionPages, sessionEntry, sessionDuration } = req.body;
      let utmSource: string | null = req.body.utmSource || null;
      let utmMedium: string | null = req.body.utmMedium || null;
      if (fbclid && !utmSource) { utmSource = 'facebook'; utmMedium = utmMedium || 'paid'; }
      if (gclid && !utmSource) { utmSource = 'google'; utmMedium = utmMedium || 'cpc'; }
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
      const clientUa = req.headers['user-agent'] || '';

      const visitorProfile = visitorId ? await storage.getVisitorProfileByVisitorId(visitorId) : null;

      const fraudResult = await runFraudCheck({
        phone: parsed.data.phone,
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        ipAddress: clientIp,
        paymentMethod: paymentMethod || 'card',
        orderValue: 17900,
        visitorId: visitorId || undefined,
        vpnSuspected: visitorProfile?.vpnSuspected || false,
      });

      const customer = await storage.upsertCustomerByPhone({
        phone: parsed.data.phone,
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        totalRevenue: 17900,
        firstUtmSource: utmSource || null,
        firstUtmMedium: utmMedium || null,
        firstUtmCampaign: utmCampaign || null,
        firstLandingPage: landingPage || null,
        firstReferrer: referrer || null,
        lastUtmSource: utmSource || null,
        lastUtmMedium: utmMedium || null,
        lastUtmCampaign: utmCampaign || null,
      });

      const addressHash = computeAddressHash(parsed.data.address, parsed.data.zipCode, parsed.data.city);
      await storage.upsertCustomerAddress({
        customerId: customer.id,
        phone: parsed.data.phone,
        addressHash,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        names: JSON.stringify([`${parsed.data.firstName} ${parsed.data.lastName}`]),
      });

      let orderStatus = 'pending';
      if (fraudResult.shouldHold) {
        orderStatus = 'fraud_held';
      }

      const orderWithUtm = {
        ...parsed.data,
        utmSource, utmMedium, utmCampaign, utmTerm, utmContent,
        referrer, landingPage, gclid, fbclid,
      };

      let wooResult: { success: boolean; orderId?: number; error?: string } = { success: false };
      if (!fraudResult.shouldHold) {
        wooResult = await createSubscriptionOrder(orderWithUtm);
        if (wooResult.success) orderStatus = 'woo_created';
      }

      const localOrder = await storage.createOrder({
        wooOrderId: wooResult.success ? wooResult.orderId?.toString() : null,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        orderValue: 17900,
        status: orderStatus,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        utmTerm: utmTerm || null,
        utmContent: utmContent || null,
        referrer: referrer || null,
        landingPage: landingPage || null,
        sessionId: sessionId || null,
        visitorId: visitorId || null,
        gclid: gclid || null,
        fbclid: fbclid || null,
        ipAddress: clientIp || null,
        userAgent: clientUa || null,
        customerId: customer.id,
        fraudScore: fraudResult.score,
        fraudFlags: fraudResult.flags.length > 0 ? JSON.stringify(fraudResult.flags) : null,
        screenWidth: screenWidth || null,
        scrollDepthOnCheckout: scrollDepth || null,
        sessionPages: sessionPages || null,
        sessionEntry: sessionEntry || null,
        sessionDuration: sessionDuration || null,
      });

      if (orderStatus === 'fraud_held') {
        try {
          const adminUser = await storage.getUserByUsername('admin');
          if (adminUser?.email) {
            await sendFraudAlert({
              id: localOrder.id,
              firstName: localOrder.firstName,
              lastName: localOrder.lastName,
              phone: localOrder.phone,
              email: localOrder.email,
              fraudScore: localOrder.fraudScore || 0,
              fraudFlags: localOrder.fraudFlags || null,
              orderValue: localOrder.orderValue || 17900,
              createdAt: localOrder.createdAt,
            }, adminUser.email);
          }
        } catch (emailErr) {
          console.error('[Email] Failed to send fraud alert:', emailErr);
        }
      }

      try {
        if (parsed.data.email) {
          const abandonedCarts = await storage.getAbandonedCartsByEmail(parsed.data.email);
          for (const cart of abandonedCarts) {
            if (!cart.recovered) {
              await storage.markCartRecovered(cart.id, localOrder.id);
            }
          }
        }
      } catch (cartErr) {
        console.error("Abandoned cart recovery error:", cartErr);
      }

      try {
        if (parsed.data.email) {
          const existingSub = await storage.getNewsletterSubscriberByEmail(parsed.data.email);
          if (!existingSub) {
            await storage.createNewsletterSubscriber({
              email: parsed.data.email,
              firstName: parsed.data.firstName || null,
              lastName: parsed.data.lastName || null,
              phone: parsed.data.phone || null,
              source: 'ordre',
              status: 'active',
            });
          } else if (existingSub.status === 'unsubscribed') {
            await storage.updateNewsletterSubscriber(existingSub.id, {
              status: 'active',
              firstName: parsed.data.firstName || existingSub.firstName,
              lastName: parsed.data.lastName || existingSub.lastName,
              phone: parsed.data.phone || existingSub.phone,
            });
          }
        }
      } catch (nlErr) {
        console.error("Auto newsletter signup error:", nlErr);
      }

      if (wooResult.success && wooResult.orderId) {
        const externalId = visitorId || undefined;
        const baseUrl = req.headers.origin || `https://${req.headers.host}`;
        await createPendingConversionFn({
          orderId: localOrder.id,
          wooOrderId: wooResult.orderId.toString(),
          eventSourceUrl: `${baseUrl}/bestill`,
          email: parsed.data.email,
          phone: parsed.data.phone,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          city: parsed.data.city,
          zipCode: parsed.data.zipCode,
          externalId,
          clientIpAddress: clientIp,
          clientUserAgent: clientUa,
          fbc: fbc || undefined,
          fbp: fbp || undefined,
          orderValue: 17900,
          currency: 'NOK',
          utmSource: utmSource || undefined, utmMedium: utmMedium || undefined, utmCampaign: utmCampaign || undefined, utmTerm: utmTerm || undefined, utmContent: utmContent || undefined,
          fraudScore: fraudResult.score,
          fraudBlocked: fraudResult.shouldHold,
        });
      }

      if (fraudResult.shouldHold) {
        console.log(`[Order] Fraud hold: order ${localOrder.id}, score=${fraudResult.score}, flags=${fraudResult.flags.join(', ')}`);
        res.json({
          success: true,
          localOrderId: localOrder.id,
          message: "Ordre mottatt! Vi behandler bestillingen din og sender bekreftelse på e-post.",
        });
      } else if (wooResult.success) {
        res.json({
          success: true,
          orderId: wooResult.orderId,
          localOrderId: localOrder.id,
          message: "Ordre opprettet! Du vil motta en bekreftelse på e-post fra royaltan.no.",
        });
      } else {
        res.status(500).json({ 
          error: wooResult.error || "Kunne ikke opprette ordre",
          localOrderId: localOrder.id,
        });
      }
    } catch (error) {
      console.error("Order creation error:", error);
      res.status(500).json({ error: "Kunne ikke opprette ordre. Prøv igjen senere." });
    }
  });

  // Orders - Get all (admin only)
  app.get("/api/orders", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 1000);
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      const orderList = await storage.getOrders({ limit, startDate });
      res.json(orderList);
    } catch (error) {
      console.error("Orders fetch error:", error);
      res.status(500).json({ error: "Could not fetch orders" });
    }
  });

  // Orders - Get single order (admin only)
  app.get("/api/orders/:id", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }
      res.json(order);
    } catch (error) {
      console.error("Order fetch error:", error);
      res.status(500).json({ error: "Could not fetch order" });
    }
  });

  // Abandoned Cart: save partial form data
  app.post("/api/abandoned-cart", publicLimiter, async (req, res) => {
    try {
      const parsed = abandonedCartSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { firstName, lastName, email, phone, address, zipCode, city, visitorId, sessionId } = parsed.data;

      if (email) {
        const existing = await storage.getAbandonedCartsByEmail(email);
        const active = existing.find(c => !c.recovered && c.expiresAt > new Date());
        if (active) {
          return res.json({ success: true, id: active.id, existing: true });
        }
      }

      const crypto = await import('crypto');
      const recoveryToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

      const cart = await storage.createAbandonedCart({
        visitorId: visitorId || null,
        sessionId: sessionId || null,
        firstName: firstName || null,
        lastName: lastName || null,
        email: email || null,
        phone: phone || null,
        address: address || null,
        zipCode: zipCode || null,
        city: city || null,
        recoveryToken,
        expiresAt,
      });

      res.json({ success: true, id: cart.id });
    } catch (error) {
      console.error('[AbandonedCart] Error:', error);
      res.status(500).json({ error: "Kunne ikke lagre handlekurv" });
    }
  });

  // Abandoned Cart: recover by token
  app.get("/api/abandoned-cart/recover/:token", publicLimiter, async (req, res) => {
    try {
      const token = req.params.token;
      if (!/^[a-f0-9]{64}$/.test(token)) {
        return res.status(400).json({ error: "Ugyldig token" });
      }
      const cart = await storage.getAbandonedCartByToken(token);
      if (!cart || cart.recovered || cart.expiresAt < new Date()) {
        return res.status(404).json({ error: "Ugyldig eller utløpt lenke" });
      }
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.json({
        firstName: cart.firstName,
        lastName: cart.lastName,
        email: cart.email,
        phone: cart.phone,
        address: cart.address,
        zipCode: cart.zipCode,
        city: cart.city,
      });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente handlekurv" });
    }
  });

  // Admin: abandoned cart stats
  app.get("/api/admin/abandoned-carts/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAbandonedCartStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  // Analytics - Track page views (public, no auth required)
  app.post("/api/analytics/pageview", trackingLimiter, async (req, res) => {
    try {
      const parsed = pageviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { url, title, referrer, visitorId, sessionId, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, gclid, fbclid, device, browser } = parsed.data;

      let session = sessionId ? await storage.getSession(sessionId) : undefined;
      if (!session) {
        session = await storage.createSession({
          visitorId,
          referrer: referrer || null,
          utmSource: utmSource || null,
          utmMedium: utmMedium || null,
          utmCampaign: utmCampaign || null,
          utmContent: utmContent || null,
          utmTerm: utmTerm || null,
          landingPage: url,
          device: device || null,
          browser: browser || null,
        });
      } else {
        if (!session.utmSource && utmSource) {
          await storage.updateSessionAttribution(session.id, {
            utmSource, utmMedium, utmCampaign, utmContent, utmTerm,
          });
        }
        await storage.updateSessionLastSeen(session.id);
      }

      // Upsert visitor profile with enriched data
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
      const enrichedFields = {
        language: parsed.data.language, languages: parsed.data.languages,
        timezone: parsed.data.timezone, os: parsed.data.os,
        platform: parsed.data.platform,
        screenWidth: parsed.data.screenWidth, screenHeight: parsed.data.screenHeight,
        screenColorDepth: parsed.data.screenColorDepth,
        viewportWidth: parsed.data.viewportWidth, viewportHeight: parsed.data.viewportHeight,
        devicePixelRatio: parsed.data.devicePixelRatio ? String(parsed.data.devicePixelRatio) : null,
        connectionType: parsed.data.connectionType,
        connectionDownlink: parsed.data.connectionDownlink ? String(parsed.data.connectionDownlink) : null,
        connectionRtt: parsed.data.connectionRtt,
        cpuCores: parsed.data.cpuCores, deviceMemory: parsed.data.deviceMemory ? String(parsed.data.deviceMemory) : null,
        touchSupport: parsed.data.touchSupport, maxTouchPoints: parsed.data.maxTouchPoints,
        cookiesEnabled: parsed.data.cookiesEnabled, doNotTrack: parsed.data.doNotTrack,
        gpuVendor: parsed.data.gpuVendor, gpuRenderer: parsed.data.gpuRenderer,
        adBlocker: parsed.data.adBlocker,
        visitCount: parsed.data.visitCount, pluginCount: parsed.data.pluginCount,
        ipAddress: clientIp,
        userAgent: req.headers['user-agent'] || null,
      };

      // Server-side IP geolocation
      if (clientIp) {
        try {
          const geo = geoip.lookup(clientIp);
          if (geo) {
            (enrichedFields as Record<string, unknown>).ipCity = geo.city || null;
            (enrichedFields as Record<string, unknown>).ipRegion = geo.region || null;
            (enrichedFields as Record<string, unknown>).ipCountry = geo.country || null;
            (enrichedFields as Record<string, unknown>).ipTimezone = geo.timezone || null;
            (enrichedFields as Record<string, unknown>).ipLat = geo.ll ? String(geo.ll[0]) : null;
            (enrichedFields as Record<string, unknown>).ipLon = geo.ll ? String(geo.ll[1]) : null;
          }
        } catch {}
      }

      // VPN detection: compare browser timezone with IP timezone
      const browserTz = parsed.data.timezone;
      const ipTz = (enrichedFields as Record<string, unknown>).ipTimezone as string | null;
      const ipCountry = (enrichedFields as Record<string, unknown>).ipCountry as string | null;
      let vpnSuspected = false;
      let vpnReason: string | null = null;

      if (browserTz && ipTz && browserTz !== ipTz) {
        vpnSuspected = true;
        vpnReason = `Tidssone-mismatch: nettleser=${browserTz}, IP=${ipTz}`;
      }

      if (ipCountry && ipCountry !== 'NO' && browserTz && browserTz.includes('Europe/Oslo')) {
        vpnSuspected = true;
        const countryMsg = `IP-land=${ipCountry} men nettleser-tidssone=${browserTz}`;
        vpnReason = vpnReason ? `${vpnReason}; ${countryMsg}` : countryMsg;
      }

      (enrichedFields as Record<string, unknown>).vpnSuspected = vpnSuspected;
      (enrichedFields as Record<string, unknown>).vpnReason = vpnReason;

      // Server-side UA parsing
      const rawUA = req.headers['user-agent'] || '';
      if (rawUA) {
        try {
          const uaParser = new UAParser(rawUA);
          const uaBrowser = uaParser.getBrowser();
          const uaOS = uaParser.getOS();
          const uaDevice = uaParser.getDevice();
          (enrichedFields as Record<string, unknown>).browserName = uaBrowser.name || null;
          (enrichedFields as Record<string, unknown>).browserVersion = uaBrowser.version || null;
          (enrichedFields as Record<string, unknown>).osVersion = uaOS.version || null;
          if (!enrichedFields.os && uaOS.name) {
            (enrichedFields as Record<string, unknown>).os = uaOS.name;
          }
          (enrichedFields as Record<string, unknown>).deviceBrand = uaDevice.vendor || null;
          (enrichedFields as Record<string, unknown>).deviceModel = uaDevice.model || null;
        } catch {}
      }
      const hasEnrichedData = Object.values(enrichedFields).some(v => v !== undefined && v !== null);
      if (hasEnrichedData) {
        try {
          await storage.upsertVisitorProfile(visitorId, enrichedFields);
        } catch (e) {
          console.error("Visitor profile upsert error:", e);
        }
      }

      const pageView = await storage.createPageView({
        sessionId: session.id,
        visitorId,
        url,
        title: title || null,
        referrer: referrer || null,
      });

      res.json({ success: true, sessionId: session.id, pageViewId: pageView.id });
    } catch (error) {
      console.error("Analytics pageview error:", error);
      res.status(500).json({ error: "Could not track page view" });
    }
  });

  // Analytics - Track conversions (public, no auth required)
  app.post("/api/analytics/conversion", trackingLimiter, async (req, res) => {
    try {
      const parsed = conversionSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { sessionId, visitorId, orderId, value, utmSource, utmMedium, utmCampaign, landingPage } = parsed.data;

      const conversion = await storage.createConversion({
        sessionId: sessionId || null,
        visitorId,
        orderId: orderId || null,
        value: value || null,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        landingPage: landingPage || null,
      });

      res.json({ success: true, conversionId: conversion.id });
    } catch (error) {
      console.error("Analytics conversion error:", error);
      res.status(500).json({ error: "Could not track conversion" });
    }
  });

  // Facebook Conversions API tracking
  app.post("/api/fb/track", trackingLimiter, async (req, res) => {
    try {
      const parsed = fbTrackSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid event data" });
      const { eventName, eventId, url, email, phone, firstName, lastName, city, zipCode, gender, value, orderId, subscriptionId, fbc, fbp } = parsed.data;

      const fbVisitorId = req.body.visitorId as string | undefined;
      if (fbVisitorId) {
        const fbVisitorProfile = await storage.getVisitorProfileByVisitorId(fbVisitorId);
        if (fbVisitorProfile?.adBlocker) {
          console.log(`[Facebook] Server-side only event for ad-blocked visitor: ${eventName}`);
        }
      }

      const clientIp = req.headers['x-forwarded-for']?.toString().split(',')[0] || req.socket.remoteAddress || '';
      const userAgent = req.headers['user-agent'] || '';
      const eventUrl = url || req.headers.referer || 'https://betakaroten.plus';

      const userData = {
        email,
        phone,
        firstName,
        lastName,
        city,
        zipCode,
        gender,
        country: 'no',
        clientIpAddress: clientIp,
        clientUserAgent: userAgent,
        fbc,
        fbp,
        subscriptionId,
      };

      let result;
      const id = eventId || generateEventId();

      switch (eventName) {
        case 'PageView':
          result = await trackPageView(eventUrl, userData, id);
          break;
        case 'ViewContent':
          result = await trackViewContent(eventUrl, userData, req.body.contentName, id);
          break;
        case 'InitiateCheckout':
          result = await trackInitiateCheckout(eventUrl, userData, value, id);
          break;
        case 'AddPaymentInfo':
          result = await trackAddPaymentInfo(eventUrl, userData, id);
          break;
        case 'Subscribe':
          result = await trackSubscribe(eventUrl, userData, value || 0, subscriptionId, id);
          break;
        case 'Purchase':
          result = await trackPurchase(eventUrl, userData, value || 0, orderId || '', id);
          break;
        case 'Lead':
          result = await trackLead(eventUrl, userData, id);
          break;
        default:
          return res.status(400).json({ error: `Unknown event: ${eventName}` });
      }

      res.json({ success: result.success, eventId: result.eventId });
    } catch (error) {
      console.error("Facebook tracking error:", error);
      res.status(500).json({ error: "Could not track event" });
    }
  });

  // Analytics - Get overview (admin only)
  app.get("/api/analytics/overview", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const overview = await storage.getAnalyticsOverview(days);
      res.json(overview);
    } catch (error) {
      console.error("Analytics overview error:", error);
      res.status(500).json({ error: "Could not get analytics overview" });
    }
  });

  // Analytics - Get page views (admin only)
  app.get("/api/analytics/pageviews", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 1000);
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      const pageViews = await storage.getPageViews({ startDate, limit });
      res.json(pageViews);
    } catch (error) {
      console.error("Analytics pageviews error:", error);
      res.status(500).json({ error: "Could not get page views" });
    }
  });

  // Analytics - Get conversions (admin only)
  app.get("/api/analytics/conversions", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      const conversionsList = await storage.getConversions({ startDate });
      res.json(conversionsList);
    } catch (error) {
      console.error("Analytics conversions error:", error);
      res.status(500).json({ error: "Could not get conversions" });
    }
  });

  // Page SEO - Get all (admin only)
  app.get("/api/seo", requireAdmin, async (req, res) => {
    try {
      const allSeo = await storage.getAllPageSeo();
      res.json(allSeo);
    } catch (error) {
      console.error("SEO fetch error:", error);
      res.status(500).json({ error: "Could not get SEO data" });
    }
  });

  // Page SEO - Upsert (admin only)
  app.post("/api/seo", requireAdmin, async (req, res) => {
    try {
      const seo = await storage.upsertPageSeo(req.body);
      res.json(seo);
    } catch (error) {
      console.error("SEO upsert error:", error);
      res.status(500).json({ error: "Could not save SEO data" });
    }
  });

  app.get("/api/page-content/:path", async (req, res) => {
    try {
      const pagePath = "/" + req.params.path;
      const seo = await storage.getPageSeo(pagePath);
      if (!seo) {
        return res.json({ content: null, title: null });
      }
      res.json({ content: seo.content, title: seo.title });
    } catch (error) {
      res.status(500).json({ error: "Could not get page content" });
    }
  });

  app.get("/api/page-content", async (req, res) => {
    try {
      const pagePath = "/";
      const seo = await storage.getPageSeo(pagePath);
      if (!seo) {
        return res.json({ content: null, title: null });
      }
      res.json({ content: seo.content, title: seo.title });
    } catch (error) {
      res.status(500).json({ error: "Could not get page content" });
    }
  });

  // Funnel Events - Track funnel step (public)
  app.post("/api/analytics/funnel", trackingLimiter, async (req, res) => {
    try {
      const parsed = funnelSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { step, visitorId, sessionId, page, utmSource, utmMedium, utmCampaign } = parsed.data;
      const event = await storage.createFunnelEvent({
        step,
        visitorId,
        sessionId: sessionId || null,
        page: page || null,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
      });
      res.json({ success: true, eventId: event.id });
    } catch (error) {
      console.error("Funnel tracking error:", error);
      res.status(500).json({ error: "Could not track funnel event" });
    }
  });

  app.post("/api/analytics/duration", trackingLimiter, async (req, res) => {
    try {
      const { url, duration, visitorId, sessionId } = req.body;
      if (!url || typeof duration !== 'number' || duration < 1 || duration > 1800) {
        return res.status(400).json({ error: "Invalid data" });
      }
      await storage.updatePageViewDuration(url, visitorId || null, sessionId || null, duration);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Could not update duration" });
    }
  });

  // Funnel Stats (admin only)
  app.get("/api/analytics/funnel", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const stats = await storage.getFunnelStats(days);
      res.json(stats);
    } catch (error) {
      console.error("Funnel stats error:", error);
      res.status(500).json({ error: "Could not get funnel stats" });
    }
  });

  // Export endpoints (admin only)
  app.get("/api/admin/export/orders-csv", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const csv = await generateOrdersCSV(days);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-ordrer-${new Date().toISOString().split('T')[0]}.csv"`);
      res.send('\ufeff' + csv);
    } catch (error) {
      res.status(500).json({ error: "Eksport feilet" });
    }
  });

  app.get("/api/admin/export/analytics-csv", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const csv = await generateAnalyticsCSV(days);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-analyse-${new Date().toISOString().split('T')[0]}.csv"`);
      res.send('\ufeff' + csv);
    } catch (error) {
      res.status(500).json({ error: "Eksport feilet" });
    }
  });

  app.get("/api/admin/export/dashboard-pdf", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const html = await generateDashboardHTML(days);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="royal-tan-rapport-${new Date().toISOString().split('T')[0]}.html"`);
      res.send(html);
    } catch (error) {
      res.status(500).json({ error: "Rapport feilet" });
    }
  });

  // Order Stats (admin only)
  app.get("/api/orders/stats", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const stats = await storage.getOrderStats(days);
      res.json(stats);
    } catch (error) {
      console.error("Order stats error:", error);
      res.status(500).json({ error: "Could not get order stats" });
    }
  });

  // Daily Trends (admin only)
  app.get("/api/analytics/daily-trends", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pvByDate = await db
        .select({
          date: sql<string>`DATE(${pageViews.createdAt})`,
          count: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate))
        .groupBy(sql`DATE(${pageViews.createdAt})`)
        .orderBy(sql`DATE(${pageViews.createdAt})`);

      const sessByDate = await db
        .select({
          date: sql<string>`DATE(${sessions.firstSeen})`,
          count: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`DATE(${sessions.firstSeen})`)
        .orderBy(sql`DATE(${sessions.firstSeen})`);

      const convByDate = await db
        .select({
          date: sql<string>`DATE(${conversions.createdAt})`,
          count: count(),
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`DATE(${conversions.createdAt})`)
        .orderBy(sql`DATE(${conversions.createdAt})`);

      const dateMap = new Map<string, { date: string; pageViews: number; sessions: number; conversions: number }>();

      for (const row of pvByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
        dateMap.get(d)!.pageViews = Number(row.count);
      }
      for (const row of sessByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
        dateMap.get(d)!.sessions = Number(row.count);
      }
      for (const row of convByDate) {
        const d = String(row.date);
        if (!dateMap.has(d)) dateMap.set(d, { date: d, pageViews: 0, sessions: 0, conversions: 0 });
        dateMap.get(d)!.conversions = Number(row.count);
      }

      const result = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      res.json(result);
    } catch (error) {
      console.error("Daily trends error:", error);
      res.status(500).json({ error: "Kunne ikke hente daglige trender" });
    }
  });

  // Pages by Conversion Rate (admin only)
  app.get("/api/analytics/pages-by-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pagesData = await db
        .select({
          url: pageViews.url,
          views: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate))
        .groupBy(pageViews.url)
        .orderBy(desc(count()));

      const conversionsByVisitor = await db
        .select({
          visitorId: conversions.visitorId,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate));

      const convertedVisitors = new Set(conversionsByVisitor.map(c => c.visitorId));

      const pageViewsWithVisitors = await db
        .select({
          url: pageViews.url,
          visitorId: pageViews.visitorId,
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate));

      const pageConversions = new Map<string, Set<string>>();
      for (const pv of pageViewsWithVisitors) {
        if (convertedVisitors.has(pv.visitorId)) {
          if (!pageConversions.has(pv.url)) pageConversions.set(pv.url, new Set());
          pageConversions.get(pv.url)!.add(pv.visitorId);
        }
      }

      const result = pagesData.map(p => {
        const convCount = pageConversions.get(p.url)?.size || 0;
        const views = Number(p.views);
        return {
          url: p.url,
          views,
          conversions: convCount,
          conversionRate: views > 0 ? Math.round((convCount / views) * 10000) / 100 : 0,
        };
      }).sort((a, b) => b.conversionRate - a.conversionRate);

      res.json(result);
    } catch (error) {
      console.error("Pages by conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente sider etter konvertering" });
    }
  });

  // Sources by Conversion Rate (admin only)
  app.get("/api/analytics/sources-by-conversion", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const sourcesData = await db
        .select({
          source: sql<string>`COALESCE(${sessions.utmSource}, 'direct')`,
          sessionCount: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(${sessions.utmSource}, 'direct')`)
        .orderBy(desc(count()));

      const conversionData = await db
        .select({
          source: sql<string>`COALESCE(${conversions.utmSource}, 'direct')`,
          conversionCount: count(),
          revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`COALESCE(${conversions.utmSource}, 'direct')`);

      const convMap = new Map(conversionData.map(c => [c.source, { count: Number(c.conversionCount), revenue: Number(c.revenue) }]));

      const result = sourcesData.map(s => {
        const conv = convMap.get(s.source) || { count: 0, revenue: 0 };
        const sessCount = Number(s.sessionCount);
        return {
          source: s.source,
          sessions: sessCount,
          conversions: conv.count,
          conversionRate: sessCount > 0 ? Math.round((conv.count / sessCount) * 10000) / 100 : 0,
          revenue: conv.revenue,
        };
      }).sort((a, b) => b.conversionRate - a.conversionRate);

      res.json(result);
    } catch (error) {
      console.error("Sources by conversion error:", error);
      res.status(500).json({ error: "Kunne ikke hente kilder etter konvertering" });
    }
  });

  app.get("/api/analytics/purchase-journeys", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const purchaseConversions = await db
        .select({
          sessionId: conversions.sessionId,
          visitorId: conversions.visitorId,
          value: conversions.value,
          conversionTime: conversions.createdAt,
        })
        .from(conversions)
        .where(and(
          gte(conversions.createdAt, startDate),
          sql`${conversions.value} > 0`
        ));

      const journeys: Array<{
        visitorId: string;
        sessionId: string | null;
        value: number;
        pages: string[];
        pageCount: number;
        source: string;
        landingPage: string;
        timeToConvert: number | null;
        lastPageBeforeCheckout: string | null;
      }> = [];

      for (const conv of purchaseConversions) {
        const vid = conv.visitorId;
        if (!vid) continue;

        const pvs = await db
          .select({ url: pageViews.url, createdAt: pageViews.createdAt })
          .from(pageViews)
          .where(and(
            eq(pageViews.visitorId, vid),
            sql`${pageViews.createdAt} <= ${conv.conversionTime}`
          ))
          .orderBy(pageViews.createdAt);

        const sess = conv.sessionId ? await db
          .select({ utmSource: sessions.utmSource, referrer: sessions.referrer, landingPage: sessions.landingPage, firstSeen: sessions.firstSeen })
          .from(sessions)
          .where(eq(sessions.id, conv.sessionId))
          .limit(1) : [];

        const session = sess[0];
        const pages = pvs.map(p => p.url);
        const dedupedPages = pages.filter((p, i) => i === 0 || p !== pages[i - 1]);

        const checkoutIdx = dedupedPages.lastIndexOf("/bestill");
        const lastBeforeCheckout = checkoutIdx > 0 ? dedupedPages[checkoutIdx - 1] : null;

        let timeToConvert: number | null = null;
        if (session?.firstSeen && conv.conversionTime) {
          timeToConvert = Math.round((new Date(conv.conversionTime).getTime() - new Date(session.firstSeen).getTime()) / 1000);
        }

        journeys.push({
          visitorId: vid,
          sessionId: conv.sessionId,
          value: Number(conv.value) || 0,
          pages: dedupedPages,
          pageCount: dedupedPages.length,
          source: session?.utmSource || (session?.referrer ? "referral" : "direct"),
          landingPage: session?.landingPage || dedupedPages[0] || "/",
          timeToConvert,
          lastPageBeforeCheckout: lastBeforeCheckout,
        });
      }

      const allPagesBeforeCheckout = journeys
        .map(j => j.lastPageBeforeCheckout)
        .filter(Boolean) as string[];
      const persuasionPages = allPagesBeforeCheckout.reduce((acc, p) => {
        acc[p] = (acc[p] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

      const avgPagesBeforePurchase = journeys.length > 0
        ? Math.round((journeys.reduce((s, j) => s + j.pageCount, 0) / journeys.length) * 10) / 10
        : 0;

      const avgTimeToConvert = journeys.filter(j => j.timeToConvert !== null).length > 0
        ? Math.round(journeys.filter(j => j.timeToConvert !== null).reduce((s, j) => s + (j.timeToConvert || 0), 0) / journeys.filter(j => j.timeToConvert !== null).length)
        : null;

      res.json({
        journeys,
        summary: {
          totalPurchases: journeys.length,
          avgPagesBeforePurchase,
          avgTimeToConvert,
          persuasionPages: Object.entries(persuasionPages)
            .sort((a, b) => b[1] - a[1])
            .map(([page, count]) => ({ page, count })),
        },
      });
    } catch (error) {
      console.error("Purchase journeys error:", error);
      res.status(500).json({ error: "Kunne ikke hente kjøpsbaner" });
    }
  });

  app.get("/api/analytics/page-performance", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const pagesData = await db
        .select({
          url: pageViews.url,
          totalViews: count(),
          uniqueSessions: sql<number>`COUNT(DISTINCT ${pageViews.sessionId})`,
          uniqueVisitors: sql<number>`COUNT(DISTINCT ${pageViews.visitorId})`,
          avgDuration: sql<number>`COALESCE(AVG(NULLIF(${pageViews.duration}, 0)), 0)`,
        })
        .from(pageViews)
        .where(and(
          gte(pageViews.createdAt, startDate),
          sql`${pageViews.url} NOT LIKE '/admin%'`
        ))
        .groupBy(pageViews.url)
        .orderBy(desc(count()));

      const sessionPageCounts = await db
        .select({
          sessionId: pageViews.sessionId,
          pageCount: count(),
        })
        .from(pageViews)
        .where(gte(pageViews.createdAt, startDate))
        .groupBy(pageViews.sessionId);

      const bounceSessions = new Set(
        sessionPageCounts.filter(s => Number(s.pageCount) === 1).map(s => s.sessionId)
      );
      const totalSessions = sessionPageCounts.length;
      const bounceRate = totalSessions > 0
        ? Math.round((bounceSessions.size / totalSessions) * 10000) / 100
        : 0;

      const avgPagesPerSession = totalSessions > 0
        ? Math.round((sessionPageCounts.reduce((s, c) => s + Number(c.pageCount), 0) / totalSessions) * 10) / 10
        : 0;

      const exitToCheckout = await db
        .select({
          url: sql<string>`pv1.url`,
          exitCount: count(),
        })
        .from(sql`page_views pv1`)
        .where(sql`pv1.created_at >= ${startDate}
          AND EXISTS (
            SELECT 1 FROM page_views pv2
            WHERE pv2.session_id = pv1.session_id
            AND pv2.url = '/bestill'
            AND pv2.created_at > pv1.created_at
            AND NOT EXISTS (
              SELECT 1 FROM page_views pv3
              WHERE pv3.session_id = pv1.session_id
              AND pv3.created_at > pv1.created_at
              AND pv3.created_at < pv2.created_at
              AND pv3.url != pv1.url
            )
          )
          AND pv1.url != '/bestill'
          AND pv1.url NOT LIKE '/admin%'`)
        .groupBy(sql`pv1.url`)
        .orderBy(desc(count()));

      res.json({
        pages: pagesData.map(p => ({
          url: p.url,
          totalViews: Number(p.totalViews),
          uniqueSessions: Number(p.uniqueSessions),
          uniqueVisitors: Number(p.uniqueVisitors),
          avgDuration: Math.round(Number(p.avgDuration)),
        })),
        siteMetrics: {
          bounceRate,
          avgPagesPerSession,
          totalSessions,
        },
        exitToCheckout: exitToCheckout.map(e => ({
          page: String(e.url),
          count: Number(e.exitCount),
        })),
      });
    } catch (error) {
      console.error("Page performance error:", error);
      res.status(500).json({ error: "Kunne ikke hente sideytelse" });
    }
  });

  app.get("/api/analytics/source-attribution", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const sourceSessionData = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${sessions.utmSource}, ''), 
            CASE WHEN ${sessions.referrer} IS NOT NULL AND ${sessions.referrer} != '' THEN 'referral' ELSE 'direct' END)`,
          medium: sql<string>`COALESCE(NULLIF(${sessions.utmMedium}, ''), 'none')`,
          sessionCount: count(),
          uniqueVisitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})`,
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(
          sql`COALESCE(NULLIF(${sessions.utmSource}, ''), 
            CASE WHEN ${sessions.referrer} IS NOT NULL AND ${sessions.referrer} != '' THEN 'referral' ELSE 'direct' END)`,
          sql`COALESCE(NULLIF(${sessions.utmMedium}, ''), 'none')`
        )
        .orderBy(desc(count()));

      const ordersBySource = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(o.utm_source, ''), 
            CASE WHEN o.referrer IS NOT NULL AND o.referrer != '' THEN 'referral' ELSE 'direct' END)`,
          orderCount: count(),
          totalRevenue: sql<number>`COALESCE(SUM(o.order_value), 0)`,
          avgOrderValue: sql<number>`COALESCE(AVG(o.order_value), 0)`,
        })
        .from(sql`orders o`)
        .where(sql`o.created_at >= ${startDate}`)
        .groupBy(sql`COALESCE(NULLIF(o.utm_source, ''), 
            CASE WHEN o.referrer IS NOT NULL AND o.referrer != '' THEN 'referral' ELSE 'direct' END)`);

      const conversionsBySource = await db
        .select({
          source: sql<string>`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`,
          convCount: count(),
          revenue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`,
        })
        .from(conversions)
        .where(gte(conversions.createdAt, startDate))
        .groupBy(sql`COALESCE(NULLIF(${conversions.utmSource}, ''), 'direct')`);

      const orderMap = new Map(ordersBySource.map(o => [String(o.source), {
        orders: Number(o.orderCount),
        revenue: Number(o.totalRevenue),
        avgOrderValue: Math.round(Number(o.avgOrderValue)),
      }]));

      const convMap = new Map(conversionsBySource.map(c => [String(c.source), {
        conversions: Number(c.convCount),
        convRevenue: Number(c.revenue),
      }]));

      const deviceBreakdown = await db
        .select({
          device: sql<string>`COALESCE(NULLIF(${sessions.device}, ''), 'unknown')`,
          sessionCount: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(NULLIF(${sessions.device}, ''), 'unknown')`)
        .orderBy(desc(count()));

      const browserBreakdown = await db
        .select({
          browser: sql<string>`COALESCE(NULLIF(${sessions.browser}, ''), 'unknown')`,
          sessionCount: count(),
        })
        .from(sessions)
        .where(gte(sessions.firstSeen, startDate))
        .groupBy(sql`COALESCE(NULLIF(${sessions.browser}, ''), 'unknown')`)
        .orderBy(desc(count()));

      const result = sourceSessionData.map(s => {
        const src = String(s.source);
        const ord = orderMap.get(src) || { orders: 0, revenue: 0, avgOrderValue: 0 };
        const conv = convMap.get(src) || { conversions: 0, convRevenue: 0 };
        const sessCount = Number(s.sessionCount);
        return {
          source: src,
          medium: String(s.medium),
          sessions: sessCount,
          uniqueVisitors: Number(s.uniqueVisitors),
          conversions: conv.conversions,
          conversionRate: sessCount > 0 ? Math.round((conv.conversions / sessCount) * 10000) / 100 : 0,
          orders: ord.orders,
          revenue: ord.revenue,
          avgOrderValue: ord.avgOrderValue,
        };
      });

      res.json({
        sources: result,
        deviceBreakdown: deviceBreakdown.map(d => ({ device: String(d.device), sessions: Number(d.sessionCount) })),
        browserBreakdown: browserBreakdown.map(b => ({ browser: String(b.browser), sessions: Number(b.sessionCount) })),
      });
    } catch (error) {
      console.error("Source attribution error:", error);
      res.status(500).json({ error: "Kunne ikke hente kildeattribusjon" });
    }
  });

  // Customer Journey for an Order (admin only)
  app.get("/api/orders/:id/journey", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) {
        return res.status(404).json({ error: "Ordre ikke funnet" });
      }

      let customerPageViews: any[] = [];
      let customerFunnelEvents: any[] = [];
      let session = null;
      let timeToConvert: number | null = null;

      if (order.visitorId) {
        customerPageViews = await db
          .select()
          .from(pageViews)
          .where(eq(pageViews.visitorId, order.visitorId))
          .orderBy(pageViews.createdAt);

        customerFunnelEvents = await db
          .select()
          .from(funnelEvents)
          .where(eq(funnelEvents.visitorId, order.visitorId))
          .orderBy(funnelEvents.createdAt);

        if (order.sessionId) {
          session = await storage.getSession(order.sessionId);
        } else {
          session = await storage.getSessionByVisitorId(order.visitorId);
        }

        if (customerPageViews.length > 0) {
          const firstPageView = customerPageViews[0];
          timeToConvert = order.createdAt.getTime() - firstPageView.createdAt.getTime();
        }
      }

      res.json({
        order,
        pageViews: customerPageViews,
        funnelEvents: customerFunnelEvents,
        session: session || null,
        timeToConvert,
      });
    } catch (error) {
      console.error("Customer journey error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundereise" });
    }
  });

  // === E-Commerce Intelligence API Routes ===

  // Customers
  app.get("/api/admin/customers", requireAdmin, async (req, res) => {
    try {
      const { search, rfmSegment, minFraudScore, limit } = req.query;
      const customers = await storage.getCustomers({
        search: search as string,
        rfmSegment: rfmSegment as string,
        minFraudScore: minFraudScore ? parseInt(minFraudScore as string) : undefined,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json(customers);
    } catch (error) {
      console.error("Get customers error:", error);
      res.status(500).json({ error: "Kunne ikke hente kunder" });
    }
  });

  app.get("/api/admin/customers/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getCustomerStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kundestatistikk" });
    }
  });

  app.get("/api/admin/customers/:id", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const addresses = await storage.getCustomerAddresses(customer.id);
      const customerOrders = await storage.getOrdersByCustomerId(customer.id);
      res.json({ customer, addresses, orders: customerOrders });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kunde" });
    }
  });

  app.put("/api/admin/customers/:id/block", requireAdmin, async (req, res) => {
    try {
      const { isBlocked } = req.body;
      const updated = await storage.updateCustomer(req.params.id, { isBlocked: !!isBlocked });
      if (!updated) return res.status(404).json({ error: "Kunde ikke funnet" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere kunde" });
    }
  });

  // Fraud
  app.get("/api/admin/fraud/profiles", requireAdmin, async (req, res) => {
    try {
      const { isActive, limit } = req.query;
      const profiles = await storage.getFraudProfiles({
        isActive: isActive !== undefined ? isActive === 'true' : true,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json(profiles);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente svindelprofiler" });
    }
  });

  app.get("/api/admin/fraud/high-risk-orders", requireAdmin, async (req, res) => {
    try {
      const minScore = parseInt(req.query.minScore as string) || 31;
      const highRisk = await storage.getHighRiskOrders(minScore);
      res.json(highRisk);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente høyrisiko-ordrer" });
    }
  });

  app.post("/api/admin/fraud/review/:orderId", requireAdmin, async (req, res) => {
    try {
      const { action } = req.body;
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });

      if (action === 'approve') {
        await storage.updateOrderStatus(order.id, 'woo_created');
        if (order.phone) {
          const orderWithUtm = {
            firstName: order.firstName,
            lastName: order.lastName,
            address: order.address || '',
            zipCode: order.zipCode || '',
            city: order.city || '',
            email: order.email,
            phone: order.phone,
          };
          const wooResult = await createSubscriptionOrder(orderWithUtm);
          if (wooResult.success && wooResult.orderId) {
            await storage.updateOrderWooStatus(order.id, 'processing');
            const baseUrl = `https://${req.headers.host}`;
            await createPendingConversionFn({
              orderId: order.id,
              wooOrderId: wooResult.orderId.toString(),
              eventSourceUrl: `${baseUrl}/bestill`,
              email: order.email,
              phone: order.phone,
              firstName: order.firstName,
              lastName: order.lastName,
              city: order.city || undefined,
              zipCode: order.zipCode || undefined,
              clientIpAddress: order.ipAddress || undefined,
              clientUserAgent: order.userAgent || undefined,
              orderValue: order.orderValue || 17900,
              fraudScore: order.fraudScore || 0,
              fraudBlocked: false,
            });
          }
        }
        res.json({ success: true, action: 'approved' });
      } else if (action === 'reject') {
        await storage.updateOrderStatus(order.id, 'cancelled');
        const pending = await storage.getPendingConversionByOrderId(order.id);
        if (pending) {
          await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: 'Fraud review rejected' });
        }
        if (order.phone) {
          await recordFraudSignal(
            order.phone,
            order.email,
            order.ipAddress || undefined,
            order.address && order.zipCode && order.city
              ? computeAddressHash(order.address, order.zipCode, order.city) : '',
            'admin_rejected',
            'high',
            'admin_review',
            order.wooOrderId || undefined,
            `Admin rejected order ${order.id}`,
          );
        }
        res.json({ success: true, action: 'rejected' });
      } else {
        res.status(400).json({ error: "Ugyldig handling" });
      }
    } catch (error) {
      console.error("Fraud review error:", error);
      res.status(500).json({ error: "Kunne ikke behandle svindelgjennomgang" });
    }
  });

  app.post("/api/admin/fraud/deactivate/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deactivateFraudProfile(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke deaktivere profil" });
    }
  });

  // Badge counts for admin sidebar
  app.get("/api/admin/badge-counts", requireAdmin, async (req, res) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const [orderCount] = await db.select({ count: count() }).from(orders).where(
        and(eq(orders.status, 'pending'), gte(orders.createdAt, today))
      );
      const [fraudCount] = await db.select({ count: count() }).from(orders).where(
        eq(orders.status, 'fraud_held')
      );
      const [customerCount] = await db.select({ count: count() }).from(orders).where(
        gte(orders.createdAt, today)
      );

      res.json({
        orders: orderCount?.count || 0,
        fraud: fraudCount?.count || 0,
        customers: customerCount?.count || 0,
      });
    } catch (error) {
      console.error("Badge counts error:", error);
      res.json({ orders: 0, fraud: 0, customers: 0 });
    }
  });

  // Visitor profiles list (admin)
  app.get("/api/admin/visitor-profiles", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 200);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 100000);
      const profiles = await storage.getVisitorProfiles(limit, offset);
      const totalCount = await storage.getVisitorProfileCount();
      const mapped = profiles.map(p => ({
        id: p.id,
        visitorId: p.visitorId,
        deviceType: p.os === 'Android' || p.os === 'iOS' ? (p.touchSupport ? 'mobile' : 'tablet') : 'desktop',
        screenResolution: p.screenWidth && p.screenHeight ? `${p.screenWidth}x${p.screenHeight}` : null,
        viewportSize: p.viewportWidth && p.viewportHeight ? `${p.viewportWidth}x${p.viewportHeight}` : null,
        pixelRatio: p.devicePixelRatio ? parseFloat(p.devicePixelRatio) : null,
        colorDepth: p.screenColorDepth,
        touchSupport: p.touchSupport,
        gpu: [p.gpuVendor, p.gpuRenderer].filter(Boolean).join(' — ') || null,
        browserName: p.browserName,
        browserVersion: p.browserVersion,
        osName: p.os,
        osVersion: p.osVersion,
        platform: p.platform,
        language: p.language,
        timezone: p.timezone,
        cookiesEnabled: p.cookiesEnabled,
        doNotTrack: p.doNotTrack,
        plugins: p.pluginCount != null ? `${p.pluginCount} plugins` : null,
        adBlocker: p.adBlocker,
        connectionType: p.connectionType,
        downlink: p.connectionDownlink ? parseFloat(p.connectionDownlink) : null,
        rtt: p.connectionRtt,
        cpuCores: p.cpuCores,
        deviceMemory: p.deviceMemory ? parseFloat(p.deviceMemory) : null,
        ipAddress: p.ipAddress,
        city: p.ipCity,
        region: p.ipRegion,
        country: p.ipCountry,
        ipTimezone: p.ipTimezone,
        latitude: p.ipLat ? parseFloat(p.ipLat) : null,
        longitude: p.ipLon ? parseFloat(p.ipLon) : null,
        isp: p.ipIsp,
        userAgent: p.userAgent,
        visitCount: p.visitCount,
        deviceBrand: p.deviceBrand,
        deviceModel: p.deviceModel,
        vpnSuspected: p.vpnSuspected,
        vpnReason: p.vpnReason,
        lastSeenAt: p.updatedAt,
        createdAt: p.createdAt,
      }));
      res.json({ visitors: mapped, total: totalCount });
    } catch (error) {
      console.error("Visitor profiles error:", error);
      res.status(500).json({ error: "Could not get visitor profiles" });
    }
  });

  // Single visitor profile (admin)
  app.get("/api/admin/visitor-profiles/:visitorId", requireAdmin, async (req, res) => {
    try {
      const profile = await storage.getVisitorProfileByVisitorId(req.params.visitorId);
      if (!profile) return res.status(404).json({ error: "Not found" });
      res.json(profile);
    } catch (error) {
      console.error("Visitor profile error:", error);
      res.status(500).json({ error: "Could not get visitor profile" });
    }
  });

  // FB Event Log / EMQ
  app.get("/api/admin/fb/events", requireAdmin, async (req, res) => {
    try {
      const { eventName, success, limit, days } = req.query;
      const startDate = days ? new Date(Date.now() - parseInt(days as string) * 86400000) : undefined;
      const events = await storage.getFbEventLogs({
        eventName: eventName as string,
        success: success !== undefined ? success === 'true' : undefined,
        limit: limit ? parseInt(limit as string) : 100,
        startDate,
      });
      res.json(events);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente FB-hendelser" });
    }
  });

  app.get("/api/admin/fb/emq", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 365);
      const stats = await storage.getFbEmqStats(days);
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente EMQ-statistikk" });
    }
  });

  // Ad blocker stats
  app.get("/api/admin/adblocker-stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAdBlockerStats();
      res.json(stats);
    } catch (error) {
      console.error("Ad blocker stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente annonseblokkering-statistikk" });
    }
  });

  app.get("/api/admin/vpn-stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getVpnStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Failed to get VPN stats" });
    }
  });

  // Pending Conversions
  app.get("/api/admin/conversions/pending", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string;
      const pending = await storage.getPendingConversions(status);
      res.json(pending);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente ventende konverteringer" });
    }
  });

  // WooCommerce Sync Log
  app.get("/api/admin/woo/sync-log", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 1000);
      const logs = await storage.getWooSyncLogs(limit);
      res.json(logs);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente synkroniseringslogg" });
    }
  });

  app.post("/api/admin/rfm/recompute", requireAdmin, async (req, res) => {
    try {
      const { recomputeAllRFM } = await import("./rfm-engine");
      const result = await recomputeAllRFM();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke beregne RFM" });
    }
  });

  app.post("/api/admin/ai/customer-insights", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getCustomerStats();
      const customers = await storage.getCustomers({ limit: 100 });
      const segments: Record<string, number> = {};
      customers.forEach(c => {
        const seg = c.rfmSegment || 'unknown';
        segments[seg] = (segments[seg] || 0) + 1;
      });
      const topCustomers = customers
        .filter(c => (c.totalRevenue || 0) > 0)
        .sort((a, b) => (b.totalRevenue || 0) - (a.totalRevenue || 0))
        .slice(0, 5)
        .map(c => ({ name: `${c.firstName || ''} ${c.lastName || ''}`.trim(), orders: c.totalOrders, revenue: (c.totalRevenue || 0) / 100, segment: c.rfmSegment }));

      const anthropic = new Anthropic();
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 800,
        messages: [{
          role: "user",
          content: `Du er en e-handelsanalytiker for Royal Tan (norsk kosttilskudd). Gi en kort kundeanalyse på norsk (maks 200 ord).

Data:
- Totalt: ${stats.total} kunder
- Champions: ${stats.champions}, Lojale: ${stats.loyal}, I fare: ${stats.atRisk}, Blokkert: ${stats.blocked}
- RFM-segmenter: ${JSON.stringify(segments)}
- Topp 5 kunder: ${JSON.stringify(topCustomers)}

Inkluder: 1) Oppsummering av kundebasen, 2) Anbefalinger for å beholde "at risk" kunder, 3) Vekstmuligheter. Bruk norsk.`
        }]
      });
      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      res.json({ analysis: text, stats, segments });
    } catch (error) {
      console.error("AI customer insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere kundeinnsikt" });
    }
  });

  app.post("/api/admin/ai/fraud-insights", requireAdmin, async (req, res) => {
    try {
      const profiles = await storage.getFraudProfiles({ limit: 50 });
      const highRiskOrders = await storage.getHighRiskOrders(20);
      const totalProfiles = profiles.length;
      const severityCounts: Record<string, number> = {};
      profiles.forEach(p => {
        const sev = p.severity || 'unknown';
        severityCounts[sev] = (severityCounts[sev] || 0) + 1;
      });
      const activeCount = profiles.filter(p => p.isActive).length;

      const riskTypeSummary: Record<string, number> = {};
      profiles.forEach(p => {
        if (p.riskType) {
          riskTypeSummary[p.riskType] = (riskTypeSummary[p.riskType] || 0) + 1;
        }
      });

      const anthropic = new Anthropic();
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 800,
        messages: [{
          role: "user",
          content: `Du er en svindelanalytiker for Royal Tan (norsk kosttilskudd, faktura-betaling). Gi en svindelanalyse på norsk (maks 200 ord).

Data:
- ${totalProfiles} svindelprofiler, ${activeCount} aktive
- Alvorlighetsfordeling: ${JSON.stringify(severityCounts)}
- ${highRiskOrders.length} høyrisiko-ordrer
- Risikotyper: ${JSON.stringify(riskTypeSummary)}

Inkluder: 1) Risikovurdering, 2) Vanligste svindelmønstre, 3) Anbefalte tiltak. Bruk norsk.`
        }]
      });
      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      res.json({ analysis: text, stats: { totalProfiles, activeCount, severityCounts, riskTypeSummary } });
    } catch (error) {
      console.error("AI fraud insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelinnsikt" });
    }
  });

  app.post("/api/admin/ai/attribution-insights", requireAdmin, async (req, res) => {
    try {
      const fbLogs = await storage.getFbEventLogs({ limit: 100 });
      const touchpoints = await storage.getRecentTouchpoints(200);

      const eventCounts: Record<string, number> = {};
      fbLogs.forEach(l => { eventCounts[l.eventName] = (eventCounts[l.eventName] || 0) + 1; });
      const avgParamCount = fbLogs.length > 0 ? Math.round(fbLogs.reduce((s, l) => s + (l.paramCount || 0), 0) / fbLogs.length) : 0;
      const successRate = fbLogs.length > 0 ? Math.round(fbLogs.filter(l => l.success).length / fbLogs.length * 100) : 0;
      const delayedCount = fbLogs.filter(l => l.isDelayed).length;

      const topPages: Record<string, { views: number; avgScroll: number; avgTime: number; bounceRate: number }> = {};
      touchpoints.forEach(t => {
        if (!topPages[t.page]) topPages[t.page] = { views: 0, avgScroll: 0, avgTime: 0, bounceRate: 0 };
        const p = topPages[t.page];
        p.views++;
        p.avgScroll += (t.scrollDepthMax || 0);
        p.avgTime += (t.timeOnPageMs || 0);
        if (t.bounced) p.bounceRate++;
      });
      Object.values(topPages).forEach(p => {
        if (p.views > 0) {
          p.avgScroll = Math.round(p.avgScroll / p.views);
          p.avgTime = Math.round(p.avgTime / p.views / 1000);
          p.bounceRate = Math.round(p.bounceRate / p.views * 100);
        }
      });

      const anthropic = new Anthropic();
      const message = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 800,
        messages: [{
          role: "user",
          content: `Du er en digital markedsføringsanalytiker for Royal Tan (norsk kosttilskudd). Gi en attribusjons- og sporingsanalyse på norsk (maks 250 ord).

Data:
- FB-hendelser: ${JSON.stringify(eventCounts)}, suksessrate: ${successRate}%, gj.snitt parametere: ${avgParamCount}, forsinkede konverteringer: ${delayedCount}
- Sideengasjement: ${JSON.stringify(topPages)}

Inkluder: 1) EMQ-vurdering (er nok data sendt?), 2) Sideengasjement-analyse, 3) Anbefalinger for bedre sporing. Bruk norsk.`
        }]
      });
      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      res.json({ analysis: text, stats: { eventCounts, avgParamCount, successRate, delayedCount, topPages } });
    } catch (error) {
      console.error("AI attribution insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere attribusjonsinnsikt" });
    }
  });

  // Touchpoints
  app.post("/api/touchpoint", trackingLimiter, async (req, res) => {
    try {
      const parsed = touchpointSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid data" });
      const { visitorId, sessionId, page, scrollDepthMax, scrollDepthAvg, timeOnPageMs, ctaClicks, ctaClickCount, formInteractions, exitIntent, exitIntentCount, bounced, screenWidth, screenHeight, deviceType } = parsed.data;
      const touchpoint = await storage.createTouchpoint({
        visitorId,
        sessionId: sessionId || null,
        page,
        scrollDepthMax: scrollDepthMax || null,
        scrollDepthAvg: scrollDepthAvg || null,
        timeOnPageMs: timeOnPageMs || null,
        ctaClicks: ctaClicks ? JSON.stringify(ctaClicks) : null,
        ctaClickCount: ctaClickCount || 0,
        formInteractions: formInteractions || 0,
        exitIntent: exitIntent || false,
        exitIntentCount: exitIntentCount || 0,
        bounced: bounced || false,
        screenWidth: screenWidth || null,
        screenHeight: screenHeight || null,
        deviceType: deviceType || null,
      });
      res.json({ success: true, id: touchpoint.id });
    } catch (error) {
      console.error("Touchpoint error:", error);
      res.status(500).json({ error: "Kunne ikke lagre touchpoint" });
    }
  });

  app.get("/api/admin/touchpoints/:visitorId", requireAdmin, async (req, res) => {
    try {
      const touchpointList = await storage.getTouchpointsByVisitor(req.params.visitorId);
      res.json(touchpointList);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente touchpoints" });
    }
  });

  // A/B Test CRUD (admin only)
  app.get("/api/admin/ab-tests", requireAdmin, async (req, res) => {
    try {
      const tests = await db.select().from(abTests).orderBy(desc(abTests.createdAt));
      res.json(tests);
    } catch (error) {
      console.error("List AB tests error:", error);
      res.status(500).json({ error: "Kunne ikke hente A/B-tester" });
    }
  });

  app.post("/api/admin/ab-tests", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAbTestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const [test] = await db.insert(abTests).values(parsed.data).returning();
      res.status(201).json(test);
    } catch (error) {
      console.error("Create AB test error:", error);
      res.status(500).json({ error: "Kunne ikke opprette A/B-test" });
    }
  });

  app.put("/api/admin/ab-tests/:id/status", requireAdmin, async (req, res) => {
    try {
      const { status } = req.body;
      const validStatuses = ["draft", "running", "paused", "completed"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: "Ugyldig status. Tillatte verdier: draft, running, paused, completed" });
      }

      const updates: Record<string, any> = { status };
      if (status === "running") {
        updates.startedAt = new Date();
      }
      if (status === "completed") {
        updates.endedAt = new Date();
      }

      const [updated] = await db.update(abTests).set(updates).where(eq(abTests.id, req.params.id)).returning();
      if (!updated) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Update AB test status error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere A/B-test status" });
    }
  });

  app.put("/api/admin/ab-tests/:id/winner", requireAdmin, async (req, res) => {
    try {
      const { winnerVariant } = req.body;
      if (!winnerVariant) {
        return res.status(400).json({ error: "winnerVariant er påkrevd" });
      }
      const [updated] = await db.update(abTests).set({ winnerVariant }).where(eq(abTests.id, req.params.id)).returning();
      if (!updated) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }
      res.json(updated);
    } catch (error) {
      console.error("Set AB test winner error:", error);
      res.status(500).json({ error: "Kunne ikke sette vinner for A/B-test" });
    }
  });

  app.delete("/api/admin/ab-tests/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(abTestImpressions).where(eq(abTestImpressions.testId, req.params.id));
      const [deleted] = await db.delete(abTests).where(eq(abTests.id, req.params.id)).returning();
      if (!deleted) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Delete AB test error:", error);
      res.status(500).json({ error: "Kunne ikke slette A/B-test" });
    }
  });

  // A/B Test Stats (admin only)
  app.get("/api/admin/ab-tests/:id/stats", requireAdmin, async (req, res) => {
    try {
      const testId = req.params.id;
      const [test] = await db.select().from(abTests).where(eq(abTests.id, testId));
      if (!test) {
        return res.status(404).json({ error: "A/B-test ikke funnet" });
      }

      const stats = await db
        .select({
          variant: abTestImpressions.variant,
          impressions: count(),
          conversions: sql<number>`SUM(CASE WHEN ${abTestImpressions.converted} = true THEN 1 ELSE 0 END)`,
        })
        .from(abTestImpressions)
        .where(eq(abTestImpressions.testId, testId))
        .groupBy(abTestImpressions.variant);

      const result = stats.map(s => ({
        variant: s.variant,
        impressions: Number(s.impressions),
        conversions: Number(s.conversions),
        conversionRate: Number(s.impressions) > 0 ? Math.round((Number(s.conversions) / Number(s.impressions)) * 10000) / 100 : 0,
      }));

      res.json({ test, variants: result });
    } catch (error) {
      console.error("AB test stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente A/B-test statistikk" });
    }
  });

  // A/B Test Public Endpoints (no auth)
  app.get("/api/ab-test/active", async (req, res) => {
    try {
      const page = req.query.page as string;
      if (!page) {
        return res.status(400).json({ error: "page parameter er påkrevd" });
      }

      const [test] = await db
        .select()
        .from(abTests)
        .where(and(eq(abTests.page, page), eq(abTests.status, "running")))
        .limit(1);

      if (!test) {
        return res.json(null);
      }

      let variants: string[];
      try {
        variants = JSON.parse(test.variants);
      } catch {
        variants = [test.variants];
      }

      const trafficSplit = test.trafficSplit || 50;
      const assignedVariant = Math.random() * 100 < trafficSplit ? variants[0] : variants[variants.length - 1];

      res.json({
        testId: test.id,
        name: test.name,
        element: test.element,
        variant: assignedVariant,
        variants,
      });
    } catch (error) {
      console.error("Active AB test error:", error);
      res.status(500).json({ error: "Kunne ikke hente aktiv A/B-test" });
    }
  });

  app.post("/api/ab-test/impression", trackingLimiter, async (req, res) => {
    try {
      const { testId, visitorId, variant } = req.body;
      if (!testId || !visitorId || !variant) {
        return res.status(400).json({ error: "testId, visitorId og variant er påkrevd" });
      }

      const [existing] = await db
        .select()
        .from(abTestImpressions)
        .where(and(eq(abTestImpressions.testId, testId), eq(abTestImpressions.visitorId, visitorId)))
        .limit(1);

      if (existing) {
        return res.json({ success: true, impressionId: existing.id, existing: true });
      }

      const [impression] = await db.insert(abTestImpressions).values({ testId, visitorId, variant }).returning();
      res.json({ success: true, impressionId: impression.id });
    } catch (error) {
      console.error("AB test impression error:", error);
      res.status(500).json({ error: "Kunne ikke registrere visning" });
    }
  });

  app.post("/api/ab-test/convert", trackingLimiter, async (req, res) => {
    try {
      const { testId, visitorId } = req.body;
      if (!testId || !visitorId) {
        return res.status(400).json({ error: "testId og visitorId er påkrevd" });
      }

      const [updated] = await db
        .update(abTestImpressions)
        .set({ converted: true })
        .where(and(eq(abTestImpressions.testId, testId), eq(abTestImpressions.visitorId, visitorId)))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: "Ingen visning funnet for denne besøkende" });
      }

      res.json({ success: true });
    } catch (error) {
      console.error("AB test convert error:", error);
      res.status(500).json({ error: "Kunne ikke registrere konvertering" });
    }
  });

  // Keyword Rankings
  app.get("/api/keyword-rankings", requireAdmin, async (req, res) => {
    try {
      const rankings = await storage.getKeywordRankings();
      res.json(rankings);
    } catch (error) {
      console.error("Keyword rankings error:", error);
      res.status(500).json({ error: "Could not get keyword rankings" });
    }
  });

  app.post("/api/keyword-rankings", requireAdmin, async (req, res) => {
    try {
      const ranking = await storage.createKeywordRanking(req.body);
      res.json(ranking);
    } catch (error) {
      console.error("Create keyword ranking error:", error);
      res.status(500).json({ error: "Could not create keyword ranking" });
    }
  });

  // AI Recommendations
  app.get("/api/ai-recommendations", requireAdmin, async (req, res) => {
    try {
      const section = req.query.section as string | undefined;
      const recs = await storage.getAiRecommendations(section);
      res.json(recs);
    } catch (error) {
      console.error("AI recommendations error:", error);
      res.status(500).json({ error: "Could not get AI recommendations" });
    }
  });

  app.post("/api/ai-recommendations", requireAdmin, async (req, res) => {
    try {
      const rec = await storage.createAiRecommendation(req.body);
      res.json(rec);
    } catch (error) {
      console.error("Create AI recommendation error:", error);
      res.status(500).json({ error: "Could not create AI recommendation" });
    }
  });

  app.put("/api/ai-recommendations/:id/status", requireAdmin, async (req, res) => {
    try {
      const { status } = req.body;
      const rec = await storage.updateAiRecommendationStatus(req.params.id, status);
      res.json(rec);
    } catch (error) {
      console.error("Update AI recommendation error:", error);
      res.status(500).json({ error: "Could not update AI recommendation" });
    }
  });

  app.delete("/api/ai-recommendations/:id", requireAdmin, async (req, res) => {
    try {
      await storage.dismissAiRecommendation(req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Dismiss AI recommendation error:", error);
      res.status(500).json({ error: "Could not dismiss AI recommendation" });
    }
  });

  // Article SEO Analysis
  app.get("/api/article-seo", requireAdmin, async (req, res) => {
    try {
      const analyses = await storage.getAllArticleSeoAnalyses();
      res.json(analyses);
    } catch (error) {
      console.error("Article SEO analyses error:", error);
      res.status(500).json({ error: "Could not get article SEO analyses" });
    }
  });

  app.get("/api/article-seo/:articleId", requireAdmin, async (req, res) => {
    try {
      const analysis = await storage.getArticleSeoAnalysis(req.params.articleId);
      if (!analysis) {
        return res.status(404).json({ error: "Analysis not found" });
      }
      res.json(analysis);
    } catch (error) {
      console.error("Article SEO analysis error:", error);
      res.status(500).json({ error: "Could not get article SEO analysis" });
    }
  });

  app.post("/api/article-seo/analyze", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.body;
      const article = await storage.getArticleById(articleId);
      if (!article) {
        return res.status(404).json({ error: "Article not found" });
      }

      // Perform SEO analysis
      const content = article.content || "";
      const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;
      const headingMatches = content.match(/<h[1-6][^>]*>/gi) || [];
      const internalLinkMatches = content.match(/href=["']\/[^"']*["']/gi) || [];
      const externalLinkMatches = content.match(/href=["']https?:\/\/[^"']*["']/gi) || [];
      const imageMatches = content.match(/<img[^>]*>/gi) || [];

      // Calculate scores
      let titleScore = 0;
      if (article.title && article.title.length >= 30 && article.title.length <= 60) titleScore = 100;
      else if (article.title && article.title.length >= 20) titleScore = 70;
      else if (article.title) titleScore = 40;

      let metaScore = 0;
      if (article.metaDescription) {
        const metaLen = article.metaDescription.length;
        if (metaLen >= 120 && metaLen <= 160) metaScore = 100;
        else if (metaLen >= 80) metaScore = 70;
        else metaScore = 40;
      }

      let contentScore = 0;
      if (wordCount >= 1500) contentScore = 100;
      else if (wordCount >= 800) contentScore = 80;
      else if (wordCount >= 400) contentScore = 60;
      else contentScore = 30;

      const readabilityScore = Math.min(100, 60 + Math.floor(headingMatches.length * 5));
      
      const issues: string[] = [];
      const suggestions: string[] = [];

      if (!article.metaTitle) issues.push("Mangler meta-tittel");
      if (!article.metaDescription) issues.push("Mangler meta-beskrivelse");
      if (wordCount < 800) issues.push("Innholdet er kort (under 800 ord)");
      if (headingMatches.length < 3) issues.push("For få overskrifter");
      if (internalLinkMatches.length < 2) issues.push("For få interne lenker");
      if (imageMatches.length === 0) issues.push("Mangler bilder");

      if (issues.length === 0) suggestions.push("Artikkelen er godt optimalisert!");
      if (wordCount < 1500) suggestions.push("Utvid innholdet til minst 1500 ord for bedre SEO");
      if (internalLinkMatches.length < 3) suggestions.push("Legg til flere interne lenker til relatert innhold");

      const overallScore = Math.round((titleScore + metaScore + contentScore + readabilityScore) / 4);

      const analysis = await storage.createArticleSeoAnalysis({
        articleId,
        overallScore,
        titleScore,
        metaScore,
        contentScore,
        readabilityScore,
        wordCount,
        headingCount: headingMatches.length,
        internalLinks: internalLinkMatches.length,
        externalLinks: externalLinkMatches.length,
        imageCount: imageMatches.length,
        issues: JSON.stringify(issues),
        suggestions: JSON.stringify(suggestions),
      });

      res.json(analysis);
    } catch (error) {
      console.error("Article SEO analyze error:", error);
      res.status(500).json({ error: "Could not analyze article" });
    }
  });

  // AI Generate SEO Recommendations
  app.post("/api/ai/generate-recommendations", requireAdmin, async (req, res) => {
    try {
      const { section } = req.body;
      
      // Generate recommendations based on section
      const recommendations: Array<{
        section: string;
        type: string;
        priority: string;
        title: string;
        description: string;
        actionType?: string;
        impact: string;
      }> = [];

      if (section === "dashboard" || !section) {
        const orderStats = await storage.getOrderStats(30);
        const funnelStats = await storage.getFunnelStats(30);
        
        if (funnelStats.checkoutStart > 0 && funnelStats.checkoutComplete / funnelStats.checkoutStart < 0.5) {
          recommendations.push({
            section: "dashboard",
            type: "sales",
            priority: "high",
            title: "Høy drop-off ved kassen",
            description: `${Math.round((1 - funnelStats.checkoutComplete / funnelStats.checkoutStart) * 100)}% av brukere fullfører ikke bestillingen. Vurder å forenkle bestillingsskjemaet eller legge til garantier.`,
            actionType: "optimize_checkout",
            impact: "high"
          });
        }

        if (orderStats.averageOrderValue < 200) {
          recommendations.push({
            section: "dashboard",
            type: "sales",
            priority: "medium",
            title: "Øk gjennomsnittlig ordreverdi",
            description: "Vurder produktbunter eller oppgraderingsalternativer for å øke AOV.",
            actionType: "increase_aov",
            impact: "medium"
          });
        }
      }

      if (section === "articles" || !section) {
        const articles = await storage.getArticles({ status: "published" });
        const analyses = await storage.getAllArticleSeoAnalyses();
        
        const lowScoreArticles = analyses.filter(a => (a.overallScore || 0) < 60);
        if (lowScoreArticles.length > 0) {
          recommendations.push({
            section: "articles",
            type: "seo",
            priority: "high",
            title: `${lowScoreArticles.length} artikler trenger SEO-optimalisering`,
            description: "Flere artikler har lav SEO-score. Kjør analyseverktøyet og følg anbefalingene.",
            actionType: "optimize_articles",
            impact: "high"
          });
        }

        const shortArticles = articles.filter(a => (a.content?.length || 0) < 2000);
        if (shortArticles.length > 0) {
          recommendations.push({
            section: "articles",
            type: "content",
            priority: "medium",
            title: "Utvid korte artikler",
            description: `${shortArticles.length} artikler er under 800 ord. Lengre innhold rangerer bedre i søkeresultater.`,
            actionType: "expand_content",
            impact: "medium"
          });
        }
      }

      if (section === "pages" || !section) {
        const allSeo = await storage.getAllPageSeo();
        const missingMeta = allSeo.filter(s => !s.metaDescription);
        
        if (missingMeta.length > 0) {
          recommendations.push({
            section: "pages",
            type: "seo",
            priority: "high",
            title: `${missingMeta.length} sider mangler meta-beskrivelse`,
            description: "Meta-beskrivelser er viktige for søkeresultater. Legg til unike beskrivelser på alle sider.",
            actionType: "add_meta",
            impact: "high"
          });
        }
      }

      // Save recommendations to database
      for (const rec of recommendations) {
        await storage.createAiRecommendation(rec);
      }

      res.json(recommendations);
    } catch (error) {
      console.error("Generate recommendations error:", error);
      res.status(500).json({ error: "Could not generate recommendations" });
    }
  });

  // ========== MEDIA ASSETS ==========
  
  app.get("/api/media", async (req, res) => {
    try {
      const type = req.query.type as string | undefined;
      const search = req.query.search as string | undefined;
      const limit = req.query.limit ? clampInt(req.query.limit as string | undefined, 100, 1, 1000) : undefined;
      
      const assets = await storage.getMediaAssets({ type, search, limit });
      res.json(assets);
    } catch (error) {
      console.error("Get media assets error:", error);
      res.status(500).json({ error: "Could not fetch media assets" });
    }
  });

  app.get("/api/media/:id", async (req, res) => {
    try {
      const asset = await storage.getMediaAssetById(req.params.id);
      if (!asset) {
        return res.status(404).json({ error: "Media asset not found" });
      }
      res.json(asset);
    } catch (error) {
      res.status(500).json({ error: "Could not fetch media asset" });
    }
  });

  app.post("/api/media", requireAdmin, async (req, res) => {
    try {
      const parsed = insertMediaAssetSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const asset = await storage.createMediaAsset(parsed.data);
      res.status(201).json(asset);
    } catch (error) {
      console.error("Create media asset error:", error);
      res.status(500).json({ error: "Could not create media asset" });
    }
  });

  app.put("/api/media/:id", requireAdmin, async (req, res) => {
    try {
      const { altText, title, focalPointX, focalPointY } = req.body;
      
      // Get current asset to check if it's an image
      const currentAsset = await storage.getMediaAssetById(req.params.id);
      if (!currentAsset) {
        return res.status(404).json({ error: "Media asset not found" });
      }
      
      // Validate required alt-text for images
      if (currentAsset.type === 'image' && (!altText || !altText.trim())) {
        return res.status(400).json({ error: "Alt-tekst er påkrevd for bilder" });
      }
      
      const asset = await storage.updateMediaAsset(req.params.id, {
        altText: altText?.trim(),
        title: title?.trim(),
        focalPointX: typeof focalPointX === 'number' ? focalPointX : currentAsset.focalPointX,
        focalPointY: typeof focalPointY === 'number' ? focalPointY : currentAsset.focalPointY,
      });
      
      res.json(asset);
    } catch (error) {
      console.error("Update media error:", error);
      res.status(500).json({ error: "Could not update media asset" });
    }
  });

  app.delete("/api/media/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteMediaAsset(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Could not delete media asset" });
    }
  });

  // Media Usage Tracking
  app.get("/api/media/:id/usage", async (req, res) => {
    try {
      const usages = await storage.getMediaUsage(req.params.id);
      
      // Enrich usage data with entity names
      const enrichedUsages = await Promise.all(usages.map(async (usage) => {
        let entityName = usage.entityId;
        if (usage.entityType === 'article') {
          const article = await storage.getArticleById(usage.entityId);
          entityName = article?.title || usage.entityId;
        } else if (usage.entityType === 'category') {
          const category = await storage.getCategoryById(usage.entityId);
          entityName = category?.name || usage.entityId;
        }
        return { ...usage, entityName };
      }));
      
      res.json(enrichedUsages);
    } catch (error) {
      console.error("Get media usage error:", error);
      res.status(500).json({ error: "Could not fetch media usage" });
    }
  });

  app.post("/api/media/:id/usage", requireAdmin, async (req, res) => {
    try {
      const { entityId, entityType, usageType } = req.body;
      const usage = await storage.trackMediaUsage({
        mediaAssetId: req.params.id,
        entityId,
        entityType,
        usageType
      });
      res.json(usage);
    } catch (error) {
      console.error("Track media usage error:", error);
      res.status(500).json({ error: "Could not track media usage" });
    }
  });

  app.delete("/api/media/:id/usage", requireAdmin, async (req, res) => {
    try {
      const { entityId, entityType } = req.body;
      await storage.removeMediaUsage(req.params.id, entityId, entityType);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Could not remove media usage" });
    }
  });

  // AI Alt-text generation
  app.post("/api/media/:id/generate-alt", requireAdmin, async (req, res) => {
    try {
      const asset = await storage.getMediaAssetById(req.params.id);
      if (!asset) {
        return res.status(404).json({ error: "Media asset not found" });
      }
      
      // Generate alt text using AI (simple placeholder for now)
      const altText = `Bilde av ${asset.filename.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')}`;
      
      await storage.updateMediaAsset(req.params.id, { altText });
      res.json({ altText });
    } catch (error) {
      console.error("Generate alt text error:", error);
      res.status(500).json({ error: "Could not generate alt text" });
    }
  });

  // AI Image generation placeholder - returns error explaining the feature isn't available
  app.post("/api/media/generate-image", requireAdmin, async (req, res) => {
    res.status(501).json({ 
      error: "AI-bildegenerering er ikke tilgjengelig ennå. Last opp bilder manuelt.",
      message: "AI image generation is not yet available"
    });
  });

  // ========== STRUCTURED DATA (JSON-LD) ==========
  
  app.get("/api/structured-data", async (req, res) => {
    try {
      const pageType = req.query.pageType as string | undefined;
      const pagePath = req.query.pagePath as string | undefined;
      
      const data = await storage.getStructuredData({ pageType, pagePath });
      res.json(data);
    } catch (error) {
      res.status(500).json({ error: "Could not fetch structured data" });
    }
  });

  app.get("/api/structured-data/:id", async (req, res) => {
    try {
      const data = await storage.getStructuredDataById(req.params.id);
      if (!data) {
        return res.status(404).json({ error: "Structured data not found" });
      }
      res.json(data);
    } catch (error) {
      res.status(500).json({ error: "Could not fetch structured data" });
    }
  });

  app.post("/api/structured-data", requireAdmin, async (req, res) => {
    try {
      const data = await storage.createStructuredData(req.body);
      res.status(201).json(data);
    } catch (error) {
      console.error("Create structured data error:", error);
      res.status(500).json({ error: "Could not create structured data" });
    }
  });

  app.put("/api/structured-data/:id", requireAdmin, async (req, res) => {
    try {
      const data = await storage.updateStructuredData(req.params.id, req.body);
      if (!data) {
        return res.status(404).json({ error: "Structured data not found" });
      }
      res.json(data);
    } catch (error) {
      res.status(500).json({ error: "Could not update structured data" });
    }
  });

  app.delete("/api/structured-data/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteStructuredData(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Could not delete structured data" });
    }
  });

  // ========== CONTENT SCHEDULES ==========

  app.get("/api/content-schedules", requireAdmin, async (req, res) => {
    try {
      const schedules = await storage.getContentSchedules();
      res.json(schedules);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente innholdsplaner" });
    }
  });

  app.get("/api/content-schedules/:id", requireAdmin, async (req, res) => {
    try {
      const schedule = await storage.getContentScheduleById(req.params.id);
      if (!schedule) {
        return res.status(404).json({ error: "Innholdsplan ikke funnet" });
      }
      res.json(schedule);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente innholdsplan" });
    }
  });

  app.post("/api/content-schedules", requireAdmin, async (req, res) => {
    try {
      const schedule = await storage.createContentSchedule(req.body);
      res.status(201).json(schedule);
    } catch (error) {
      console.error("Create content schedule error:", error);
      res.status(500).json({ error: "Kunne ikke opprette innholdsplan" });
    }
  });

  app.put("/api/content-schedules/:id", requireAdmin, async (req, res) => {
    try {
      const schedule = await storage.updateContentSchedule(req.params.id, req.body);
      if (!schedule) {
        return res.status(404).json({ error: "Innholdsplan ikke funnet" });
      }
      res.json(schedule);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere innholdsplan" });
    }
  });

  app.delete("/api/content-schedules/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteContentSchedule(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette innholdsplan" });
    }
  });

  app.post("/api/content-schedules/:id/run", requireAdmin, async (req, res) => {
    try {
      const result = await runScheduleNow(req.params.id);
      if (result.success) {
        res.json(result);
      } else {
        res.status(400).json(result);
      }
    } catch (error) {
      console.error("Run schedule error:", error);
      res.status(500).json({ error: "Kunne ikke kjøre innholdsplan" });
    }
  });

  app.get("/api/schedule-runs", requireAdmin, async (req, res) => {
    try {
      const scheduleId = req.query.scheduleId as string | undefined;
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 1000);
      const runs = await storage.getScheduleRuns(scheduleId, limit);
      res.json(runs);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kjøringslogg" });
    }
  });

  // Redirect management routes
  app.get("/api/redirects", requireAdmin, async (req, res) => {
    try {
      const isActive = req.query.isActive === 'true' ? true : req.query.isActive === 'false' ? false : undefined;
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 1000);
      const redirects = await storage.getRedirects({ isActive, limit });
      res.json(redirects);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente redirects" });
    }
  });

  app.post("/api/redirects", requireAdmin, async (req, res) => {
    try {
      const redirect = await storage.createRedirect(req.body);
      res.status(201).json(redirect);
    } catch (error: any) {
      if (error.code === '23505') {
        return res.status(400).json({ error: "En redirect fra denne URLen eksisterer allerede" });
      }
      res.status(500).json({ error: "Kunne ikke opprette redirect" });
    }
  });

  app.put("/api/redirects/:id", requireAdmin, async (req, res) => {
    try {
      const redirect = await storage.updateRedirect(req.params.id, req.body);
      if (!redirect) {
        return res.status(404).json({ error: "Redirect ikke funnet" });
      }
      res.json(redirect);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere redirect" });
    }
  });

  app.delete("/api/redirects/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteRedirect(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette redirect" });
    }
  });

  // Check for redirects - used by frontend to handle 301/302
  app.get("/api/check-redirect", async (req, res) => {
    try {
      const path = req.query.path as string;
      if (!path) {
        return res.json({ redirect: null });
      }
      const redirect = await storage.getRedirectByFromPath(path);
      if (redirect) {
        await storage.incrementRedirectHitCount(redirect.id);
        res.json({ redirect: { to: redirect.toPath, statusCode: redirect.statusCode } });
      } else {
        res.json({ redirect: null });
      }
    } catch (error) {
      res.json({ redirect: null });
    }
  });

  // Newsletter Subscribers
  app.get("/api/newsletter/subscribers", requireAdmin, async (_req, res) => {
    try {
      const subscribers = await storage.getNewsletterSubscribers({ limit: 500 });
      res.json(subscribers);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente abonnenter" });
    }
  });

  app.get("/api/newsletter/stats", requireAdmin, async (_req, res) => {
    try {
      const stats = await storage.getNewsletterStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  const newsletterSubscribeSchema = z.object({
    email: z.string().email("Ugyldig e-postadresse"),
    firstName: z.string().optional().nullable(),
    lastName: z.string().optional().nullable(),
    phone: z.string().optional().nullable(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
    ageGroup: z.enum(["18-24", "25-34", "35-44", "45-54", "55-64", "65+"]).optional().nullable(),
    interests: z.array(z.string()).optional(),
    source: z.string().optional().nullable(),
    utmSource: z.string().optional().nullable(),
    utmMedium: z.string().optional().nullable(),
    utmCampaign: z.string().optional().nullable(),
    consentGiven: z.literal(true, { errorMap: () => ({ message: "Du må godta vilkårene" }) }),
    consentText: z.string().min(1, "Samtykketekst er påkrevd"),
  });

  app.post("/api/newsletter/subscribe", publicLimiter, async (req, res) => {
    try {
      const parseResult = newsletterSubscribeSchema.safeParse(req.body);
      if (!parseResult.success) {
        const errorMessage = parseResult.error.errors[0]?.message || "Ugyldig data";
        return res.status(400).json({ error: errorMessage });
      }
      
      const { 
        email, 
        firstName, 
        lastName, 
        phone, 
        gender, 
        ageGroup, 
        interests, 
        source,
        utmSource,
        utmMedium,
        utmCampaign,
        consentText
      } = parseResult.data;
      
      const existing = await storage.getNewsletterSubscriberByEmail(email);
      if (existing) {
        if (existing.status === 'unsubscribed') {
          const updated = await storage.updateNewsletterSubscriber(existing.id, {
            status: 'active',
            firstName: firstName || existing.firstName,
            lastName: lastName || existing.lastName,
            phone: phone || existing.phone,
            gender: gender || existing.gender,
            ageGroup: ageGroup || existing.ageGroup,
            interests: interests ? JSON.stringify(interests) : existing.interests,
            consentGiven: true,
            consentText,
            consentTimestamp: new Date(),
          });
          return res.json({ success: true, subscriber: updated, resubscribed: true });
        }
        return res.json({ success: true, subscriber: existing, alreadySubscribed: true });
      }
      
      const subscriber = await storage.createNewsletterSubscriber({
        email,
        firstName: firstName || null,
        lastName: lastName || null,
        phone: phone || null,
        gender: gender || null,
        ageGroup: ageGroup || null,
        interests: interests ? JSON.stringify(interests) : null,
        source: source || 'footer',
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        consentGiven: true,
        consentText,
        consentTimestamp: new Date(),
        status: 'active',
      });
      res.json({ success: true, subscriber });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke registrere abonnement" });
    }
  });

  app.post("/api/newsletter/unsubscribe", publicLimiter, async (req, res) => {
    try {
      const parsed = unsubscribeSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig e-postadresse" });
      const { email } = parsed.data;
      
      const existing = await storage.getNewsletterSubscriberByEmail(email);
      if (!existing) {
        return res.status(404).json({ error: "Abonnent ikke funnet" });
      }
      
      await storage.updateNewsletterSubscriber(existing.id, {
        status: 'unsubscribed',
      });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke avslutte abonnement" });
    }
  });

  app.delete("/api/newsletter/subscribers/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteNewsletterSubscriber(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette abonnent" });
    }
  });

  app.get("/api/newsletter/export", requireAdmin, async (_req, res) => {
    try {
      const subscribers = await storage.getNewsletterSubscribers({ status: 'active' });
      const csv = [
        'email,first_name,last_name,phone,gender,age_group,interests,source,created_at',
        ...subscribers.map(s => 
          `${s.email},${s.firstName || ''},${s.lastName || ''},${s.phone || ''},${s.gender || ''},${s.ageGroup || ''},${s.interests || ''},${s.source || ''},${s.createdAt.toISOString()}`
        )
      ].join('\n');
      
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=newsletter-subscribers.csv');
      res.send(csv);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke eksportere abonnenter" });
    }
  });

  // Article Templates
  app.get("/api/templates", requireAdmin, async (_req, res) => {
    try {
      const templates = await storage.getArticleTemplates();
      res.json(templates);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente maler" });
    }
  });

  app.get("/api/templates/:id", requireAdmin, async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      res.json(template);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente mal" });
    }
  });

  app.post("/api/templates", requireAdmin, async (req, res) => {
    try {
      const template = await storage.createArticleTemplate(req.body);
      res.json(template);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette mal" });
    }
  });

  app.put("/api/templates/:id", requireAdmin, async (req, res) => {
    try {
      const template = await storage.updateArticleTemplate(req.params.id, req.body);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      res.json(template);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere mal" });
    }
  });

  app.delete("/api/templates/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteArticleTemplate(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette mal" });
    }
  });

  app.post("/api/templates/:id/use", requireAdmin, async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      await storage.incrementTemplateUsage(req.params.id);
      res.json({ content: template.content });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke bruke mal" });
    }
  });

  // ============================================
  // ADMIN: API KEYS MANAGEMENT
  // ============================================

  app.get("/api/admin/api-keys", requireAdmin, async (req, res) => {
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
      res.json(safeKeys);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente API-nøkler" });
    }
  });

  app.post("/api/admin/api-keys", requireAdmin, async (req, res) => {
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
        ...apiKeyRecord,
        key,
        message: 'Lagre denne API-nøkkelen - den vises ikke igjen'
      });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette API-nøkkel" });
    }
  });

  app.put("/api/admin/api-keys/:id", requireAdmin, async (req, res) => {
    try {
      const apiKeyRecord = await storage.updateApiKey(req.params.id, {
        name: req.body.name,
        permissions: req.body.permissions,
        rateLimit: req.body.rateLimit,
        isActive: req.body.isActive,
        expiresAt: req.body.expiresAt,
      });
      if (!apiKeyRecord) {
        return res.status(404).json({ error: "API-nøkkel ikke funnet" });
      }
      res.json(apiKeyRecord);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere API-nøkkel" });
    }
  });

  app.delete("/api/admin/api-keys/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteApiKey(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette API-nøkkel" });
    }
  });

  // ============================================
  // ADMIN: WEBHOOKS MANAGEMENT
  // ============================================

  app.get("/api/admin/webhooks", requireAdmin, async (req, res) => {
    try {
      const webhooks = await storage.getWebhooks();
      const safeWebhooks = webhooks.map(w => ({
        ...w,
        secret: '••••••••',
      }));
      res.json(safeWebhooks);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente webhooks" });
    }
  });

  app.post("/api/admin/webhooks", requireAdmin, async (req, res) => {
    try {
      const { randomBytes } = await import('crypto');
      const secret = randomBytes(32).toString('hex');
      const webhook = await storage.createWebhook({ ...req.body, secret });
      res.status(201).json(webhook);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette webhook" });
    }
  });

  app.put("/api/admin/webhooks/:id", requireAdmin, async (req, res) => {
    try {
      const { secret, ...rest } = req.body;
      const webhook = await storage.updateWebhook(req.params.id, rest);
      if (!webhook) {
        return res.status(404).json({ error: "Webhook ikke funnet" });
      }
      res.json({ ...webhook, secret: '••••••••' });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere webhook" });
    }
  });

  app.delete("/api/admin/webhooks/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteWebhook(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette webhook" });
    }
  });

  app.get("/api/admin/webhooks/:id/deliveries", requireAdmin, async (req, res) => {
    try {
      const deliveries = await storage.getWebhookDeliveries(req.params.id, 50);
      res.json(deliveries);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente leveranser" });
    }
  });

  // ============================================
  // ADMIN: SITES MANAGEMENT
  // ============================================

  app.get("/api/admin/sites", requireAdmin, async (req, res) => {
    try {
      const allSites = await storage.getSites();
      const safeSites = allSites.map(site => ({
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      }));
      res.json(safeSites);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente sider" });
    }
  });

  app.get("/api/admin/sites/:id", requireAdmin, async (req, res) => {
    try {
      const site = await storage.getSiteById(req.params.id);
      if (!site) {
        return res.status(404).json({ error: "Side ikke funnet" });
      }
      const safeSite = {
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      };
      res.json(safeSite);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente side" });
    }
  });

  app.post("/api/admin/sites", requireAdmin, async (req, res) => {
    try {
      const site = await storage.createSite(req.body);
      res.status(201).json(site);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette side" });
    }
  });

  app.put("/api/admin/sites/:id", requireAdmin, async (req, res) => {
    try {
      const site = await storage.updateSite(req.params.id, req.body);
      if (!site) {
        return res.status(404).json({ error: "Side ikke funnet" });
      }
      res.json(site);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere side" });
    }
  });

  app.delete("/api/admin/sites/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteSite(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette side" });
    }
  });

  // ============ PRODUCT REVIEWS ============
  
  // Get approved reviews for public display
  app.get("/api/reviews", async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 10, 1, 1000);
      const reviews = await storage.getProductReviews({ status: "approved", limit });
      const publicReviews = reviews.map(r => ({
        id: r.id,
        customerName: r.customerName,
        rating: r.rating,
        title: r.title,
        content: r.content,
        solbrunGlod: r.solbrunGlod,
        hudkvalitet: r.hudkvalitet,
        har: r.har,
        negler: r.negler,
        generellEffekt: r.generellEffekt,
        verifiedPurchase: r.verifiedPurchase,
        helpfulCount: r.helpfulCount,
        createdAt: r.createdAt,
      }));
      res.json(publicReviews);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente anmeldelser" });
    }
  });

  // Get public review stats
  app.get("/api/reviews/stats", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const stats = await storage.getReviewStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  // Get approved video reviews for public display
  app.get("/api/video-reviews", async (req, res) => {
    try {
      const reviews = await storage.getVideoReviews({ status: "approved" });
      const publicReviews = reviews.map(r => ({
        id: r.id,
        firstName: r.firstName,
        videoUrl: r.videoUrl,
        thumbnailUrl: r.thumbnailUrl,
      }));
      res.json(publicReviews);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente videoanmeldelser" });
    }
  });

  // Get all product reviews (admin only)
  app.get("/api/admin/reviews", requireAdmin, async (req, res) => {
    try {
      const { status, limit } = req.query;
      const options: { status?: string; limit?: number } = {};
      if (status && typeof status === "string") options.status = status;
      if (limit && typeof limit === "string") options.limit = parseInt(limit);
      const reviews = await storage.getProductReviews(options);
      res.json(reviews);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente anmeldelser" });
    }
  });

  // Get review stats (admin only)
  app.get("/api/admin/reviews/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getReviewStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  // Get single product review (admin only)
  app.get("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.getProductReviewById(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente anmeldelse" });
    }
  });

  // Create product review (for customers - no auth required)
  app.post("/api/reviews", publicLimiter, async (req, res) => {
    try {
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig anmeldelsedata" });
      const { name, email, ...rest } = parsed.data;
      const review = await storage.createProductReview({
        ...rest,
        customerName: name,
        customerEmail: email || "",
        title: rest.title || "",
      });
      res.status(201).json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette anmeldelse" });
    }
  });

  // Update product review (admin only)
  app.put("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.updateProductReview(req.params.id, req.body);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere anmeldelse" });
    }
  });

  // Approve product review (admin only) - generates reward code
  app.post("/api/admin/reviews/:id/approve", requireAdmin, async (req, res) => {
    try {
      // Generate unique reward code (100 NOK for written review)
      const rewardCode = `RT100-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const review = await storage.approveProductReview(req.params.id, rewardCode);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke godkjenne anmeldelse" });
    }
  });

  // Reject product review (admin only)
  app.post("/api/admin/reviews/:id/reject", requireAdmin, async (req, res) => {
    try {
      const { reason } = req.body;
      const review = await storage.rejectProductReview(req.params.id, reason || "Ikke godkjent");
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke avvise anmeldelse" });
    }
  });

  // Delete product review (admin only)
  app.delete("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteProductReview(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette anmeldelse" });
    }
  });

  // Vote review as helpful/not helpful (public)
  app.post("/api/reviews/:id/helpful", publicLimiter, async (req, res) => {
    try {
      const parsed = helpfulVoteSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig data" });
      const { visitorId, isHelpful } = parsed.data;
      await storage.voteReviewHelpful(req.params.id, visitorId, isHelpful === true);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke registrere stemme" });
    }
  });

  // ============ VIDEO REVIEWS ============
  
  // Get all video reviews (admin only)
  app.get("/api/admin/video-reviews", requireAdmin, async (req, res) => {
    try {
      const { status, limit } = req.query;
      const options: { status?: string; limit?: number } = {};
      if (status && typeof status === "string") options.status = status;
      if (limit && typeof limit === "string") options.limit = parseInt(limit);
      const reviews = await storage.getVideoReviews(options);
      res.json(reviews);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente videoanmeldelser" });
    }
  });

  // Get single video review (admin only)
  app.get("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.getVideoReviewById(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente videoanmeldelse" });
    }
  });

  // Create video review (public - for customers)
  app.post("/api/video-reviews", publicLimiter, async (req, res) => {
    try {
      const parsed = videoReviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig videoanmeldelsedata" });
      const { name, email, ...rest } = parsed.data;
      const nameParts = name.trim().split(/\s+/);
      const review = await storage.createVideoReview({
        ...rest,
        firstName: nameParts[0] || name,
        lastName: nameParts.slice(1).join(" ") || "",
        email: email || "",
        phone: "",
      });
      res.status(201).json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke opprette videoanmeldelse" });
    }
  });

  // Update video review (admin only)
  app.put("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      const review = await storage.updateVideoReview(req.params.id, req.body);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere videoanmeldelse" });
    }
  });

  // Approve video review (admin only) - generates 500 NOK gift card code
  app.post("/api/admin/video-reviews/:id/approve", requireAdmin, async (req, res) => {
    try {
      // Generate unique gift card code (500 NOK for video review)
      const giftCardCode = `RTVIDEO500-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const review = await storage.approveVideoReview(req.params.id, giftCardCode);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke godkjenne videoanmeldelse" });
    }
  });

  // Reject video review (admin only)
  app.post("/api/admin/video-reviews/:id/reject", requireAdmin, async (req, res) => {
    try {
      const { reason } = req.body;
      const review = await storage.rejectVideoReview(req.params.id, reason || "Ikke godkjent");
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke avvise videoanmeldelse" });
    }
  });

  // Delete video review (admin only)
  app.delete("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteVideoReview(req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke slette videoanmeldelse" });
    }
  });

  // Mark reward as sent (admin only)
  app.post("/api/admin/reviews/:id/mark-reward-sent", requireAdmin, async (req, res) => {
    try {
      const review = await storage.markProductReviewRewardSent(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Anmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere belønningsstatus" });
    }
  });

  // Mark video gift card as sent (admin only)
  app.post("/api/admin/video-reviews/:id/mark-gift-sent", requireAdmin, async (req, res) => {
    try {
      const review = await storage.markVideoReviewGiftSent(req.params.id);
      if (!review) {
        return res.status(404).json({ error: "Videoanmeldelse ikke funnet" });
      }
      res.json(review);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke oppdatere gavekort-status" });
    }
  });

  // Sitemap and robots.txt
  app.get("/sitemap.xml", async (req, res) => {
    try {
      const baseUrl = req.protocol + '://' + req.get('host');
      const sitemap = await generateSitemap(baseUrl.includes('localhost') ? 'https://betakaroten.plus' : baseUrl);
      res.set('Content-Type', 'application/xml');
      res.set('Cache-Control', 'public, max-age=3600');
      res.send(sitemap);
    } catch (error) {
      console.error('Sitemap generation error:', error);
      res.status(500).send('Error generating sitemap');
    }
  });

  app.get("/robots.txt", async (req, res) => {
    try {
      const baseUrl = req.protocol + '://' + req.get('host');
      const robots = await generateRobotsTxt(baseUrl.includes('localhost') ? 'https://betakaroten.plus' : baseUrl);
      res.set('Content-Type', 'text/plain');
      res.set('Cache-Control', 'public, max-age=86400');
      res.send(robots);
    } catch (error) {
      res.status(500).send('Error generating robots.txt');
    }
  });

  // ============ CONTENT PIPELINE ============

  app.get("/api/admin/pipeline/proposals", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string | undefined;
      const proposals = await storage.getContentProposals({ status });
      res.json(proposals);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      res.json(proposal);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/generate-proposals", requireAdmin, async (req, res) => {
    try {
      const { count } = req.body;
      const settings = await storage.getPipelineSettings();
      const focusKeywords = settings?.focusKeywords ? settings.focusKeywords.split(",").map(k => k.trim()) : [];
      const focusTopics = settings?.focusTopics ? settings.focusTopics.split(",").map(t => t.trim()) : [];
      const existingArticles = await storage.getArticles({ limit: 50 });
      const existingTitles = existingArticles.map(a => a.title);

      const proposals = await generateTopicProposals(focusKeywords, focusTopics, existingTitles, count || 5);

      const categories = await storage.getCategories();
      const saved = [];
      for (const p of proposals) {
        const matchedCategory = categories.find(c =>
          c.name.toLowerCase().includes(p.suggestedCategory.toLowerCase()) ||
          p.suggestedCategory.toLowerCase().includes(c.name.toLowerCase())
        );
        const created = await storage.createContentProposal({
          keyword: p.keyword,
          title: p.title,
          reasoning: p.reasoning,
          introPreview: p.introPreview,
          status: "suggested",
          categoryId: matchedCategory?.id || null,
          targetAudience: settings?.defaultAudience || null,
          tone: settings?.defaultTone || null,
          articleLength: p.suggestedLength || settings?.defaultLength || "medium",
          plannedImageCount: p.suggestedImageCount || 3,
          contentGoal: p.contentGoal || null,
          searchIntent: p.searchIntent || null,
        });
        saved.push(created);
      }

      if (settings) {
        await storage.upsertPipelineSettings({ lastProposalGeneratedAt: new Date() });
      }

      res.json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/approve", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      if (proposal.status !== "suggested") return res.status(400).json({ error: "Kan kun godkjenne forslag med status 'foreslått'" });

      const updated = await storage.updateContentProposal(req.params.id, {
        status: "approved",
        reviewedAt: new Date(),
        ...(req.body.scheduledDate && { scheduledDate: new Date(req.body.scheduledDate) }),
        ...(req.body.categoryId && { categoryId: req.body.categoryId }),
      });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/generate-outline", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      if (proposal.status !== "approved") return res.status(400).json({ error: "Kan kun generere struktur for godkjente forslag" });

      const existingArticles = await storage.getArticles({ status: "published", limit: 30 });
      const articleList = existingArticles.map(a => ({ title: a.title, slug: a.slug }));

      const contentGoals = proposal.contentGoals ? JSON.parse(proposal.contentGoals) : undefined;
      const outline = await generateArticleOutline(
        proposal.keyword,
        proposal.title,
        articleList,
        proposal.targetAudience || undefined,
        proposal.tone || undefined,
        proposal.editorialNotes || undefined,
        contentGoals
      );

      const updated = await storage.updateContentProposal(req.params.id, {
        status: "structured",
        outline: JSON.stringify(outline),
        internalLinks: JSON.stringify(outline.internalLinkSuggestions),
        externalLinks: JSON.stringify(outline.externalLinkSuggestions),
        faqItems: JSON.stringify(outline.faqItems),
      });
      res.json({ proposal: updated, outline });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/generate-article", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      if (proposal.status !== "structured") return res.status(400).json({ error: "Kan kun skrive artikkel for strukturerte forslag" });
      if (!proposal.outline) return res.status(400).json({ error: "Struktur mangler - generer struktur først" });

      const outline = JSON.parse(proposal.outline);

      const contentGoals = proposal.contentGoals ? JSON.parse(proposal.contentGoals) : undefined;
      const article = await generateFullArticleFromOutline(
        proposal.keyword,
        proposal.title,
        outline,
        (proposal.articleLength as "short" | "medium" | "long") || "medium",
        proposal.targetAudience || undefined,
        proposal.tone || undefined,
        proposal.editorialNotes || undefined,
        contentGoals
      );

      const updated = await storage.updateContentProposal(req.params.id, {
        status: "written",
        generatedContent: JSON.stringify(article),
        title: article.title,
        faqItems: JSON.stringify(article.faqSchema),
        internalLinks: JSON.stringify(article.internalLinks),
        externalLinks: JSON.stringify(article.externalLinks),
      });
      res.json({ proposal: updated, article });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/publish", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      if (proposal.status !== "written") return res.status(400).json({ error: "Kan kun publisere skrevne artikler" });
      if (proposal.articleId) return res.status(400).json({ error: "Artikkelen er allerede publisert" });
      if (!proposal.generatedContent) return res.status(400).json({ error: "Artikkel ikke generert ennå" });

      const generated = JSON.parse(proposal.generatedContent);
      const { asDraft } = req.body;

      const newArticle = await storage.createArticle({
        title: generated.title || proposal.title,
        slug: generated.slug,
        content: generated.content,
        excerpt: generated.excerpt,
        metaTitle: generated.metaTitle,
        metaDescription: generated.metaDescription,
        keywords: generated.keywords,
        status: asDraft ? "draft" : "published",
        categoryId: proposal.categoryId,
        publishedAt: asDraft ? null : new Date(),
        authorId: null,
      });

      if (generated.faqSchema && generated.faqSchema.length > 0) {
        try {
          await storage.createStructuredData({
            pageType: "article",
            pagePath: `/${generated.slug}`,
            schemaType: "FAQPage",
            jsonLd: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: generated.faqSchema.map((f: any) => ({
                "@type": "Question",
                name: f.question,
                acceptedAnswer: { "@type": "Answer", text: f.answer }
              }))
            }),
            isActive: true,
          });
        } catch {}
      }

      await storage.updateContentProposal(req.params.id, {
        status: "published",
        articleId: newArticle.id,
      });

      res.json({ article: newArticle });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/reject", requireAdmin, async (req, res) => {
    try {
      await storage.updateContentProposal(req.params.id, { status: "rejected" });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteContentProposal(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.updateContentProposal(req.params.id, req.body);
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/enrich-keywords", requireAdmin, async (req, res) => {
    try {
      if (!isDataForSEOConfigured()) {
        return res.status(400).json({ error: "DataForSEO er ikke konfigurert. Legg til DATAFORSEO_LOGIN og DATAFORSEO_PASSWORD." });
      }
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });

      const keywords = proposal.keyword.split(/[,\s]+/).map((k: string) => k.trim()).filter((k: string) => k.length > 0);
      const enriched = await enrichKeywords(keywords);

      const primary = enriched[0];
      if (primary) {
        await storage.updateContentProposal(req.params.id, {
          keywordVolume: primary.searchVolume,
          keywordDifficulty: primary.keywordDifficulty,
          keywordCpc: primary.cpc?.toString() || null,
          keywordCompetition: primary.competitionLevel || null,
          keywordTrend: primary.monthlySearches.length > 0 ? JSON.stringify(primary.monthlySearches) : null,
        });
      }

      res.json({ keywords: enriched });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/admin/pipeline/settings", requireAdmin, async (req, res) => {
    try {
      const settings = await storage.upsertPipelineSettings(req.body);
      res.json(settings);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Start the scheduler when routes are registered
  startScheduler(1);

  const shutdownTimers = () => {
    clearInterval(publishTimer);
    clearInterval(cleanupTimer);
    console.log('[shutdown] Cleared all interval timers');
  };

  process.on('SIGTERM', shutdownTimers);
  process.on('SIGINT', shutdownTimers);

  return httpServer;
}
