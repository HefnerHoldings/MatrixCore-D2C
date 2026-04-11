import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin } from "../auth";
import { isValidId } from "./shared";
import { z } from "zod";
import multer from "multer";
import {
  removeBackground,
  generateScene,
  produceImage,
  uploadBufferToStorage,
  downloadImageBuffer,
  getDimensionsForFormat,
} from "../creative-studio";
import { insertCreativeProjectSchema, PLATFORM_FORMATS, adCreatives, adCreativeVariants } from "@shared/schema";
import type { PlatformFormat } from "@shared/schema";
import crypto from "crypto";
import sharp from "sharp";
import archiver from "archiver";
import { db } from "../db";
import { eq } from "drizzle-orm";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

export function registerCreativeStudioRoutes(app: Express) {

  app.post("/api/admin/studio/projects", requireAdmin, async (req, res) => {
    try {
      const parsed = insertCreativeProjectSchema.parse(req.body);
      const project = await storage.createCreativeProject(parsed);
      res.status(201).json(project);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to create creative project:", error);
      res.status(500).json({ error: "Kunne ikke opprette prosjekt" });
    }
  });

  app.get("/api/admin/studio/projects", requireAdmin, async (_req, res) => {
    try {
      const projects = await storage.getCreativeProjects();
      res.json(projects);
    } catch (error) {
      console.error("Failed to get creative projects:", error);
      res.status(500).json({ error: "Kunne ikke hente prosjekter" });
    }
  });

  app.get("/api/admin/studio/projects/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const project = await storage.getCreativeProject(id);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });
      res.json(project);
    } catch (error) {
      console.error("Failed to get creative project:", error);
      res.status(500).json({ error: "Kunne ikke hente prosjekt" });
    }
  });

  app.put("/api/admin/studio/projects/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      const updateSchema = z.object({
        name: z.string().min(1).optional(),
        brief: z.any().optional(),
        status: z.enum(["draft", "in_progress", "review", "approved", "archived"]).optional(),
      });
      const parsed = updateSchema.parse(req.body);
      const updated = await storage.updateCreativeProject(id, parsed);
      if (!updated) return res.status(404).json({ error: "Prosjekt ikke funnet" });
      res.json(updated);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to update creative project:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere prosjekt" });
    }
  });

  app.delete("/api/admin/studio/projects/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteCreativeProject(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete creative project:", error);
      res.status(500).json({ error: "Kunne ikke slette prosjekt" });
    }
  });

  app.get("/api/admin/studio/assets", requireAdmin, async (req, res) => {
    try {
      const { projectId } = req.query;
      const assets = await storage.getCreativeAssets(
        typeof projectId === "string" ? projectId : undefined
      );
      res.json(assets);
    } catch (error) {
      console.error("Failed to get creative assets:", error);
      res.status(500).json({ error: "Kunne ikke hente assets" });
    }
  });

  app.delete("/api/admin/studio/assets/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteCreativeAsset(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete creative asset:", error);
      res.status(500).json({ error: "Kunne ikke slette asset" });
    }
  });

  app.post("/api/admin/studio/product-images", requireAdmin, upload.single("image"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Ingen fil lastet opp" });
      }

      const name = req.body.name || req.file.originalname || "product-image";
      const angle = req.body.angle || "front";

      const hash = crypto.randomBytes(4).toString("hex");
      const originalFilename = `product-original-${Date.now()}-${hash}.png`;
      const originalBuffer = await sharp(req.file.buffer).png().toBuffer();
      const metadata = await sharp(originalBuffer).metadata();

      const originalUrl = await uploadBufferToStorage(
        originalBuffer,
        originalFilename,
        "image/png",
        "product-images"
      );

      if (!originalUrl) {
        return res.status(500).json({ error: "Object Storage er ikke konfigurert — kan ikke lagre bilde" });
      }

      let transparentUrl: string | null = null;
      try {
        const transparentBuffer = await removeBackground(req.file.buffer);
        const transparentFilename = `product-transparent-${Date.now()}-${hash}.png`;
        transparentUrl = await uploadBufferToStorage(
          transparentBuffer,
          transparentFilename,
          "image/png",
          "product-images"
        );
      } catch (bgErr) {
        console.warn("[CreativeStudio] Background removal failed, storing original only:", bgErr);
      }

      const refImage = await storage.createProductReferenceImage({
        name,
        angle,
        originalUrl,
        transparentUrl,
        width: metadata.width || null,
        height: metadata.height || null,
      });

      res.status(201).json(refImage);
    } catch (error) {
      console.error("Failed to upload product image:", error);
      res.status(500).json({ error: "Kunne ikke laste opp produktbilde" });
    }
  });

  app.get("/api/admin/studio/product-images", requireAdmin, async (_req, res) => {
    try {
      const images = await storage.getProductReferenceImages();
      res.json(images);
    } catch (error) {
      console.error("Failed to get product reference images:", error);
      res.status(500).json({ error: "Kunne ikke hente produktbilder" });
    }
  });

  app.delete("/api/admin/studio/product-images/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });
      await storage.deleteProductReferenceImage(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete product reference image:", error);
      res.status(500).json({ error: "Kunne ikke slette produktbilde" });
    }
  });

  app.post("/api/admin/studio/generate-scene", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        sceneDescription: z.string().min(5),
        format: z.enum(["meta_feed", "stories", "vg_native"]),
        negativePrompt: z.string().optional(),
      });
      const { sceneDescription, format, negativePrompt } = schema.parse(req.body);

      const sceneBuffer = await generateScene(sceneDescription, format as PlatformFormat, negativePrompt);

      const hash = crypto.randomBytes(4).toString("hex");
      const filename = `scene-${Date.now()}-${hash}.png`;
      const url = await uploadBufferToStorage(sceneBuffer, filename, "image/png");
      const dims = getDimensionsForFormat(format as PlatformFormat);

      res.json({
        imageUrl: url,
        format,
        width: dims.width,
        height: dims.height,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to generate scene:", error);
      res.status(500).json({ error: "Kunne ikke generere scene" });
    }
  });

  app.post("/api/admin/studio/produce-image", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        sceneDescription: z.string().min(5),
        format: z.enum(["meta_feed", "stories", "vg_native"]),
        productImageId: z.string().min(1),
        position: z.object({
          x: z.number().min(0).max(1),
          y: z.number().min(0).max(1),
        }).optional(),
        scale: z.number().min(0.1).max(1.0).optional(),
        negativePrompt: z.string().optional(),
        harmonizationPrompt: z.string().optional(),
        skipHarmonization: z.boolean().optional(),
        projectId: z.string().optional(),
      });

      const params = schema.parse(req.body);

      const productRef = await storage.getProductReferenceImage(params.productImageId);
      if (!productRef) {
        return res.status(404).json({ error: "Produktbilde ikke funnet" });
      }

      const imageUrl = productRef.transparentUrl || productRef.originalUrl;
      if (!imageUrl) {
        return res.status(400).json({ error: "Produktbilde har ingen URL" });
      }

      const productImageBuffer = await downloadImageBuffer(imageUrl);

      const result = await produceImage({
        sceneDescription: params.sceneDescription,
        format: params.format as PlatformFormat,
        productImageBuffer,
        position: params.position,
        scale: params.scale,
        negativePrompt: params.negativePrompt,
        harmonizationPrompt: params.harmonizationPrompt,
        skipHarmonization: params.skipHarmonization,
        projectId: params.projectId,
      });

      if (!result.finalUrl) {
        return res.status(500).json({ error: "Object Storage er ikke konfigurert — kunne ikke lagre ferdig bilde" });
      }

      const dims = getDimensionsForFormat(params.format as PlatformFormat);
      const asset = await storage.createCreativeAsset({
        projectId: params.projectId || null,
        type: "image",
        platform: params.format,
        format: params.format,
        dimensions: { width: dims.width, height: dims.height },
        fileUrl: result.finalUrl,
        filePath: result.finalUrl,
        metadata: {
          sceneDescription: params.sceneDescription,
          productImageId: params.productImageId,
          sceneUrl: result.sceneUrl,
          compositeUrl: result.compositeUrl,
          harmonized: !params.skipHarmonization,
        },
      });

      res.json({
        asset,
        sceneUrl: result.sceneUrl,
        compositeUrl: result.compositeUrl,
        finalUrl: result.finalUrl,
        dimensions: result.dimensions,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to produce image:", error);
      res.status(500).json({ error: "Kunne ikke produsere bilde" });
    }
  });

  app.get("/api/admin/studio/formats", requireAdmin, (_req, res) => {
    res.json(PLATFORM_FORMATS);
  });

  function buildUtmUrl(baseUrl: string, platform: string, utmId: string, utmContent: string, campaignName: string): string {
    const url = new URL(baseUrl.startsWith("http") ? baseUrl : `https://${baseUrl}`);
    const slug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    const platformMap: Record<string, { source: string; medium: string }> = {
      vg: { source: "vg", medium: "native" },
      facebook: { source: "facebook", medium: "paid_social" },
      meta: { source: "facebook", medium: "paid_social" },
      instagram: { source: "instagram", medium: "paid_social" },
      google: { source: "google", medium: "cpc" },
      google_display: { source: "google", medium: "display" },
      tiktok: { source: "tiktok", medium: "paid_social" },
      snapchat: { source: "snapchat", medium: "paid_social" },
    };
    const pm = platformMap[platform] || { source: platform || "custom", medium: "paid" };
    url.searchParams.set("utm_source", pm.source);
    url.searchParams.set("utm_medium", pm.medium);
    url.searchParams.set("utm_campaign", slug);
    if (utmId) url.searchParams.set("utm_id", utmId);
    url.searchParams.set("utm_content", utmContent);
    return url.toString();
  }

  app.post("/api/admin/studio/save-to-campaign", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        projectId: z.string().min(1),
        campaignId: z.string().min(1),
        assetIds: z.array(z.string()).min(1),
      });
      const { projectId, campaignId, assetIds } = schema.parse(req.body);

      const project = await storage.getCreativeProject(projectId);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });

      const campaign = await storage.getAdCampaign(campaignId);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const assets = await storage.getCreativeAssets(projectId);
      const selectedAssets = assets.filter(a => assetIds.includes(a.id));
      if (selectedAssets.length === 0) return res.status(400).json({ error: "Ingen gyldige assets valgt" });

      const createdVariants: any[] = [];
      const labels = "ABCDEFGHIJ";

      for (let i = 0; i < selectedAssets.length; i++) {
        const asset = selectedAssets[i];
        const content = (asset.content || {}) as Record<string, any>;
        const variantLabel = `Studio-${labels[i] || String(i + 1)}`;
        const shortHash = crypto.randomBytes(3).toString("hex");
        const utmContent = `studio-${projectId.substring(0, 6)}-${shortHash}`;
        const platform = asset.platform || campaign.platform || "custom";
        const platformLabel = platform === "meta_feed" ? "facebook"
          : platform === "stories" ? "instagram"
          : platform === "vg_native" ? "vg"
          : platform;
        const trackingUrl = buildUtmUrl(
          "https://betakaroten.plus",
          platformLabel,
          "",
          utmContent,
          campaign.name
        );

        const creative = await storage.createAdCreative({
          campaignId,
          name: `${project.name} — ${variantLabel}`,
          primaryText: content.primaryText || null,
          headline: content.headline || null,
          description: content.description || null,
          callToAction: content.callToAction || "SHOP_NOW",
          imageUrl: asset.fileUrl || null,
          imagePath: asset.filePath || null,
          landingPageUrl: "https://betakaroten.plus",
          status: "active",
          aiGenerated: true,
          generationContext: { studioProject: projectId, angleIndex: asset.angleIndex },
          studioProjectId: projectId,
        });

        const platformUtm = buildUtmUrl("https://x.com", platformLabel, "", "", "x");
        const parsedUtm = new URL(platformUtm);
        const utmSource = parsedUtm.searchParams.get("utm_source") || platformLabel;
        const utmMedium = parsedUtm.searchParams.get("utm_medium") || "paid";

        const variant = await storage.createAdVariant({
          creativeId: creative.id,
          campaignId,
          variantLabel,
          utmContent,
          utmSource,
          utmMedium,
          primaryText: content.primaryText || null,
          headline: content.headline || null,
          description: content.description || null,
          callToAction: content.callToAction || "SHOP_NOW",
          imageUrl: asset.fileUrl || null,
          imagePath: asset.filePath || null,
          trackingUrl,
          status: "active",
        });

        createdVariants.push({ creative, variant, trackingUrl });
      }

      res.status(201).json({
        message: `${createdVariants.length} varianter lagret til kampanje`,
        variants: createdVariants,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to save to campaign:", error);
      res.status(500).json({ error: "Kunne ikke lagre til kampanje" });
    }
  });

  app.post("/api/admin/studio/export-zip", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        projectId: z.string().min(1),
        assetIds: z.array(z.string()).optional(),
      });
      const { projectId, assetIds } = schema.parse(req.body);

      const project = await storage.getCreativeProject(projectId);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });

      const allAssets = await storage.getCreativeAssets(projectId);
      const assets = assetIds && assetIds.length > 0
        ? allAssets.filter(a => assetIds.includes(a.id))
        : allAssets.filter(a => a.status === "approved" || a.fileUrl);

      if (assets.length === 0) {
        return res.status(400).json({ error: "Ingen assets å eksportere" });
      }

      const platformFolders: Record<string, string> = {
        meta_feed: "meta",
        facebook: "meta",
        stories: "meta",
        vg_native: "vg",
        vg: "vg",
        google_display: "google",
        google: "google",
        tiktok: "tiktok",
        snapchat: "snapchat",
      };

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${project.name.replace(/[^a-zA-Z0-9æøåÆØÅ\- ]/g, "")}-assets.zip"`);

      const archive = archiver("zip", { zlib: { level: 6 } });
      archive.pipe(res);

      let copyText = `# ${project.name}\n# Eksportert: ${new Date().toISOString()}\n\n`;

      for (const asset of assets) {
        const folder = platformFolders[asset.platform || ""] || "andre";
        const content = (asset.content || {}) as Record<string, any>;

        if (asset.fileUrl) {
          try {
            const response = await fetch(
              asset.fileUrl.startsWith("/")
                ? `${req.protocol}://${req.get("host")}${asset.fileUrl}`
                : asset.fileUrl
            );
            if (response.ok) {
              const buffer = Buffer.from(await response.arrayBuffer());
              const ext = asset.fileUrl.split(".").pop()?.split("?")[0] || "png";
              const filename = `${asset.variantLabel || asset.id}.${ext}`;
              archive.append(buffer, { name: `${folder}/${filename}` });
            }
          } catch (dlErr) {
            console.warn(`[ZIP] Could not download asset ${asset.id}:`, dlErr);
          }
        }

        if (content.primaryText || content.headline || content.description) {
          copyText += `## ${folder.toUpperCase()} — ${asset.variantLabel || asset.id}\n`;
          if (content.headline) copyText += `Overskrift: ${content.headline}\n`;
          if (content.primaryText) copyText += `Tekst: ${content.primaryText}\n`;
          if (content.description) copyText += `Beskrivelse: ${content.description}\n`;
          if (content.callToAction) copyText += `CTA: ${content.callToAction}\n`;
          copyText += "\n";
        }
      }

      const linkedCreatives = await db.select().from(adCreatives).where(eq(adCreatives.studioProjectId, projectId));
      if (linkedCreatives.length > 0) {
        copyText += "---\n# Tracking-URLer\n\n";
        for (const cr of linkedCreatives) {
          const variants = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.creativeId, cr.id));
          for (const v of variants) {
            if (v.trackingUrl) {
              copyText += `${v.variantLabel}: ${v.trackingUrl}\n`;
            }
          }
        }
      }

      archive.append(copyText, { name: "copy.txt" });
      await archive.finalize();
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to export ZIP:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: "Kunne ikke eksportere ZIP" });
      }
    }
  });

  app.get("/api/admin/studio/projects/:id/details", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig ID" });

      const project = await storage.getCreativeProject(id);
      if (!project) return res.status(404).json({ error: "Prosjekt ikke funnet" });

      const assets = await storage.getCreativeAssets(id);

      const linkedCreatives = await db.select().from(adCreatives).where(eq(adCreatives.studioProjectId, id));
      const campaignIds = [...new Set(linkedCreatives.map(c => c.campaignId))];
      const campaigns = await Promise.all(
        campaignIds.map(cId => storage.getAdCampaign(cId))
      );

      res.json({
        project,
        assets,
        linkedCampaigns: campaigns.filter(Boolean),
        linkedCreativeCount: linkedCreatives.length,
      });
    } catch (error) {
      console.error("Failed to get project details:", error);
      res.status(500).json({ error: "Kunne ikke hente prosjektdetaljer" });
    }
  });
}
