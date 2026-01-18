import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { generateArticle, generateKeywordSuggestions, improveArticle, generateArticleCTA } from "./anthropic";
import { insertArticleSchema, insertCategorySchema, insertKeywordSuggestionSchema } from "@shared/schema";
import { setupAuth, adminLogin, adminLogout, checkAdminSession, requireAdmin } from "./auth";
import { lookupCustomerByPhone, createSubscriptionOrder, type OrderData } from "./woocommerce";
import { z } from "zod";

const orderDataSchema = z.object({
  firstName: z.string().min(1, "Fornavn er påkrevd"),
  lastName: z.string().min(1, "Etternavn er påkrevd"),
  address: z.string().min(1, "Adresse er påkrevd"),
  zipCode: z.string().regex(/^\d{4}$/, "Postnummer må være 4 siffer"),
  city: z.string().min(1, "Poststed er påkrevd"),
  email: z.string().email("Ugyldig e-postadresse"),
  phone: z.string().regex(/^\d{8}$/, "Telefonnummer må være 8 siffer"),
});

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupAuth(app);

  app.post("/api/admin/login", adminLogin);
  app.post("/api/admin/logout", adminLogout);
  app.get("/api/admin/session", checkAdminSession);

  app.get("/api/categories", async (req, res) => {
    try {
      const categories = await storage.getCategories();
      res.json(categories);
    } catch (error) {
      res.status(500).json({ error: "Kunne ikke hente kategorier" });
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

  app.put("/api/categories/:id", requireAdmin, async (req, res) => {
    try {
      const category = await storage.updateCategory(req.params.id, req.body);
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
      const articles = await storage.getArticles({
        status: status as string | undefined,
        categoryId: categoryId as string | undefined,
        limit: limit ? parseInt(limit as string) : undefined,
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
      const updateSchema = insertArticleSchema.partial();
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const article = await storage.updateArticle(req.params.id, parsed.data);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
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
  setInterval(async () => {
    try {
      const count = await storage.publishScheduledArticles();
      if (count > 0) {
        console.log(`[scheduler] Published ${count} scheduled article(s)`);
      }
    } catch (error) {
      console.error("[scheduler] Error publishing scheduled articles:", error);
    }
  }, 60000);

  // WooCommerce Order Integration
  app.post("/api/order/lookup", async (req, res) => {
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

  app.post("/api/order/create", async (req, res) => {
    try {
      const parsed = orderDataSchema.safeParse(req.body);
      
      if (!parsed.success) {
        const firstError = parsed.error.errors[0];
        return res.status(400).json({ error: firstError?.message || "Ugyldig data" });
      }

      // Extract UTM and session data from request body
      const { utmSource, utmMedium, utmCampaign, utmTerm, utmContent, referrer, landingPage, sessionId, visitorId } = req.body;

      const result = await createSubscriptionOrder(parsed.data);

      // Save order locally for tracking regardless of WooCommerce result
      const localOrder = await storage.createOrder({
        wooOrderId: result.success ? result.orderId?.toString() : null,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        orderValue: 179, // Intro price in NOK
        status: result.success ? "completed" : "failed",
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        utmTerm: utmTerm || null,
        utmContent: utmContent || null,
        referrer: referrer || null,
        landingPage: landingPage || null,
        sessionId: sessionId || null,
        visitorId: visitorId || null,
      });

      if (result.success) {
        res.json({
          success: true,
          orderId: result.orderId,
          localOrderId: localOrder.id,
          message: "Ordre opprettet! Du vil motta en bekreftelse på e-post fra royaltan.no.",
        });
      } else {
        res.status(500).json({ 
          error: result.error || "Kunne ikke opprette ordre",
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
      const limit = parseInt(req.query.limit as string) || 100;
      const days = parseInt(req.query.days as string) || 90;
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

  // Analytics - Track page views (public, no auth required)
  app.post("/api/analytics/pageview", async (req, res) => {
    try {
      const { url, title, referrer, visitorId, sessionId } = req.body;
      
      if (!url || !visitorId) {
        return res.status(400).json({ error: "URL and visitorId are required" });
      }

      // Get or create session
      let session = await storage.getSession(sessionId);
      if (!session) {
        // Parse UTM parameters from URL or referrer
        const urlObj = new URL(url, "https://betakaroten.pro");
        session = await storage.createSession({
          visitorId,
          userAgent: req.headers["user-agent"] || null,
          ipAddress: req.ip || null,
          referrer: referrer || null,
          utmSource: urlObj.searchParams.get("utm_source") || null,
          utmMedium: urlObj.searchParams.get("utm_medium") || null,
          utmCampaign: urlObj.searchParams.get("utm_campaign") || null,
          utmContent: urlObj.searchParams.get("utm_content") || null,
          utmTerm: urlObj.searchParams.get("utm_term") || null,
          landingPage: url,
        });
      } else {
        await storage.updateSessionLastSeen(session.id);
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
  app.post("/api/analytics/conversion", async (req, res) => {
    try {
      const { type, sessionId, visitorId, orderId, revenue, metadata } = req.body;
      
      if (!type || !visitorId) {
        return res.status(400).json({ error: "Type and visitorId are required" });
      }

      const conversion = await storage.createConversion({
        sessionId: sessionId || null,
        visitorId,
        type,
        orderId: orderId || null,
        revenue: revenue || null,
        metadata: metadata || null,
      });

      res.json({ success: true, conversionId: conversion.id });
    } catch (error) {
      console.error("Analytics conversion error:", error);
      res.status(500).json({ error: "Could not track conversion" });
    }
  });

  // Analytics - Get overview (admin only)
  app.get("/api/analytics/overview", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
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
      const limit = parseInt(req.query.limit as string) || 100;
      const days = parseInt(req.query.days as string) || 30;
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
      const days = parseInt(req.query.days as string) || 30;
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

  return httpServer;
}
