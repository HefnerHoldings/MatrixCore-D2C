// Task #3023 — Embeddings for helpdesk-KB. Lagrer 1536-dim vektor pr.
// (tenant_id, article_id) i `helpdesk_kb_article_embeddings`. `source_hash`
// = md5(title|summary|body|tags|frontId|language) — regenereres kun når
// innholdet faktisk har endret seg. Trigges fra route-laget ved publisering;
// fire-and-forget slik at lagre-request ikke blokkeres.
import OpenAI from "openai";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { helpdeskKbArticles } from "@shared/schema";

const TAG = "HelpdeskKbEmbeddings";
const MODEL = "text-embedding-3-small";

let ensurePromise: Promise<void> | null = null;

export async function ensureKbEmbeddingsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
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
    await db.execute(sql`
      INSERT INTO helpdesk_kb_article_embeddings
        (tenant_id, article_id, model, dim, vector_json, source_hash, computed_at)
      VALUES
        (${tenantId}, ${articleId}, ${MODEL}, ${vector.length},
         ${JSON.stringify(vector)}::jsonb, ${hash}, NOW())
      ON CONFLICT (article_id, model) DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        dim = EXCLUDED.dim,
        vector_json = EXCLUDED.vector_json,
        source_hash = EXCLUDED.source_hash,
        computed_at = NOW()
    `);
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

/** Fire-and-forget wrapper som logger eventuelle feil. */
export function scheduleKbEmbeddingRefresh(tenantId: string, articleId: string): void {
  refreshKbArticleEmbedding(tenantId, articleId).catch((err) => {
    logger.warn(TAG, "scheduleKbEmbeddingRefresh kastet", { err: String(err), articleId });
  });
}
