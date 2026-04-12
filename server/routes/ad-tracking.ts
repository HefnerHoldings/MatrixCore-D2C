import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { insertAdSetSchema, insertCampaignLandingPageSchema } from "@shared/schema";
import { z } from "zod";
import { publicLimiter } from "./shared";

const TRANSPARENT_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

interface TrackingUrlParams {
  baseUrl?: string;
  landingPagePath: string;
  partnerSlug: string;
  format: string;
  campaignSlug: string;
  variantId: string;
  adFormat: string;
  bannerSize?: string | null;
  placementType?: string | null;
}

export function buildTrackingUrl(params: TrackingUrlParams): string {
  const base = params.baseUrl || "https://betakaroten.plus";
  const url = new URL(params.landingPagePath, base);
  url.searchParams.set("utm_source", params.partnerSlug);
  url.searchParams.set("utm_medium", params.format);
  url.searchParams.set("utm_campaign", params.campaignSlug);
  url.searchParams.set("utm_content", params.variantId);
  url.searchParams.set("ad_format", params.adFormat);
  if (params.adFormat === "display" && params.bannerSize) {
    url.searchParams.set("ad_size", params.bannerSize);
  }
  if (params.adFormat === "content" && params.placementType) {
    url.searchParams.set("placement", params.placementType);
  }
  return url.toString();
}

export function registerAdTrackingRoutes(app: Express) {
  app.get("/api/t/px/:variantId", publicLimiter, async (req, res) => {
    try {
      const { variantId } = req.params;
      const impressionId = req.query.iid as string | undefined;
      const bannerSize = req.query.size as string | undefined;
      const placementType = req.query.placement as string | undefined;

      if (impressionId) {
        const existing = await storage.getImpressionByImpressionId(impressionId, 1, variantId);
        if (existing) {
          res.set({
            "Content-Type": "image/gif",
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
          });
          return res.send(TRANSPARENT_GIF);
        }
      }

      const variant = await storage.getAdVariant(variantId);
      if (!variant) {
        res.set({ "Content-Type": "image/gif" });
        return res.send(TRANSPARENT_GIF);
      }

      const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || "";
      const userAgent = req.headers["user-agent"] || "";
      const referer = req.headers["referer"] || "";
      let publisherDomain: string | null = null;
      if (referer) {
        try {
          publisherDomain = new URL(referer).hostname;
        } catch {}
      }

      await storage.createImpressionEvent({
        variantId,
        campaignId: variant.campaignId,
        adSetId: variant.adSetId || null,
        utmContent: variant.utmContent || null,
        ipAddress: clientIp,
        userAgent,
        referer,
        bannerSize: bannerSize || variant.bannerSize || null,
        placementType: placementType || variant.placementType || null,
        publisherDomain,
        impressionId: impressionId || null,
      });

      logger.info("AdTracking", "Impression logged", {
        variantId,
        campaignId: variant.campaignId,
        impressionId: impressionId || "none",
      });

      res.set({
        "Content-Type": "image/gif",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      });
      return res.send(TRANSPARENT_GIF);
    } catch (error) {
      logger.error("AdTracking", "Pixel error", { error: String(error) });
      res.set({ "Content-Type": "image/gif" });
      return res.send(TRANSPARENT_GIF);
    }
  });

  app.get("/api/t/c/:clickId", publicLimiter, async (req, res) => {
    try {
      const { clickId } = req.params;
      // clickId is the variant ID — used as a short, stable click identifier
      const variant = await storage.getAdVariant(clickId);
      if (!variant) {
        return res.redirect("https://betakaroten.plus");
      }

      const campaign = await storage.getAdCampaign(variant.campaignId);
      const campaignSlug = slugify(campaign?.name || "campaign");

      let landingPagePath = "/";
      if (variant.landingPageId) {
        const lp = await storage.getCampaignLandingPage(variant.landingPageId);
        if (lp) landingPagePath = lp.url;
      }

      const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || "";
      const userAgent = req.headers["user-agent"] || "";
      const referer = req.headers["referer"] || "";

      const partnerSlug = variant.utmSource || "direct";
      const format = variant.adFormat || variant.utmMedium || "native";

      await storage.createClickEvent({
        variantId: clickId,
        campaignId: variant.campaignId,
        adSetId: variant.adSetId || null,
        landingPageUrl: landingPagePath,
        utmSource: partnerSlug,
        utmMedium: format,
        utmCampaign: campaignSlug,
        utmContent: variant.utmContent || clickId,
        adFormat: variant.adFormat || null,
        bannerSize: variant.bannerSize || null,
        placementType: variant.placementType || null,
        ipAddress: clientIp,
        userAgent,
        referer,
      });

      logger.info("AdTracking", "Click logged", {
        variantId: clickId,
        campaignId: variant.campaignId,
      });

      const redirectUrl = buildTrackingUrl({
        landingPagePath,
        partnerSlug,
        format,
        campaignSlug,
        variantId: variant.utmContent || clickId,
        adFormat: variant.adFormat || "native",
        bannerSize: variant.bannerSize,
        placementType: variant.placementType,
      });

      return res.redirect(302, redirectUrl);
    } catch (error) {
      logger.error("AdTracking", "Click redirect error", { error: String(error) });
      return res.redirect("https://betakaroten.plus");
    }
  });

  app.post("/api/admin/ads/tracking-url", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        variantId: z.string(),
        landingPagePath: z.string().default("/"),
        partnerSlug: z.string().default("direct"),
        format: z.string().default("native"),
        campaignSlug: z.string().default("campaign"),
        adFormat: z.string().default("native"),
        bannerSize: z.string().optional(),
        placementType: z.string().optional(),
        baseUrl: z.string().default("https://betakaroten.plus"),
      });
      const parsed = schema.parse(req.body);
      const trackingUrl = buildTrackingUrl({
        baseUrl: parsed.baseUrl,
        landingPagePath: parsed.landingPagePath,
        partnerSlug: parsed.partnerSlug,
        format: parsed.format,
        campaignSlug: parsed.campaignSlug,
        variantId: parsed.variantId,
        adFormat: parsed.adFormat,
        bannerSize: parsed.bannerSize,
        placementType: parsed.placementType,
      });
      const pixelUrl = `${parsed.baseUrl}/api/t/px/${parsed.variantId}`;
      const clickUrl = `${parsed.baseUrl}/api/t/c/${parsed.variantId}`;
      res.json({ trackingUrl, pixelUrl, clickUrl });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      logger.error("AdTracking", "URL builder error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere sporings-URL" });
    }
  });

  app.post("/api/admin/ads/generate-tracking-url/:variantId", requireAdmin, async (req, res) => {
    try {
      const { variantId } = req.params;
      const variant = await storage.getAdVariant(variantId);
      if (!variant) return res.status(404).json({ error: "Variant ikke funnet" });

      const campaign = await storage.getAdCampaign(variant.campaignId);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const campaignSlug = slugify(campaign.name);
      let landingPagePath = "/";
      if (variant.landingPageId) {
        const lp = await storage.getCampaignLandingPage(variant.landingPageId);
        if (lp) landingPagePath = lp.url;
      }

      let partnerSlug = "direct";
      if (campaign.partnerId) {
        const { db } = await import("../db");
        const { partners } = await import("@shared/schema");
        const { eq } = await import("drizzle-orm");
        const [partner] = await db.select().from(partners).where(eq(partners.id, campaign.partnerId)).limit(1);
        if (partner && partner.utmSources.length > 0) {
          partnerSlug = partner.utmSources[0];
        }
      }

      const adFormat = variant.adFormat || "native";
      const format = variant.utmMedium || adFormat;

      const baseUrl = "https://betakaroten.plus";
      const trackingUrl = buildTrackingUrl({
        baseUrl,
        landingPagePath,
        partnerSlug,
        format,
        campaignSlug,
        variantId: variant.utmContent || variantId,
        adFormat,
        bannerSize: variant.bannerSize,
        placementType: variant.placementType,
      });
      const pixelUrl = `${baseUrl}/api/t/px/${variantId}`;
      const clickUrl = `${baseUrl}/api/t/c/${variantId}`;

      res.json({ trackingUrl, pixelUrl, clickUrl, variantId, campaignSlug });
    } catch (error) {
      logger.error("AdTracking", "Generate tracking URL error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere sporings-URL" });
    }
  });

  app.get("/api/admin/ads/adsets", requireAdmin, async (_req, res) => {
    try {
      const adsets = await storage.getAdSets();
      res.json(adsets);
    } catch (error) {
      logger.error("AdTracking", "List adsets error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente adsets" });
    }
  });

  app.get("/api/admin/ads/campaigns/:campaignId/adsets", requireAdmin, async (req, res) => {
    try {
      const adsets = await storage.getAdSetsByCampaign(req.params.campaignId);
      res.json(adsets);
    } catch (error) {
      logger.error("AdTracking", "List campaign adsets error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente adsets for kampanje" });
    }
  });

  app.post("/api/admin/ads/adsets", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAdSetSchema.parse(req.body);
      const adset = await storage.createAdSet(parsed);
      res.status(201).json(adset);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      logger.error("AdTracking", "Create adset error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette adset" });
    }
  });

  app.get("/api/admin/ads/adsets/:id", requireAdmin, async (req, res) => {
    try {
      const adset = await storage.getAdSet(req.params.id);
      if (!adset) return res.status(404).json({ error: "Adset ikke funnet" });
      res.json(adset);
    } catch (error) {
      logger.error("AdTracking", "Get adset error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente adset" });
    }
  });

  app.put("/api/admin/ads/adsets/:id", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.updateAdSet(req.params.id, req.body);
      if (!updated) return res.status(404).json({ error: "Adset ikke funnet" });
      res.json(updated);
    } catch (error) {
      logger.error("AdTracking", "Update adset error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere adset" });
    }
  });

  app.delete("/api/admin/ads/adsets/:id", requireAdmin, async (req, res) => {
    try {
      const deleted = await storage.deleteAdSet(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Adset ikke funnet" });
      res.json({ success: true });
    } catch (error) {
      logger.error("AdTracking", "Delete adset error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette adset" });
    }
  });

  app.get("/api/admin/ads/campaigns/:campaignId/landing-pages", requireAdmin, async (req, res) => {
    try {
      const pages = await storage.getCampaignLandingPages(req.params.campaignId);
      res.json(pages);
    } catch (error) {
      logger.error("AdTracking", "List landing pages error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente landingssider" });
    }
  });

  app.post("/api/admin/ads/landing-pages", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCampaignLandingPageSchema.parse(req.body);
      const lp = await storage.createCampaignLandingPage(parsed);
      res.status(201).json(lp);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      logger.error("AdTracking", "Create landing page error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette landingsside" });
    }
  });

  app.get("/api/admin/ads/landing-pages/:id", requireAdmin, async (req, res) => {
    try {
      const lp = await storage.getCampaignLandingPage(req.params.id);
      if (!lp) return res.status(404).json({ error: "Landingsside ikke funnet" });
      res.json(lp);
    } catch (error) {
      logger.error("AdTracking", "Get landing page error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente landingsside" });
    }
  });

  app.put("/api/admin/ads/landing-pages/:id", requireAdmin, async (req, res) => {
    try {
      const updated = await storage.updateCampaignLandingPage(req.params.id, req.body);
      if (!updated) return res.status(404).json({ error: "Landingsside ikke funnet" });
      res.json(updated);
    } catch (error) {
      logger.error("AdTracking", "Update landing page error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere landingsside" });
    }
  });

  app.delete("/api/admin/ads/landing-pages/:id", requireAdmin, async (req, res) => {
    try {
      const deleted = await storage.deleteCampaignLandingPage(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Landingsside ikke funnet" });
      res.json({ success: true });
    } catch (error) {
      logger.error("AdTracking", "Delete landing page error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette landingsside" });
    }
  });

  app.put("/api/admin/ads/partners/:partnerId/campaign-access", requireAdmin, async (req, res) => {
    try {
      const { partnerId } = req.params;
      const schema = z.object({
        campaignAccess: z.array(z.object({
          campaignId: z.string(),
          accessLevel: z.enum(["read", "write"]),
        })),
      });
      const parsed = schema.parse(req.body);

      const { db } = await import("../db");
      const { partners } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [updated] = await db.update(partners)
        .set({ campaignAccess: parsed.campaignAccess })
        .where(eq(partners.id, partnerId))
        .returning();

      if (!updated) return res.status(404).json({ error: "Partner ikke funnet" });
      res.json({ success: true, campaignAccess: updated.campaignAccess });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      logger.error("AdTracking", "Update campaign access error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere kampanjetilgang" });
    }
  });
}
