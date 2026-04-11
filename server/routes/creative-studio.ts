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
import { insertCreativeProjectSchema, PLATFORM_FORMATS } from "@shared/schema";
import type { PlatformFormat } from "@shared/schema";
import crypto from "crypto";
import sharp from "sharp";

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
}
