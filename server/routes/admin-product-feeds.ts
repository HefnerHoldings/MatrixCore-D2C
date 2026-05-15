// Task #2296 — Admin-API for product feeds (Google Shopping / Meta Catalog).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq, and, desc } from "drizzle-orm";
import { db } from "../db";
import { productFeeds, tenants, PRODUCT_FEED_FORMATS } from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { buildAndPersistFeed, generateSigningSecret, signFeedRequest } from "../services/feed-generator";

const TAG = "AdminProductFeeds";

function tenantOrFail(req: Request, res: Response): string | null {
  const ctx = req.tenantContext;
  if (!ctx) { res.status(403).json({ error: "Mangler tenant-kontekst" }); return null; }
  return ctx.tenantId;
}

async function listFeeds(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select().from(productFeeds).where(eq(productFeeds.tenantId, tenantId)).orderBy(desc(productFeeds.createdAt));
  // Vi viser ikke signing_secret i listen, men dropper et eksempel-URL.
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const slug = tenant?.slug ?? "tenant";
  const today = new Date().toISOString().slice(0, 10);
  const items = rows.map((r) => {
    const ext = r.format === "google_shopping_xml" ? "xml" : "csv";
    const sig = signFeedRequest(r.signingSecret, r.slug, today);
    return {
      ...r,
      signingSecret: undefined,
      publicUrl: `/feeds/${slug}/${r.slug}.${ext}?d=${today}&sig=${sig}`,
    };
  });
  res.json({ feeds: items });
}

async function createFeed(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const schema = z.object({
      name: z.string().min(1),
      format: z.enum(PRODUCT_FEED_FORMATS as unknown as [string, ...string[]]),
      slug: z.string().min(1).regex(/^[a-z0-9-]+$/),
      brandId: z.string().nullable().optional(),
      filterStatus: z.string().optional(),
      locale: z.string().min(2).default("nb"),
      currency: z.string().min(3).max(4).default("NOK"),
    });
    const parsed = schema.parse(req.body);
    const [row] = await db.insert(productFeeds).values({
      tenantId,
      brandId: parsed.brandId ?? null,
      name: parsed.name,
      format: parsed.format,
      slug: parsed.slug,
      signingSecret: generateSigningSecret(),
      filterStatus: parsed.filterStatus ?? "published",
      locale: parsed.locale,
      currency: parsed.currency,
    }).returning();
    res.json({ feed: { ...row, signingSecret: undefined } });
  } catch (err) {
    if (String(err).includes("unique")) return res.status(409).json({ error: "Slug finnes allerede" });
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function updateFeed(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const schema = z.object({
      name: z.string().min(1).optional(),
      brandId: z.string().nullable().optional(),
      filterStatus: z.string().optional(),
      locale: z.string().min(2).optional(),
      currency: z.string().min(3).max(4).optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await db.update(productFeeds).set({ ...parsed, updatedAt: new Date() })
      .where(and(eq(productFeeds.id, req.params.id), eq(productFeeds.tenantId, tenantId)))
      .returning({ id: productFeeds.id });
    if (result.length === 0) return res.status(404).json({ error: "Feed ikke funnet" });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function assertFeedInTenant(feedId: string, tenantId: string, res: Response): Promise<boolean> {
  const [row] = await db.select({ id: productFeeds.id }).from(productFeeds)
    .where(and(eq(productFeeds.id, feedId), eq(productFeeds.tenantId, tenantId))).limit(1);
  if (!row) { res.status(404).json({ error: "Feed ikke funnet" }); return false; }
  return true;
}

async function deleteFeed(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertFeedInTenant(req.params.id, tenantId, res))) return;
  await db.delete(productFeeds).where(and(eq(productFeeds.id, req.params.id), eq(productFeeds.tenantId, tenantId)));
  res.json({ ok: true });
}

async function rebuildFeed(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertFeedInTenant(req.params.id, tenantId, res))) return;
    const result = await buildAndPersistFeed(req.params.id);
    res.json({ ok: true, itemCount: result.itemCount, byteSize: result.byteSize });
  } catch (err) {
    logger.error(TAG, "rebuild failed", { error: String(err) });
    res.status(500).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function rotateSecret(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertFeedInTenant(req.params.id, tenantId, res))) return;
  const newSecret = generateSigningSecret();
  await db.update(productFeeds).set({ signingSecret: newSecret, updatedAt: new Date() })
    .where(and(eq(productFeeds.id, req.params.id), eq(productFeeds.tenantId, tenantId)));
  res.json({ ok: true });
}

export function registerAdminProductFeedRoutes(app: Express) {
  app.get("/api/admin/product-feeds", requireAdmin, listFeeds);
  app.post("/api/admin/product-feeds", requireAdmin, createFeed);
  app.patch("/api/admin/product-feeds/:id", requireAdmin, updateFeed);
  app.delete("/api/admin/product-feeds/:id", requireAdmin, deleteFeed);
  app.post("/api/admin/product-feeds/:id/rebuild", requireAdmin, rebuildFeed);
  app.post("/api/admin/product-feeds/:id/rotate-secret", requireAdmin, rotateSecret);
  logger.info(TAG, "Product-feed routes registered");
}
