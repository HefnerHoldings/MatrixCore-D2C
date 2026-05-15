// Task #2296 — DAM upload-pipeline.
//
// Tar et bilde-buffer (eller henter fra signed-upload-URL) og:
//  1. Validerer dimensjoner via Sharp.
//  2. Smart-cropper for square-1080 / og-image basert på fokuspunkt.
//  3. Genererer thumb (320), medium (800), full (1600), square-1080,
//     og-image (1200x630) i WebP.
//  4. Laster opp til Object Storage (public-prefix = ferdig CDN-URL).
//  5. Inserter `assets` + `asset_variants`-rader.
import sharp from "sharp";
import { randomUUID } from "crypto";
import { db } from "../../db";
import { assets, assetVariants, type Asset } from "@shared/schema";
import { logger } from "../../logger";
import { objectStorageClient } from "../../replit_integrations/object_storage/objectStorage";
import { tagAsset } from "./asset-tagger";
import { enqueueAssetTagJob } from "./asset-tag-worker";

const TAG = "DAM/AssetUploader";

const VARIANTS = [
  { label: "thumb", width: 320, height: null as number | null },
  { label: "medium", width: 800, height: null as number | null },
  { label: "full", width: 1600, height: null as number | null },
  { label: "square-1080", width: 1080, height: 1080 },
  { label: "og-image", width: 1200, height: 630 },
];

function getPublicPathPrefix(): string {
  const search = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const first = search.split(",").map((s) => s.trim()).filter(Boolean)[0];
  if (!first) throw new Error("PUBLIC_OBJECT_SEARCH_PATHS ikke satt");
  // f.eks. /replit-objstore-xxx/public — vi vil ha bucket + prefix.
  const parts = first.replace(/^\/+|\/+$/g, "").split("/");
  return parts.join("/"); // bucketName/folder
}

async function uploadBufferToPublic(buffer: Buffer, key: string, contentType: string): Promise<string> {
  const fullPath = `${getPublicPathPrefix()}/${key}`;
  const [bucketName, ...rest] = fullPath.split("/");
  const objectName = rest.join("/");
  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  await file.save(buffer, { contentType, resumable: false });
  // Public-search-paths er tilgjengelig via /public-objects/<filename> via
  // ObjectStorageService. Vi returnerer en URL som peker dit.
  return `/public-objects/${objectName.replace(/^public\//, "")}`;
}

export interface UploadAssetInput {
  tenantId: string;
  brandId?: string | null;
  uploadedBy?: string | null;
  filename?: string;
  buffer: Buffer;
  mimeType?: string;
  focalX?: number; // 0..100
  focalY?: number;
  approvalStatus?: "draft" | "review" | "approved";
}

function isVideo(mimeType: string | undefined): boolean {
  return !!mimeType && mimeType.startsWith("video/");
}

/**
 * Video-asset: laster opp originalen som-er, hopper over Sharp-pipeline
 * (Sharp er bare for bilder). Dimensjoner og thumbnail-generering for
 * video gjøres ikke her — det krever ffmpeg og er en seinere task.
 */
async function uploadVideoAsset(input: UploadAssetInput): Promise<{ asset: Asset; variantUrls: Record<string, string> }> {
  const id = randomUUID();
  const ext = (input.mimeType?.split("/")[1] ?? "mp4").split(";")[0];
  const originalKey = `assets/${input.tenantId}/${id}/original.${ext}`;
  const originalUrl = await uploadBufferToPublic(input.buffer, originalKey, input.mimeType ?? "video/mp4");
  const [row] = await db.insert(assets).values({
    id,
    tenantId: input.tenantId,
    brandId: input.brandId ?? null,
    type: "video",
    status: "ready",
    originalUrl,
    filename: input.filename ?? null,
    mimeType: input.mimeType ?? "video/mp4",
    width: null,
    height: null,
    byteSize: input.buffer.byteLength,
    focalX: input.focalX ?? null,
    focalY: input.focalY ?? null,
    approvalStatus: input.approvalStatus ?? "approved",
    uploadedBy: input.uploadedBy ?? null,
  } as typeof assets.$inferInsert).returning();
  logger.info(TAG, "Video asset uploaded", { id, tenantId: input.tenantId });
  return { asset: row, variantUrls: {} };
}

export async function uploadAsset(input: UploadAssetInput): Promise<{ asset: Asset; variantUrls: Record<string, string> }> {
  if (isVideo(input.mimeType)) return uploadVideoAsset(input);
  const id = randomUUID();
  const meta = await sharp(input.buffer).metadata();
  if (!meta.width || !meta.height) throw new Error("Kan ikke lese bildedimensjoner");

  const variantUrls: Record<string, string> = {};
  const variantRecords: Array<{ label: string; format: string; url: string; width: number; height: number; byteSize: number }> = [];

  // Last opp originalen.
  const origExt = (input.mimeType?.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
  const originalKey = `assets/${input.tenantId}/${id}/original.${origExt}`;
  const originalUrl = await uploadBufferToPublic(input.buffer, originalKey, input.mimeType ?? "application/octet-stream");

  for (const v of VARIANTS) {
    let pipeline = sharp(input.buffer).rotate();
    if (v.height) {
      // Smart-crop med fokuspunkt: bruk attention-strategy hvis ikke focal satt.
      const position = (input.focalX != null && input.focalY != null)
        ? sharp.gravity[focalToGravity(input.focalX, input.focalY)]
        : sharp.strategy.attention;
      pipeline = pipeline.resize({ width: v.width, height: v.height, fit: "cover", position });
    } else {
      pipeline = pipeline.resize({ width: v.width, withoutEnlargement: true });
    }
    const out = await pipeline.webp({ quality: 82, effort: 4 }).toBuffer({ resolveWithObject: true });
    const key = `assets/${input.tenantId}/${id}/${v.label}.webp`;
    const url = await uploadBufferToPublic(out.data, key, "image/webp");
    variantUrls[v.label] = url;
    variantRecords.push({
      label: v.label, format: "webp", url, width: out.info.width, height: out.info.height, byteSize: out.info.size,
    });
  }

  const [row] = await db.insert(assets).values({
    id,
    tenantId: input.tenantId,
    brandId: input.brandId ?? null,
    type: "image",
    status: "ready",
    originalUrl,
    filename: input.filename ?? null,
    mimeType: input.mimeType ?? "image/jpeg",
    width: meta.width,
    height: meta.height,
    byteSize: input.buffer.byteLength,
    focalX: input.focalX ?? null,
    focalY: input.focalY ?? null,
    approvalStatus: input.approvalStatus ?? "approved",
    uploadedBy: input.uploadedBy ?? null,
  } as typeof assets.$inferInsert).returning();

  for (const v of variantRecords) {
    await db.insert(assetVariants).values({
      assetId: id, label: v.label, format: v.format, url: v.url, width: v.width, height: v.height, byteSize: v.byteSize,
    });
  }

  logger.info(TAG, "Asset uploaded", { id, tenantId: input.tenantId, variants: variantRecords.length });

  // Task #2439 — Kø en tag-job (worker plukker den opp og kjører via
  // pluggbar adapter). Behold også best-effort inline-tagging som
  // fallback i utviklingsmiljø der workeren ikke er aktivert ennå.
  void enqueueAssetTagJob({ assetId: id, tenantId: input.tenantId, brandId: input.brandId ?? null }).catch((err) => {
    logger.warn(TAG, "Kunne ikke kø AI-tag-job", { assetId: id, err: String(err instanceof Error ? err.message : err).slice(0, 200) });
  });
  void tagAsset({ assetId: id, imageUrl: originalUrl, locale: "nb" }).catch((err) => {
    logger.warn(TAG, "Auto AI-tagging feilet", { assetId: id, err: String(err instanceof Error ? err.message : err).slice(0, 200) });
  });

  return { asset: row, variantUrls };
}

function focalToGravity(x: number, y: number): "northwest" | "north" | "northeast" | "west" | "centre" | "east" | "southwest" | "south" | "southeast" {
  const xz = x < 33 ? 0 : x > 66 ? 2 : 1;
  const yz = y < 33 ? 0 : y > 66 ? 2 : 1;
  const grid: ("northwest" | "north" | "northeast" | "west" | "centre" | "east" | "southwest" | "south" | "southeast")[][] = [
    ["northwest", "north", "northeast"],
    ["west", "centre", "east"],
    ["southwest", "south", "southeast"],
  ];
  return grid[yz][xz];
}
