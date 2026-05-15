// Task #2296 — Feed-generator (Google Shopping XML + Meta Catalog CSV).
//
// `buildFeed()` finner alle produkter på tenant/brand med riktig status,
// kjører channel-mapper for hver, og emitter XML/CSV. Resultatet caches
// (in-memory + DB-felt `cached_output_path`-stub) — produksjon ville
// skrevet til Object Storage.
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import {
  products,
  productImages,
  productFeeds,
  productAssets,
  assetVariants,
  brands,
  type ProductFeed,
} from "@shared/schema";
import { resolveProductForChannel, getChannelRules } from "../pim/channel-mapper";
import { logger } from "../../logger";
import crypto from "crypto";

const TAG = "PIM/FeedGenerator";

const CHANNEL_KEY_FOR_FORMAT: Record<string, string> = {
  google_shopping_xml: "google_shopping",
  meta_catalog_csv: "meta_catalog",
};

export interface BuildFeedResult {
  body: string;
  contentType: string;
  itemCount: number;
  byteSize: number;
}

async function listProductsForFeed(feed: ProductFeed): Promise<Array<typeof products.$inferSelect>> {
  // `filter_status` styrer hvilken master-status (eller `status='active'`) som
  // tas med. "published" = bare PIM-publiserte; "active" = legacy products.status.
  const filter = feed.filterStatus ?? "published";
  const statusCond = filter === "active"
    ? eq(products.status, "active")
    : eq(products.masterStatus, filter);
  if (feed.brandId) {
    return db.select().from(products).where(and(
      eq(products.tenantId, feed.tenantId),
      eq(products.brandId, feed.brandId),
      statusCond,
    ));
  }
  return db.select().from(products).where(and(
    eq(products.tenantId, feed.tenantId),
    statusCond,
  ));
}

async function primaryImageUrl(productId: string): Promise<string | null> {
  // Foretrekk DAM-asset (full-variant) hvis koblet; fall tilbake på legacy productImages.
  const dam = await db.select({
    url: assetVariants.url,
  }).from(productAssets)
    .innerJoin(assetVariants, and(eq(assetVariants.assetId, productAssets.assetId), eq(assetVariants.label, "full")))
    .where(eq(productAssets.productId, productId))
    .limit(1);
  if (dam[0]) return dam[0].url;
  const legacy = await db.select({ url: productImages.url }).from(productImages)
    .where(and(eq(productImages.productId, productId), isNull(productImages.deletedAt)))
    .limit(1);
  return legacy[0]?.url ?? null;
}

async function brandName(brandId: string | null): Promise<string> {
  if (!brandId) return "MatrixCORE";
  const [b] = await db.select({ name: brands.name }).from(brands).where(eq(brands.id, brandId)).limit(1);
  return b?.name ?? "MatrixCORE";
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
}

function escapeCsv(s: string): string {
  if (s.includes(",") || s.includes("\"") || s.includes("\n")) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function priceFormat(ore: number | null, currency: string): string {
  if (ore == null) return "";
  return `${(ore / 100).toFixed(2)} ${currency}`;
}

export async function buildFeed(feed: ProductFeed): Promise<BuildFeedResult> {
  const channelKey = CHANNEL_KEY_FOR_FORMAT[feed.format] ?? feed.format;
  const rules = await getChannelRules({ tenantId: feed.tenantId, channelKey });
  const productList = await listProductsForFeed(feed);
  const publicBase = process.env.STOREFRONT_PUBLIC_URL ?? "https://storefront.matrixcore.app";

  const items: Array<Record<string, string>> = [];
  let totalMissing = 0;

  for (const p of productList) {
    const computed: Record<string, string> = {
      product_url: `${publicBase}/produkt/${p.slug}`,
      primary_image_url: (await primaryImageUrl(p.id)) ?? "",
      availability: "in stock",
      price: priceFormat(p.basePriceOre ?? null, p.currency ?? feed.currency),
      brand_name: await brandName(p.brandId ?? null),
    };
    // Per-produkt regel-oppslag: hvis produktet har en kategori med
    // kategorispesifikk mapping (`channel_field_mappings.category != '*'`),
    // overstyrer den tenant-default-rules som ble lastet over.
    const productCategory = (p as { category?: string | null }).category ?? null;
    const productRules = productCategory
      ? await getChannelRules({ tenantId: feed.tenantId, channelKey, category: productCategory })
      : rules;
    const resolved = await resolveProductForChannel({
      productId: p.id,
      channelKey,
      locale: feed.locale,
      computed,
      rules: productRules,
    });
    if (resolved.missingRequired.length > 0) {
      totalMissing++;
      logger.warn(TAG, "produkt mangler required-felt — hopper over", {
        productId: p.id, channel: channelKey, missing: resolved.missingRequired,
      });
      continue;
    }
    items.push(resolved.values);
  }

  if (feed.format === "google_shopping_xml") {
    const lines: string[] = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
    lines.push("<channel>");
    lines.push(`<title>${escapeXml(feed.name)}</title>`);
    lines.push(`<link>${escapeXml(publicBase)}</link>`);
    lines.push(`<description>MatrixCORE feed</description>`);
    for (const item of items) {
      lines.push("<item>");
      for (const [k, v] of Object.entries(item)) {
        lines.push(`<g:${k}>${escapeXml(v)}</g:${k}>`);
      }
      lines.push("</item>");
    }
    lines.push("</channel></rss>");
    const body = lines.join("\n");
    return { body, contentType: "application/xml; charset=utf-8", itemCount: items.length, byteSize: Buffer.byteLength(body, "utf8") };
  }

  if (feed.format === "meta_catalog_csv") {
    const headers = items.length > 0
      ? Object.keys(items[0])
      : ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand"];
    const lines: string[] = [headers.join(",")];
    for (const item of items) {
      lines.push(headers.map((h) => escapeCsv(item[h] ?? "")).join(","));
    }
    const body = lines.join("\n");
    return { body, contentType: "text/csv; charset=utf-8", itemCount: items.length, byteSize: Buffer.byteLength(body, "utf8") };
  }

  throw new Error(`Ukjent feed-format: ${feed.format}`);
}

export async function buildAndPersistFeed(feedId: string): Promise<BuildFeedResult & { feed: ProductFeed }> {
  const [feed] = await db.select().from(productFeeds).where(eq(productFeeds.id, feedId)).limit(1);
  if (!feed) throw new Error("Feed not found");
  try {
    const result = await buildFeed(feed);
    await db.update(productFeeds).set({
      lastBuiltAt: new Date(),
      lastBuiltSize: result.byteSize,
      lastBuiltItemCount: result.itemCount,
      lastError: null,
      updatedAt: new Date(),
    }).where(eq(productFeeds.id, feedId));
    return { ...result, feed };
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).slice(0, 500);
    await db.update(productFeeds).set({ lastError: msg, updatedAt: new Date() }).where(eq(productFeeds.id, feedId));
    throw err;
  }
}

export function generateSigningSecret(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function signFeedRequest(secret: string, slug: string, dateIso: string): string {
  return crypto.createHmac("sha256", secret).update(`${slug}.${dateIso}`).digest("hex").slice(0, 32);
}

/** Sjekker `?sig=<hex>&d=<ISO-date>` mot HMAC og at d er innen 7 døgn. */
export function verifyFeedRequest(secret: string, slug: string, sig: string | undefined, d: string | undefined): boolean {
  if (!sig || !d) return false;
  const expected = signFeedRequest(secret, slug, d);
  // timingSafeEqual krever lik buffer-lengde — uten guard kaster den og blir 500.
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length) return false;
  try {
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;
  } catch {
    return false;
  }
  const stamp = Date.parse(d);
  if (!Number.isFinite(stamp)) return false;
  const ageDays = (Date.now() - stamp) / (1000 * 60 * 60 * 24);
  return ageDays >= -1 && ageDays <= 7;
}
