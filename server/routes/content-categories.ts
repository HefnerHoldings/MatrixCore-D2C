import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { insertArticleSchema, insertCategorySchema } from "@shared/schema";
import { generateArticleFeaturedImage, processArticleImages } from "../image-pipeline";
import { clampInt } from "./shared";
import { logAudit } from "../audit";
import { invalidateSitemapCache } from "../sitemap";
import { notifyContentChange } from "../indexnow";
import { jobQueue } from "../job-queue";
import { logger } from "../logger";
import { invalidateArticleCaches } from "../cache";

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

export async function autoCategorize(title: string, content: string, keywords: string | null): Promise<string | null> {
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

let imageHandlerRegistered = false;
export function registerImageGenerationHandler() {
  if (imageHandlerRegistered) return;
  imageHandlerRegistered = true;
  jobQueue.registerHandler("image-generation", async (job, updateProgress) => {
      const ids = job.data.ids as string[];
      const force = job.data.force as boolean;
      const results: Array<{ id: string; title: string; status: string; featuredImage: boolean; contextualImages: number; warnings?: string[] }> = [];

      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        updateProgress(
          Math.round((i / ids.length) * 100),
          `Behandler artikkel ${i + 1} av ${ids.length}...`,
          {
            phaseLabel: `Artikkel ${i + 1} av ${ids.length}`,
            itemsDone: i,
            itemsTotal: ids.length,
            itemsUnit: "artikler",
          },
        );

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
          logger.error("BulkImages", `Error for article ${id}`, { error: String(err) });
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

export function registerContentCategoryRoutes(app: Express) {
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente kategorier", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kategorier" });
    }
  });

  app.get("/api/categories/tree", async (req, res) => {
    try {
      res.set("Cache-Control", "public, max-age=300");
      const all = await storage.getCategories();
      const visited = new Set<string>();
      const buildTree = (parentId: string | null, depth: number = 0): Array<Record<string, unknown>> => {
        if (depth > 10) return [];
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente kategorihierarki", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente kategori", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kategori" });
    }
  });

  app.get("/api/categories/:id/children", async (req, res) => {
    try {
      const children = await storage.getChildCategories(req.params.id);
      res.json(children);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente underkategorier", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente kategori", { error: String(error) });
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
      invalidateArticleCaches();
      invalidateSitemapCache();
      notifyContentChange([`kategori/${category.slug}`], 'publish').catch(e => logger.error("IndexNow", "category create notify error", { error: String(e) }));
      res.status(201).json(category);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke opprette kategori", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette kategori" });
    }
  });

  const updateCategorySchema = insertCategorySchema.partial().strict();

  app.put("/api/categories/:id", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { id } = req.params;
      
      const parsed = updateCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const updateData = parsed.data;

      if (updateData.name) {
        const existing = await storage.getCategories();
        const duplicateName = existing.find(c => c.name === updateData.name && c.id !== id);
        if (duplicateName) {
          return res.status(400).json({ error: "En kategori med dette navnet finnes allerede" });
        }
      }

      if (updateData.slug) {
        const existingBySlug = await storage.getCategoryBySlug(updateData.slug);
        if (existingBySlug && existingBySlug.id !== id) {
          return res.status(400).json({ error: "En kategori med denne URL-en finnes allerede" });
        }
      }
      
      if (updateData.parentId === id) {
        return res.status(400).json({ error: "En kategori kan ikke være sin egen forelder" });
      }
      
      if (updateData.parentId) {
        const parent = await storage.getCategoryById(updateData.parentId);
        if (!parent) {
          return res.status(400).json({ error: "Hovedkategori finnes ikke" });
        }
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
      invalidateArticleCaches();
      invalidateSitemapCache();
      const categorySlugs = [`kategori/${category.slug}`];
      if (existingCategory && existingCategory.slug !== category.slug) {
        categorySlugs.push(`kategori/${existingCategory.slug}`);
      }
      notifyContentChange(categorySlugs, 'update').catch(e => logger.error("IndexNow", "category update notify error", { error: String(e) }));
      res.json(category);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke oppdatere kategori", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere kategori" });
    }
  });

  app.delete("/api/categories/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteCategory(req.params.id);
      logAudit(req, "delete", "category", req.params.id);
      res.status(204).send();
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke slette kategori", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette kategori" });
    }
  });

  app.get("/api/articles", async (req, res) => {
    try {
      const { status, categoryId, limit } = req.query;
      if (status === 'published') {
        res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=30');
      }
      const articles = await storage.getArticlesSummary({
        status: status as string | undefined,
        categoryId: categoryId as string | undefined,
        limit: limit ? clampInt(limit as string | undefined, 100, 1, 1000) : undefined,
      });
      res.json(articles);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente artikler", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente artikler" });
    }
  });

  app.get("/api/articles/exists/:slug", async (req, res) => {
    try {
      const article = await storage.getArticleBySlug(req.params.slug, false);
      res.json({ exists: !!article });
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke sjekke artikkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke sjekke artikkel" });
    }
  });

  app.get("/api/categories/exists/:slug", async (req, res) => {
    try {
      const category = await storage.getCategoryBySlug(req.params.slug);
      res.json({ exists: !!category });
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke sjekke kategori", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke sjekke kategori" });
    }
  });

  app.get("/api/articles/by-slug/:slug", async (req, res) => {
    try {
      const article = await storage.getArticleBySlug(req.params.slug);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      storage.incrementArticleViews(article.id).catch(() => {});
      res.json(article);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente artikkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente artikkel" });
    }
  });

  app.get("/api/articles/deleted", requireAdmin, async (_req, res) => {
    try {
      const deletedArticles = await storage.getDeletedArticlesSummary();
      res.json(deletedArticles);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente slettede artikler", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente slettede artikler" });
    }
  });

  app.get("/api/articles/by-category/:categorySlug", async (req, res) => {
    try {
      const articles = await storage.getArticlesByCategorySummary(req.params.categorySlug);
      res.json(articles);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente artikler", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente artikkel", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke opprette artikkel", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Auto-categorize error", { error: String(error) });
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
      
      const existingArticle = await storage.getArticleById(req.params.id);
      if (existingArticle && parsed.data.slug && parsed.data.slug !== existingArticle.slug) {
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

      // Task #1086 — Auto-re-push til kopier som har auto_repush=true.
      // Fire-and-forget: en feil her skal ikke ta ned PUT-responsen til
      // editor; helper-en logger selv eventuelle feil per kopi.
      import("../services/cross-front-auto-repush").then(({ autoRepushArticle }) => {
        autoRepushArticle(req, req.params.id).catch(e =>
          logger.error("CrossFrontAutoRepush", "Auto-repush trigger failed", { error: String(e) }));
      }).catch(e => logger.error("CrossFrontAutoRepush", "Import failed", { error: String(e) }));
      
      if (parsed.data.featuredImageUrl && existingArticle && article) {
        if (existingArticle.featuredImageUrl && existingArticle.featuredImageUrl !== parsed.data.featuredImageUrl) {
          const oldAssets = await storage.getMediaAssets({ search: existingArticle.featuredImageUrl, limit: 1 });
          if (oldAssets.length > 0) {
            await storage.removeMediaUsage(oldAssets[0].id, article.id, 'article');
          }
        }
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
        invalidateArticleCaches();
      invalidateSitemapCache();
        if (parsed.data.status === "published" && article?.slug) {
          notifyContentChange([article.slug], 'publish').catch(e => logger.error("IndexNow", "publish notify error", { error: String(e) }));
        }
        if ((parsed.data.status === 'archived' || parsed.data.status === 'draft') && existingArticle?.status === 'published' && existingArticle?.slug) {
          notifyContentChange([existingArticle.slug], 'unpublish').catch(e => logger.error("IndexNow", "unpublish notify error", { error: String(e) }));
        }
      } else {
        logAudit(req, "update", "article", req.params.id, { title: article?.title });
        if (existingArticle?.status === 'published' && article?.slug) {
          const contentFieldsChanged = parsed.data.content !== undefined || parsed.data.title !== undefined || parsed.data.slug !== undefined || parsed.data.excerpt !== undefined || parsed.data.featuredImageUrl !== undefined;
          if (contentFieldsChanged) {
            invalidateArticleCaches();
      invalidateSitemapCache();
          }
          const slugsToNotify: string[] = [article.slug];
          if (parsed.data.slug && existingArticle.slug !== parsed.data.slug) {
            slugsToNotify.push(existingArticle.slug);
          }
          notifyContentChange(slugsToNotify, 'update').catch(e => logger.error("IndexNow", "update notify error", { error: String(e) }));
        }
      }
      res.json(article);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke oppdatere artikkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere artikkel" });
    }
  });

  app.delete("/api/articles/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      const existing = await storage.getArticleById(req.params.id);
      await storage.deleteArticle(req.params.id);
      logAudit(req, "soft_delete", "article", req.params.id, { title: existing?.title });
      if (existing?.slug && (existing.status === 'published' || existing.publishedAt)) {
        invalidateArticleCaches();
      invalidateSitemapCache();
        notifyContentChange([existing.slug], 'delete').catch(e => logger.error("IndexNow", "delete notify error", { error: String(e) }));
      }
      res.json({ success: true, deletedAt: new Date().toISOString() });
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke slette artikkel", { error: String(error) });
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
        invalidateArticleCaches();
      invalidateSitemapCache();
        notifyContentChange([restored.slug], 'publish').catch(e => logger.error("IndexNow", "restore notify error", { error: String(e) }));
      }
      res.json(restored);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke gjenopprette artikkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke gjenopprette artikkel" });
    }
  });

  app.delete("/api/articles/:id/permanent", requireAdmin, async (req, res) => {
    try {
      const existing = await storage.getArticleById(req.params.id);
      await storage.permanentlyDeleteArticle(req.params.id);
      logAudit(req, "permanent_delete", "article", req.params.id, { title: existing?.title });
      res.status(204).send();
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke permanent slette artikkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke permanent slette artikkel" });
    }
  });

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
          } catch (e: unknown) { logger.warn("ContentCategories", "Optional lookup failed", { error: String(e) }); }
        }
        if (publishedSlugs.length > 0) {
          const { notifyContentChange } = await import('../indexnow');
          notifyContentChange(publishedSlugs, 'publish').catch(e => logger.error("IndexNow", "bulk publish error", { error: String(e) }));
        }
      }
      res.json({ success: true, updated, warnings: Object.keys(allWarnings).length > 0 ? allWarnings : undefined });
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke publisere artikler", { error: String(error) });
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
        invalidateArticleCaches();
      invalidateSitemapCache();
        notifyContentChange(archivedSlugs, 'unpublish').catch(e => logger.error("IndexNow", "bulk archive notify error", { error: String(e) }));
      }
      res.json({ success: true, updated });
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke arkivere artikler", { error: String(error) });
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
        invalidateArticleCaches();
      invalidateSitemapCache();
        notifyContentChange(deletedSlugs, 'delete').catch(e => logger.error("IndexNow", "bulk delete notify error", { error: String(e) }));
      }
      res.json({ success: true, deleted });
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke slette artikler", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette artikler" });
    }
  });

  app.get("/api/articles/:id/versions", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const versions = await storage.getArticleVersions(req.params.id);
      res.json(versions);
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke hente versjoner", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke opprette versjon", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentCategories", "Kunne ikke gjenopprette versjon", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke gjenopprette versjon" });
    }
  });

}
