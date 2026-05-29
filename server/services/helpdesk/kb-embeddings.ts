// Task #3023 — Embeddings for helpdesk-KB. Lagrer 1536-dim vektor pr.
// (tenant_id, article_id) i `helpdesk_kb_article_embeddings`. `source_hash`
// = md5(title|summary|body|tags|frontId|language) — regenereres kun når
// innholdet faktisk har endret seg. Trigges fra route-laget ved publisering;
// fire-and-forget slik at lagre-request ikke blokkeres.
//
// Task #3083 — Migrert til pgvector: `embedding vector(1536)`-kolonne med
// ivfflat-indeks. `searchKbArticlesByVectorSql` gjør top-K i SQL med `<=>`
// i stedet for å hente alt og regne cosine i Node. `vector_json` beholdes
// for bakoverkompatibilitet i miljøer uten pgvector.
import OpenAI from "openai";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { helpdeskKbArticles } from "@shared/schema";

const TAG = "HelpdeskKbEmbeddings";
const MODEL = "text-embedding-3-small";
const VECTOR_DIM = 1536;

let ensurePromise: Promise<void> | null = null;

/** true når pgvector-utvidelsen er tilgjengelig og `embedding`-kolonnen
 *  finnes i tabellen. Settes av `ensureKbEmbeddingsTable`. */
let pgvectorAvailable = false;

export function isPgvectorAvailable(): boolean {
  return pgvectorAvailable;
}

export async function ensureKbEmbeddingsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      // 1. Prøv å aktivere pgvector-utvidelsen.
      let vectorExtOk = false;
      try {
        await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
        vectorExtOk = true;
      } catch (extErr) {
        logger.warn(TAG, "pgvector ikke tilgjengelig — faller tilbake til vector_json", {
          err: String(extErr),
        });
      }

      // 2. Opprett tabell med vector_json (alltid) og embedding-kolonne (hvis pgvector er ok).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS helpdesk_kb_article_embeddings (
          tenant_id VARCHAR NOT NULL,
          article_id VARCHAR NOT NULL,
          model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
          dim INTEGER NOT NULL,
          vector_json JSONB NOT NULL,
          source_hash TEXT NOT NULL,
          computed_at TIMESTAMP DEFAULT NOW() NOT NULL,
          PRIMARY KEY (article_id, model)
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS helpdesk_kb_article_embeddings_tenant_idx
          ON helpdesk_kb_article_embeddings (tenant_id, model)
      `);

      // 3. Legg til vector-kolonne og indeks hvis pgvector er tilgjengelig.
      if (vectorExtOk) {
        try {
          await db.execute(sql`
            ALTER TABLE helpdesk_kb_article_embeddings
              ADD COLUMN IF NOT EXISTS embedding vector(${sql.raw(String(VECTOR_DIM))})
          `);
          // ivfflat er best for ANN-søk; lists=100 er et godt startpunkt
          // for opp til noen tusen vektorer pr. tenant.
          await db.execute(sql`
            CREATE INDEX IF NOT EXISTS helpdesk_kb_article_embeddings_ivfflat_idx
              ON helpdesk_kb_article_embeddings
              USING ivfflat (embedding vector_cosine_ops)
              WITH (lists = 100)
          `);
          pgvectorAvailable = true;
          logger.info(TAG, "pgvector klar — ivfflat-indeks opprettet");
        } catch (colErr) {
          logger.warn(TAG, "Kunne ikke legge til vector-kolonne", { err: String(colErr) });
        }
      }
    } catch (err) {
      logger.warn(TAG, "ensureKbEmbeddingsTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

function buildSourceText(a: {
  title: string;
  summary: string | null;
  bodyMd: string;
  tags: string[] | null;
  frontId: string | null;
  language: string | null;
}): string {
  return [
    a.title,
    a.summary ?? "",
    a.bodyMd,
    (a.tags ?? []).join(", "),
    a.frontId ?? "",
    a.language ?? "",
  ].filter(Boolean).join("\n").slice(0, 4000);
}

function hashSource(text: string): string {
  return createHash("md5").update(text).digest("hex");
}

/** Formater en tallarray til pgvector-literal: `'[0.1,0.2,...]'` */
function vectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}

export interface RefreshOneResult {
  status: "ok" | "skipped" | "no_key" | "failed";
  reason?: string;
}

/** Regenererer embedding for én artikkel. Trygg å kalle fire-and-forget. */
export async function refreshKbArticleEmbedding(
  tenantId: string,
  articleId: string,
  opts: { force?: boolean } = {},
): Promise<RefreshOneResult> {
  if (!process.env.OPENAI_API_KEY) {
    return { status: "no_key", reason: "OPENAI_API_KEY mangler" };
  }
  await ensureKbEmbeddingsTable();
  const [article] = await db
    .select()
    .from(helpdeskKbArticles)
    .where(and(eq(helpdeskKbArticles.tenantId, tenantId), eq(helpdeskKbArticles.id, articleId)))
    .limit(1);
  if (!article) return { status: "failed", reason: "artikkel ikke funnet" };

  const text = buildSourceText(article);
  const hash = hashSource(text);
  if (!opts.force && article.embeddingSourceHash === hash) {
    return { status: "skipped", reason: "uendret innhold" };
  }
  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const resp = await openai.embeddings.create({ model: MODEL, input: text });
    const vector = resp.data[0]?.embedding as number[] | undefined;
    if (!vector || vector.length === 0) {
      return { status: "failed", reason: "tomt embedding-svar" };
    }

    if (pgvectorAvailable) {
      // Skriv til både vector_json og embedding-kolonnen.
      await db.execute(sql`
        INSERT INTO helpdesk_kb_article_embeddings
          (tenant_id, article_id, model, dim, vector_json, embedding, source_hash, computed_at)
        VALUES
          (${tenantId}, ${articleId}, ${MODEL}, ${vector.length},
           ${JSON.stringify(vector)}::jsonb,
           ${vectorLiteral(vector)}::vector,
           ${hash}, NOW())
        ON CONFLICT (article_id, model) DO UPDATE SET
          tenant_id    = EXCLUDED.tenant_id,
          dim          = EXCLUDED.dim,
          vector_json  = EXCLUDED.vector_json,
          embedding    = EXCLUDED.embedding,
          source_hash  = EXCLUDED.source_hash,
          computed_at  = NOW()
      `);
    } else {
      // Fallback: kun vector_json (ingen pgvector-kolonne).
      await db.execute(sql`
        INSERT INTO helpdesk_kb_article_embeddings
          (tenant_id, article_id, model, dim, vector_json, source_hash, computed_at)
        VALUES
          (${tenantId}, ${articleId}, ${MODEL}, ${vector.length},
           ${JSON.stringify(vector)}::jsonb, ${hash}, NOW())
        ON CONFLICT (article_id, model) DO UPDATE SET
          tenant_id   = EXCLUDED.tenant_id,
          dim         = EXCLUDED.dim,
          vector_json = EXCLUDED.vector_json,
          source_hash = EXCLUDED.source_hash,
          computed_at = NOW()
      `);
    }

    await db
      .update(helpdeskKbArticles)
      .set({ embeddingComputedAt: new Date(), embeddingSourceHash: hash })
      .where(and(eq(helpdeskKbArticles.tenantId, tenantId), eq(helpdeskKbArticles.id, articleId)));
    return { status: "ok" };
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    logger.warn(TAG, "refreshKbArticleEmbedding feilet", { err: msg, articleId });
    return { status: "failed", reason: msg };
  }
}

/** Embedder en fritekst-query for semantisk KB-oppslag. Returnerer null
 *  hvis OPENAI_API_KEY mangler eller kallet feiler — caller bør da
 *  falle tilbake til ren keyword-rangering. */
export async function embedKbQuery(query: string): Promise<number[] | null> {
  if (!process.env.OPENAI_API_KEY) return null;
  const trimmed = query.trim().slice(0, 2000);
  if (!trimmed) return null;
  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const resp = await openai.embeddings.create({ model: MODEL, input: trimmed });
    const vector = resp.data[0]?.embedding as number[] | undefined;
    return vector && vector.length > 0 ? vector : null;
  } catch (err) {
    logger.warn(TAG, "embedKbQuery feilet", { err: String(err instanceof Error ? err.message : err) });
    return null;
  }
}

export const KB_EMBEDDING_MODEL = MODEL;

/** Task #3083 — pgvector-basert top-K-søk. Returnerer artikkels-IDer
 *  sortert etter cosine-nærhet (lavest avstand = mest likt).
 *  Cosine-similarity = 1 − cosine_distance.
 *  Krever at `ensureKbEmbeddingsTable` har kjørt og `pgvectorAvailable=true`.
 *
 *  `candidateIds` kan begrense søket til et forhånds-filtrert sett
 *  (front- og språk-scope fra caller). Sett til null for å søke hele
 *  tenantens embedding-tabell. */
export async function searchKbArticlesByVectorSql(
  tenantId: string,
  queryVec: number[],
  topK: number,
  candidateIds: string[] | null,
): Promise<Array<{ articleId: string; similarity: number }>> {
  if (!pgvectorAvailable) return [];
  try {
    const lit = vectorLiteral(queryVec);
    let rows: Array<{ article_id: string; similarity: number }>;
    if (candidateIds && candidateIds.length > 0) {
      const result = await db.execute<{ article_id: string; similarity: number }>(sql`
        SELECT article_id,
               1 - (embedding <=> ${lit}::vector) AS similarity
        FROM helpdesk_kb_article_embeddings
        WHERE tenant_id = ${tenantId}
          AND model     = ${MODEL}
          AND embedding IS NOT NULL
          AND article_id IN (${sql.join(candidateIds.map((id) => sql`${id}`), sql`, `)})
        ORDER BY embedding <=> ${lit}::vector
        LIMIT ${topK}
      `);
      rows = (result as { rows?: typeof rows }).rows
        ?? (result as unknown as typeof rows);
    } else {
      const result = await db.execute<{ article_id: string; similarity: number }>(sql`
        SELECT article_id,
               1 - (embedding <=> ${lit}::vector) AS similarity
        FROM helpdesk_kb_article_embeddings
        WHERE tenant_id = ${tenantId}
          AND model     = ${MODEL}
          AND embedding IS NOT NULL
        ORDER BY embedding <=> ${lit}::vector
        LIMIT ${topK}
      `);
      rows = (result as { rows?: typeof rows }).rows
        ?? (result as unknown as typeof rows);
    }
    return (rows ?? []).map((r) => ({
      articleId: r.article_id,
      similarity: typeof r.similarity === "number" ? r.similarity : Number(r.similarity),
    }));
  } catch (err) {
    logger.warn(TAG, "searchKbArticlesByVectorSql feilet", { err: String(err) });
    return [];
  }
}

/** Henter lagrede artikkel-embeddings for tenanten fra vector_json.
 *  Brukes som fallback når pgvector ikke er tilgjengelig. Returnerer
 *  tom map hvis tabellen ikke finnes ennå. */
export async function loadKbArticleEmbeddings(
  tenantId: string,
  articleIds: string[],
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (articleIds.length === 0) return out;
  try {
    await ensureKbEmbeddingsTable();
    const rows = await db.execute<{ article_id: string; vector_json: unknown }>(sql`
      SELECT article_id, vector_json
      FROM helpdesk_kb_article_embeddings
      WHERE tenant_id = ${tenantId}
        AND model = ${MODEL}
        AND article_id IN (${sql.join(articleIds.map((id) => sql`${id}`), sql`, `)})
    `);
    const list = (rows as { rows?: Array<{ article_id: string; vector_json: unknown }> }).rows
      ?? (rows as unknown as Array<{ article_id: string; vector_json: unknown }>);
    for (const r of list ?? []) {
      const raw = r.vector_json;
      let vec: number[] | null = null;
      if (Array.isArray(raw)) vec = raw as number[];
      else if (typeof raw === "string") {
        try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) vec = parsed; } catch { /* ignore */ }
      }
      if (vec && vec.length > 0) out.set(r.article_id, vec);
    }
  } catch (err) {
    logger.warn(TAG, "loadKbArticleEmbeddings feilet", { err: String(err) });
  }
  return out;
}

/** Fire-and-forget wrapper som logger eventuelle feil. */
export function scheduleKbEmbeddingRefresh(tenantId: string, articleId: string): void {
  refreshKbArticleEmbedding(tenantId, articleId).catch((err) => {
    logger.warn(TAG, "scheduleKbEmbeddingRefresh kastet", { err: String(err), articleId });
  });
}
