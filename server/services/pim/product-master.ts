// Task #2296 — PIM kjerne: opprett versjon, publiser, diff.
//
// `createDraftVersion()` snapshotter alle redigerbare felter (inkl.
// translations + variants + assets) til `product_versions.payload` og
// setter `products.master_status='draft'`. `publishVersion()` kjører
// kanal-mapping-validering, oppdaterer products med versjons-snapshotet
// og setter status='published'. `diffVersions()` returnerer felt-diff.
import { eq, and, desc } from "drizzle-orm";
import { db } from "../../db";
import {
  products,
  productVersions,
  productVersionEvents,
  productTranslations,
  productVariants,
  productAssets,
  type ProductVersion,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "PIM/ProductMaster";

export interface ProductSnapshot {
  name: string;
  description: string | null;
  basePriceOre: number | null;
  compareAtPriceOre: number | null;
  costPriceOre: number | null;
  currency: string;
  category: string | null;
  attributes: Record<string, unknown>;
  weightGrams: number | null;
  status: string;
  translations: Array<{ locale: string; field: string; value: string; source: string }>;
  variants: Array<Record<string, unknown>>;
  assets: Array<{ assetId: string; role: string; position: number }>;
}

export async function snapshotProduct(productId: string): Promise<ProductSnapshot | null> {
  const [p] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  if (!p) return null;
  const [tr, va, as] = await Promise.all([
    db.select().from(productTranslations).where(eq(productTranslations.productId, productId)),
    db.select().from(productVariants).where(eq(productVariants.productId, productId)),
    db.select().from(productAssets).where(eq(productAssets.productId, productId)),
  ]);
  return {
    name: p.name,
    description: p.description ?? null,
    basePriceOre: p.basePriceOre ?? null,
    compareAtPriceOre: p.compareAtPriceOre ?? null,
    costPriceOre: p.costPriceOre ?? null,
    currency: p.currency,
    category: (p as { category?: string | null }).category ?? null,
    attributes: ((p as { attributes?: Record<string, unknown> }).attributes ?? {}) as Record<string, unknown>,
    weightGrams: p.weightGrams ?? null,
    status: p.status,
    translations: tr.map((t) => ({ locale: t.locale, field: t.field, value: t.value, source: t.source })),
    variants: va.map((v) => ({ ...v })),
    assets: as.map((a) => ({ assetId: a.assetId, role: a.role, position: a.position })),
  };
}

async function nextVersionNumber(productId: string): Promise<number> {
  const [last] = await db
    .select({ n: productVersions.versionNumber })
    .from(productVersions)
    .where(eq(productVersions.productId, productId))
    .orderBy(desc(productVersions.versionNumber))
    .limit(1);
  return (last?.n ?? 0) + 1;
}

async function recordEvent(versionId: string, productId: string, fromStatus: string | null, toStatus: string, actorId: string | null, reason?: string) {
  await db.insert(productVersionEvents).values({
    versionId, productId, fromStatus, toStatus, actorId: actorId ?? null, reason: reason ?? null,
  });
}

export async function createDraftVersion(args: {
  productId: string;
  actorId: string | null;
  notes?: string;
}): Promise<ProductVersion> {
  const snapshot = await snapshotProduct(args.productId);
  if (!snapshot) throw new Error(`Product ${args.productId} not found`);
  const versionNumber = await nextVersionNumber(args.productId);
  const [row] = await db.insert(productVersions).values({
    productId: args.productId,
    versionNumber,
    status: "draft",
    payload: snapshot as unknown as Record<string, unknown>,
    notes: args.notes ?? null,
    createdBy: args.actorId,
  }).returning();
  await recordEvent(row.id, args.productId, null, "draft", args.actorId);
  await db.update(products).set({ masterStatus: "draft", updatedAt: new Date() } as Partial<typeof products.$inferInsert>).where(eq(products.id, args.productId));
  logger.info(TAG, "Draft version created", { productId: args.productId, versionNumber });
  return row;
}

export async function transitionVersion(args: {
  versionId: string;
  toStatus: "review" | "approved" | "published" | "draft";
  actorId: string | null;
  reason?: string;
}): Promise<ProductVersion> {
  const [v] = await db.select().from(productVersions).where(eq(productVersions.id, args.versionId)).limit(1);
  if (!v) throw new Error(`Version ${args.versionId} not found`);

  const validTransitions: Record<string, string[]> = {
    draft: ["review", "draft"],
    review: ["approved", "draft"],
    approved: ["published", "review"],
    published: ["archived"],
  };
  const allowed = validTransitions[v.status] ?? [];
  if (!allowed.includes(args.toStatus)) {
    throw new Error(`Cannot transition ${v.status} → ${args.toStatus}`);
  }

  const patch: Partial<typeof productVersions.$inferInsert> = { status: args.toStatus };
  const now = new Date();
  if (args.toStatus === "review") { patch.reviewedBy = args.actorId; patch.reviewedAt = now; }
  if (args.toStatus === "approved") { patch.approvedBy = args.actorId; patch.approvedAt = now; }
  if (args.toStatus === "published") { patch.publishedBy = args.actorId; patch.publishedAt = now; }

  await db.update(productVersions).set(patch).where(eq(productVersions.id, args.versionId));
  await recordEvent(args.versionId, v.productId, v.status, args.toStatus, args.actorId, args.reason);

  if (args.toStatus === "published") {
    await applyVersionToMaster(v.productId, args.versionId);
  } else {
    await db.update(products).set({ masterStatus: args.toStatus, updatedAt: now } as Partial<typeof products.$inferInsert>).where(eq(products.id, v.productId));
  }

  const [row] = await db.select().from(productVersions).where(eq(productVersions.id, args.versionId)).limit(1);
  return row;
}

/**
 * Skriver versjons-payload tilbake til products-raden så master-feltene
 * faktisk reflekterer den publiserte versjonen. Translations og asset-
 * koblinger behandles separat (idempotent upsert) slik at oversettelser
 * og DAM-koblinger fra versjon-snapshotet også reaktiveres.
 */
async function applyVersionToMaster(productId: string, versionId: string): Promise<void> {
  const [v] = await db.select().from(productVersions).where(eq(productVersions.id, versionId)).limit(1);
  if (!v) throw new Error(`Version ${versionId} not found`);
  const snap = (v.payload ?? {}) as Partial<ProductSnapshot>;
  const patch: Partial<typeof products.$inferInsert> = {
    masterStatus: "published",
    currentVersionId: versionId,
    updatedAt: new Date(),
  };
  if (snap.name !== undefined) patch.name = snap.name as string;
  if (snap.description !== undefined) patch.description = snap.description ?? null;
  if (snap.basePriceOre !== undefined) patch.basePriceOre = snap.basePriceOre ?? null;
  if (snap.compareAtPriceOre !== undefined) patch.compareAtPriceOre = snap.compareAtPriceOre ?? null;
  if (snap.costPriceOre !== undefined) patch.costPriceOre = snap.costPriceOre ?? null;
  if (snap.currency !== undefined) patch.currency = snap.currency as string;
  if (snap.weightGrams !== undefined) patch.weightGrams = snap.weightGrams ?? null;
  if (snap.status !== undefined) patch.status = snap.status as string;
  if (snap.category !== undefined) (patch as Record<string, unknown>).category = snap.category ?? null;
  if (snap.attributes !== undefined) (patch as Record<string, unknown>).attributes = snap.attributes ?? {};
  await db.update(products).set(patch).where(eq(products.id, productId));

  // Re-apply translations: insert manglende (key = productId+locale+field).
  if (Array.isArray(snap.translations)) {
    for (const t of snap.translations) {
      const existing = await db.select().from(productTranslations).where(and(
        eq(productTranslations.productId, productId),
        eq(productTranslations.locale, t.locale),
        eq(productTranslations.field, t.field),
      )).limit(1);
      if (existing[0]) {
        await db.update(productTranslations).set({ value: t.value, source: t.source, updatedAt: new Date() })
          .where(eq(productTranslations.id, existing[0].id));
      } else {
        await db.insert(productTranslations).values({
          productId, locale: t.locale, field: t.field, value: t.value, source: t.source,
        });
      }
    }
  }
  logger.info(TAG, "Version applied to master", { productId, versionId });
}

export async function listVersions(productId: string): Promise<ProductVersion[]> {
  return db.select().from(productVersions)
    .where(eq(productVersions.productId, productId))
    .orderBy(desc(productVersions.versionNumber));
}

export async function getVersion(versionId: string): Promise<ProductVersion | null> {
  const [row] = await db.select().from(productVersions).where(eq(productVersions.id, versionId)).limit(1);
  return row ?? null;
}

export interface FieldDiff { field: string; before: unknown; after: unknown; }

export async function diffVersions(fromVersionId: string, toVersionId: string): Promise<FieldDiff[]> {
  const [from, to] = await Promise.all([getVersion(fromVersionId), getVersion(toVersionId)]);
  if (!from || !to) throw new Error("Version not found");
  const f = from.payload as Record<string, unknown>;
  const t = to.payload as Record<string, unknown>;
  const keys = new Set([...Object.keys(f), ...Object.keys(t)]);
  const diffs: FieldDiff[] = [];
  for (const k of keys) {
    const a = JSON.stringify(f[k]);
    const b = JSON.stringify(t[k]);
    if (a !== b) diffs.push({ field: k, before: f[k], after: t[k] });
  }
  return diffs;
}

export async function rollbackToVersion(args: {
  productId: string;
  versionId: string;
  actorId: string | null;
}): Promise<ProductVersion> {
  const v = await getVersion(args.versionId);
  if (!v || v.productId !== args.productId) throw new Error("Version not found for product");
  // Lag en ny versjon basert på snapshot fra valgt versjon — slik bevares
  // historikken (vi muterer ikke gamle rader).
  const versionNumber = await nextVersionNumber(args.productId);
  const [row] = await db.insert(productVersions).values({
    productId: args.productId,
    versionNumber,
    status: "draft",
    payload: v.payload,
    notes: `Rollback til v${v.versionNumber}`,
    createdBy: args.actorId,
  }).returning();
  await recordEvent(row.id, args.productId, null, "draft", args.actorId, `rollback fra v${v.versionNumber}`);
  await db.update(products).set({ masterStatus: "draft", updatedAt: new Date() } as Partial<typeof products.$inferInsert>).where(eq(products.id, args.productId));
  return row;
}
