import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { isValidId } from "./shared";
import { db } from "../db";
import { eq, desc, and, sql, gte } from "drizzle-orm";
import { articles, magicLinks, reviewComments, aiFeedbackRules, articleVersions, aiAuditLogs } from "@shared/schema";
import crypto from "crypto";
import rateLimit from "express-rate-limit";
import { reviseArticleSection } from "../anthropic";
import { sendReviewEmail } from "../email";
import { generateArticleFeaturedImage, processArticleImages, previewImagePlan, regenerateSingleImage } from "../image-pipeline";

const magicLinkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: "For mange forsøk. Prøv igjen om 15 minutter." },
});

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}

function parseArticleSections(html: string): Array<{ index: number; type: string; preview: string; htmlContent: string }> {
  if (!html) return [];

  const sections: Array<{ index: number; type: string; preview: string; htmlContent: string }> = [];
  const splitPattern = /(<h2[\s>]|<h3[\s>]|<figure[\s>]|<blockquote[\s>]|<div\s+class="key-takeaway"|<div\s+class="faq-section")/i;

  const parts = html.split(splitPattern);

  let buffer = "";
  let sectionIndex = 0;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];

    if (splitPattern.test(part)) {
      if (buffer.trim()) {
        const text = stripHtml(buffer);
        if (text) {
          sections.push({
            index: sectionIndex++,
            type: "p",
            preview: text.slice(0, 100),
            htmlContent: buffer.trim(),
          });
        }
      }
      buffer = "";

      let fullBlock = part;
      if (i + 1 < parts.length && !splitPattern.test(parts[i + 1])) {
        fullBlock += parts[i + 1];
        i++;
      }

      let type = "p";
      if (/^<h2/i.test(part)) type = "h2";
      else if (/^<h3/i.test(part)) type = "h3";
      else if (/^<figure/i.test(part)) type = "figure";
      else if (/^<blockquote/i.test(part)) type = "blockquote";
      else if (/key-takeaway/i.test(part)) type = "key-takeaway";
      else if (/faq-section/i.test(part)) type = "faq";

      const text = stripHtml(fullBlock);
      sections.push({
        index: sectionIndex++,
        type,
        preview: text.slice(0, 100),
        htmlContent: fullBlock.trim(),
      });
    } else {
      buffer += part;
    }
  }

  if (buffer.trim()) {
    const text = stripHtml(buffer);
    if (text) {
      sections.push({
        index: sectionIndex++,
        type: "p",
        preview: text.slice(0, 100),
        htmlContent: buffer.trim(),
      });
    }
  }

  return sections;
}

export function registerContentReviewRoutes(app: Express) {
  app.get("/api/auth/magic/:token", magicLinkLimiter, async (req, res) => {
    try {
      const { token } = req.params;

      if (!/^[a-f0-9]{64}$/i.test(token)) {
        return res.status(400).json({ error: "Ugyldig lenke" });
      }

      const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

      const [magicLink] = await db
        .select()
        .from(magicLinks)
        .where(eq(magicLinks.token, hashedToken))
        .limit(1);

      if (!magicLink) {
        return res.status(404).json({ error: "Lenken er ugyldig eller utløpt" });
      }

      if (magicLink.usedAt) {
        return res.status(410).json({ error: "Lenken er allerede brukt" });
      }

      if (new Date(magicLink.expiresAt) < new Date()) {
        return res.status(410).json({ error: "Lenken er utløpt" });
      }

      if (!magicLink.userId) {
        return res.status(403).json({ error: "Ugyldig lenke - mangler bruker" });
      }

      await db
        .update(magicLinks)
        .set({ usedAt: new Date() })
        .where(eq(magicLinks.id, magicLink.id));

      req.session.isAdmin = true;
      req.session.userId = magicLink.userId;
      req.session.role = "reviewer";

      res.redirect(`/admin/review/${magicLink.articleId}`);
    } catch (error) {
      console.error("Kunne ikke autentisere:", error);
      res.status(500).json({ error: "Kunne ikke autentisere" });
    }
  });

  app.get("/api/admin/review/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const [article] = await db
        .select()
        .from(articles)
        .where(eq(articles.id, articleId))
        .limit(1);

      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      const sections = parseArticleSections(article.content || "");

      const comments = await db
        .select()
        .from(reviewComments)
        .where(eq(reviewComments.articleId, articleId))
        .orderBy(reviewComments.createdAt);

      res.json({
        article,
        sections,
        comments,
        qualityScore: article.aiQualityScore,
      });
    } catch (error) {
      console.error("Kunne ikke hente anmeldelsesdata:", error);
      res.status(500).json({ error: "Kunne ikke hente anmeldelsesdata" });
    }
  });

  app.post("/api/admin/review/:articleId/feedback", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const { comments: feedbackComments } = req.body;
      if (!Array.isArray(feedbackComments) || feedbackComments.length === 0) {
        return res.status(400).json({ error: "Kommentarer er påkrevd" });
      }

      const reviewerEmail = req.session.userId || "unknown";

      for (const comment of feedbackComments) {
        await db.insert(reviewComments).values({
          articleId,
          sectionIndex: comment.sectionIndex,
          sectionType: comment.sectionType || null,
          sectionPreview: comment.sectionPreview || null,
          comment: comment.comment,
          reviewerEmail,
        });
      }

      await db
        .update(articles)
        .set({ reviewStatus: "changes_requested", updatedAt: new Date() })
        .where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "review_feedback",
        userMessage: `${feedbackComments.length} kommentarer sendt`,
        metadata: JSON.stringify({ commentCount: feedbackComments.length }),
      });

      res.json({ success: true, commentCount: feedbackComments.length });
    } catch (error) {
      console.error("Kunne ikke lagre tilbakemelding:", error);
      res.status(500).json({ error: "Kunne ikke lagre tilbakemelding" });
    }
  });

  app.post("/api/admin/review/:articleId/approve", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const [article] = await db
        .select()
        .from(articles)
        .where(eq(articles.id, articleId))
        .limit(1);

      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      let published = false;
      const warnings: string[] = [];
      const updateData: Record<string, any> = {
        reviewStatus: "approved",
        updatedAt: new Date(),
      };

      if (article.scheduledAt && new Date(article.scheduledAt) > new Date()) {
        // Keep scheduled status
      } else {
        updateData.status = "published";
        updateData.publishedAt = new Date();
        published = true;

        if (!article.featuredImageUrl) {
          try {
            const imgResult = await generateArticleFeaturedImage(
              article.id, article.title, article.excerpt, article.slug, article.keywords
            );
            if (!imgResult) {
              warnings.push("Publisert uten hovedbilde");
            }
          } catch (imgErr) {
            console.error("[Review Approve] Featured image failed:", imgErr);
            warnings.push("Publisert uten hovedbilde");
          }
        }

        const hasUnprocessed = /data-widget="contextual-image"/.test(article.content);
        if (hasUnprocessed) {
          try {
            const enriched = await processArticleImages(article.id, article.content, article.slug, article.title);
            if (enriched !== article.content) {
              updateData.content = enriched;
            }
          } catch (ctxErr) {
            console.error("[Review Approve] Contextual images failed:", ctxErr);
            warnings.push("Noen innholdsbilder kunne ikke genereres");
          }
        }

        if (warnings.length === 0) {
          updateData.imageStatus = "complete";
        }
      }

      await db
        .update(articles)
        .set(updateData)
        .where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "review_approved",
        userMessage: published ? "Godkjent og publisert" : "Godkjent (planlagt)",
        metadata: JSON.stringify({ published, warnings }),
      });

      res.json({ success: true, published, warnings: warnings.length > 0 ? warnings : undefined });
    } catch (error) {
      console.error("Kunne ikke godkjenne artikkel:", error);
      res.status(500).json({ error: "Kunne ikke godkjenne artikkel" });
    }
  });

  app.post("/api/admin/review/:articleId/reject", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const { reason } = req.body;

      await db
        .update(articles)
        .set({
          reviewStatus: null,
          status: "draft",
          updatedAt: new Date(),
        })
        .where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "review_rejected",
        userMessage: reason || "Avvist uten begrunnelse",
        metadata: JSON.stringify({ reason: reason || null }),
      });

      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke avvise artikkel:", error);
      res.status(500).json({ error: "Kunne ikke avvise artikkel" });
    }
  });

  app.put("/api/admin/review/:articleId/edit", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const [article] = await db
        .select()
        .from(articles)
        .where(eq(articles.id, articleId))
        .limit(1);

      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      const { title, content, excerpt, metaTitle, metaDescription } = req.body;

      const [latestVersion] = await db
        .select({ versionNumber: articleVersions.versionNumber })
        .from(articleVersions)
        .where(eq(articleVersions.articleId, articleId))
        .orderBy(desc(articleVersions.versionNumber))
        .limit(1);

      const nextVersion = (latestVersion?.versionNumber || 0) + 1;

      await db.insert(articleVersions).values({
        articleId,
        title: article.title,
        content: article.content,
        excerpt: article.excerpt,
        versionNumber: nextVersion,
        createdBy: req.session.userId || null,
      });

      const updateData: Record<string, any> = {
        updatedAt: new Date(),
        version: (article.version || 1) + 1,
      };

      if (title !== undefined) updateData.title = title;
      if (content !== undefined) updateData.content = content;
      if (excerpt !== undefined) updateData.excerpt = excerpt;
      if (metaTitle !== undefined) updateData.metaTitle = metaTitle;
      if (metaDescription !== undefined) updateData.metaDescription = metaDescription;

      await db
        .update(articles)
        .set(updateData)
        .where(eq(articles.id, articleId));

      const [updated] = await db
        .select()
        .from(articles)
        .where(eq(articles.id, articleId))
        .limit(1);

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "manual_edit",
        userMessage: "Direkte redigering fra anmeldelsesside",
        metadata: JSON.stringify({
          fieldsEdited: Object.keys(req.body),
          versionNumber: nextVersion,
        }),
      });

      res.json(updated);
    } catch (error) {
      console.error("Kunne ikke oppdatere artikkel:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere artikkel" });
    }
  });

  app.post("/api/admin/review/:articleId/send-link", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const [article] = await db
        .select()
        .from(articles)
        .where(eq(articles.id, articleId))
        .limit(1);

      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      if (!req.session.userId) {
        return res.status(403).json({ error: "Ingen bruker-ID i sesjonen" });
      }

      const token = crypto.randomBytes(32).toString("hex");
      const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

      await db.insert(magicLinks).values({
        token: hashedToken,
        userId: req.session.userId,
        articleId,
        expiresAt,
      });

      const articleUpdate: Record<string, any> = {
        reviewToken: token,
        reviewTokenExpires: expiresAt,
        updatedAt: new Date(),
      };

      if (article.reviewStatus !== "pending_review") {
        articleUpdate.reviewStatus = "pending_review";
      }

      await db
        .update(articles)
        .set(articleUpdate)
        .where(eq(articles.id, articleId));

      const baseUrl = process.env.SITE_URL || "https://betakaroten.plus";
      const fullMagicUrl = `${baseUrl}/api/auth/magic/${token}`;

      const { adminEmail } = req.body;
      if (adminEmail) {
        const sections = parseArticleSections(article.content || "");
        const publishDate = article.publishedAt
          ? new Date(article.publishedAt).toLocaleDateString("nb-NO")
          : "Ikke satt";

        sendReviewEmail({
          adminEmail,
          articleTitle: article.title,
          articleExcerpt: article.excerpt || "",
          publishDate,
          magicLinkUrl: fullMagicUrl,
          sectionCount: sections.length,
        }).catch(err => console.error("[ContentReview] Failed to send review email:", err));
      }

      res.json({
        token,
        url: `/api/auth/magic/${token}`,
        fullUrl: fullMagicUrl,
        expiresAt,
      });
    } catch (error) {
      console.error("Kunne ikke opprette anmeldelseslenke:", error);
      res.status(500).json({ error: "Kunne ikke opprette anmeldelseslenke" });
    }
  });

  app.post("/api/admin/review/:articleId/revise-section", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) {
        return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      }

      const { sectionIndex, feedback } = req.body;
      if (typeof sectionIndex !== "number" || !feedback || typeof feedback !== "string") {
        return res.status(400).json({ error: "Mangler seksjon-indeks eller tilbakemelding" });
      }

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) {
        return res.status(404).json({ error: "Artikkel ikke funnet" });
      }

      const sections = parseArticleSections(article.content || "");
      const section = sections.find(s => s.index === sectionIndex);
      if (!section) {
        return res.status(404).json({ error: "Seksjon ikke funnet" });
      }

      const revisedHtml = await reviseArticleSection(
        article.content || "",
        section.htmlContent,
        feedback,
        article.title
      );

      let updatedContent = article.content || "";
      updatedContent = updatedContent.replace(section.htmlContent, revisedHtml);

      await db.update(articles).set({
        content: updatedContent,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      await db.insert(reviewComments).values({
        articleId,
        sectionIndex,
        comment: `[AI-revisjon] ${feedback}`,
        actionTaken: "ai_revised",
      });

      res.json({ success: true, revisedHtml, sectionIndex });
    } catch (error) {
      console.error("Revision error:", error);
      res.status(500).json({ error: "Kunne ikke revidere seksjon" });
    }
  });

  app.get("/api/admin/articles/:articleId/image-plan", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const plan = await previewImagePlan(article.title, article.excerpt, article.keywords);
      res.json({
        articleId,
        title: article.title,
        currentImage: article.featuredImageUrl || null,
        plan,
      });
    } catch (error) {
      console.error("Image plan preview error:", error);
      res.status(500).json({ error: "Kunne ikke generere bildeplan" });
    }
  });

  app.get("/api/admin/content-review/:articleId/image-plan", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId));
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const plan = await previewImagePlan(article.title, article.keywords, article.excerpt);
      res.json(plan);
    } catch (error) {
      console.error("Image plan error:", error);
      res.status(500).json({ error: "Kunne ikke generere bildeplan" });
    }
  });

  app.post("/api/admin/articles/:articleId/regenerate-image", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const result = await generateArticleFeaturedImage(
        articleId,
        article.title,
        article.excerpt,
        article.slug,
        article.keywords
      );

      if (result) {
        res.json({ success: true, url: result.url, alt: result.alt });
      } else {
        res.status(500).json({ error: "Bildegenerering feilet" });
      }
    } catch (error) {
      console.error("Image regeneration error:", error);
      res.status(500).json({ error: "Kunne ikke regenerere bilde" });
    }
  });

  app.post("/api/admin/content-review/:articleId/regenerate-image", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId));
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const result = await generateArticleFeaturedImage(
        articleId,
        article.title,
        article.excerpt,
        article.slug,
        article.keywords
      );

      if (result) {
        res.json({ success: true, url: result.url, alt: result.alt });
      } else {
        res.status(500).json({ error: "Kunne ikke generere nytt bilde" });
      }
    } catch (error) {
      console.error("Image regeneration error:", error);
      res.status(500).json({ error: "Feil ved bildegenerering" });
    }
  });

  app.patch("/api/admin/articles/:articleId/swap-image", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      const { imageUrl, imageAlt } = req.body;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      await db.update(articles).set({
        featuredImageUrl: imageUrl,
        featuredImageAlt: imageAlt || article.featuredImageAlt,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      res.json({ success: true, imageUrl, imageAlt: imageAlt || article.featuredImageAlt });
    } catch (error) {
      console.error("Image swap error:", error);
      res.status(500).json({ error: "Kunne ikke bytte bilde" });
    }
  });

  app.post("/api/admin/content-review/:articleId/regenerate-image", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId));
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const result = await generateArticleFeaturedImage(
        articleId,
        article.title,
        article.excerpt,
        article.slug,
        article.keywords
      );

      if (result) {
        res.json({ success: true, url: result.url, alt: result.alt });
      } else {
        res.status(500).json({ error: "Kunne ikke generere nytt bilde" });
      }
    } catch (error) {
      console.error("Image regeneration error:", error);
      res.status(500).json({ error: "Feil ved bildegenerering" });
    }
  });

  app.post("/api/admin/pipeline/proposals/:id/image-plan", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });

      const { contentProposals } = await import("@shared/schema");
      const [proposal] = await db.select().from(contentProposals).where(eq(contentProposals.id, id));
      if (!proposal) return res.status(404).json({ error: "Forslag ikke funnet" });

      const plan = await previewImagePlan(proposal.title, proposal.keyword, proposal.introPreview);
      res.json(plan);
    } catch (error) {
      console.error("Proposal image plan error:", error);
      res.status(500).json({ error: "Kunne ikke generere bildeplan" });
    }
  });
}
