import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { generateTopicProposals, generateArticleOutline, generateFullArticleFromOutline, generateArticleCTA, enhanceWithInternalLinks, enhanceWithExternalLinks } from "../anthropic";
import { enrichKeywords, isDataForSEOConfigured } from "../dataforseo";
import { db } from "../db";
import { contentProposals, keywordSuggestions, articles } from "@shared/schema";
import { eq, and, sql, desc } from "drizzle-orm";
import { generateArticleFeaturedImage, processArticleImages } from "../image-pipeline";
import { scoreArticle } from "../seo-scorer";
import { getInternalLinkSuggestions } from "../internal-linker";
import { logger } from "../logger";
import { autoTrackArticleKeywords } from "./seo-tools";

export function registerPipelineProposalRoutes(app: Express) {

  app.get("/api/admin/pipeline/proposals", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string | undefined;
      const proposals = await storage.getContentProposals({ status });
      res.json(proposals);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      res.json(proposal);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/quick-suggestions", requireAdmin, async (req, res) => {
    try {
      const existingKeywordsSub = db.select({ kw: sql<string>`LOWER(${contentProposals.keyword})` }).from(contentProposals);

      const suggestions = await db.select()
        .from(keywordSuggestions)
        .where(and(
          eq(keywordSuggestions.used, false),
          sql`LOWER(${keywordSuggestions.keyword}) NOT IN (${existingKeywordsSub})`
        ))
        .orderBy(sql`COALESCE(${keywordSuggestions.relevanceScore}, 0) * COALESCE(${keywordSuggestions.estimatedTraffic}, 100) DESC`)
        .limit(6);

      res.json(suggestions);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Quick suggestions error", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/proposals", requireAdmin, async (req, res) => {
    try {
      const { keyword, title, scheduledDate, categoryId, articleLength, searchIntent, runFull } = req.body;
      if (!keyword || !title) {
        return res.status(400).json({ error: "Søkeord og tittel er påkrevd" });
      }
      const created = await storage.createContentProposal({
        keyword,
        title,
        reasoning: "Manuelt opprettet via kalender",
        introPreview: "",
        status: "suggested",
        scheduledDate: scheduledDate ? new Date(scheduledDate) : null,
        categoryId: categoryId || null,
        articleLength: articleLength || null,
        searchIntent: searchIntent || null,
      });
      res.json(created);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/generate-proposals", requireAdmin, async (req, res) => {
    try {
      const { count } = req.body;
      const settings = await storage.getPipelineSettings();
      const focusKeywords = settings?.focusKeywords ? settings.focusKeywords.split(",").map(k => k.trim()) : [];
      const focusTopics = settings?.focusTopics ? settings.focusTopics.split(",").map(t => t.trim()) : [];
      const existingArticles = await storage.getArticlesSummary({ limit: 50 });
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
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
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
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/generate-outline", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      if (proposal.status !== "approved") return res.status(400).json({ error: "Kan kun generere struktur for godkjente forslag" });

      const existingArticles = await storage.getArticlesSummary({ status: "published", limit: 30 });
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
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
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
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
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
      // Task #2414 — humanPassDiff er lagret i proposal.generatedContent JSON
      // (article-objektet). Logg den nå som vi har article.id.
      if (generated.humanPassDiff) {
        try {
          const { logHumanPassAudit } = await import("../services/content-human-pass");
          await logHumanPassAudit({
            articleId: newArticle.id,
            diff: generated.humanPassDiff,
            source: "pipeline_proposal_publish",
          });
        } catch (e: unknown) { logger.warn("ContentPipeline", "Human-pass audit log failed", { error: String(e) }); }
      }

      if (generated.faqSchema && generated.faqSchema.length > 0) {
        try {
          await storage.createStructuredData({
            pageType: "article",
            pagePath: `/${generated.slug}`,
            schemaType: "FAQPage",
            jsonLd: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: generated.faqSchema.map((f: Record<string, string>) => ({
                "@type": "Question",
                name: f.question,
                acceptedAnswer: { "@type": "Answer", text: f.answer }
              }))
            }),
            isActive: true,
          });
        } catch (e: unknown) {
          logger.error("ContentPipeline", "Failed to create FAQ structured data", { error: String(e) });
        }
      }

      if (generated.howToSteps && generated.howToSteps.length > 0) {
        try {
          await storage.createStructuredData({
            pageType: "article",
            pagePath: `/${generated.slug}`,
            schemaType: "HowTo",
            jsonLd: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "HowTo",
              name: generated.title,
              description: generated.metaDescription,
              step: generated.howToSteps.map((s: Record<string, string>, i: number) => ({
                "@type": "HowToStep",
                position: i + 1,
                name: s.name,
                text: s.text
              }))
            }),
            isActive: true,
          });
        } catch (e: unknown) {
          logger.error("ContentPipeline", "Failed to create HowTo structured data", { error: String(e) });
        }
      }

      try {
        await storage.createStructuredData({
          pageType: "article",
          pagePath: `/${generated.slug}`,
          schemaType: "Article",
          jsonLd: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: generated.metaTitle || generated.title,
            description: generated.metaDescription,
            keywords: generated.keywords,
            author: { "@type": "Organization", name: "Ditt Produkt" },
            publisher: { "@type": "Organization", name: "Ditt Produkt", url: "https://betakaroten.plus" },
            ...(generated.shortAnswer && { abstract: generated.shortAnswer }),
            ...(generated.citations && generated.citations.length > 0 && {
              citation: generated.citations.map((c: Record<string, string>) => ({
                "@type": "CreativeWork",
                name: c.title,
                url: c.url,
                publisher: { "@type": "Organization", name: c.publisher }
              }))
            })
          }),
          isActive: true,
        });
      } catch (e: unknown) {
        logger.error("ContentPipeline", "Failed to create Article structured data", { error: String(e) });
      }

      await storage.updateContentProposal(req.params.id, {
        status: "published",
        articleId: newArticle.id,
      });

      if (!asDraft) {
        autoTrackArticleKeywords(newArticle.id, newArticle.searchPhrase || proposal.keyword || null, generated.keywords || null)
          .catch(e => logger.error("SEOTools", "Auto-track keywords failed", { error: String(e) }));
      }

      res.json({ article: newArticle });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/run-full", requireAdmin, async (req, res) => {
    try {
      const proposalId = req.params.id;
      let proposal = await storage.getContentProposalById(proposalId);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });

      const { autoPublish } = req.body || {};
      const completedSteps: string[] = [];

      if (proposal.status === "rejected") {
        return res.status(400).json({ error: "Kan ikke kjøre pipeline for avviste forslag" });
      }

      if (proposal.status === "published") {
        return res.status(400).json({ error: "Forslaget er allerede publisert" });
      }

      if (proposal.status === "suggested") {
        await storage.updateContentProposal(proposalId, {
          status: "approved",
        });
        proposal = (await storage.getContentProposalById(proposalId))!;
        completedSteps.push("approved");
      }

      if (proposal.status === "approved") {
        const existingArticles = await storage.getArticlesSummary({ status: "published", limit: 30 });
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

        await storage.updateContentProposal(proposalId, {
          status: "structured",
          outline: JSON.stringify(outline),
          internalLinks: JSON.stringify(outline.internalLinkSuggestions),
          externalLinks: JSON.stringify(outline.externalLinkSuggestions),
          faqItems: JSON.stringify(outline.faqItems),
        });
        proposal = (await storage.getContentProposalById(proposalId))!;
        completedSteps.push("structured");
      }

      if (proposal.status === "structured") {
        if (!proposal.outline) {
          return res.status(400).json({ error: "Struktur mangler" });
        }
        const outline = JSON.parse(proposal.outline);
        const contentGoals = proposal.contentGoals ? JSON.parse(proposal.contentGoals) : undefined;
        const articleLength = (proposal.articleLength as "short" | "medium" | "long") || "medium";

        const fullArticle = await generateFullArticleFromOutline(
          proposal.keyword,
          proposal.title,
          outline,
          articleLength,
          proposal.targetAudience || undefined,
          proposal.tone || undefined,
          proposal.editorialNotes || undefined,
          contentGoals
        );

        await storage.updateContentProposal(proposalId, {
          status: "written",
          generatedContent: JSON.stringify(fullArticle),
          title: fullArticle.title,
          faqItems: JSON.stringify(fullArticle.faqSchema),
          internalLinks: JSON.stringify(fullArticle.internalLinks),
          externalLinks: JSON.stringify(fullArticle.externalLinks),
        });
        proposal = (await storage.getContentProposalById(proposalId))!;
        completedSteps.push("written");
      }

      if (proposal.status === "written") {
        if (!proposal.generatedContent) {
          return res.status(400).json({ error: "Artikkel ikke generert ennå" });
        }
        if (proposal.articleId) {
          return res.status(400).json({ error: "Artikkelen er allerede publisert" });
        }

        const generated = JSON.parse(proposal.generatedContent);
        const scheduledDate = proposal.scheduledDate ? new Date(proposal.scheduledDate) : null;
        const now = new Date();
        const shouldPublish = autoPublish === true && (!scheduledDate || scheduledDate <= now);

        const newArticle = await storage.createArticle({
          title: generated.title || proposal.title,
          slug: generated.slug,
          content: generated.content,
          excerpt: generated.excerpt,
          metaTitle: generated.metaTitle,
          metaDescription: generated.metaDescription,
          keywords: generated.keywords,
          status: shouldPublish ? "published" : "draft",
          categoryId: proposal.categoryId,
          publishedAt: shouldPublish ? now : null,
          scheduledAt: (!shouldPublish && autoPublish && scheduledDate && scheduledDate > now) ? scheduledDate : null,
          authorId: null,
        });
        // Task #2414 — logg human-pass-diff for tilbakestilling fra historikken.
        let humanPassAuditId: string | null = null;
        if (generated.humanPassDiff) {
          try {
            const { logHumanPassAudit } = await import("../services/content-human-pass");
            humanPassAuditId = await logHumanPassAudit({
              articleId: newArticle.id,
              diff: generated.humanPassDiff,
              source: "pipeline_run_publish",
            });
          } catch (e: unknown) { logger.warn("ContentPipeline", "Human-pass audit log failed", { error: String(e) }); }
        }

        let currentContent = generated.content;

        try {
          const cta = await generateArticleCTA(generated.title || proposal.title, generated.excerpt, currentContent);
          await storage.updateArticle(newArticle.id, {
            ctaHeadline: cta.headline,
            ctaSubheadline: cta.subheadline,
            ctaCallToAction: cta.callToAction,
          });
        } catch (ctaErr: unknown) {
          logger.error("ContentPipeline", "[RunFull] CTA generation failed", { error: String(ctaErr) });
        }

        try {
          await generateArticleFeaturedImage(
            newArticle.id,
            generated.title || proposal.title,
            generated.excerpt,
            generated.slug,
            generated.keywords
          );
        } catch (imgErr: unknown) {
          logger.error("ContentPipeline", "[RunFull] Featured image generation failed", { error: String(imgErr) });
        }

        try {
          const enrichedContent = await processArticleImages(
            newArticle.id,
            currentContent,
            generated.slug,
            generated.title
          );
          if (enrichedContent !== currentContent) {
            currentContent = enrichedContent;
            await storage.updateArticle(newArticle.id, { content: currentContent });
          }
        } catch (ctxImgErr: unknown) {
          logger.error("ContentPipeline", "[RunFull] Contextual image processing failed", { error: String(ctxImgErr) });
        }

        // Task #2414 — synk human-pass-audit-rad mot endelig content
        // (etter image-enrichment + intern-link-injeksjon nedenfor er valgfritt
        // — vi synker her etter image-enrichment som er den vanligste muteren).
        if (humanPassAuditId) {
          try {
            const { updateHumanPassAuditFinalContent } = await import("../services/content-human-pass");
            await updateHumanPassAuditFinalContent(humanPassAuditId, currentContent);
          } catch (e: unknown) { logger.warn("ContentPipeline", "Human-pass audit sync failed", { error: String(e) }); }
        }

        try {
          const linkSuggestions = await getInternalLinkSuggestions(
            newArticle.id, currentContent, proposal.categoryId || null, generated.keywords, 5
          );
          const existingInternalLinks = (currentContent.match(/<a[^>]*href=["']\/[^"']*["'][^>]*>/gi) || []).length;
          if (existingInternalLinks < 3 && linkSuggestions.length > 0) {
            const neededLinks = Math.max(3 - existingInternalLinks, 3);
            const linksToAdd = linkSuggestions
              .slice(0, Math.min(neededLinks, linkSuggestions.length))
              .map(l => ({ slug: l.slug, title: l.title, anchor: l.suggestedAnchor }));
            const enhanced = await enhanceWithInternalLinks(currentContent, linksToAdd);
            if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
              currentContent = enhanced.content;
              await storage.updateArticle(newArticle.id, { content: currentContent });
            }
          }
        } catch (ilErr: unknown) {
          logger.error("ContentPipeline", "[RunFull] Internal link enhancement failed", { error: String(ilErr) });
        }

        try {
          const externalLinkCount = (currentContent.match(/<a[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi) || []).length;
          if (externalLinkCount < 2) {
            const enhanced = await enhanceWithExternalLinks(currentContent, proposal.keyword);
            if (enhanced.content && enhanced.content.length > currentContent.length * 0.8) {
              currentContent = enhanced.content;
              await storage.updateArticle(newArticle.id, { content: currentContent });
            }
          }
        } catch (elErr: unknown) {
          logger.error("ContentPipeline", "[RunFull] External link enhancement failed", { error: String(elErr) });
        }

        try {
          const updatedArticle = await storage.getArticleById(newArticle.id);
          if (updatedArticle) {
            const scores = scoreArticle({
              content: updatedArticle.content,
              title: updatedArticle.title,
              metaTitle: updatedArticle.metaTitle,
              metaDescription: updatedArticle.metaDescription,
              keywords: updatedArticle.keywords,
              featuredImageUrl: updatedArticle.featuredImageUrl,
              featuredImageAlt: updatedArticle.featuredImageAlt,
              faqSchema: generated.faqSchema,
              shortAnswer: generated.shortAnswer,
              definitions: generated.definitions,
              howToSteps: generated.howToSteps,
              citations: generated.citations,
            });

            await db.update(articles).set({
              seoScore: scores.seoScore,
              readabilityScore: scores.readabilityScore,
              llmScore: scores.llmScore,
              faqSchema: generated.faqSchema,
              shortAnswer: generated.shortAnswer,
              definitions: generated.definitions,
              howToSteps: generated.howToSteps,
              citations: generated.citations,
            }).where(eq(articles.id, newArticle.id));
          }
        } catch (scoreErr: unknown) {
          logger.error("ContentPipeline", "[RunFull] Scoring failed", { error: String(scoreErr) });
        }

        await storage.updateContentProposal(proposalId, {
          status: shouldPublish ? "published" : "written",
          articleId: newArticle.id,
        });

        if (shouldPublish) {
          autoTrackArticleKeywords(newArticle.id, newArticle.searchPhrase || proposal.keyword || null, generated.keywords || null)
            .catch(e => logger.error("SEOTools", "Auto-track keywords failed", { error: String(e) }));
        }

        completedSteps.push(shouldPublish ? "published" : "article_created");
      }

      const finalProposal = await storage.getContentProposalById(proposalId);
      res.json({
        proposal: finalProposal,
        completedSteps,
        message: `Pipeline fullført. Steg: ${completedSteps.join(" → ")}`,
      });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Run-full error", { error: String(error) });
      res.status(500).json({ error: "Intern feil under full pipeline-kjøring" });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/reject", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.updateContentProposal(req.params.id, { status: "rejected" });
      res.json(updated);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.delete("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteContentProposal(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.put("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.updateContentProposal(req.params.id, req.body);
      res.json(updated);
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/enrich-keywords", requireAdmin, async (req, res) => {
    try {
      if (!isDataForSEOConfigured()) {
        return res.status(400).json({ error: "DataForSEO er ikke konfigurert" });
      }

      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });

      const keywords = [proposal.keyword];
      if (proposal.title) {
        const titleWords = proposal.title.split(" ").filter(w => w.length > 3);
        keywords.push(...titleWords.slice(0, 3));
      }

      const enriched = await enrichKeywords(keywords);

      for (const kw of enriched) {
        await db.insert(keywordSuggestions).values({
          keyword: kw.keyword,
          searchVolume: kw.searchVolume || null,
          difficulty: kw.keywordDifficulty || null,
          searchIntent: kw.searchIntent || null,
          source: "dataforseo_enrichment",
        }).onConflictDoNothing();
      }

      res.json({ keywords: enriched });
    } catch (error: unknown) {
      logger.error("ContentPipeline", "Intern feil", { error: String(error) });
      res.status(500).json({ error: "Intern feil" });
    }
  });
}
