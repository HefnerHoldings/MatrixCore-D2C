import type { Express } from "express";
import { storage } from "../storage";
import { db } from "../db";
import { requireAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { insertArticleSchema, insertCategorySchema, insertKeywordSuggestionSchema, contentPlanItems } from "@shared/schema";
import { eq } from "drizzle-orm";
import { generateArticle, generateKeywordSuggestions, improveArticle, generateArticleCTA, copilotChat } from "../anthropic";
import { generateArticleFeaturedImage, processArticleImages, getRecentImageLog } from "../image-pipeline";
import { clampInt } from "./shared";
import { logAudit } from "../audit";
import { invalidateSitemapCache } from "../sitemap";
import { pushArticleUrl, notifyContentChange } from "../indexnow";
import Anthropic from "@anthropic-ai/sdk";

interface CategoryMatch {
  id: string;
  name: string;
  score: number;
}

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  "solbrun-uten-sol": ["solbrun", "brunfarge", "gylden hud", "gyllen hud", "solarium", "selvbruning", "sol ", "uv-", "melanin", "brunere", "sommerbrun", "vinterbrun", "solbeskyttelse", "ferie", "soleksem"],
  "hudpleie": ["hudpleie", "antioksidant", "aldring", "rynker", "kollagen", "fuktighet", "serum", "krem", "ansikt", "eksem", "akne", "utslett", "hudbarriere", "sensitiv hud"],
  "kosttilskudd": ["kosttilskudd", "tabletter", "kapsler", "tilskudd", "dose", "dosering", "bivirkninger", "vitamin a", "betakaroten", "daglig dose", "inntak"],
  "skjonnhet-fra-innsiden": ["skjønnhet fra innsiden", "skjønnhet", "nærer huden", "indre skjønnhet", "spis deg", "matvarer for hud", "hår og negler", "naturlig glød", "glødende hud", "strålende"],
  "forskning": ["forskning", "studie", "studier", "vitenskapelig", "vitenskap", "klinisk", "evidens", "bevis", "mangel", "symptom"],
  "livsstil": ["livsstil", "vaner", "rutine", "daglig", "tips", "guide", "influencer", "historie", "erfaring", "reise"],
};

async function autoCategorize(title: string, content: string, keywords: string | null): Promise<string | null> {
  const allCategories = await storage.getCategories();
  if (allCategories.length === 0) return null;

  const searchText = `${title} ${keywords || ""} ${(content || "").substring(0, 4000)}`.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const titleLower = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const matches: CategoryMatch[] = [];

  for (const cat of allCategories) {
    const catKeywords = CATEGORY_KEYWORDS[cat.slug] || [];
    let score = 0;
    for (const kw of catKeywords) {
      const escaped = kw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}`, "gi");
      const found = searchText.match(regex);
      if (found) {
        score += found.length;
        if (titleLower.includes(kw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) score += 3;
      }
    }
    const catNorm = cat.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (catNorm.split(" ").some(w => w.length > 3 && titleLower.includes(w))) {
      score += 2;
    }
    if (score > 0) {
      matches.push({ id: cat.id, name: cat.name, score });
    }
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => b.score - a.score);
  return matches[0].id;
}

import { jobQueue } from "../job-queue";

let imageHandlerRegistered = false;
function registerImageGenerationHandler() {
  if (imageHandlerRegistered) return;
  imageHandlerRegistered = true;
  jobQueue.registerHandler("image-generation", async (job, updateProgress) => {
      const ids = job.data.ids as string[];
      const force = job.data.force as boolean;
      const results: Array<{ id: string; title: string; status: string; featuredImage: boolean; contextualImages: number; warnings?: string[] }> = [];

      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        updateProgress(Math.round((i / ids.length) * 100), `Behandler artikkel ${i + 1} av ${ids.length}...`);

        const article = await storage.getArticleById(id);
        if (!article) {
          results.push({ id, title: "Ukjent", status: "not_found", featuredImage: false, contextualImages: 0 });
          continue;
        }

        const articleResult = { id, title: article.title, status: "complete", featuredImage: false, contextualImages: 0, warnings: [] as string[] };

        try {
          if (!article.featuredImageUrl || force) {
            const imgResult = await generateArticleFeaturedImage(
              article.id, article.title, article.excerpt, article.slug, article.keywords
            );
            articleResult.featuredImage = !!imgResult;
            if (!imgResult) articleResult.warnings.push("Hovedbilde feilet");
          } else {
            articleResult.featuredImage = true;
          }

          const hasWidgets = /data-widget="contextual-image"/.test(article.content);
          if (hasWidgets) {
            const widgetCount = (article.content.match(/data-widget="contextual-image"/g) || []).length;
            const enriched = await processArticleImages(article.id, article.content, article.slug, article.title);
            if (enriched !== article.content) {
              await storage.updateArticle(article.id, { content: enriched });
              const remaining = (enriched.match(/data-widget="contextual-image"/g) || []).length;
              articleResult.contextualImages = widgetCount - remaining;
            }
          }

          articleResult.status = articleResult.warnings.length === 0 ? "complete" : (articleResult.featuredImage ? "partial" : "failed");
          await storage.updateArticle(article.id, { imageStatus: articleResult.status });
        } catch (err) {
          console.error(`[BulkImages] Error for article ${id}:`, err);
          articleResult.status = "failed";
          articleResult.warnings.push("Generell feil under bildegenerering");
          await storage.updateArticle(article.id, { imageStatus: "failed" });
        }

        results.push(articleResult);
      }

      const completed = results.filter(r => r.status === "complete").length;
      const failed = results.filter(r => r.status === "failed").length;

      return { total: ids.length, completed, failed, partial: ids.length - completed - failed, results };
    });
}

export function registerContentRoutes(app: Express) {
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
      console.error("Kunne ikke hente kategorier:", error);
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
      console.error("Kunne ikke hente kategorihierarki:", error);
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
      console.error("Kunne ikke hente kategori:", error);
      res.status(500).json({ error: "Kunne ikke hente kategori" });
    }
  });

  app.get("/api/categories/:id/children", async (req, res) => {
    try {
      const children = await storage.getChildCategories(req.params.id);
      res.json(children);
    } catch (error) {
      console.error("Kunne ikke hente underkategorier:", error);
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
      console.error("Kunne ikke hente kategori:", error);
      res.status(500).json({ error: "Kunne ikke hente kategori" });
    }
  });

  app.post("/api/categories", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = insertCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const category = await storage.createCategory(parsed.data);
      logAudit(req, "create", "category", category.id, { name: category.name, slug: category.slug });
      invalidateSitemapCache();
      notifyContentChange([`kategori/${category.slug}`], 'publish').catch(e => console.error('[IndexNow] category create notify error:', e));
      res.status(201).json(category);
    } catch (error) {
      console.error("Kunne ikke opprette kategori:", error);
      res.status(500).json({ error: "Kunne ikke opprette kategori" });
    }
  });

  const updateCategorySchema = insertCategorySchema.partial().strict();

  app.put("/api/categories/:id", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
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
      
      const existingCategory = await storage.getCategoryById(id);
      const category = await storage.updateCategory(id, updateData);
      if (!category) {
        return res.status(404).json({ error: "Kategori ikke funnet" });
      }
      logAudit(req, "update", "category", id, { name: category.name });
      invalidateSitemapCache();
      const categorySlugs = [`kategori/${category.slug}`];
      if (existingCategory && existingCategory.slug !== category.slug) {
        categorySlugs.push(`kategori/${existingCategory.slug}`);
      }
      notifyContentChange(categorySlugs, 'update').catch(e => console.error('[IndexNow] category update notify error:', e));
      res.json(category);
    } catch (error) {
      console.error("Kunne ikke oppdatere kategori:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kategori" });
    }
  });

  app.delete("/api/categories/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteCategory(req.params.id);
      logAudit(req, "delete", "category", req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Kunne ikke slette kategori:", error);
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
      console.error("Kunne ikke hente artikler:", error);
      res.status(500).json({ error: "Kunne ikke hente artikler" });
    }
  });

  app.get("/api/articles/exists/:slug", async (req, res) => {
    try {
      const article = await storage.getArticleBySlug(req.params.slug, false);
      res.json({ exists: !!article });
    } catch (error) {
      console.error("Kunne ikke sjekke artikkel:", error);
      res.status(500).json({ error: "Kunne ikke sjekke artikkel" });
    }
  });

  app.get("/api/categories/exists/:slug", async (req, res) => {
    try {
      const category = await storage.getCategoryBySlug(req.params.slug);
      res.json({ exists: !!category });
    } catch (error) {
      console.error("Kunne ikke sjekke kategori:", error);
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
      console.error("Kunne ikke hente artikkel:", error);
      res.status(500).json({ error: "Kunne ikke hente artikkel" });
    }
  });

  app.get("/api/articles/deleted", requireAdmin, async (_req, res) => {
    try {
      const deletedArticles = await storage.getDeletedArticles();
      res.json(deletedArticles);
    } catch (error) {
      console.error("Kunne ikke hente slettede artikler:", error);
      res.status(500).json({ error: "Kunne ikke hente slettede artikler" });
    }
  });

  app.get("/api/articles/by-category/:categorySlug", async (req, res) => {
    try {
      const articles = await storage.getArticlesByCategory(req.params.categorySlug);
      res.json(articles);
    } catch (error) {
      console.error("Kunne ikke hente artikler:", error);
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
      console.error("Kunne ikke hente artikkel:", error);
      res.status(500).json({ error: "Kunne ikke hente artikkel" });
    }
  });

  app.post("/api/articles", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const body = { ...req.body };
      const dateFields = ['publishedAt', 'scheduledAt', 'unpublishAt', 'reviewTokenExpires', 'lastScoredAt', 'refreshedAt'] as const;
      for (const field of dateFields) {
        if (typeof body[field] === 'string') {
          body[field] = new Date(body[field]);
        }
      }
      const parsed = insertArticleSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      if (!parsed.data.categoryId && parsed.data.title) {
        const catId = await autoCategorize(parsed.data.title, parsed.data.content || "", parsed.data.keywords || null);
        if (catId) parsed.data.categoryId = catId;
      }
      const article = await storage.createArticle(parsed.data);
      logAudit(req, "create", "article", article.id, { title: article.title, slug: article.slug });
      res.status(201).json(article);
    } catch (error) {
      console.error("Kunne ikke opprette artikkel:", error);
      res.status(500).json({ error: "Kunne ikke opprette artikkel" });
    }
  });

  app.post("/api/articles/auto-categorize", requireAdmin, requireSection("innhold"), requireEditPermission, async (_req, res) => {
    try {
      const allArticles = await storage.getArticles({});
      const uncategorized = allArticles.filter(a => !a.categoryId);
      let updated = 0;
      const results: { id: string; title: string; category: string | null }[] = [];

      for (const article of uncategorized) {
        const catId = await autoCategorize(article.title, article.content || "", article.keywords || null);
        if (catId) {
          await storage.updateArticle(article.id, { categoryId: catId });
          const cat = await storage.getCategoryById(catId);
          results.push({ id: article.id, title: article.title, category: cat?.name || null });
          updated++;
        } else {
          results.push({ id: article.id, title: article.title, category: null });
        }
      }

      res.json({ total: uncategorized.length, updated, results });
    } catch (error) {
      console.error("Auto-categorize error:", error);
      res.status(500).json({ error: "Kunne ikke kategorisere artikler automatisk" });
    }
  });

  app.put("/api/articles/:id", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { expectedVersion, ...articleData } = req.body;
      const dateFields = ['publishedAt', 'scheduledAt', 'unpublishAt', 'reviewTokenExpires', 'lastScoredAt', 'refreshedAt'] as const;
      for (const field of dateFields) {
        if (typeof articleData[field] === 'string') {
          articleData[field] = new Date(articleData[field]);
        }
      }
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
      
      const statusChanged = parsed.data.status && existingArticle && parsed.data.status !== existingArticle.status;
      if (statusChanged) {
        logAudit(req, parsed.data.status === "published" ? "publish" : "update_status", "article", req.params.id, { title: article?.title, oldStatus: existingArticle?.status, newStatus: parsed.data.status });
        invalidateSitemapCache();
        if (parsed.data.status === "published" && article?.slug) {
          notifyContentChange([article.slug], 'publish').catch(e => console.error('[IndexNow] publish notify error:', e));
        }
        if ((parsed.data.status === 'archived' || parsed.data.status === 'draft') && existingArticle?.status === 'published' && existingArticle?.slug) {
          notifyContentChange([existingArticle.slug], 'unpublish').catch(e => console.error('[IndexNow] unpublish notify error:', e));
        }
      } else {
        logAudit(req, "update", "article", req.params.id, { title: article?.title });
        if (existingArticle?.status === 'published' && article?.slug) {
          const contentFieldsChanged = parsed.data.content !== undefined || parsed.data.title !== undefined || parsed.data.slug !== undefined || parsed.data.excerpt !== undefined || parsed.data.featuredImageUrl !== undefined;
          if (contentFieldsChanged) {
            invalidateSitemapCache();
          }
          const slugsToNotify: string[] = [article.slug];
          if (parsed.data.slug && existingArticle.slug !== parsed.data.slug) {
            slugsToNotify.push(existingArticle.slug);
          }
          notifyContentChange(slugsToNotify, 'update').catch(e => console.error('[IndexNow] update notify error:', e));
        }
      }
      res.json(article);
    } catch (error) {
      console.error("Kunne ikke oppdatere artikkel:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere artikkel" });
    }
  });

  app.delete("/api/articles/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      const existing = await storage.getArticleById(req.params.id);
      await storage.deleteArticle(req.params.id);
      logAudit(req, "soft_delete", "article", req.params.id, { title: existing?.title });
      if (existing?.slug && (existing.status === 'published' || existing.publishedAt)) {
        invalidateSitemapCache();
        notifyContentChange([existing.slug], 'delete').catch(e => console.error('[IndexNow] delete notify error:', e));
      }
      res.json({ success: true, deletedAt: new Date().toISOString() });
    } catch (error) {
      console.error("Kunne ikke slette artikkel:", error);
      res.status(500).json({ error: "Kunne ikke slette artikkel" });
    }
  });

  app.post("/api/articles/:id/restore", requireAdmin, async (req, res) => {
    try {
      const restored = await storage.restoreArticle(req.params.id);
      if (!restored) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      logAudit(req, "restore", "article", req.params.id, { title: restored.title });
      if (restored.status === 'published' && restored.slug) {
        invalidateSitemapCache();
        notifyContentChange([restored.slug], 'publish').catch(e => console.error('[IndexNow] restore notify error:', e));
      }
      res.json(restored);
    } catch (error) {
      console.error("Kunne ikke gjenopprette artikkel:", error);
      res.status(500).json({ error: "Kunne ikke gjenopprette artikkel" });
    }
  });

  app.delete("/api/articles/:id/permanent", requireAdmin, async (req, res) => {
    try {
      const existing = await storage.getArticleById(req.params.id);
      await storage.permanentlyDeleteArticle(req.params.id);
      logAudit(req, "permanent_delete", "article", req.params.id, { title: existing?.title });
      res.status(204).send();
    } catch (error) {
      console.error("Kunne ikke permanent slette artikkel:", error);
      res.status(500).json({ error: "Kunne ikke permanent slette artikkel" });
    }
  });

  // Bulk Operations
  app.post("/api/articles/bulk/publish", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids)) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }
      
      let updated = 0;
      const allWarnings: Record<string, string[]> = {};
      for (const id of ids) {
        const existing = await storage.getArticleById(id);
        if (!existing) continue;

        const warnings: string[] = [];

        if (!existing.featuredImageUrl) {
          try {
            await generateArticleFeaturedImage(existing.id, existing.title, existing.excerpt, existing.slug, existing.keywords);
          } catch {
            warnings.push("Publisert uten hovedbilde");
          }
        }

        const hasUnprocessedWidgets = /data-widget="contextual-image"/.test(existing.content);
        let contentUpdate: string | undefined;
        if (hasUnprocessedWidgets) {
          try {
            const enriched = await processArticleImages(existing.id, existing.content, existing.slug, existing.title);
            if (enriched !== existing.content) contentUpdate = enriched;
          } catch {
            warnings.push("Noen innholdsbilder kunne ikke genereres");
          }
        }

        const updateData: Record<string, any> = { status: 'published', publishedAt: new Date() };
        if (contentUpdate) updateData.content = contentUpdate;
        if (warnings.length === 0) updateData.imageStatus = "complete";

        const article = await storage.updateArticle(id, updateData);
        if (article) updated++;
        if (warnings.length > 0) allWarnings[id] = warnings;
      }
      
      logAudit(req, "bulk_publish", "article", null, { count: updated, ids });
      if (updated > 0) {
        const publishedSlugs = [];
        for (const id of ids) {
          try {
            const a = await storage.getArticleById(id);
            if (a?.slug) publishedSlugs.push(a.slug);
          } catch {}
        }
        if (publishedSlugs.length > 0) {
          const { notifyContentChange } = await import('../indexnow');
          notifyContentChange(publishedSlugs, 'publish').catch(e => console.error('[IndexNow]', e));
        }
      }
      res.json({ success: true, updated, warnings: Object.keys(allWarnings).length > 0 ? allWarnings : undefined });
    } catch (error) {
      console.error("Kunne ikke publisere artikler:", error);
      res.status(500).json({ error: "Kunne ikke publisere artikler" });
    }
  });

  app.post("/api/articles/bulk/archive", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids)) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }
      
      let updated = 0;
      const archivedSlugs: string[] = [];
      for (const id of ids) {
        const existing = await storage.getArticleById(id);
        const article = await storage.updateArticle(id, { status: 'archived' });
        if (article) {
          updated++;
          if (existing?.status === 'published' && existing.slug) {
            archivedSlugs.push(existing.slug);
          }
        }
      }
      
      if (archivedSlugs.length > 0) {
        invalidateSitemapCache();
        notifyContentChange(archivedSlugs, 'unpublish').catch(e => console.error('[IndexNow] bulk archive notify error:', e));
      }
      res.json({ success: true, updated });
    } catch (error) {
      console.error("Kunne ikke arkivere artikler:", error);
      res.status(500).json({ error: "Kunne ikke arkivere artikler" });
    }
  });

  app.post("/api/articles/bulk/delete", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      const { ids } = req.body;
      if (!ids || !Array.isArray(ids)) {
        return res.status(400).json({ error: "Ugyldig forespørsel" });
      }
      
      let deleted = 0;
      const deletedSlugs: string[] = [];
      for (const id of ids) {
        const existing = await storage.getArticleById(id);
        await storage.deleteArticle(id);
        deleted++;
        if (existing?.slug && (existing.status === 'published' || existing.publishedAt)) {
          deletedSlugs.push(existing.slug);
        }
      }
      
      if (deletedSlugs.length > 0) {
        invalidateSitemapCache();
        notifyContentChange(deletedSlugs, 'delete').catch(e => console.error('[IndexNow] bulk delete notify error:', e));
      }
      res.json({ success: true, deleted });
    } catch (error) {
      console.error("Kunne ikke slette artikler:", error);
      res.status(500).json({ error: "Kunne ikke slette artikler" });
    }
  });

  // Article Versions
  app.get("/api/articles/:id/versions", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const versions = await storage.getArticleVersions(req.params.id);
      res.json(versions);
    } catch (error) {
      console.error("Kunne ikke hente versjoner:", error);
      res.status(500).json({ error: "Kunne ikke hente versjoner" });
    }
  });

  app.post("/api/articles/:id/versions", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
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
      console.error("Kunne ikke opprette versjon:", error);
      res.status(500).json({ error: "Kunne ikke opprette versjon" });
    }
  });

  app.post("/api/articles/:id/restore/:versionId", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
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
      console.error("Kunne ikke gjenopprette versjon:", error);
      res.status(500).json({ error: "Kunne ikke gjenopprette versjon" });
    }
  });

  // AI Link Suggestions
  app.post("/api/ai/suggest-links", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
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
- url: URL i formatet "/blogg/{slug}" (f.eks. "/blogg/betakaroten-fordeler")
- anchor: Foreslått ankertekst som passer naturlig i en setning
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
        const raw = JSON.parse(textContent.text);
        const suggestions = (Array.isArray(raw) ? raw : []).map((s: any) => ({
          title: String(s.title || ''),
          slug: String(s.slug || ''),
          url: s.slug ? `/blogg/${String(s.slug).replace(/^\/?(blogg\/)?/, '')}` : String(s.url || '/'),
          anchor: String(s.anchor || s.title || ''),
          relevance: String(s.relevance || ''),
        })).filter((s: any) => s.title && s.slug);
        res.json({ suggestions });
      } catch (parseError) {
        res.json({ suggestions: [] });
      }
    } catch (error: any) {
      console.error("Link suggestion error:", error);
      res.status(500).json({ error: "Kunne ikke generere lenkeforslag" });
    }
  });

  // Auto-enhance article with internal + external links
  app.post("/api/articles/:id/enhance-links", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      let currentContent = (req.body?.content as string) || article.content;
      const warnings: string[] = [];
      let internalAdded = 0;
      let externalAdded = 0;

      const existingInternalLinks = (currentContent.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
      const existingExternalLinks = (currentContent.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;

      try {
        const { getInternalLinkSuggestions } = await import("../internal-linker");
        const linkSuggestions = await getInternalLinkSuggestions(
          article.id, currentContent, article.categoryId || null, article.keywords, 7
        );
        if (linkSuggestions.length > 0) {
          const neededLinks = Math.max(5 - existingInternalLinks, 2);
          const linksToAdd = linkSuggestions
            .slice(0, Math.min(neededLinks, linkSuggestions.length))
            .map(l => ({ slug: l.slug, title: l.title, anchor: l.suggestedAnchor }));
          const { enhanceWithInternalLinks } = await import("../anthropic");
          const enhanced = await enhanceWithInternalLinks(currentContent, linksToAdd);
          if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
            const afterCount = (enhanced.content.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
            internalAdded = afterCount - existingInternalLinks;
            currentContent = enhanced.content;
          }
        }
      } catch (err) {
        console.error("[enhance-links] Internal linking failed:", err);
        warnings.push("Intern-linking feilet");
      }

      try {
        const keyword = article.keywords?.split(",")[0]?.trim() || article.title;
        const { enhanceWithExternalLinks } = await import("../anthropic");
        const enhanced = await enhanceWithExternalLinks(currentContent, keyword);
        if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
          const afterCount = (enhanced.content.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;
          const prevCount = (currentContent.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;
          externalAdded = afterCount - prevCount;
          currentContent = enhanced.content;
        }
      } catch (err) {
        console.error("[enhance-links] External linking failed:", err);
        warnings.push("Ekstern-linking feilet");
      }

      await storage.updateArticle(article.id, { content: currentContent });

      const totalInternalLinks = (currentContent.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
      const totalExternalLinks = (currentContent.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;

      res.json({
        content: currentContent,
        internalLinks: totalInternalLinks,
        externalLinks: totalExternalLinks,
        internalAdded,
        externalAdded,
        warnings,
      });
    } catch (error: any) {
      console.error("[enhance-links] Error:", error);
      res.status(500).json({ error: "Kunne ikke forbedre lenker" });
    }
  });

  app.post("/api/articles/:id/publish", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const existing = await storage.getArticleById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      const warnings: string[] = [];

      if (!existing.featuredImageUrl) {
        try {
          const imgResult = await generateArticleFeaturedImage(
            existing.id, existing.title, existing.excerpt, existing.slug, existing.keywords
          );
          if (!imgResult) {
            warnings.push("Publisert uten hovedbilde — bildegenerering feilet");
          }
        } catch (imgErr) {
          console.error("[Publish] Auto-image generation failed:", imgErr);
          warnings.push("Publisert uten hovedbilde — bildegenerering feilet");
        }
      }

      let contentToUpdate = existing.content;
      const hasUnprocessedWidgets = /data-widget="contextual-image"/.test(existing.content);
      if (hasUnprocessedWidgets) {
        try {
          const enriched = await processArticleImages(existing.id, existing.content, existing.slug, existing.title);
          if (enriched !== existing.content) {
            contentToUpdate = enriched;
          }
        } catch (ctxErr) {
          console.error("[Publish] Contextual image processing failed:", ctxErr);
          warnings.push("Noen innholdsbilder kunne ikke genereres");
        }
      }

      const updateData: Record<string, any> = {
        status: "published",
        publishedAt: new Date(),
      };
      if (contentToUpdate !== existing.content) {
        updateData.content = contentToUpdate;
      }
      if (warnings.length === 0) {
        updateData.imageStatus = "complete";
      }

      const article = await storage.updateArticle(req.params.id, updateData);
      invalidateSitemapCache();
      if (article?.slug) {
        pushArticleUrl(article.slug).catch(e => console.error('[IndexNow] Push error:', e));
      }
      res.json({ ...article, warnings: warnings.length > 0 ? warnings : undefined });
    } catch (error) {
      console.error("Kunne ikke publisere artikkel:", error);
      res.status(500).json({ error: "Kunne ikke publisere artikkel" });
    }
  });

  app.post("/api/articles/:id/schedule", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { scheduledAt } = req.body;
      const article = await storage.updateArticle(req.params.id, {
        status: "scheduled",
        scheduledAt: new Date(scheduledAt),
      });
      res.json(article);
    } catch (error) {
      console.error("Kunne ikke planlegge artikkel:", error);
      res.status(500).json({ error: "Kunne ikke planlegge artikkel" });
    }
  });

  app.post("/api/ai/generate-article", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { keyword, targetAudience, tone, length, additionalContext, saveAsDraft } = req.body;
      if (!keyword) {
        return res.status(400).json({ error: "Søkeord er påkrevd" });
      }
      const generated = await generateArticle({ keyword, targetAudience, tone, length, additionalContext });

      if (saveAsDraft !== false) {
        const categoryId = await autoCategorize(generated.title, generated.content, generated.keywords);
        const article = await storage.createArticle({
          title: generated.title,
          slug: generated.slug,
          excerpt: generated.excerpt,
          content: generated.content,
          metaTitle: generated.metaTitle,
          metaDescription: generated.metaDescription,
          keywords: generated.keywords,
          status: "draft",
          imageStatus: "pending",
          ...(categoryId ? { categoryId } : {}),
        });

        let imageStatus: string = "pending";
        const imageWarnings: string[] = [];

        try {
          const featuredResult = await generateArticleFeaturedImage(
            article.id, generated.title, generated.excerpt, generated.slug, generated.keywords
          );
          if (featuredResult) {
            imageStatus = "partial";
          } else {
            imageWarnings.push("Hovedbilde kunne ikke genereres");
          }
        } catch (imgErr) {
          console.error("[AI Generate] Featured image failed:", imgErr);
          imageWarnings.push("Hovedbilde kunne ikke genereres");
        }

        try {
          const enriched = await processArticleImages(article.id, generated.content, generated.slug, generated.title);
          if (enriched !== generated.content) {
            await storage.updateArticle(article.id, { content: enriched });
            generated.content = enriched;
          }
          imageStatus = imageWarnings.length === 0 ? "complete" : "partial";
        } catch (ctxErr) {
          console.error("[AI Generate] Contextual images failed:", ctxErr);
          imageWarnings.push("Innholdsbilder kunne ikke genereres");
          if (imageStatus === "pending") imageStatus = "failed";
        }

        await storage.updateArticle(article.id, { imageStatus });

        const updatedArticle = await storage.getArticleById(article.id);
        return res.json({
          ...generated,
          id: article.id,
          featuredImageUrl: updatedArticle?.featuredImageUrl || null,
          content: updatedArticle?.content || generated.content,
          imageStatus,
          imageWarnings: imageWarnings.length > 0 ? imageWarnings : undefined,
        });
      }

      res.json(generated);
    } catch (error: any) {
      console.error("AI generation error:", error);
      res.status(500).json({ error: "Kunne ikke generere artikkel" });
    }
  });

  app.post("/api/ai/generate-keywords", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { topic, count } = req.body;
      if (!topic) {
        return res.status(400).json({ error: "Emne er påkrevd" });
      }
      const keywords = await generateKeywordSuggestions(topic, count || 10);
      res.json(keywords);
    } catch (error: any) {
      console.error("Keyword generation error:", error);
      res.status(500).json({ error: "Kunne ikke generere søkeord" });
    }
  });

  app.post("/api/ai/improve-article", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { content, instructions } = req.body;
      if (!content || !instructions) {
        return res.status(400).json({ error: "Innhold og instruksjoner er påkrevd" });
      }
      const improved = await improveArticle(content, instructions);
      res.json({ content: improved });
    } catch (error: any) {
      console.error("Article improvement error:", error);
      res.status(500).json({ error: "Kunne ikke forbedre artikkel" });
    }
  });

  app.post("/api/ai/copilot", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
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
      res.status(500).json({ error: "Kunne ikke behandle forespørsel" });
    }
  });

  app.post("/api/ai/audit-log/:id/applied", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      await storage.markAuditLogApplied(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Mark audit log applied error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/ai/audit-logs", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const articleId = req.query.articleId as string | undefined;
      const logs = await storage.getAiAuditLogs({ articleId, limit: 50 });
      res.json(logs);
    } catch (error: any) {
      console.error("Get audit logs error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/ai/generate-cta/:articleId", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.articleId);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      let articleTemplate: string | undefined;
      if (article.planItemId) {
        try {
          const [planItem] = await db.select({ articleTemplate: contentPlanItems.articleTemplate })
            .from(contentPlanItems)
            .where(eq(contentPlanItems.id, article.planItemId));
          if (planItem?.articleTemplate) articleTemplate = planItem.articleTemplate;
        } catch {}
      }
      
      const cta = await generateArticleCTA(
        article.title,
        article.excerpt || "",
        article.content,
        articleTemplate
      );
      
      const updated = await storage.updateArticle(req.params.articleId, {
        ctaHeadline: cta.headline,
        ctaSubheadline: cta.subheadline,
        ctaCallToAction: cta.callToAction,
      });
      
      res.json(updated);
    } catch (error: any) {
      console.error("CTA generation error:", error);
      res.status(500).json({ error: "Kunne ikke generere oppfordring" });
    }
  });

  app.get("/api/keywords", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const { used } = req.query;
      const keywords = await storage.getKeywordSuggestions({
        used: used === "true" ? true : used === "false" ? false : undefined,
      });
      res.json(keywords);
    } catch (error) {
      console.error("Kunne ikke hente søkeord:", error);
      res.status(500).json({ error: "Kunne ikke hente søkeord" });
    }
  });

  app.post("/api/keywords", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = insertKeywordSuggestionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const keyword = await storage.createKeywordSuggestion(parsed.data);
      res.status(201).json(keyword);
    } catch (error) {
      console.error("Kunne ikke opprette søkeord:", error);
      res.status(500).json({ error: "Kunne ikke opprette søkeord" });
    }
  });

  app.post("/api/keywords/:id/use", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      await storage.markKeywordAsUsed(req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Kunne ikke markere søkeord som brukt:", error);
      res.status(500).json({ error: "Kunne ikke markere søkeord som brukt" });
    }
  });

  app.delete("/api/keywords/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteKeywordSuggestion(req.params.id);
      res.status(204).send();
    } catch (error) {
      console.error("Kunne ikke slette søkeord:", error);
      res.status(500).json({ error: "Kunne ikke slette søkeord" });
    }
  });

  app.get("/api/stats", async (req, res) => {
    try {
      const stats = await storage.getArticleStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.post("/api/publish-scheduled", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const count = await storage.publishScheduledArticles();
      res.json({ published: count });
    } catch (error) {
      console.error("Kunne ikke publisere planlagte artikler:", error);
      res.status(500).json({ error: "Kunne ikke publisere planlagte artikler" });
    }
  });

  app.post("/api/articles/bulk/generate-images", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { ids, force } = req.body as { ids?: string[]; force?: boolean };
      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "Ingen artikkel-IDer oppgitt" });
      }

      registerImageGenerationHandler();

      const job = jobQueue.enqueue("image-generation", `Bulk bildegenerering for ${ids.length} artikler`, { ids, force: !!force });
      res.json({ success: true, jobId: job.id, message: `Bildegenerering startet for ${ids.length} artikler` });
    } catch (error) {
      console.error("Kunne ikke kjøre bulk bildegenerering:", error);
      res.status(500).json({ error: "Kunne ikke kjøre bulk bildegenerering" });
    }
  });

  app.post("/api/articles/:id/generate-images", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      const force = req.query.force === "true";
      const results = { featuredImage: false, contextualImages: 0 };
      const warnings: string[] = [];

      if (!article.featuredImageUrl || force) {
        try {
          const imgResult = await generateArticleFeaturedImage(
            article.id, article.title, article.excerpt, article.slug, article.keywords
          );
          if (imgResult) {
            results.featuredImage = true;
          } else {
            warnings.push("Hovedbilde kunne ikke genereres");
          }
        } catch (imgErr) {
          console.error("[GenerateImages] Featured image failed:", imgErr);
          warnings.push("Hovedbilde-generering feilet");
        }
      } else {
        results.featuredImage = true;
      }

      let contentToProcess = article.content;
      if (force) {
        const figureRegex = /<figure[^>]*class="[^"]*contextual-image[^"]*"[^>]*>[\s\S]*?<\/figure>/gi;
        contentToProcess = contentToProcess.replace(figureRegex,
          (match) => {
            const altMatch = match.match(/alt="([^"]*)"/);
            const captionMatch = match.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/);
            const rawAlt = altMatch?.[1] || '';
            const rawCaption = captionMatch?.[1] || '';
            const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const query = (rawAlt || "beauty skincare").replace(/^(Illustrasjon|AI-illustrasjon|AI-generert illustrasjon):\s*/i, "");
            return `<div data-widget="contextual-image" data-query="${escAttr(query)}" data-alt="${escAttr(rawAlt)}" data-caption="${escAttr(rawCaption)}"></div>`;
          }
        );
      }

      const hasUnprocessedWidgets = /data-widget="contextual-image"/.test(contentToProcess);
      if (hasUnprocessedWidgets) {
        try {
          const widgetCount = (contentToProcess.match(/data-widget="contextual-image"/g) || []).length;
          const enriched = await processArticleImages(article.id, contentToProcess, article.slug, article.title);
          if (enriched !== contentToProcess) {
            await storage.updateArticle(article.id, { content: enriched });
            const remaining = (enriched.match(/data-widget="contextual-image"/g) || []).length;
            results.contextualImages = widgetCount - remaining;
          }
        } catch (ctxErr) {
          console.error("[GenerateImages] Contextual images failed:", ctxErr);
          warnings.push("Innholdsbilder kunne ikke genereres");
        }
      }

      const imageStatus = warnings.length === 0 ? "complete" : (results.featuredImage ? "partial" : "failed");
      await storage.updateArticle(article.id, { imageStatus });

      const updated = await storage.getArticleById(article.id);
      res.json({
        success: true,
        results,
        imageStatus,
        featuredImageUrl: updated?.featuredImageUrl || null,
        featuredImageAlt: updated?.featuredImageAlt || null,
        content: updated?.content || null,
        warnings: warnings.length > 0 ? warnings : undefined,
      });
    } catch (error) {
      console.error("Kunne ikke generere bilder:", error);
      res.status(500).json({ error: "Kunne ikke generere bilder" });
    }
  });

  app.post("/api/articles/:id/generate-image-prompt", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const { query, sectionContext, type } = req.body;
      if (!query && type !== "featured") return res.status(400).json({ error: "Søkeord (query) er påkrevd" });

      if (type === "featured") {
        const { generateFeaturedPrompt } = await import("../image-pipeline");
        const prompt = await generateFeaturedPrompt(article.title, article.excerpt, article.keywords);
        return res.json({ prompt });
      }

      const { generateContextualPrompt } = await import("../image-pipeline");
      const prompt = await generateContextualPrompt(article.title, sectionContext || "", query);
      res.json({ prompt });
    } catch (error) {
      console.error("Prompt generation error:", error);
      res.status(500).json({ error: "Kunne ikke generere prompt" });
    }
  });

  app.post("/api/articles/:id/suggest-image-prompt", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const { query, sectionContext, userFeedback, previousPrompt, previousReasoning } = req.body;
      
      const { imagePromptFeedback } = await import("@shared/schema");
      const { desc, eq, and } = await import("drizzle-orm");

      const pastFeedback = await db
        .select({
          suggestedPrompt: imagePromptFeedback.suggestedPrompt,
          reasoning: imagePromptFeedback.reasoning,
          userFeedback: imagePromptFeedback.userFeedback,
          correctedPrompt: imagePromptFeedback.correctedPrompt,
          wasApproved: imagePromptFeedback.wasApproved,
        })
        .from(imagePromptFeedback)
        .where(eq(imagePromptFeedback.articleId, article.id))
        .orderBy(desc(imagePromptFeedback.createdAt))
        .limit(5);

      const globalLearnings = await db
        .select({
          userFeedback: imagePromptFeedback.userFeedback,
          correctedPrompt: imagePromptFeedback.correctedPrompt,
          reasoning: imagePromptFeedback.reasoning,
        })
        .from(imagePromptFeedback)
        .where(
          and(
            eq(imagePromptFeedback.wasApproved, true),
          )
        )
        .orderBy(desc(imagePromptFeedback.createdAt))
        .limit(10);

      const Anthropic = (await import("@anthropic-ai/sdk")).default;
      const anthropic = new Anthropic();
      
      let styleDirective = "";
      try {
        const { pipelineSettings } = await import("@shared/schema");
        const rows = await db.select({ imageStyleDirective: pipelineSettings.imageStyleDirective }).from(pipelineSettings).limit(1);
        styleDirective = rows[0]?.imageStyleDirective || "";
      } catch {}

      let learningBlock = "";
      if (pastFeedback.length > 0) {
        const entries = pastFeedback
          .filter(f => f.userFeedback || f.wasApproved)
          .map(f => {
            let entry = `- Forslag: "${f.suggestedPrompt?.slice(0, 100)}..."`;
            if (f.userFeedback) entry += `\n  Feedback: "${f.userFeedback}"`;
            if (f.correctedPrompt) entry += `\n  Korrigert prompt: "${f.correctedPrompt.slice(0, 100)}..."`;
            if (f.wasApproved) entry += `\n  → GODKJENT`;
            return entry;
          });
        if (entries.length > 0) {
          learningBlock = `\n\nTIDLIGERE FEEDBACK FOR DENNE ARTIKKELEN:\n${entries.join("\n")}`;
        }
      }

      if (globalLearnings.length > 0) {
        const globalEntries = globalLearnings
          .filter(f => f.userFeedback)
          .map(f => `- Feedback: "${f.userFeedback}" → Godkjent prompt: "${f.correctedPrompt?.slice(0, 80) || "original"}..."`)
          .slice(0, 5);
        if (globalEntries.length > 0) {
          learningBlock += `\n\nGENERELLE LÆRDOMMER FRA TIDLIGERE GODKJENTE BILDER:\n${globalEntries.join("\n")}`;
        }
      }

      let feedbackBlock = "";
      if (userFeedback && previousPrompt) {
        feedbackBlock = `\n\nBRUKEREN GA DENNE FEEDBACKEN PÅ FORRIGE FORSLAG:
Forrige prompt: "${previousPrompt}"
Forrige begrunnelse: "${previousReasoning || ""}"
Brukerens feedback: "${userFeedback}"

Du SKAL ta hensyn til denne feedbacken og justere forslaget ditt.`;
      }

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 800,
        messages: [{
          role: "user",
          content: `Du er en kreativ art director for betakaroten.plus — en luksuriøs helse/skjønnhets-blogg.

Analyser artikkelteksten rundt bildeplasseringen og foreslå en billedprompt. Du skal FORKLARE din tankegang.

ARTIKKEL: "${article.title}"
SØKEORD/TEMA: "${query || ""}"
TEKST FØR BILDET: "${(sectionContext || "").slice(0, 600)}"
${styleDirective ? `STILDIREKTIV: ${styleDirective}` : ""}
${learningBlock}${feedbackBlock}

Svar i NØYAKTIG dette JSON-format (ingen annen tekst):
{
  "prompt": "Din engelskspråklige bildebeskrivelse for AI-bildegenerering, 2-4 setninger, spesifikk og unik",
  "reasoning": "Din begrunnelse på norsk, 2-3 setninger. Forklar: 1) Hva i teksten inspirerte valget, 2) Hvorfor dette bildet passer visuelt ved dette punktet i artikkelen, 3) Hvilken stemning/følelse bildet skal formidle"
}`
        }],
      });

      const text = response.content[0].type === "text" ? response.content[0].text.trim() : "";
      
      let parsed;
      try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text);
      } catch {
        parsed = { prompt: text, reasoning: "Kunne ikke analysere AI-respons strukturert." };
      }

      const { buildPhotorealisticPrompt } = await import("../image-pipeline");
      const scenePrompt = parsed.prompt || "";
      const techBase = buildPhotorealisticPrompt(scenePrompt);
      const techOnly = techBase.replace(`Scene: ${scenePrompt}.\n`, "");

      res.json({
        prompt: scenePrompt,
        reasoning: parsed.reasoning || "",
        techBase: techOnly,
      });
    } catch (error) {
      console.error("Suggest image prompt error:", error);
      res.status(500).json({ error: "Kunne ikke generere forslag" });
    }
  });

  app.post("/api/articles/:id/image-prompt-feedback", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { imagePromptFeedback } = await import("@shared/schema");
      const { suggestedPrompt, reasoning, userFeedback, correctedPrompt, wasApproved, sectionContext, originalQuery } = req.body;

      if (!suggestedPrompt || !reasoning) {
        return res.status(400).json({ error: "suggestedPrompt og reasoning er påkrevd" });
      }

      const result = await db.insert(imagePromptFeedback).values({
        articleId: req.params.id,
        sectionContext: sectionContext || null,
        originalQuery: originalQuery || null,
        suggestedPrompt,
        reasoning,
        userFeedback: userFeedback || null,
        correctedPrompt: correctedPrompt || null,
        wasApproved: wasApproved || false,
      }).returning();

      res.json({ saved: true, id: result[0]?.id });
    } catch (error) {
      console.error("Image prompt feedback error:", error);
      res.status(500).json({ error: "Kunne ikke lagre feedback" });
    }
  });

  app.post("/api/articles/:id/generate-image-from-prompt", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const { prompt, query, suffix } = req.body;
      if (!prompt) return res.status(400).json({ error: "Prompt er påkrevd" });

      const { default: OpenAI } = await import("openai");
      const { buildPhotorealisticPrompt, saveImageToStorage } = await import("../image-pipeline");
      
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const safePrompt = buildPhotorealisticPrompt(prompt);
      console.log(`[ImagePreview] Generating from prompt: "${prompt.substring(0, 150)}..."`);

      const response = await openai.images.generate({
        model: "gpt-image-1",
        prompt: safePrompt,
        n: 1,
        size: "1536x1024",
        quality: "high",
      } as any);

      const b64 = response.data?.[0]?.b64_json;
      if (!b64) return res.status(500).json({ error: "Bildegenerering feilet" });

      const buffer = Buffer.from(b64, "base64");
      const altText = query ? `Illustrasjon: ${query}` : `Illustrasjon: ${article.title}`;
      const result = await saveImageToStorage(
        article.id, { buffer, contentType: "image/png" },
        article.slug, article.title, altText,
        suffix || "preview", true
      );

      if (!result) return res.status(500).json({ error: "Kunne ikke lagre bilde" });

      res.json({ url: result.url, alt: result.alt, prompt });
    } catch (error: any) {
      if (error?.code === "content_policy_violation" || error?.message?.includes("content_policy")) {
        return res.status(400).json({ error: "Bildet ble blokkert av innholdsfilter. Prøv en annen prompt." });
      }
      console.error("Image from prompt error:", error);
      res.status(500).json({ error: "Kunne ikke generere bilde" });
    }
  });

  app.post("/api/articles/:id/regenerate-single-image", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const { query, sectionContext } = req.body;
      if (!query) return res.status(400).json({ error: "Søkeord (query) er påkrevd" });

      const { regenerateSingleImage } = await import("../image-pipeline");
      const result = await regenerateSingleImage(
        query, article.id, article.slug,
        article.title, sectionContext || ""
      );

      if (!result) {
        return res.status(500).json({ error: "Kunne ikke generere nytt bilde" });
      }

      res.json({ url: result.url, alt: result.alt });
    } catch (error) {
      console.error("Single image regen error:", error);
      res.status(500).json({ error: "Kunne ikke regenerere bilde" });
    }
  });

  app.get("/api/admin/image-log", requireAdmin, requireSection("innhold"), async (_req: any, res: any) => {
    try {
      const limit = parseInt(_req.query.limit as string) || 50;
      const logs = await getRecentImageLog(Math.min(limit, 200));
      res.json(logs);
    } catch (error) {
      console.error("Image log fetch error:", error);
      res.status(500).json({ error: "Kunne ikke hente bildeoversikt" });
    }
  });

}
