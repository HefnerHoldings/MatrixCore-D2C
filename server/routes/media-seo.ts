import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { clampInt } from "./shared";
import { insertMediaAssetSchema, redirects } from "@shared/schema";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { runScheduleNow } from "../scheduler/index";
import { invalidateSitemapCache } from "../sitemap";

export function registerMediaSeoRoutes(app: Express) {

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

  app.get("/api/keyword-rankings/history/:keyword", requireAdmin, async (req, res) => {
    try {
      const days = parseInt(req.query.days as string) || 90;
      const history = await storage.getKeywordRankingHistory(decodeURIComponent(req.params.keyword), days);
      res.json(history);
    } catch (error) {
      console.error("Keyword ranking history error:", error);
      res.status(500).json({ error: "Could not get keyword ranking history" });
    }
  });

  app.get("/api/keyword-rankings/latest", requireAdmin, async (req, res) => {
    try {
      const allRankings = await storage.getKeywordRankings();
      const latestByKeyword = new Map<string, typeof allRankings[0]>();
      for (const r of allRankings) {
        const key = r.keyword.toLowerCase();
        if (!latestByKeyword.has(key)) {
          latestByKeyword.set(key, r);
        }
      }

      const bestByKeyword = new Map<string, number>();
      for (const r of allRankings) {
        const key = r.keyword.toLowerCase();
        if (r.position !== null) {
          const current = bestByKeyword.get(key);
          if (current === undefined || r.position < current) {
            bestByKeyword.set(key, r.position);
          }
        }
      }

      const result = Array.from(latestByKeyword.values()).map(r => ({
        ...r,
        bestPosition: bestByKeyword.get(r.keyword.toLowerCase()) ?? null,
      }));

      res.json(result);
    } catch (error) {
      console.error("Latest keyword rankings error:", error);
      res.status(500).json({ error: "Could not get latest keyword rankings" });
    }
  });

  app.post("/api/keyword-rankings/check-now", requireAdmin, async (req, res) => {
    try {
      const { processRankTracking } = await import("../scheduler/index");
      processRankTracking().catch(err => console.error("Manual rank check failed:", err));
      res.json({ message: "Rank-sjekk startet i bakgrunnen" });
    } catch (error) {
      console.error("Manual rank check error:", error);
      res.status(500).json({ error: "Could not start rank check" });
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
        // Task #361 — anbefalingsmotoren bør baseres på reell trafikk,
        // ikke admin-browsing.
        const funnelStats = await storage.getFunnelStats(30, { excludeAdmin: true });
        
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

  // Task #333 — sjekk faktisk i `redirects`-tabellen istedenfor å lyve
  // om at "ingen redirect finnes". Returnerer eksisterende redirect-rad
  // (inkl. statuskode + treff-tall) eller exists:false hvis stien ikke
  // har noen aktiv redirect. Må registreres FØR /api/media/:id ellers
  // matcher Express ":id" på "redirect-check".
  app.get("/api/media/redirect-check", requireAdmin, async (req, res) => {
    try {
      const path = typeof req.query.path === "string" ? req.query.path.trim() : "";
      if (!path) {
        return res.status(400).json({
          error: "path er påkrevd",
          code: "missing_path",
        });
      }
      const [row] = await db.select().from(redirects).where(eq(redirects.fromPath, path)).limit(1);
      if (!row) {
        return res.json({ exists: false, path });
      }
      res.json({
        exists: true,
        path,
        redirect: {
          id: row.id,
          fromPath: row.fromPath,
          toPath: row.toPath,
          statusCode: row.statusCode ?? 301,
          isActive: row.isActive ?? true,
          hitCount: row.hitCount ?? 0,
          lastHitAt: row.lastHitAt,
        },
      });
    } catch (error) {
      console.error("[redirect-check] error:", error);
      res.status(500).json({
        error: "Kunne ikke sjekke redirect",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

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
      console.error("Could not fetch media asset:", error);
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
      invalidateSitemapCache();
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
      invalidateSitemapCache();
      res.json({ success: true });
    } catch (error) {
      console.error("Could not delete media asset:", error);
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
      console.error("Could not remove media usage:", error);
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

  app.post("/api/media/generate-image", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.body;
      if (!articleId) {
        return res.status(400).json({ error: "articleId påkrevd" });
      }
      const article = await storage.getArticleById(articleId);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }
      const { generateArticleFeaturedImage } = await import("../image-pipeline");
      const result = await generateArticleFeaturedImage(
        article.id,
        article.title,
        article.excerpt,
        article.slug,
        article.keywords
      );
      if (!result) {
        return res.status(422).json({
          error: "Kunne ikke generere bilde. Sjekk at PEXELS_API_KEY er satt.",
        });
      }
      res.json(result);
    } catch (error) {
      console.error("Image generation error:", error);
      res.status(500).json({ error: "Intern feil ved bildegenerering" });
    }
  });

  // ========== STRUCTURED DATA (JSON-LD) ==========
  
  app.get("/api/structured-data", async (req, res) => {
    try {
      const pageType = req.query.pageType as string | undefined;
      const pagePath = req.query.pagePath as string | undefined;
      
      const data = await storage.getStructuredData({ pageType, pagePath });
      res.json(data);
    } catch (error) {
      console.error("Could not fetch structured data:", error);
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
      console.error("Could not fetch structured data:", error);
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
      console.error("Could not update structured data:", error);
      res.status(500).json({ error: "Could not update structured data" });
    }
  });

  app.delete("/api/structured-data/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteStructuredData(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Could not delete structured data:", error);
      res.status(500).json({ error: "Could not delete structured data" });
    }
  });

  // ========== CONTENT SCHEDULES ==========

  app.get("/api/content-schedules", requireAdmin, async (req, res) => {
    try {
      const schedules = await storage.getContentSchedules();
      res.json(schedules);
    } catch (error) {
      console.error("Kunne ikke hente innholdsplaner:", error);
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
      console.error("Kunne ikke hente innholdsplan:", error);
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
      console.error("Kunne ikke oppdatere innholdsplan:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere innholdsplan" });
    }
  });

  app.delete("/api/content-schedules/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteContentSchedule(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette innholdsplan:", error);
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
      let runs = await storage.getScheduleRuns(scheduleId, limit);
      const needsBackfill = runs
        .filter((r) => r.status === "completed" && r.articleId && r.costActualNok == null)
        .map((r) => r.id);
      if (needsBackfill.length > 0) {
        try {
          await storage.backfillScheduleRunAggregates({ runIds: needsBackfill, limit: needsBackfill.length });
          runs = await storage.getScheduleRuns(scheduleId, limit);
        } catch (aggErr) {
          console.warn("Backfill schedule-runs failed:", aggErr);
        }
      }
      res.json(runs);
    } catch (error) {
      console.error("Kunne ikke hente kjøringslogg:", error);
      res.status(500).json({ error: "Kunne ikke hente kjøringslogg" });
    }
  });

  app.get("/api/admin/schedule-runs/latest", requireAdmin, async (_req, res) => {
    try {
      const latest = await storage.getLatestScheduleRun();
      if (!latest) return res.json(null);
      // Re-aggregate for completed runs that may not yet have aggregated metrics
      // (idempotent and quick).
      if (latest.status === "completed" && latest.articleId) {
        try {
          const refreshed = await storage.aggregateScheduleRun(latest.id);
          return res.json(refreshed ?? latest);
        } catch (aggErr) {
          console.warn("Aggregate latest run failed:", aggErr);
        }
      }
      res.json(latest);
    } catch (error) {
      console.error("Kunne ikke hente siste kjøring:", error);
      res.status(500).json({ error: "Kunne ikke hente siste kjøring" });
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
      console.error("Kunne ikke hente redirects:", error);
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
      console.error("Kunne ikke oppdatere redirect:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere redirect" });
    }
  });

  app.delete("/api/redirects/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteRedirect(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette redirect:", error);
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
      console.error("Server error:", error);
      res.json({ redirect: null });
    }
  });


  const PEXELS_BASE = "https://api.pexels.com";

  app.get("/api/admin/pexels/photos", requireAdmin, async (req, res) => {
    const apiKey = process.env.PEXELS_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "PEXELS_API_KEY er ikke konfigurert" });

    const query = String(req.query.query || "").trim();
    if (!query) return res.status(400).json({ error: "Søkeord er påkrevd" });

    const page = Math.max(1, parseInt(String(req.query.page || "1")));
    const perPage = Math.min(30, Math.max(1, parseInt(String(req.query.per_page || "15"))));
    const orientation = ["landscape", "portrait", "square"].includes(String(req.query.orientation || ""))
      ? String(req.query.orientation) : undefined;

    try {
      const params = new URLSearchParams({ query, page: String(page), per_page: String(perPage) });
      if (orientation) params.set("orientation", orientation);

      const response = await fetch(`${PEXELS_BASE}/v1/search?${params}`, {
        headers: { Authorization: apiKey },
      });
      if (!response.ok) return res.status(response.status).json({ error: `Pexels API feil: ${response.status}` });

      const data = await response.json();
      res.json({
        photos: (data.photos || []).map((p: any) => ({
          id: p.id,
          width: p.width,
          height: p.height,
          url: p.url,
          photographer: p.photographer,
          alt: p.alt || "",
          src: {
            original: p.src?.original,
            large2x: p.src?.large2x,
            large: p.src?.large,
            medium: p.src?.medium,
            small: p.src?.small,
            tiny: p.src?.tiny,
          },
        })),
        totalResults: data.total_results || 0,
        page,
        perPage,
        hasMore: !!data.next_page,
      });
    } catch (error) {
      console.error("[Pexels] Photo search error:", error);
      res.status(500).json({ error: "Kunne ikke søke etter bilder" });
    }
  });

  app.get("/api/admin/pexels/videos", requireAdmin, async (req, res) => {
    const apiKey = process.env.PEXELS_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "PEXELS_API_KEY er ikke konfigurert" });

    const query = String(req.query.query || "").trim();
    if (!query) return res.status(400).json({ error: "Søkeord er påkrevd" });

    const page = Math.max(1, parseInt(String(req.query.page || "1")));
    const perPage = Math.min(30, Math.max(1, parseInt(String(req.query.per_page || "15"))));

    try {
      const params = new URLSearchParams({ query, page: String(page), per_page: String(perPage) });

      const response = await fetch(`${PEXELS_BASE}/videos/search?${params}`, {
        headers: { Authorization: apiKey },
      });
      if (!response.ok) return res.status(response.status).json({ error: `Pexels API feil: ${response.status}` });

      const data = await response.json();
      res.json({
        videos: (data.videos || []).map((v: any) => ({
          id: v.id,
          width: v.width,
          height: v.height,
          url: v.url,
          duration: v.duration,
          user: v.user?.name || "Ukjent",
          image: v.image,
          videoFiles: (v.video_files || [])
            .filter((f: any) => f.quality === "hd" || f.quality === "sd")
            .slice(0, 3)
            .map((f: any) => ({
              id: f.id,
              quality: f.quality,
              width: f.width,
              height: f.height,
              link: f.link,
              fileType: f.file_type,
            })),
        })),
        totalResults: data.total_results || 0,
        page,
        perPage,
        hasMore: !!data.next_page,
      });
    } catch (error) {
      console.error("[Pexels] Video search error:", error);
      res.status(500).json({ error: "Kunne ikke søke etter videoer" });
    }
  });

  const PEXELS_ALLOWED_HOSTS = [
    "images.pexels.com",
    "videos.pexels.com",
    "www.pexels.com",
  ];

  function isPexelsUrl(urlStr: string): boolean {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== "https:") return false;
      return PEXELS_ALLOWED_HOSTS.some(h => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`));
    } catch {
      return false;
    }
  }

  app.post("/api/admin/pexels/download", requireAdmin, async (req, res) => {
    const { url, filename, type, alt, photographer } = req.body;
    if (!url || !filename) return res.status(400).json({ error: "url og filename er påkrevd" });

    if (!isPexelsUrl(url)) {
      return res.status(400).json({ error: "Bare Pexels-URLer er tillatt" });
    }

    const MAX_SIZE = 50 * 1024 * 1024;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!response.ok) return res.status(502).json({ error: `Kunne ikke laste ned fra Pexels: ${response.status}` });

      const contentLength = parseInt(response.headers.get("content-length") || "0");
      if (contentLength > MAX_SIZE) return res.status(413).json({ error: "Filen er for stor (maks 50MB)" });

      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > MAX_SIZE) return res.status(413).json({ error: "Filen er for stor (maks 50MB)" });

      const contentType = response.headers.get("content-type") || (type === "video" ? "video/mp4" : "image/jpeg");

      const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
      const firstPath = publicPaths.split(",")[0]?.trim();
      if (!firstPath) return res.status(500).json({ error: "Object storage ikke konfigurert" });

      const parts = firstPath.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const prefix = parts.slice(1).join("/");

      const { objectStorageClient: osc } = await import("../replit_integrations/object_storage/objectStorage");
      const objectName = `${prefix}/pexels-media/${filename}`;
      const bucket = osc.bucket(bucketName);
      const file = bucket.file(objectName);
      await file.save(buffer, { contentType, metadata: { cacheControl: "public, max-age=31536000" } });

      const publicUrl = `/public/pexels-media/${filename}`;

      const asset = await storage.createMediaAsset({
        type: type === "video" ? "video" : "image",
        filename,
        originalName: filename,
        mimeType: contentType,
        size: buffer.length,
        objectPath: objectName,
        url: publicUrl,
        altText: alt || (photographer ? `Foto av ${photographer}` : null),
        title: photographer ? `Pexels — ${photographer}` : null,
        aiGenerated: false,
      });

      res.json({ publicUrl, filename, size: buffer.length, contentType, asset });
    } catch (error) {
      console.error("[Pexels] Download error:", error);
      res.status(500).json({ error: "Kunne ikke lagre filen" });
    }
  });
}