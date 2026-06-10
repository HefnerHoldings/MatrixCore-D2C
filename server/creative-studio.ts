import sharp, { type Blend } from "sharp";
import OpenAI from "openai";
import { objectStorageClient } from "./replit_integrations/object_storage/objectStorage";
import { PLATFORM_FORMATS, type PlatformFormat } from "@shared/schema";
import crypto from "crypto";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || "missing",
});

function getBucketAndPrefix(): { bucketName: string; prefix: string } | null {
  const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const firstPath = publicPaths.split(",")[0]?.trim();
  if (!firstPath) return null;
  const parts = firstPath.replace(/^\//, "").split("/");
  const bucketName = parts[0];
  const prefix = parts.slice(1).join("/");
  return { bucketName, prefix };
}

export async function uploadBufferToStorage(
  buffer: Buffer,
  filename: string,
  contentType: string,
  subfolder: string = "creative-studio"
): Promise<string | null> {
  const loc = getBucketAndPrefix();
  if (!loc) {
    console.error("[CreativeStudio] PUBLIC_OBJECT_SEARCH_PATHS not configured");
    return null;
  }

  const objectName = `${loc.prefix}/${subfolder}/${filename}`;
  const bucket = objectStorageClient.bucket(loc.bucketName);
  const file = bucket.file(objectName);

  await file.save(buffer, {
    contentType,
    metadata: { cacheControl: "public, max-age=31536000" },
  });

  return `/public/${subfolder}/${filename}`;
}

export function getDimensionsForFormat(format: PlatformFormat): { width: number; height: number } {
  const spec = PLATFORM_FORMATS[format];
  return { width: spec.width, height: spec.height };
}

export async function removeBackground(imageBuffer: Buffer): Promise<Buffer> {
  const image = sharp(imageBuffer);
  const metadata = await image.metadata();

  const { data, info } = await image
    .raw()
    .toBuffer({ resolveWithObject: true });

  const channels = info.channels;
  const pixels = new Uint8Array(data);
  const output = Buffer.alloc(info.width * info.height * 4);

  for (let i = 0; i < info.width * info.height; i++) {
    const srcIdx = i * channels;
    const dstIdx = i * 4;

    const r = pixels[srcIdx];
    const g = pixels[srcIdx + 1];
    const b = pixels[srcIdx + 2];

    const isNearWhite = r > 230 && g > 230 && b > 230;
    const isNearGrey = Math.abs(r - g) < 15 && Math.abs(g - b) < 15 && r > 180;

    if (isNearWhite || isNearGrey) {
      output[dstIdx] = r;
      output[dstIdx + 1] = g;
      output[dstIdx + 2] = b;
      output[dstIdx + 3] = 0;
    } else {
      output[dstIdx] = r;
      output[dstIdx + 1] = g;
      output[dstIdx + 2] = b;
      output[dstIdx + 3] = channels >= 4 ? pixels[srcIdx + 3] : 255;
    }
  }

  return sharp(output, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

export async function generateScene(
  sceneDescription: string,
  format: PlatformFormat,
  negativePrompt?: string
): Promise<Buffer> {
  const dims = getDimensionsForFormat(format);

  const size = getOpenAISize(format);

  const prompt = `Create a photorealistic background scene for product photography. ${sceneDescription}. 
The scene should be clean and have a natural area where a product can be placed. 
Do NOT include any products, bottles, boxes, or packaging in the scene.
${negativePrompt ? `Avoid: ${negativePrompt}` : ""}
Style: high-end commercial photography, studio quality lighting.`;

  const response = await openai.images.generate({
    model: "gpt-image-1",
    prompt,
    n: 1,
    size,
    quality: "high",
  });

  const imageData = response.data?.[0];
  if (!imageData?.b64_json) {
    throw new Error("No image data returned from OpenAI");
  }

  const rawBuffer = Buffer.from(imageData.b64_json, "base64");

  const resizedBuffer = await sharp(rawBuffer)
    .resize(dims.width, dims.height, { fit: "cover" })
    .png()
    .toBuffer();

  return resizedBuffer;
}

export async function compositeProductImage(
  sceneBuffer: Buffer,
  productImageBuffer: Buffer,
  position: { x: number; y: number } = { x: 0.5, y: 0.6 },
  scale: number = 0.35
): Promise<Buffer> {
  const sceneMeta = await sharp(sceneBuffer).metadata();
  const sceneWidth = sceneMeta.width || 1080;
  const sceneHeight = sceneMeta.height || 1080;

  const productTargetHeight = Math.round(sceneHeight * scale);
  const productResized = await sharp(productImageBuffer)
    .resize({ height: productTargetHeight, fit: "inside" })
    .png()
    .toBuffer();

  const productMeta = await sharp(productResized).metadata();
  const productWidth = productMeta.width || 200;
  const productHeight = productMeta.height || productTargetHeight;

  const left = Math.round(sceneWidth * position.x - productWidth / 2);
  const top = Math.round(sceneHeight * position.y - productHeight / 2);

  const shadowOffset = Math.round(productHeight * 0.03);
  const shadowBlur = Math.round(productHeight * 0.08);

  const shadowLayer = await sharp(productResized)
    .modulate({ brightness: 0 })
    .blur(Math.max(shadowBlur, 1))
    .ensureAlpha(0.3)
    .toBuffer();

  const result = await sharp(sceneBuffer)
    .composite([
      {
        input: shadowLayer,
        left: Math.max(0, left + shadowOffset),
        top: Math.max(0, top + shadowOffset),
        blend: "multiply" satisfies Blend,
      },
      {
        input: productResized,
        left: Math.max(0, left),
        top: Math.max(0, top),
        blend: "over" satisfies Blend,
      },
    ])
    .png()
    .toBuffer();

  return result;
}

const OPENAI_SIZE_MAP: Record<string, "1024x1024" | "1536x1024" | "1024x1536"> = {
  meta_feed: "1024x1024",
  vg_native: "1536x1024",
  stories: "1024x1536",
};

function getOpenAISize(format: PlatformFormat): "1024x1024" | "1536x1024" | "1024x1536" {
  return OPENAI_SIZE_MAP[format] || "1024x1024";
}

export async function harmonizeComposite(
  compositeBuffer: Buffer,
  format: PlatformFormat,
  prompt?: string
): Promise<Buffer> {
  const dims = getDimensionsForFormat(format);
  const size = getOpenAISize(format);

  const harmonizePrompt = prompt || 
    "Harmonize the lighting, color temperature, and shadows of this composite image so the product looks naturally placed in the scene. Match the ambient light direction and color cast. Add subtle reflections and contact shadows. Keep the product's exact appearance, logos, and text completely unchanged.";

  const pngBuffer = await sharp(compositeBuffer)
    .resize(dims.width, dims.height, { fit: "cover" })
    .png()
    .toBuffer();

  const file = new File([pngBuffer], "composite.png", { type: "image/png" });

  const response = await openai.images.edit({
    model: "gpt-image-1",
    image: file,
    prompt: harmonizePrompt,
    size,
    input_fidelity: "high",
  });

  const imageData = response.data?.[0];
  if (!imageData?.b64_json) {
    throw new Error("No harmonized image data returned from OpenAI");
  }

  const harmonizedBuffer = Buffer.from(imageData.b64_json, "base64");

  const finalBuffer = await sharp(harmonizedBuffer)
    .resize(dims.width, dims.height, { fit: "cover" })
    .png()
    .toBuffer();

  return finalBuffer;
}

export interface ProduceImageOptions {
  sceneDescription: string;
  format: PlatformFormat;
  productImageBuffer: Buffer;
  position?: { x: number; y: number };
  scale?: number;
  negativePrompt?: string;
  harmonizationPrompt?: string;
  skipHarmonization?: boolean;
  projectId?: string;
}

export interface ProduceImageResult {
  sceneUrl: string | null;
  compositeUrl: string | null;
  finalUrl: string | null;
  finalBuffer: Buffer;
  dimensions: { width: number; height: number };
}

export async function produceImage(
  options: ProduceImageOptions
): Promise<ProduceImageResult> {
  const {
    sceneDescription,
    format,
    productImageBuffer,
    position = { x: 0.5, y: 0.6 },
    scale = 0.35,
    negativePrompt,
    harmonizationPrompt,
    skipHarmonization = false,
  } = options;

  const timestamp = Date.now();
  const hash = crypto.randomBytes(4).toString("hex");
  const dims = getDimensionsForFormat(format);

  console.log(`[CreativeStudio] Step 1: Generating scene (${format} ${dims.width}x${dims.height})`);
  const sceneBuffer = await generateScene(sceneDescription, format, negativePrompt);
  const sceneFilename = `scene-${timestamp}-${hash}.png`;
  const sceneUrl = await uploadBufferToStorage(sceneBuffer, sceneFilename, "image/png");

  console.log("[CreativeStudio] Step 2: Compositing product over scene");
  const compositeBuffer = await compositeProductImage(
    sceneBuffer,
    productImageBuffer,
    position,
    scale
  );
  const compositeFilename = `composite-${timestamp}-${hash}.png`;
  const compositeUrl = await uploadBufferToStorage(compositeBuffer, compositeFilename, "image/png");

  let finalBuffer: Buffer;
  let finalUrl: string | null;

  if (skipHarmonization) {
    finalBuffer = compositeBuffer;
    finalUrl = compositeUrl;
    console.log("[CreativeStudio] Skipping harmonization (as requested)");
  } else {
    console.log("[CreativeStudio] Step 3: AI harmonization");
    finalBuffer = await harmonizeComposite(compositeBuffer, format, harmonizationPrompt);
    const finalFilename = `final-${timestamp}-${hash}.png`;
    finalUrl = await uploadBufferToStorage(finalBuffer, finalFilename, "image/png");
  }

  console.log("[CreativeStudio] Pipeline complete");

  return {
    sceneUrl,
    compositeUrl,
    finalUrl,
    finalBuffer,
    dimensions: dims,
  };
}

export async function downloadImageBuffer(url: string): Promise<Buffer> {
  if (url.startsWith("/public/") || url.startsWith("/objects/")) {
    const loc = getBucketAndPrefix();
    if (!loc) throw new Error("Object storage not configured");

    let objectName: string;
    if (url.startsWith("/public/")) {
      objectName = `${loc.prefix}/${url.replace("/public/", "")}`;
    } else {
      throw new Error("Cannot download from /objects/ path directly");
    }

    const bucket = objectStorageClient.bucket(loc.bucketName);
    const file = bucket.file(objectName);
    const [data] = await file.download();
    return Buffer.from(data);
  }

  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download image: ${response.status}`);
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
