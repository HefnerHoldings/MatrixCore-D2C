import crypto from "crypto";
import path from "path";
import fs from "fs";
import os from "os";
import { generateAdAngles, generateAdCopy } from "../anthropic/ad-generation";
import { generateAdImage, exportAllFormats, fetchImageBuffer, saveToStorage } from "./ads-creative-service";
import { buildUtmUrl, generateUtmContent } from "./ads-service";
import { renderKenBurnsVideo } from "../video/renderer";
import { enqueueRender } from "../video/render-queue";
import { uploadBufferToStorage } from "../creative-studio";
import { storage } from "../storage";
import type { InsertCampaignPack } from "@shared/schema";

export interface PackBrief {
  productFocus: string;
  targetAudience: string;
  campaignGoal: string;
  seasonOrSituation: string;
  platforms: string[];
}

export interface PackAngle {
  type: string;
  hook: string;
  recommendedPlatform: string;
  recommendedCTA: string;
}

export interface PackPlatformCopy {
  platform: string;
  headline: string;
  primaryText: string;
  description: string;
  callToAction: string;
  utmUrl: string;
  trackingPixelUrl: string;
}

export interface PackImageExport {
  format: string;
  imageUrl: string;
  width: number;
  height: number;
}

export interface PackVideo {
  format: string;
  videoUrl: string;
  width: number;
  height: number;
  durationSec: number;
}

export interface CampaignPackData {
  id: string;
  brief: PackBrief;
  status: "pending" | "generating_angles" | "generating_copy" | "generating_image" | "exporting_formats" | "generating_videos" | "completed" | "failed";
  progress: number;
  statusMessage: string;
  angles: PackAngle[];
  platformCopy: PackPlatformCopy[];
  mainImageUrl: string | null;
  imageExports: PackImageExport[];
  videos: PackVideo[];
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

const PLATFORM_MAP: Record<string, string> = {
  vg: "vg_native",
  facebook: "facebook",
  instagram: "instagram",
  google: "google_display",
  tiktok: "tiktok",
};

const IMAGE_FORMATS: Array<{ name: string; width: number; height: number }> = [
  { name: "meta-feed-1x1", width: 1080, height: 1080 },
  { name: "stories-9x16", width: 1080, height: 1920 },
  { name: "horizontal-16x9", width: 1920, height: 1080 },
  { name: "vg-native-1200x627", width: 1200, height: 627 },
  { name: "google-display-1200x628", width: 1200, height: 628 },
];

async function updatePack(jobId: string, updates: Partial<InsertCampaignPack>) {
  await storage.updateCampaignPack(jobId, updates);
}

export async function getPack(jobId: string): Promise<CampaignPackData | undefined> {
  const row = await storage.getCampaignPack(jobId);
  if (!row) return undefined;
  return {
    id: row.id,
    brief: row.brief as PackBrief,
    status: row.status as CampaignPackData["status"],
    progress: row.progress,
    statusMessage: row.statusMessage,
    angles: (row.angles as PackAngle[]) || [],
    platformCopy: (row.platformCopy as PackPlatformCopy[]) || [],
    mainImageUrl: row.mainImageUrl,
    imageExports: (row.imageExports as PackImageExport[]) || [],
    videos: (row.videos as PackVideo[]) || [],
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

export async function generateCampaignPack(brief: PackBrief): Promise<string> {
  const jobId = crypto.randomBytes(12).toString("hex");
  await storage.createCampaignPack({
    id: jobId,
    brief,
    status: "pending",
    progress: 0,
    statusMessage: "Starter pakkegenerering...",
    angles: [],
    platformCopy: [],
    mainImageUrl: null,
    imageExports: [],
    videos: [],
    error: null,
    completedAt: null,
  });

  runPackGeneration(jobId, brief).catch(async (err) => {
    console.error(`[CampaignPack] Job ${jobId} failed:`, err);
    await updatePack(jobId, {
      status: "failed",
      error: err.message || "Ukjent feil under pakkegenerering",
    });
  });

  return jobId;
}

async function runPackGeneration(jobId: string, brief: PackBrief) {
  const campaignSlug = brief.campaignGoal.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").slice(0, 30);

  await updatePack(jobId, { status: "generating_angles", progress: 5, statusMessage: "Genererer AI-vinklinger..." });

  const rawAngles = await generateAdAngles({
    productContext: brief.productFocus,
    targetAudience: brief.targetAudience,
    campaignGoal: brief.campaignGoal,
    seasonOrSituation: brief.seasonOrSituation || undefined,
  });

  const angles: PackAngle[] = rawAngles.slice(0, 3).map((a) => ({
    type: a.type,
    hook: a.hook,
    recommendedPlatform: a.recommendedPlatform,
    recommendedCTA: a.recommendedCTA,
  }));

  await updatePack(jobId, { angles, progress: 15, statusMessage: `${angles.length} vinklinger generert. Genererer kopitekst...` });

  await updatePack(jobId, { status: "generating_copy", progress: 20 });

  const platforms = brief.platforms.length > 0 ? brief.platforms : ["facebook", "vg", "google", "tiktok"];
  const allCopy: PackPlatformCopy[] = [];
  const bestAngle = angles[0];

  for (let i = 0; i < platforms.length; i++) {
    const platform = platforms[i];
    const apiPlatform = PLATFORM_MAP[platform] || "facebook";
    const progressPct = 20 + Math.round((i / platforms.length) * 25);
    await updatePack(jobId, { progress: progressPct, statusMessage: `Genererer kopi for ${platform}...` });

    try {
      const variants = await generateAdCopy({
        campaignObjective: brief.campaignGoal,
        platform: apiPlatform,
        copyFramework: "benefit_focused",
        numVariants: 1,
        targetAudience: brief.targetAudience,
        angleContext: `Vinklingstype: ${bestAngle.type}\nHook: ${bestAngle.hook}\nAnbefalt CTA: ${bestAngle.recommendedCTA}`,
      });

      const v = variants[0];
      if (v) {
        const utmContent = generateUtmContent(crypto.randomBytes(4).toString("hex"));
        const utmUrl = buildUtmUrl("https://betakaroten.plus", platform, "", utmContent, campaignSlug);
        const trackingPixelUrl = `/api/pixel/${utmContent}.gif`;

        allCopy.push({
          platform,
          headline: v.headline || "",
          primaryText: v.primaryText || "",
          description: v.description || "",
          callToAction: v.callToAction || bestAngle.recommendedCTA || "SHOP_NOW",
          utmUrl,
          trackingPixelUrl,
        });
      }
    } catch (err) {
      console.error(`[CampaignPack] Copy generation failed for ${platform}:`, err);
    }
  }

  for (let angleIdx = 1; angleIdx < angles.length; angleIdx++) {
    const angle = angles[angleIdx];
    for (const platform of platforms) {
      const apiPlatform = PLATFORM_MAP[platform] || "facebook";
      try {
        const variants = await generateAdCopy({
          campaignObjective: brief.campaignGoal,
          platform: apiPlatform,
          copyFramework: "benefit_focused",
          numVariants: 1,
          targetAudience: brief.targetAudience,
          angleContext: `Vinklingstype: ${angle.type}\nHook: ${angle.hook}\nAnbefalt CTA: ${angle.recommendedCTA}`,
        });
        const v = variants[0];
        if (v) {
          const utmContent = generateUtmContent(crypto.randomBytes(4).toString("hex"));
          const utmUrl = buildUtmUrl("https://betakaroten.plus", platform, "", utmContent, campaignSlug);
          const trackingPixelUrl = `/api/pixel/${utmContent}.gif`;
          allCopy.push({
            platform,
            headline: v.headline || "",
            primaryText: v.primaryText || "",
            description: v.description || "",
            callToAction: v.callToAction || angle.recommendedCTA || "SHOP_NOW",
            utmUrl,
            trackingPixelUrl,
          });
        }
      } catch (err) {
        console.error(`[CampaignPack] Copy generation failed for angle ${angleIdx} ${platform}:`, err);
      }
    }
  }

  await updatePack(jobId, { platformCopy: allCopy, progress: 45, statusMessage: `${allCopy.length} tekstvarianter generert. Genererer hovedbilde...` });

  await updatePack(jobId, { status: "generating_image", progress: 50 });

  let mainImageBuffer: Buffer | null = null;
  let mainImageUrl: string | null = null;

  try {
    const imgResult = await generateAdImage({
      imageStyle: "product",
      imageFormat: "square",
      hook: bestAngle.hook,
      angleType: bestAngle.type,
      campaignGoal: brief.campaignGoal,
    });
    mainImageUrl = imgResult.imageUrl;
    mainImageBuffer = await fetchImageBuffer(mainImageUrl, { protocol: "https", get: () => "localhost" });
  } catch (err) {
    console.error("[CampaignPack] Main image generation failed:", err);
  }

  await updatePack(jobId, { mainImageUrl, progress: 60, statusMessage: "Eksporterer bildeformater..." });

  await updatePack(jobId, { status: "exporting_formats", progress: 65 });

  const imageExports: PackImageExport[] = [];
  if (mainImageBuffer) {
    try {
      const formats = await exportAllFormats(mainImageBuffer);
      for (const fmt of formats) {
        const spec = IMAGE_FORMATS.find((f) => f.name === fmt.format);
        imageExports.push({
          format: fmt.format,
          imageUrl: fmt.imageUrl,
          width: spec?.width || 0,
          height: spec?.height || 0,
        });
      }
    } catch (err) {
      console.error("[CampaignPack] Format export failed:", err);
    }
  }

  await updatePack(jobId, { imageExports, progress: 75, statusMessage: `${imageExports.length} bildeformater eksportert. Genererer videoer...` });

  await updatePack(jobId, { status: "generating_videos", progress: 78 });

  const videos: PackVideo[] = [];
  if (mainImageBuffer) {
    const videoFormats = [
      { format: "9:16", width: 1080, height: 1920, label: "Stories/TikTok" },
      { format: "1:1", width: 1080, height: 1080, label: "Feed" },
    ];

    for (const vf of videoFormats) {
      try {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pack-video-"));
        const imgPath = path.join(tmpDir, "main.png");
        fs.writeFileSync(imgPath, mainImageBuffer);
        const outputPath = path.join(tmpDir, `pack-${vf.format.replace(":", "x")}.mp4`);

        await enqueueRender(`pack-${jobId}-${vf.format}`, () =>
          renderKenBurnsVideo({
            imagePath: imgPath,
            outputPath,
            durationSec: 15,
            format: vf.format,
            headline: allCopy[0]?.headline || "",
            hookText: bestAngle.hook,
            ctaText: allCopy[0]?.callToAction || "Bestill nå",
            zoomDirection: "in",
          })
        );

        const videoBuffer = fs.readFileSync(outputPath);
        const filename = `pack-video-${vf.format.replace(":", "x")}-${Date.now()}.mp4`;
        const videoUrl = await uploadBufferToStorage(videoBuffer, filename, "video/mp4", "campaign-packs");

        if (videoUrl) {
          videos.push({
            format: vf.format,
            videoUrl,
            width: vf.width,
            height: vf.height,
            durationSec: 15,
          });
        }

        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
      } catch (err) {
        console.error(`[CampaignPack] Video generation failed for ${vf.format}:`, err);
      }
    }
  }

  await updatePack(jobId, {
    videos,
    status: "completed",
    progress: 100,
    statusMessage: "Kampanjepakke er klar!",
    completedAt: new Date(),
  });

  console.log(`[CampaignPack] Job ${jobId} completed: ${angles.length} angles, ${allCopy.length} copy variants, ${imageExports.length} image formats, ${videos.length} videos`);
}

async function downloadAssetBuffer(url: string): Promise<Buffer | null> {
  try {
    if (url.startsWith("/public/")) {
      const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
      const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
      const firstPath = publicPaths.split(",")[0]?.trim();
      if (!firstPath) return null;
      const parts = firstPath.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const prefix = parts.slice(1).join("/");
      const objectName = `${prefix}/${url.replace("/public/", "")}`;
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);
      const [data] = await file.download();
      return Buffer.from(data);
    }
    if (url.startsWith("http")) {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) return null;
      return Buffer.from(await response.arrayBuffer());
    }
  } catch (err) {
    console.warn("[CampaignPack] Failed to download asset:", url, err);
  }
  return null;
}

export async function generatePackZip(pack: CampaignPackData): Promise<Buffer> {
  const archiver = (await import("archiver")).default;

  return new Promise(async (resolve, reject) => {
    const chunks: Buffer[] = [];
    const archive = archiver("zip", { zlib: { level: 6 } });

    archive.on("data", (chunk: Buffer) => chunks.push(chunk));
    archive.on("end", () => resolve(Buffer.concat(chunks)));
    archive.on("error", reject);

    let copySheet = `KAMPANJEPAKKE — ${pack.brief.campaignGoal}\n`;
    copySheet += `${"=".repeat(60)}\n\n`;
    copySheet += `Produktfokus: ${pack.brief.productFocus}\n`;
    copySheet += `Målgruppe: ${pack.brief.targetAudience}\n`;
    copySheet += `Sesong/Situasjon: ${pack.brief.seasonOrSituation || "Generell"}\n`;
    copySheet += `Generert: ${pack.createdAt}\n\n`;

    copySheet += `VINKLINGER\n${"-".repeat(40)}\n`;
    for (const angle of pack.angles) {
      copySheet += `\n[${angle.type}]\n`;
      copySheet += `Hook: ${angle.hook}\n`;
      copySheet += `Anbefalt plattform: ${angle.recommendedPlatform}\n`;
      copySheet += `CTA: ${angle.recommendedCTA}\n`;
    }

    copySheet += `\n\nKOPITEKST PER PLATTFORM\n${"-".repeat(40)}\n`;

    const platformGroups = new Map<string, PackPlatformCopy[]>();
    for (const pc of pack.platformCopy) {
      const arr = platformGroups.get(pc.platform) || [];
      arr.push(pc);
      platformGroups.set(pc.platform, arr);
    }

    for (const [platform, copies] of platformGroups) {
      copySheet += `\n--- ${platform.toUpperCase()} ---\n`;
      for (let i = 0; i < copies.length; i++) {
        const c = copies[i];
        copySheet += `\nVariant ${i + 1}:\n`;
        copySheet += `  Overskrift: ${c.headline}\n`;
        copySheet += `  Tekst: ${c.primaryText}\n`;
        copySheet += `  Beskrivelse: ${c.description}\n`;
        copySheet += `  CTA: ${c.callToAction}\n`;
        copySheet += `  UTM-lenke: ${c.utmUrl}\n`;
        copySheet += `  Tracking-piksel: ${c.trackingPixelUrl}\n`;
      }
    }

    archive.append(copySheet, { name: "copy-sheet.txt" });

    const imageMap: Record<string, string[]> = {
      facebook: ["meta-feed-1x1"],
      instagram: ["meta-feed-1x1", "stories-9x16"],
      vg: ["vg-native-1200x627"],
      google: ["google-display-1200x628"],
      tiktok: ["stories-9x16"],
    };

    for (const [platform, formats] of Object.entries(imageMap)) {
      for (const fmt of formats) {
        const exp = pack.imageExports.find((e) => e.format === fmt);
        if (exp) {
          const buffer = await downloadAssetBuffer(exp.imageUrl);
          if (buffer) {
            archive.append(buffer, { name: `${platform}/${fmt}.png` });
          }
        }
      }
    }

    for (const video of pack.videos) {
      const folder = video.format === "9:16" ? "tiktok" : "facebook";
      const buffer = await downloadAssetBuffer(video.videoUrl);
      if (buffer) {
        archive.append(buffer, { name: `${folder}/video-${video.format.replace(":", "x")}.mp4` });
      }
    }

    archive.finalize();
  });
}
