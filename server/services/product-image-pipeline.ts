// Task #1884 — Sharp-pipeline for produktbilder.
//
// Tar et råbuffer, validerer dimensjoner, stripper EXIF (men beholder
// orientering via `.rotate()`), og produserer 6 varianter:
//   thumb  ( 320 px bred) i WebP og AVIF
//   medium ( 800 px bred) i WebP og AVIF
//   full   (1600 px bred) i WebP og AVIF
//
// Variantene lastes opp til Object Storage med deterministiske keys
// (`products/{productId}/{imageId}-{size}.{format}`) og en `srcset`-
// klar metadata-blokk lagres i `product_images.variants` (jsonb).

import sharp from "sharp";
import { randomUUID } from "crypto";
import { logger } from "../logger";
import {
  ObjectStorageService,
  objectStorageClient,
} from "../replit_integrations/object_storage/objectStorage";
import type { ProductImageVariantSet } from "@shared/schema";
import {
  assertSafeUrl,
  safeFetchBuffer,
  UnsafeUrlError,
  type SafeUrlOptions,
} from "./safe-url-fetch";

const TAG = "ProductImagePipeline";

// 4096×4096 er sweet-spot: store nok for full-bleed PDP, lite nok til
// at re-encode med Sharp ikke blokkerer event-loopen lenge.
export const MAX_DIMENSION = 4096;

// 25 MB er en romslig øvre grense for inputs — varianter blir ~10× mindre.
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;

export const VARIANT_SIZES = [
  { name: "thumb" as const, width: 320 },
  { name: "medium" as const, width: 800 },
  { name: "full" as const, width: 1600 },
];
export type VariantSize = (typeof VARIANT_SIZES)[number]["name"];

export class InvalidImageError extends Error {
  constructor(message: string, public statusCode = 422) {
    super(message);
    this.name = "InvalidImageError";
  }
}

export interface ProcessedImageVariant {
  size: VariantSize;
  format: "webp" | "avif";
  width: number;
  height: number;
  buffer: Buffer;
}

export interface ProcessedImage {
  variants: ProcessedImageVariant[];
  original: { width: number; height: number; bytes: number };
}

/**
 * Kjører Sharp-pipelinen på et råbuffer. Kaster `InvalidImageError`
 * hvis bildet er for stort eller ikke kan dekodes.
 */
export async function processProductImage(buffer: Buffer): Promise<ProcessedImage> {
  if (buffer.byteLength > MAX_INPUT_BYTES) {
    throw new InvalidImageError(
      `Bildefilen er for stor (${buffer.byteLength} bytes > ${MAX_INPUT_BYTES})`,
    );
  }
  // `failOn: 'error'` så vi ikke aksepterer korrupte buffere.
  const base = sharp(buffer, { failOn: "error" }).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) {
    throw new InvalidImageError("Kan ikke lese bildedimensjoner");
  }
  if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new InvalidImageError(
      `Bildet er ${width}×${height} — maks tillatt er ${MAX_DIMENSION}×${MAX_DIMENSION}`,
    );
  }

  const variants: ProcessedImageVariant[] = [];
  for (const { name, width: targetWidth } of VARIANT_SIZES) {
    // Hvis originalen er smalere, encode kun til original bredde for
    // at vi ikke lager varianter som skalerer opp og blir uskarpe.
    const w = Math.min(targetWidth, width);
    // .withMetadata({ exif: {} }) stripper EXIF men beholder ICC-profil
    // og orientering (som .rotate() allerede har bakt inn).
    const pipeline = sharp(buffer, { failOn: "error" })
      .rotate()
      .resize({ width: w, withoutEnlargement: true })
      .withMetadata({ exif: {} });

    const webpBuf = await pipeline.clone().webp({ quality: 82, effort: 4 }).toBuffer({ resolveWithObject: true });
    variants.push({ size: name, format: "webp", width: webpBuf.info.width, height: webpBuf.info.height, buffer: webpBuf.data });

    // AVIF: høyere effort = bedre kompresjon, men mer CPU. 4 er en
    // brukbar balanse for admin-uploads (vi blokkerer bare den ene
    // requesten, ikke event-loopen i lang tid).
    const avifBuf = await pipeline.clone().avif({ quality: 55, effort: 4 }).toBuffer({ resolveWithObject: true });
    variants.push({ size: name, format: "avif", width: avifBuf.info.width, height: avifBuf.info.height, buffer: avifBuf.data });
  }

  return {
    variants,
    original: { width, height, bytes: buffer.byteLength },
  };
}

/**
 * Laster opp prosesserte varianter til Object Storage og returnerer
 * en `ProductImageVariantSet` klar til lagring i `product_images.variants`.
 *
 * Keys: `products/{productId}/{imageId}-{size}.{format}` — under
 * `PRIVATE_OBJECT_DIR` så de fungerer med eksisterende `/objects/`-
 * proxy-rute (samme ACL-modell som `getObjectEntityUploadURL`).
 */
export async function uploadVariantSet(opts: {
  productId: string;
  imageId: string;
  processed: ProcessedImage;
}): Promise<ProductImageVariantSet> {
  const { productId, imageId, processed } = opts;
  const svc = new ObjectStorageService();
  const baseDir = svc.getPrivateObjectDir().replace(/\/+$/, "");
  // baseDir ser ut som `/replit-objstore-<bucket>/.private`. Vi vil bruke
  // hele prefixen som key-prefix for å treffe samme bucket/dir som upload.
  const parts = baseDir.replace(/^\//, "").split("/");
  const bucketName = parts[0];
  const dirPrefix = parts.slice(1).join("/");
  const bucket = objectStorageClient.bucket(bucketName);

  const set: ProductImageVariantSet = { original: processed.original };
  for (const v of processed.variants) {
    const key = `${dirPrefix}/products/${productId}/${imageId}-${v.size}.${v.format}`;
    const file = bucket.file(key);
    await file.save(v.buffer, {
      contentType: v.format === "webp" ? "image/webp" : "image/avif",
      resumable: false,
      metadata: { cacheControl: "public, max-age=31536000, immutable" },
    });
    // Public-path mapping: `/objects/<rest>` der `<rest>` er det som
    // ligger i `getObjectEntityFile`. Den koblingen splitter på `/` og
    // fjerner første komponent. Så vår normaliserte URL er:
    //   `/objects/products/<productId>/<imageId>-<size>.<format>`
    const publicPath = `/objects/products/${productId}/${imageId}-${v.size}.${v.format}`;

    const slot = (set[v.size] ??= { width: v.width, height: v.height });
    slot.width = v.width;
    slot.height = v.height;
    if (v.format === "webp") slot.webp = publicPath;
    else slot.avif = publicPath;
  }
  return set;
}

// Kjente bilde-CDN-er som er trygge å fetche fra ved URL-import.
// Listen er bevisst kort — admin må be om utvidelse for nye CDN-er.
const DEFAULT_IMAGE_HOST_ALLOWLIST = [
  ".woocommerce.com",
  ".wp.com",
  ".cloudfront.net",
  ".cloudinary.com",
  ".shopify.com",
  ".shopifycdn.com",
  ".unsplash.com",
  ".images.unsplash.com",
  ".pexels.com",
  ".pixabay.com",
  ".googleusercontent.com",
  ".storage.googleapis.com",
];

/**
 * Henter et bilde fra en ekstern URL med SSRF-guard og hard maks-størrelse.
 * Brukes av URL-import-flyten i admin (ikke for vanlig upload via
 * presigned URL — der er bufferen allerede i hånda vår).
 */
export async function fetchExternalImage(
  rawUrl: string,
  opts: SafeUrlOptions & { allowAnyHost?: boolean } = {},
): Promise<{ buffer: Buffer; contentType: string }> {
  const allowInsecure =
    opts.allowInsecure ?? process.env.WOO_ALLOW_INSECURE_URL === "true";
  const allowHostSuffixes = opts.allowAnyHost
    ? []
    : opts.allowHostSuffixes ?? DEFAULT_IMAGE_HOST_ALLOWLIST;
  try {
    const r = await safeFetchBuffer(rawUrl, {
      allowInsecure,
      allowHostSuffixes,
      maxBytes: MAX_INPUT_BYTES,
      timeoutMs: 20_000,
    });
    if (!/^image\//.test(r.contentType) && !/octet-stream/.test(r.contentType)) {
      throw new InvalidImageError(`Forventet bilde, fikk ${r.contentType}`);
    }
    return { buffer: r.buffer, contentType: r.contentType };
  } catch (e) {
    if (e instanceof UnsafeUrlError) {
      logger.warn(TAG, "Avviste usikker URL", { url: rawUrl, reason: e.message });
      throw new InvalidImageError(`Usikker URL: ${e.message}`, 400);
    }
    throw e;
  }
}

/**
 * Bekvemmelighets-funksjon: assert + process + upload i ett kall.
 * Returnerer ferdig variant-set som kan lagres på `product_images.variants`.
 */
export async function processAndUploadProductImage(opts: {
  buffer: Buffer;
  productId: string;
}): Promise<{ imageId: string; variants: ProductImageVariantSet; primaryUrl: string }> {
  const imageId = randomUUID();
  const processed = await processProductImage(opts.buffer);
  const variants = await uploadVariantSet({
    productId: opts.productId,
    imageId,
    processed,
  });
  // Primær-URL = medium WebP (god balanse for admin-thumbs og fall-back
  // i klienter uten srcset-støtte).
  const primaryUrl =
    variants.medium?.webp ??
    variants.full?.webp ??
    variants.thumb?.webp ??
    "";
  return { imageId, variants, primaryUrl };
}

// Re-eksport for bekvemmelighet i routene.
export { assertSafeUrl };
