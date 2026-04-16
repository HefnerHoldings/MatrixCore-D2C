import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { z } from "zod";
import path from "path";
import fs from "fs";
import os from "os";
import crypto from "crypto";
import { renderKenBurnsVideo, trimVideo, mergeVideos, getVideoInfo } from "../video/renderer";
import { enqueueRender, getQueuePosition, getQueueStats } from "../video/render-queue";
import { VIDEO_TEMPLATES, FORMAT_DIMENSIONS } from "../video/compositions/index";
import type { TemplateId } from "../video/compositions/index";

const ALLOWED_URL_HOSTS = new Set([
  "storage.googleapis.com",
  "betakaroten.plus",
  "images.pexels.com",
  "images.unsplash.com",
]);

function isAllowedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (ALLOWED_URL_HOSTS.has(parsed.hostname)) return true;
    if (parsed.hostname.endsWith(".googleapis.com")) return true;
    return false;
  } catch {
    return false;
  }
}

function validateFileRef(ref: string): void {
  if (ref.startsWith("/objects/")) return;
  if (ref.startsWith("https://")) {
    if (!isAllowedUrl(ref)) {
      throw new Error(`URL ikke tillatt: ${ref}`);
    }
    return;
  }
  throw new Error(`Ugyldig filreferanse: ${ref}`);
}

async function downloadFileToTmp(urlOrPath: string): Promise<string> {
  validateFileRef(urlOrPath);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-"));

  if (urlOrPath.startsWith("https://")) {
    const ext = path.extname(new URL(urlOrPath).pathname) || ".jpg";
    const tmpPath = path.join(tmpDir, `input${ext}`);
    const response = await fetch(urlOrPath);
    if (!response.ok) throw new Error(`Failed to download: ${response.statusText}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(tmpPath, buffer);
    return tmpPath;
  }

  if (urlOrPath.startsWith("/objects/")) {
    const { ObjectStorageService } = await import("../replit_integrations/object_storage/objectStorage");
    const objectStorageService = new ObjectStorageService();
    const file = await objectStorageService.getObjectEntityFile(urlOrPath);
    const ext = path.extname(urlOrPath) || ".jpg";
    const tmpPath = path.join(tmpDir, `input${ext}`);
    const [buffer] = await file.download();
    fs.writeFileSync(tmpPath, buffer);
    return tmpPath;
  }

  throw new Error(`Cannot access file: ${urlOrPath}`);
}

async function uploadToObjectStorage(localPath: string, filename: string): Promise<{ objectPath: string; url: string }> {
  const { ObjectStorageService, objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
  const objectStorageService = new ObjectStorageService();
  const privateDir = objectStorageService.getPrivateObjectDir();
  const objectId = crypto.randomUUID();
  const fullPath = `${privateDir}/videos/${objectId}/${filename}`;

  const parts = fullPath.startsWith("/") ? fullPath.slice(1).split("/") : fullPath.split("/");
  const bucketName = parts[0];
  const objectName = parts.slice(1).join("/");

  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  const buffer = fs.readFileSync(localPath);
  await file.save(buffer, { contentType: "video/mp4" });

  const objectPath = `/objects/videos/${objectId}/${filename}`;

  return { objectPath, url: objectPath };
}

const productHeroPropsSchema = z.object({
  imageUrl: z.string().min(1),
  headline: z.string().optional(),
  hookText: z.string().optional(),
  ctaText: z.string().optional(),
  brandColor: z.string().optional(),
  textColor: z.string().optional(),
  fontFamily: z.string().optional(),
  zoomDirection: z.enum(["in", "out"]).optional(),
  textAnimation: z.enum(["fade-in", "slide-up", "typing"]).optional(),
});

const storyAdPropsSchema = z.object({
  imageUrl: z.string().min(1),
  hookText: z.string().optional(),
  messageText: z.string().optional(),
  ctaText: z.string().optional(),
  brandColor: z.string().optional(),
  textColor: z.string().optional(),
  fontFamily: z.string().optional(),
  overlayStyle: z.enum(["gradient", "solid", "blur"]).optional(),
});

const splitScreenPropsSchema = z.object({
  imageUrl1: z.string().min(1),
  imageUrl2: z.string().min(1),
  headline1: z.string().optional(),
  headline2: z.string().optional(),
  ctaText: z.string().optional(),
  brandColor: z.string().optional(),
  textColor: z.string().optional(),
  fontFamily: z.string().optional(),
  transitionType: z.enum(["fade", "slide", "wipe"]).optional(),
  layout: z.enum(["sequential", "side-by-side"]).optional(),
});

const templatePropsSchemas: Record<string, z.ZodType<any>> = {
  "product-hero": productHeroPropsSchema,
  "story-ad": storyAdPropsSchema,
  "split-screen": splitScreenPropsSchema,
};

export function registerStudioRoutes(app: Express) {
  app.get("/api/admin/studio/templates", requireAdmin, async (_req, res) => {
    try {
      res.json({
        templates: Object.values(VIDEO_TEMPLATES),
        formats: Object.entries(FORMAT_DIMENSIONS).map(([key, dims]) => ({
          id: key,
          label: key === "9:16" ? "9:16 (TikTok/Stories/Reels)" : key === "16:9" ? "16:9 (YouTube/VG)" : "1:1 (Meta Feed)",
          ...dims,
        })),
      });
    } catch (error) {
      console.error("Failed to get studio templates:", error);
      res.status(500).json({ error: "Kunne ikke hente maler" });
    }
  });

  app.post("/api/admin/studio/render-video", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        templateId: z.enum(["product-hero", "story-ad", "split-screen"]),
        format: z.enum(["9:16", "16:9", "1:1"]).default("9:16"),
        durationSec: z.number().int().min(4).max(15).default(6),
        props: z.record(z.any()),
        campaignId: z.string().optional(),
      });

      const params = schema.parse(req.body);

      const propsSchema = templatePropsSchemas[params.templateId];
      if (!propsSchema) {
        return res.status(400).json({ error: "Ugyldig mal-ID" });
      }
      const validatedProps = propsSchema.parse(params.props);

      const job = await storage.createVideoRenderJob({
        templateId: params.templateId,
        format: params.format,
        durationSec: params.durationSec,
        props: validatedProps,
        status: "processing",
        campaignId: params.campaignId || null,
        outputPath: null,
        outputUrl: null,
        mediaAssetId: null,
        error: null,
      });

      (async () => {
        try {
          const imageUrl = validatedProps.imageUrl || validatedProps.imageUrl1;
          if (!imageUrl) throw new Error("Mangler bilde-URL i props");

          const localImage = await downloadFileToTmp(imageUrl);
          const tmpOutput = path.join(os.tmpdir(), `render-${job.id}.mp4`);

          await enqueueRender(`render-${job.id}`, () =>
            renderKenBurnsVideo({
              imagePath: localImage,
              outputPath: tmpOutput,
              durationSec: params.durationSec,
              format: params.format,
              headline: validatedProps.headline || validatedProps.headline1,
              hookText: validatedProps.hookText,
              ctaText: validatedProps.ctaText,
              zoomDirection: validatedProps.zoomDirection || "in",
            })
          );

          const template = VIDEO_TEMPLATES[params.templateId as TemplateId];
          const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `${params.templateId}-${params.format.replace(":", "x")}.mp4`);

          const dims = FORMAT_DIMENSIONS[params.format];
          const mediaAsset = await storage.createMediaAsset({
            type: "video",
            filename: `${params.templateId}-${params.format.replace(":", "x")}.mp4`,
            originalName: `${template.name} (${params.format})`,
            mimeType: "video/mp4",
            objectPath,
            url,
            duration: params.durationSec,
            width: dims.width,
            height: dims.height,
            aiGenerated: false,
            tags: `video,${params.templateId},${params.format}`,
          });

          await storage.updateVideoRenderJob(job.id, {
            status: "completed",
            outputPath: objectPath,
            outputUrl: url,
            mediaAssetId: mediaAsset.id,
          });

          try { fs.unlinkSync(tmpOutput); } catch {}
          try { fs.unlinkSync(localImage); } catch {}
        } catch (error: any) {
          console.error(`Render job ${job.id} failed:`, error);
          await storage.updateVideoRenderJob(job.id, {
            status: "failed",
            error: error.message || "Ukjent feil under rendering",
          });
        }
      })();

      res.status(202).json({
        jobId: job.id,
        status: "processing",
        message: "Video rendering startet. Sjekk status med GET /api/admin/studio/render-status/:jobId",
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to start video render:", error);
      res.status(500).json({ error: "Kunne ikke starte videorendering" });
    }
  });

  app.get("/api/admin/studio/render-status/:jobId", requireAdmin, async (req, res) => {
    try {
      const { jobId } = req.params;
      const job = await storage.getVideoRenderJob(jobId);
      if (!job) return res.status(404).json({ error: "Render-jobb ikke funnet" });
      const queuePosition = getQueuePosition(`render-${jobId}`) || getQueuePosition(`generate-${jobId}`) || getQueuePosition(`trim-${jobId}`) || getQueuePosition(`merge-${jobId}`);
      res.json({ ...job, queuePosition });
    } catch (error) {
      console.error("Failed to get render status:", error);
      res.status(500).json({ error: "Kunne ikke hente render-status" });
    }
  });

  app.get("/api/admin/studio/render-queue", requireAdmin, async (_req, res) => {
    try {
      res.json(getQueueStats());
    } catch (error) {
      console.error("Failed to get render queue stats:", error);
      res.status(500).json({ error: "Kunne ikke hente kø-status" });
    }
  });

  app.get("/api/admin/studio/render-jobs", requireAdmin, async (_req, res) => {
    try {
      const jobs = await storage.getVideoRenderJobs();
      res.json(jobs);
    } catch (error) {
      console.error("Failed to get render jobs:", error);
      res.status(500).json({ error: "Kunne ikke hente render-jobber" });
    }
  });

  app.post("/api/admin/studio/generate-video", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        imageUrl: z.string().min(1),
        format: z.enum(["9:16", "16:9", "1:1"]).default("9:16"),
        durationSec: z.number().int().min(4).max(15).default(6),
        headline: z.string().optional(),
        hookText: z.string().optional(),
        ctaText: z.string().optional(),
        style: z.enum(["ken-burns", "zoom-in", "zoom-out", "pan"]).default("ken-burns"),
        campaignId: z.string().optional(),
      });

      const params = schema.parse(req.body);
      validateFileRef(params.imageUrl);

      const job = await storage.createVideoRenderJob({
        templateId: "ai-generate",
        format: params.format,
        durationSec: params.durationSec,
        props: {
          imageUrl: params.imageUrl,
          headline: params.headline,
          hookText: params.hookText,
          ctaText: params.ctaText,
          style: params.style,
        },
        status: "processing",
        campaignId: params.campaignId || null,
        outputPath: null,
        outputUrl: null,
        mediaAssetId: null,
        error: null,
      });

      (async () => {
        try {
          const localImage = await downloadFileToTmp(params.imageUrl);
          const tmpOutput = path.join(os.tmpdir(), `generate-${job.id}.mp4`);

          const zoomDirection =
            params.style === "zoom-out" ? "out" : "in";

          await enqueueRender(`generate-${job.id}`, () =>
            renderKenBurnsVideo({
              imagePath: localImage,
              outputPath: tmpOutput,
              durationSec: params.durationSec,
              format: params.format,
              headline: params.headline,
              hookText: params.hookText,
              ctaText: params.ctaText,
              zoomDirection,
            })
          );

          const { objectPath, url } = await uploadToObjectStorage(
            tmpOutput,
            `ai-video-${params.format.replace(":", "x")}.mp4`
          );

          const dims = FORMAT_DIMENSIONS[params.format];
          const mediaAsset = await storage.createMediaAsset({
            type: "video",
            filename: `ai-video-${params.format.replace(":", "x")}.mp4`,
            originalName: `AI-generert video (${params.format})`,
            mimeType: "video/mp4",
            objectPath,
            url,
            duration: params.durationSec,
            width: dims.width,
            height: dims.height,
            aiGenerated: true,
            tags: `video,ai-generated,${params.format}`,
          });

          await storage.updateVideoRenderJob(job.id, {
            status: "completed",
            outputPath: objectPath,
            outputUrl: url,
            mediaAssetId: mediaAsset.id,
          });

          try { fs.unlinkSync(tmpOutput); } catch {}
          try { fs.unlinkSync(localImage); } catch {}
        } catch (error: any) {
          console.error(`Generate video job ${job.id} failed:`, error);
          await storage.updateVideoRenderJob(job.id, {
            status: "failed",
            error: error.message || "Ukjent feil under videogenerering",
          });
        }
      })();

      res.status(202).json({
        jobId: job.id,
        status: "processing",
        message: "Videogenerering startet. Sjekk status med GET /api/admin/studio/render-status/:jobId",
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to start video generation:", error);
      res.status(500).json({ error: "Kunne ikke starte videogenerering" });
    }
  });

  app.post("/api/admin/studio/trim-video", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        videoUrl: z.string().min(1),
        startSec: z.number().min(0),
        endSec: z.number().min(0),
        campaignId: z.string().optional(),
      });

      const params = schema.parse(req.body);
      validateFileRef(params.videoUrl);

      if (params.endSec <= params.startSec) {
        return res.status(400).json({ error: "endSec må være større enn startSec" });
      }

      if (params.endSec - params.startSec > 15) {
        return res.status(400).json({ error: "Maksimal varighet er 15 sekunder" });
      }

      const job = await storage.createVideoRenderJob({
        templateId: "trim",
        format: "original",
        durationSec: Math.ceil(params.endSec - params.startSec),
        props: {
          videoUrl: params.videoUrl,
          startSec: params.startSec,
          endSec: params.endSec,
        },
        status: "processing",
        campaignId: params.campaignId || null,
        outputPath: null,
        outputUrl: null,
        mediaAssetId: null,
        error: null,
      });

      (async () => {
        try {
          const localVideo = await downloadFileToTmp(params.videoUrl);
          const tmpOutput = path.join(os.tmpdir(), `trim-${job.id}.mp4`);

          await enqueueRender(`trim-${job.id}`, () =>
            trimVideo({
              inputPath: localVideo,
              outputPath: tmpOutput,
              startSec: params.startSec,
              endSec: params.endSec,
            })
          );

          const videoInfo = await getVideoInfo(tmpOutput).catch(() => ({
            duration: params.endSec - params.startSec,
            width: 0,
            height: 0,
          }));

          const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `trimmed-video.mp4`);

          const mediaAsset = await storage.createMediaAsset({
            type: "video",
            filename: "trimmed-video.mp4",
            originalName: "Klippet video",
            mimeType: "video/mp4",
            objectPath,
            url,
            duration: Math.ceil(videoInfo.duration),
            width: videoInfo.width || null,
            height: videoInfo.height || null,
            aiGenerated: false,
            tags: "video,trimmed",
          });

          await storage.updateVideoRenderJob(job.id, {
            status: "completed",
            outputPath: objectPath,
            outputUrl: url,
            mediaAssetId: mediaAsset.id,
          });

          try { fs.unlinkSync(tmpOutput); } catch {}
          try { fs.unlinkSync(localVideo); } catch {}
        } catch (error: any) {
          console.error(`Trim job ${job.id} failed:`, error);
          await storage.updateVideoRenderJob(job.id, {
            status: "failed",
            error: error.message || "Ukjent feil under klipping",
          });
        }
      })();

      res.status(202).json({
        jobId: job.id,
        status: "processing",
        message: "Videoklipping startet",
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to start video trim:", error);
      res.status(500).json({ error: "Kunne ikke starte videoklipping" });
    }
  });

  app.post("/api/admin/studio/merge-videos", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        videoUrls: z.array(z.string().min(1)).min(2).max(10),
        transitionType: z.enum(["none", "fade", "slide"]).default("fade"),
        transitionDurationSec: z.number().min(0.1).max(2).default(0.5),
        campaignId: z.string().optional(),
      });

      const params = schema.parse(req.body);
      for (const url of params.videoUrls) {
        validateFileRef(url);
      }

      const job = await storage.createVideoRenderJob({
        templateId: "merge",
        format: "original",
        durationSec: 0,
        props: {
          videoUrls: params.videoUrls,
          transitionType: params.transitionType,
          transitionDurationSec: params.transitionDurationSec,
        },
        status: "processing",
        campaignId: params.campaignId || null,
        outputPath: null,
        outputUrl: null,
        mediaAssetId: null,
        error: null,
      });

      (async () => {
        try {
          const localPaths: string[] = [];
          for (const videoUrl of params.videoUrls) {
            const localPath = await downloadFileToTmp(videoUrl);
            localPaths.push(localPath);
          }

          const tmpOutput = path.join(os.tmpdir(), `merge-${job.id}.mp4`);

          await enqueueRender(`merge-${job.id}`, () =>
            mergeVideos({
              inputPaths: localPaths,
              outputPath: tmpOutput,
              transitionType: params.transitionType,
              transitionDurationSec: params.transitionDurationSec,
            })
          );

          const videoInfo = await getVideoInfo(tmpOutput).catch(() => ({
            duration: 0,
            width: 0,
            height: 0,
          }));

          const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `merged-video.mp4`);

          const mediaAsset = await storage.createMediaAsset({
            type: "video",
            filename: "merged-video.mp4",
            originalName: "Sammenslått video",
            mimeType: "video/mp4",
            objectPath,
            url,
            duration: Math.ceil(videoInfo.duration),
            width: videoInfo.width || null,
            height: videoInfo.height || null,
            aiGenerated: false,
            tags: "video,merged",
          });

          await storage.updateVideoRenderJob(job.id, {
            status: "completed",
            outputPath: objectPath,
            outputUrl: url,
            mediaAssetId: mediaAsset.id,
          });

          try { fs.unlinkSync(tmpOutput); } catch {}
          for (const p of localPaths) {
            try { fs.unlinkSync(p); } catch {}
          }
        } catch (error: any) {
          console.error(`Merge job ${job.id} failed:`, error);
          await storage.updateVideoRenderJob(job.id, {
            status: "failed",
            error: error.message || "Ukjent feil under sammenslåing",
          });
        }
      })();

      res.status(202).json({
        jobId: job.id,
        status: "processing",
        message: "Videosammenslåing startet",
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to start video merge:", error);
      res.status(500).json({ error: "Kunne ikke starte videosammenslåing" });
    }
  });
}
