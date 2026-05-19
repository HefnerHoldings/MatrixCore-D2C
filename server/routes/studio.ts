import type { Express } from "express";
import { requireAdmin } from "../auth";
import { storage } from "../storage";
import { z } from "zod";
import path from "path";
import fs from "fs";
import os from "os";
import { renderKenBurnsVideo, trimVideo, mergeVideos, getVideoInfo } from "../video/renderer";
import {
  enqueueRender,
  getQueuePosition,
  getQueueStats,
  cancelRender,
  isCancelled,
  clearCancellation,
  RenderCancelledError,
} from "../video/render-queue";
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

// Task #2605 — Tidligere skrev denne hjelperen rett via `file.save` til
// `${privateDir}/videos/<uuid>/<filename>`. `videos/`-prefikset ligger
// utenfor `uploads/`-cleanup-jobben (`video-review-uploads-cleanup`),
// så standard Studio-renders (mal, klipp, sammenslåing) ble aldri
// telt og ryddet pr. kilde. Vi går nå gjennom samme signerte PUT-flyt
// som AI-video (`uploadAiVideoViaSignedUrl`) og binder
// `x-goog-meta-source=<source>` til signaturen slik at objektet
// havner under `uploads/<source>/<uuid>` og blir synlig i
// `deletedBySource`-rapporteringen. Filnavnet beholdes bare for
// `media_assets.filename` — selve objektstien er `uploads/<source>/<uuid>`.
async function uploadToObjectStorage(
  localPath: string,
  _filename: string,
  source: "studio_template_render" | "studio_trim" | "studio_merge",
  costContext?: { tenantId?: string | null; organizationId?: string | null; frontId?: string | null },
): Promise<{ objectPath: string; url: string }> {
  const { ObjectStorageService, uploadRequiredHeadersFor } = await import(
    "../replit_integrations/object_storage/objectStorage"
  );
  const svc = new ObjectStorageService();
  const uploadUrl = await svc.getObjectEntityUploadURL(source);
  const requiredHeaders = uploadRequiredHeadersFor(source);
  const buffer = fs.readFileSync(localPath);
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      ...requiredHeaders,
    },
    body: buffer,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Studio-video PUT (${source}) feilet (${response.status} ${response.statusText}): ${text.slice(0, 200)}`,
    );
  }
  const objectPath = svc.normalizeObjectEntityPath(uploadUrl);
  // Task #2866 — Studio kjenner den faktiske størrelsen av PUT-en
  // (`buffer.length`), så vi emitter en presis storage-cost-event her.
  try {
    const { recordObjectUploadCostBestEffort } = await import(
      "../services/observability/tenant-cost-emitter"
    );
    await recordObjectUploadCostBestEffort({
      tenantId: costContext?.tenantId ?? null,
      organizationId: costContext?.organizationId ?? null,
      frontId: costContext?.frontId ?? null,
      fileSizeBytes: buffer.length,
      refType: "studio_video",
      refId: objectPath,
      subCategory: source,
    });
  } catch { /* best-effort */ }
  return { objectPath, url: objectPath };
}

// Task #2604 — Bruk den signerte PUT-URL-en fra
// `/api/admin/studio/upload-url` (Task #2586) i stedet for å skrive
// rett via `file.save` til `videos/`-prefikset. Dette er klient-flyten
// for AI-genererte klipp: vi henter en signed URL fra
// `getObjectEntityUploadURL("ai_video")`, sender med
// `requiredHeaders` ved PUT (binder `x-goog-meta-source=ai_video`),
// og persisterer `objectPath` i `media_assets` etterpå. Da havner
// objektet under `uploads/ai_video/<uuid>` slik at orphan-cleanup-
// jobben kan telle og rapportere det riktige kilde-segmentet.
async function uploadAiVideoViaSignedUrl(
  localPath: string,
  costContext?: { tenantId?: string | null; organizationId?: string | null; frontId?: string | null },
): Promise<{ objectPath: string; url: string }> {
  const { ObjectStorageService, uploadRequiredHeadersFor } = await import(
    "../replit_integrations/object_storage/objectStorage"
  );
  const svc = new ObjectStorageService();
  const uploadUrl = await svc.getObjectEntityUploadURL("ai_video");
  const requiredHeaders = uploadRequiredHeadersFor("ai_video");
  const buffer = fs.readFileSync(localPath);
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      ...requiredHeaders,
    },
    body: buffer,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `AI-video PUT feilet (${response.status} ${response.statusText}): ${text.slice(0, 200)}`,
    );
  }
  const objectPath = svc.normalizeObjectEntityPath(uploadUrl);
  // Task #2866 — Emitter storage-cost basert på faktisk PUT-størrelse.
  try {
    const { recordObjectUploadCostBestEffort } = await import(
      "../services/observability/tenant-cost-emitter"
    );
    await recordObjectUploadCostBestEffort({
      tenantId: costContext?.tenantId ?? null,
      organizationId: costContext?.organizationId ?? null,
      frontId: costContext?.frontId ?? null,
      fileSizeBytes: buffer.length,
      refType: "ai_video",
      refId: objectPath,
      subCategory: "ai_video",
    });
  } catch { /* best-effort */ }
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

function jobQueueIds(jobId: string): string[] {
  return [
    `render-${jobId}`,
    `generate-${jobId}`,
    `trim-${jobId}`,
    `merge-${jobId}`,
  ];
}

function ensureNotCancelled(jobId: string): void {
  if (isCancelled(jobQueueIds(jobId))) {
    throw new RenderCancelledError();
  }
}

async function deleteRenderObject(outputPath: string | null | undefined): Promise<void> {
  if (!outputPath || !outputPath.startsWith("/objects/")) return;
  try {
    const { ObjectStorageService, objectStorageClient } = await import(
      "../replit_integrations/object_storage/objectStorage"
    );
    const objectStorageService = new ObjectStorageService();
    const privateDir = objectStorageService.getPrivateObjectDir();
    const relPath = outputPath.replace(/^\/objects\//, "");
    const fullPath = `${privateDir}/${relPath}`;
    const parts = fullPath.startsWith("/") ? fullPath.slice(1).split("/") : fullPath.split("/");
    const bucketName = parts[0];
    const objectName = parts.slice(1).join("/");
    const bucket = objectStorageClient.bucket(bucketName);
    await bucket.file(objectName).delete({ ignoreNotFound: true });
  } catch (err) {
    console.warn(`Best-effort delete of object ${outputPath} failed:`, err);
  }
}

async function handleWorkerError(
  jobId: string,
  err: any,
  failureMessage: string,
): Promise<void> {
  if (err instanceof RenderCancelledError || isCancelled(jobQueueIds(jobId))) {
    await storage.updateVideoRenderJob(jobId, {
      status: "cancelled",
      error: "Avbrutt av administrator",
    });
  } else {
    console.error(`Render job ${jobId} failed:`, err);
    await storage.updateVideoRenderJob(jobId, {
      status: "failed",
      error: err?.message || failureMessage,
    });
  }
  clearCancellation(jobQueueIds(jobId));
}

async function markProcessingIfPending(jobId: string): Promise<void> {
  const current = await storage.getVideoRenderJob(jobId);
  if (current?.status === "pending") {
    await storage.updateVideoRenderJob(jobId, { status: "processing" });
  }
}

async function startRenderWorker(
  jobId: string,
  templateId: string,
  format: string,
  durationSec: number,
  validatedProps: any,
  campaignId: string | null,
): Promise<void> {
  try {
    ensureNotCancelled(jobId);
    await markProcessingIfPending(jobId);
    const imageUrl = validatedProps.imageUrl || validatedProps.imageUrl1;
    if (!imageUrl) throw new Error("Mangler bilde-URL i props");

    const localImage = await downloadFileToTmp(imageUrl);
    ensureNotCancelled(jobId);
    const tmpOutput = path.join(os.tmpdir(), `render-${jobId}.mp4`);

    await enqueueRender(`render-${jobId}`, () =>
      renderKenBurnsVideo({
        imagePath: localImage,
        outputPath: tmpOutput,
        durationSec,
        format,
        headline: validatedProps.headline || validatedProps.headline1,
        hookText: validatedProps.hookText,
        ctaText: validatedProps.ctaText,
        zoomDirection: validatedProps.zoomDirection || "in",
      }),
    );
    ensureNotCancelled(jobId);

    const template = VIDEO_TEMPLATES[templateId as TemplateId];
    const { objectPath, url } = await uploadToObjectStorage(
      tmpOutput,
      `${templateId}-${format.replace(":", "x")}.mp4`,
      "studio_template_render",
    );
    ensureNotCancelled(jobId);

    const dims = FORMAT_DIMENSIONS[format];
    const mediaAsset = await storage.createMediaAsset({
      type: "video",
      filename: `${templateId}-${format.replace(":", "x")}.mp4`,
      originalName: `${template.name} (${format})`,
      mimeType: "video/mp4",
      objectPath,
      url,
      duration: durationSec,
      width: dims.width,
      height: dims.height,
      aiGenerated: false,
      tags: `video,${templateId},${format}`,
    });

    await storage.updateVideoRenderJob(jobId, {
      status: "completed",
      outputPath: objectPath,
      outputUrl: url,
      mediaAssetId: mediaAsset.id,
    });
    clearCancellation(jobQueueIds(jobId));

    try { fs.unlinkSync(tmpOutput); } catch {}
    try { fs.unlinkSync(localImage); } catch {}
  } catch (err) {
    await handleWorkerError(jobId, err, "Ukjent feil under rendering");
  }
}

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

  // Task #2586 — Signert PUT-URL for AI-generert video. Brukes når
  // klienten/SDK-en vil laste opp en ferdig-rendret klipp (f.eks. fra
  // ekstern AI-pipeline) i stedet for å la `render-video`/
  // `generate-video` skrive via `file.save`. Vi tagger opplastingen
  // med kilde `ai_video` slik at orphan-cleanup-flata (Task #2236)
  // ser når denne kilden genererer forlatte video-objekter.
  app.post("/api/admin/studio/upload-url", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        contentType: z.string().min(1).max(120),
        size: z.number().int().nonnegative().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "bad_request", details: parsed.error.errors });
      }
      const ALLOWED = ["video/mp4", "video/quicktime", "video/webm"];
      if (!ALLOWED.includes(parsed.data.contentType)) {
        return res.status(400).json({ error: "ugyldig_filtype", message: "Kun MP4, MOV og WebM er tillatt" });
      }
      const MAX_BYTES = 500 * 1024 * 1024; // 500 MB
      if (parsed.data.size !== undefined && parsed.data.size > MAX_BYTES) {
        return res.status(400).json({ error: "for_stor", message: "Filen er for stor (maks 500 MB)" });
      }
      const { ObjectStorageService, uploadRequiredHeadersFor } = await import(
        "../replit_integrations/object_storage/objectStorage"
      );
      const svc = new ObjectStorageService();
      const uploadUrl = await svc.getObjectEntityUploadURL("ai_video");
      const objectPath = svc.normalizeObjectEntityPath(uploadUrl);
      res.json({
        uploadUrl,
        objectPath,
        requiredHeaders: uploadRequiredHeadersFor("ai_video"),
      });
    } catch (error) {
      console.error("Failed to sign studio upload URL:", error);
      res.status(500).json({ error: "Kunne ikke signere upload-URL" });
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

      void startRenderWorker(
        job.id,
        params.templateId,
        params.format,
        params.durationSec,
        validatedProps,
        params.campaignId || null,
      );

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
      const counts = await storage.getVideoRenderJobCounts({ since24h: true });
      const queue = getQueueStats();
      res.json({
        pending: counts.pending,
        active: queue.active,
        processing: counts.processing,
        completed24h: counts.completed24h,
        failed24h: counts.failed24h,
        cancelled24h: counts.cancelled24h,
        queueDepth: queue.pending,
      });
    } catch (error) {
      console.error("Failed to get render queue stats:", error);
      res.status(500).json({ error: "Kunne ikke hente kø-status" });
    }
  });

  app.get("/api/admin/studio/render-jobs", requireAdmin, async (req, res) => {
    try {
      const querySchema = z.object({
        status: z.string().optional(),
        template: z.string().optional(),
        campaignId: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(500).optional(),
        offset: z.coerce.number().int().min(0).optional(),
      });
      const filters = querySchema.parse(req.query);
      const jobs = await storage.getVideoRenderJobs(filters);
      res.json(jobs);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig filter", details: error.errors });
      }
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
          ensureNotCancelled(job.id);
          const localImage = await downloadFileToTmp(params.imageUrl);
          ensureNotCancelled(job.id);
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
          ensureNotCancelled(job.id);

          const { objectPath, url } = await uploadAiVideoViaSignedUrl(tmpOutput);
          ensureNotCancelled(job.id);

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
          clearCancellation(jobQueueIds(job.id));

          try { fs.unlinkSync(tmpOutput); } catch {}
          try { fs.unlinkSync(localImage); } catch {}
        } catch (error: any) {
          await handleWorkerError(job.id, error, "Ukjent feil under videogenerering");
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
          ensureNotCancelled(job.id);
          const localVideo = await downloadFileToTmp(params.videoUrl);
          ensureNotCancelled(job.id);
          const tmpOutput = path.join(os.tmpdir(), `trim-${job.id}.mp4`);

          await enqueueRender(`trim-${job.id}`, () =>
            trimVideo({
              inputPath: localVideo,
              outputPath: tmpOutput,
              startSec: params.startSec,
              endSec: params.endSec,
            })
          );
          ensureNotCancelled(job.id);

          const videoInfo = await getVideoInfo(tmpOutput).catch(() => ({
            duration: params.endSec - params.startSec,
            width: 0,
            height: 0,
          }));

          const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `trimmed-video.mp4`, "studio_trim");
          ensureNotCancelled(job.id);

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
          clearCancellation(jobQueueIds(job.id));

          try { fs.unlinkSync(tmpOutput); } catch {}
          try { fs.unlinkSync(localVideo); } catch {}
        } catch (error: any) {
          await handleWorkerError(job.id, error, "Ukjent feil under klipping");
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
          ensureNotCancelled(job.id);
          const localPaths: string[] = [];
          for (const videoUrl of params.videoUrls) {
            ensureNotCancelled(job.id);
            const localPath = await downloadFileToTmp(videoUrl);
            localPaths.push(localPath);
          }
          ensureNotCancelled(job.id);

          const tmpOutput = path.join(os.tmpdir(), `merge-${job.id}.mp4`);

          await enqueueRender(`merge-${job.id}`, () =>
            mergeVideos({
              inputPaths: localPaths,
              outputPath: tmpOutput,
              transitionType: params.transitionType,
              transitionDurationSec: params.transitionDurationSec,
            })
          );
          ensureNotCancelled(job.id);

          const videoInfo = await getVideoInfo(tmpOutput).catch(() => ({
            duration: 0,
            width: 0,
            height: 0,
          }));

          const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `merged-video.mp4`, "studio_merge");
          ensureNotCancelled(job.id);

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
          clearCancellation(jobQueueIds(job.id));

          try { fs.unlinkSync(tmpOutput); } catch {}
          for (const p of localPaths) {
            try { fs.unlinkSync(p); } catch {}
          }
        } catch (error: any) {
          await handleWorkerError(job.id, error, "Ukjent feil under sammenslåing");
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

  app.post("/api/admin/studio/render-jobs/:id/retry", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const original = await storage.getVideoRenderJob(id);
      if (!original) {
        return res.status(404).json({ error: "Render-jobb ikke funnet" });
      }
      if (original.status !== "failed" && original.status !== "cancelled") {
        return res.status(409).json({
          error: `Kan kun starte feilede eller avbrutte jobber på nytt (status='${original.status}')`,
        });
      }

      const props = (original.props ?? {}) as Record<string, any>;

      const newJob = await storage.createVideoRenderJob({
        templateId: original.templateId,
        format: original.format,
        durationSec: original.durationSec,
        props,
        status: "pending",
        campaignId: original.campaignId,
        outputPath: null,
        outputUrl: null,
        mediaAssetId: null,
        error: null,
      });

      const isStandardTemplate = !!templatePropsSchemas[original.templateId];

      if (isStandardTemplate) {
        void startRenderWorker(
          newJob.id,
          original.templateId,
          original.format,
          original.durationSec,
          props,
          original.campaignId,
        );
      } else if (original.templateId === "ai-generate") {
        const zoomDirection = props.style === "zoom-out" ? "out" : "in";
        (async () => {
          try {
            ensureNotCancelled(newJob.id);
            await markProcessingIfPending(newJob.id);
            const localImage = await downloadFileToTmp(props.imageUrl);
            ensureNotCancelled(newJob.id);
            const tmpOutput = path.join(os.tmpdir(), `generate-${newJob.id}.mp4`);

            await enqueueRender(`generate-${newJob.id}`, () =>
              renderKenBurnsVideo({
                imagePath: localImage,
                outputPath: tmpOutput,
                durationSec: original.durationSec,
                format: original.format,
                headline: props.headline,
                hookText: props.hookText,
                ctaText: props.ctaText,
                zoomDirection,
              }),
            );
            ensureNotCancelled(newJob.id);

            const { objectPath, url } = await uploadAiVideoViaSignedUrl(tmpOutput);
            ensureNotCancelled(newJob.id);

            const dims = FORMAT_DIMENSIONS[original.format];
            const mediaAsset = await storage.createMediaAsset({
              type: "video",
              filename: `ai-video-${original.format.replace(":", "x")}.mp4`,
              originalName: `AI-generert video (${original.format})`,
              mimeType: "video/mp4",
              objectPath,
              url,
              duration: original.durationSec,
              width: dims.width,
              height: dims.height,
              aiGenerated: true,
              tags: `video,ai-generated,${original.format}`,
            });

            await storage.updateVideoRenderJob(newJob.id, {
              status: "completed",
              outputPath: objectPath,
              outputUrl: url,
              mediaAssetId: mediaAsset.id,
            });
            clearCancellation(jobQueueIds(newJob.id));

            try { fs.unlinkSync(tmpOutput); } catch {}
            try { fs.unlinkSync(localImage); } catch {}
          } catch (err) {
            await handleWorkerError(newJob.id, err, "Ukjent feil under videogenerering");
          }
        })();
      } else if (original.templateId === "trim") {
        (async () => {
          try {
            ensureNotCancelled(newJob.id);
            await markProcessingIfPending(newJob.id);
            const localVideo = await downloadFileToTmp(props.videoUrl);
            ensureNotCancelled(newJob.id);
            const tmpOutput = path.join(os.tmpdir(), `trim-${newJob.id}.mp4`);

            await enqueueRender(`trim-${newJob.id}`, () =>
              trimVideo({
                inputPath: localVideo,
                outputPath: tmpOutput,
                startSec: props.startSec,
                endSec: props.endSec,
              }),
            );
            ensureNotCancelled(newJob.id);

            const videoInfo = await getVideoInfo(tmpOutput).catch(() => ({
              duration: props.endSec - props.startSec,
              width: 0,
              height: 0,
            }));

            const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `trimmed-video.mp4`, "studio_trim");
            ensureNotCancelled(newJob.id);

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

            await storage.updateVideoRenderJob(newJob.id, {
              status: "completed",
              outputPath: objectPath,
              outputUrl: url,
              mediaAssetId: mediaAsset.id,
            });
            clearCancellation(jobQueueIds(newJob.id));

            try { fs.unlinkSync(tmpOutput); } catch {}
            try { fs.unlinkSync(localVideo); } catch {}
          } catch (err) {
            await handleWorkerError(newJob.id, err, "Ukjent feil under klipping");
          }
        })();
      } else if (original.templateId === "merge") {
        (async () => {
          try {
            ensureNotCancelled(newJob.id);
            await markProcessingIfPending(newJob.id);
            const localPaths: string[] = [];
            for (const videoUrl of (props.videoUrls as string[])) {
              ensureNotCancelled(newJob.id);
              localPaths.push(await downloadFileToTmp(videoUrl));
            }
            ensureNotCancelled(newJob.id);

            const tmpOutput = path.join(os.tmpdir(), `merge-${newJob.id}.mp4`);

            await enqueueRender(`merge-${newJob.id}`, () =>
              mergeVideos({
                inputPaths: localPaths,
                outputPath: tmpOutput,
                transitionType: props.transitionType,
                transitionDurationSec: props.transitionDurationSec,
              }),
            );
            ensureNotCancelled(newJob.id);

            const videoInfo = await getVideoInfo(tmpOutput).catch(() => ({
              duration: 0,
              width: 0,
              height: 0,
            }));

            const { objectPath, url } = await uploadToObjectStorage(tmpOutput, `merged-video.mp4`, "studio_merge");
            ensureNotCancelled(newJob.id);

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

            await storage.updateVideoRenderJob(newJob.id, {
              status: "completed",
              outputPath: objectPath,
              outputUrl: url,
              mediaAssetId: mediaAsset.id,
            });
            clearCancellation(jobQueueIds(newJob.id));

            try { fs.unlinkSync(tmpOutput); } catch {}
            for (const p of localPaths) {
              try { fs.unlinkSync(p); } catch {}
            }
          } catch (err) {
            await handleWorkerError(newJob.id, err, "Ukjent feil under sammenslåing");
          }
        })();
      } else {
        await storage.updateVideoRenderJob(newJob.id, {
          status: "failed",
          error: `Ukjent mal-ID: ${original.templateId}`,
        });
        return res.status(400).json({ error: `Kan ikke retry mal-ID: ${original.templateId}` });
      }

      res.status(202).json({
        jobId: newJob.id,
        status: "processing",
        message: "Render-jobb startet på nytt",
      });
    } catch (error) {
      console.error("Failed to retry render job:", error);
      res.status(500).json({ error: "Kunne ikke starte render-jobb på nytt" });
    }
  });

  app.post("/api/admin/studio/render-jobs/:id/cancel", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const job = await storage.getVideoRenderJob(id);
      if (!job) {
        return res.status(404).json({ error: "Render-jobb ikke funnet" });
      }
      if (job.status !== "pending" && job.status !== "processing") {
        return res.status(400).json({
          error: `Kan ikke avbryte jobb med status '${job.status}'`,
        });
      }

      const result = cancelRender(jobQueueIds(id));
      const updated = await storage.updateVideoRenderJob(id, {
        status: "cancelled",
        error: "Avbrutt av administrator",
      });

      res.json({
        jobId: id,
        status: "cancelled",
        removedFromQueue: result.removed,
        flaggedActive: result.flagged,
        job: updated,
      });
    } catch (error) {
      console.error("Failed to cancel render job:", error);
      res.status(500).json({ error: "Kunne ikke avbryte render-jobb" });
    }
  });

  app.delete("/api/admin/studio/render-jobs", requireAdmin, async (req, res) => {
    try {
      const querySchema = z.object({
        olderThan: z.string().min(1),
        status: z.string().optional(),
      });
      const params = querySchema.parse(req.query);
      const olderThan = new Date(params.olderThan);
      if (Number.isNaN(olderThan.getTime())) {
        return res.status(400).json({ error: "Ugyldig dato i olderThan" });
      }
      if (params.status === "processing" || params.status === "pending") {
        return res.status(400).json({
          error: "Bulk-cleanup kan ikke målrette aktive jobber",
        });
      }

      const deletedJobs = await storage.bulkDeleteVideoRenderJobs({
        olderThan,
        status: params.status,
      });

      void Promise.all(
        deletedJobs.map((j) => deleteRenderObject(j.outputPath ?? j.outputUrl)),
      );

      res.json({
        deleted: deletedJobs.length,
        ids: deletedJobs.map((j) => j.id),
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig data", details: error.errors });
      }
      console.error("Failed to bulk delete render jobs:", error);
      res.status(500).json({ error: "Kunne ikke slette render-jobber" });
    }
  });

  app.delete("/api/admin/studio/render-jobs/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const job = await storage.getVideoRenderJob(id);
      if (!job) {
        return res.status(404).json({ error: "Render-jobb ikke funnet" });
      }
      if (job.status === "processing") {
        return res.status(409).json({ error: "Avbryt aktiv jobb først" });
      }

      const outputPath = job.outputPath ?? job.outputUrl;
      const ok = await storage.deleteVideoRenderJob(id);
      if (!ok) {
        return res.status(500).json({ error: "Kunne ikke slette render-jobb" });
      }

      void deleteRenderObject(outputPath);

      res.json({ jobId: id, deleted: true });
    } catch (error) {
      console.error("Failed to delete render job:", error);
      res.status(500).json({ error: "Kunne ikke slette render-jobb" });
    }
  });
}
