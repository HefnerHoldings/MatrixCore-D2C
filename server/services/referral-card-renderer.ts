// Task #787 — Server-side renderer for verve-bilde-kort.
//
// Genererer et personlig delbart PNG-kort som viser kundens fornavn,
// verve-koden, brand-logo, valgfritt header-bilde og verdi-løftet til
// vennen. SVG bygges i kode og `sharp` konverterer til PNG. Mal-konfig
// (logo, header-bilde, farger, brand-tekst) leses per front fra
// `front_conversion_config` (kind = "referral_card").
//
// To-lags caching:
//   1. In-memory LRU (rask hit på samme prosess; trygg fordi PNG er
//      deterministisk per (etag-input)).
//   2. Object-storage med nøkkel `referral_card_<CODE>_<version>.png`
//      (deles på tvers av prosesser, overlever restart). Versjons-
//      suffikset er kort hash av template — gjør at nye templates får
//      ny fil og ingen kunde ser stale PNG. Best-effort: feil her
//      logges men feiler ikke render-kallet.

import crypto from "crypto";
import sharp from "sharp";
import { Readable } from "stream";
import {
  ObjectStorageService,
  objectStorageClient,
} from "../replit_integrations/object_storage/objectStorage";
import { logger } from "../logger";

export interface ReferralCardTemplate {
  headerColor: string;
  bodyColor: string;
  textColor: string;
  accentColor: string;
  logoUrl: string | null;
  headerImageUrl: string | null;
  brandName: string;
  rewardText: string;
}

export const DEFAULT_TEMPLATE: ReferralCardTemplate = {
  headerColor: "#1c4f3a",
  bodyColor: "#fafaf8",
  textColor: "#0f172a",
  accentColor: "#c89a3a",
  logoUrl: null,
  headerImageUrl: null,
  brandName: "MatrixCORE",
  rewardText: "100 kr til deg + 100 kr til vennen din",
};

export interface RenderInput {
  code: string;
  firstName: string | null;
  template?: Partial<ReferralCardTemplate>;
  /** Brukes som ekstra cache-busting input — typisk template.updatedAt
   *  fra DB. Gjør at admin-endring av mal invaliderer cachen for alle
   *  koder uten manuell purge. */
  templateVersion?: string | number | null;
}

export interface RenderedCard {
  png: Buffer;
  etag: string;
  contentType: "image/png";
}

const MEM_CACHE = new Map<string, RenderedCard>();
const MAX_CACHE = 200;

const IMAGE_CACHE = new Map<string, { dataUrl: string | null; expiresAt: number }>();
const IMAGE_CACHE_TTL_MS = 10 * 60 * 1000;
const IMAGE_FETCH_TIMEOUT_MS = 4000;
const IMAGE_MAX_BYTES = 512 * 1024;

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function mergeTemplate(t?: Partial<ReferralCardTemplate>): ReferralCardTemplate {
  return { ...DEFAULT_TEMPLATE, ...(t ?? {}) };
}

async function fetchImageAsDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (!/^https?:\/\//.test(url)) return null;
  const cached = IMAGE_CACHE.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.dataUrl;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), IMAGE_FETCH_TIMEOUT_MS);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = (res.headers.get("content-type") ?? "image/png").split(";")[0].trim();
    if (!/^image\//.test(ct)) throw new Error(`bad content-type: ${ct}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > IMAGE_MAX_BYTES) throw new Error(`image too large: ${buf.length}`);
    const dataUrl = `data:${ct};base64,${buf.toString("base64")}`;
    IMAGE_CACHE.set(url, { dataUrl, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS });
    return dataUrl;
  } catch (err) {
    logger.warn("ReferralCardRenderer", "image fetch failed", { url, error: String(err) });
    IMAGE_CACHE.set(url, { dataUrl: null, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS });
    return null;
  }
}

interface ResolvedAssets {
  logoDataUrl: string | null;
  headerImageDataUrl: string | null;
}

export function buildSvg(input: RenderInput, assets: ResolvedAssets = { logoDataUrl: null, headerImageDataUrl: null }): string {
  const tpl = mergeTemplate(input.template);
  const code = input.code.toUpperCase().trim();
  const greeting = input.firstName?.trim()
    ? `${input.firstName.trim()} har en gave til deg`
    : "Du har en gave fra en venn";
  const subline = `Bruk koden under når du handler hos ${tpl.brandName}`;

  const headerImage = assets.headerImageDataUrl
    ? `<image href="${assets.headerImageDataUrl}" x="0" y="0" width="1200" height="284" preserveAspectRatio="xMidYMid slice"/>
       <rect x="0" y="0" width="1200" height="284" fill="${tpl.headerColor}" opacity="0.55"/>`
    : "";

  const logo = assets.logoDataUrl
    ? `<image href="${assets.logoDataUrl}" x="60" y="50" width="120" height="60" preserveAspectRatio="xMidYMid meet"/>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${tpl.headerColor}"/>
      <stop offset="0.45" stop-color="${tpl.headerColor}"/>
      <stop offset="0.45" stop-color="${tpl.bodyColor}"/>
      <stop offset="1" stop-color="${tpl.bodyColor}"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  ${headerImage}
  ${logo}
  <text x="${assets.logoDataUrl ? 200 : 60}" y="100" font-family="Helvetica,Arial,sans-serif" font-size="32" fill="#f8fafc" font-weight="600">${escapeXml(tpl.brandName)}</text>
  <text x="60" y="180" font-family="Helvetica,Arial,sans-serif" font-size="56" fill="#f8fafc" font-weight="700">${escapeXml(greeting)}</text>
  <text x="60" y="230" font-family="Helvetica,Arial,sans-serif" font-size="26" fill="#e2e8f0">${escapeXml(tpl.rewardText)}</text>

  <rect x="60" y="320" width="1080" height="180" rx="18" fill="#ffffff" stroke="${tpl.accentColor}" stroke-width="3"/>
  <text x="600" y="375" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="22" fill="${tpl.textColor}" opacity="0.7">DIN VERVE-KODE</text>
  <text x="600" y="450" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="72" fill="${tpl.textColor}" font-weight="800" letter-spacing="8">${escapeXml(code)}</text>

  <text x="600" y="555" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="22" fill="${tpl.textColor}" opacity="0.75">${escapeXml(subline)}</text>
  <text x="600" y="595" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="16" fill="${tpl.textColor}" opacity="0.55">Bruk koden i kassen — kreditten kommer på plass automatisk.</text>
</svg>`;
}

export function computeEtag(svg: string, version?: string | number | null): string {
  const h = crypto.createHash("sha256");
  h.update(svg);
  if (version != null) h.update(`|v=${String(version)}`);
  return `"${h.digest("hex").slice(0, 32)}"`;
}

function shortVersionTag(version: string | number | null | undefined): string {
  const v = version == null ? "default" : String(version);
  return crypto.createHash("sha256").update(v).digest("hex").slice(0, 8);
}

function objectStoragePathFor(code: string, version: string | number | null | undefined): string | null {
  const safeCode = code.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (!safeCode) return null;
  return `referral_card_${safeCode}_${shortVersionTag(version)}.png`;
}

async function readFromObjectStorage(filePath: string): Promise<Buffer | null> {
  try {
    const svc = new ObjectStorageService();
    const file = await svc.searchPublicObject(filePath);
    if (!file) return null;
    return await new Promise<Buffer | null>((resolve) => {
      const chunks: Buffer[] = [];
      file.createReadStream()
        .on("data", (c: Buffer) => chunks.push(c))
        .on("end", () => resolve(Buffer.concat(chunks)))
        .on("error", () => resolve(null));
    });
  } catch (err) {
    logger.warn("ReferralCardRenderer", "object-storage read failed", { error: String(err), filePath });
    return null;
  }
}

async function writeToObjectStorage(filePath: string, png: Buffer): Promise<void> {
  try {
    const searchPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS?.split(",").map(s => s.trim()).filter(Boolean) ?? [];
    if (searchPaths.length === 0) return;
    const fullPath = `${searchPaths[0]}/${filePath}`;
    const m = fullPath.match(/^\/?([^/]+)\/(.+)$/);
    if (!m) return;
    const [, bucketName, objectName] = m;
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    await new Promise<void>((resolve, reject) => {
      Readable.from(png)
        .pipe(file.createWriteStream({
          metadata: { contentType: "image/png", cacheControl: "public, max-age=86400" },
          resumable: false,
        }))
        .on("finish", () => resolve())
        .on("error", reject);
    });
  } catch (err) {
    logger.warn("ReferralCardRenderer", "object-storage write failed", { error: String(err), filePath });
  }
}

export async function renderReferralCard(input: RenderInput): Promise<RenderedCard> {
  const tpl = mergeTemplate(input.template);
  const [logoDataUrl, headerImageDataUrl] = await Promise.all([
    fetchImageAsDataUrl(tpl.logoUrl),
    fetchImageAsDataUrl(tpl.headerImageUrl),
  ]);
  const svg = buildSvg(input, { logoDataUrl, headerImageDataUrl });
  const etag = computeEtag(svg, input.templateVersion);
  const cached = MEM_CACHE.get(etag);
  if (cached) return cached;

  const objPath = objectStoragePathFor(input.code, input.templateVersion ?? etag);
  if (objPath && process.env.PUBLIC_OBJECT_SEARCH_PATHS) {
    const fromObj = await readFromObjectStorage(objPath);
    if (fromObj && fromObj.length > 0) {
      const out: RenderedCard = { png: fromObj, etag, contentType: "image/png" };
      addToMemoryCache(etag, out);
      return out;
    }
  }

  const png = await sharp(Buffer.from(svg, "utf8")).png({ compressionLevel: 9 }).toBuffer();
  const out: RenderedCard = { png, etag, contentType: "image/png" };
  addToMemoryCache(etag, out);

  if (objPath && process.env.PUBLIC_OBJECT_SEARCH_PATHS) {
    void writeToObjectStorage(objPath, png);
  }
  return out;
}

function addToMemoryCache(key: string, value: RenderedCard): void {
  if (MEM_CACHE.size >= MAX_CACHE) {
    const firstKey = MEM_CACHE.keys().next().value;
    if (firstKey) MEM_CACHE.delete(firstKey);
  }
  MEM_CACHE.set(key, value);
}

export function _resetReferralCardCacheForTests(): void {
  MEM_CACHE.clear();
  IMAGE_CACHE.clear();
}
