// Task #1561 — Felles helper for å hente primær-bilde-URL for produkter
// brukt på tvers av admin-lister (ordre, lager, innkjøp). Bygger ett
// SQL-spørring per kall (ikke N+1) og returnerer Map som kallere kan
// slå opp produkt-id eller SKU mot.
//
// Sortering matcher fetchProductImages i storefront-storage og
// /api/admin/products: isPrimary DESC, sortOrder ASC, createdAt ASC.

import { db } from "../db";
import { sql, inArray, and, isNull } from "drizzle-orm";
import { productImages, productInventory } from "@shared/schema";

type Pick = { url: string; isPrimary: boolean; sortOrder: number; createdAt: number };

function isBetter(next: Pick, cur: Pick): boolean {
  if (next.isPrimary !== cur.isPrimary) return next.isPrimary && !cur.isPrimary;
  if (next.sortOrder !== cur.sortOrder) return next.sortOrder < cur.sortOrder;
  return next.createdAt < cur.createdAt;
}

function pickPrimary(
  rows: Array<{ productId: string; url: string; isPrimary: boolean; sortOrder: number; createdAt: Date | string | null }>,
): Map<string, string> {
  const grouped = new Map<string, Pick>();
  for (const img of rows) {
    const next: Pick = {
      url: img.url,
      isPrimary: img.isPrimary,
      sortOrder: img.sortOrder,
      createdAt: img.createdAt instanceof Date ? img.createdAt.getTime() : (img.createdAt ? new Date(img.createdAt).getTime() : 0),
    };
    const cur = grouped.get(img.productId);
    if (!cur || isBetter(next, cur)) grouped.set(img.productId, next);
  }
  return new Map(Array.from(grouped.entries()).map(([k, v]) => [k, v.url]));
}

export async function getPrimaryImageMapByProductIds(
  ids: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, string>> {
  const clean = Array.from(new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0)));
  if (clean.length === 0) return new Map();
  const rows = await db.select({
    productId: productImages.productId,
    url: productImages.url,
    isPrimary: productImages.isPrimary,
    sortOrder: productImages.sortOrder,
    createdAt: productImages.createdAt,
  }).from(productImages)
    // Task #1884 — soft-delete: ignorer slettede bilder i primær-oppslag.
    .where(and(inArray(productImages.productId, clean), isNull(productImages.deletedAt)));
  return pickPrimary(rows);
}

export async function getPrimaryImageMapBySkus(
  skus: ReadonlyArray<string | null | undefined>,
): Promise<Map<string, string>> {
  const clean = Array.from(new Set(skus.filter((x): x is string => typeof x === "string" && x.length > 0)));
  if (clean.length === 0) return new Map();
  // Slå opp productId via product_inventory.sku → product_images.product_id.
  // Returnerer en Map<sku, url>.
  const rows = await db.execute(sql`
    SELECT pi.sku AS sku, im.url AS url, im.is_primary AS is_primary,
           im.sort_order AS sort_order, im.created_at AS created_at
    FROM ${productInventory} pi
    JOIN ${productImages} im ON im.product_id = pi.product_id
    WHERE pi.sku IN (${sql.join(clean.map((s) => sql`${s}`), sql`, `)})
      AND pi.product_id IS NOT NULL
      AND im.deleted_at IS NULL
  `);
  type Raw = { sku: string; url: string; is_primary: boolean; sort_order: number; created_at: Date | string | null };
  const grouped = new Map<string, Pick>();
  for (const r of rows.rows as Raw[]) {
    const next: Pick = {
      url: r.url,
      isPrimary: !!r.is_primary,
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: r.created_at instanceof Date ? r.created_at.getTime() : (r.created_at ? new Date(r.created_at).getTime() : 0),
    };
    const cur = grouped.get(r.sku);
    if (!cur || isBetter(next, cur)) grouped.set(r.sku, next);
  }
  return new Map(Array.from(grouped.entries()).map(([k, v]) => [k, v.url]));
}
