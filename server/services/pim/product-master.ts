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
import { validateProductForPublish } from "./attribute-validator";
import { logAuditSystem } from "../../audit";
import { createAdminNotification } from "../../notifications";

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
  // Task #2439 — Speil overgangen til audit_logs så vi kan svare "hvem
  // gjorde hva når" uten å lese product_version_events direkte.
  await logAuditSystem({
    actor: actorId ? `admin:${actorId}` : "system",
    action: "pim_version_transition",
    entityType: "product_version",
    entityId: versionId,
    details: { productId, fromStatus, toStatus, reason: reason ?? null },
  });
}

/** Task #2439 — Diff to attribut-objekter og log hver endring i audit_logs. */
export async function logAttributeChanges(args: {
  productId: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  actorId: string | null;
}): Promise<void> {
  const keys = new Set([...Object.keys(args.before), ...Object.keys(args.after)]);
  for (const k of keys) {
    const a = JSON.stringify(args.before[k] ?? null);
    const b = JSON.stringify(args.after[k] ?? null);
    if (a === b) continue;
    await logAuditSystem({
      actor: args.actorId ? `admin:${args.actorId}` : "system",
      action: "pim_attribute_change",
      entityType: "product",
      entityId: args.productId,
      details: { field: k, before: args.before[k] ?? null, after: args.after[k] ?? null },
    });
  }
}

export async function createDraftVersion(args: {
  productId: string;
  actorId: string | null;
  notes?: string;
}): Promise<ProductVersion> {
  const snapshot = await snapshotProduct(args.productId);
  if (!snapshot) throw new Error(`Product ${args.productId} not found`);
  const versionNumber = await nextVersionNumber(args.productId);

  // Task #2439 — Hent forrige publiserte versjon (om noen) for å diffe
  // attributter og logge "hvem endret hvilket felt" til audit_logs.
  const [prev] = await db.select()
    .from(productVersions)
    .where(and(eq(productVersions.productId, args.productId), eq(productVersions.status, "published")))
    .orderBy(desc(productVersions.versionNumber))
    .limit(1);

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

  if (prev) {
    const before = (prev.payload as Record<string, unknown>) ?? {};
    const after = snapshot as unknown as Record<string, unknown>;
    await logAttributeChanges({ productId: args.productId, before, after, actorId: args.actorId });
  }

  logger.info(TAG, "Draft version created", { productId: args.productId, versionNumber });
  return row;
}

// Task #2439 — Kanonisk PIM-state: draft → in_review → published.
// `approved` og `archived` beholdes som lovlige mellomsteg/sluttilstander
// for tenants som vil tre-trinns-godkjenne, men kontrakten i task #2439
// nevner kun draft/in_review/published. `review` aksepteres som alias
// for `in_review` for å ikke knekke gamle klienter mens UI migreres.
type PimVersionStatus = "draft" | "in_review" | "approved" | "published" | "archived";

function normalizeStatus(s: string): PimVersionStatus {
  return (s === "review" ? "in_review" : s) as PimVersionStatus;
}

export async function transitionVersion(args: {
  versionId: string;
  toStatus: "draft" | "review" | "in_review" | "approved" | "published" | "archived";
  actorId: string | null;
  reason?: string;
}): Promise<ProductVersion> {
  const [v] = await db.select().from(productVersions).where(eq(productVersions.id, args.versionId)).limit(1);
  if (!v) throw new Error(`Version ${args.versionId} not found`);

  const target = normalizeStatus(args.toStatus);
  const current = normalizeStatus(v.status);

  const validTransitions: Record<PimVersionStatus, PimVersionStatus[]> = {
    draft: ["in_review", "draft"],
    in_review: ["approved", "published", "draft"],
    approved: ["published", "in_review", "archived"],
    published: ["archived", "draft"],
    archived: ["draft"],
  };
  const allowed = validTransitions[current] ?? [];
  if (!allowed.includes(target)) {
    throw new Error(`Cannot transition ${current} → ${target}`);
  }

  // Task #2439 — Gate publish/review på attribut-validering MOT versjons-
  // payload (snapshot tatt da draft ble laget). Tilbake-rulling til draft
  // går gjennom uten validering. Amazon/Google-regler legges på ved publish.
  if (target === "in_review" || target === "published") {
    const targetChannels = target === "published" ? ["amazon", "google_shopping"] : [];
    const report = await validateProductForPublish({
      productId: v.productId,
      versionId: args.versionId,
      payload: (v.payload as Record<string, unknown>) ?? {},
      targetChannels,
    });
    if (!report.ok) {
      const summary = report.errors.slice(0, 5).map((e) => `${e.field}: ${e.message}`).join("; ");
      throw new Error(`Validering feilet (${report.errors.length} feil): ${summary}`);
    }
  }

  const patch: Partial<typeof productVersions.$inferInsert> = { status: target };
  const now = new Date();
  if (target === "in_review") { patch.reviewedBy = args.actorId; patch.reviewedAt = now; }
  if (target === "approved") { patch.approvedBy = args.actorId; patch.approvedAt = now; }
  if (target === "published") { patch.publishedBy = args.actorId; patch.publishedAt = now; }

  await db.update(productVersions).set(patch).where(eq(productVersions.id, args.versionId));
  await recordEvent(args.versionId, v.productId, current, target, args.actorId, args.reason);

  if (target === "published") {
    await applyVersionToMaster(v.productId, args.versionId);
  } else {
    await db.update(products).set({ masterStatus: target, updatedAt: now } as Partial<typeof products.$inferInsert>).where(eq(products.id, v.productId));
  }

  // Task #2439 — Notifiser admins når et produkt er bedt sendt til
  // gjennomgang. Bruker eksisterende `article_review`-typen (PIM-review
  // er konseptuelt likt: "noen må godkjenne dette innholdet").
  if (target === "in_review") {
    const [prod] = await db.select().from(products).where(eq(products.id, v.productId)).limit(1);
    const productName = prod?.name ?? v.productId;
    await createAdminNotification(
      "article_review",
      "Produkt venter på godkjenning",
      `«${productName}» (v${v.versionNumber}) er sendt til gjennomgang${args.reason ? `: ${args.reason}` : ""}.`,
      `/admin/pim/produkter/${v.productId}`,
    );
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
