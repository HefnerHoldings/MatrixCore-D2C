import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { generateArticle, generateKeywordSuggestions, improveArticle } from "./anthropic";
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

      const result = await createSubscriptionOrder(parsed.data);

      if (result.success) {
        res.json({
          success: true,
          orderId: result.orderId,
          message: "Ordre opprettet! Du vil motta en bekreftelse på e-post fra royaltan.no.",
        });
      } else {
        res.status(500).json({ error: result.error || "Kunne ikke opprette ordre" });
      }
    } catch (error) {
      console.error("Order creation error:", error);
      res.status(500).json({ error: "Kunne ikke opprette ordre. Prøv igjen senere." });
    }
  });

  return httpServer;
}
