// Task #2296 — Admin-API for DAM (assets, variants, kobling til
// produkter/varianter, AI-tagging, smart-crop fokuspunkt, kolleksjoner).
//
// Tenant-scoping: alle :id/:assetId/:productId/:variantId-routes verifiserer
// at ressursen tilhører req.tenantContext.tenantId før mutering.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, isNull, sql, desc, ilike, or } from "drizzle-orm";
import multer from "multer";
import { db } from "../db";
import {
  assets,
  assetVariants,
  productAssets,
  variantAssets,
  assetCollections,
  assetCollectionItems,
  products,
  productVariants,
  ASSET_ROLES,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { uploadAsset } from "../services/dam/asset-uploader";
import { tagAsset } from "../services/dam/asset-tagger";
import { aiTranslateAssetAltText } from "../services/dam/asset-translate";
import { removeAssetBackground } from "../services/dam/asset-bg-remover";
import { setAssetLicense, listAssetsForLicenseAdmin, listLicenseHistory } from "../services/dam/asset-license";
import { ASSET_LICENSE_TYPES } from "@shared/schema";

const TAG = "AdminDAM";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

function tenantOrFail(req: Request, res: Response): string | null {
  const ctx = req.tenantContext;
  if (!ctx) { res.status(403).json({ error: "Mangler tenant-kontekst" }); return null; }
  return ctx.tenantId;
}

function actorId(req: Request): string | null {
  return req.session?.userId ?? null;
}

async function assertAssetInTenant(assetId: string, tenantId: string, res: Response): Promise<typeof assets.$inferSelect | null> {
  const [row] = await db.select().from(assets)
    .where(and(eq(assets.id, assetId), eq(assets.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Asset ikke funnet" }); return null; }
  return row;
}

async function assertProductInTenant(productId: string, tenantId: string, res: Response): Promise<boolean> {
  const [row] = await db.select({ id: products.id }).from(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Produkt ikke funnet" }); return false; }
  return true;
}

async function assertVariantInTenant(variantId: string, tenantId: string, res: Response): Promise<boolean> {
  const [row] = await db.select({ id: productVariants.id })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(eq(productVariants.id, variantId), eq(products.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Variant ikke funnet" }); return false; }
  return true;
}

async function assertCollectionInTenant(collectionId: string, tenantId: string, res: Response): Promise<boolean> {
  const [row] = await db.select({ id: assetCollections.id }).from(assetCollections)
    .where(and(eq(assetCollections.id, collectionId), eq(assetCollections.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Kolleksjon ikke funnet" }); return false; }
  return true;
}

// --- search/list -----------------------------------------------------------

async function searchAssets(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const q = String(req.query.q ?? "").trim();
  const tags = String(req.query.tags ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const limit = Math.min(parseInt(String(req.query.limit ?? "100"), 10) || 100, 500);
  let where = and(eq(assets.tenantId, tenantId), isNull(assets.deletedAt));
  if (q) {
    where = and(where!, or(ilike(assets.filename, `%${q}%`), sql`${assets.aiTags}::text ILIKE ${'%' + q + '%'}`)) as typeof where;
  }
  if (tags.length > 0) {
    where = and(where!, sql`${assets.aiTags} ?| ${tags}`) as typeof where;
  }
  const rows = await db.select().from(assets).where(where).orderBy(desc(assets.createdAt)).limit(limit);
  const ids = rows.map((r) => r.id);
  const vars = ids.length === 0 ? [] : await db.select().from(assetVariants).where(sql`asset_id = ANY(${ids})`);
  const byAsset = new Map<string, typeof vars>();
  for (const v of vars) {
    const arr = byAsset.get(v.assetId) ?? [];
    arr.push(v);
    byAsset.set(v.assetId, arr);
  }
  res.json({
    assets: rows.map((r) => ({ ...r, variants: byAsset.get(r.id) ?? [] })),
    total: rows.length,
  });
}

async function getAsset(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
  const variants = await db.select().from(assetVariants).where(eq(assetVariants.assetId, row.id));
  const usage = await db.select({ productId: productAssets.productId, role: productAssets.role })
    .from(productAssets).where(eq(productAssets.assetId, row.id));
  res.json({ asset: row, variants, usedBy: usage });
}

async function uploadAssetRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const file = (req as Request & { file?: Express.Multer.File }).file;
    if (!file) return res.status(400).json({ error: "Ingen fil" });
    const focalX = req.body.focalX ? parseInt(String(req.body.focalX), 10) : undefined;
    const focalY = req.body.focalY ? parseInt(String(req.body.focalY), 10) : undefined;
    const brandId = req.body.brandId ? String(req.body.brandId) : null;
    const result = await uploadAsset({
      tenantId,
      brandId,
      uploadedBy: actorId(req),
      filename: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
      focalX, focalY,
      approvalStatus: req.body.requireApproval === "true" ? "review" : "approved",
    });
    res.json({ asset: result.asset, variantUrls: result.variantUrls });
  } catch (err) {
    logger.error(TAG, "upload failed", { error: String(err instanceof Error ? err.message : err) });
    res.status(500).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function tagAssetRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
    const locale = String(req.body?.locale ?? "nb");
    const out = await tagAsset({
      assetId: row.id,
      imageUrl: row.originalUrl,
      locale,
      productContext: req.body?.productContext,
    });
    if (!out) return res.status(503).json({ error: "AI-tagging utilgjengelig (mangler nøkkel eller kall feilet)" });
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function removeBackgroundRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
    const result = await removeAssetBackground({ assetId: row.id });
    if (!result.ok && result.reason === "not_configured") {
      return res.status(503).json({ error: "Bakgrunns-fjerning ikke konfigurert (sett REMOVE_BG_API_KEY)", reason: result.reason });
    }
    if (!result.ok) {
      return res.status(400).json({ error: "Bakgrunns-fjerning feilet", reason: result.reason });
    }
    res.json({ ok: true, variantUrl: result.variantUrl });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function setAltText(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
    const schema = z.object({ locale: z.string().min(2), value: z.string().max(500) });
    const parsed = schema.parse(req.body);
    const map = (row.altTextTranslations ?? {}) as Record<string, string>;
    map[parsed.locale] = parsed.value;
    await db.update(assets).set({ altTextTranslations: map, updatedAt: new Date() }).where(eq(assets.id, row.id));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function aiTranslateAltRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
    const schema = z.object({
      fromLocale: z.string().min(2).default("nb"),
      toLocales: z.array(z.string().min(2)).min(1),
      overwrite: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body ?? {});
    const out = await aiTranslateAssetAltText({
      assetId: row.id,
      fromLocale: parsed.fromLocale,
      toLocales: parsed.toLocales,
      overwrite: parsed.overwrite ?? false,
    });
    // Eksplisitt non-2xx for hard utilgjengelighet (mangler nøkkel / kilde-
    // tekst) så klient-UX og monitoring skiller config-feil fra delvis-OK.
    if (out.translated === 0 && out.errors.some((e) => e.includes("OPENAI_API_KEY") || e.includes("Mangler alt-tekst") || e.includes("Asset ikke funnet"))) {
      return res.status(503).json({ error: out.errors[0], ...out });
    }
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function setFocal(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
    const schema = z.object({ focalX: z.number().int().min(0).max(100), focalY: z.number().int().min(0).max(100) });
    const parsed = schema.parse(req.body);
    await db.update(assets).set({ focalX: parsed.focalX, focalY: parsed.focalY, updatedAt: new Date() }).where(eq(assets.id, row.id));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function approveAsset(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
  const status = String(req.body?.status ?? "approved");
  if (!["approved", "rejected", "review", "draft"].includes(status)) return res.status(400).json({ error: "Ugyldig status" });
  await db.update(assets).set({
    approvalStatus: status,
    approvedAt: status === "approved" ? new Date() : null,
    approvedBy: status === "approved" ? actorId(req) : null,
    updatedAt: new Date(),
  }).where(eq(assets.id, row.id));
  res.json({ ok: true, status });
}

async function softDelete(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const row = await assertAssetInTenant(req.params.id, tenantId, res); if (!row) return;
  await db.update(assets).set({ deletedAt: new Date() }).where(eq(assets.id, row.id));
  res.json({ ok: true });
}

// --- product/variant attach ------------------------------------------------

async function attachAssetToProduct(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({
      assetId: z.string().min(1),
      role: z.enum(ASSET_ROLES as unknown as [string, ...string[]]).default("gallery"),
      position: z.number().int().min(0).default(0),
    });
    const parsed = schema.parse(req.body);
    if (!(await assertAssetInTenant(parsed.assetId, tenantId, res))) return;
    const existing = await db.select().from(productAssets)
      .where(and(eq(productAssets.productId, req.params.productId), eq(productAssets.assetId, parsed.assetId))).limit(1);
    if (existing[0]) {
      await db.update(productAssets).set({ role: parsed.role, position: parsed.position }).where(eq(productAssets.id, existing[0].id));
      return res.json({ id: existing[0].id, updated: true });
    }
    const [row] = await db.insert(productAssets).values({
      productId: req.params.productId,
      assetId: parsed.assetId,
      role: parsed.role,
      position: parsed.position,
    }).returning();
    res.json({ id: row.id, created: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function listProductAssetsRoute(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  const rows = await db.select({
    id: productAssets.id,
    assetId: productAssets.assetId,
    role: productAssets.role,
    position: productAssets.position,
    asset: assets,
  }).from(productAssets)
    .innerJoin(assets, eq(assets.id, productAssets.assetId))
    .where(eq(productAssets.productId, req.params.productId));
  res.json({ items: rows });
}

async function detachProductAsset(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  await db.delete(productAssets).where(and(
    eq(productAssets.productId, req.params.productId),
    eq(productAssets.assetId, req.params.assetId),
  ));
  res.json({ ok: true });
}

async function attachAssetToVariant(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertVariantInTenant(req.params.variantId, tenantId, res))) return;
    const schema = z.object({ assetId: z.string().min(1), position: z.number().int().min(0).default(0) });
    const parsed = schema.parse(req.body);
    if (!(await assertAssetInTenant(parsed.assetId, tenantId, res))) return;
    const existing = await db.select().from(variantAssets)
      .where(and(eq(variantAssets.variantId, req.params.variantId), eq(variantAssets.assetId, parsed.assetId))).limit(1);
    if (existing[0]) {
      await db.update(variantAssets).set({ position: parsed.position }).where(eq(variantAssets.id, existing[0].id));
      return res.json({ id: existing[0].id, updated: true });
    }
    const [row] = await db.insert(variantAssets).values({ variantId: req.params.variantId, ...parsed }).returning();
    res.json({ id: row.id, created: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

// --- collections -----------------------------------------------------------

async function listCollections(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select().from(assetCollections).where(eq(assetCollections.tenantId, tenantId));
  res.json({ collections: rows });
}

async function createCollection(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const schema = z.object({ name: z.string().min(1), description: z.string().optional(), parentId: z.string().nullable().optional() });
    const parsed = schema.parse(req.body);
    if (parsed.parentId && !(await assertCollectionInTenant(parsed.parentId, tenantId, res))) return;
    const [row] = await db.insert(assetCollections).values({ tenantId, ...parsed, parentId: parsed.parentId ?? null }).returning();
    res.json({ collection: row });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function addToCollection(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertCollectionInTenant(req.params.id, tenantId, res))) return;
    const schema = z.object({ assetIds: z.array(z.string().min(1)).min(1) });
    const parsed = schema.parse(req.body);
    let added = 0;
    for (const assetId of parsed.assetIds) {
      // Verifiser at hver asset er på samme tenant før innlemmelse.
      const [chk] = await db.select({ id: assets.id }).from(assets)
        .where(and(eq(assets.id, assetId), eq(assets.tenantId, tenantId))).limit(1);
      if (!chk) continue;
      try {
        await db.insert(assetCollectionItems).values({ collectionId: req.params.id, assetId });
        added++;
      } catch (e) {
        if (!String(e).includes("unique")) throw e;
      }
    }
    res.json({ added });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

export function registerAdminDamRoutes(app: Express) {
  app.get("/api/admin/dam/assets", requireAdmin, searchAssets);
  app.get("/api/admin/dam/assets/:id", requireAdmin, getAsset);
  app.post("/api/admin/dam/assets/upload", requireAdmin, upload.single("file"), uploadAssetRoute);
  app.post("/api/admin/dam/assets/:id/tag", requireAdmin, tagAssetRoute);
  app.post("/api/admin/dam/assets/:id/remove-background", requireAdmin, removeBackgroundRoute);
  app.put("/api/admin/dam/assets/:id/alt-text", requireAdmin, setAltText);
  app.post("/api/admin/dam/assets/:id/alt-text/ai-translate", requireAdmin, aiTranslateAltRoute);
  app.put("/api/admin/dam/assets/:id/focal", requireAdmin, setFocal);
  app.post("/api/admin/dam/assets/:id/approve", requireAdmin, approveAsset);
  app.delete("/api/admin/dam/assets/:id", requireAdmin, softDelete);

  app.get("/api/admin/products/:productId/assets", requireAdmin, listProductAssetsRoute);
  app.post("/api/admin/products/:productId/assets", requireAdmin, attachAssetToProduct);
  app.delete("/api/admin/products/:productId/assets/:assetId", requireAdmin, detachProductAsset);
  app.post("/api/admin/variants/:variantId/assets", requireAdmin, attachAssetToVariant);

  app.get("/api/admin/dam/collections", requireAdmin, listCollections);
  app.post("/api/admin/dam/collections", requireAdmin, createCollection);
  app.post("/api/admin/dam/collections/:id/items", requireAdmin, addToCollection);

  // Task #2496 — DAM rights-management.
  app.get("/api/admin/dam/license/assets", requireAdmin, listLicenseAssetsRoute);
  app.get("/api/admin/dam/assets/:id/license/history", requireAdmin, licenseHistoryRoute);
  app.put("/api/admin/dam/assets/:id/license", requireAdmin, setLicenseRoute);

  logger.info(TAG, "DAM routes registered");
}

// =====================================================================
// Task #2496 — Lisens-routes.
// =====================================================================
async function setLicenseRoute(req: Request, res: Response): Promise<void> {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const asset = await assertAssetInTenant(req.params.id, tenantId, res);
  if (!asset) return;
  const schema = z.object({
    licenseType: z.enum(ASSET_LICENSE_TYPES as unknown as [string, ...string[]]).optional(),
    licenseHolder: z.string().nullish(),
    licenseProofUrl: z.string().url().nullish(),
    licenseNotes: z.string().nullish(),
    licenseExpiresAt: z.string().datetime().nullish(),
    reason: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Ugyldig payload", issues: parsed.error.issues }); return; }
  try {
    const updated = await setAssetLicense({
      tenantId, assetId: req.params.id,
      patch: parsed.data as Parameters<typeof setAssetLicense>[0]["patch"],
      actorId: actorId(req),
      reason: parsed.data.reason ?? null,
    });
    res.json(updated);
  } catch (err) {
    logger.error(TAG, "setLicense feilet", { err: String(err) });
    res.status(500).json({ error: "Lisens-oppdatering feilet" });
  }
}

async function listLicenseAssetsRoute(req: Request, res: Response): Promise<void> {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const schema = z.object({
    licenseType: z.enum(ASSET_LICENSE_TYPES as unknown as [string, ...string[]]).optional(),
    expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
    expiredOnly: z.enum(["true", "false"]).optional().transform((v) => v === "true"),
    limit: z.coerce.number().int().min(1).max(1000).optional(),
  });
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Ugyldig filter", issues: parsed.error.issues }); return; }
  try {
    const rows = await listAssetsForLicenseAdmin({ tenantId, ...parsed.data } as Parameters<typeof listAssetsForLicenseAdmin>[0]);
    res.json({ items: rows });
  } catch (err) {
    logger.error(TAG, "listLicenseAssets feilet", { err: String(err) });
    res.status(500).json({ error: "Listing feilet" });
  }
}

async function licenseHistoryRoute(req: Request, res: Response): Promise<void> {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const asset = await assertAssetInTenant(req.params.id, tenantId, res);
  if (!asset) return;
  try {
    const rows = await listLicenseHistory(tenantId, req.params.id);
    res.json({ items: rows });
  } catch (err) {
    logger.error(TAG, "licenseHistory feilet", { err: String(err) });
    res.status(500).json({ error: "Historikk feilet" });
  }
}
