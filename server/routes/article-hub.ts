import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { eq, desc } from "drizzle-orm";
import {
  articles,
  contentPlanItems,
  reviewComments,
  aiAuditLogs,
  articleVersions,
  pipelineSettings,
  topicClusters,
} from "@shared/schema";
import { isValidId } from "./shared";
import { reviseArticleSection, generateArticleRefresh } from "../anthropic";
import { runFullCritic, type CriticInput, type CriticResult } from "../engines/critic-engine";
import { logger } from "../logger";

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function parseSections(html: string): Array<{ index: number; type: string; preview: string; htmlContent: string }> {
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
          sections.push({ index: sectionIndex++, type: "p", preview: text.slice(0, 100), htmlContent: buffer.trim() });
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
      sections.push({ index: sectionIndex++, type, preview: text.slice(0, 100), htmlContent: fullBlock.trim() });
    } else {
      buffer += part;
    }
  }
  if (buffer.trim()) {
    const text = stripHtml(buffer);
    if (text) {
      sections.push({ index: sectionIndex++, type: "p", preview: text.slice(0, 100), htmlContent: buffer.trim() });
    }
  }
  return sections;
}

function inferFunnelStage(article: { keywords: string | null; categoryId: string | null }): "cold" | "warm" | "hot" {
  const kw = (article.keywords || "").toLowerCase();
  if (/kjøp|bestill|tilbud|rabatt|pris/.test(kw)) return "hot";
  if (/anmeldelse|erfaring|sammenligning|test/.test(kw)) return "warm";
  return "cold";
}

function buildCriticInput(article: {
  title: string;
  excerpt: string | null;
  content: string;
  shortAnswer: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  categoryId: string | null;
}): CriticInput {
  const intro = stripHtml(article.content || "").slice(0, 600);
  return {
    texts: {
      title: article.title,
      excerpt: article.excerpt || "",
      shortAnswer: article.shortAnswer || "",
      metaTitle: article.metaTitle || "",
      metaDescription: article.metaDescription || "",
      intro,
    },
    angle: {
      hookCategory: "informational",
      trigger: article.keywords || "betakaroten",
      title: article.title,
    },
    funnelStage: inferFunnelStage(article),
    platform: "blog",
  };
}

export function registerArticleHubRoutes(app: Express): void {
  app.get("/api/admin/article-hub/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const planItem = article.planItemId
        ? (await db.select().from(contentPlanItems).where(eq(contentPlanItems.id, article.planItemId)).limit(1))[0] || null
        : null;

      const [settings] = await db.select().from(pipelineSettings).limit(1);

      const allClusters = await db.select({
        id: topicClusters.id,
        name: topicClusters.name,
        primaryKeyword: topicClusters.primaryKeyword,
        pillarArticleId: topicClusters.pillarArticleId,
      }).from(topicClusters).orderBy(desc(topicClusters.updatedAt));

      let cluster: { id: string; name: string; primaryKeyword: string; pillarArticleId: string | null; pillarTitle: string | null } | null = null;
      const role = article.clusterRole || "standalone";
      const ownPillarId = role === "pillar" ? article.id : article.pillarArticleId;
      if (ownPillarId) {
        const matched = allClusters.find(c => c.pillarArticleId === ownPillarId);
        if (matched) {
          let pillarTitle: string | null = null;
          if (matched.pillarArticleId) {
            const [p] = await db.select({ title: articles.title }).from(articles).where(eq(articles.id, matched.pillarArticleId)).limit(1);
            pillarTitle = p?.title ?? null;
          }
          cluster = { ...matched, pillarTitle };
        }
      }
      const sections = parseSections(article.content || "");
      const comments = await db.select().from(reviewComments).where(eq(reviewComments.articleId, articleId)).orderBy(desc(reviewComments.createdAt));
      const auditLogs = await db.select().from(aiAuditLogs).where(eq(aiAuditLogs.articleId, articleId)).orderBy(desc(aiAuditLogs.createdAt)).limit(50);
      const versions = await db.select().from(articleVersions).where(eq(articleVersions.articleId, articleId)).orderBy(desc(articleVersions.createdAt)).limit(20);

      const viewCount = article.views ?? 0;

      const effective = {
        tone: planItem?.toneOverride || settings?.defaultTone || null,
        targetAudience: planItem?.targetAudienceOverride || settings?.defaultAudience || null,
        articleLength: planItem?.articleLengthOverride || settings?.defaultLength || "medium",
        imageCount: planItem?.imageCountOverride ?? null,
        internalLinkCount: planItem?.internalLinkCountOverride ?? null,
        widgetSet: planItem?.widgetSetOverride || null,
        externalSources: planItem?.externalSourcesOverride || null,
        variantsCount: planItem?.variantsCount ?? 1,
      };

      res.json({
        article,
        planItem,
        sections,
        comments,
        auditLogs,
        versions,
        viewCount,
        defaults: {
          tone: settings?.defaultTone || null,
          targetAudience: settings?.defaultAudience || null,
          articleLength: settings?.defaultLength || "medium",
        },
        effective,
        cluster,
        availableClusters: allClusters,
      });
    } catch (error) {
      logger.error("ArticleHub", "Hub fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente artikkel-hub" });
    }
  });

  app.patch("/api/admin/article-hub/:articleId/overrides", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      if (!article.planItemId) {
        return res.status(400).json({ error: "Artikkelen er ikke koblet til en innholdsplan-oppføring" });
      }

      const allowed = [
        "toneOverride", "targetAudienceOverride", "articleLengthOverride",
        "imageCountOverride", "internalLinkCountOverride",
        "widgetSetOverride", "externalSourcesOverride", "variantsCount",
      ];

      const updateData: Record<string, unknown> = { updatedAt: new Date() };
      for (const key of allowed) {
        if (key in req.body) {
          const value = req.body[key];
          if (value === "" || value === undefined) {
            updateData[key] = null;
          } else if (key === "widgetSetOverride" || key === "externalSourcesOverride") {
            updateData[key] = typeof value === "string" ? value : JSON.stringify(value);
          } else {
            updateData[key] = value;
          }
        }
      }

      const [updated] = await db.update(contentPlanItems)
        .set(updateData)
        .where(eq(contentPlanItems.id, article.planItemId))
        .returning();

      res.json({ planItem: updated });
    } catch (error) {
      logger.error("ArticleHub", "Override update error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere overrides" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/critic", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const input = buildCriticInput(article);
      const result: CriticResult = await runFullCritic(input);

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "critic_run",
        userMessage: null,
        aiResponse: JSON.stringify({ verdict: result.verdict, overall: result.overallScore }),
        suggestionType: "critic",
        suggestionPreview: result.weaknessReport.slice(0, 3).join(" | ").slice(0, 240) || "Ingen svakheter funnet",
        wasApplied: false,
        metadata: JSON.stringify(result),
      });

      res.json(result);
    } catch (error) {
      logger.error("ArticleHub", "Critic run error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre kvalitets-AI" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/fix-segment", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const { weakness, instruction, target, sectionIndex } = req.body as {
        weakness?: string;
        instruction?: string;
        target?: "title" | "excerpt" | "metaTitle" | "metaDescription" | "shortAnswer" | "section";
        sectionIndex?: number;
      };

      if (!target) return res.status(400).json({ error: "Mangler felt 'target'" });
      const directive = instruction || weakness || "Forbedre dette segmentet basert på identifisert svakhet";

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      let revised: string | null = null;
      let updateField: string | null = null;

      if (target === "section") {
        if (typeof sectionIndex !== "number") return res.status(400).json({ error: "Mangler sectionIndex for seksjons-fix" });
        const sections = parseSections(article.content || "");
        const section = sections.find(s => s.index === sectionIndex);
        if (!section) return res.status(404).json({ error: "Seksjon ikke funnet" });

        const revisedHtml = await reviseArticleSection(article.content || "", section.htmlContent, directive, article.title);
        const updatedContent = (article.content || "").replace(section.htmlContent, revisedHtml);
        await db.update(articles).set({ content: updatedContent, updatedAt: new Date() }).where(eq(articles.id, articleId));

        await db.insert(reviewComments).values({
          articleId,
          sectionIndex,
          comment: `[AI-fix] ${directive}`,
          actionTaken: "ai_revised",
        });
        revised = revisedHtml;
      } else {
        const fieldMap: Record<string, { field: keyof typeof articles.$inferSelect; current: string | null }> = {
          title: { field: "title", current: article.title },
          excerpt: { field: "excerpt", current: article.excerpt },
          metaTitle: { field: "metaTitle", current: article.metaTitle },
          metaDescription: { field: "metaDescription", current: article.metaDescription },
          shortAnswer: { field: "shortAnswer", current: article.shortAnswer },
        };
        const conf = fieldMap[target];
        if (!conf) return res.status(400).json({ error: `Ugyldig target: ${target}` });

        const wrappedHtml = `<section>${conf.current || ""}</section>`;
        const result = await reviseArticleSection(article.content || "", wrappedHtml, directive, article.title);
        revised = stripHtml(result);
        updateField = String(conf.field);

        const updateData: Record<string, unknown> = { updatedAt: new Date() };
        updateData[updateField] = revised;
        await db.update(articles).set(updateData as never).where(eq(articles.id, articleId));
      }

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "fix_segment",
        userMessage: directive,
        aiResponse: revised?.slice(0, 500) || null,
        suggestionType: target,
        suggestionPreview: revised?.slice(0, 240) || null,
        wasApplied: true,
        metadata: JSON.stringify({ target, sectionIndex, weakness }),
      });

      res.json({ success: true, target, sectionIndex, revised });
    } catch (error) {
      logger.error("ArticleHub", "Fix segment error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fikse segmentet" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/variants", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const count = Math.min(3, Math.max(2, Number(req.body?.count) || 2));

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const variants: Array<{
        index: number;
        title: string;
        content: string;
        excerpt: string;
        metaTitle: string;
        metaDescription: string;
        shortAnswer: string;
        angle: string;
      }> = [];

      const angles = [
        "Fokuser på en sterkere, mer nysgjerrighetsdrevet hook og en mer narrativ åpning",
        "Vri vinklingen mot konkrete fakta, tall og forskning — mer dataorientert tone",
        "Vri vinklingen mot personlig opplevelse og kundefortellinger — varmere tone",
      ];

      for (let i = 0; i < count; i++) {
        const angle = angles[i] || angles[0];
        try {
          const refreshed = await generateArticleRefresh({
            existingTitle: article.title,
            existingContent: article.content || "",
            existingExcerpt: article.excerpt || "",
            existingMetaTitle: article.metaTitle || "",
            existingMetaDescription: article.metaDescription || "",
            keywords: article.keywords || "",
            weaknesses: [angle],
            improvementSuggestions: [
              "Behold artikkelens grunnleggende tema og slug",
              "Lever en tydelig variant med ny vinkling",
              `Variant ${i + 1} av ${count}`,
            ],
          });
          variants.push({
            index: i,
            title: refreshed.title,
            content: refreshed.content,
            excerpt: refreshed.excerpt,
            metaTitle: refreshed.metaTitle,
            metaDescription: refreshed.metaDescription,
            shortAnswer: refreshed.shortAnswer || "",
            angle,
          });
        } catch (err) {
          logger.error("ArticleHub", `Variant ${i} failed`, { error: String(err) });
        }
      }

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "generate_variants",
        userMessage: `Generer ${count} varianter`,
        aiResponse: variants.map(v => v.title).join(" | "),
        suggestionType: "variants",
        suggestionPreview: variants.map(v => v.title).join(" | ").slice(0, 240),
        wasApplied: false,
        metadata: JSON.stringify({ count, generated: variants.length }),
      });

      res.json({ success: true, variants, generated: variants.length });
    } catch (error) {
      logger.error("ArticleHub", "Variants error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere varianter" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/regenerate", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const { instruction, weaknesses, improvementSuggestions } = req.body as {
        instruction?: string;
        weaknesses?: string[];
        improvementSuggestions?: string[];
      };

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const directiveWeaknesses = Array.isArray(weaknesses) && weaknesses.length > 0
        ? weaknesses
        : instruction
          ? [instruction]
          : ["Forbedre artikkelens generelle kvalitet"];

      const refreshed = await generateArticleRefresh({
        existingTitle: article.title,
        existingContent: article.content || "",
        existingExcerpt: article.excerpt || "",
        existingMetaTitle: article.metaTitle || "",
        existingMetaDescription: article.metaDescription || "",
        keywords: article.keywords || "",
        weaknesses: directiveWeaknesses,
        improvementSuggestions: improvementSuggestions && improvementSuggestions.length > 0
          ? improvementSuggestions
          : ["Behold artikkelens grunnleggende tema og slug", "Lever en sterkere, mer tydelig versjon"],
      });

      await db.update(articles).set({
        title: refreshed.title,
        content: refreshed.content,
        excerpt: refreshed.excerpt,
        metaTitle: refreshed.metaTitle,
        metaDescription: refreshed.metaDescription,
        shortAnswer: refreshed.shortAnswer || article.shortAnswer,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "regenerate_article",
        userMessage: instruction || directiveWeaknesses.join("; "),
        aiResponse: refreshed.title,
        suggestionType: "regenerate",
        suggestionPreview: refreshed.excerpt?.slice(0, 240) || null,
        wasApplied: true,
        metadata: JSON.stringify({ weaknesses: directiveWeaknesses }),
      });

      res.json({ success: true, title: refreshed.title });
    } catch (error) {
      logger.error("ArticleHub", "Regenerate error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fornye artikkelen" });
    }
  });
}
