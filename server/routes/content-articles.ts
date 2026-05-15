import type { Express } from "express";
import { storage } from "../storage";
import { db } from "../db";
import { requireAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { insertKeywordSuggestionSchema, contentPlanItems, articles, categories, pageViews, conversions } from "@shared/schema";
import type { NoveltyReport } from "@shared/schema";
import { generateArticle, generateKeywordSuggestions, improveArticle, generateArticleCTA, copilotChat } from "../anthropic";
import { generateArticleFeaturedImage, processArticleImages, processArticleImagesV2, shouldUseVisualEngineV2, getRecentImageLog } from "../image-pipeline";
import { imageVariants, imageLog, pipelineSettings } from "@shared/schema";
import { and, desc, eq, sql, count, gte, isNotNull, inArray } from "drizzle-orm";
import { invalidateSitemapCache } from "../sitemap";
import { pushArticleUrl, notifyContentChange } from "../indexnow";
import { callAI } from "../anthropic/client";
import { jobQueue } from "../job-queue";
import { logger } from "../logger";
import { autoCategorize, registerImageGenerationHandler } from "./content-categories";
import { invalidateArticleCaches } from "../cache";
import { invalidateArticleSuggestions } from "./admin-articles-suggestions";
import { autoTrackArticleKeywords } from "./seo-tools";

export function registerContentArticleRoutes(app: Express) {

  // Content hub stats — totals, queue, review backlog, last publish
  // Task #2087 — én DB-roundtrip: COUNT(*) FILTER (WHERE …) for alle
  // tellere + scalar subquery (ORDER BY published_at DESC LIMIT 1) som
  // returnerer siste publiserte artikkel som JSON-objekt i samme rad.
  // Subquery er dekket av indeks på (status, published_at DESC) og koster
  // én indeks-LIMIT 1; aggregeringen kjører i samme plan.
  app.get("/api/admin/content/stats", requireAdmin, async (_req, res) => {
    try {
      const result = await db.execute<{
        total: number | string;
        published: number | string;
        drafts: number | string;
        queued: number | string;
        needs_review: number | string;
        last_published: { title: string; slug: string; publishedAt: string | null } | null;
      }>(sql`
        SELECT
          COUNT(*)::int                                                    AS total,
          COUNT(*) FILTER (WHERE ${articles.status} = 'published')::int    AS published,
          COUNT(*) FILTER (WHERE ${articles.status} = 'draft')::int        AS drafts,
          COUNT(*) FILTER (WHERE ${articles.status} = 'scheduled')::int    AS queued,
          COUNT(*) FILTER (WHERE ${articles.reviewStatus} = 'pending')::int AS needs_review,
          (
            SELECT json_build_object(
              'title', lp.title,
              'slug', lp.slug,
              'publishedAt', lp.published_at
            )
            FROM ${articles} lp
            WHERE lp.status = 'published'
            ORDER BY lp.published_at DESC NULLS LAST
            LIMIT 1
          ) AS last_published
        FROM ${articles}
      `);
      const row = result.rows[0];
      const lp = row?.last_published ?? null;

      res.json({
        totalArticles: Number(row?.total ?? 0),
        published: Number(row?.published ?? 0),
        drafts: Number(row?.drafts ?? 0),
        queued: Number(row?.queued ?? 0),
        needsReview: Number(row?.needs_review ?? 0),
        lastPublished: lp
          ? {
              title: lp.title,
              slug: lp.slug,
              publishedAt: lp.publishedAt
                ? new Date(lp.publishedAt).toISOString()
                : null,
            }
          : null,
      });
    } catch (error) {
      console.error("Content stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente innholdsstatistikk" });
    }
  });

  // Task #2086 — Aggregert kvalitets-rapport for én artikkel.
  // Brukes av ArtikkelEditorFullskjerm sitt høyre-panel slik at panelet
  // viser samme svakhets-typer som novelty/widget-engine ellers eksponerer
  // i stedet for hardkodede mock-fixturer pr. id 0..11.
  app.get("/api/admin/articles/:id/quality", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      type Alvor = "advarsel" | "info" | "ok";
      const weaknesses: { tittel: string; sub: string; alvor: Alvor }[] = [];

      const html = article.content || "";
      const internalLinks = (html.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
      const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;

      if (article.featuredImageUrl && !(article.featuredImageAlt && article.featuredImageAlt.trim().length >= 10)) {
        weaknesses.push({
          tittel: "Hovedbildet mangler god alt-tekst",
          sub: "Skriv en beskrivende alt-tekst på minst 10 tegn for SEO og tilgjengelighet",
          alvor: "advarsel",
        });
      }

      if (internalLinks === 0) {
        weaknesses.push({
          tittel: "Mangler interne lenker",
          sub: "Lenk til relaterte artikler eller produkter for bedre SEO",
          alvor: "advarsel",
        });
      }

      if (!article.metaDescription || article.metaDescription.trim().length < 100) {
        weaknesses.push({
          tittel: "Meta-beskrivelse er kort eller mangler",
          sub: "Skriv 140–160 tegn som lokker til klikk fra søk",
          alvor: "info",
        });
      } else if (article.metaDescription.length > 170) {
        weaknesses.push({
          tittel: "Meta-beskrivelse for lang",
          sub: `${article.metaDescription.length} tegn — anbefalt under 160`,
          alvor: "advarsel",
        });
      }

      if (wordCount > 0 && wordCount < 600) {
        weaknesses.push({
          tittel: "Lav lesetid",
          sub: `Kun ~${wordCount} ord — minimum 600 anbefales for SEO-konkurransedyktighet`,
          alvor: "advarsel",
        });
      } else if (wordCount === 0) {
        weaknesses.push({
          tittel: "Tom artikkel",
          sub: "Skriv minst 100 ord før kvalitets-AI kan analysere",
          alvor: "info",
        });
      }

      const novelty = (article.noveltyReport as NoveltyReport | null) ?? null;
      if (novelty?.status === "red") {
        weaknesses.push({
          tittel: "Høy likhet til eksisterende innhold",
          sub: novelty.suggestion ?? "Vurder å skrive om intro og konklusjon for å øke unikhet",
          alvor: "advarsel",
        });
      } else if (novelty?.status === "yellow") {
        weaknesses.push({
          tittel: "Noe likhet til eksisterende innhold",
          sub: novelty.suggestion ?? "Vurder å variere språk og vinkling",
          alvor: "info",
        });
      }

      let score = 0;
      if (typeof article.aiQualityScore === "number") score = article.aiQualityScore;
      else if (typeof article.seoScore === "number") score = article.seoScore;
      else if (novelty) score = Math.round((1 - Math.min(1, Math.max(0, novelty.score))) * 100);

      const tone: "ok" | "warn" | "low" = score >= 80 ? "ok" : score >= 60 ? "warn" : score > 0 ? "low" : "low";
      const toneText =
        score === 0 ? "Ikke analysert ennå" :
        score >= 80 ? "Utmerket kvalitet" :
        score >= 60 ? "Trenger gjennomgang" :
        "Trenger fullføring";

      res.json({
        qualityScore: score,
        qualityTone: tone,
        qualityText: toneText,
        weaknesses,
        wordCount,
        internalLinks,
        novelty: novelty
          ? { status: novelty.status, score: novelty.score, suggestion: novelty.suggestion ?? null }
          : null,
        lastSavedAt: article.updatedAt instanceof Date
          ? article.updatedAt.toISOString()
          : (article.updatedAt ?? null),
      });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Quality fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kvalitets-data" });
    }
  });

  app.post("/api/ai/suggest-links", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const { content, articleId } = req.body;
      if (!content || content.length < 100) {
        return res.json({ suggestions: [] });
      }

      const articles = await storage.getArticlesSummary({ status: "published", limit: 100 });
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

      const aiResult = await callAI({
        model: "claude-sonnet-4-20250514",
        maxTokens: 1000,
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

      if (!aiResult.text) {
        return res.json({ suggestions: [] });
      }

      try {
        const raw = JSON.parse(aiResult.text);
        const suggestions = (Array.isArray(raw) ? raw : []).map((s: Record<string, unknown>) => ({
          title: String(s.title || ''),
          slug: String(s.slug || ''),
          url: s.slug ? `/blogg/${String(s.slug).replace(/^\/?(blogg\/)?/, '')}` : String(s.url || '/'),
          anchor: String(s.anchor || s.title || ''),
          relevance: String(s.relevance || ''),
        })).filter((s: { title: string; slug: string }) => s.title && s.slug);
        res.json({ suggestions });
      } catch (parseError) {
        res.json({ suggestions: [] });
      }
    } catch (error: unknown) {
      logger.error("ContentArticles", "Link suggestion error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere lenkeforslag" });
    }
  });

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
        logger.error("ContentArticles", "Internal linking failed", { error: String(err) });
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
        logger.error("ContentArticles", "External linking failed", { error: String(err) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Enhance links error", { error: String(error) });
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
          logger.error("ContentArticles", "Auto-image generation failed on publish", { error: String(imgErr) });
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
          logger.error("ContentArticles", "Contextual image processing failed on publish", { error: String(ctxErr) });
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
      invalidateArticleCaches();
      invalidateSitemapCache();
      // Task #2202 — tøm AI-forslag-cachen for artikkelen ved publisering
      // (innholdet kan ha endret seg siden forslagene ble generert).
      invalidateArticleSuggestions(req.params.id).catch((err) =>
        logger.error("ContentArticles", "Suggestion cache invalidate failed", { error: String(err) }),
      );
      if (article?.slug) {
        pushArticleUrl(article.slug).catch(e => logger.error("IndexNow", "Push error", { error: String(e) }));
      }

      if (article) {
        autoTrackArticleKeywords(article.id, article.searchPhrase || null, article.keywords || null)
          .catch(e => logger.error("SEOTools", "Auto-track keywords failed", { error: String(e) }));

        // Task #733 — Arve frontId fra artikkelen slik at auto-genererte
        // kampanjeutkast havner på samme front (partner-front eller
        // default), ikke alltid default-fronten.
        import("../services/campaign-draft-service").then(({ generateCampaignDraftFromArticle }) => {
          generateCampaignDraftFromArticle({
            id: article.id,
            title: article.title,
            keywords: article.keywords || null,
            excerpt: article.excerpt || null,
            content: article.content || "",
            slug: article.slug,
            frontId: article.frontId ?? null,
          }).catch(e => logger.error("CampaignDraft", "Auto-generation failed", { error: String(e) }));
        }).catch(e => logger.error("CampaignDraft", "Import failed", { error: String(e) }));
      }

      res.json({ ...article, warnings: warnings.length > 0 ? warnings : undefined });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke publisere artikkel", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke planlegge artikkel", { error: String(error) });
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
        // Task #2414 — logg human-pass-diff for tilbakestilling fra historikken.
        let humanPassAuditId: string | null = null;
        if (generated.humanPassDiff) {
          try {
            const { logHumanPassAudit } = await import("../services/content-human-pass");
            humanPassAuditId = await logHumanPassAudit({
              articleId: article.id,
              diff: generated.humanPassDiff,
              source: "ai_generate_article",
            });
          } catch (e: unknown) { logger.warn("ContentArticles", "Human-pass audit log failed", { error: String(e) }); }
        }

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
          logger.error("ContentArticles", "Featured image failed during AI generate", { error: String(imgErr) });
          imageWarnings.push("Hovedbilde kunne ikke genereres");
        }

        try {
          const enriched = await processArticleImages(article.id, generated.content, generated.slug, generated.title);
          if (enriched !== generated.content) {
            await storage.updateArticle(article.id, { content: enriched });
            generated.content = enriched;
          }
          imageStatus = imageWarnings.length === 0 ? "complete" : "partial";
          // Task #2414 — synk human-pass-audit-rad mot endelig (mulig
          // bilde-berikede) content så rollback-eksakt-match-sjekken funker.
          if (humanPassAuditId) {
            try {
              const { updateHumanPassAuditFinalContent } = await import("../services/content-human-pass");
              await updateHumanPassAuditFinalContent(humanPassAuditId, generated.content);
            } catch (e: unknown) { logger.warn("ContentArticles", "Human-pass audit sync failed", { error: String(e) }); }
          }
        } catch (ctxErr) {
          logger.error("ContentArticles", "Contextual images failed during AI generate", { error: String(ctxErr) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "AI generation error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Keyword generation error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Article improvement error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Copilot chat error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke behandle forespørsel" });
    }
  });

  app.post("/api/ai/audit-log/:id/applied", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      await storage.markAuditLogApplied(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Mark audit log applied error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/ai/audit-logs", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const articleId = req.query.articleId as string | undefined;
      const logs = await storage.getAiAuditLogs({ articleId, limit: 50 });
      res.json(logs);
    } catch (error: unknown) {
      logger.error("ContentArticles", "Get audit logs error", { error: String(error) });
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
        } catch (e: unknown) { logger.warn("ContentArticles", "Optional operation failed", { error: String(e) }); }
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "CTA generation error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke hente søkeord", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke opprette søkeord", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette søkeord" });
    }
  });

  app.post("/api/keywords/:id/use", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      await storage.markKeywordAsUsed(req.params.id);
      res.status(204).send();
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke markere søkeord som brukt", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke markere søkeord som brukt" });
    }
  });

  app.delete("/api/keywords/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteKeywordSuggestion(req.params.id);
      res.status(204).send();
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke slette søkeord", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette søkeord" });
    }
  });

  app.get("/api/stats", async (req, res) => {
    try {
      const stats = await storage.getArticleStats();
      res.json(stats);
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke hente statistikk", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.post("/api/publish-scheduled", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const count = await storage.publishScheduledArticles();
      res.json({ published: count });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke publisere planlagte artikler", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke publisere planlagte artikler" });
    }
  });

  // Task #2096 — Standalone hero/illustrasjon-generering uten å være
  // bundet til en spesifikk artikkel. Brukes av "Generer innhold"-modalen
  // i Innholds-studio når redaktøren velger "Bilde / hero" + et emne.
  // Resultatet havner i media-biblioteket (createMediaAsset) og URL-en
  // returneres så modalen kan vise lenken inline.
  app.post("/api/admin/standalone-image/generate", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
      if (!subject) return res.status(400).json({ error: "Emne er påkrevd" });

      const { default: OpenAI } = await import("openai");
      const { buildPhotorealisticPrompt, saveImageToStorage } = await import("../image-pipeline");

      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return res.status(503).json({ error: "OPENAI_API_KEY mangler — kan ikke generere bilde" });

      const openai = new OpenAI({ apiKey });
      const safePrompt = buildPhotorealisticPrompt(`Editorial lifestyle hero photograph related to: ${subject}. Luxury aesthetic, warm natural lighting, premium feel`);
      logger.info("StandaloneImage", `Generating hero for subject: "${subject.substring(0, 150)}"`);

      const response = await openai.images.generate({
        model: "gpt-image-1",
        prompt: safePrompt,
        n: 1,
        size: "1536x1024",
        quality: "high",
      });

      const respData = response as unknown as { data?: Array<{ b64_json?: string }> };
      const b64 = respData.data?.[0]?.b64_json;
      if (!b64) return res.status(500).json({ error: "Bildegenerering feilet" });

      const buffer = Buffer.from(b64, "base64");
      const altText = `Illustrasjon: ${subject}`;
      const syntheticId = `standalone-${Date.now().toString(36)}`;
      const result = await saveImageToStorage(
        syntheticId,
        { buffer, contentType: "image/png" },
        null,
        subject,
        altText,
        "hero",
        true,
      );

      if (!result) return res.status(500).json({ error: "Kunne ikke lagre bilde" });

      res.json({ url: result.url, alt: result.alt, subject });
    } catch (error: unknown) {
      const errObj = error as { code?: string; message?: string } | null;
      if (errObj?.code === "content_policy_violation" || (errObj?.message ?? "").includes("content_policy")) {
        return res.status(400).json({ error: "Bildet ble blokkert av innholdsfilter. Prøv et annet emne." });
      }
      logger.error("StandaloneImage", "Generation failed", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere bilde" });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke kjøre bulk bildegenerering", { error: String(error) });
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
          logger.error("ContentArticles", "Featured image failed", { error: String(imgErr) });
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
          logger.error("ContentArticles", "Contextual images failed", { error: String(ctxErr) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Kunne ikke generere bilder", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere bilder" });
    }
  });

  // ─── Visual Engine V2 routes ──────────────────────────────────────────
  app.get("/api/articles/:id/image-variants", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const variants = await db
        .select()
        .from(imageVariants)
        .where(eq(imageVariants.articleId, req.params.id))
        .orderBy(imageVariants.sectionIndex, desc(imageVariants.qualityScore));

      const sections = new Map<number, any>();
      for (const v of variants) {
        const idx = v.sectionIndex;
        if (!sections.has(idx)) {
          sections.set(idx, {
            sectionIndex: idx,
            sectionHeading: v.sectionHeading,
            variants: [],
          });
        }
        sections.get(idx)!.variants.push(v);
      }

      const settings = await shouldUseVisualEngineV2(req.params.id);
      res.json({
        articleId: req.params.id,
        engineEnabled: settings.enabled,
        engineSource: settings.source,
        engineVariants: settings.variants,
        similarityThreshold: settings.similarityThreshold,
        articleOverride: article.useVisualEngineV2Override ?? null,
        articleVariantsOverride: article.visualEngineV2VariantsOverride ?? null,
        sections: Array.from(sections.values()).sort((a, b) => a.sectionIndex - b.sectionIndex),
      });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Image variants list failed", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente bildevarianter" });
    }
  });

  app.post("/api/articles/:id/image-variants/:variantId/select", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const [variant] = await db
        .select()
        .from(imageVariants)
        .where(and(eq(imageVariants.id, req.params.variantId), eq(imageVariants.articleId, req.params.id)))
        .limit(1);

      if (!variant) return res.status(404).json({ error: "Variant ikke funnet" });

      await db
        .update(imageVariants)
        .set({ isSelected: false })
        .where(and(eq(imageVariants.articleId, req.params.id), eq(imageVariants.sectionIndex, variant.sectionIndex)));

      await db
        .update(imageVariants)
        .set({ isSelected: true })
        .where(eq(imageVariants.id, variant.id));

      // Hero (featured) variant: update articles.featuredImageUrl/featuredImageAlt instead of touching content HTML
      if (variant.imageType === "featured") {
        await storage.updateArticle(article.id, {
          featuredImageUrl: variant.imageUrl,
          featuredImageAlt: variant.altText || `Illustrasjon: ${article.title}`,
        });
        await invalidateArticleCaches();
        return res.json({ success: true, variantId: variant.id, imageUrl: variant.imageUrl, imageType: "featured" });
      }

      const sectionVariants = await db
        .select()
        .from(imageVariants)
        .where(and(eq(imageVariants.articleId, req.params.id), eq(imageVariants.sectionIndex, variant.sectionIndex)));

      const otherUrls = sectionVariants
        .filter(v => v.id !== variant.id)
        .map(v => v.imageUrl);

      let updatedContent = article.content;
      const figureRegex = /<figure[^>]*data-variant-section="(\d+)"[^>]*>([\s\S]*?)<\/figure>/gi;
      updatedContent = updatedContent.replace(figureRegex, (match, secIdxStr) => {
        const secIdx = parseInt(secIdxStr, 10);
        if (secIdx !== variant.sectionIndex) return match;
        const captionMatch = match.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/);
        const caption = captionMatch ? captionMatch[1] : '';
        return `<figure class="contextual-image" data-variant-section="${variant.sectionIndex}" style="margin: 2rem 0;"><img src="${variant.imageUrl}" alt="${variant.altText || ''}" loading="lazy" style="width: 100%;" />${caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${caption}</figcaption>` : ''}</figure>`;
      });

      // Fallback: if no data-variant-section markup exists, replace any figure containing one of the other variant URLs
      if (updatedContent === article.content && otherUrls.length > 0) {
        for (const url of otherUrls) {
          const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`<figure[^>]*class="[^"]*contextual-image[^"]*"[^>]*>\\s*<img[^>]*src="${escaped}"[^>]*>([\\s\\S]*?)<\\/figure>`, 'i');
          updatedContent = updatedContent.replace(re, (match, rest) => {
            const captionMatch = match.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/);
            const caption = captionMatch ? captionMatch[1] : '';
            return `<figure class="contextual-image" data-variant-section="${variant.sectionIndex}" style="margin: 2rem 0;"><img src="${variant.imageUrl}" alt="${variant.altText || ''}" loading="lazy" style="width: 100%;" />${caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${caption}</figcaption>` : ''}</figure>`;
          });
        }
      }

      if (updatedContent !== article.content) {
        await storage.updateArticle(article.id, { content: updatedContent });
        await invalidateArticleCaches();
      }

      res.json({ success: true, variantId: variant.id, imageUrl: variant.imageUrl });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Variant select failed", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke bytte variant" });
    }
  });

  // Task #34 — Per-artikkel-overstyring av Bilde-AI 2.0.
  // null = følg global; true/false = tving av/på kun for denne artikkelen.
  app.patch("/api/articles/:id/visual-engine-override", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const { override, variants } = req.body ?? {};
      if (override !== null && typeof override !== "boolean") {
        return res.status(400).json({ error: "override må være true, false eller null" });
      }
      let variantsValue: number | null = null;
      if (variants !== undefined && variants !== null) {
        const n = Number(variants);
        if (!Number.isFinite(n) || n < 1 || n > 5) {
          return res.status(400).json({ error: "variants må være et tall mellom 1 og 5" });
        }
        variantsValue = Math.round(n);
      }

      await storage.updateArticle(req.params.id, {
        useVisualEngineV2Override: override,
        visualEngineV2VariantsOverride: override === true ? variantsValue : null,
      });

      const settings = await shouldUseVisualEngineV2(req.params.id);
      res.json({
        success: true,
        articleOverride: override,
        articleVariantsOverride: override === true ? variantsValue : null,
        engineEnabled: settings.enabled,
        engineSource: settings.source,
        engineVariants: settings.variants,
      });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Visual engine override update failed", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere Bilde-AI-overstyring" });
    }
  });

  app.post("/api/articles/:id/regenerate-images-v2", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const article = await storage.getArticleById(req.params.id);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      let contentToProcess = article.content;
      const figureRegex = /<figure[^>]*class="[^"]*contextual-image[^"]*"[^>]*>[\s\S]*?<\/figure>/gi;
      contentToProcess = contentToProcess.replace(figureRegex, (match) => {
        const altMatch = match.match(/alt="([^"]*)"/);
        const captionMatch = match.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/);
        const rawAlt = altMatch?.[1] || '';
        const rawCaption = captionMatch?.[1] || '';
        const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const query = (rawAlt || "lifestyle").replace(/^(Illustrasjon|AI-illustrasjon|AI-generert illustrasjon):\s*/i, "");
        return `<div data-widget="contextual-image" data-query="${escAttr(query)}" data-alt="${escAttr(rawAlt)}" data-caption="${escAttr(rawCaption)}"></div>`;
      });

      const { generateFeaturedImageV2 } = await import("../image-pipeline");
      const [enriched, heroResult] = await Promise.all([
        processArticleImagesV2(article.id, contentToProcess, article.slug, article.title),
        generateFeaturedImageV2(article.id, article.title, article.excerpt, article.slug, article.keywords),
      ]);
      if (enriched !== contentToProcess) {
        await storage.updateArticle(article.id, { content: enriched, imageStatus: "complete" });
        await invalidateArticleCaches();
      }

      const updated = await storage.getArticleById(article.id);
      res.json({
        success: true,
        content: updated?.content || null,
        featuredImageUrl: updated?.featuredImageUrl || null,
        featuredImageAlt: updated?.featuredImageAlt || null,
        heroRegenerated: !!heroResult,
      });
    } catch (error: unknown) {
      logger.error("ContentArticles", "V2 regen failed", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke regenerere bilder (V2)" });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Prompt generation error", { error: String(error) });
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

      let styleDirective = "";
      try {
        const { pipelineSettings } = await import("@shared/schema");
        const rows = await db.select({ imageStyleDirective: pipelineSettings.imageStyleDirective }).from(pipelineSettings).limit(1);
        styleDirective = rows[0]?.imageStyleDirective || "";
      } catch (e: unknown) { logger.warn("ContentArticles", "Optional operation failed", { error: String(e) }); }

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

      const aiResult = await callAI({
        model: "claude-sonnet-4-20250514",
        maxTokens: 800,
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

      const text = aiResult.text.trim();
      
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Suggest image prompt error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Image prompt feedback error", { error: String(error) });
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
      logger.info("ImagePreview", `Generating from prompt: "${prompt.substring(0, 150)}..."`);

      const response = await openai.images.generate({
        model: "gpt-image-1",
        prompt: safePrompt,
        n: 1,
        size: "1536x1024",
        quality: "high",
      });

      const respData = response as unknown as { data?: Array<{ b64_json?: string }> };
      const b64 = respData.data?.[0]?.b64_json;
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
    } catch (error: unknown) {
      if (error && typeof error === 'object' && 'code' in error && ((error as Record<string, unknown>).code === "content_policy_violation" || String((error as Record<string, unknown>).message || "").includes("content_policy"))) {
        return res.status(400).json({ error: "Bildet ble blokkert av innholdsfilter. Prøv en annen prompt." });
      }
      logger.error("ContentArticles", "Image from prompt error", { error: String(error) });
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
    } catch (error: unknown) {
      logger.error("ContentArticles", "Single image regen error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke regenerere bilde" });
    }
  });

  // Innholds-studio analytics — generation/publication volume by month
  app.get("/api/admin/content/analytics/volume", requireAdmin, async (req, res) => {
    try {
      // Task #407 — støtt ?days=N for daglig bucketing (7d/30d-vinduer).
      // Når ?days er satt, returneres ett punkt pr. dag med `month`-feltet
      // som "YYYY-MM-DD". Ellers fortsetter månedlig bucketing som før.
      const daysParamRaw = req.query.days ? parseInt(String(req.query.days), 10) : null;
      if (daysParamRaw !== null && Number.isFinite(daysParamRaw) && daysParamRaw > 0) {
        const days = Math.min(Math.max(daysParamRaw, 1), 365);
        const sinceDaily = new Date();
        sinceDaily.setDate(sinceDaily.getDate() - (days - 1));
        sinceDaily.setHours(0, 0, 0, 0);

        const generatedRowsDaily = await db.select({
          m: sql<string>`TO_CHAR(${articles.createdAt}, 'YYYY-MM-DD')`,
          n: count(),
        }).from(articles).where(gte(articles.createdAt, sinceDaily))
          .groupBy(sql`TO_CHAR(${articles.createdAt}, 'YYYY-MM-DD')`);

        const publishedRowsDaily = await db.select({
          m: sql<string>`TO_CHAR(${articles.publishedAt}, 'YYYY-MM-DD')`,
          n: count(),
        }).from(articles).where(and(
          eq(articles.status, "published"),
          isNotNull(articles.publishedAt),
          gte(articles.publishedAt!, sinceDaily),
        )).groupBy(sql`TO_CHAR(${articles.publishedAt}, 'YYYY-MM-DD')`);

        const generatedMapDaily = new Map(generatedRowsDaily.map(r => [r.m, Number(r.n)]));
        const publishedMapDaily = new Map(publishedRowsDaily.map(r => [r.m, Number(r.n)]));

        const dailyResult: { month: string; generated: number; published: number }[] = [];
        for (let i = 0; i < days; i++) {
          const d = new Date(sinceDaily);
          d.setDate(d.getDate() + i);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          dailyResult.push({
            month: key,
            generated: generatedMapDaily.get(key) ?? 0,
            published: publishedMapDaily.get(key) ?? 0,
          });
        }
        return res.json(dailyResult);
      }

      const monthsParam = parseInt(String(req.query.months ?? "12"), 10);
      const months = Math.min(Math.max(Number.isFinite(monthsParam) ? monthsParam : 12, 1), 36);

      const since = new Date();
      since.setMonth(since.getMonth() - (months - 1));
      since.setDate(1);
      since.setHours(0, 0, 0, 0);

      const generatedRows = await db.select({
        m: sql<string>`TO_CHAR(${articles.createdAt}, 'YYYY-MM')`,
        n: count(),
      }).from(articles).where(gte(articles.createdAt, since))
        .groupBy(sql`TO_CHAR(${articles.createdAt}, 'YYYY-MM')`);

      const publishedRows = await db.select({
        m: sql<string>`TO_CHAR(${articles.publishedAt}, 'YYYY-MM')`,
        n: count(),
      }).from(articles).where(and(
        eq(articles.status, "published"),
        isNotNull(articles.publishedAt),
        gte(articles.publishedAt!, since),
      )).groupBy(sql`TO_CHAR(${articles.publishedAt}, 'YYYY-MM')`);

      const generatedMap = new Map(generatedRows.map(r => [r.m, Number(r.n)]));
      const publishedMap = new Map(publishedRows.map(r => [r.m, Number(r.n)]));

      const result: { month: string; generated: number; published: number }[] = [];
      for (let i = 0; i < months; i++) {
        const d = new Date(since);
        d.setMonth(d.getMonth() + i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        result.push({
          month: key,
          generated: generatedMap.get(key) ?? 0,
          published: publishedMap.get(key) ?? 0,
        });
      }
      res.json(result);
    } catch (error) {
      logger.error("ContentArticles", "Volume analytics error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente volum-data" });
    }
  });

  // Innholds-studio analytics — count by category (used as content "type" surrogate)
  app.get("/api/admin/content/analytics/types", requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select({
        categoryId: articles.categoryId,
        name: categories.name,
        slug: categories.slug,
        n: count(),
      }).from(articles)
        .leftJoin(categories, eq(articles.categoryId, categories.id))
        .where(sql`${articles.deletedAt} IS NULL`)
        .groupBy(articles.categoryId, categories.name, categories.slug)
        .orderBy(desc(count()));

      res.json(rows.map(r => ({
        type: r.slug ?? "uncategorized",
        label: r.name ?? "Ukategorisert",
        count: Number(r.n),
      })));
    } catch (error) {
      logger.error("ContentArticles", "Types analytics error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente type-fordeling" });
    }
  });

  // Innholds-studio analytics — published per bucket for the chosen window
  // Task #407 — støtter ?days=N (1-365). 7d → ukedag-bøtter, ≤30 → daglig,
  // ≤90 → ukentlig, >90 → månedlig. `day`-feltet inneholder klar etikett
  // (frontend mapper kjente ukedag-koder til norske kortformer).
  app.get("/api/admin/content/analytics/published-this-week", requireAdmin, async (req, res) => {
    try {
      const daysParam = parseInt(String(req.query.days ?? "7"), 10);
      const days = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 7, 1), 365);

      const since = new Date();
      since.setDate(since.getDate() - (days - 1));
      since.setHours(0, 0, 0, 0);

      const rows = await db.select({
        d: sql<string>`TO_CHAR(${articles.publishedAt}, 'YYYY-MM-DD')`,
        n: count(),
      }).from(articles).where(and(
        eq(articles.status, "published"),
        isNotNull(articles.publishedAt),
        gte(articles.publishedAt!, since),
      )).groupBy(sql`TO_CHAR(${articles.publishedAt}, 'YYYY-MM-DD')`);

      const byDate = new Map(rows.map(r => [r.d, Number(r.n)]));
      const isoKey = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

      const dayKeys = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const mndShortSrv = ["Jan","Feb","Mar","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Des"];

      // 7d (eller mindre): ukedag-bøtter — uendret legacy-format.
      if (days <= 7) {
        const result: { day: string; count: number }[] = [];
        for (let i = 0; i < days; i++) {
          const d = new Date(since);
          d.setDate(d.getDate() + i);
          result.push({ day: dayKeys[d.getDay()], count: byDate.get(isoKey(d)) ?? 0 });
        }
        return res.json(result);
      }

      // ≤30d: daglige bøtter med "DD.MM"-etiketter.
      if (days <= 30) {
        const result: { day: string; count: number }[] = [];
        for (let i = 0; i < days; i++) {
          const d = new Date(since);
          d.setDate(d.getDate() + i);
          result.push({
            day: `${d.getDate()}.${d.getMonth() + 1}`,
            count: byDate.get(isoKey(d)) ?? 0,
          });
        }
        return res.json(result);
      }

      // ≤90d: ukentlige bøtter — etikett = startdato i uka.
      if (days <= 90) {
        const buckets = new Map<number, { startMs: number; count: number }>();
        for (let i = 0; i < days; i++) {
          const d = new Date(since);
          d.setDate(d.getDate() + i);
          const weekIdx = Math.floor(i / 7);
          const c = byDate.get(isoKey(d)) ?? 0;
          const existing = buckets.get(weekIdx);
          if (existing) existing.count += c;
          else buckets.set(weekIdx, { startMs: d.getTime(), count: c });
        }
        const result = Array.from(buckets.entries())
          .sort(([a], [b]) => a - b)
          .map(([, v]) => {
            const dt = new Date(v.startMs);
            return { day: `${dt.getDate()}.${dt.getMonth() + 1}`, count: v.count };
          });
        return res.json(result);
      }

      // >90d: månedlige bøtter med kort norsk månedsnavn.
      const monthBuckets = new Map<string, number>();
      const monthOrder: string[] = [];
      for (let i = 0; i < days; i++) {
        const d = new Date(since);
        d.setDate(d.getDate() + i);
        const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        if (!monthBuckets.has(monthKey)) {
          monthBuckets.set(monthKey, 0);
          monthOrder.push(monthKey);
        }
        monthBuckets.set(monthKey, (monthBuckets.get(monthKey) ?? 0) + (byDate.get(isoKey(d)) ?? 0));
      }
      const result = monthOrder.map((k) => {
        const idx = parseInt(k.slice(5, 7), 10) - 1;
        return { day: mndShortSrv[idx] ?? k.slice(5, 7), count: monthBuckets.get(k) ?? 0 };
      });
      res.json(result);
    } catch (error) {
      logger.error("ContentArticles", "Published-this-week error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente ukens publiseringer" });
    }
  });

  // Innholds-studio analytics — top performing articles last 7 days
  app.get("/api/admin/content/analytics/top-performers", requireAdmin, async (req, res) => {
    try {
      const limitParam = parseInt(String(req.query.limit ?? "5"), 10);
      const limit = Math.min(Math.max(Number.isFinite(limitParam) ? limitParam : 5, 1), 50);

      // Task #407 — ?days=N styrer vinduet (1-365). Default = 7 for bakoverkomp.
      // Bruker (windowDays - 1) + start-of-day for å matche bucketing-grensene
      // i volume/published-this-week (sammenlignbare vinduer på tvers av grafer).
      const daysParam = parseInt(String(req.query.days ?? "7"), 10);
      const windowDays = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 7, 1), 365);

      const since = new Date();
      since.setDate(since.getDate() - (windowDays - 1));
      since.setHours(0, 0, 0, 0);

      const topViews = await db.select({
        url: pageViews.url,
        views: count(),
      }).from(pageViews).where(and(
        sql`${pageViews.url} LIKE '/blogg/%'`,
        gte(pageViews.createdAt, since),
      )).groupBy(pageViews.url).orderBy(desc(count())).limit(limit * 4);

      if (topViews.length === 0) {
        return res.json([]);
      }

      const slugs = topViews
        .map(t => t.url.replace(/^\/blogg\//, "").replace(/\/$/, ""))
        .filter(s => s.length > 0);

      const matchedArticles = slugs.length > 0 ? await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
      }).from(articles).where(and(
        inArray(articles.slug, slugs),
        sql`${articles.deletedAt} IS NULL`,
      )) : [];

      const articleBySlug = new Map(matchedArticles.map(a => [a.slug, a]));

      const convRows = await db.select({
        landingPage: conversions.landingPage,
        n: count(),
      }).from(conversions).where(and(
        isNotNull(conversions.landingPage),
        gte(conversions.createdAt, since),
      )).groupBy(conversions.landingPage);

      const convByUrl = new Map<string, number>();
      for (const c of convRows) {
        if (c.landingPage) convByUrl.set(c.landingPage, Number(c.n));
      }

      const result: {
        articleId: string;
        title: string;
        slug: string;
        views7d: number;
        ctr7d: number;
        conversions7d: number;
      }[] = [];

      for (const tv of topViews) {
        const slug = tv.url.replace(/^\/blogg\//, "").replace(/\/$/, "");
        const a = articleBySlug.get(slug);
        if (!a) continue;
        const v = Number(tv.views);
        const c = convByUrl.get(tv.url) ?? 0;
        result.push({
          articleId: a.id,
          title: a.title,
          slug: a.slug,
          views7d: v,
          ctr7d: v > 0 ? Math.round((c / v) * 10000) / 100 : 0,
          conversions7d: c,
        });
        if (result.length >= limit) break;
      }

      res.json(result);
    } catch (error) {
      logger.error("ContentArticles", "Top performers error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente topp-presterende innhold" });
    }
  });

  // Task #2383: image-log med filtrering på method + motivCategory.
  // Returnerer imageUrl/qualityScore/costNok så frontenden kan vise thumbnail
  // og kost. Range-filteret håndteres i SQL for å unngå å hente 200 rader for
  // så å filtrere ned til 5.
  app.get("/api/admin/image-log", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);
      const rangeRaw = req.query.range as string | undefined;
      const methodRaw = req.query.method as string | undefined;
      const categoryRaw = req.query.category as string | undefined;
      const allowedRanges: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90 };

      const conditions: ReturnType<typeof gte | typeof eq>[] = [];
      if (rangeRaw && allowedRanges[rangeRaw]) {
        const since = new Date(Date.now() - allowedRanges[rangeRaw] * 24 * 60 * 60 * 1000);
        conditions.push(gte(imageLog.createdAt, since));
      }
      if (methodRaw && methodRaw !== "all") {
        conditions.push(eq(imageLog.method, methodRaw));
      }
      if (categoryRaw && categoryRaw !== "all") {
        conditions.push(eq(imageLog.motifCategory, categoryRaw));
      }

      const query = db
        .select({
          id: imageLog.id,
          articleId: imageLog.articleId,
          motifCategory: imageLog.motifCategory,
          prompt: imageLog.prompt,
          method: imageLog.method,
          imageUrl: imageLog.imageUrl,
          aiDescription: imageLog.aiDescription,
          imageType: imageLog.imageType,
          qualityScore: imageLog.qualityScore,
          costNok: imageLog.costNok,
          createdAt: imageLog.createdAt,
        })
        .from(imageLog)
        .orderBy(desc(imageLog.createdAt))
        .limit(limit);

      const rows = conditions.length > 0
        ? await query.where(and(...conditions))
        : await query;
      res.json(rows);
    } catch (error: unknown) {
      logger.error("ContentArticles", "Image log fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente bildeoversikt" });
    }
  });

  // Task #2383: aggregert dashbord — ekte tall fra image_log + image_variants
  // + page_views (trafikk per artikkel-slug).
  app.get("/api/admin/image-log/dashboard", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const rangeRaw = (req.query.range as string) || "30d";
      const allowedRanges: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90 };
      const days = allowedRanges[rangeRaw] ?? 30;
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      // Image log aggregat
      const [logAgg] = await db
        .select({
          total: sql<number>`COUNT(*)::int`,
          aiCount: sql<number>`COUNT(*) FILTER (WHERE ${imageLog.method} = 'ai')::int`,
          pexelsCount: sql<number>`COUNT(*) FILTER (WHERE ${imageLog.method} = 'pexels')::int`,
          totalCostNok: sql<number>`COALESCE(SUM(${imageLog.costNok}), 0)::int`,
          avgQuality: sql<number | null>`AVG(${imageLog.qualityScore})::float`,
          uniqueCategories: sql<number>`COUNT(DISTINCT ${imageLog.motifCategory})::int`,
        })
        .from(imageLog)
        .where(gte(imageLog.createdAt, since));

      // Variants aggregat — splitt hero (featured) vs section
      const [variantAgg] = await db
        .select({
          heroCostNok: sql<number>`COALESCE(SUM(${imageVariants.costNok}) FILTER (WHERE ${imageVariants.imageType} = 'featured'), 0)::int`,
          sectionCostNok: sql<number>`COALESCE(SUM(${imageVariants.costNok}) FILTER (WHERE ${imageVariants.imageType} <> 'featured' OR ${imageVariants.imageType} IS NULL), 0)::int`,
          heroCount: sql<number>`COUNT(*) FILTER (WHERE ${imageVariants.imageType} = 'featured')::int`,
          sectionCount: sql<number>`COUNT(*) FILTER (WHERE ${imageVariants.imageType} <> 'featured' OR ${imageVariants.imageType} IS NULL)::int`,
          avgQuality: sql<number | null>`AVG(${imageVariants.qualityScore})::float`,
        })
        .from(imageVariants)
        .where(gte(imageVariants.createdAt, since));

      // Hent terskel fra pipeline_settings
      const [pipeRow] = await db
        .select({ threshold: pipelineSettings.visualEngineV2SimilarityThreshold })
        .from(pipelineSettings)
        .limit(1);
      const threshold = pipeRow?.threshold ?? 0.85;

      const [warnAgg] = await db
        .select({
          openWarnings: sql<number>`COUNT(*) FILTER (WHERE ${imageVariants.similarityWarning} > ${threshold})::int`,
          totalWarnings: sql<number>`COUNT(*) FILTER (WHERE ${imageVariants.similarityWarning} IS NOT NULL)::int`,
        })
        .from(imageVariants)
        .where(gte(imageVariants.createdAt, since));

      // Topp 5 artikler (av nye image_log-rader) — hent slug + viewcount
      // via page_views der url inneholder slug. Liten N (5) — én DB-query
      // for artiklene + én aggregert page_views-query.
      const topArticleRows = await db
        .select({
          articleId: imageLog.articleId,
          imageCount: sql<number>`COUNT(*)::int`,
        })
        .from(imageLog)
        .where(gte(imageLog.createdAt, since))
        .groupBy(imageLog.articleId)
        .orderBy(desc(sql`COUNT(*)`))
        .limit(5);

      const articleIds = topArticleRows.map((r) => r.articleId).filter(Boolean);
      let articlesMeta: Array<{ id: string; title: string; slug: string }> = [];
      const viewsByArticle: Record<string, number> = {};
      const revenueByArticle: Record<string, { revenueOre: number; orders: number }> = {};

      // Topp-5-enrichment (per artikkel: meta + views/revenue per slug)
      if (articleIds.length > 0) {
        articlesMeta = await db
          .select({ id: articles.id, title: articles.title, slug: articles.slug })
          .from(articles)
          .where(inArray(articles.id, articleIds));

        const slugs = articlesMeta.map((a) => a.slug).filter(Boolean);
        if (slugs.length > 0) {
          const viewRows = await db.execute(sql`
            SELECT
              SUBSTRING(url FROM '/blogg/([^/?#]+)') AS slug,
              COUNT(*)::int AS views
            FROM page_views
            WHERE created_at >= ${since}
              AND SUBSTRING(url FROM '/blogg/([^/?#]+)') = ANY(${slugs})
            GROUP BY 1
          `);
          for (const row of viewRows.rows as Array<{ slug: string; views: number }>) {
            if (row.slug) viewsByArticle[row.slug] = Number(row.views) || 0;
          }

          const revRows = await db.execute(sql`
            SELECT
              SUBSTRING(landing_page FROM '/blogg/([^/?#]+)') AS slug,
              COALESCE(SUM(value), 0)::bigint AS revenue_nok,
              COUNT(*)::int AS orders
            FROM conversions
            WHERE created_at >= ${since}
              AND order_id IS NOT NULL
              AND landing_page IS NOT NULL
              AND SUBSTRING(landing_page FROM '/blogg/([^/?#]+)') = ANY(${slugs})
            GROUP BY 1
          `);
          for (const row of revRows.rows as Array<{ slug: string; revenue_nok: string | number; orders: number }>) {
            if (row.slug) {
              revenueByArticle[row.slug] = {
                revenueOre: Math.round(Number(row.revenue_nok) * 100) || 0,
                orders: Number(row.orders) || 0,
              };
            }
          }
        }
      }
      const articleMetaById = new Map(articlesMeta.map((a) => [a.id, a]));
      const topArticles = topArticleRows.map((r) => {
        const meta = articleMetaById.get(r.articleId);
        const rev = meta?.slug ? revenueByArticle[meta.slug] : undefined;
        return {
          articleId: r.articleId,
          title: meta?.title ?? null,
          slug: meta?.slug ?? null,
          imageCount: r.imageCount,
          views: meta?.slug ? (viewsByArticle[meta.slug] ?? 0) : 0,
          revenueOre: rev?.revenueOre ?? 0,
          orders: rev?.orders ?? 0,
        };
      });

      // Totaler skal være ekte totaler for perioden — alle blogg-konverteringer
      // i range, ikke bare topp-5-artikler. value er NOK (×100 = ØRE).
      const totalRevRows = await db.execute(sql`
        SELECT
          COALESCE(SUM(value), 0)::bigint AS revenue_nok,
          COUNT(*)::int AS orders
        FROM conversions
        WHERE created_at >= ${since}
          AND order_id IS NOT NULL
          AND landing_page IS NOT NULL
          AND landing_page LIKE '%/blogg/%'
      `);
      const totalRevRow = (totalRevRows.rows[0] ?? { revenue_nok: 0, orders: 0 }) as { revenue_nok: string | number; orders: number };
      const totalRevenueOre = Math.round(Number(totalRevRow.revenue_nok) * 100) || 0;
      const totalOrders = Number(totalRevRow.orders) || 0;

      res.json({
        range: rangeRaw,
        since: since.toISOString(),
        log: {
          total: logAgg?.total ?? 0,
          aiCount: logAgg?.aiCount ?? 0,
          pexelsCount: logAgg?.pexelsCount ?? 0,
          totalCostNok: logAgg?.totalCostNok ?? 0,
          avgQuality: logAgg?.avgQuality !== null && logAgg?.avgQuality !== undefined
            ? Math.round(logAgg.avgQuality)
            : null,
          uniqueCategories: logAgg?.uniqueCategories ?? 0,
        },
        variants: {
          heroCostNok: variantAgg?.heroCostNok ?? 0,
          sectionCostNok: variantAgg?.sectionCostNok ?? 0,
          heroCount: variantAgg?.heroCount ?? 0,
          sectionCount: variantAgg?.sectionCount ?? 0,
          avgQuality: variantAgg?.avgQuality !== null && variantAgg?.avgQuality !== undefined
            ? Math.round(variantAgg.avgQuality)
            : null,
        },
        similarity: {
          threshold,
          openWarnings: warnAgg?.openWarnings ?? 0,
          totalWarnings: warnAgg?.totalWarnings ?? 0,
        },
        revenue: {
          totalRevenueOre,
          totalOrders,
        },
        topArticles,
      });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Image dashboard fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente bildedashbord" });
    }
  });

  // Task #2383: redaktør godkjenner bilde med similaritetsadvarsel — clear flag.
  app.post("/api/articles/:id/image-variants/:variantId/dismiss-warning", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const [variant] = await db
        .select()
        .from(imageVariants)
        .where(and(eq(imageVariants.id, req.params.variantId), eq(imageVariants.articleId, req.params.id)))
        .limit(1);
      if (!variant) return res.status(404).json({ error: "Variant ikke funnet" });
      await db
        .update(imageVariants)
        .set({ similarityWarning: null })
        .where(eq(imageVariants.id, variant.id));
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Dismiss similarity warning error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke godkjenne bilde" });
    }
  });

  // Task #2383: redaktør forkaster en bildevariant. Tillater ikke sletting av
  // valgt variant (krever at en annen velges først).
  app.post("/api/articles/:id/image-variants/:variantId/reject", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const [variant] = await db
        .select()
        .from(imageVariants)
        .where(and(eq(imageVariants.id, req.params.variantId), eq(imageVariants.articleId, req.params.id)))
        .limit(1);
      if (!variant) return res.status(404).json({ error: "Variant ikke funnet" });
      if (variant.isSelected) {
        return res.status(409).json({ error: "Kan ikke forkaste valgt variant — velg en annen først" });
      }
      await db.delete(imageVariants).where(eq(imageVariants.id, variant.id));
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("ContentArticles", "Reject variant error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke forkaste bilde" });
    }
  });

}
