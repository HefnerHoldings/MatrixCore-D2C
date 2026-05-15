// Task #2296 — Admin-API for PIM (versjoner, varianter, oversettelser,
// channel-overrides, attribut-skjema, approval-workflow).
//
// Tenant-scoping: enhver route som tar :productId/:versionId/:variantId
// verifiserer at ressursen hører til req.tenantContext.tenantId før den
// gjør noe som helst. requireAdmin alene er ikke nok (cross-tenant IDOR).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, eq, sql, desc } from "drizzle-orm";
import { db } from "../db";
import {
  products,
  productVariants,
  productVersions,
  productAttributeSchemas,
  productTranslations,
  productChannelOverrides,
  channelFieldMappings,
  PRODUCT_TRANSLATABLE_FIELDS,
  type ProductTranslatableField,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  createDraftVersion,
  transitionVersion,
  listVersions,
  getVersion,
  diffVersions,
  rollbackToVersion,
} from "../services/pim/product-master";
import { applyMatrixToProduct, bulkUpdateVariants, validateSkuConflicts, bulkUpdateVariantsByIds } from "../services/pim/variant-matrix";
import { setTranslation, listTranslations, aiTranslate } from "../services/pim/translations";
import {
  setChannelOverride,
  deleteChannelOverride,
  getChannelRules,
  resolveProductForChannel,
} from "../services/pim/channel-mapper";

const TAG = "AdminPIM";

function actorId(req: Request): string | null {
  // SessionData.userId er typet i server/auth.ts.
  return req.session?.userId ?? null;
}

function tenantOrFail(req: Request, res: Response): string | null {
  const ctx = req.tenantContext;
  if (!ctx) { res.status(403).json({ error: "Mangler tenant-kontekst" }); return null; }
  return ctx.tenantId;
}

/** Verifiser at produktet hører til tenanten — fail-closed med 404. */
async function assertProductInTenant(productId: string, tenantId: string, res: Response): Promise<boolean> {
  const [row] = await db.select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Produkt ikke funnet" }); return false; }
  return true;
}

/** Returnerer versjonens productId hvis versjonen er på tenanten. */
async function assertVersionInTenant(versionId: string, tenantId: string, res: Response): Promise<string | null> {
  const [row] = await db.select({ productId: productVersions.productId })
    .from(productVersions)
    .innerJoin(products, eq(products.id, productVersions.productId))
    .where(and(eq(productVersions.id, versionId), eq(products.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Versjon ikke funnet" }); return null; }
  return row.productId;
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

// --- versjoner -------------------------------------------------------------

async function listProductVersions(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  const rows = await listVersions(req.params.productId);
  res.json({ versions: rows });
}

async function createVersion(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({ notes: z.string().max(500).optional() });
    const parsed = schema.parse(req.body ?? {});
    const v = await createDraftVersion({ productId: req.params.productId, actorId: actorId(req), notes: parsed.notes });
    res.json({ version: v });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function transitionStatus(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertVersionInTenant(req.params.versionId, tenantId, res))) return;
    const schema = z.object({ to: z.enum(["draft", "review", "in_review", "approved", "published", "archived"]), reason: z.string().max(500).optional() });
    const parsed = schema.parse(req.body ?? {});
    const v = await transitionVersion({ versionId: req.params.versionId, toStatus: parsed.to, actorId: actorId(req), reason: parsed.reason });
    res.json({ version: v });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function getVersionRoute(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertVersionInTenant(req.params.versionId, tenantId, res))) return;
  const v = await getVersion(req.params.versionId);
  if (!v) return res.status(404).json({ error: "Ikke funnet" });
  res.json({ version: v });
}

async function diffRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const schema = z.object({ from: z.string(), to: z.string() });
    const { from, to } = schema.parse(req.query);
    if (!(await assertVersionInTenant(from, tenantId, res))) return;
    if (!(await assertVersionInTenant(to, tenantId, res))) return;
    const diffs = await diffVersions(from, to);
    res.json({ diffs });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function rollback(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    if (!(await assertVersionInTenant(req.params.versionId, tenantId, res))) return;
    const v = await rollbackToVersion({ productId: req.params.productId, versionId: req.params.versionId, actorId: actorId(req) });
    res.json({ version: v });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

interface ApprovalQueueRow {
  id: string;
  product_id: string;
  version_number: number;
  status: string;
  created_at: string;
  notes: string | null;
  product_name: string;
  product_slug: string;
}

async function listApprovalQueue(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.execute<ApprovalQueueRow>(sql`
    SELECT pv.id, pv.product_id, pv.version_number, pv.status, pv.created_at, pv.notes,
           p.name AS product_name, p.slug AS product_slug
    FROM product_versions pv
    JOIN products p ON p.id = pv.product_id
    WHERE pv.status IN ('review', 'in_review') AND p.tenant_id = ${tenantId}
    ORDER BY pv.created_at DESC LIMIT 100
  `);
  // db.execute returnerer { rows } for postgres-driveren.
  const items = (rows as { rows?: ApprovalQueueRow[] }).rows ?? [];
  res.json({ queue: items });
}

// --- variant-matrise -------------------------------------------------------

async function applyMatrix(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({
      axes: z.array(z.object({ name: z.string().min(1), values: z.array(z.string().min(1)).min(1) })).min(1),
      defaultPriceOre: z.number().int().nonnegative().optional(),
      defaultInventoryQty: z.number().int().nonnegative().optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await applyMatrixToProduct({ productId: req.params.productId, ...parsed });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function listVariantsRoute(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  const rows = await db.select().from(productVariants).where(eq(productVariants.productId, req.params.productId));
  res.json({ variants: rows });
}

async function patchVariant(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertVariantInTenant(req.params.variantId, tenantId, res))) return;
    const schema = z.object({
      sku: z.string().min(1).max(120).optional(),
      ean: z.string().max(40).nullable().optional(),
      gtin: z.string().max(40).nullable().optional(),
      priceOre: z.number().int().nonnegative().nullable().optional(),
      inventoryQty: z.number().int().nonnegative().nullable().optional(),
      variantStatus: z.string().max(40).optional(),
    });
    const parsed = schema.parse(req.body ?? {});
    if (Object.keys(parsed).length === 0) return res.status(400).json({ error: "Tomt patch-body" });
    const [updated] = await db.update(productVariants)
      .set({ ...parsed, updatedAt: new Date() } as Partial<typeof productVariants.$inferInsert>)
      .where(eq(productVariants.id, req.params.variantId))
      .returning();
    res.json({ variant: updated });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function bulkUpdate(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({
      filter: z.record(z.string()),
      patch: z.object({
        priceOre: z.number().int().optional(),
        inventoryQty: z.number().int().optional(),
        status: z.string().optional(),
      }),
    });
    const parsed = schema.parse(req.body);
    const updated = await bulkUpdateVariants({ productId: req.params.productId, ...parsed, actorId: (req as any).user?.id ?? null });
    res.json({ updated });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

// --- translations ----------------------------------------------------------

async function listTranslationsRoute(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  const rows = await listTranslations(req.params.productId);
  res.json({ translations: rows });
}

async function setTranslationRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({
      locale: z.string().min(2).max(8),
      field: z.enum(PRODUCT_TRANSLATABLE_FIELDS as unknown as [string, ...string[]]),
      value: z.string().max(20000),
    });
    const parsed = schema.parse(req.body);
    const id = await setTranslation({ productId: req.params.productId, ...parsed, field: parsed.field as ProductTranslatableField });
    res.json({ id });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function aiTranslateRoute(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({
      fromLocale: z.string().min(2),
      toLocales: z.array(z.string().min(2)).min(1),
      fields: z.array(z.enum(PRODUCT_TRANSLATABLE_FIELDS as unknown as [string, ...string[]])).optional(),
    });
    const parsed = schema.parse(req.body);
    const out = await aiTranslate({
      productId: req.params.productId,
      fromLocale: parsed.fromLocale,
      toLocales: parsed.toLocales,
      fields: parsed.fields as ProductTranslatableField[] | undefined,
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

// --- attribut-skjema -------------------------------------------------------

async function listAttributeSchemas(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select().from(productAttributeSchemas).where(eq(productAttributeSchemas.tenantId, tenantId));
  res.json({ schemas: rows });
}

async function upsertAttributeSchema(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const schema = z.object({
      category: z.string().min(1),
      fields: z.array(z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        type: z.enum(["string", "number", "boolean", "enum", "list"]),
        required: z.boolean().optional(),
        enumValues: z.array(z.string()).optional(),
        unit: z.string().optional(),
        description: z.string().optional(),
      })),
    });
    const parsed = schema.parse(req.body);
    const existing = await db.select().from(productAttributeSchemas)
      .where(and(eq(productAttributeSchemas.tenantId, tenantId), eq(productAttributeSchemas.category, parsed.category))).limit(1);
    if (existing[0]) {
      await db.update(productAttributeSchemas).set({ fields: parsed.fields, updatedAt: new Date() })
        .where(eq(productAttributeSchemas.id, existing[0].id));
      return res.json({ id: existing[0].id, updated: true });
    }
    const [row] = await db.insert(productAttributeSchemas).values({ tenantId, category: parsed.category, fields: parsed.fields }).returning();
    res.json({ id: row.id, created: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

// --- channel mapping -------------------------------------------------------

async function listChannelOverrides(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  const channelKey = String(req.query.channel ?? "google_shopping");
  const rows = await db.select().from(productChannelOverrides)
    .where(and(eq(productChannelOverrides.productId, req.params.productId), eq(productChannelOverrides.channelKey, channelKey)));
  res.json({ overrides: rows, channelKey });
}

async function upsertChannelOverride(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const schema = z.object({ channelKey: z.string().min(1), field: z.string().min(1), value: z.string() });
    const parsed = schema.parse(req.body);
    const id = await setChannelOverride({ productId: req.params.productId, ...parsed });
    res.json({ id });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function removeChannelOverride(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
  await deleteChannelOverride(req.params.productId, req.params.channelKey, req.params.field);
  res.json({ ok: true });
}

async function previewChannel(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    if (!(await assertProductInTenant(req.params.productId, tenantId, res))) return;
    const channelKey = String(req.query.channel ?? "google_shopping");
    const locale = String(req.query.locale ?? "nb");
    // Hent produktets kategori for å plukke kategorispesifikk mapping.
    const [pRow] = await db.select({ category: sql<string | null>`category` })
      .from(products).where(eq(products.id, req.params.productId)).limit(1);
    const rules = await getChannelRules({ tenantId, channelKey, category: pRow?.category ?? null });
    const computed = {
      product_url: `https://example.com/p/${req.params.productId}`,
      primary_image_url: "",
      availability: "in stock",
      price: "0.00 NOK",
      brand_name: "MatrixCORE",
    };
    const resolved = await resolveProductForChannel({ productId: req.params.productId, channelKey, locale, computed, rules, tenantId });
    res.json({ channelKey, locale, ...resolved, rules });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function listChannelMappings(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select().from(channelFieldMappings).where(eq(channelFieldMappings.tenantId, tenantId));
  res.json({ mappings: rows });
}

async function upsertChannelMapping(req: Request, res: Response) {
  try {
    const tenantId = tenantOrFail(req, res); if (!tenantId) return;
    const schema = z.object({
      channelKey: z.string().min(1),
      category: z.string().default("*"),
      rules: z.array(z.object({
        field: z.string().min(1),
        source: z.string().min(1),
        required: z.boolean().optional(),
        fallback: z.string().optional(),
      })),
    });
    const parsed = schema.parse(req.body);
    const existing = await db.select().from(channelFieldMappings).where(and(
      eq(channelFieldMappings.tenantId, tenantId),
      eq(channelFieldMappings.channelKey, parsed.channelKey),
      eq(channelFieldMappings.category, parsed.category),
    )).limit(1);
    if (existing[0]) {
      await db.update(channelFieldMappings).set({ rules: parsed.rules, updatedAt: new Date() })
        .where(eq(channelFieldMappings.id, existing[0].id));
      return res.json({ id: existing[0].id, updated: true });
    }
    const [row] = await db.insert(channelFieldMappings).values({ tenantId, ...parsed }).returning();
    res.json({ id: row.id, created: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

// Eksporter intern helper for andre route-filer.
export { assertVariantInTenant };

// =====================================================================
// Task #2496 — SKU/EAN konflikt-validering for variant-matrisen.
// =====================================================================
async function validateSkuRoute(req: Request, res: Response): Promise<void> {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const productId = req.params.productId;
  if (!(await assertProductInTenant(productId, tenantId, res))) return;
  const schema = z.object({
    candidates: z.array(z.object({
      sku: z.string().trim().min(1).max(120),
      ean: z.string().nullish(),
      rowKey: z.string().optional(),
    })).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Ugyldig payload", issues: parsed.error.issues }); return; }
  try {
    const result = await validateSkuConflicts({ tenantId, productId, candidates: parsed.data.candidates });
    res.json(result);
  } catch (err) {
    logger.error(TAG, "validateSku feilet", { err: String(err) });
    res.status(500).json({ error: "Validering feilet" });
  }
}

async function bulkUpdateByIdsRoute(req: Request, res: Response): Promise<void> {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const productId = req.params.productId;
  if (!(await assertProductInTenant(productId, tenantId, res))) return;
  const schema = z.object({
    rows: z.array(z.object({
      variantId: z.string().uuid(),
      sku: z.string().trim().min(1).max(120).optional(),
      ean: z.string().nullish(),
      priceOre: z.number().int().nullish(),
      inventoryQty: z.number().int().nullish(),
      status: z.string().optional(),
    })).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Ugyldig payload", issues: parsed.error.issues }); return; }
  try {
    const result = await bulkUpdateVariantsByIds({
      tenantId, productId, rows: parsed.data.rows, actorId: actorId(req),
    });
    if (result.conflicts.length > 0) { res.status(409).json(result); return; }
    res.json(result);
  } catch (err) {
    logger.error(TAG, "bulkUpdateByIds feilet", { err: String(err) });
    res.status(500).json({ error: "Bulk-update feilet" });
  }
}

export function registerAdminPimRoutes(app: Express) {
  // versjoner
  app.get("/api/admin/products/:productId/versions", requireAdmin, listProductVersions);
  app.post("/api/admin/products/:productId/versions", requireAdmin, createVersion);
  // /diff MÅ registreres FØR /:versionId — ellers matcher Express
  // "diff" som versionId-param og diff-routen blir uoppnåelig.
  app.get("/api/admin/product-versions/diff", requireAdmin, diffRoute);
  app.get("/api/admin/product-versions/:versionId", requireAdmin, getVersionRoute);
  app.post("/api/admin/product-versions/:versionId/transition", requireAdmin, transitionStatus);
  app.post("/api/admin/products/:productId/rollback/:versionId", requireAdmin, rollback);
  app.get("/api/admin/pim/approval-queue", requireAdmin, listApprovalQueue);

  // variant-matrise
  app.get("/api/admin/products/:productId/variants", requireAdmin, listVariantsRoute);
  app.post("/api/admin/products/:productId/variants/matrix", requireAdmin, applyMatrix);
  app.post("/api/admin/products/:productId/variants/bulk", requireAdmin, bulkUpdate);
  // Task #2496 — SKU/EAN-konflikt-validering + bulk-edit pr. variant-id.
  app.post("/api/admin/products/:productId/variants/validate-sku", requireAdmin, validateSkuRoute);
  app.post("/api/admin/products/:productId/variants/bulk-by-ids", requireAdmin, bulkUpdateByIdsRoute);
  // Per-variant patch: SKU/EAN/GTIN/pris/lager/status. Brukes av variant-
  // matrise-tabellen for å redigere én rad om gangen.
  app.patch("/api/admin/variants/:variantId", requireAdmin, patchVariant);

  // translations
  app.get("/api/admin/products/:productId/translations", requireAdmin, listTranslationsRoute);
  app.put("/api/admin/products/:productId/translations", requireAdmin, setTranslationRoute);
  app.post("/api/admin/products/:productId/translations/ai", requireAdmin, aiTranslateRoute);

  // attribut-skjema
  app.get("/api/admin/pim/attribute-schemas", requireAdmin, listAttributeSchemas);
  app.put("/api/admin/pim/attribute-schemas", requireAdmin, upsertAttributeSchema);

  // channel-overrides + mapping
  app.get("/api/admin/products/:productId/channel-overrides", requireAdmin, listChannelOverrides);
  app.put("/api/admin/products/:productId/channel-overrides", requireAdmin, upsertChannelOverride);
  app.delete("/api/admin/products/:productId/channel-overrides/:channelKey/:field", requireAdmin, removeChannelOverride);
  app.get("/api/admin/products/:productId/channel-preview", requireAdmin, previewChannel);
  app.get("/api/admin/pim/channel-mappings", requireAdmin, listChannelMappings);
  app.put("/api/admin/pim/channel-mappings", requireAdmin, upsertChannelMapping);

  logger.info(TAG, "PIM routes registered");
}
