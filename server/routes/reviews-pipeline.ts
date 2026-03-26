import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { publicLimiter, reviewSchema, videoReviewSchema, helpfulVoteSchema, clampInt } from "./shared";
import { generateTopicProposals, generateArticleOutline, generateFullArticleFromOutline, generateArticleCTA, enhanceWithInternalLinks, enhanceWithExternalLinks } from "../anthropic";
import { enrichKeywords, isDataForSEOConfigured } from "../dataforseo";
import { db } from "../db";
import { contentPlanItems, contentProposals, pipelineSettings, keywordSuggestions, articles, categories, pageViews, sessions, conversions, touchpoints, keywordRankings } from "@shared/schema";
import { eq, and, gte, lte, inArray, sql, desc } from "drizzle-orm";
import { generateArticleFeaturedImage, processArticleImages } from "../image-pipeline";
import { scoreArticle } from "../seo-scorer";
import { getInternalLinkSuggestions } from "../internal-linker";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";

export function registerReviewsPipelineRoutes(app: Express) {

  const objectStorageService = new ObjectStorageService();

  // ============ PRODUCT REVIEWS ============

  const ALLOWED_REVIEW_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4"];
  const MAX_REVIEW_FILE_SIZE = 10 * 1024 * 1024;

  app.post("/api/reviews/upload", publicLimiter, async (req, res) => {
    try {
      const { name, size, contentType } = req.body;
      if (!name || !contentType) {
        return res.status(400).json({ error: "Filnavn og type er påkrevd" });
      }
      if (!ALLOWED_REVIEW_MEDIA_TYPES.includes(contentType)) {
        return res.status(400).json({ error: "Kun JPG, PNG, WebP og MP4 er tillatt" });
      }
      if (size && size > MAX_REVIEW_FILE_SIZE) {
        return res.status(400).json({ error: "Filen er for stor (maks 10MB)" });
      }

      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

      res.json({
        uploadURL,
        objectPath,
        url: `/objects${objectPath}`,
        metadata: { name, size, contentType },
      });
    } catch (error) {
      console.error("Review upload URL error:", error);
      res.status(500).json({ error: "Kunne ikke generere opplastings-URL" });
    }
  });

  // Get approved reviews for public display
  app.get("/api/reviews", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const limit = clampInt(req.query.limit as string | undefined, 10, 1, 1000);
      const reviews = await storage.getProductReviews({ status: "approved", limit });
      const publicReviews = reviews.map(r => ({
        id: r.id,
        customerName: r.customerName,
        rating: r.rating,
        title: r.title,
        content: r.content,
        gyllenGlod: r.gyllenGlod,
        hudkvalitet: r.hudkvalitet,
        opplevdVerdi: r.opplevdVerdi,
        brukervennlighet: r.brukervennlighet,
        villeAnbefalt: r.villeAnbefalt,
        verifiedPurchase: r.verifiedPurchase,
        helpfulCount: r.helpfulCount,
        images: r.images ? JSON.parse(r.images) : [],
        createdAt: r.createdAt,
      }));
      res.json(publicReviews);
    } catch (error) {
      console.error("Kunne ikke hente anmeldelser:", error);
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
      console.error("Kunne ikke hente statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  // Get approved video reviews for public display
  app.get("/api/video-reviews", async (req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const reviews = await storage.getVideoReviews({ status: "approved" });
      const publicReviews = reviews.map(r => ({
        id: r.id,
        firstName: r.firstName,
        videoUrl: r.videoUrl,
        thumbnailUrl: r.thumbnailUrl,
      }));
      res.json(publicReviews);
    } catch (error) {
      console.error("Kunne ikke hente videoanmeldelser:", error);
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
      console.error("Kunne ikke hente anmeldelser:", error);
      res.status(500).json({ error: "Kunne ikke hente anmeldelser" });
    }
  });

  // Get review stats (admin only)
  app.get("/api/admin/reviews/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getReviewStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente statistikk:", error);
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
      console.error("Kunne ikke hente anmeldelse:", error);
      res.status(500).json({ error: "Kunne ikke hente anmeldelse" });
    }
  });

  app.post("/api/reviews/verify-order", publicLimiter, async (req, res) => {
    try {
      const { email, orderNumber } = req.body;
      if (!email || !orderNumber) {
        return res.status(400).json({ error: "E-post og ordrenummer er påkrevd" });
      }

      const { orders } = await import("@shared/schema");
      const normalizedEmail = email.trim().toLowerCase();
      const orderStr = String(orderNumber).trim();

      const [order] = await db
        .select()
        .from(orders)
        .where(
          sql`LOWER(${orders.email}) = ${normalizedEmail}
            AND (${orders.wooOrderId} = ${orderStr} OR ${orders.id} = ${orderStr})`
        )
        .limit(1);

      if (!order) {
        return res.status(404).json({ error: "Fant ingen bestilling med denne e-postadressen og ordrenummeret" });
      }

      res.json({
        valid: true,
        customerName: `${order.firstName} ${order.lastName}`.trim(),
        customerEmail: order.email,
        orderId: order.id,
      });
    } catch (error) {
      console.error("Order verification error:", error);
      res.status(500).json({ error: "Kunne ikke verifisere bestilling" });
    }
  });

  app.get("/api/reviews/verify-token/:token", publicLimiter, async (req, res) => {
    try {
      const { token } = req.params;
      if (!token || token.length < 10) return res.status(400).json({ error: "Ugyldig token" });

      const pendingReview = await storage.getProductReviewByToken(token);
      if (!pendingReview) {
        return res.status(404).json({ error: "Ugyldig eller utløpt token" });
      }

      if (pendingReview.status !== "token_pending") {
        return res.json({
          valid: true,
          alreadySubmitted: true,
          customerName: pendingReview.customerName,
          customerEmail: pendingReview.customerEmail,
        });
      }

      res.json({
        valid: true,
        alreadySubmitted: false,
        customerName: pendingReview.customerName,
        customerEmail: pendingReview.customerEmail,
        orderId: pendingReview.orderId,
        reviewId: pendingReview.id,
      });
    } catch (error) {
      console.error("Token verification error:", error);
      res.status(500).json({ error: "Kunne ikke verifisere token" });
    }
  });

  app.post("/api/reviews", publicLimiter, async (req, res) => {
    try {
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig anmeldelsedata" });
      const { name, email, images, gyllenGlod, hudkvalitet, opplevdVerdi, brukervennlighet, villeAnbefalt, orderId, reviewToken, ...rest } = parsed.data;

      const imageStr = images && images.length > 0 ? JSON.stringify(images) : null;

      if (reviewToken) {
        const existing = await storage.getProductReviewByToken(reviewToken);
        if (!existing) {
          return res.status(400).json({ error: "Ugyldig anmeldelsestoken" });
        }
        if (existing.status !== "token_pending") {
          return res.status(409).json({ error: "Denne anmeldelsen er allerede sendt inn" });
        }
        const updated = await storage.updateProductReview(existing.id, {
          customerName: name,
          customerEmail: email || existing.customerEmail,
          rating: rest.rating,
          title: rest.title || "",
          content: rest.content,
          images: imageStr,
          gyllenGlod: gyllenGlod ?? null,
          hudkvalitet: hudkvalitet ?? null,
          opplevdVerdi: opplevdVerdi ?? null,
          brukervennlighet: brukervennlighet ?? null,
          villeAnbefalt: villeAnbefalt ?? null,
          status: "pending",
          verifiedPurchase: true,
        });
        return res.status(201).json(updated);
      }

      let isVerifiedPurchase = false;
      let validatedOrderId: string | null = null;

      if (orderId && email) {
        const { orders } = await import("@shared/schema");
        const [order] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .limit(1);
        if (order && order.email?.toLowerCase() === email.trim().toLowerCase()) {
          isVerifiedPurchase = true;
          validatedOrderId = order.id;

          const { productReviews } = await import("@shared/schema");
          const [existingPending] = await db
            .select()
            .from(productReviews)
            .where(and(eq(productReviews.orderId, order.id), eq(productReviews.status, "token_pending")))
            .limit(1);
          if (existingPending) {
            const updated = await storage.updateProductReview(existingPending.id, {
              customerName: name,
              customerEmail: email,
              rating: rest.rating,
              title: rest.title || "",
              content: rest.content,
              images: imageStr,
              gyllenGlod: gyllenGlod ?? null,
              hudkvalitet: hudkvalitet ?? null,
              opplevdVerdi: opplevdVerdi ?? null,
              brukervennlighet: brukervennlighet ?? null,
              villeAnbefalt: villeAnbefalt ?? null,
              status: "pending",
              verifiedPurchase: true,
            });
            return res.status(201).json(updated);
          }
        }
      }

      const review = await storage.createProductReview({
        ...rest,
        customerName: name,
        customerEmail: email || "",
        title: rest.title || "",
        images: imageStr,
        gyllenGlod: gyllenGlod ?? null,
        hudkvalitet: hudkvalitet ?? null,
        opplevdVerdi: opplevdVerdi ?? null,
        brukervennlighet: brukervennlighet ?? null,
        villeAnbefalt: villeAnbefalt ?? null,
        orderId: validatedOrderId,
        verifiedPurchase: isVerifiedPurchase,
      });
      res.status(201).json(review);
    } catch (error) {
      console.error("Kunne ikke opprette anmeldelse:", error);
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
      console.error("Kunne ikke oppdatere anmeldelse:", error);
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
      console.error("Kunne ikke godkjenne anmeldelse:", error);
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
      console.error("Kunne ikke avvise anmeldelse:", error);
      res.status(500).json({ error: "Kunne ikke avvise anmeldelse" });
    }
  });

  // Delete product review (admin only)
  app.delete("/api/admin/reviews/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteProductReview(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette anmeldelse:", error);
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
      console.error("Kunne ikke registrere stemme:", error);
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
      console.error("Kunne ikke hente videoanmeldelser:", error);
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
      console.error("Kunne ikke hente videoanmeldelse:", error);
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
      console.error("Kunne ikke opprette videoanmeldelse:", error);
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
      console.error("Kunne ikke oppdatere videoanmeldelse:", error);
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
      console.error("Kunne ikke godkjenne videoanmeldelse:", error);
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
      console.error("Kunne ikke avvise videoanmeldelse:", error);
      res.status(500).json({ error: "Kunne ikke avvise videoanmeldelse" });
    }
  });

  // Delete video review (admin only)
  app.delete("/api/admin/video-reviews/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteVideoReview(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke slette videoanmeldelse:", error);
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
      console.error("Kunne ikke oppdatere belønningsstatus:", error);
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
      console.error("Kunne ikke oppdatere gavekort-status:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere gavekort-status" });
    }
  });

  // ============ CONTENT PIPELINE ============

  app.get("/api/admin/pipeline/proposals", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string | undefined;
      const proposals = await storage.getContentProposals({ status });
      res.json(proposals);
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      const proposal = await storage.getContentProposalById(req.params.id);
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });
      res.json(proposal);
    } catch (error: any) {
      console.error("Intern feil:", error);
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
    } catch (error: any) {
      console.error("Quick suggestions error:", error);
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
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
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
      console.error("Intern feil:", error);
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
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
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
      console.error("Intern feil:", error);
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
    } catch (error: any) {
      console.error("Intern feil:", error);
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
        } catch (e) {
          console.error("Failed to create FAQ structured data:", e);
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
              step: generated.howToSteps.map((s: any, i: number) => ({
                "@type": "HowToStep",
                position: i + 1,
                name: s.name,
                text: s.text
              }))
            }),
            isActive: true,
          });
        } catch (e) {
          console.error("Failed to create HowTo structured data:", e);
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
            author: { "@type": "Organization", name: "Royal Tan" },
            publisher: { "@type": "Organization", name: "Royal Tan", url: "https://betakaroten.plus" },
            ...(generated.shortAnswer && { abstract: generated.shortAnswer }),
            ...(generated.citations && generated.citations.length > 0 && {
              citation: generated.citations.map((c: any) => ({
                "@type": "CreativeWork",
                name: c.title,
                url: c.url,
                publisher: { "@type": "Organization", name: c.publisher }
              }))
            })
          }),
          isActive: true,
        });
      } catch (e) {
        console.error("Failed to create Article structured data:", e);
      }

      await storage.updateContentProposal(req.params.id, {
        status: "published",
        articleId: newArticle.id,
      });

      res.json({ article: newArticle });
    } catch (error: any) {
      console.error("Intern feil:", error);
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
          reviewedAt: new Date(),
        });
        proposal = (await storage.getContentProposalById(proposalId))!;
        completedSteps.push("approved");
      }

      if (proposal.status === "approved") {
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

        let currentContent = generated.content;

        try {
          const cta = await generateArticleCTA(generated.title || proposal.title, generated.excerpt, currentContent);
          await storage.updateArticle(newArticle.id, {
            ctaHeadline: cta.headline,
            ctaSubheadline: cta.subheadline,
            ctaCallToAction: cta.callToAction,
          });
        } catch (ctaErr) {
          console.error("[RunFull] CTA generation failed:", ctaErr);
        }

        try {
          await generateArticleFeaturedImage(
            newArticle.id,
            generated.title || proposal.title,
            generated.excerpt,
            generated.slug,
            generated.keywords
          );
        } catch (imgErr) {
          console.error("[RunFull] Featured image generation failed:", imgErr);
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
        } catch (ctxImgErr) {
          console.error("[RunFull] Contextual image processing failed:", ctxImgErr);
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
        } catch (ilErr) {
          console.error("[RunFull] Internal link enhancement failed:", ilErr);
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
        } catch (elErr) {
          console.error("[RunFull] External link enhancement failed:", elErr);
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
        } catch (scoreErr) {
          console.error("[RunFull] SEO scoring failed:", scoreErr);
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
                mainEntity: generated.faqSchema.map((f: any) => ({
                  "@type": "Question",
                  name: f.question,
                  acceptedAnswer: { "@type": "Answer", text: f.answer }
                }))
              }),
              isActive: true,
            });
          } catch (e) {
            console.error("[RunFull] Failed to create FAQ structured data:", e);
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
                step: generated.howToSteps.map((s: any, i: number) => ({
                  "@type": "HowToStep",
                  position: i + 1,
                  name: s.name,
                  text: s.text
                }))
              }),
              isActive: true,
            });
          } catch (e) {
            console.error("[RunFull] Failed to create HowTo structured data:", e);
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
              author: { "@type": "Organization", name: "Royal Tan" },
              publisher: { "@type": "Organization", name: "Royal Tan", url: "https://betakaroten.plus" },
              ...(generated.shortAnswer && { abstract: generated.shortAnswer }),
              ...(generated.citations && generated.citations.length > 0 && {
                citation: generated.citations.map((c: any) => ({
                  "@type": "CreativeWork",
                  name: c.title,
                  url: c.url,
                  publisher: { "@type": "Organization", name: c.publisher }
                }))
              })
            }),
            isActive: true,
          });
        } catch (e) {
          console.error("[RunFull] Failed to create Article structured data:", e);
        }

        await storage.updateContentProposal(proposalId, {
          status: shouldPublish ? "published" : "written",
          articleId: newArticle.id,
        });

        completedSteps.push(shouldPublish ? "published" : "article_created");

        const finalArticle = await storage.getArticleById(newArticle.id);

        return res.json({
          success: true,
          completedSteps,
          article: finalArticle || newArticle,
          proposalStatus: shouldPublish ? "published" : "written",
        });
      }

      res.json({
        success: true,
        completedSteps,
        proposalStatus: proposal.status,
      });
    } catch (error: any) {
      console.error("[RunFull] Pipeline error:", error);
      res.status(500).json({ error: "Feil under kjøring av full pipeline: " + (error.message || "Ukjent feil") });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/reject", requireAdmin, async (req, res) => {
    try {
      await storage.updateContentProposal(req.params.id, { status: "rejected" });
      res.json({ success: true });
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.delete("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteContentProposal(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.put("/api/admin/pipeline/proposals/:id", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.updateContentProposal(req.params.id, req.body);
      res.json(updated);
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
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
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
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
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.put("/api/admin/pipeline/settings", requireAdmin, async (req, res) => {
    try {
      const settings = await storage.upsertPipelineSettings(req.body);
      res.json(settings);
    } catch (error: any) {
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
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
      console.error("Intern feil:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/autopilot-status", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const active = settings?.autoGenerateProposals === true;

      const missingRequirements: string[] = [];
      const focusKeywords = settings?.focusKeywords?.trim();
      if (!focusKeywords) {
        missingRequirements.push("Fokus-nøkkelord er ikke satt");
      }

      let publishDays: string[] = [];
      try {
        publishDays = settings?.publishDays ? JSON.parse(settings.publishDays) : [];
      } catch { publishDays = []; }
      if (publishDays.length === 0) {
        missingRequirements.push("Publiseringsdager er ikke valgt");
      }

      if (!process.env.PEXELS_API_KEY) {
        missingRequirements.push("Pexels API-nøkkel mangler for automatiske bilder (valgfritt)");
      }

      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay());
      weekStart.setHours(0, 0, 0, 0);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 7);

      const thisWeekItems = await db
        .select({ id: contentPlanItems.id, track: contentPlanItems.track })
        .from(contentPlanItems)
        .where(
          and(
            gte(contentPlanItems.publishDate, weekStart),
            lte(contentPlanItems.publishDate, weekEnd),
            inArray(contentPlanItems.status, ["approved", "generating", "generated"])
          )
        );

      const pillarThisWeek = thisWeekItems.filter(i => i.track !== "research").length;
      const researchThisWeek = thisWeekItems.filter(i => i.track === "research").length;

      const pillarTargetPerWeek = settings?.pillarFrequency ?? settings?.articlesPerWeek ?? 2;
      const researchTargetPerWeek = settings?.researchFrequency ?? 1;
      const targetPerWeek = pillarTargetPerWeek + (settings?.researchEnabled ? researchTargetPerWeek : 0);

      const [discoveredCount] = await db
        .select({ count: sql<number>`count(*)` })
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.source, "auto_research"));

      let nextPublishDate: string | null = null;
      if (publishDays.length > 0) {
        const dayMap: Record<string, number> = {
          sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
          thursday: 4, friday: 5, saturday: 6,
        };
        const targetDayNums = publishDays.map(d => dayMap[d.toLowerCase()]).filter(d => d !== undefined);
        for (let offset = 0; offset <= 14; offset++) {
          const d = new Date(now);
          d.setDate(now.getDate() + offset);
          if (targetDayNums.includes(d.getDay())) {
            nextPublishDate = d.toISOString().split("T")[0];
            break;
          }
        }
      }

      res.json({
        active,
        articlesThisWeek: thisWeekItems.length,
        targetPerWeek,
        pillarArticlesThisWeek: pillarThisWeek,
        pillarTargetPerWeek,
        researchEnabled: settings?.researchEnabled ?? false,
        researchArticlesThisWeek: researchThisWeek,
        researchTargetPerWeek,
        lastResearchRunAt: settings?.lastResearchRunAt?.toISOString() ?? null,
        discoveredKeywordsCount: Number(discoveredCount?.count ?? 0),
        nextPublishDate,
        publishDays,
        generationHour: settings?.generationHour ?? 6,
        missingRequirements,
        hasImageKey: !!process.env.PEXELS_API_KEY,
      });
    } catch (error: any) {
      console.error("Autopilot status error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/autopilot/toggle", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const newValue = !(settings?.autoGenerateProposals ?? false);
      const updated = await storage.upsertPipelineSettings({ autoGenerateProposals: newValue });
      res.json({ active: updated.autoGenerateProposals, message: newValue ? "Automatikken er startet" : "Automatikken er stoppet" });
    } catch (error: any) {
      console.error("Autopilot toggle error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/autopilot/run-now", requireAdmin, async (_req, res) => {
    try {
      const { processAutoPipeline } = await import("../scheduler/index");
      await processAutoPipeline(true);
      res.json({ success: true, message: "Auto-pipeline kjørt manuelt" });
    } catch (error: any) {
      console.error("Autopilot run-now error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/research/discover", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const focusKeywords = settings?.focusKeywords
        ? settings.focusKeywords.split(",").map((k: string) => k.trim()).filter((k: string) => k.length > 0)
        : [];
      if (focusKeywords.length === 0) {
        return res.status(400).json({ error: "Ingen kjerneord konfigurert. Sett fokus-nøkkelord først." });
      }

      const { discoverOpportunityKeywords, saveDiscoveredKeywords } = await import("../keyword-research");
      const opportunities = await discoverOpportunityKeywords(focusKeywords);

      if (opportunities.length > 0) {
        await saveDiscoveredKeywords(opportunities);
      }

      if (settings) {
        await db.update(pipelineSettings).set({ lastResearchRunAt: new Date() }).where(eq(pipelineSettings.id, settings.id));
      }

      res.json({ opportunities, count: opportunities.length });
    } catch (error: any) {
      console.error("Research discover error:", error);
      res.status(500).json({ error: "Feil ved nøkkelord-research" });
    }
  });

  app.get("/api/admin/pipeline/research/latest", requireAdmin, async (_req, res) => {
    try {
      const keywords = await db
        .select()
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.source, "auto_research"))
        .orderBy(desc(keywordSuggestions.createdAt))
        .limit(20);
      res.json(keywords);
    } catch (error: any) {
      console.error("Research latest error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.get("/api/admin/pipeline/wizard/recommendations", requireAdmin, async (_req, res) => {
    try {
      const [settings] = await db.select().from(pipelineSettings).limit(1);

      const allArticles = await db.select({
        id: articles.id,
        title: articles.title,
        slug: articles.slug,
        categoryId: articles.categoryId,
        views: articles.views,
        seoScore: articles.seoScore,
        llmScore: articles.llmScore,
        readabilityScore: articles.readabilityScore,
        status: articles.status,
        publishedAt: articles.publishedAt,
        content: articles.content,
        keywords: articles.keywords,
      }).from(articles);

      const publishedArticles = allArticles.filter(a => a.status === "published");

      const allCategories = await db.select().from(categories);

      const topKeywords = await db.select()
        .from(keywordSuggestions)
        .where(eq(keywordSuggestions.used, false))
        .orderBy(sql`COALESCE(${keywordSuggestions.relevanceScore}, 0) * COALESCE(${keywordSuggestions.estimatedTraffic}, 100) DESC`)
        .limit(15);

      const risingKeywords = await db.select()
        .from(keywordRankings)
        .where(and(
          sql`${keywordRankings.position} IS NOT NULL`,
          sql`${keywordRankings.previousPosition} IS NOT NULL`,
          sql`${keywordRankings.position} < ${keywordRankings.previousPosition}`
        ))
        .orderBy(sql`(${keywordRankings.previousPosition} - ${keywordRankings.position}) DESC`)
        .limit(10);

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const pvByDay = await db.select({
        dayOfWeek: sql<number>`EXTRACT(DOW FROM ${pageViews.createdAt})`.as("dow"),
        count: sql<number>`count(*)`.as("cnt"),
      }).from(pageViews)
        .where(gte(pageViews.createdAt, thirtyDaysAgo))
        .groupBy(sql`EXTRACT(DOW FROM ${pageViews.createdAt})`);

      const convByDay = await db.select({
        dayOfWeek: sql<number>`EXTRACT(DOW FROM ${conversions.createdAt})`.as("dow"),
        count: sql<number>`count(*)`.as("cnt"),
        totalValue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`.as("val"),
      }).from(conversions)
        .where(gte(conversions.createdAt, thirtyDaysAgo))
        .groupBy(sql`EXTRACT(DOW FROM ${conversions.createdAt})`);

      const pvByHour = await db.select({
        hour: sql<number>`EXTRACT(HOUR FROM ${pageViews.createdAt})`.as("hr"),
        count: sql<number>`count(*)`.as("cnt"),
      }).from(pageViews)
        .where(gte(pageViews.createdAt, thirtyDaysAgo))
        .groupBy(sql`EXTRACT(HOUR FROM ${pageViews.createdAt})`)
        .orderBy(sql`count(*) DESC`)
        .limit(5);

      const convByLanding = await db.select({
        landingPage: conversions.landingPage,
        count: sql<number>`count(*)`.as("cnt"),
        totalValue: sql<number>`COALESCE(SUM(${conversions.value}), 0)`.as("val"),
      }).from(conversions)
        .where(and(
          gte(conversions.createdAt, thirtyDaysAgo),
          sql`${conversions.landingPage} LIKE '/artikkel/%' OR ${conversions.landingPage} LIKE '/blogg/%'`
        ))
        .groupBy(conversions.landingPage)
        .orderBy(sql`count(*) DESC`)
        .limit(10);

      const convertingArticleSlugs = convByLanding
        .filter(c => c.landingPage)
        .map(c => {
          const parts = c.landingPage!.split("/");
          return parts[parts.length - 1];
        });
      const convertingArticles = publishedArticles.filter(a => convertingArticleSlugs.includes(a.slug));

      const categoryPerformance = allCategories.map(cat => {
        const catArticles = publishedArticles.filter(a => a.categoryId === cat.id);
        const catConversions = convByLanding.filter(c => {
          if (!c.landingPage) return false;
          const slug = c.landingPage.split("/").pop();
          return catArticles.some(a => a.slug === slug);
        });
        return {
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          articleCount: catArticles.length,
          avgSeoScore: catArticles.length > 0 ? Math.round(catArticles.reduce((s, a) => s + (a.seoScore || 0), 0) / catArticles.length) : 0,
          totalViews: catArticles.reduce((s, a) => s + (a.views || 0), 0),
          conversions: catConversions.reduce((s, c) => s + Number(c.count), 0),
          revenue: catConversions.reduce((s, c) => s + Number(c.totalValue), 0),
        };
      }).sort((a, b) => b.conversions - a.conversions || b.totalViews - a.totalViews);

      const engagementData = await db.select({
        avgScrollDepth: sql<number>`AVG(${touchpoints.scrollDepthMax})`.as("asd"),
        avgTimeOnPage: sql<number>`AVG(${touchpoints.timeOnPageMs})`.as("atp"),
        totalTouchpoints: sql<number>`count(*)`.as("cnt"),
        avgCtaClicks: sql<number>`AVG(${touchpoints.ctaClickCount})`.as("acc"),
        bounceRate: sql<number>`AVG(CASE WHEN ${touchpoints.bounced} THEN 1 ELSE 0 END)`.as("br"),
      }).from(touchpoints)
        .where(gte(touchpoints.createdAt, thirtyDaysAgo));

      const deviceBreakdown = await db.select({
        deviceType: touchpoints.deviceType,
        count: sql<number>`count(*)`.as("cnt"),
      }).from(touchpoints)
        .where(and(
          gte(touchpoints.createdAt, thirtyDaysAgo),
          sql`${touchpoints.deviceType} IS NOT NULL`
        ))
        .groupBy(touchpoints.deviceType);

      const countryBreakdown = await db.select({
        country: sessions.country,
        count: sql<number>`count(*)`.as("cnt"),
      }).from(sessions)
        .where(and(
          gte(sessions.firstSeen, thirtyDaysAgo),
          sql`${sessions.country} IS NOT NULL`
        ))
        .groupBy(sessions.country)
        .orderBy(sql`count(*) DESC`)
        .limit(5);

      const totalArticles = publishedArticles.length;
      const firstPublishedAt = publishedArticles
        .filter(a => a.publishedAt)
        .sort((a, b) => new Date(a.publishedAt!).getTime() - new Date(b.publishedAt!).getTime())[0]?.publishedAt;
      const weeksActive = firstPublishedAt
        ? Math.max(1, Math.floor((Date.now() - new Date(firstPublishedAt).getTime()) / (7 * 24 * 60 * 60 * 1000)))
        : 0;
      const contentPhase = totalArticles < 10 || weeksActive < 4 ? "cold_start"
        : totalArticles < 30 || weeksActive < 12 ? "learning"
        : "optimizing";

      const wordCountBuckets = publishedArticles.map(a => {
        const wordCount = a.content ? a.content.split(/\s+/).length : 0;
        return {
          ...a,
          wordCount,
          bucket: wordCount < 800 ? "short" : wordCount < 1500 ? "medium" : wordCount < 2500 ? "long" : "extra-long",
        };
      });
      const bucketStats: Record<string, { count: number; avgSeo: number; totalViews: number }> = {};
      for (const a of wordCountBuckets) {
        if (!bucketStats[a.bucket]) bucketStats[a.bucket] = { count: 0, avgSeo: 0, totalViews: 0 };
        bucketStats[a.bucket].count++;
        bucketStats[a.bucket].avgSeo += (a.seoScore || 0);
        bucketStats[a.bucket].totalViews += (a.views || 0);
      }
      for (const key of Object.keys(bucketStats)) {
        if (bucketStats[key].count > 0) bucketStats[key].avgSeo = Math.round(bucketStats[key].avgSeo / bucketStats[key].count);
      }

      const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

      const recommendedDays = pvByDay
        .sort((a, b) => Number(b.count) - Number(a.count))
        .slice(0, 3)
        .map(d => dayNames[Number(d.dayOfWeek)]);

      const recommendedFrequency = contentPhase === "cold_start" ? 3
        : contentPhase === "learning" ? 2
        : Math.max(2, Math.min(5, Math.round(totalArticles / weeksActive)));

      const topPeakHour = pvByHour.length > 0 ? Number(pvByHour[0].hour) : 6;

      const topConvertingKeywords = convertingArticles
        .filter(a => a.keywords)
        .map(a => a.keywords!.split(",").map(k => k.trim()))
        .flat()
        .filter(k => k.length > 0);

      const topConvertingCategories = categoryPerformance
        .filter(c => c.conversions > 0)
        .map(c => c.name);

      const recommendedKeywords = Array.from(new Set([
        ...topConvertingKeywords.slice(0, 5),
        ...topKeywords.slice(0, 5).map(k => k.keyword),
      ])).slice(0, 8);

      const bestLength = Object.entries(bucketStats)
        .sort(([, a], [, b]) => (b.totalViews / (b.count || 1)) - (a.totalViews / (a.count || 1)))[0]?.[0] || "medium";

      const recommendedCategoryDist: Record<string, number> = {};
      const totalCatConversions = categoryPerformance.reduce((s, c) => s + c.conversions, 0);
      for (const cat of categoryPerformance) {
        if (totalCatConversions > 0) {
          recommendedCategoryDist[cat.slug] = Math.max(5, Math.round((cat.conversions / totalCatConversions) * 100));
        } else if (cat.articleCount > 0) {
          recommendedCategoryDist[cat.slug] = Math.round((cat.articleCount / Math.max(1, totalArticles)) * 100);
        } else {
          recommendedCategoryDist[cat.slug] = Math.round(100 / Math.max(1, allCategories.length));
        }
      }
      const distTotal = Object.values(recommendedCategoryDist).reduce((s, v) => s + v, 0);
      if (distTotal > 0 && distTotal !== 100) {
        const scale = 100 / distTotal;
        for (const key of Object.keys(recommendedCategoryDist)) {
          recommendedCategoryDist[key] = Math.round(recommendedCategoryDist[key] * scale);
        }
      }

      res.json({
        keywords: {
          recommended: recommendedKeywords,
          topUnused: topKeywords.map(k => ({
            id: k.id,
            keyword: k.keyword,
            searchVolume: k.searchVolume,
            difficulty: k.difficulty,
            relevanceScore: k.relevanceScore,
            estimatedTraffic: k.estimatedTraffic,
            searchIntent: k.searchIntent,
          })),
          rising: risingKeywords.map(k => ({
            keyword: k.keyword,
            position: k.position,
            previousPosition: k.previousPosition,
            improvement: (k.previousPosition || 0) - (k.position || 0),
          })),
          topConverting: topConvertingKeywords.slice(0, 8),
          topConvertingCategories,
          convertingArticles: convByLanding.slice(0, 5).map(c => ({
            page: c.landingPage,
            conversions: Number(c.count),
            revenue: Number(c.totalValue),
          })),
        },
        schedule: {
          recommendedDays,
          recommendedFrequency,
          peakHour: topPeakHour,
          peakHours: pvByHour.map(h => ({ hour: Number(h.hour), views: Number(h.count) })),
          trafficByDay: pvByDay.map(d => ({
            day: dayNames[Number(d.dayOfWeek)],
            dayIndex: Number(d.dayOfWeek),
            views: Number(d.count),
          })).sort((a, b) => b.views - a.views),
          conversionsByDay: convByDay.map(d => ({
            day: dayNames[Number(d.dayOfWeek)],
            dayIndex: Number(d.dayOfWeek),
            conversions: Number(d.count),
            revenue: Number(d.totalValue),
          })).sort((a, b) => b.conversions - a.conversions),
          recommendedDaysBeforePublish: contentPhase === "cold_start" ? 1 : contentPhase === "learning" ? 2 : 3,
        },
        strategy: {
          recommendedTone: "informativ",
          recommendedLength: bestLength,
          recommendedAudience: "Voksne 25-55 år interessert i helse, hudpleie og naturlige kosttilskudd",
          contentPhase,
          weeksActive,
          totalArticles,
          avgSeoScore: publishedArticles.length > 0
            ? Math.round(publishedArticles.reduce((s, a) => s + (a.seoScore || 0), 0) / publishedArticles.length)
            : 0,
          engagement: {
            avgScrollDepth: Math.round(Number(engagementData[0]?.avgScrollDepth || 0)),
            avgTimeOnPageSec: Math.round(Number(engagementData[0]?.avgTimeOnPage || 0) / 1000),
            bounceRate: Math.round(Number(engagementData[0]?.bounceRate || 0) * 100),
            avgCtaClicks: Number(engagementData[0]?.avgCtaClicks || 0).toFixed(1),
          },
          devices: deviceBreakdown.map(d => ({ type: d.deviceType, count: Number(d.count) })),
          countries: countryBreakdown.map(c => ({ country: c.country, count: Number(c.count) })),
          lengthPerformance: bucketStats,
        },
        categories: {
          performance: categoryPerformance,
          recommendedDistribution: recommendedCategoryDist,
        },
        automation: {
          contentPhase,
          recommendAutoPublish: contentPhase === "cold_start",
          recommendResearch: true,
          recommendedPillarFrequency: contentPhase === "cold_start" ? 3 : 2,
          recommendedResearchFrequency: 1,
          avgRecentSeoScore: (() => {
            const recent = publishedArticles
              .filter(a => a.publishedAt && new Date(a.publishedAt) > thirtyDaysAgo)
              .map(a => a.seoScore || 0);
            return recent.length > 0 ? Math.round(recent.reduce((s, v) => s + v, 0) / recent.length) : 0;
          })(),
          missingRequirements: [
            ...(!process.env.PEXELS_API_KEY ? ["PEXELS_API_KEY mangler (bilder)"] : []),
            ...(!process.env.OPENAI_API_KEY ? ["OPENAI_API_KEY mangler (AI-bilder)"] : []),
          ],
        },
      });
    } catch (error: any) {
      console.error("Wizard recommendations error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });

  app.post("/api/admin/pipeline/wizard/complete", requireAdmin, async (req, res) => {
    try {
      const {
        focusKeywords, focusTopics, publishDays, articlesPerWeek,
        generationHour, daysBeforePublish, defaultTone, defaultAudience,
        defaultLength, brandMentionLevel, styleGuide, categoryDistribution,
        articleTypeDistribution,
        autoGenerateProposals, autoPublish, researchEnabled,
        pillarFrequency, researchFrequency,
      } = req.body;

      const settingsData: Record<string, any> = {};
      if (focusKeywords !== undefined) settingsData.focusKeywords = focusKeywords;
      if (focusTopics !== undefined) settingsData.focusTopics = focusTopics;
      if (publishDays !== undefined) settingsData.publishDays = JSON.stringify(publishDays);
      if (articlesPerWeek !== undefined) settingsData.articlesPerWeek = articlesPerWeek;
      if (generationHour !== undefined) settingsData.generationHour = generationHour;
      if (daysBeforePublish !== undefined) settingsData.daysBeforePublish = daysBeforePublish;
      if (defaultTone !== undefined) settingsData.defaultTone = defaultTone;
      if (defaultAudience !== undefined) settingsData.defaultAudience = defaultAudience;
      if (defaultLength !== undefined) settingsData.defaultLength = defaultLength;
      if (brandMentionLevel !== undefined) settingsData.brandMentionLevel = brandMentionLevel;
      if (styleGuide !== undefined) settingsData.styleGuide = styleGuide;
      if (categoryDistribution !== undefined) settingsData.categoryDistribution = JSON.stringify(categoryDistribution);
      if (articleTypeDistribution !== undefined) settingsData.articleTypeDistribution = JSON.stringify(articleTypeDistribution);
      if (autoGenerateProposals !== undefined) settingsData.autoGenerateProposals = autoGenerateProposals;
      if (autoPublish !== undefined) settingsData.autoPublish = autoPublish;
      if (researchEnabled !== undefined) settingsData.researchEnabled = researchEnabled;
      if (pillarFrequency !== undefined) settingsData.pillarFrequency = pillarFrequency;
      if (researchFrequency !== undefined) settingsData.researchFrequency = researchFrequency;

      const saved = await storage.upsertPipelineSettings(settingsData);

      if (autoGenerateProposals) {
        try {
          const { processAutoPipeline } = await import("../scheduler/index");
          await processAutoPipeline(true);
        } catch (pipeErr) {
          console.error("Wizard auto-pipeline trigger error:", pipeErr);
        }
      }

      res.json({ success: true, settings: saved });
    } catch (error: any) {
      console.error("Wizard complete error:", error);
      res.status(500).json({ error: "Intern feil" });
    }
  });
}