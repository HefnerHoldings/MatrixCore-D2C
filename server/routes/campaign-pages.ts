import type { Express, Request } from "express";
import { requireAdmin, currentSessionFrontId } from "../auth";
import { db } from "../db";
import { eq, desc, and } from "drizzle-orm";
import { campaignPages, insertCampaignPageSchema } from "@shared/schema";
import { z } from "zod";
import {
  generateCampaignPageContent,
  evaluateMessageMatch,
  generateUtmParams,
  getTemplateSpecs,
  type PageGenerationInput,
} from "../engines/campaign-page-engine";
import { markSlotConfigured } from "../services/design-progress-scanner";
import { getDefaultFront } from "../storage/fronts";
import { logger } from "../logger";

// Task #774 — Marker landings-side som "configured" på riktig front
// når den publiseres fra LandingsBygger. Tabellen `campaign_pages` har
// ingen front_id-kolonne, så vi binder til admins session-front (front-
// scoped admin) eller fallback til default-fronten (superadmin).
async function resolvePublishFrontId(req: Request): Promise<string | null> {
  const sessionFrontId = currentSessionFrontId(req);
  if (sessionFrontId) return sessionFrontId;
  const def = await getDefaultFront();
  return def?.id ?? null;
}

async function markLandingPagePublished(req: Request, slug: string): Promise<void> {
  try {
    const frontId = await resolvePublishFrontId(req);
    if (!frontId) return;
    const actor = req.session?.userId ?? null;
    // Hele landings-siden er én "slot" på `landing:<slug>`-flaten —
    // sub-blokker dukker opp via batch-skann av frontens HTML.
    await markSlotConfigured({
      frontId,
      surface: `landing:${slug}`,
      slotId: "page",
      updatedBy: actor,
    });
  } catch (e) {
    logger.warn("CampaignPages", "markSlotConfigured failed", { err: String(e), slug });
  }
}

export function registerCampaignPageRoutes(app: Express) {
  app.get("/api/campaign-pages", requireAdmin, async (_req, res) => {
    try {
      const pages = await db.select().from(campaignPages).orderBy(desc(campaignPages.createdAt)).limit(100);
      res.json(pages);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch campaign pages" });
    }
  });

  app.get("/api/campaign-pages/templates", requireAdmin, async (_req, res) => {
    try {
      res.json(getTemplateSpecs());
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch templates" });
    }
  });

  app.get("/api/campaign-pages/:id", requireAdmin, async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!page) return res.status(404).json({ error: "Not found" });
      res.json(page);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch campaign page" });
    }
  });

  app.get("/api/lp/:slug", async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.slug, req.params.slug));
      if (!page || page.status !== "published") {
        return res.status(404).json({ error: "Page not found" });
      }
      await db.update(campaignPages)
        .set({ views: (page.views || 0) + 1 })
        .where(eq(campaignPages.id, page.id));
      res.json(page);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch landing page" });
    }
  });

  app.get("/api/lp/:slug/preview", requireAdmin, async (req, res) => {
    try {
      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.slug, req.params.slug));
      if (!page) return res.status(404).json({ error: "Page not found" });
      res.json(page);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch landing page preview" });
    }
  });

  app.post("/api/campaign-pages", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCampaignPageSchema.parse(req.body);
      const [page] = await db.insert(campaignPages).values(parsed as any).returning();
      if (page && page.status === "published" && page.slug) {
        await markLandingPagePublished(req, page.slug);
      }
      res.json(page);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to create campaign page" });
    }
  });

  app.put("/api/campaign-pages/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCampaignPageSchema.partial().parse(req.body);
      const updateData: Record<string, unknown> = { ...parsed, updatedAt: new Date() };
      if (parsed.status === "published") {
        updateData.publishedAt = new Date();
      }
      const [page] = await db.update(campaignPages)
        .set(updateData as any)
        .where(eq(campaignPages.id, req.params.id))
        .returning();
      if (!page) return res.status(404).json({ error: "Not found" });
      if (page.status === "published" && page.slug) {
        await markLandingPagePublished(req, page.slug);
      }
      res.json(page);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      res.status(500).json({ error: "Failed to update campaign page" });
    }
  });

  app.delete("/api/campaign-pages/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(campaignPages).where(eq(campaignPages.id, req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete campaign page" });
    }
  });

  const generateSchema = z.object({
    pageType: z.enum(["conversion_lp", "native_advertorial", "editorial_review"]),
    angle: z.string().min(1),
    tone: z.string().min(1),
    productProfile: z.object({
      name: z.string().min(1),
      description: z.string().min(1),
      ingredients: z.string().optional(),
      price: z.string().optional(),
      usp: z.string().optional(),
    }),
    brandRules: z.object({
      approvedClaims: z.array(z.string()).optional(),
      forbiddenClaims: z.array(z.string()).optional(),
    }).optional(),
    galleryAssets: z.array(z.object({
      url: z.string(),
      alt: z.string().optional(),
      category: z.string().optional(),
    })).optional(),
    adCopyText: z.string().optional(),
    campaignId: z.string().optional(),
    slug: z.string().optional(),
  });

  app.post("/api/campaign-pages/generate", requireAdmin, async (req, res) => {
    try {
      const input = generateSchema.parse(req.body);

      const genInput: PageGenerationInput = {
        pageType: input.pageType,
        angle: input.angle,
        tone: input.tone,
        productProfile: input.productProfile,
        brandRules: input.brandRules,
        galleryAssets: input.galleryAssets,
        adCopyText: input.adCopyText,
      };

      const generated = await generateCampaignPageContent(genInput);

      const slug = input.slug || `${input.pageType.replace('_', '-')}-${Date.now().toString(36)}`;
      const utm = generateUtmParams({
        slug,
        pageType: input.pageType,
        campaignId: input.campaignId || null,
      });

      const pageData = {
        pageType: input.pageType,
        title: generated.title,
        slug,
        status: "draft" as const,
        sections: generated.sections,
        seoMeta: generated.seoMeta,
        angle: input.angle,
        tone: input.tone,
        campaignId: input.campaignId || null,
        conversionChecks: generated.conversionChecks,
        generationInput: input as Record<string, unknown>,
        ...utm,
      };

      const [page] = await db.insert(campaignPages).values(pageData as any).returning();
      res.json(page);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      console.error("Campaign page generation error:", e);
      res.status(500).json({ error: "Failed to generate campaign page" });
    }
  });

  app.post("/api/campaign-pages/:id/message-match", requireAdmin, async (req, res) => {
    try {
      const { adText } = z.object({ adText: z.string().min(1) }).parse(req.body);

      const [page] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!page) return res.status(404).json({ error: "Not found" });

      const result = await evaluateMessageMatch(adText, page.sections || []);

      const [updated] = await db.update(campaignPages)
        .set({
          messageMatchScore: result.score,
          messageMatchDetails: {
            adText: result.adTextSummary,
            lpSummary: result.lpSummary,
            matchedElements: result.matchedElements,
            suggestions: result.suggestions,
          },
          updatedAt: new Date(),
        } as any)
        .where(eq(campaignPages.id, req.params.id))
        .returning();

      res.json({ ...result, page: updated });
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig data", details: e.errors });
      console.error("Message match error:", e);
      res.status(500).json({ error: "Failed to evaluate message match" });
    }
  });

  app.post("/api/campaign-pages/:id/duplicate", requireAdmin, async (req, res) => {
    try {
      const [original] = await db.select().from(campaignPages).where(eq(campaignPages.id, req.params.id));
      if (!original) return res.status(404).json({ error: "Not found" });

      const variantLabel = req.body.variantLabel || "B";
      const newSlug = `${original.slug}-${variantLabel.toLowerCase()}`;

      const [variant] = await db.insert(campaignPages).values({
        pageType: original.pageType,
        title: `${original.title} (${variantLabel})`,
        slug: newSlug,
        status: "draft",
        sections: original.sections,
        seoMeta: original.seoMeta,
        angle: original.angle,
        tone: original.tone,
        campaignId: original.campaignId,
        productProfileId: original.productProfileId,
        abVariantOf: original.id,
        abVariantLabel: variantLabel,
        conversionChecks: original.conversionChecks,
        generationInput: original.generationInput,
        utmSource: original.utmSource,
        utmMedium: original.utmMedium,
        utmCampaign: original.utmCampaign,
        utmContent: `${original.slug}-${variantLabel.toLowerCase()}`,
      } as any).returning();

      res.json(variant);
    } catch (e) {
      res.status(500).json({ error: "Failed to duplicate campaign page" });
    }
  });

  app.get("/api/campaign-pages/by-campaign/:campaignId", requireAdmin, async (req, res) => {
    try {
      const pages = await db.select().from(campaignPages)
        .where(eq(campaignPages.campaignId, req.params.campaignId))
        .orderBy(desc(campaignPages.createdAt));
      res.json(pages);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch campaign pages" });
    }
  });

  app.get("/api/partner/campaign-pages", async (req, res) => {
    try {
      if (!req.session.partnerId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { partners } = await import("@shared/schema");
      const [partner] = await db.select().from(partners).where(eq(partners.id, req.session.partnerId)).limit(1);
      if (!partner) return res.status(401).json({ error: "Partner not found" });

      const campaignIds: string[] = partner.campaignIds || [];
      if (campaignIds.length === 0) return res.json([]);

      const allPages = [];
      for (const cid of campaignIds) {
        const pages = await db.select().from(campaignPages)
          .where(and(
            eq(campaignPages.campaignId, cid),
            eq(campaignPages.status, "published")
          ));
        allPages.push(...pages);
      }
      res.json(allPages);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch partner campaign pages" });
    }
  });
}
