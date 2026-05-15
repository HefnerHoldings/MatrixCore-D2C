// Task #2296 — DAM background-removal.
//
// Bruker remove.bg-API-en hvis `REMOVE_BG_API_KEY` er satt; ellers
// returnerer { ok: false, reason: "not_configured" } slik at UI kan
// vise en tydelig melding. Bg-removal krever en ML-tjeneste — Sharp
// alene kan ikke gjøre fotorealistisk fjerning, og vi vil ikke late
// som om vi gjør det.
//
// Output skrives som ny `asset_variants`-rad med label="bg-removed"
// (PNG med alpha-kanal). Original-asset blir ikke endret.
import { randomUUID } from "crypto";
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { assets, assetVariants } from "@shared/schema";
import { logger } from "../../logger";
import { objectStorageClient } from "../../replit_integrations/object_storage/objectStorage";

const TAG = "DAM/BgRemover";

function getPublicPathPrefix(): string {
  const search = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const first = search.split(",").map((s) => s.trim()).filter(Boolean)[0];
  if (!first) throw new Error("PUBLIC_OBJECT_SEARCH_PATHS ikke satt");
  return first.replace(/^\/+|\/+$/g, "");
}

async function uploadBufferToPublic(buffer: Buffer, key: string, contentType: string): Promise<string> {
  const fullPath = `${getPublicPathPrefix()}/${key}`;
  const [bucketName, ...rest] = fullPath.split("/");
  const objectName = rest.join("/");
  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  await file.save(buffer, { contentType, resumable: false });
  return `/public-objects/${objectName.replace(/^public\//, "")}`;
}

export interface RemoveBackgroundResult {
  ok: boolean;
  reason?: "not_configured" | "asset_not_image" | "api_error" | "already_exists";
  variantUrl?: string;
}

export async function removeAssetBackground(args: { assetId: string }): Promise<RemoveBackgroundResult> {
  const apiKey = process.env.REMOVE_BG_API_KEY;
  const [asset] = await db.select().from(assets).where(eq(assets.id, args.assetId)).limit(1);
  if (!asset) return { ok: false, reason: "asset_not_image" };
  if (asset.type !== "image") return { ok: false, reason: "asset_not_image" };

  // Idempotent: hvis en bg-removed-variant allerede finnes, returner den.
  const [existing] = await db.select().from(assetVariants)
    .where(and(eq(assetVariants.assetId, args.assetId), eq(assetVariants.label, "bg-removed")))
    .limit(1);
  if (existing) return { ok: true, variantUrl: existing.url, reason: "already_exists" };

  if (!apiKey) {
    logger.info(TAG, "REMOVE_BG_API_KEY mangler — bg-fjerning ikke konfigurert");
    return { ok: false, reason: "not_configured" };
  }

  try {
    // Hent bilde-buffer fra original-URL (lokal /public-objects-rute).
    const sourceUrl = asset.originalUrl?.startsWith("http")
      ? asset.originalUrl
      : `${process.env.STOREFRONT_PUBLIC_URL ?? "http://localhost:5000"}${asset.originalUrl ?? ""}`;
    const fd = new FormData();
    fd.append("image_url", sourceUrl);
    fd.append("size", "auto");
    fd.append("format", "png");
    const resp = await fetch("https://api.remove.bg/v1.0/removebg", {
      method: "POST",
      headers: { "X-Api-Key": apiKey },
      body: fd,
    });
    if (!resp.ok) {
      logger.warn(TAG, "remove.bg returnerte feil", { status: resp.status });
      return { ok: false, reason: "api_error" };
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    const key = `assets/${asset.tenantId}/${asset.id}/bg-removed.png`;
    const url = await uploadBufferToPublic(buf, key, "image/png");
    await db.insert(assetVariants).values({
      id: randomUUID(),
      assetId: args.assetId,
      label: "bg-removed",
      format: "png",
      url,
      width: asset.width ?? null,
      height: asset.height ?? null,
      byteSize: buf.byteLength,
    } as typeof assetVariants.$inferInsert);
    logger.info(TAG, "Bg-removed variant created", { assetId: args.assetId });
    return { ok: true, variantUrl: url };
  } catch (err) {
    logger.warn(TAG, "removeAssetBackground feilet", { err: String(err instanceof Error ? err.message : err).slice(0, 200) });
    return { ok: false, reason: "api_error" };
  }
}
