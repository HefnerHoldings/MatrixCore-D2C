import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { isValidId } from "./shared";
import { generateAdCopy, generateAdAngles, generateTargetingSuggestions, analyzeAdPerformance, chatWithAdBuilder, generateQuickLaunchVariants } from "../anthropic";
import type { AdVariantPerformanceData } from "../anthropic";
import { insertAdCampaignSchema, insertAdCreativeSchema, insertAdCreativeVariantSchema, adCreativeVariants, adLevelPerformance, funnelEvents, orders } from "@shared/schema";
import { z } from "zod";
import crypto from "crypto";
import { db } from "../db";
import { eq, and, gte, lte, sql, desc, count, isNotNull } from "drizzle-orm";
import multer from "multer";

function generateUtmContent(variantId: string): string {
  const shortHash = crypto.randomBytes(3).toString("hex");
  return `rt-v${variantId.substring(0, 8)}-${shortHash}`;
}

export function registerAdsRoutes(app: Express) {
  app.get("/api/admin/ads/campaigns", requireAdmin, async (_req, res) => {
    try {
      const campaigns = await storage.getAdCampaigns();
      res.json(campaigns);
    } catch (error) {
      console.error("Failed to get ad campaigns:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanjer" });
    }
  });

  app.post("/api/admin/ads/campaigns", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAdCampaignSchema.parse(req.body);
      const campaign = await storage.createAdCampaign(parsed);
      res.status(201).json(campaign);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke opprette kampanje" });
    }
  });

  app.get("/api/admin/ads/campaigns/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const campaign = await storage.getAdCampaign(id);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });
      res.json(campaign);
    } catch (error) {
      console.error("Failed to get ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke hente kampanje" });
    }
  });

  app.put("/api/admin/ads/campaigns/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const updated = await storage.updateAdCampaign(id, req.body);
      if (!updated) return res.status(404).json({ error: "Kampanje ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Failed to update ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kampanje" });
    }
  });

  app.delete("/api/admin/ads/campaigns/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteAdCampaign(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete ad campaign:", error);
      res.status(500).json({ error: "Kunne ikke slette kampanje" });
    }
  });

  app.get("/api/admin/ads/creatives", requireAdmin, async (req, res) => {
    try {
      const { campaignId } = req.query;
      if (campaignId && typeof campaignId === "string") {
        const creatives = await storage.getAdCreativesByCampaign(campaignId);
        return res.json(creatives);
      }
      const creatives = await storage.getAdCreatives();
      res.json(creatives);
    } catch (error) {
      console.error("Failed to get ad creatives:", error);
      res.status(500).json({ error: "Kunne ikke hente kreativ" });
    }
  });

  app.post("/api/admin/ads/creatives", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAdCreativeSchema.parse(req.body);
      const creative = await storage.createAdCreative(parsed);
      res.status(201).json(creative);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create ad creative:", error);
      res.status(500).json({ error: "Kunne ikke opprette kreativ" });
    }
  });

  app.get("/api/admin/ads/creatives/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const creative = await storage.getAdCreative(id);
      if (!creative) return res.status(404).json({ error: "Kreativ ikke funnet" });
      res.json(creative);
    } catch (error) {
      console.error("Failed to get ad creative:", error);
      res.status(500).json({ error: "Kunne ikke hente kreativ" });
    }
  });

  app.put("/api/admin/ads/creatives/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const updated = await storage.updateAdCreative(id, req.body);
      if (!updated) return res.status(404).json({ error: "Kreativ ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Failed to update ad creative:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kreativ" });
    }
  });

  app.delete("/api/admin/ads/creatives/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteAdCreative(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete ad creative:", error);
      res.status(500).json({ error: "Kunne ikke slette kreativ" });
    }
  });

  app.get("/api/admin/ads/variants", requireAdmin, async (req, res) => {
    try {
      const { creativeId, campaignId } = req.query;
      if (campaignId && typeof campaignId === "string") {
        const variants = await storage.getAdVariantsByCampaign(campaignId);
        return res.json(variants);
      }
      if (creativeId && typeof creativeId === "string") {
        const variants = await storage.getAdVariantsByCreative(creativeId);
        return res.json(variants);
      }
      const variants = await storage.getAdVariants();
      res.json(variants);
    } catch (error) {
      console.error("Failed to get ad variants:", error);
      res.status(500).json({ error: "Kunne ikke hente varianter" });
    }
  });

  app.post("/api/admin/ads/variants", requireAdmin, async (req, res) => {
    try {
      const tempId = crypto.randomBytes(4).toString("hex");
      const utmContent = req.body.utmContent || generateUtmContent(tempId);

      let creativeId = req.body.creativeId;
      const creative = creativeId ? await storage.getAdCreative(creativeId) : null;
      let campaign = creative ? await storage.getAdCampaign(creative.campaignId) : null;

      if (!campaign && req.body.campaignId) {
        campaign = await storage.getAdCampaign(req.body.campaignId);
      }

      if (!creativeId && req.body.campaignId) {
        const autoCreative = await storage.createAdCreative({
          campaignId: req.body.campaignId,
          name: req.body.headline || `Variant ${req.body.variantLabel || "A"}`,
          headline: req.body.headline || null,
          primaryText: req.body.primaryText || null,
          description: req.body.description || null,
          callToAction: req.body.callToAction || "SHOP_NOW",
          imageUrl: req.body.imageUrl || null,
          imagePath: null,
          landingPageUrl: req.body.landingPageUrl || "https://betakaroten.plus",
          aiGenerated: false,
          generationContext: null,
          copyFramework: null,
          status: "active",
        });
        creativeId = autoCreative.id;
      }

      const campaignName = req.body.utmCampaign || campaign?.name || "campaign";
      const platform = campaign?.platform || req.body.platform || "custom";
      const baseUrl = req.body.landingPageUrl || creative?.landingPageUrl || "https://betakaroten.plus";
      const utmId = req.body.utmId || "";
      const trackingUrl = buildUtmUrl(baseUrl, platform, utmId, utmContent, campaignName);

      const data = {
        ...req.body,
        creativeId: creativeId || "",
        utmContent,
        trackingUrl,
        campaignId: req.body.campaignId || creative?.campaignId || "",
      };

      const parsed = insertAdCreativeVariantSchema.parse(data);
      const variant = await storage.createAdVariant(parsed);
      res.status(201).json(variant);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create ad variant:", error);
      res.status(500).json({ error: "Kunne ikke opprette variant" });
    }
  });

  app.get("/api/admin/ads/variants/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const variant = await storage.getAdVariant(id);
      if (!variant) return res.status(404).json({ error: "Variant ikke funnet" });
      res.json(variant);
    } catch (error) {
      console.error("Failed to get ad variant:", error);
      res.status(500).json({ error: "Kunne ikke hente variant" });
    }
  });

  app.put("/api/admin/ads/variants/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const updated = await storage.updateAdVariant(id, req.body);
      if (!updated) return res.status(404).json({ error: "Variant ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Failed to update ad variant:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere variant" });
    }
  });

  app.delete("/api/admin/ads/variants/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteAdVariant(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete ad variant:", error);
      res.status(500).json({ error: "Kunne ikke slette variant" });
    }
  });

  app.get("/api/admin/ads/funnel-stats", requireAdmin, async (req, res) => {
    try {
      const campaigns = await storage.getAdCampaigns();

      const { from, to } = req.query;
      const fromDate = from && typeof from === "string" ? new Date(from) : null;
      const toDate = to && typeof to === "string" ? new Date(to + "T23:59:59.999Z") : null;

      const funnelRows = await db.select({
        utmCampaign: funnelEvents.utmCampaign,
        step: funnelEvents.step,
        cnt: count(),
      })
        .from(funnelEvents)
        .where(and(
          isNotNull(funnelEvents.utmCampaign),
          fromDate ? gte(funnelEvents.createdAt, fromDate) : undefined,
          toDate ? lte(funnelEvents.createdAt, toDate) : undefined,
        ))
        .groupBy(funnelEvents.utmCampaign, funnelEvents.step);

      const orderRows = await db.select({
        utmCampaign: orders.utmCampaign,
        total: sql<number>`coalesce(sum(${orders.orderValue}::numeric), 0)`.mapWith(Number),
        cnt: count(),
      })
        .from(orders)
        .where(and(
          isNotNull(orders.utmCampaign),
          fromDate ? gte(orders.createdAt, fromDate) : undefined,
          toDate ? lte(orders.createdAt, toDate) : undefined,
        ))
        .groupBy(orders.utmCampaign);

      const result = campaigns.map(c => {
        const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
        const rows = funnelRows.filter(r => r.utmCampaign === slug);
        const ord = orderRows.find(r => r.utmCampaign === slug);
        const gc = (step: string) => Number(rows.find(r => r.step === step)?.cnt || 0);
        return {
          campaignId: c.id,
          slug,
          landing: gc("landing"),
          productView: gc("product_view"),
          checkoutStart: gc("checkout_start"),
          formPhoneEntered: gc("form_phone_entered"),
          formSubmitted: gc("form_submitted"),
          checkoutComplete: gc("checkout_complete"),
          ordersRevenue: ord ? ord.total : 0,
          ordersCount: ord ? Number(ord.cnt) : 0,
        };
      });

      res.json(result);
    } catch (error) {
      console.error("Failed to get funnel stats:", error);
      res.status(500).json({ error: "Kunne ikke hente funnel-statistikk" });
    }
  });

  app.get("/api/admin/ads/variants/:id/performance", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const snapshots = await storage.getVariantPerformanceHistory(id, days);
      res.json(snapshots);
    } catch (error) {
      console.error("Failed to get variant performance:", error);
      res.status(500).json({ error: "Kunne ikke hente ytelsesdata" });
    }
  });

  app.post("/api/admin/ads/generate-copy", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignObjective: z.string().min(1),
        productInfo: z.string().optional(),
        targetAudience: z.string().optional(),
        copyFramework: z.string().min(1),
        numVariants: z.number().int().min(2).max(6),
        tone: z.string().optional(),
        articleContext: z.string().optional(),
      });
      const params = schema.parse(req.body);

      const knowledgeBase = await storage.getAdKnowledgeBase();
      let knowledgeBaseContext = "";
      if (knowledgeBase.topVariants.length > 0) {
        knowledgeBaseContext = `Totalt ${knowledgeBase.totalVariants} varianter testet. Snitt CPA: ${knowledgeBase.avgCpa} kr. Snitt ROAS: ${knowledgeBase.avgRoas}x.\n`;
        knowledgeBaseContext += "Topp-varianter:\n";
        knowledgeBase.topVariants.slice(0, 5).forEach((v) => {
          knowledgeBaseContext += `- "${v.headline}" (${v.conversions} konverteringer, CPA ${v.cpa || 0} kr)\n`;
        });
        if (knowledgeBase.frameworkPerformance.length > 0) {
          knowledgeBaseContext += "Copy framework ytelse:\n";
          knowledgeBase.frameworkPerformance.forEach((f) => {
            knowledgeBaseContext += `- ${f.framework}: CPA ${f.avgCpa} kr, CTR ${f.avgCtr}% (${f.count} varianter)\n`;
          });
        }
      }

      const variants = await generateAdCopy({ ...params, knowledgeBaseContext });
      res.json({ variants });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate ad copy:", error);
      res.status(500).json({ error: "Kunne ikke generere annonsetekster" });
    }
  });

  app.post("/api/admin/ads/generate-targeting", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignObjective: z.string().min(1),
        productInfo: z.string().optional(),
        existingAudiences: z.array(z.string()).optional(),
      });
      const params = schema.parse(req.body);
      const suggestions = await generateTargetingSuggestions(
        params.campaignObjective,
        params.productInfo,
        params.existingAudiences
      );
      res.json({ suggestions });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate targeting suggestions:", error);
      res.status(500).json({ error: "Kunne ikke generere målgruppeforslag" });
    }
  });

  app.post("/api/admin/ads/analyze-performance", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        variantIds: z.array(z.string()).min(1).max(20),
      });
      const { variantIds } = schema.parse(req.body);

      const variantsData = await Promise.all(
        variantIds.map(async (id) => {
          const variant = await storage.getAdVariant(id);
          if (!variant) return null;
          const creative = await storage.getAdCreative(variant.creativeId);
          return {
            variantId: variant.id,
            variantLabel: variant.variantLabel,
            copyFramework: creative?.copyFramework || undefined,
            primaryText: variant.primaryText || "",
            headline: variant.headline || "",
            description: variant.description || "",
            callToAction: variant.callToAction || "SHOP_NOW",
            impressions: variant.impressions || 0,
            clicks: variant.clicks || 0,
            spend: variant.spend || 0,
            conversions: variant.conversions || 0,
            revenue: variant.revenue || 0,
            cpa: variant.cpa || 0,
            roas: parseFloat(variant.roas || "0"),
            ctr: parseFloat(variant.ctr || "0"),
          };
        })
      );

      const validVariants = variantsData.filter((v): v is NonNullable<typeof v> => v !== null);
      if (validVariants.length === 0) {
        return res.status(404).json({ error: "Ingen gyldige varianter funnet" });
      }

      const analysis = await analyzeAdPerformance(validVariants);
      res.json(analysis);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to analyze ad performance:", error);
      res.status(500).json({ error: "Kunne ikke analysere ytelse" });
    }
  });

  app.post("/api/admin/ads/upload-image", requireAdmin, async (_req, res) => {
    try {
      const { ObjectStorageService } = await import("../replit_integrations/object_storage/objectStorage");
      const objectStorageService = new ObjectStorageService();
      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);
      res.json({
        uploadURL,
        objectPath,
        imageUrl: `/objects/${objectPath}`,
        imagePath: objectPath,
      });
    } catch (error) {
      console.error("Failed to generate upload URL:", error);
      res.status(500).json({ error: "Kunne ikke generere opplastings-URL" });
    }
  });

  app.get("/api/admin/ads/knowledge-base", requireAdmin, async (_req, res) => {
    try {
      const knowledgeBase = await storage.getAdKnowledgeBase();
      res.json(knowledgeBase);
    } catch (error) {
      console.error("Failed to get ad knowledge base:", error);
      res.status(500).json({ error: "Kunne ikke hente kunnskapsbase" });
    }
  });

  app.post("/api/admin/ads/sync-performance", requireAdmin, async (_req, res) => {
    try {
      const variants = await storage.getAdVariants();
      let synced = 0;
      let totalConversions = 0;
      let totalRevenue = 0;

      const allOrders = await storage.getOrders({ limit: 10000 });
      const excludedStatuses = ["cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent"];
      const eligibleOrders = allOrders.filter(
        (o) => !excludedStatuses.includes(o.status || "")
      );

      for (const variant of variants) {
        if (!variant.utmContent && !variant.utmId) continue;

        const matchedOrderIds = new Set<string>();
        const variantOrders: typeof eligibleOrders = [];

        for (const o of eligibleOrders) {
          if (matchedOrderIds.has(o.id)) continue;
          const matchByContent = variant.utmContent && o.utmContent === variant.utmContent;
          const matchById = variant.utmId && o.utmId === variant.utmId;
          if (matchByContent || matchById) {
            matchedOrderIds.add(o.id);
            variantOrders.push(o);
          }
        }

        const orderConversions = variantOrders.length;
        const orderRevenue = variantOrders.reduce((sum, o) => sum + (o.orderValue || 0), 0);

        const spend = variant.spend || 0;
        const impressions = variant.impressions || 0;
        const clicks = variant.clicks || 0;
        const cpa = orderConversions > 0 ? Math.round(spend / orderConversions) : 0;
        const roas = spend > 0 ? (orderRevenue / spend).toFixed(2) : "0";
        const ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0";

        await storage.updateAdVariant(variant.id, {
          conversions: orderConversions,
          revenue: orderRevenue,
          cpa,
          roas,
          ctr,
        });

        await storage.createPerformanceSnapshot({
          variantId: variant.id,
          date: new Date(),
          impressions: impressions,
          clicks: clicks,
          spend: spend,
          conversions: orderConversions,
          revenue: orderRevenue,
          cpa,
          roas,
          ctr,
        });

        synced++;
        totalConversions += orderConversions;
        totalRevenue += orderRevenue;
      }

      const updatedVariants = await storage.getAdVariants();
      const campaigns = await storage.getAdCampaigns();
      const alerts = computeAlerts(updatedVariants, campaigns);

      res.json({ success: true, synced, totalConversions, totalRevenue, alerts });
    } catch (error) {
      console.error("Failed to sync ad performance:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere ytelsesdata" });
    }
  });

  app.post("/api/admin/ads/chat", requireAdmin, async (req, res) => {
    try {
      const { messages, formState } = req.body;
      if (!messages || !Array.isArray(messages)) {
        return res.status(400).json({ error: "messages array required" });
      }

      let knowledgeBaseContext = "";
      try {
        const kb = await storage.getAdKnowledgeBase();
        if (kb && kb.topVariants && kb.topVariants.length > 0) {
          knowledgeBaseContext = kb.topVariants.map((v: any) =>
            `Variant "${v.headline}" (${v.copyFramework || "ukjent"}): CPA ${v.cpa ? v.cpa + "kr" : "–"}, ROAS ${v.roas || "–"}x, CTR ${v.ctr || "–"}%`
          ).join("\n");
          if (kb.frameworkPerformance && kb.frameworkPerformance.length > 0) {
            knowledgeBaseContext += "\n\nRammeverk-ytelse:\n" + kb.frameworkPerformance.map((f: any) =>
              `${f.framework}: snitt CPA ${f.avgCpa ? f.avgCpa + "kr" : "–"}, ${f.variantCount} varianter`
            ).join("\n");
          }
        }
      } catch (e) {
        // Knowledge base may be empty, that's fine
      }

      const result = await chatWithAdBuilder(messages, formState || {}, knowledgeBaseContext || undefined);
      res.json(result);
    } catch (error) {
      console.error("Failed to chat with ad builder:", error);
      res.status(500).json({ error: "AI-chat feilet" });
    }
  });

  app.post("/api/admin/ads/builder/save", requireAdmin, async (req, res) => {
    try {
      const { editingCampaignId, campaign: campaignData, targeting, variants, copyFramework, tone } = req.body;

      if (!campaignData?.name) {
        return res.status(400).json({ error: "Kampanjenavn er påkrevd" });
      }
      if (!variants || variants.length === 0) {
        return res.status(400).json({ error: "Minst én variant er påkrevd" });
      }

      let campaign;
      if (editingCampaignId) {
        campaign = await storage.updateAdCampaign(editingCampaignId, {
          name: campaignData.name,
          objective: campaignData.objective || "conversions",
          budget: campaignData.budget || null,
          budgetType: campaignData.budgetType || "daily",
          startDate: campaignData.startDate ? new Date(campaignData.startDate) : null,
          endDate: campaignData.endDate ? new Date(campaignData.endDate) : null,
          notes: campaignData.notes || null,
          targetAudience: targeting || null,
        });
        if (!campaign) {
          return res.status(404).json({ error: "Kampanje ikke funnet" });
        }

        const existingVariants = await storage.getAdVariantsByCampaign(editingCampaignId);
        for (const ev of existingVariants) {
          await storage.deleteAdVariant(ev.id);
        }
      } else {
        campaign = await storage.createAdCampaign({
          name: campaignData.name,
          objective: campaignData.objective || "conversions",
          status: campaignData.status || "draft",
          budget: campaignData.budget || null,
          budgetType: campaignData.budgetType || "daily",
          startDate: campaignData.startDate ? new Date(campaignData.startDate) : null,
          endDate: campaignData.endDate ? new Date(campaignData.endDate) : null,
          notes: campaignData.notes || null,
          targetAudience: targeting || null,
        });
      }

      const existingCreatives = await storage.getAdCreativesByCampaign(campaign.id);
      let creative;
      if (existingCreatives.length > 0) {
        creative = await storage.updateAdCreative(existingCreatives[0].id, {
          name: `${campaignData.name} — Annonser`,
          copyFramework: copyFramework || "benefit_focused",
          primaryText: variants[0]?.primaryText || "",
          headline: variants[0]?.headline || "",
          description: variants[0]?.description || "",
          callToAction: variants[0]?.callToAction || "SHOP_NOW",
          generationContext: { tone, targeting, copyFramework },
        });
      } else {
        creative = await storage.createAdCreative({
          campaignId: campaign.id,
          name: `${campaignData.name} — Annonser`,
          copyFramework: copyFramework || "benefit_focused",
          primaryText: variants[0]?.primaryText || "",
          headline: variants[0]?.headline || "",
          description: variants[0]?.description || "",
          callToAction: variants[0]?.callToAction || "SHOP_NOW",
          aiGenerated: true,
          generationContext: { tone, targeting, copyFramework },
        });
      }

      const savedVariants = [];
      const aiPlatform = campaign.platform || "custom";

      for (const v of variants) {
        const utmContent = generateUtmContent(crypto.randomBytes(4).toString("hex"));
        const trackingUrl = buildUtmUrl(
          "https://betakaroten.plus",
          aiPlatform,
          "",
          utmContent,
          campaign.name
        );

        const variant = await storage.createAdVariant({
          creativeId: creative!.id,
          campaignId: campaign.id,
          variantLabel: v.variantLabel || "A",
          primaryText: v.primaryText || "",
          headline: v.headline || "",
          description: v.description || "",
          callToAction: v.callToAction || "SHOP_NOW",
          utmContent,
          trackingUrl,
        });
        savedVariants.push(variant);
      }

      res.status(201).json({
        campaign,
        creative,
        variants: savedVariants,
      });
    } catch (error: any) {
      console.error("Failed to save ad builder:", error);
      res.status(500).json({ error: "Kunne ikke lagre kampanje" });
    }
  });

  app.post("/api/admin/ads/ab-test/match-external", requireAdmin, async (_req, res) => {
    try {
      const variants = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.status, "active"));
      if (variants.length === 0) {
        return res.json({ matched: 0, variants: [] });
      }

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const externalAds = await db.select().from(adLevelPerformance).where(gte(adLevelPerformance.date, thirtyDaysAgo));

      let matched = 0;
      for (const variant of variants) {
        const utmMatch = externalAds.find(ad =>
          ad.headline?.includes(variant.utmContent) ||
          ad.adName?.includes(variant.utmContent) ||
          (variant.headline && ad.headline?.toLowerCase().includes(variant.headline.toLowerCase()))
        );

        if (utmMatch) {
          await db.update(adCreativeVariants)
            .set({
              impressions: (variant.impressions || 0) + (utmMatch.impressions || 0),
              clicks: (variant.clicks || 0) + (utmMatch.clicks || 0),
              spend: (variant.spend || 0) + (utmMatch.spend || 0),
              conversions: (variant.conversions || 0) + (utmMatch.conversions || 0),
              ctr: utmMatch.ctr || variant.ctr,
              roas: utmMatch.roas || variant.roas,
              cpa: utmMatch.cpa || variant.cpa,
              updatedAt: new Date(),
            })
            .where(eq(adCreativeVariants.id, variant.id));
          matched++;
        }
      }

      res.json({ matched, total: variants.length });
    } catch (error: any) {
      console.error("A/B test match error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/ads/ab-test/check-significance", requireAdmin, async (req, res) => {
    try {
      const { creativeId } = req.body;
      if (!creativeId) return res.status(400).json({ error: "creativeId kreves" });

      const variants = await db.select().from(adCreativeVariants)
        .where(and(
          eq(adCreativeVariants.creativeId, creativeId),
          eq(adCreativeVariants.status, "active"),
        ));

      if (variants.length < 2) {
        return res.json({ significant: false, reason: "Trenger minst 2 varianter" });
      }

      const minImpressions = 1000;
      const allHaveEnoughData = variants.every(v => (v.impressions || 0) >= minImpressions);
      if (!allHaveEnoughData) {
        return res.json({ significant: false, reason: `Alle varianter trenger minst ${minImpressions} visninger` });
      }

      const createdAt = new Date(Math.min(...variants.map(v => v.createdAt.getTime())));
      const daysSinceStart = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24);
      if (daysSinceStart < 7) {
        return res.json({ significant: false, reason: `Trenger minst 7 dager (nå: ${Math.floor(daysSinceStart)} dager)` });
      }

      const sorted = [...variants].sort((a, b) => {
        const roasA = parseFloat(a.roas || "0");
        const roasB = parseFloat(b.roas || "0");
        return roasB - roasA;
      });

      const winner = sorted[0];
      const winnerRoas = parseFloat(winner.roas || "0");
      const runnerUpRoas = parseFloat(sorted[1].roas || "0");
      const improvement = runnerUpRoas > 0 ? ((winnerRoas - runnerUpRoas) / runnerUpRoas) * 100 : 100;

      res.json({
        significant: improvement >= 10,
        winner: {
          id: winner.id,
          label: winner.variantLabel,
          headline: winner.headline,
          roas: winnerRoas,
          impressions: winner.impressions,
          conversions: winner.conversions,
        },
        improvement: Math.round(improvement),
        variants: sorted.map(v => ({
          id: v.id,
          label: v.variantLabel,
          roas: parseFloat(v.roas || "0"),
          impressions: v.impressions,
          conversions: v.conversions,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/ads/generate-angles", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        productContext: z.string().min(1),
        targetAudience: z.string().min(1),
        seasonOrSituation: z.string().optional(),
        campaignGoal: z.string().min(1),
      });
      const params = schema.parse(req.body);
      const angles = await generateAdAngles(params);
      res.json({ angles });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate ad angles:", error);
      res.status(500).json({ error: "Kunne ikke generere vinklinger" });
    }
  });

  app.post("/api/admin/ads/generate-image", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        angleType: z.string().optional(),
        hook: z.string().optional(),
        imageStyle: z.enum(["product", "lifestyle", "minimalist", "ugc"]),
        imageFormat: z.enum(["horizontal", "square", "vertical"]),
        campaignGoal: z.string().optional(),
      });
      const params = schema.parse(req.body);

      const sizeMap: Record<string, "1024x1024" | "1792x1024" | "1024x1792"> = {
        horizontal: "1792x1024",
        square: "1024x1024",
        vertical: "1024x1792",
      };

      const stylePrompts: Record<string, string> = {
        product: "Premium product photography of Royal Tan supplement bottle on a warm gradient background with golden light. Elegant, clean, minimalist product shot. Warm amber and gold tones.",
        lifestyle: "Lifestyle photo of a happy Scandinavian woman outdoors in natural daylight, glowing healthy skin, holding a supplement bottle. Natural, authentic, sun-kissed look. No text.",
        minimalist: "Minimalist flat lay with Royal Tan supplement bottle, fresh orange slices, carrots and small golden capsules on a clean white surface. Warm golden light.",
        ugc: "Authentic selfie-style photo of a woman showing glowing skin, candid and natural, warm lighting. No filters, genuine look.",
      };

      const basePrompt = stylePrompts[params.imageStyle] || stylePrompts["product"];
      const angleAddition = params.hook ? ` Mood: ${params.hook.substring(0, 100)}` : "";
      const fullPrompt = basePrompt + angleAddition;

      const { OpenAI } = await import("openai");
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const size = sizeMap[params.imageFormat];
      const response = await openai.images.generate({
        model: "gpt-image-1",
        prompt: fullPrompt,
        n: 1,
        size: size as "1024x1024" | "1792x1024" | "1024x1792",
        quality: "high" as "high",
      });

      const b64 = response.data?.[0]?.b64_json;
      if (!b64) {
        return res.status(500).json({ error: "Bildet ble ikke generert" });
      }

      const buffer = Buffer.from(b64, "base64");
      const filename = `ad-image-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;

      const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
      const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
      const firstPath = publicPaths.split(",")[0]?.trim();
      if (!firstPath) {
        return res.status(500).json({ error: "Object storage ikke konfigurert" });
      }
      const parts = firstPath.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const prefix = parts.slice(1).join("/");
      const objectName = `${prefix}/ad-images/${filename}`;
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);
      await file.save(buffer, {
        contentType: "image/png",
        metadata: { cacheControl: "public, max-age=31536000" },
      });

      const imageUrl = `/public/ad-images/${filename}`;
      const imagePath = objectName;

      res.json({ imageUrl, imagePath, filename });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate ad image:", error);
      res.status(500).json({ error: "Kunne ikke generere bilde" });
    }
  });

  app.post("/api/admin/ads/generate-copy-platform", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        campaignObjective: z.string().min(1),
        platform: z.enum(["vg_native", "facebook", "google_display", "tiktok", "instagram"]),
        copyFramework: z.string().min(1),
        numVariants: z.number().int().min(1).max(5).default(3),
        targetAudience: z.string().optional(),
        tone: z.string().optional(),
        angleContext: z.string().optional(),
      });
      const params = schema.parse(req.body);

      const knowledgeBase = await storage.getAdKnowledgeBase();
      let knowledgeBaseContext = "";
      if (knowledgeBase.topVariants.length > 0) {
        knowledgeBaseContext = `Topp-varianter:\n`;
        knowledgeBase.topVariants.slice(0, 3).forEach((v: any) => {
          knowledgeBaseContext += `- "${v.headline}" (CPA ${v.cpa || 0} kr)\n`;
        });
      }

      const variants = await generateAdCopy({
        campaignObjective: params.campaignObjective,
        platform: params.platform,
        copyFramework: params.copyFramework,
        numVariants: params.numVariants,
        targetAudience: params.targetAudience,
        tone: params.tone,
        angleContext: params.angleContext,
        knowledgeBaseContext,
      });
      res.json({ variants, platform: params.platform });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate platform copy:", error);
      res.status(500).json({ error: "Kunne ikke generere plattformkopi" });
    }
  });

  // === UTM-platform template builder ===
  function buildUtmUrl(baseUrl: string, platform: string, utmId: string, utmContent: string, campaignName: string): string {
    const url = new URL(baseUrl.startsWith("http") ? baseUrl : `https://${baseUrl}`);
    const slug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    switch (platform) {
      case "vg":
        url.searchParams.set("utm_source", "vg");
        url.searchParams.set("utm_medium", "native");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "facebook":
        url.searchParams.set("utm_source", "facebook");
        url.searchParams.set("utm_medium", "paid_social");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "google":
        url.searchParams.set("utm_source", "google");
        url.searchParams.set("utm_medium", "cpc");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "tiktok":
        url.searchParams.set("utm_source", "tiktok");
        url.searchParams.set("utm_medium", "paid_social");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      default:
        url.searchParams.set("utm_source", platform || "custom");
        url.searchParams.set("utm_medium", "paid");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
    }
    return url.toString();
  }

  // === Impression pixel endpoint (1×1 transparent GIF) ===
  const TRANSPARENT_GIF = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64"
  );

  app.get("/api/pixel/:variantId.gif", async (req, res) => {
    res.set({
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "Pragma": "no-cache",
      "Expires": "0",
    });
    res.send(TRANSPARENT_GIF);

    const { variantId } = req.params;
    try {
      const variant = await storage.getAdVariant(variantId);
      if (variant) {
        await storage.createImpressionEvent({
          variantId,
          campaignId: variant.campaignId,
          utmId: variant.utmId || null,
          utmContent: variant.utmContent || null,
          ipAddress: (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || null,
          userAgent: req.headers["user-agent"] || null,
          referer: req.headers["referer"] || null,
        });
        await storage.updateAdVariant(variantId, {
          impressions: (variant.impressions || 0) + 1,
        });
      }
    } catch (err) {
      console.error("[Pixel] Failed to log impression:", err);
    }
  });

  // === Generate share token for a campaign ===
  app.post("/api/admin/ads/campaigns/:id/generate-share-token", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const token = crypto.randomBytes(24).toString("hex");
      const updated = await storage.updateAdCampaignShareToken(id, token);
      if (!updated) return res.status(404).json({ error: "Kampanje ikke funnet" });
      res.json({ shareToken: token });
    } catch (error) {
      console.error("Failed to generate share token:", error);
      res.status(500).json({ error: "Kunne ikke generere delelenke" });
    }
  });

  // === Public rapport endpoint (no auth) ===
  type RapportResponseData = {
    campaign: { id: string; name: string; platform: string; status: string; startDate: Date | null; endDate: Date | null; goalType: string | null; goalValue: number | null };
    summary: { totalImpressions: number; totalClicks: number; totalConversions: number; totalRevenue: number; ctr: string; cpa: number };
    variantBreakdown: Array<{ id: string; label: string | null; utmId: string | null; utmContent: string; headline: string | null; impressions: number; clicks: number; ctr: string; conversions: number; revenue: number; cpa: number; isWinner: boolean }>;
    timeChart: Array<{ date: string; clicks: number }>;
  };
  const rapportCache = new Map<string, { data: RapportResponseData; cachedAt: number }>();
  const RAPPORT_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  app.get("/api/rapport/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const cached = rapportCache.get(token);
      if (cached && Date.now() - cached.cachedAt < RAPPORT_CACHE_TTL) {
        return res.json(cached.data);
      }

      const campaign = await storage.getAdCampaignByShareToken(token);
      if (!campaign) return res.status(404).json({ error: "Rapport ikke funnet" });

      const variants = await storage.getAdVariantsByCampaign(campaign.id);
      const utmContents = variants.map(v => v.utmContent).filter(Boolean) as string[];

      // Aggregate clicks from sessions and conversions/revenue from orders via UTM attribution
      const [allSessions, attributedOrders] = await Promise.all([
        storage.getSessionsByUtmCampaign(campaign.name, 30),
        storage.getOrdersByUtmContents(utmContents, 30),
      ]);

      // Filter sessions to only those belonging to a known campaign variant (utm_content match)
      // For strict (utm_id × utm_content) matching, sessions must have matching utmContent to a variant
      const knownUtmContents = new Set(utmContents);
      const attributedSessions = allSessions.filter(s => s.utmContent && knownUtmContents.has(s.utmContent));

      const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
      const totalClicks = attributedSessions.length > 0 ? attributedSessions.length : variants.reduce((s, v) => s + (v.clicks || 0), 0);
      const totalConversions = attributedOrders.length > 0 ? attributedOrders.length : variants.reduce((s, v) => s + (v.conversions || 0), 0);
      const totalRevenue = attributedOrders.length > 0
        ? attributedOrders.reduce((s, o) => s + (o.orderValue || 0), 0)
        : variants.reduce((s, v) => s + (v.revenue || 0), 0);
      const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
      const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
      const cpa = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;

      // Group orders and sessions by utm_content (and verify utm_id if set)
      const ordersByContent: Record<string, typeof attributedOrders> = {};
      for (const o of attributedOrders) {
        if (o.utmContent) {
          if (!ordersByContent[o.utmContent]) ordersByContent[o.utmContent] = [];
          ordersByContent[o.utmContent].push(o);
        }
      }
      const sessionsByContent: Record<string, typeof attributedSessions> = {};
      for (const s of attributedSessions) {
        if (s.utmContent) {
          if (!sessionsByContent[s.utmContent]) sessionsByContent[s.utmContent] = [];
          sessionsByContent[s.utmContent].push(s);
        }
      }

      const variantBreakdown = variants.map(v => {
        const vc = v.utmContent;
        const vid = v.utmId;
        // Sessions: match by utm_content, then additionally verify utm_id if variant has one
        const rawSessions = vc ? (sessionsByContent[vc] || []) : [];
        const vSessions = vid ? rawSessions.filter(s => !s.utmId || s.utmId === vid) : rawSessions;
        // Orders: match by utm_content, verify utm_id if available
        const rawOrders = vc ? (ordersByContent[vc] || []) : [];
        const vOrders = vid ? rawOrders.filter(o => !o.utmId || o.utmId === vid) : rawOrders;
        const vImpressions = v.impressions || 0;
        const vClicks = vSessions.length > 0 ? vSessions.length : (v.clicks || 0);
        const vConversions = vOrders.length > 0 ? vOrders.length : (v.conversions || 0);
        const vRevenue = vOrders.length > 0 ? vOrders.reduce((s, o) => s + (o.orderValue || 0), 0) : (v.revenue || 0);
        const vSpend = v.spend || 0;
        return {
          id: v.id,
          label: v.variantLabel,
          utmId: v.utmId || null,
          utmContent: v.utmContent,
          headline: v.headline || null,
          impressions: vImpressions,
          clicks: vClicks,
          ctr: vImpressions > 0 ? ((vClicks / vImpressions) * 100).toFixed(2) : "0",
          conversions: vConversions,
          revenue: vRevenue,
          cpa: vConversions > 0 ? Math.round(vSpend / vConversions) : 0,
          isWinner: false,
        };
      });

      const bestByConversions = [...variantBreakdown].sort((a, b) => b.conversions - a.conversions)[0];
      if (bestByConversions && bestByConversions.conversions > 0) {
        const idx = variantBreakdown.findIndex(v => v.id === bestByConversions.id);
        if (idx >= 0) variantBreakdown[idx].isWinner = true;
      }

      // Time chart: clicks per day from sessions (last 30 days)
      const clickDayMap: Record<string, number> = {};
      for (const s of attributedSessions) {
        const day = s.firstSeen.toISOString().split("T")[0];
        clickDayMap[day] = (clickDayMap[day] || 0) + 1;
      }
      // Fallback: use impression events per day if no sessions
      if (Object.keys(clickDayMap).length === 0) {
        const impressionsByDay = await storage.getImpressionEventsByCampaign(campaign.id, 30);
        for (const ev of impressionsByDay) {
          const day = ev.createdAt.toISOString().split("T")[0];
          clickDayMap[day] = (clickDayMap[day] || 0) + 1;
        }
      }

      const timeChart = Object.entries(clickDayMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, clicks: count }));

      const data = {
        campaign: {
          id: campaign.id,
          name: campaign.name,
          platform: campaign.platform || "custom",
          status: campaign.status,
          startDate: campaign.startDate,
          endDate: campaign.endDate,
          goalType: campaign.goalType,
          goalValue: campaign.goalValue,
        },
        summary: {
          totalImpressions,
          totalClicks,
          totalConversions,
          totalRevenue,
          ctr,
          cpa,
        },
        variantBreakdown,
        timeChart,
      };

      rapportCache.set(token, { data, cachedAt: Date.now() });
      res.json(data);
    } catch (error) {
      console.error("Failed to get rapport:", error);
      res.status(500).json({ error: "Kunne ikke hente rapport" });
    }
  });

  // === Quick Launch — AI generates campaign with variants in one step ===
  app.post("/api/admin/ads/quick-launch", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        description: z.string().min(3),
        platform: z.string().default("facebook"),
      });
      const { description, platform } = schema.parse(req.body);

      const aiVariants = await generateQuickLaunchVariants(description, platform);

      const campaignName = `Hurtigtest — ${description.substring(0, 40)}`;
      const campaign = await storage.createAdCampaign({
        name: campaignName,
        objective: "conversions",
        status: "draft",
        platform,
      });

      const creative = await storage.createAdCreative({
        campaignId: campaign.id,
        name: `${campaignName} — Varianter`,
        headline: aiVariants[0]?.headline || "",
        primaryText: aiVariants[0]?.primaryText || "",
        callToAction: aiVariants[0]?.callToAction || "SHOP_NOW",
        aiGenerated: true,
        generationContext: { quickLaunch: true, description, platform },
        status: "active",
      });

      const campaignSlug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      const labels = "ABCDEFGHIJ";
      const savedVariants = [];

      for (let i = 0; i < aiVariants.length; i++) {
        const v = aiVariants[i];
        const label = labels[i] || String(i + 1);
        const utmContent = `rt-${label.toLowerCase()}-${crypto.randomBytes(4).toString("hex")}`;
        const trackingUrl = buildUtmUrl("https://betakaroten.plus", platform, "", utmContent, campaignSlug);

        const variant = await storage.createAdVariant({
          creativeId: creative.id,
          campaignId: campaign.id,
          variantLabel: label,
          headline: v.headline,
          primaryText: v.primaryText,
          callToAction: v.callToAction,
          utmContent,
          trackingUrl,
          status: "active",
        });
        savedVariants.push({ ...variant, angle: v.angle });
      }

      res.status(201).json({ campaign, variants: savedVariants });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed quick launch:", error);
      res.status(500).json({ error: "Kunne ikke opprette hurtigtest" });
    }
  });

  // === AI Performance Panel — uses existing analyzeAdPerformance with 7-day snapshot data ===
  const aiPanelCache = new Map<string, { data: any; cachedAt: number }>();
  const AI_PANEL_CACHE_TTL = 15 * 60 * 1000;

  app.get("/api/admin/ads/ai-performance-panel", requireAdmin, async (_req, res) => {
    try {
      const cacheKey = "ai-panel";
      const cached = aiPanelCache.get(cacheKey);
      if (cached && Date.now() - cached.cachedAt < AI_PANEL_CACHE_TTL) {
        return res.json(cached.data);
      }

      const variants = await storage.getAdVariants();
      const activeVariants = variants.filter(v => v.status === "active" || v.status === "scaling");

      if (activeVariants.length === 0) {
        const emptyResult = {
          summary: "Ingen aktive varianter å analysere.",
          winners: [],
          losers: [],
          recommendations: ["Opprett varianter og start annonsering for å få AI-innsikt."],
          nextSteps: [],
          patternInsights: [],
        };
        return res.json(emptyResult);
      }

      const variantsData: AdVariantPerformanceData[] = [];
      for (const v of activeVariants) {
        const snapshots = await storage.getVariantPerformanceHistory(v.id, 7);

        let impressions = 0, clicks = 0, spend = 0, conversions = 0, revenue = 0;
        if (snapshots.length > 0) {
          for (const s of snapshots) {
            impressions += s.impressions || 0;
            clicks += s.clicks || 0;
            spend += s.spend || 0;
            conversions += s.conversions || 0;
            revenue += s.revenue || 0;
          }
        } else {
          impressions = v.impressions || 0;
          clicks = v.clicks || 0;
          spend = v.spend || 0;
          conversions = v.conversions || 0;
          revenue = v.revenue || 0;
        }

        const cpa = conversions > 0 ? Math.round(spend / conversions) : 0;
        const roas = spend > 0 ? revenue / spend : 0;
        const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;

        const creative = v.creativeId ? await storage.getAdCreative(v.creativeId) : null;

        variantsData.push({
          variantId: v.id,
          variantLabel: v.variantLabel,
          copyFramework: creative?.copyFramework || undefined,
          primaryText: v.primaryText || "",
          headline: v.headline || "",
          description: v.description || "",
          callToAction: v.callToAction || "SHOP_NOW",
          impressions,
          clicks,
          spend,
          conversions,
          revenue,
          cpa,
          roas,
          ctr,
        });
      }

      const analysis = await analyzeAdPerformance(variantsData);
      aiPanelCache.set(cacheKey, { data: analysis, cachedAt: Date.now() });
      res.json(analysis);
    } catch (error) {
      console.error("Failed to get AI performance panel:", error);
      res.status(500).json({ error: "Kunne ikke generere AI-sammendrag" });
    }
  });

  // === Proactive Alerts — computed from variant/campaign data, also attached to sync-performance ===
  function computeAlerts(
    variants: Array<{ id: string; variantLabel: string; headline: string | null; status: string; spend: number | null; conversions: number | null; roas: string | null; ctr: string | null; impressions: number | null; campaignId: string }>,
    campaigns: Array<{ id: string; name: string; status: string; budget: number | null; totalSpend: number | null }>
  ) {
    const alerts: Array<{ type: string; severity: "warning" | "danger" | "info"; message: string; variantId?: string; campaignId?: string }> = [];

    const SPEND_THRESHOLD = 500;
    const ROAS_THRESHOLD = 1.0;
    const CTR_THRESHOLD = 0.5;

    for (const v of variants) {
      if (v.status !== "active" && v.status !== "scaling") continue;

      if ((v.spend || 0) > SPEND_THRESHOLD && (v.conversions || 0) === 0) {
        alerts.push({
          type: "spend_no_conversion",
          severity: "danger",
          message: `Variant ${v.variantLabel} («${v.headline || "Uten tittel"}») har brukt ${v.spend} kr uten konverteringer.`,
          variantId: v.id,
          campaignId: v.campaignId,
        });
      }

      const roas = parseFloat(v.roas || "0");
      if ((v.spend || 0) > 200 && roas > 0 && roas < ROAS_THRESHOLD) {
        alerts.push({
          type: "low_roas",
          severity: "warning",
          message: `Variant ${v.variantLabel} har ROAS ${roas.toFixed(1)}x — under terskel (${ROAS_THRESHOLD}x).`,
          variantId: v.id,
          campaignId: v.campaignId,
        });
      }

      const ctr = parseFloat(v.ctr || "0");
      if ((v.impressions || 0) > 1000 && ctr < CTR_THRESHOLD) {
        alerts.push({
          type: "low_ctr",
          severity: "warning",
          message: `Variant ${v.variantLabel} har CTR ${ctr.toFixed(2)}% — under terskel (${CTR_THRESHOLD}%).`,
          variantId: v.id,
          campaignId: v.campaignId,
        });
      }
    }

    for (const c of campaigns) {
      if (c.status !== "active" && c.status !== "running") continue;
      if (c.budget && (c.totalSpend || 0) > c.budget * 0.9) {
        alerts.push({
          type: "budget_near_limit",
          severity: "info",
          message: `Kampanje «${c.name}» har brukt ${c.totalSpend} av ${c.budget} kr budsjett (${Math.round(((c.totalSpend || 0) / c.budget) * 100)}%).`,
          campaignId: c.id,
        });
      }
    }

    return alerts;
  }

  app.get("/api/admin/ads/alerts", requireAdmin, async (_req, res) => {
    try {
      const variants = await storage.getAdVariants();
      const campaigns = await storage.getAdCampaigns();
      res.json(computeAlerts(variants, campaigns));
    } catch (error) {
      console.error("Failed to get alerts:", error);
      res.status(500).json({ error: "Kunne ikke hente varsler" });
    }
  });

  app.post("/api/admin/ads/ab-test/next-iteration", requireAdmin, async (req, res) => {
    try {
      const { winnerVariantId } = req.body;
      if (!winnerVariantId) return res.status(400).json({ error: "winnerVariantId kreves" });

      const winner = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.id, winnerVariantId));
      if (winner.length === 0) return res.status(404).json({ error: "Variant ikke funnet" });

      const w = winner[0];

      const { generateAdCopy } = await import("../anthropic");
      const newVariants = await generateAdCopy({
        campaignObjective: "conversions",
        productInfo: "Royal Tan – Premium selvbruner-kosttilskudd med beta-karoten for naturlig gylden hud fra innsiden.",
        targetAudience: "Kvinner 25-45, opptatt av sunn livsstil og naturlig skjønnhet",
        tone: "Premium, naturlig, vitenskapelig",
        platform: "facebook",
        copyFramework: "AIDA",
        numVariants: 3,
        articleContext: w.headline || "",
      });

      res.json({
        basedOn: {
          headline: w.headline,
          primaryText: w.primaryText,
          roas: parseFloat(w.roas || "0"),
        },
        suggestions: newVariants.slice(0, 3).map(v => ({
          headline: v.headline,
          primaryText: v.primaryText,
          description: v.description,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const csvUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = [".csv", ".tsv", ".txt"];
      const ext = (file.originalname || "").toLowerCase().slice(file.originalname.lastIndexOf("."));
      if (allowed.includes(ext) || file.mimetype === "text/csv" || file.mimetype === "text/plain" || file.mimetype === "text/tab-separated-values") {
        cb(null, true);
      } else {
        cb(new Error("Ugyldig filtype. Kun CSV, TSV eller TXT er tillatt."));
      }
    },
  });

  function parseCsvLine(line: string): string[] {
    const fields: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
        else if (ch === '"') { inQuotes = false; }
        else { current += ch; }
      } else {
        if (ch === '"') { inQuotes = true; }
        else if (ch === ',' || ch === ';' || ch === '\t') { fields.push(current.trim()); current = ""; }
        else { current += ch; }
      }
    }
    fields.push(current.trim());
    return fields;
  }

  function parseNorwegianNumber(val: string): number {
    if (!val) return 0;
    const cleaned = val.replace(/\s/g, "").replace(/[^\d.,\-]/g, "");
    const hasCommaDecimal = /\d+,\d{1,2}$/.test(cleaned);
    let normalized: string;
    if (hasCommaDecimal) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
    const num = parseFloat(normalized);
    return isNaN(num) ? 0 : Math.round(num);
  }

  function detectColumns(headers: string[]): Record<string, number> {
    const map: Record<string, number> = {};
    const lower = headers.map(h => h.toLowerCase().replace(/[^a-zæøå0-9]/g, ""));
    const patterns: Record<string, string[]> = {
      campaign: ["kampanje", "campaign", "kampanjenavn", "campaignname", "navn", "name", "annonse"],
      impressions: ["visninger", "impressions", "imp", "views", "impr"],
      clicks: ["klikk", "clicks", "click", "clk"],
      ctr: ["ctr", "klikkrate", "clickthrough", "clickrate"],
      spend: ["forbruk", "spend", "cost", "kostnad", "budget", "brukt", "beløp"],
      periodStart: ["startdato", "start", "fra", "from", "periodstart"],
      periodEnd: ["sluttdato", "slutt", "til", "to", "periodend", "end"],
      period: ["periode", "period", "dato", "date", "tidsrom", "daterange"],
    };
    for (const [field, keys] of Object.entries(patterns)) {
      for (let i = 0; i < lower.length; i++) {
        if (keys.some(k => lower[i].includes(k))) {
          map[field] = i;
          break;
        }
      }
    }
    if (map.campaign === undefined && lower.length > 0) map.campaign = 0;
    if (map.impressions === undefined && lower.length > 1) map.impressions = 1;
    if (map.clicks === undefined && lower.length > 2) map.clicks = 2;
    return map;
  }

  app.post("/api/admin/ads/import-vg-csv", requireAdmin, (req, res, next) => {
    csvUpload.single("file")(req, res, (err: any) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({ error: "Filen er for stor — maks 5 MB" });
        }
        return res.status(400).json({ error: err.message || "Feil ved opplasting" });
      }
      next();
    });
  }, async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Ingen fil lastet opp" });
      }

      let content = file.buffer.toString("utf-8").replace(/^\uFEFF/, "");
      if (content.includes("\ufffd")) {
        content = file.buffer.toString("latin1");
      }
      const lines = content.split(/\r?\n/).filter(l => l.trim().length > 0);

      if (lines.length < 2) {
        return res.status(400).json({ error: "Filen må ha minst en overskriftsrad og en datarad" });
      }

      const headers = parseCsvLine(lines[0]);
      const colMap = detectColumns(headers);

      if (colMap.campaign === undefined) {
        return res.status(400).json({ error: "Kunne ikke finne kampanjekolonne i filen. Forventede kolonner: Kampanje, Visninger, Klikk, CTR, Forbruk" });
      }

      interface CsvCampaign {
        campaignName: string;
        impressions: number;
        clicks: number;
        ctr: string;
        spend: number;
        periodStart: string;
        periodEnd: string;
      }

      const todayStr = new Date().toISOString().split("T")[0];
      const parsed: CsvCampaign[] = [];

      for (let i = 1; i < lines.length; i++) {
        const fields = parseCsvLine(lines[i]);
        const name = colMap.campaign !== undefined ? fields[colMap.campaign] : "";
        if (!name) continue;

        const impressions = colMap.impressions !== undefined ? parseNorwegianNumber(fields[colMap.impressions]) : 0;
        const clicks = colMap.clicks !== undefined ? parseNorwegianNumber(fields[colMap.clicks]) : 0;
        const spend = colMap.spend !== undefined ? parseNorwegianNumber(fields[colMap.spend]) : 0;
        let ctr: string;
        if (colMap.ctr !== undefined && fields[colMap.ctr]) {
          const raw = fields[colMap.ctr].replace(/%/g, "").replace(",", ".").trim();
          const parsed = parseFloat(raw);
          ctr = isNaN(parsed) ? (impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0") : parsed.toFixed(2);
        } else {
          ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0";
        }

        let periodStart = todayStr;
        let periodEnd = todayStr;
        if (colMap.period !== undefined && fields[colMap.period]) {
          const datePattern = /(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/g;
          const dates: string[] = [];
          let m;
          while ((m = datePattern.exec(fields[colMap.period])) !== null) {
            const d = m[1].padStart(2, "0");
            const mo = m[2].padStart(2, "0");
            const y = m[3].length === 2 ? `20${m[3]}` : m[3];
            dates.push(`${y}-${mo}-${d}`);
          }
          if (dates.length >= 2) { periodStart = dates[0]; periodEnd = dates[1]; }
          else if (dates.length === 1) { periodStart = dates[0]; periodEnd = dates[0]; }
        }
        if (colMap.periodStart !== undefined && fields[colMap.periodStart]) {
          periodStart = fields[colMap.periodStart].trim();
        }
        if (colMap.periodEnd !== undefined && fields[colMap.periodEnd]) {
          periodEnd = fields[colMap.periodEnd].trim();
        }

        parsed.push({ campaignName: name, impressions, clicks, ctr, spend, periodStart, periodEnd });
      }

      if (parsed.length === 0) {
        return res.status(400).json({ error: "Ingen gyldige kampanjerader funnet i filen" });
      }

      const campaigns = await storage.getAdCampaigns();
      const vgCampaigns = campaigns.filter(c => c.platform === "vg");
      let matched = 0;
      let snapshotsCreated = 0;

      for (const row of parsed) {
        const normalizedRowName = row.campaignName.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();

        const matchedCampaign = vgCampaigns.find(c => {
          const normalizedName = c.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();
          return normalizedName === normalizedRowName ||
                 normalizedName.includes(normalizedRowName) ||
                 normalizedRowName.includes(normalizedName);
        });

        if (matchedCampaign) {
          matched++;
          const variants = await storage.getAdVariantsByCampaign(matchedCampaign.id);
          const targetVariant = variants[0];

          if (targetVariant) {
            const existingSnapshots = await storage.getPerformanceSnapshotsByPlatform("vg", 1);
            const alreadySynced = existingSnapshots.some(s =>
              s.variantId === targetVariant.id &&
              s.date.toISOString().split("T")[0] === todayStr
            );

            if (!alreadySynced) {
              await storage.createPerformanceSnapshot({
                variantId: targetVariant.id,
                platform: "vg",
                date: new Date(),
                impressions: row.impressions,
                clicks: row.clicks,
                spend: row.spend,
                ctr: row.ctr,
                conversions: 0,
                revenue: 0,
                cpa: 0,
                roas: "0",
              });
              snapshotsCreated++;

              await storage.updateAdVariant(targetVariant.id, {
                impressions: row.impressions,
                clicks: row.clicks,
                spend: row.spend,
                ctr: row.ctr,
              });

              await storage.updateAdCampaign(matchedCampaign.id, {
                totalSpend: row.spend,
              });
            }
          }
        }
      }

      await storage.createAdmarketSyncLog({
        status: "completed",
        campaignsFound: parsed.length,
        campaignsMatched: matched,
        snapshotsCreated,
        syncData: {
          source: "csv-import",
          fileName: file.originalname,
          importedAt: new Date().toISOString(),
          campaigns: parsed.map(c => ({
            campaignName: c.campaignName,
            impressions: c.impressions,
            clicks: c.clicks,
            ctr: c.ctr,
            spend: c.spend,
            periodStart: c.periodStart,
            periodEnd: c.periodEnd,
          })),
        },
      });

      res.json({
        success: true,
        rowsParsed: parsed.length,
        campaignsMatched: matched,
        snapshotsCreated,
        detectedColumns: Object.keys(colMap),
        campaigns: parsed,
      });
    } catch (error: any) {
      console.error("Failed to import VG CSV:", error);
      await storage.createAdmarketSyncLog({
        status: "failed",
        errorMessage: `CSV-import feilet: ${error.message}`,
      }).catch(() => {});
      res.status(500).json({ error: "Kunne ikke importere CSV: " + error.message });
    }
  });

  app.post("/api/admin/ads/sync-admarket", requireAdmin, async (_req, res) => {
    try {
      const { scrapeAdmarketData } = await import("../admarket-scraper");
      const result = await scrapeAdmarketData();

      if (!result.success) {
        await storage.createAdmarketSyncLog({
          status: "failed",
          errorMessage: result.error || "Ukjent feil",
          campaignsFound: 0,
          campaignsMatched: 0,
          snapshotsCreated: 0,
        });
        return res.status(500).json({
          success: false,
          error: result.error,
        });
      }

      const campaigns = await storage.getAdCampaigns();
      const vgCampaigns = campaigns.filter(c => c.platform === "vg");
      let matched = 0;
      let snapshotsCreated = 0;
      const todayStr = new Date().toISOString().split("T")[0];

      for (const scraped of result.campaigns) {
        const normalizedScrapedName = scraped.campaignName.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();

        const matchedCampaign = vgCampaigns.find(c => {
          const normalizedName = c.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();
          return normalizedName === normalizedScrapedName ||
                 normalizedName.includes(normalizedScrapedName) ||
                 normalizedScrapedName.includes(normalizedName);
        });

        if (matchedCampaign) {
          matched++;

          const variants = await storage.getAdVariantsByCampaign(matchedCampaign.id);
          const targetVariant = variants[0];

          if (targetVariant) {
            const existingSnapshots = await storage.getPerformanceSnapshotsByPlatform("vg", 1);
            const alreadySynced = existingSnapshots.some(s =>
              s.variantId === targetVariant.id &&
              s.date.toISOString().split("T")[0] === todayStr
            );

            if (!alreadySynced) {
              const ctr = scraped.impressions > 0
                ? ((scraped.clicks / scraped.impressions) * 100).toFixed(2)
                : "0";

              await storage.createPerformanceSnapshot({
                variantId: targetVariant.id,
                platform: "vg",
                date: new Date(),
                impressions: scraped.impressions,
                clicks: scraped.clicks,
                spend: scraped.spend,
                ctr,
                conversions: 0,
                revenue: 0,
                cpa: 0,
                roas: "0",
              });
              snapshotsCreated++;

              await storage.updateAdVariant(targetVariant.id, {
                impressions: scraped.impressions,
                clicks: scraped.clicks,
                spend: scraped.spend,
                ctr,
              });

              await storage.updateAdCampaign(matchedCampaign.id, {
                totalSpend: scraped.spend,
              });
            }
          }
        }
      }

      await storage.createAdmarketSyncLog({
        status: "completed",
        campaignsFound: result.campaigns.length,
        campaignsMatched: matched,
        snapshotsCreated,
        syncData: {
          scrapedAt: result.scrapedAt,
          campaigns: result.campaigns.map(c => ({
            campaignName: c.campaignName,
            impressions: c.impressions,
            clicks: c.clicks,
            ctr: c.ctr,
            spend: c.spend,
            periodStart: c.periodStart,
            periodEnd: c.periodEnd,
          })),
        },
      });

      res.json({
        success: true,
        campaignsFound: result.campaigns.length,
        campaignsMatched: matched,
        snapshotsCreated,
        scrapedAt: result.scrapedAt,
        campaigns: result.campaigns,
      });
    } catch (error: any) {
      console.error("Failed to sync admarket data:", error);
      await storage.createAdmarketSyncLog({
        status: "failed",
        errorMessage: error.message,
      }).catch(() => {});
      res.status(500).json({ error: "Kunne ikke synkronisere admarket-data: " + error.message });
    }
  });

  app.get("/api/admin/ads/admarket-sync-status", requireAdmin, async (_req, res) => {
    try {
      const latest = await storage.getLatestAdmarketSync();
      const history = await storage.getAdmarketSyncHistory(5);
      res.json({ latest, history });
    } catch (error) {
      console.error("Failed to get admarket sync status:", error);
      res.status(500).json({ error: "Kunne ikke hente synk-status" });
    }
  });

  app.get("/api/admin/ads/vg-performance", requireAdmin, async (req, res) => {
    try {
      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const snapshots = await storage.getPerformanceSnapshotsByPlatform("vg", days);

      const totalImpressions = snapshots.reduce((s, snap) => s + (snap.impressions || 0), 0);
      const totalClicks = snapshots.reduce((s, snap) => s + (snap.clicks || 0), 0);
      const totalSpend = snapshots.reduce((s, snap) => s + (snap.spend || 0), 0);
      const avgCtr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";

      res.json({
        snapshots,
        summary: {
          totalImpressions,
          totalClicks,
          totalSpend,
          avgCtr,
          snapshotCount: snapshots.length,
        },
      });
    } catch (error) {
      console.error("Failed to get VG performance:", error);
      res.status(500).json({ error: "Kunne ikke hente VG-ytelsesdata" });
    }
  });

  // === Image Editor Studio endpoints ===

  function isAllowedImageUrl(url: string): boolean {
    if (url.startsWith("/public/")) return true;
    if (url.startsWith("/objects/")) return true;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      const hostname = parsed.hostname;
      if (hostname === "localhost" || hostname === "127.0.0.1" || hostname.startsWith("10.") || hostname.startsWith("172.") || hostname.startsWith("192.168.")) return false;
      return true;
    } catch {
      return false;
    }
  }

  async function fetchImageBuffer(imageUrl: string, req: any): Promise<Buffer> {
    const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
    const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
    const firstPath = publicPaths.split(",")[0]?.trim();
    if (!firstPath) throw new Error("Object storage ikke konfigurert");

    const parts = firstPath.replace(/^\//, "").split("/");
    const bucketName = parts[0];
    const prefix = parts.slice(1).join("/");

    if (imageUrl.startsWith("/public/")) {
      const objectName = `${prefix}/${imageUrl.replace("/public/", "")}`;
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);
      const [data] = await file.download();
      return Buffer.from(data);
    }

    if (!isAllowedImageUrl(imageUrl)) throw new Error("Ugyldig bilde-URL");
    const fullUrl = imageUrl.startsWith("http") ? imageUrl : `${req.protocol}://${req.get("host")}${imageUrl}`;
    const response = await fetch(fullUrl);
    if (!response.ok) throw new Error("Kunne ikke laste ned bildet");
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  function getStorageConfig() {
    const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
    const firstPath = publicPaths.split(",")[0]?.trim();
    if (!firstPath) throw new Error("Object storage ikke konfigurert");
    const parts = firstPath.replace(/^\//, "").split("/");
    return { bucketName: parts[0], prefix: parts.slice(1).join("/") };
  }

  async function aiEditImage(imageBuffer: Buffer, prompt: string, options?: { quality?: string }): Promise<Buffer> {
    const { OpenAI } = await import("openai");
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const { Readable } = await import("stream");
    const stream = Readable.from(imageBuffer);
    (stream as any).name = "image.png";

    const result = await openai.images.edit({
      model: "gpt-image-1",
      image: stream as any,
      prompt,
      size: "1024x1024",
      ...(options?.quality ? { quality: options.quality as any } : {}),
    });

    const b64 = result.data?.[0]?.b64_json;
    if (!b64) throw new Error("AI-behandling ga ingen resultater");
    return Buffer.from(b64, "base64");
  }

  async function saveToStorage(buffer: Buffer, filename: string, contentType: string = "image/png"): Promise<{ imageUrl: string; imagePath: string }> {
    const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
    const { bucketName, prefix } = getStorageConfig();
    const objectName = `${prefix}/ad-images/${filename}`;
    const bucket = objectStorageClient.bucket(bucketName);
    const file = bucket.file(objectName);
    await file.save(buffer, {
      contentType,
      metadata: { cacheControl: "public, max-age=31536000" },
    });
    return { imageUrl: `/public/ad-images/${filename}`, imagePath: objectName };
  }

  app.post("/api/admin/studio/remove-background", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });

      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const outputBuffer = await aiEditImage(imageBuffer, "Remove the background completely, keep only the main subject with a transparent background. Maintain exact same quality and details of the subject.");
      const filename = `edited-nobg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      const result = await saveToStorage(outputBuffer, filename);
      res.json(result);
    } catch (error) {
      console.error("Failed to remove background:", error);
      res.status(500).json({ error: "Bakgrunnsfjerning feilet" });
    }
  });

  app.post("/api/admin/studio/upscale", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });

      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const outputBuffer = await aiEditImage(imageBuffer, "Enhance this image to the highest quality possible. Increase sharpness, clarity, and detail. Improve color accuracy and reduce any noise or artifacts. Keep the content exactly the same but make it look more professional and crisp.", { quality: "high" });
      const filename = `edited-upscale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      const result = await saveToStorage(outputBuffer, filename);
      res.json(result);
    } catch (error) {
      console.error("Failed to upscale image:", error);
      res.status(500).json({ error: "Kvalitetsøkning feilet" });
    }
  });

  app.post("/api/admin/studio/harmonize", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });

      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const outputBuffer = await aiEditImage(imageBuffer, "Harmonize this image with a warm, golden luxury brand aesthetic. Apply subtle warm golden toning, enhance skin tones to look naturally sun-kissed, and ensure the overall color palette feels premium, warm, and cohesive. Maintain the original composition but make colors feel unified and brand-consistent with warm amber and gold undertones.", { quality: "high" });
      const filename = `edited-harmonized-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      const result = await saveToStorage(outputBuffer, filename);
      res.json(result);
    } catch (error) {
      console.error("Failed to harmonize image:", error);
      res.status(500).json({ error: "Harmonisering feilet" });
    }
  });

  app.post("/api/admin/studio/save-edited-image", requireAdmin, async (req, res) => {
    try {
      const { imageBase64, filename: rawFilename, mimeType } = req.body;
      if (!imageBase64) return res.status(400).json({ error: "imageBase64 er påkrevd" });

      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");
      const ext = (mimeType || "image/png").includes("jpeg") || (mimeType || "").includes("jpg") ? "jpg" : "png";
      const contentType = ext === "jpg" ? "image/jpeg" : "image/png";
      const safeName = (rawFilename || "edited").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50);
      const outputFilename = `edited-${safeName}-${Date.now()}.${ext}`;
      const result = await saveToStorage(buffer, outputFilename, contentType);
      res.json(result);
    } catch (error) {
      console.error("Failed to save edited image:", error);
      res.status(500).json({ error: "Lagring feilet" });
    }
  });

  app.post("/api/admin/studio/export-all-formats", requireAdmin, async (req, res) => {
    try {
      const { imageUrl } = req.body;
      if (!imageUrl) return res.status(400).json({ error: "imageUrl er påkrevd" });

      const imageBuffer = await fetchImageBuffer(imageUrl, req);
      const sharp = (await import("sharp")).default;
      const formats = [
        { name: "meta-feed-1x1", width: 1080, height: 1080 },
        { name: "stories-9x16", width: 1080, height: 1920 },
        { name: "horizontal-16x9", width: 1920, height: 1080 },
        { name: "vg-native-1200x627", width: 1200, height: 627 },
        { name: "google-display-1200x628", width: 1200, height: 628 },
      ];

      const results: Array<{ format: string; imageUrl: string }> = [];
      const timestamp = Date.now();

      for (const fmt of formats) {
        try {
          const resized = await sharp(imageBuffer)
            .resize(fmt.width, fmt.height, { fit: "cover", position: "center" })
            .png({ quality: 90 })
            .toBuffer();

          const filename = `exports/export-${fmt.name}-${timestamp}.png`;
          const saved = await saveToStorage(resized, filename);
          results.push({ format: fmt.name, imageUrl: saved.imageUrl });
        } catch (err) {
          console.warn(`Failed to export format ${fmt.name}:`, err);
        }
      }

      res.json({ formats: results });
    } catch (error) {
      console.error("Failed to export all formats:", error);
      res.status(500).json({ error: "Eksport feilet" });
    }
  });
}
