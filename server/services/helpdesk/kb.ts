// Task #2466 — Knowledge-base for Orb-førstelinje + agent-replies.
// Enkel keyword/tag-rangering: skårer artikler etter overlapp mellom
// kunde-meldingens ord (>=4 tegn) og artikkelens tittel/tags/body.
// Task #3083 — Hybrid-søk bruker nå pgvector (<=>-operator + LIMIT i SQL)
// når tilgjengelig; Node-side cosine beholdes som fallback.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  helpdeskKbArticles,
  helpdeskKbArticleVersions,
  users,
  type HelpdeskKbArticle,
  type HelpdeskKbArticleVersion,
} from "@shared/schema";
import {
  embedKbQuery,
  loadKbArticleEmbeddings,
  isPgvectorAvailable,
  searchKbArticlesByVectorSql,
} from "./kb-embeddings";

const TAG = "HelpdeskKb";

// Hybrid-score-vekter. Embeddings dominerer når de finnes (semantisk
// likhet fanger synonym/omformulering), mens keyword-match brukes som
// tiebreaker og som eneste signal i fallback-modus.
const SEMANTIC_WEIGHT = 0.7;
const KEYWORD_WEIGHT = 0.3;

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const STOPWORDS = new Set([
  "og","i","at","jeg","du","det","en","et","som","er","var","på","til","for",
  "av","med","ikke","men","har","kan","vil","skal","den","de","dette","disse",
  "min","mitt","mine","din","hva","hvor","når","hvorfor","hvordan","kanskje",
  "the","and","of","to","for","is","are","was","were","i","you","my","a","an",
  "with","not","but","have","has","can","will","this","that","what","where",
  "when","why","how",
]);

function tokenize(text: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-zæøåA-ZÆØÅ0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export interface KbMatch {
  article: HelpdeskKbArticle;
  score: number;
}

export async function searchKbArticles(
  tenantId: string,
  query: string,
  limit = 5,
  opts: {
    frontId?: string | null;
    language?: string | null;
    /** Når true (default hvis `OPENAI_API_KEY` finnes) blandes semantisk
     *  cosine-similarity med keyword-scoren. Sett false for ren keyword. */
    useEmbeddings?: boolean;
  } = {},
): Promise<KbMatch[]> {
  const tokens = Array.from(new Set(tokenize(query)));

  // Task #3083 — pgvector-sti: embed query, hent top-K i SQL, deretter
  // hent de faktiske artiklene og beregn hybrid-score.
  // Fallback-sti (ingen pgvector / ingen OPENAI_API_KEY): hent opp til 200
  // artikler og ranger med keyword-score alene.
  const wantSemantic = opts.useEmbeddings ?? Boolean(process.env.OPENAI_API_KEY);

  if (wantSemantic && query.trim().length > 0 && isPgvectorAvailable()) {
    try {
      const queryVec = await embedKbQuery(query);
      if (queryVec) {
        // Hent top-(limit*4) per vektor-nærhet i SQL — bredt nok til at
        // keyword-re-rangering kan løfte gode treff.
        const topK = limit * 4;

        // Bygg candidate-ID-liste via front-/språk-filter for å begrense
        // søkerommet i embedding-tabellen.
        const scopeWhere = and(
          eq(helpdeskKbArticles.tenantId, tenantId),
          eq(helpdeskKbArticles.published, true),
          opts.frontId
            ? sql`(${helpdeskKbArticles.frontId} IS NULL OR ${helpdeskKbArticles.frontId} = ${opts.frontId})`
            : sql`true`,
          opts.language
            ? sql`(${helpdeskKbArticles.language} IS NULL OR ${helpdeskKbArticles.language} = ${opts.language})`
            : sql`true`,
        );
        const scopeRows = await db
          .select({ id: helpdeskKbArticles.id })
          .from(helpdeskKbArticles)
          .where(scopeWhere)
          .limit(2000);

        if (scopeRows.length === 0) return [];

        const candidateIds = scopeRows.map((r) => r.id);
        const vectorHits = await searchKbArticlesByVectorSql(
          tenantId,
          queryVec,
          topK,
          candidateIds,
        );

        if (vectorHits.length === 0) {
          // Ingen embeddings i DB ennå — faller gjennom til keyword-sti.
        } else {
          const hitIds = vectorHits.map((h) => h.articleId);
          const articles = await db
            .select()
            .from(helpdeskKbArticles)
            .where(inArray(helpdeskKbArticles.id, hitIds));

          const articleMap = new Map(articles.map((a) => [a.id, a]));
          const simMap = new Map(vectorHits.map((h) => [h.articleId, h.similarity]));

          // Keyword-score for de returnerte artiklene.
          const maxKeyword = tokens.length === 0 ? 0 : (() => {
            let max = 0;
            for (const article of articles) {
              const titleLc = article.title.toLowerCase();
              const bodyLc = article.bodyMd.toLowerCase();
              const tagSet = new Set((article.tags ?? []).map((t) => t.toLowerCase()));
              let s = 0;
              for (const tok of tokens) {
                if (tagSet.has(tok)) s += 5;
                if (titleLc.includes(tok)) s += 3;
                if (bodyLc.includes(tok)) s += 1;
              }
              if (s > max) max = s;
            }
            return max;
          })();

          const scored: KbMatch[] = [];
          for (const articleId of hitIds) {
            const article = articleMap.get(articleId);
            if (!article) continue;
            const sem = simMap.get(articleId) ?? 0;
            let kwNorm = 0;
            if (tokens.length > 0 && maxKeyword > 0) {
              const titleLc = article.title.toLowerCase();
              const bodyLc = article.bodyMd.toLowerCase();
              const tagSet = new Set((article.tags ?? []).map((t) => t.toLowerCase()));
              let kwRaw = 0;
              for (const tok of tokens) {
                if (tagSet.has(tok)) kwRaw += 5;
                if (titleLc.includes(tok)) kwRaw += 3;
                if (bodyLc.includes(tok)) kwRaw += 1;
              }
              kwNorm = kwRaw / maxKeyword;
            }
            const score = sem * SEMANTIC_WEIGHT + kwNorm * KEYWORD_WEIGHT;
            if (score > 0) scored.push({ article, score });
          }

          return scored
            .sort((a, b) => b.score - a.score)
            .slice(0, limit);
        }
      }
    } catch (err) {
      logger.warn(TAG, "pgvector-søk feilet, faller tilbake til keyword", {
        err: String(err instanceof Error ? err.message : err),
      });
    }
  }

  // ── Fallback-sti (ingen pgvector eller ingen embedding) ──────────────
  // Front-/språk-scope (#3016): NULL i KB-raden = global match.
  const where = and(
    eq(helpdeskKbArticles.tenantId, tenantId),
    eq(helpdeskKbArticles.published, true),
    opts.frontId
      ? sql`(${helpdeskKbArticles.frontId} IS NULL OR ${helpdeskKbArticles.frontId} = ${opts.frontId})`
      : sql`true`,
    opts.language
      ? sql`(${helpdeskKbArticles.language} IS NULL OR ${helpdeskKbArticles.language} = ${opts.language})`
      : sql`true`,
  );
  const rows = await db
    .select()
    .from(helpdeskKbArticles)
    .where(where)
    .limit(200);

  if (rows.length === 0) return [];

  const keywordScores = new Map<string, number>();
  for (const article of rows) {
    if (tokens.length === 0) {
      keywordScores.set(article.id, 0);
      continue;
    }
    const titleLc = article.title.toLowerCase();
    const bodyLc = article.bodyMd.toLowerCase();
    const tagSet = new Set((article.tags ?? []).map((t) => t.toLowerCase()));
    let score = 0;
    for (const tok of tokens) {
      if (tagSet.has(tok)) score += 5;
      if (titleLc.includes(tok)) score += 3;
      if (bodyLc.includes(tok)) score += 1;
    }
    keywordScores.set(article.id, score);
  }

  // Node-side cosine (kun kjørt uten pgvector, beholder bakoverkompatibilitet).
  let semanticScores: Map<string, number> | null = null;
  if (wantSemantic && query.trim().length > 0) {
    try {
      const queryVec = await embedKbQuery(query);
      if (queryVec) {
        const vectors = await loadKbArticleEmbeddings(tenantId, rows.map((r) => r.id));
        if (vectors.size > 0) {
          semanticScores = new Map();
          for (const article of rows) {
            const vec = vectors.get(article.id);
            if (!vec) continue;
            const sim = cosineSimilarity(queryVec, vec);
            if (sim > 0) semanticScores.set(article.id, sim);
          }
        }
      }
    } catch (err) {
      logger.warn(TAG, "semantic kb-rank feilet, faller tilbake til keyword", {
        err: String(err instanceof Error ? err.message : err),
      });
      semanticScores = null;
    }
  }

  const maxKeyword = Math.max(0, ...keywordScores.values());
  const scored: KbMatch[] = rows.map((article) => {
    const kwRaw = keywordScores.get(article.id) ?? 0;
    const kwNorm = maxKeyword > 0 ? kwRaw / maxKeyword : 0;
    const sem = semanticScores?.get(article.id) ?? 0;
    let score: number;
    if (semanticScores && semanticScores.size > 0) {
      score = sem * SEMANTIC_WEIGHT + kwNorm * KEYWORD_WEIGHT;
    } else {
      score = kwRaw;
    }
    return { article, score };
  });

  return scored
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function listKbArticles(
  tenantId: string,
  opts: { search?: string; publishedOnly?: boolean } = {},
): Promise<HelpdeskKbArticle[]> {
  let where = eq(helpdeskKbArticles.tenantId, tenantId);
  if (opts.publishedOnly) {
    where = and(where, eq(helpdeskKbArticles.published, true))!;
  }
  if (opts.search && opts.search.trim()) {
    const q = `%${opts.search.trim().toLowerCase()}%`;
    where = and(where, sql`(LOWER(${helpdeskKbArticles.title}) LIKE ${q} OR LOWER(${helpdeskKbArticles.bodyMd}) LIKE ${q})`)!;
  }
  return db
    .select()
    .from(helpdeskKbArticles)
    .where(where)
    .orderBy(desc(helpdeskKbArticles.updatedAt))
    .limit(200);
}

export async function getKbArticle(tenantId: string, id: string): Promise<HelpdeskKbArticle | null> {
  const [row] = await db
    .select()
    .from(helpdeskKbArticles)
    .where(and(eq(helpdeskKbArticles.tenantId, tenantId), eq(helpdeskKbArticles.id, id)))
    .limit(1);
  return row ?? null;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "artikkel";
}

/** Snapshotter gjeldende state av artikkelen som ny versjon. */
export async function snapshotKbArticleVersion(
  tenantId: string,
  articleId: string,
  opts: { changedBy?: string | null; changeNote?: string | null } = {},
): Promise<HelpdeskKbArticleVersion | null> {
  const [article] = await db
    .select()
    .from(helpdeskKbArticles)
    .where(and(eq(helpdeskKbArticles.tenantId, tenantId), eq(helpdeskKbArticles.id, articleId)))
    .limit(1);
  if (!article) return null;
  const [{ max }] = await db
    .select({ max: sql<number>`COALESCE(MAX(${helpdeskKbArticleVersions.versionNumber}), 0)` })
    .from(helpdeskKbArticleVersions)
    .where(eq(helpdeskKbArticleVersions.articleId, articleId));
  const nextVersion = Number(max ?? 0) + 1;
  const [row] = await db
    .insert(helpdeskKbArticleVersions)
    .values({
      tenantId,
      articleId,
      versionNumber: nextVersion,
      title: article.title,
      slug: article.slug,
      bodyMd: article.bodyMd,
      summary: article.summary,
      tags: article.tags ?? [],
      frontId: article.frontId,
      language: article.language,
      published: article.published,
      changedBy: opts.changedBy ?? null,
      changeNote: opts.changeNote ?? null,
    })
    .returning();
  return row;
}

export type KbArticleVersionWithAuthor = HelpdeskKbArticleVersion & {
  changedByName: string | null;
};

export async function listKbArticleVersions(
  tenantId: string,
  articleId: string,
  limit = 50,
): Promise<KbArticleVersionWithAuthor[]> {
  const rows = await db
    .select({
      version: helpdeskKbArticleVersions,
      displayName: users.displayName,
      email: users.email,
    })
    .from(helpdeskKbArticleVersions)
    .leftJoin(users, eq(helpdeskKbArticleVersions.changedBy, users.id))
    .where(and(
      eq(helpdeskKbArticleVersions.tenantId, tenantId),
      eq(helpdeskKbArticleVersions.articleId, articleId),
    ))
    .orderBy(desc(helpdeskKbArticleVersions.versionNumber))
    .limit(limit);
  return rows.map((r) => ({
    ...r.version,
    changedByName: r.displayName ?? r.email ?? null,
  }));
}

export async function incrementKbUsage(tenantId: string, id: string): Promise<void> {
  await db
    .update(helpdeskKbArticles)
    .set({ usageCount: sql`${helpdeskKbArticles.usageCount} + 1` })
    .where(and(eq(helpdeskKbArticles.tenantId, tenantId), eq(helpdeskKbArticles.id, id)));
}

// Task #3071 — KB-gap-logging.
// Når agenten søker uten å finne brukbare treff vil vi at admin skal se
// hva som mangler i kunnskapsbasen. Helperen er fail-soft (logger og
// svelger feil), og throttles per (tenant, normalisert query) slik at
// støyende loops eller raske re-promter ikke teller flere ganger på
// samme minutt.
const KB_GAP_THROTTLE_MS = 60_000;
const recentGapWrites = new Map<string, number>();

function normalizeGapQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 500);
}

function pruneGapThrottle(now: number): void {
  if (recentGapWrites.size < 1000) return;
  for (const [k, t] of recentGapWrites) {
    if (now - t > KB_GAP_THROTTLE_MS) recentGapWrites.delete(k);
  }
}

export async function recordKbGap(
  tenantId: string,
  query: string,
  intent?: string | null,
  opts: { ticketId?: string | null } = {},
): Promise<void> {
  const norm = normalizeGapQuery(query);
  if (!tenantId || norm.length < 2) return;
  const key = `${tenantId}::${norm}`;
  const now = Date.now();
  const last = recentGapWrites.get(key);
  if (last && now - last < KB_GAP_THROTTLE_MS) return;
  recentGapWrites.set(key, now);
  pruneGapThrottle(now);
  try {
    await db.execute(sql`
      INSERT INTO helpdesk_kb_gaps (tenant_id, ticket_id, query, intent, occurrences, last_seen_at)
      VALUES (${tenantId}, ${opts.ticketId ?? null}, ${query.trim().slice(0, 500)}, ${intent ?? null}, 1, NOW())
      ON CONFLICT (tenant_id, query)
      DO UPDATE SET
        occurrences = helpdesk_kb_gaps.occurrences + 1,
        last_seen_at = NOW(),
        intent = COALESCE(EXCLUDED.intent, helpdesk_kb_gaps.intent),
        ticket_id = COALESCE(EXCLUDED.ticket_id, helpdesk_kb_gaps.ticket_id)
    `);
  } catch (err) {
    logger.warn("HelpdeskKb", "recordKbGap failed", { error: String(err) });
  }
}

/** Test-hook: tilbakestiller throttle-cache. */
export function __resetKbGapThrottleForTests(): void {
  recentGapWrites.clear();
}

/** Bygg en kort kontekst-streng som mates til Orb-prompten. */
export function formatKbContextForPrompt(matches: KbMatch[]): string {
  if (matches.length === 0) return "(ingen relevante KB-artikler funnet)";
  return matches
    .map((m, i) => {
      const body = m.article.summary?.trim() || m.article.bodyMd.slice(0, 600);
      return `[${i + 1}] ${m.article.title}\n${body}`;
    })
    .join("\n\n");
}
