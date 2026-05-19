// Task #2861 — Push-sync-tjeneste for outbound WooCommerce.
//
// Plukker opp produkter som er endret i MatrixCORE siden siste push,
// bygger payload, sjekker for konflikter (Woo har blitt endret utenfor
// MatrixCORE) og pusher. Kalles av scheduler (delta) og av admin-UI
// (bulk resync, enkelt-resync, konflikt-overstyring).
//
// Konflikt-deteksjon:
//   - Vi cacher SHA-256 av Woo-svaret vi sist så (`lastWooChecksum`).
//   - Før neste push gjør vi en GET, beregner ny checksum og sammenligner
//     mot `lastWooChecksum`. Avvik = ekstern endring.
//   - Vi flagger konflikten, skriver diff i `conflictData`, hopper over
//     push og overlater til admin å velge "behold ekstern" eller
//     "overskriv". Etterfølgende delta-jobber pauser produktet til
//     konflikten er løst (status = 'conflict').

import { createHash } from "node:crypto";
import { eq, and, isNull, isNotNull, sql, desc } from "drizzle-orm";
import { db } from "../../db";
import { sites, wooProductSyncState } from "@shared/schema/system";
import {
  products,
  productImages,
  productInventory,
  productCategories,
  productCategoryAssignments,
} from "@shared/schema/intelligence";
import { wooSyncLog } from "@shared/schema/orders";
import {
  createWooProduct as defaultCreateWooProduct,
  fetchWooProduct as defaultFetchWooProduct,
  findWooProductBySku as defaultFindWooProductBySku,
  updateWooProduct as defaultUpdateWooProduct,
  type WooProductPayload,
  type WooProductResponse,
} from "./outbound";
import { logger } from "../../logger";

// Innkapsler Woo-klienten slik at tester kan injisere en fake. Default-
// implementasjonen ringer outbound.ts som snakker med en ekte Woo-site.
export interface WooClient {
  createProduct(siteId: string, payload: WooProductPayload): Promise<WooProductResponse>;
  updateProduct(
    siteId: string,
    wooProductId: string,
    payload: WooProductPayload,
  ): Promise<WooProductResponse>;
  fetchProduct(siteId: string, wooProductId: string): Promise<WooProductResponse | null>;
  findBySku(siteId: string, sku: string): Promise<WooProductResponse | null>;
}

const defaultWooClient: WooClient = {
  createProduct: (siteId, payload) => defaultCreateWooProduct(siteId, payload),
  updateProduct: (siteId, id, payload) => defaultUpdateWooProduct(siteId, id, payload),
  fetchProduct: (siteId, id) => defaultFetchWooProduct(siteId, id),
  findBySku: (siteId, sku) => defaultFindWooProductBySku(siteId, sku),
};

const TAG = "WooPushSync";

export interface ProductPushFields {
  name: string;
  slug: string;
  description: string;
  regular_price: string;
  sale_price: string;
  sku: string;
  stock_quantity: number;
  stock_status: "instock" | "outofstock" | "onbackorder";
  manage_stock: boolean;
  images: string[]; // ordered list of src URLs
  // Sorterte kategori-navn (lower-case for stabil sammenligning) — Woo
  // matcher kategori på navn ved push og oppretter ny hvis ikke finnes.
  categories: string[];
}

// Bygg de feltene vi pusher / sammenligner. Holdes som ren funksjon slik
// at den kan unit-testes uten DB.
export function buildPushFields(input: {
  product: {
    name: string;
    slug: string;
    description: string | null;
    basePriceOre: number | null;
    compareAtPriceOre: number | null;
  };
  inventory: {
    sku: string | null;
    stockQuantity: number | null;
    stockStatus: string | null;
    manageStock: boolean | null;
  } | null;
  images: Array<{ url: string }>;
  categories?: Array<{ name: string }>;
}): ProductPushFields {
  const { product, inventory, images, categories } = input;
  const regular = product.basePriceOre ?? 0;
  const sale =
    product.compareAtPriceOre !== null && product.compareAtPriceOre !== undefined
      ? product.compareAtPriceOre
      : 0;
  return {
    name: product.name,
    slug: product.slug,
    description: product.description ?? "",
    regular_price: (regular / 100).toFixed(2),
    sale_price: sale > 0 ? (sale / 100).toFixed(2) : "",
    sku: inventory?.sku ?? "",
    stock_quantity: inventory?.stockQuantity ?? 0,
    stock_status: ((inventory?.stockStatus as ProductPushFields["stock_status"]) ?? "instock"),
    manage_stock: inventory?.manageStock ?? false,
    images: images.map((i) => i.url),
    categories: (categories ?? [])
      .map((c) => c.name.trim().toLowerCase())
      .filter((n) => n.length > 0)
      .sort(),
  };
}

// Tilsvarende — pakk Woo-svaret slik vi sammenligner det. Vi normaliserer
// pris (Woo bruker decimal-strenger) og bilder (kun src).
export function extractPushFieldsFromWoo(resp: WooProductResponse): ProductPushFields {
  return {
    name: (resp as { name?: string }).name ?? "",
    slug: resp.slug ?? "",
    description: resp.description ?? "",
    regular_price: resp.regular_price ?? "",
    sale_price: resp.sale_price ?? "",
    sku: resp.sku ?? "",
    stock_quantity:
      typeof (resp as { stock_quantity?: number }).stock_quantity === "number"
        ? (resp as { stock_quantity: number }).stock_quantity
        : 0,
    stock_status:
      ((resp as { stock_status?: ProductPushFields["stock_status"] }).stock_status) ?? "instock",
    manage_stock: (resp as { manage_stock?: boolean }).manage_stock ?? false,
    images: Array.isArray((resp as { images?: Array<{ src: string }> }).images)
      ? (resp as { images: Array<{ src: string }> }).images.map((i) => i.src)
      : [],
    categories: Array.isArray((resp as { categories?: Array<{ name?: string }> }).categories)
      ? (resp as { categories: Array<{ name?: string }> }).categories
          .map((c) => (c.name ?? "").trim().toLowerCase())
          .filter((n) => n.length > 0)
          .sort()
      : [],
  };
}

export function checksumFields(fields: ProductPushFields): string {
  // Stabil JSON-serialisering — sorter nøkler for å unngå falske diffs
  // hvis Woo returnerer feltene i annen rekkefølge.
  const stable = JSON.stringify(fields, Object.keys(fields).sort());
  return createHash("sha256").update(stable).digest("hex");
}

export function diffFields(
  ours: ProductPushFields,
  theirs: ProductPushFields,
): string[] {
  const changed: string[] = [];
  for (const key of Object.keys(ours) as Array<keyof ProductPushFields>) {
    const a = JSON.stringify(ours[key]);
    const b = JSON.stringify(theirs[key]);
    if (a !== b) changed.push(key);
  }
  return changed;
}

// Ren beslutnings-funksjon — gitt nåværende state og en fersk Woo-snapshot
// returnerer den hva vi bør gjøre. Trekkes ut slik at hele konflikt-flyten
// kan testes uten DB eller HTTP.
export type PushAction =
  | { action: "create" }
  | { action: "update" }
  | { action: "noop" }
  | { action: "conflict"; conflictFields: string[]; theirChecksum: string };

export function decidePushAction(input: {
  hasWooProductId: boolean;
  ourFields: ProductPushFields;
  lastWooChecksum: string | null;
  liveWooFields: ProductPushFields | null;
  forceOverwrite: boolean;
}): PushAction {
  const { hasWooProductId, ourFields, lastWooChecksum, liveWooFields, forceOverwrite } = input;
  if (!hasWooProductId) return { action: "create" };
  if (forceOverwrite || !lastWooChecksum || !liveWooFields) {
    return { action: "update" };
  }
  const theirChecksum = checksumFields(liveWooFields);
  if (theirChecksum === lastWooChecksum) {
    // Woo har ikke endret seg siden sist push — fritt frem.
    return { action: "update" };
  }
  // Woo HAR endret seg utenfor MatrixCORE. Hvis våre felter er identiske
  // med Woo's nye verdier (dvs. brukerens lokale endring tilfeldigvis
  // matcher) er det ingen ekte konflikt — bare oppdater baseline.
  if (checksumFields(ourFields) === theirChecksum) {
    return { action: "noop" };
  }
  return {
    action: "conflict",
    conflictFields: diffFields(ourFields, liveWooFields),
    theirChecksum,
  };
}

function toWooPayload(fields: ProductPushFields): WooProductPayload {
  const payload: WooProductPayload = {
    name: fields.name,
    slug: fields.slug,
    description: fields.description,
    regular_price: fields.regular_price,
    sku: fields.sku,
    manage_stock: fields.manage_stock,
    stock_quantity: fields.stock_quantity,
    stock_status: fields.stock_status,
    images: fields.images.map((src, i) => ({ src, position: i })),
    categories: fields.categories.map((name) => ({ name })),
  };
  if (fields.sale_price) payload.sale_price = fields.sale_price;
  return payload;
}

interface LoadedProduct {
  product: typeof products.$inferSelect;
  inventory: typeof productInventory.$inferSelect | null;
  images: Array<{ url: string }>;
  categories: Array<{ name: string }>;
}

async function loadProductBundle(productId: string): Promise<LoadedProduct | null> {
  const [prod] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  if (!prod) return null;
  const [inv] = await db
    .select()
    .from(productInventory)
    .where(eq(productInventory.productId, productId))
    .limit(1);
  const imgs = await db
    .select({ url: productImages.url, sortOrder: productImages.sortOrder })
    .from(productImages)
    .where(and(eq(productImages.productId, productId), isNull(productImages.deletedAt)))
    .orderBy(productImages.sortOrder);
  const cats = await db
    .select({ name: productCategories.name })
    .from(productCategoryAssignments)
    .innerJoin(
      productCategories,
      eq(productCategories.id, productCategoryAssignments.categoryId),
    )
    .where(eq(productCategoryAssignments.productId, productId));
  return {
    product: prod,
    inventory: inv ?? null,
    images: imgs.map((i) => ({ url: i.url })),
    categories: cats.map((c) => ({ name: c.name })),
  };
}

export interface PushOneOptions {
  // Hvis true, ignorer eksisterende konflikt og overskriv Woo med våre
  // verdier. Brukes av admin "overskriv"-knappen.
  forceOverwrite?: boolean;
  // Injiserbar Woo-klient for testing. Default = ekte outbound.ts.
  wooClient?: WooClient;
}

export interface PushOneResult {
  status: "pushed" | "conflict" | "skipped" | "error" | "created";
  wooProductId?: string | null;
  conflictFields?: string[];
  error?: string;
}

export async function pushProductToSite(
  siteId: string,
  productId: string,
  opts: PushOneOptions = {},
): Promise<PushOneResult> {
  const woo = opts.wooClient ?? defaultWooClient;
  const bundle = await loadProductBundle(productId);
  if (!bundle) {
    return { status: "error", error: "Produkt finnes ikke" };
  }

  const fields = buildPushFields({
    product: bundle.product,
    inventory: bundle.inventory,
    images: bundle.images,
    categories: bundle.categories,
  });
  const ourChecksum = checksumFields(fields);

  const [stateRow] = await db
    .select()
    .from(wooProductSyncState)
    .where(
      and(
        eq(wooProductSyncState.siteId, siteId),
        eq(wooProductSyncState.productId, productId),
      ),
    )
    .limit(1);

  // Finn / opprett Woo-rad.
  let wooProductId = stateRow?.wooProductId ?? null;
  if (!wooProductId && fields.sku) {
    try {
      const existing = await woo.findBySku(siteId, fields.sku);
      if (existing) wooProductId = String(existing.id);
    } catch (err) {
      logger.warn(TAG, "SKU-oppslag feilet, fortsetter med opprettelse", {
        siteId,
        productId,
        sku: fields.sku,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  try {
    if (!wooProductId) {
      // Ingen Woo-rad ennå — POST.
      const created = await woo.createProduct(siteId, toWooPayload(fields));
      const wooFields = extractPushFieldsFromWoo(created);
      const wooChecksum = checksumFields(wooFields);
      await upsertState({
        siteId,
        productId,
        wooProductId: String(created.id),
        lastPushedChecksum: ourChecksum,
        lastWooChecksum: wooChecksum,
        lastPushedAt: new Date(),
        lastPushStatus: "pushed",
        lastPushError: null,
        conflictDetectedAt: null,
        conflictData: null,
      });
      return { status: "created", wooProductId: String(created.id) };
    }

    // Konflikt-deteksjon — kun hvis vi tidligere har pushet OG vi ikke
    // tvinger overstyring.
    if (!opts.forceOverwrite && stateRow?.lastWooChecksum) {
      const current = await woo.fetchProduct(siteId, wooProductId);
      if (current) {
        const theirFields = extractPushFieldsFromWoo(current);
        const theirChecksum = checksumFields(theirFields);
        if (theirChecksum !== stateRow.lastWooChecksum) {
          // Woo har endret seg siden sist. Sjekk om vår oppdatering
          // faktisk er en endring — hvis våre verdier matcher Woo's
          // (samme conf-fields-checksum), trenger vi ikke å løse noe.
          const ourChecksumVsTheirs = checksumFields(fields);
          if (ourChecksumVsTheirs !== theirChecksum) {
            const conflictFields = diffFields(fields, theirFields);
            await upsertState({
              siteId,
              productId,
              wooProductId,
              lastPushedChecksum: stateRow.lastPushedChecksum ?? null,
              lastWooChecksum: stateRow.lastWooChecksum ?? null,
              lastPushedAt: stateRow.lastPushedAt ?? null,
              lastPushStatus: "conflict",
              lastPushError: null,
              conflictDetectedAt: new Date(),
              conflictData: {
                ours: fields,
                theirs: theirFields,
                fields: conflictFields,
              },
            });
            logger.warn(TAG, "Konflikt — Woo endret utenfor MatrixCORE", {
              siteId,
              productId,
              wooProductId,
              fields: conflictFields,
            });
            return { status: "conflict", wooProductId, conflictFields };
          }
        }
      }
    }

    // Ingen konflikt — PUT.
    const updated = await woo.updateProduct(siteId, wooProductId, toWooPayload(fields));
    const wooFields = extractPushFieldsFromWoo(updated);
    const wooChecksum = checksumFields(wooFields);
    await upsertState({
      siteId,
      productId,
      wooProductId,
      lastPushedChecksum: ourChecksum,
      lastWooChecksum: wooChecksum,
      lastPushedAt: new Date(),
      lastPushStatus: "pushed",
      lastPushError: null,
      conflictDetectedAt: null,
      conflictData: null,
    });
    return { status: "pushed", wooProductId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await upsertState({
      siteId,
      productId,
      wooProductId,
      lastPushedChecksum: stateRow?.lastPushedChecksum ?? null,
      lastWooChecksum: stateRow?.lastWooChecksum ?? null,
      lastPushedAt: stateRow?.lastPushedAt ?? null,
      lastPushStatus: "error",
      lastPushError: msg.slice(0, 500),
      conflictDetectedAt: stateRow?.conflictDetectedAt ?? null,
      conflictData: stateRow?.conflictData ?? null,
    });
    logger.error(TAG, "Push feilet", { siteId, productId, error: msg });
    return { status: "error", wooProductId, error: msg };
  }
}

async function upsertState(values: {
  siteId: string;
  productId: string;
  wooProductId: string | null;
  lastPushedChecksum: string | null;
  lastWooChecksum: string | null;
  lastPushedAt: Date | null;
  lastPushStatus: string | null;
  lastPushError: string | null;
  conflictDetectedAt: Date | null;
  conflictData: unknown;
}): Promise<void> {
  await db
    .insert(wooProductSyncState)
    .values({
      siteId: values.siteId,
      productId: values.productId,
      wooProductId: values.wooProductId,
      lastPushedChecksum: values.lastPushedChecksum,
      lastWooChecksum: values.lastWooChecksum,
      lastPushedAt: values.lastPushedAt,
      lastPushStatus: values.lastPushStatus,
      lastPushError: values.lastPushError,
      conflictDetectedAt: values.conflictDetectedAt,
      // Drizzle aksepterer ukjent JSON via sql tagging — sender direkte.
      conflictData: values.conflictData as never,
    })
    .onConflictDoUpdate({
      target: [wooProductSyncState.siteId, wooProductSyncState.productId],
      set: {
        wooProductId: values.wooProductId,
        lastPushedChecksum: values.lastPushedChecksum,
        lastWooChecksum: values.lastWooChecksum,
        lastPushedAt: values.lastPushedAt,
        lastPushStatus: values.lastPushStatus,
        lastPushError: values.lastPushError,
        conflictDetectedAt: values.conflictDetectedAt,
        conflictData: values.conflictData as never,
        updatedAt: new Date(),
      },
    });
}

// Listing av aktive master-modus-sites (driver scheduler-jobben).
export async function listMasterSites(): Promise<Array<{ id: string; name: string }>> {
  return db
    .select({ id: sites.id, name: sites.name })
    .from(sites)
    .where(
      and(
        eq(sites.siteType, "woocommerce"),
        eq(sites.isActive, true),
        eq(sites.wooSyncMode, "master"),
      ),
    );
}

export interface DeltaPushSummary {
  siteId: string;
  scanned: number;
  pushed: number;
  created: number;
  conflicts: number;
  errors: number;
  skipped: number;
}

// Plukk produkter endret siden siste push for en site og push dem.
// Bruker `products.updatedAt > state.lastPushedAt` som delta-signal.
// Limit beskytter mot å overbelaste Woo ved første kjøring etter at
// master-modus aktiveres for en stor katalog.
export async function pushDeltaForSite(
  siteId: string,
  opts: { limit?: number; wooClient?: WooClient } = {},
): Promise<DeltaPushSummary> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 500));
  const summary: DeltaPushSummary = {
    siteId,
    scanned: 0,
    pushed: 0,
    created: 0,
    conflicts: 0,
    errors: 0,
    skipped: 0,
  };

  // Kandidat-produkter: enten har de aldri blitt pushet (LEFT JOIN NULL)
  // eller GREATEST(products.updated_at, product_inventory.updated_at) >
  // state.last_pushed_at. Vi tar med inventory.updated_at fordi
  // pris-/lager-endringer skjer i product_inventory uten å nødvendigvis
  // bumpe products.updated_at — uten dette ville rene lager- eller
  // pris-endringer aldri trigge en push. Vi hopper over produkter som
  // har åpen konflikt (status='conflict' OG ikke force).
  const rows = await db
    .select({
      productId: products.id,
      productUpdatedAt: products.updatedAt,
      inventoryUpdatedAt: productInventory.updatedAt,
      stateId: wooProductSyncState.id,
      stateUpdatedAt: wooProductSyncState.lastPushedAt,
      stateStatus: wooProductSyncState.lastPushStatus,
    })
    .from(products)
    .leftJoin(productInventory, eq(productInventory.productId, products.id))
    .leftJoin(
      wooProductSyncState,
      and(
        eq(wooProductSyncState.productId, products.id),
        eq(wooProductSyncState.siteId, siteId),
      ),
    )
    .where(
      sql`${products.status} = 'active' AND (
        ${wooProductSyncState.id} IS NULL
        OR (${wooProductSyncState.lastPushedAt} IS NULL)
        OR (GREATEST(
              ${products.updatedAt},
              COALESCE(${productInventory.updatedAt}, ${products.updatedAt})
            ) > ${wooProductSyncState.lastPushedAt})
      )`,
    )
    .orderBy(desc(products.updatedAt))
    .limit(limit);

  for (const row of rows) {
    summary.scanned += 1;
    if (row.stateStatus === "conflict") {
      summary.skipped += 1;
      continue;
    }
    const result = await pushProductToSite(siteId, row.productId, {
      wooClient: opts.wooClient,
    });
    if (result.status === "pushed") summary.pushed += 1;
    else if (result.status === "created") {
      summary.created += 1;
      summary.pushed += 1;
    } else if (result.status === "conflict") summary.conflicts += 1;
    else if (result.status === "error") summary.errors += 1;
    else summary.skipped += 1;
  }

  return summary;
}

// Bulk-resync: ignorerer delta, går gjennom alle aktive produkter (eller
// utvalg) og pusher uten å overstyre konflikter (med mindre force=true).
export async function bulkResync(
  siteId: string,
  opts: { productIds?: string[]; force?: boolean; limit?: number; wooClient?: WooClient } = {},
): Promise<DeltaPushSummary> {
  const startedAt = new Date();
  const [logRow] = await db
    .insert(wooSyncLog)
    .values({
      syncType: opts.productIds ? "woo_push_bulk_partial" : "woo_push_bulk",
      status: "running",
    })
    .returning();

  const limit = Math.max(1, Math.min(opts.limit ?? 1000, 5000));
  const summary: DeltaPushSummary = {
    siteId,
    scanned: 0,
    pushed: 0,
    created: 0,
    conflicts: 0,
    errors: 0,
    skipped: 0,
  };

  try {
    let productIds = opts.productIds;
    if (!productIds || productIds.length === 0) {
      const rows = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.status, "active"))
        .limit(limit);
      productIds = rows.map((r) => r.id);
    }

    for (const pid of productIds) {
      summary.scanned += 1;
      const result = await pushProductToSite(siteId, pid, {
        forceOverwrite: !!opts.force,
        wooClient: opts.wooClient,
      });
      if (result.status === "pushed") summary.pushed += 1;
      else if (result.status === "created") {
        summary.created += 1;
        summary.pushed += 1;
      } else if (result.status === "conflict") summary.conflicts += 1;
      else if (result.status === "error") summary.errors += 1;
      else summary.skipped += 1;
    }

    const completedAt = new Date();
    await db
      .update(wooSyncLog)
      .set({
        status: summary.errors > 0 && summary.pushed === 0 ? "failed" : "success",
        recordsProcessed: summary.scanned,
        recordsCreated: summary.created,
        recordsUpdated: summary.pushed - summary.created,
        errors:
          summary.errors > 0
            ? `${summary.errors} feilet, ${summary.conflicts} konflikt(er)`
            : summary.conflicts > 0
            ? `${summary.conflicts} konflikt(er)`
            : null,
        completedAt,
        duration: completedAt.getTime() - startedAt.getTime(),
      })
      .where(eq(wooSyncLog.id, logRow.id));
    return summary;
  } catch (error) {
    const completedAt = new Date();
    const msg = error instanceof Error ? error.message : String(error);
    await db
      .update(wooSyncLog)
      .set({
        status: "failed",
        recordsProcessed: summary.scanned,
        recordsCreated: summary.created,
        recordsUpdated: summary.pushed - summary.created,
        errors: msg,
        completedAt,
        duration: completedAt.getTime() - startedAt.getTime(),
      })
      .where(eq(wooSyncLog.id, logRow.id));
    throw error;
  }
}

export interface SitePushStatus {
  siteId: string;
  siteName: string;
  wooSyncMode: string;
  lastPushedAt: Date | null;
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
  pushedTotal: number;
}

export async function getSitePushStatus(): Promise<SitePushStatus[]> {
  const siteRows = await db
    .select({
      id: sites.id,
      name: sites.name,
      wooSyncMode: sites.wooSyncMode,
    })
    .from(sites)
    .where(and(eq(sites.siteType, "woocommerce"), eq(sites.isActive, true)));

  const out: SitePushStatus[] = [];
  for (const s of siteRows) {
    const [agg] = await db
      .select({
        lastPushedAt: sql<Date | null>`MAX(${wooProductSyncState.lastPushedAt})`,
        conflictCount: sql<number>`COUNT(*) FILTER (WHERE ${wooProductSyncState.conflictDetectedAt} IS NOT NULL)`,
        errorCount: sql<number>`COUNT(*) FILTER (WHERE ${wooProductSyncState.lastPushStatus} = 'error')`,
        pushedTotal: sql<number>`COUNT(*) FILTER (WHERE ${wooProductSyncState.lastPushedAt} IS NOT NULL)`,
      })
      .from(wooProductSyncState)
      .where(eq(wooProductSyncState.siteId, s.id));

    // Pending = aktive produkter uten (eller eldre enn) state.
    const [pending] = await db
      .select({
        cnt: sql<number>`COUNT(*)`,
      })
      .from(products)
      .leftJoin(
        wooProductSyncState,
        and(
          eq(wooProductSyncState.productId, products.id),
          eq(wooProductSyncState.siteId, s.id),
        ),
      )
      .where(
        sql`${products.status} = 'active' AND (
          ${wooProductSyncState.id} IS NULL
          OR ${wooProductSyncState.lastPushedAt} IS NULL
          OR ${products.updatedAt} > ${wooProductSyncState.lastPushedAt}
        )`,
      );

    out.push({
      siteId: s.id,
      siteName: s.name,
      wooSyncMode: s.wooSyncMode ?? "consumer",
      lastPushedAt: agg?.lastPushedAt ?? null,
      pendingCount: Number(pending?.cnt ?? 0),
      conflictCount: Number(agg?.conflictCount ?? 0),
      errorCount: Number(agg?.errorCount ?? 0),
      pushedTotal: Number(agg?.pushedTotal ?? 0),
    });
  }
  return out;
}

export interface ConflictEntry {
  id: string;
  siteId: string;
  productId: string;
  wooProductId: string | null;
  conflictDetectedAt: Date | null;
  conflictData: unknown;
  productName: string | null;
  productSlug: string | null;
}

export async function listConflicts(siteId?: string, limit = 50): Promise<ConflictEntry[]> {
  const filters = [isNotNull(wooProductSyncState.conflictDetectedAt)];
  if (siteId) filters.push(eq(wooProductSyncState.siteId, siteId));
  const rows = await db
    .select({
      id: wooProductSyncState.id,
      siteId: wooProductSyncState.siteId,
      productId: wooProductSyncState.productId,
      wooProductId: wooProductSyncState.wooProductId,
      conflictDetectedAt: wooProductSyncState.conflictDetectedAt,
      conflictData: wooProductSyncState.conflictData,
      productName: products.name,
      productSlug: products.slug,
    })
    .from(wooProductSyncState)
    .leftJoin(products, eq(products.id, wooProductSyncState.productId))
    .where(and(...filters))
    .orderBy(desc(wooProductSyncState.conflictDetectedAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    siteId: r.siteId,
    productId: r.productId,
    wooProductId: r.wooProductId,
    conflictDetectedAt: r.conflictDetectedAt,
    conflictData: r.conflictData,
    productName: r.productName,
    productSlug: r.productSlug,
  }));
}

export type ConflictResolution = "keep_external" | "overwrite";

export async function resolveConflict(
  conflictId: string,
  resolution: ConflictResolution,
  opts: { wooClient?: WooClient } = {},
): Promise<PushOneResult> {
  const [state] = await db
    .select()
    .from(wooProductSyncState)
    .where(eq(wooProductSyncState.id, conflictId))
    .limit(1);
  if (!state) {
    return { status: "error", error: "Konflikt finnes ikke" };
  }
  if (!state.conflictDetectedAt) {
    return { status: "skipped", error: "Ingen åpen konflikt" };
  }

  if (resolution === "keep_external") {
    // Aksepter Woo's verdier som sannhet. Kritisk: vi MÅ advance
    // `lastPushedAt` til nå og sette `lastPushedChecksum` til checksum
    // av "theirs" (Woo's verdier). Hvis vi bare nullstiller konflikten
    // uten å oppdatere baseline ville neste delta-jobb plukke produktet
    // (`products.updatedAt > lastPushedAt = en gammel verdi`) og pushe
    // våre lokale felter — og dermed overskrive akkurat de eksterne
    // verdiene admin nettopp valgte å beholde. Etter denne oppdateringen
    // pauses delta-push for produktet inntil noen endrer det lokalt
    // (`products.updatedAt > now()`).
    const conflictData = state.conflictData as
      | { theirs?: ProductPushFields }
      | null;
    const theirs = conflictData?.theirs;
    const theirsChecksum = theirs
      ? checksumFields(theirs)
      : state.lastWooChecksum;
    const now = new Date();
    await db
      .update(wooProductSyncState)
      .set({
        conflictDetectedAt: null,
        conflictData: null,
        lastWooChecksum: theirsChecksum,
        // Baselin = Woo's verdier slik at delta-detektor ser dem som
        // "det vi sist pushet" og lar produktet være i fred.
        lastPushedChecksum: theirsChecksum,
        lastPushedAt: now,
        lastPushStatus: "resolved_keep_external",
        lastPushError: null,
        updatedAt: now,
      })
      .where(eq(wooProductSyncState.id, conflictId));
    return { status: "skipped", wooProductId: state.wooProductId };
  }

  // Overwrite — kjør push på nytt med forceOverwrite.
  return pushProductToSite(state.siteId, state.productId, {
    forceOverwrite: true,
    wooClient: opts.wooClient,
  });
}
