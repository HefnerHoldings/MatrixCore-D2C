import { and, eq, gte, lt, sql } from "drizzle-orm";
import crypto from "crypto";
import { db } from "../db";
import { tryOnSessions } from "@shared/schema";
import { logger } from "../logger";
import { ensureTryOnSessionsTable } from "./try-on-ensure";

const TAG = "TryOn";

export const TRY_ON_MAX_BYTES = 5 * 1024 * 1024;
export const TRY_ON_MIN_DIMENSION = 64;
export const TRY_ON_RATE_LIMIT_PER_HOUR = 3;
export const TRY_ON_TTL_HOURS = 24;
export const TRY_ON_SIGNED_URL_TTL_SEC = 15 * 60;

export type TryOnFailureCode =
  | "rate_limited"
  | "image_too_large"
  | "image_invalid"
  | "consent_required"
  | "internal_error";

export class TryOnError extends Error {
  constructor(public code: TryOnFailureCode, message: string) {
    super(message);
    this.name = "TryOnError";
  }
}

export interface CreateTryOnInput {
  frontId: string;
  customerId: string | null;
  productId: string;
  colorHex: string;
  imageBase64: string;
  imageMime: "image/png" | "image/jpeg";
  ip: string | null;
  consent: boolean;
}

export interface TryOnSessionView {
  id: string;
  productId: string;
  colorHex: string;
  status: "pending" | "ready" | "failed";
  inputImageUrl: string | null;
  outputImageUrl: string | null;
  errorMessage: string | null;
  expiresAt: string;
}

async function getHourlyCount(frontId: string, ipHash: string): Promise<number> {
  const cutoff = new Date(Date.now() - 60 * 60 * 1000);
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tryOnSessions)
    .where(and(
      eq(tryOnSessions.frontId, frontId),
      eq(tryOnSessions.ipHash, ipHash),
      gte(tryOnSessions.createdAt, cutoff),
    ));
  return Number(rows[0]?.count ?? 0);
}

export function hashIp(ip: string | null): string | null {
  if (!ip) return null;
  return crypto.createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

interface ImageDimensions { width: number; height: number }

function readPngDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 24) return null;
  if (buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function readJpegDimensions(buf: Buffer): ImageDimensions | null {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    i += 2;
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    const segLen = buf.readUInt16BE(i);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = buf.readUInt16BE(i + 3);
      const width = buf.readUInt16BE(i + 5);
      return { width, height };
    }
    i += segLen;
  }
  return null;
}

function validateImage(buffer: Buffer, mime: string): void {
  if (buffer.byteLength > TRY_ON_MAX_BYTES) {
    throw new TryOnError("image_too_large", `Bildet er for stort (maks ${TRY_ON_MAX_BYTES} bytes).`);
  }
  if (buffer.byteLength < 16) {
    throw new TryOnError("image_invalid", "Bildet er for lite til å være gyldig.");
  }
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mime === "image/png" && !isPng) {
    throw new TryOnError("image_invalid", "Filen er ikke et gyldig PNG-bilde.");
  }
  if (mime === "image/jpeg" && !isJpeg) {
    throw new TryOnError("image_invalid", "Filen er ikke et gyldig JPEG-bilde.");
  }
  if (!isPng && !isJpeg) {
    throw new TryOnError("image_invalid", "Kun PNG og JPEG er støttet.");
  }
  // Dimensjonssjekk: et reelt portrettbilde må være over en minste
  // bredde/høyde. Hindrer at 1×1-piksler eller "tomme" bilder kommer
  // gjennom og bruker OpenAI-kreditt på meningsløst innhold.
  const dims = isPng ? readPngDimensions(buffer) : readJpegDimensions(buffer);
  if (!dims) {
    throw new TryOnError("image_invalid", "Klarte ikke å lese bilde-dimensjoner.");
  }
  if (dims.width < TRY_ON_MIN_DIMENSION || dims.height < TRY_ON_MIN_DIMENSION) {
    throw new TryOnError(
      "image_invalid",
      `Bildet må være minst ${TRY_ON_MIN_DIMENSION}×${TRY_ON_MIN_DIMENSION} piksler.`,
    );
  }
}

function getPrivateStorageConfig(): { bucketName: string; prefix: string } {
  const dir = process.env.PRIVATE_OBJECT_DIR || "";
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR ikke satt");
  const trimmed = dir.replace(/^\//, "").replace(/\/$/, "");
  const parts = trimmed.split("/");
  return { bucketName: parts[0], prefix: parts.slice(1).join("/") };
}

async function uploadPrivate(buffer: Buffer, key: string, contentType: string): Promise<string> {
  const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
  const { bucketName, prefix } = getPrivateStorageConfig();
  const objectName = prefix ? `${prefix}/${key}` : key;
  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  await file.save(buffer, { contentType, metadata: { cacheControl: "private, max-age=0" } });
  return objectName;
}

async function deletePrivate(objectName: string): Promise<void> {
  try {
    const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
    const { bucketName } = getPrivateStorageConfig();
    await objectStorageClient.bucket(bucketName).file(objectName).delete({ ignoreNotFound: true });
  } catch (err) {
    logger.warn(TAG, "deletePrivate failed", { objectName, err: String(err) });
  }
}

async function signPrivateGetUrl(objectName: string): Promise<string> {
  const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
  const { bucketName } = getPrivateStorageConfig();
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  const [url] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + TRY_ON_SIGNED_URL_TTL_SEC * 1000,
  });
  return url;
}

async function generateRecoloredImage(
  inputBuffer: Buffer,
  colorHex: string,
  inputMime: "image/png" | "image/jpeg" = "image/png",
): Promise<Buffer> {
  const { OpenAI, toFile } = await import("openai");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const ext = inputMime === "image/jpeg" ? "jpg" : "png";
  const file = await toFile(inputBuffer, `input.${ext}`, { type: inputMime });

  const prompt = [
    "Edit this photo of a person to show what their skin would look like with a Ditt Produkt self-tan product applied.",
    `Target shade: ${colorHex} — a warm bronze tone in this exact hex.`,
    "Apply the new skin tone evenly to face, neck, and any visible skin while preserving identity, hair, eyes, lighting and background.",
    "Photorealistic, no text overlays, no watermarks, do not alter facial features.",
  ].join(" ");

  const result = await openai.images.edit({
    model: "gpt-image-1",
    image: file,
    prompt,
    size: "1024x1024",
  });
  const b64 = result.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returnerte intet bilde");
  return Buffer.from(b64, "base64");
}

export interface TryOnDeps {
  generate?: (input: Buffer, colorHex: string) => Promise<Buffer>;
  uploadInput?: (buffer: Buffer, key: string, mime: string) => Promise<string>;
  uploadOutput?: (buffer: Buffer, key: string) => Promise<string>;
  signUrl?: (key: string) => Promise<string>;
  now?: () => Date;
}

export async function createTryOnSession(
  input: CreateTryOnInput,
  deps: TryOnDeps = {},
): Promise<TryOnSessionView> {
  if (input.consent !== true) {
    throw new TryOnError("consent_required", "GDPR-samtykke kreves før generering.");
  }

  await ensureTryOnSessionsTable();

  const ipHash = hashIp(input.ip);

  if (ipHash) {
    const recent = await getHourlyCount(input.frontId, ipHash);
    if (recent >= TRY_ON_RATE_LIMIT_PER_HOUR) {
      throw new TryOnError(
        "rate_limited",
        `Maks ${TRY_ON_RATE_LIMIT_PER_HOUR} forsøk per time per IP.`,
      );
    }
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(input.imageBase64, "base64");
  } catch {
    throw new TryOnError("image_invalid", "Bildet kunne ikke dekodes.");
  }
  validateImage(buffer, input.imageMime);

  const now = deps.now ? deps.now() : new Date();
  const expiresAt = new Date(now.getTime() + TRY_ON_TTL_HOURS * 60 * 60 * 1000);
  const id = crypto.randomUUID();
  const ext = input.imageMime === "image/png" ? "png" : "jpg";
  const inputKey = `try-on/in/${id}.${ext}`;

  const uploadFn = deps.uploadInput ?? ((buf, key, mime) => uploadPrivate(buf, key, mime));
  const storedInputKey = await uploadFn(buffer, inputKey, input.imageMime);

  await db.insert(tryOnSessions).values({
    id,
    frontId: input.frontId,
    customerId: input.customerId,
    productId: input.productId,
    inputImageKey: storedInputKey,
    colorHex: input.colorHex,
    status: "pending",
    ipHash,
    expiresAt,
  });

  void runGeneration(id, buffer, input.colorHex, input.imageMime, deps).catch((err) => {
    logger.error(TAG, "generation failed (fire-and-forget)", { id, err: String(err) });
  });

  return {
    id,
    productId: input.productId,
    colorHex: input.colorHex,
    status: "pending",
    inputImageUrl: null,
    outputImageUrl: null,
    errorMessage: null,
    expiresAt: expiresAt.toISOString(),
  };
}

async function runGeneration(
  id: string,
  inputBuffer: Buffer,
  colorHex: string,
  inputMime: "image/png" | "image/jpeg",
  deps: TryOnDeps,
): Promise<void> {
  const generateFn = deps.generate ?? ((buf, hex) => generateRecoloredImage(buf, hex, inputMime));
  const uploadFn = deps.uploadOutput ?? ((buf, key) => uploadPrivate(buf, key, "image/png"));
  try {
    const outputBuffer = await generateFn(inputBuffer, colorHex);
    const outKey = `try-on/out/${id}.png`;
    const storedOutKey = await uploadFn(outputBuffer, outKey);
    await db
      .update(tryOnSessions)
      .set({ status: "ready", outputImageKey: storedOutKey })
      .where(eq(tryOnSessions.id, id));
  } catch (err) {
    logger.error(TAG, "generation failed", { id, err: String(err) });
    await db
      .update(tryOnSessions)
      .set({ status: "failed", errorMessage: String(err).slice(0, 500) })
      .where(eq(tryOnSessions.id, id));
  }
}

export async function getTryOnSessionView(
  id: string,
  frontId: string,
  deps: TryOnDeps = {},
): Promise<TryOnSessionView | null> {
  await ensureTryOnSessionsTable();
  const [row] = await db
    .select()
    .from(tryOnSessions)
    .where(and(eq(tryOnSessions.id, id), eq(tryOnSessions.frontId, frontId)))
    .limit(1);
  if (!row) return null;
  const now = deps.now ? deps.now() : new Date();
  if (row.expiresAt && row.expiresAt.getTime() < now.getTime()) {
    return null;
  }
  const signFn = deps.signUrl ?? signPrivateGetUrl;
  const inputUrl = row.inputImageKey ? await signFn(row.inputImageKey).catch(() => null) : null;
  const outputUrl = row.outputImageKey ? await signFn(row.outputImageKey).catch(() => null) : null;
  return {
    id: row.id,
    productId: row.productId,
    colorHex: row.colorHex,
    status: (row.status as "pending" | "ready" | "failed"),
    inputImageUrl: inputUrl,
    outputImageUrl: outputUrl,
    errorMessage: row.errorMessage,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export interface CleanupResult {
  scanned: number;
  deleted: number;
}

export async function cleanupExpiredTryOnSessions(deps: TryOnDeps = {}): Promise<CleanupResult> {
  await ensureTryOnSessionsTable();
  const now = deps.now ? deps.now() : new Date();
  const expired = await db
    .select()
    .from(tryOnSessions)
    .where(lt(tryOnSessions.expiresAt, now))
    .limit(500);
  let deleted = 0;
  for (const row of expired) {
    try {
      if (row.inputImageKey) await deletePrivate(row.inputImageKey);
      if (row.outputImageKey) await deletePrivate(row.outputImageKey);
      await db.delete(tryOnSessions).where(eq(tryOnSessions.id, row.id));
      deleted++;
    } catch (err) {
      logger.warn(TAG, "cleanup row failed", { id: row.id, err: String(err) });
    }
  }
  if (expired.length > 0) {
    logger.info(TAG, "cleanup ran", { scanned: expired.length, deleted });
  }
  return { scanned: expired.length, deleted };
}

export const __test = { validateImage, hashIp, getHourlyCount };
