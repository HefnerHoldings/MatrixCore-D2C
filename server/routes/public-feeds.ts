// Task #2296 — Public feed-endepunkt: /feeds/:tenantSlug/:feedSlug.{xml|csv}.
//
// Verifiserer HMAC-signatur (sig=&d=) før build. Resultatet caches i 10 min
// via in-memory Map så høy-frekvens-poll fra Google Merchant Center ikke
// hamrer DB-en.
import type { Express, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { productFeeds, tenants } from "@shared/schema";
import { buildFeed, verifyFeedRequest } from "../services/feed-generator";
import { logger } from "../logger";

const TAG = "PublicFeeds";

interface CacheEntry { body: string; contentType: string; expiresAt: number; }
const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

async function serveFeed(req: Request, res: Response) {
  try {
    const { tenantSlug, feedSlugWithExt } = req.params;
    const m = /^([a-z0-9-]+)\.(xml|csv)$/.exec(feedSlugWithExt);
    if (!m) return res.status(400).send("Bad request");
    const feedSlug = m[1];
    const ext = m[2];

    const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, tenantSlug)).limit(1);
    if (!tenant) return res.status(404).send("Not found");
    const [feed] = await db.select().from(productFeeds)
      .where(and(eq(productFeeds.tenantId, tenant.id), eq(productFeeds.slug, feedSlug))).limit(1);
    if (!feed) return res.status(404).send("Not found");

    const sig = req.query.sig ? String(req.query.sig) : undefined;
    const d = req.query.d ? String(req.query.d) : undefined;
    if (!verifyFeedRequest(feed.signingSecret, feed.slug, sig, d)) {
      return res.status(401).send("Invalid signature");
    }

    const expectedExt = feed.format === "google_shopping_xml" ? "xml" : "csv";
    if (ext !== expectedExt) return res.status(400).send("Wrong extension");

    const cacheKey = `${feed.id}:${feed.locale}:${feed.currency}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader("Content-Type", cached.contentType);
      res.setHeader("X-Feed-Cache", "HIT");
      return res.send(cached.body);
    }

    const built = await buildFeed(feed);
    cache.set(cacheKey, { body: built.body, contentType: built.contentType, expiresAt: Date.now() + CACHE_TTL_MS });
    res.setHeader("Content-Type", built.contentType);
    res.setHeader("X-Feed-Cache", "MISS");
    res.setHeader("X-Feed-Items", String(built.itemCount));
    return res.send(built.body);
  } catch (err) {
    logger.error(TAG, "serveFeed feilet", { error: String(err instanceof Error ? err.message : err) });
    res.status(500).send("Feed generation failed");
  }
}

export function registerPublicFeedRoutes(app: Express) {
  app.get("/feeds/:tenantSlug/:feedSlugWithExt", serveFeed);
  logger.info(TAG, "Public feed routes registered");
}
