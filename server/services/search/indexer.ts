// Task #2303 — Søke-indekserer.
//
// Bygger og oppdaterer Typesense-indekser pr tenant for produkter,
// artikler og kategorier. Når Typesense ikke er konfigurert (workspace
// uten `TYPESENSE_HOST`) faller vi tilbake på Postgres-FTS som
// allerede dekker storefront-søket — da brukes denne tjenesten kun
// til å vedlikeholde `search_indexes`-katalogen.
//
// Real-time indeksering: kall `enqueueProductIndex(productId)` etter
// produkt-mutasjon i admin-routen. Indeksering kjøres asynkront i en
// debouncet kø (hindrer trampling under bulk-import).

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { getTypesenseConfig, isTypesenseEnabled, tenantIndexName, typesenseRequest } from "./typesense-client";
import { searchIndexes } from "@shared/schema/search-recommendations";

const TAG = "SearchIndexer";

let ensurePromise: Promise<void> | null = null;

export async function ensureSearchIndexesTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS search_indexes (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR,
          index_name TEXT NOT NULL,
          document_type TEXT NOT NULL,
          transport TEXT NOT NULL DEFAULT 'postgres-fts',
          document_count INTEGER NOT NULL DEFAULT 0,
          last_rebuilt_at TIMESTAMP,
          last_error_at TIMESTAMP,
          last_error_message TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS search_indexes_tenant_type_idx
        ON search_indexes (COALESCE(tenant_id, ''), document_type)
      `);
    } catch (err) {
      logger.warn(TAG, "ensureSearchIndexesTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

interface ProductIndexDoc {
  id: string;
  name: string;
  description: string;
  brand_id: string;
  category_ids: string[];
  category_slugs: string[];
  front_ids: string[];
  price_ore: number;
  in_stock: boolean;
  tags: string[];
  popularity_score: number;
}

interface CountsRow extends Record<string, unknown> { c: number }

async function fetchProductDocs(tenantId: string | null, limit?: number, offset?: number): Promise<ProductIndexDoc[]> {
  const tenantFilter = tenantId ? sql`AND p.tenant_id = ${tenantId}` : sql``;
  const lim = limit && limit > 0 ? sql`LIMIT ${limit}` : sql``;
  const off = offset && offset > 0 ? sql`OFFSET ${offset}` : sql``;
  const result = await db.execute<ProductIndexDoc & Record<string, unknown>>(sql`
    SELECT
      p.id,
      p.name,
      COALESCE(p.description, '') AS description,
      COALESCE(p.brand_id, '') AS brand_id,
      COALESCE(
        (SELECT array_agg(pca.category_id) FROM product_category_assignments pca WHERE pca.product_id = p.id),
        ARRAY[]::text[]
      ) AS category_ids,
      COALESCE(
        (SELECT array_agg(pc.slug)
           FROM product_category_assignments pca
           INNER JOIN product_categories pc ON pc.id = pca.category_id
           WHERE pca.product_id = p.id AND pc.slug IS NOT NULL),
        ARRAY[]::text[]
      ) AS category_slugs,
      COALESCE(
        (SELECT array_agg(fp.front_id) FROM front_products fp WHERE fp.product_id = p.id),
        ARRAY[]::text[]
      ) AS front_ids,
      COALESCE(p.base_price_ore, 0) AS price_ore,
      EXISTS(
        SELECT 1 FROM product_inventory inv
        WHERE inv.product_id = p.id AND inv.stock_qty > 0
      ) AS in_stock,
      ARRAY[]::text[] AS tags,
      0 AS popularity_score
    FROM products p
    WHERE p.status = 'active' ${tenantFilter}
    ORDER BY p.id
    ${lim} ${off}
  `);
  return result.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    description: String(r.description ?? ""),
    brand_id: String(r.brand_id ?? ""),
    category_ids: Array.isArray(r.category_ids) ? r.category_ids.map(String) : [],
    category_slugs: Array.isArray((r as Record<string, unknown>).category_slugs)
      ? ((r as Record<string, unknown>).category_slugs as unknown[]).map(String)
      : [],
    front_ids: Array.isArray(r.front_ids) ? r.front_ids.map(String) : [],
    price_ore: Number(r.price_ore ?? 0),
    in_stock: Boolean(r.in_stock),
    tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
    popularity_score: Number(r.popularity_score ?? 0),
  }));
}

const PRODUCT_SCHEMA = (name: string) => ({
  name,
  fields: [
    { name: "id", type: "string" },
    { name: "name", type: "string", locale: "no" },
    { name: "description", type: "string", locale: "no", optional: true },
    { name: "brand_id", type: "string", facet: true, optional: true },
    { name: "category_ids", type: "string[]", facet: true, optional: true },
    { name: "category_slugs", type: "string[]", facet: true, optional: true },
    { name: "front_ids", type: "string[]", facet: true, optional: true },
    { name: "price_ore", type: "int32", facet: true, optional: true },
    { name: "in_stock", type: "bool", facet: true, optional: true },
    { name: "tags", type: "string[]", facet: true, optional: true },
    { name: "popularity_score", type: "int32", optional: true },
  ],
  default_sorting_field: "popularity_score",
});

async function ensureCollection(name: string): Promise<boolean> {
  const head = await typesenseRequest("GET", `/collections/${encodeURIComponent(name)}`);
  if (head.ok) return true;
  const created = await typesenseRequest("POST", "/collections", PRODUCT_SCHEMA(name));
  return created.ok;
}

export interface IndexResult {
  indexed: number;
  failed: number;
  transport: "typesense" | "postgres-fts";
}

/**
 * Full re-indeksering for én tenant. Idempotent — kjør så ofte du
 * vil. I Postgres-FTS-modus er dette en no-op (FTS-vektoren
 * vedlikeholdes av `ensureStorefrontSearchInfra`-triggeren).
 */
export async function rebuildProductIndex(tenantId: string | null): Promise<IndexResult> {
  await ensureSearchIndexesTable();
  const indexName = tenantIndexName(tenantId, "products");
  if (!isTypesenseEnabled()) {
    const docs = await fetchProductDocs(tenantId);
    await upsertCatalogRow(tenantId, indexName, "products", "postgres-fts", docs.length, null);
    return { indexed: docs.length, failed: 0, transport: "postgres-fts" };
  }
  const ok = await ensureCollection(indexName);
  if (!ok) {
    await upsertCatalogRow(tenantId, indexName, "products", "typesense", 0, "ensure_collection_failed");
    return { indexed: 0, failed: 1, transport: "typesense" };
  }
  // Bulk via JSONL-import for å unngå mange round-trips.
  const PAGE = 500;
  let offset = 0;
  let indexed = 0;
  let failed = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const batch = await fetchProductDocs(tenantId, PAGE, offset);
    if (batch.length === 0) break;
    const jsonl = batch.map((d) => JSON.stringify(d)).join("\n");
    const cfg = getTypesenseConfig()!;
    try {
      const res = await fetch(`${cfg.protocol}://${cfg.host}:${cfg.port}/collections/${encodeURIComponent(indexName)}/documents/import?action=upsert`, {
        method: "POST",
        headers: { "X-TYPESENSE-API-KEY": cfg.apiKey, "Content-Type": "text/plain" },
        body: jsonl,
      });
      if (res.ok) {
        const txt = await res.text();
        for (const line of txt.split("\n")) {
          if (!line.trim()) continue;
          try {
            const j = JSON.parse(line) as { success?: boolean };
            if (j.success) indexed += 1; else failed += 1;
          } catch { failed += 1; }
        }
      } else {
        failed += batch.length;
      }
    } catch (err) {
      logger.warn(TAG, "import-batch feilet", { err: String(err) });
      failed += batch.length;
    }
    offset += PAGE;
    if (batch.length < PAGE) break;
  }
  await upsertCatalogRow(tenantId, indexName, "products", "typesense", indexed, failed > 0 ? `failed=${failed}` : null);
  return { indexed, failed, transport: "typesense" };
}

async function upsertCatalogRow(
  tenantId: string | null,
  indexName: string,
  documentType: string,
  transport: string,
  count: number,
  errorMessage: string | null,
): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO search_indexes (tenant_id, index_name, document_type, transport, document_count, last_rebuilt_at, last_error_at, last_error_message)
      VALUES (${tenantId}, ${indexName}, ${documentType}, ${transport}, ${count}, NOW(), ${errorMessage ? sql`NOW()` : sql`NULL`}, ${errorMessage})
      ON CONFLICT ((COALESCE(tenant_id, '')), document_type) DO UPDATE SET
        index_name = EXCLUDED.index_name,
        transport = EXCLUDED.transport,
        document_count = EXCLUDED.document_count,
        last_rebuilt_at = EXCLUDED.last_rebuilt_at,
        last_error_at = EXCLUDED.last_error_at,
        last_error_message = EXCLUDED.last_error_message
    `);
  } catch (err) {
    logger.warn(TAG, "upsertCatalogRow feilet", { err: String(err) });
  }
}

// ---------------------------------------------------------------------
// Real-time event-drevet indeksering.
//
// Vi debouncer per (productId) i 500 ms slik at en bulk-mutasjon (PIM
// CSV-import, 500 produkter på 1 s) ikke trigger 500 enkelt-upserts.
// ---------------------------------------------------------------------

const pendingProductIds = new Map<string, NodeJS.Timeout>();
const DEBOUNCE_MS = 500;

export function enqueueProductIndex(productId: string): void {
  if (!productId) return;
  const existing = pendingProductIds.get(productId);
  if (existing) clearTimeout(existing);
  const t = setTimeout(() => {
    pendingProductIds.delete(productId);
    void indexSingleProduct(productId).catch((err) => {
      logger.warn(TAG, "indexSingleProduct feilet", { productId, err: String(err) });
    });
  }, DEBOUNCE_MS);
  pendingProductIds.set(productId, t);
}

async function indexSingleProduct(productId: string): Promise<void> {
  if (!isTypesenseEnabled()) return; // Postgres-FTS oppdateres av trigger
  // Hent tenant for produktet
  const r = await db.execute<{ tenant_id: string | null } & Record<string, unknown>>(sql`
    SELECT tenant_id FROM products WHERE id = ${productId}
  `);
  const tenantId = (r.rows[0]?.tenant_id as string | null) ?? null;
  const docs = await fetchProductDocs(tenantId).then((all) => all.filter((d) => d.id === productId));
  if (docs.length === 0) {
    // Produkt slettet/inactive → fjern fra indeks
    const indexName = tenantIndexName(tenantId, "products");
    await typesenseRequest("DELETE", `/collections/${encodeURIComponent(indexName)}/documents/${encodeURIComponent(productId)}`);
    return;
  }
  const indexName = tenantIndexName(tenantId, "products");
  await ensureCollection(indexName);
  await typesenseRequest("POST", `/collections/${encodeURIComponent(indexName)}/documents?action=upsert`, docs[0]);
}

export async function getSearchIndexCatalog(): Promise<Array<{
  tenantId: string | null;
  indexName: string;
  documentType: string;
  transport: string;
  documentCount: number;
  lastRebuiltAt: Date | null;
  lastErrorMessage: string | null;
}>> {
  await ensureSearchIndexesTable();
  const r = await db.execute<Record<string, unknown>>(sql`
    SELECT tenant_id, index_name, document_type, transport, document_count, last_rebuilt_at, last_error_message
    FROM search_indexes
    ORDER BY tenant_id NULLS FIRST, document_type
  `);
  return r.rows.map((row) => ({
    tenantId: (row.tenant_id as string | null) ?? null,
    indexName: String(row.index_name ?? ""),
    documentType: String(row.document_type ?? ""),
    transport: String(row.transport ?? "postgres-fts"),
    documentCount: Number(row.document_count ?? 0),
    lastRebuiltAt: row.last_rebuilt_at ? new Date(row.last_rebuilt_at as string) : null,
    lastErrorMessage: (row.last_error_message as string | null) ?? null,
  }));
}
