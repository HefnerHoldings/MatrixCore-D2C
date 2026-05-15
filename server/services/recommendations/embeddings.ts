// Task #2303 — Produkt-embeddings for "lignende produkter".
//
// Vi bruker OpenAI `text-embedding-3-small` (1536 dim) på sammenslått
// (name + description). Vector lagres som JSON-array i `product_embeddings`.
// `source_hash` er md5(name|description|brand) — embedding regenereres
// kun når innholdet endres. Cosine-similarity beregnes i Node mot
// kandidat-pool (alle embeddings — OK opp til ~50k produkter; over
// det bør vi splitte pr brand/category).

import OpenAI from "openai";
import { createHash } from "node:crypto";
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const TAG = "ProductEmbeddings";
const MODEL = "text-embedding-3-small";
const DIM = 1536;
let ensurePromise: Promise<void> | null = null;

export async function ensureProductEmbeddingsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS product_embeddings (
          product_id VARCHAR NOT NULL,
          model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
          dim INTEGER NOT NULL,
          vector_json JSONB NOT NULL,
          source_hash TEXT NOT NULL,
          computed_at TIMESTAMP DEFAULT NOW() NOT NULL,
          PRIMARY KEY (product_id, model)
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS product_embeddings_model_idx ON product_embeddings (model)`);
    } catch (err) {
      logger.warn(TAG, "ensureProductEmbeddingsTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

interface ProductForEmbedding extends Record<string, unknown> {
  id: string;
  name: string;
  description: string | null;
  brand_id: string | null;
}

function buildSourceText(p: ProductForEmbedding): string {
  return [p.name, p.description ?? "", p.brand_id ?? ""].filter(Boolean).join("\n").slice(0, 4000);
}

function hashSource(text: string): string {
  return createHash("md5").update(text).digest("hex");
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY mangler");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const resp = await openai.embeddings.create({ model: MODEL, input: texts });
  return resp.data.map((d) => d.embedding as number[]);
}

export interface RefreshEmbeddingsResult {
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
}

export async function refreshProductEmbeddings(opts: { limit?: number; force?: boolean } = {}): Promise<RefreshEmbeddingsResult> {
  await ensureProductEmbeddingsTable();
  const result: RefreshEmbeddingsResult = { scanned: 0, updated: 0, skipped: 0, failed: 0 };
  if (!process.env.OPENAI_API_KEY) {
    logger.info(TAG, "OPENAI_API_KEY mangler — hopper over");
    return result;
  }
  const limit = opts.limit ?? 200;
  const r = await db.execute<ProductForEmbedding>(sql`
    SELECT p.id, p.name, p.description, p.brand_id
    FROM products p
    LEFT JOIN product_embeddings pe ON pe.product_id = p.id AND pe.model = ${MODEL}
    WHERE p.status = 'active'
      ${opts.force ? sql`` : sql`AND (pe.product_id IS NULL OR pe.computed_at < NOW() - INTERVAL '30 days')`}
    ORDER BY pe.computed_at NULLS FIRST
    LIMIT ${limit}
  `);
  const candidates = r.rows;
  if (candidates.length === 0) return result;

  const BATCH = 50;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const slice = candidates.slice(i, i + BATCH);
    const texts: string[] = [];
    const productHashes: { id: string; hash: string }[] = [];
    const filtered: ProductForEmbedding[] = [];
    for (const p of slice) {
      result.scanned += 1;
      const text = buildSourceText(p);
      const hash = hashSource(text);
      // Skip if existing has same hash and not forced
      if (!opts.force) {
        const existing = await db.execute<{ source_hash: string } & Record<string, unknown>>(sql`
          SELECT source_hash FROM product_embeddings WHERE product_id = ${p.id} AND model = ${MODEL}
        `);
        if (existing.rows[0]?.source_hash === hash) { result.skipped += 1; continue; }
      }
      texts.push(text);
      productHashes.push({ id: p.id, hash });
      filtered.push(p);
    }
    if (texts.length === 0) continue;
    try {
      const vectors = await embedBatch(texts);
      for (let j = 0; j < vectors.length; j += 1) {
        const v = vectors[j];
        const ph = productHashes[j];
        await db.execute(sql`
          INSERT INTO product_embeddings (product_id, model, dim, vector_json, source_hash, computed_at)
          VALUES (${ph.id}, ${MODEL}, ${v.length}, ${JSON.stringify(v)}::jsonb, ${ph.hash}, NOW())
          ON CONFLICT (product_id, model) DO UPDATE SET
            dim = EXCLUDED.dim,
            vector_json = EXCLUDED.vector_json,
            source_hash = EXCLUDED.source_hash,
            computed_at = NOW()
        `);
        result.updated += 1;
      }
    } catch (err) {
      logger.warn(TAG, "embed-batch feilet", { err: String(err), batchSize: texts.length });
      result.failed += texts.length;
    }
  }
  return result;
}

function cosineSim(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export interface SimilarProduct { productId: string; similarity: number }

export async function getSimilarProducts(productId: string, limit = 5): Promise<SimilarProduct[]> {
  await ensureProductEmbeddingsTable();
  try {
    const me = await db.execute<{ vector_json: number[] | string } & Record<string, unknown>>(sql`
      SELECT vector_json FROM product_embeddings WHERE product_id = ${productId} AND model = ${MODEL}
    `);
    const myRow = me.rows[0];
    if (!myRow) return [];
    const myVec = Array.isArray(myRow.vector_json)
      ? (myRow.vector_json as number[])
      : (JSON.parse(String(myRow.vector_json)) as number[]);
    if (!Array.isArray(myVec) || myVec.length === 0) return [];

    // Hent kandidater — begrenset for ytelse. I produksjon: filtrer pr brand/category.
    const others = await db.execute<{ product_id: string; vector_json: number[] | string } & Record<string, unknown>>(sql`
      SELECT product_id, vector_json
      FROM product_embeddings
      WHERE model = ${MODEL} AND product_id <> ${productId}
      LIMIT 5000
    `);
    const scored: SimilarProduct[] = [];
    for (const row of others.rows) {
      const vec = Array.isArray(row.vector_json)
        ? (row.vector_json as number[])
        : (JSON.parse(String(row.vector_json)) as number[]);
      if (!Array.isArray(vec) || vec.length === 0) continue;
      const sim = cosineSim(myVec, vec);
      scored.push({ productId: String(row.product_id), similarity: sim });
    }
    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, limit);
  } catch (err) {
    logger.warn(TAG, "getSimilarProducts feilet", { err: String(err) });
    return [];
  }
}

export async function getEmbeddingsStatus(): Promise<{ totalProducts: number; embedded: number; oldestComputedAt: Date | null }> {
  await ensureProductEmbeddingsTable();
  const r = await db.execute<Record<string, unknown>>(sql`
    SELECT
      (SELECT COUNT(*)::int FROM products WHERE status = 'active') AS total_products,
      (SELECT COUNT(*)::int FROM product_embeddings WHERE model = ${MODEL}) AS embedded,
      (SELECT MIN(computed_at) FROM product_embeddings WHERE model = ${MODEL}) AS oldest
  `);
  const row = r.rows[0] ?? {};
  return {
    totalProducts: Number(row.total_products ?? 0),
    embedded: Number(row.embedded ?? 0),
    oldestComputedAt: row.oldest ? new Date(row.oldest as string) : null,
  };
}
