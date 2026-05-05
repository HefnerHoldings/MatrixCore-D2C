// Task #1086 — Auto-re-push når kilden oppdateres.
//
// Når en editor lagrer en endring på en kilde-artikkel eller -kampanje,
// finner vi alle kopier som har `auto_repush = true` og kopierer
// innholds-feltene videre til dem (samme felter som det manuelle
// re-push-endepunktet i `cross-front-publishing.ts`).
//
// Per-front overrides bevares:
//   - artikler: title, slug, featuredImageUrl
//   - kampanjer: name
//
// Audit-loggen får én rad per kopi med action `cross_front_repush_auto`
// (skilt fra det manuelle `cross_front_repush` slik at sporing kan filtrere
// på automatiske triggere).

import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { adCampaigns, articles } from "@shared/schema";
import { logAudit } from "../audit";
import { logger } from "../logger";

// Holdes i synk med ARTICLE_CLONE_FIELDS i routes/cross-front-publishing.ts.
// Title/slug/featuredImageUrl er bevisst utelatt — disse er per-front
// overrides og skal ikke overskrives av auto-repush.
const ARTICLE_AUTO_REPUSH_FIELDS = [
  "excerpt", "content", "metaTitle", "metaDescription", "keywords",
  "categoryId", "featuredImageAlt", "ctaHeadline", "ctaSubheadline",
  "ctaCallToAction", "canonicalUrl", "ogTitle", "ogDescription", "ogImage",
  "twitterTitle", "twitterDescription", "twitterImage", "shortAnswer",
  "faqSchema", "definitions", "howToSteps", "citations",
  "articleInternalLinks", "articleExternalLinks", "searchPhrase",
] as const;

// Holdes i synk med CAMPAIGN_CLONE_FIELDS minus `name`.
const CAMPAIGN_AUTO_REPUSH_FIELDS = [
  "objective", "platform", "targetAudience", "budget", "budgetType",
  "startDate", "endDate", "notes", "goalType", "goalValue", "utmSource",
  "utmMedium", "pricingModel", "costPerUnit", "suggestedAngles",
] as const;

export async function autoRepushArticle(req: Request, sourceId: string): Promise<void> {
  try {
    const [source] = await db.select().from(articles).where(eq(articles.id, sourceId)).limit(1);
    if (!source) return;

    const clones = await db.select()
      .from(articles)
      .where(eq(articles.sourceArticleId, sourceId));
    const eligible = clones.filter((c) => c.autoRepush === true);
    if (eligible.length === 0) return;

    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    for (const f of ARTICLE_AUTO_REPUSH_FIELDS) {
      updateData[f] = (source as Record<string, unknown>)[f];
    }

    for (const clone of eligible) {
      try {
        await db.update(articles).set(updateData as never).where(eq(articles.id, clone.id));
        await logAudit(req, "cross_front_repush_auto", "article", clone.id, {
          sourceArticleId: sourceId,
          frontId: clone.frontId,
          trigger: "source_updated",
        });
      } catch (err) {
        // Én kopi som feiler skal ikke stoppe de andre — log og fortsett.
        logger.error("CrossFrontAutoRepush", "Auto-repush av artikkel-kopi feilet", {
          sourceId, cloneId: clone.id, error: String(err),
        });
      }
    }
  } catch (err) {
    logger.error("CrossFrontAutoRepush", "Auto-repush artikkel feilet", {
      sourceId, error: String(err),
    });
  }
}

export async function autoRepushCampaign(req: Request, sourceId: string): Promise<void> {
  try {
    const [source] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, sourceId)).limit(1);
    if (!source) return;

    const clones = await db.select()
      .from(adCampaigns)
      .where(eq(adCampaigns.sourceCampaignId, sourceId));
    const eligible = clones.filter((c) => c.autoRepush === true);
    if (eligible.length === 0) return;

    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    for (const f of CAMPAIGN_AUTO_REPUSH_FIELDS) {
      updateData[f] = (source as Record<string, unknown>)[f];
    }

    for (const clone of eligible) {
      try {
        await db.update(adCampaigns).set(updateData as never).where(eq(adCampaigns.id, clone.id));
        await logAudit(req, "cross_front_repush_auto", "ad_campaign", clone.id, {
          sourceCampaignId: sourceId,
          frontId: clone.frontId,
          trigger: "source_updated",
        });
      } catch (err) {
        logger.error("CrossFrontAutoRepush", "Auto-repush av kampanje-kopi feilet", {
          sourceId, cloneId: clone.id, error: String(err),
        });
      }
    }
  } catch (err) {
    logger.error("CrossFrontAutoRepush", "Auto-repush kampanje feilet", {
      sourceId, error: String(err),
    });
  }
}
