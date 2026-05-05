import { db } from "../db";
import { eq, desc, ne, and } from "drizzle-orm";
import {
  articles,
  articleBlueprints,
  pipelineSettings,
  promptEmbeddings,
  articleEmbeddings,
  type NoveltyReport,
  type NoveltyNeighbor,
  type NoveltyStatus,
  type ArticleBlueprint,
} from "@shared/schema";
import { getEmbedding, cosineSimilarity } from "./visual-engine-v2";
import { logger } from "../logger";

const NEIGHBOR_LIMIT = 5;
const RECENT_PROMPT_LIMIT = 200;
const RECENT_ARTICLE_LIMIT = 200;
const SEGMENT_CHARS = 800;

const DEFAULT_PROMPT_THRESHOLD = 0.85;
const DEFAULT_ARTICLE_THRESHOLD = 0.82;

// ---------------------------------------------------------------------------
// Task #640 — test-sømmer
// ---------------------------------------------------------------------------
// Novelty-motoren har to tunge eksterne avhengigheter: OpenAI-embeddings
// (`getEmbedding`) og Postgres-spørringer (`db.select(...)` mot
// `prompt_embeddings`/`article_embeddings`/`article_blueprints`/`articles`).
// For å kunne enhetsteste terskel-logikken (green/yellow/red ved 0.85/0.82)
// uten å booting opp DB eller OpenAI, eksponerer vi en liten override-
// registry. Defaultverdien er tomt objekt, slik at produksjonen er uendret.
// Tester fyller inn én eller flere felter via `__setNoveltyTestOverrides`
// og rydder opp med `__resetNoveltyTestOverrides` i `t.afterEach`.
export interface NoveltyTestOverrides {
  getEmbedding?: (text: string) => Promise<number[] | null>;
  loadRecentPromptEmbeddings?: (excludeBlueprintId: string) => Promise<Array<{
    id: string; blueprintId: string; embedding: number[] | null;
  }>>;
  loadBlueprintTitleMap?: (
    blueprintIds: string[],
  ) => Promise<Map<string, { title: string; slug: string | null }>>;
  persistPromptEmbedding?: (args: {
    blueprintId: string; promptText: string; embedding: number[];
  }) => Promise<void>;
  loadRecentArticleEmbeddings?: (excludeArticleId: string) => Promise<Array<{
    id: string; articleId: string; kind: string; embedding: number[] | null;
  }>>;
  loadArticleTitleMap?: (
    articleIds: string[],
  ) => Promise<Map<string, { title: string; slug: string | null }>>;
  loadThresholds?: () => Promise<{ prompt: number; article: number }>;
  persistArticleEmbedding?: (args: {
    articleId: string;
    kind: "full" | "intro" | "conclusion";
    sourceText: string;
    embedding: number[];
  }) => Promise<void>;
  persistArticleNoveltyReport?: (args: {
    articleId: string; report: NoveltyReport;
  }) => Promise<void>;
  loadArticleNoveltyReport?: (articleId: string) => Promise<NoveltyReport | null>;
  loadBlueprintNoveltyReport?: (blueprintId: string) => Promise<NoveltyReport | null>;
}

let __overrides: NoveltyTestOverrides = {};

export function __setNoveltyTestOverrides(o: NoveltyTestOverrides): void {
  __overrides = { ...__overrides, ...o };
}

export function __resetNoveltyTestOverrides(): void {
  __overrides = {};
}

function statusFor(score: number, redThreshold: number): NoveltyStatus {
  const yellow = redThreshold - 0.07;
  if (score >= redThreshold) return "red";
  if (score >= yellow) return "yellow";
  return "green";
}

function thresholdsFor(redThreshold: number): { yellow: number; red: number } {
  return { red: redThreshold, yellow: Math.max(0, redThreshold - 0.07) };
}

async function getThresholds(): Promise<{ prompt: number; article: number }> {
  try {
    const [s] = await db.select().from(pipelineSettings).limit(1);
    return {
      prompt: s?.promptNoveltyThreshold ?? DEFAULT_PROMPT_THRESHOLD,
      article: s?.articleNoveltyThreshold ?? DEFAULT_ARTICLE_THRESHOLD,
    };
  } catch {
    return { prompt: DEFAULT_PROMPT_THRESHOLD, article: DEFAULT_ARTICLE_THRESHOLD };
  }
}

/** Bygger prompt-tekst som sammenliknes på prompt-nivå.
 *  Inkluderer angle, hook, søkeord og outline-overskrifter — det som faktisk
 *  gjør artikkelen unik på idé-stadiet, ikke selve teksten. */
export function buildBlueprintPromptText(bp: ArticleBlueprint): string {
  const parts: string[] = [];
  if (bp.topic) parts.push(bp.topic);
  if (bp.angleTitle) parts.push(bp.angleTitle);
  if (bp.angleHook) parts.push(bp.angleHook);
  if (bp.primaryKeyword) parts.push(`Hovedord: ${bp.primaryKeyword}`);
  if (bp.audienceSegment) parts.push(`Målgruppe: ${bp.audienceSegment}`);
  if (bp.outline?.length) {
    const headings = bp.outline.map((s) => s.heading).filter(Boolean).join(" \u2022 ");
    if (headings) parts.push(`Disposisjon: ${headings}`);
  }
  return parts.join(". ");
}

/** Skal kun stripe tags og kollapse whitespace — ikke fjerne meningsbærende tegn. */
function htmlToPlain(html: string): string {
  return (html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractIntro(html: string): string {
  return htmlToPlain(html).slice(0, SEGMENT_CHARS);
}

export function extractConclusion(html: string): string {
  const plain = htmlToPlain(html);
  return plain.slice(Math.max(0, plain.length - SEGMENT_CHARS));
}

function buildSuggestion(
  status: NoveltyStatus,
  neighbors: NoveltyNeighbor[],
  scope: "prompt" | "article",
): string | null {
  if (status === "green") return null;
  const top = neighbors[0];
  if (!top) return null;
  if (scope === "prompt") {
    if (status === "red") {
      return `Vinkelen ligner svært på «${top.title}» (${(top.similarity * 100).toFixed(0)} %). Vurder en ny vinkel, et annet målpublikum eller en motsatt påstand.`;
    }
    return `Litt overlapp med «${top.title}» (${(top.similarity * 100).toFixed(0)} %). Forsterk det unike i hooken eller bytt sekundære søkeord.`;
  }
  if (status === "red") {
    return `Teksten ligner mye på «${top.title}» (${(top.similarity * 100).toFixed(0)} %). Intro og konklusjon skrives automatisk om — sjekk resultatet før publisering.`;
  }
  return `Noe overlapp mot «${top.title}» (${(top.similarity * 100).toFixed(0)} %). Vurder å variere eksempler eller kilder.`;
}

// ---------------------------------------------------------------------------
// Prompt-level (blueprint) novelty
// ---------------------------------------------------------------------------

export async function computePromptNovelty(
  blueprintId: string,
  promptText: string,
): Promise<NoveltyReport | null> {
  if (!promptText || promptText.length < 10) return null;
  const embedding = await (__overrides.getEmbedding ?? getEmbedding)(promptText);
  if (!embedding) return null;

  const { prompt: redThreshold } = await (__overrides.loadThresholds ?? getThresholds)();

  const recent = __overrides.loadRecentPromptEmbeddings
    ? await __overrides.loadRecentPromptEmbeddings(blueprintId)
    : await db
        .select({
          id: promptEmbeddings.id,
          blueprintId: promptEmbeddings.blueprintId,
          embedding: promptEmbeddings.embedding,
        })
        .from(promptEmbeddings)
        .where(ne(promptEmbeddings.blueprintId, blueprintId))
        .orderBy(desc(promptEmbeddings.createdAt))
        .limit(RECENT_PROMPT_LIMIT);

  const blueprintIds = Array.from(new Set(recent.map((r) => r.blueprintId)));
  let titleMap: Map<string, { title: string; slug: string | null }>;
  if (__overrides.loadBlueprintTitleMap) {
    titleMap = await __overrides.loadBlueprintTitleMap(blueprintIds);
  } else {
    titleMap = new Map<string, { title: string; slug: string | null }>();
    if (blueprintIds.length) {
      // Slå opp blueprint + tilhørende publisert artikkel-slug i én join, slik at
      // wizard-lenken peker på den faktiske artikkelens slug (ikke article-id).
      const bps = await db.select({
        id: articleBlueprints.id,
        angleTitle: articleBlueprints.angleTitle,
        primaryKeyword: articleBlueprints.primaryKeyword,
        articleSlug: articles.slug,
      })
        .from(articleBlueprints)
        .leftJoin(articles, eq(articles.id, articleBlueprints.articleId));
      for (const b of bps) {
        titleMap.set(b.id, {
          title: b.angleTitle || b.primaryKeyword || "Tidligere blueprint",
          slug: b.articleSlug ?? null,
        });
      }
    }
  }

  const sims: NoveltyNeighbor[] = [];
  for (const r of recent) {
    if (!r.embedding) continue;
    const sim = cosineSimilarity(embedding, r.embedding);
    const meta = titleMap.get(r.blueprintId);
    sims.push({
      id: r.blueprintId,
      title: meta?.title || "Tidligere blueprint",
      similarity: sim,
      kind: "prompt",
      slug: meta?.slug ?? null,
    });
  }
  sims.sort((a, b) => b.similarity - a.similarity);
  const neighbors = sims.slice(0, NEIGHBOR_LIMIT);
  const score = neighbors[0]?.similarity ?? 0;
  const status = statusFor(score, redThreshold);

  // Persist embedding for fremtidige sammenlikninger
  try {
    if (__overrides.persistPromptEmbedding) {
      await __overrides.persistPromptEmbedding({ blueprintId, promptText, embedding });
    } else {
      await db.insert(promptEmbeddings).values({
        blueprintId,
        promptText,
        embedding,
      });
    }
  } catch (err) {
    logger.warn("Novelty", "Persist prompt embedding failed", { error: String(err), blueprintId });
  }

  return {
    score,
    status,
    thresholds: thresholdsFor(redThreshold),
    scope: "prompt",
    nearestNeighbors: neighbors,
    suggestion: buildSuggestion(status, neighbors, "prompt"),
    computedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Article-level novelty
// ---------------------------------------------------------------------------

interface ArticleNoveltyResult {
  report: NoveltyReport;
  embeddings: {
    full: number[] | null;
    intro: number[] | null;
    conclusion: number[] | null;
  };
}

export async function computeArticleNovelty(
  articleId: string,
  contentHtml: string,
  title: string,
): Promise<ArticleNoveltyResult | null> {
  const fullText = `${title}. ${htmlToPlain(contentHtml)}`.slice(0, 8000);
  if (fullText.length < 50) return null;

  const introText = extractIntro(contentHtml);
  const conclusionText = extractConclusion(contentHtml);

  const embedFn = __overrides.getEmbedding ?? getEmbedding;
  const [fullEmb, introEmb, conclEmb] = await Promise.all([
    embedFn(fullText),
    embedFn(introText),
    embedFn(conclusionText),
  ]);
  if (!fullEmb) return null;

  const { article: redThreshold } = await (__overrides.loadThresholds ?? getThresholds)();

  const recent = __overrides.loadRecentArticleEmbeddings
    ? await __overrides.loadRecentArticleEmbeddings(articleId)
    : await db
        .select({
          id: articleEmbeddings.id,
          articleId: articleEmbeddings.articleId,
          kind: articleEmbeddings.kind,
          embedding: articleEmbeddings.embedding,
        })
        .from(articleEmbeddings)
        .where(and(
          ne(articleEmbeddings.articleId, articleId),
        ))
        .orderBy(desc(articleEmbeddings.createdAt))
        .limit(RECENT_ARTICLE_LIMIT);

  const articleIds = Array.from(new Set(recent.map((r) => r.articleId)));
  let titleMap: Map<string, { title: string; slug: string | null }>;
  if (__overrides.loadArticleTitleMap) {
    titleMap = await __overrides.loadArticleTitleMap(articleIds);
  } else {
    titleMap = new Map<string, { title: string; slug: string | null }>();
    if (articleIds.length) {
      const arts = await db.select({
        id: articles.id, title: articles.title, slug: articles.slug,
      }).from(articles);
      for (const a of arts) titleMap.set(a.id, { title: a.title || "Tidligere artikkel", slug: a.slug });
    }
  }

  const sims: NoveltyNeighbor[] = [];
  for (const r of recent) {
    if (!r.embedding || r.kind !== "full") continue;
    const sim = cosineSimilarity(fullEmb, r.embedding);
    const meta = titleMap.get(r.articleId);
    sims.push({
      id: r.articleId,
      title: meta?.title || "Tidligere artikkel",
      similarity: sim,
      kind: "article",
      slug: meta?.slug ?? null,
    });
  }
  sims.sort((a, b) => b.similarity - a.similarity);
  const neighbors = sims.slice(0, NEIGHBOR_LIMIT);
  const score = neighbors[0]?.similarity ?? 0;
  const status = statusFor(score, redThreshold);

  function maxSim(target: number[] | null, kind: "intro" | "conclusion"): number {
    if (!target) return 0;
    let max = 0;
    for (const r of recent) {
      if (!r.embedding || r.kind !== kind) continue;
      const sim = cosineSimilarity(target, r.embedding);
      if (sim > max) max = sim;
    }
    return max;
  }
  const introScore = maxSim(introEmb, "intro");
  const conclusionScore = maxSim(conclEmb, "conclusion");

  return {
    report: {
      score,
      status,
      thresholds: thresholdsFor(redThreshold),
      scope: "article",
      nearestNeighbors: neighbors,
      suggestion: buildSuggestion(status, neighbors, "article"),
      segments: {
        intro: { score: introScore, status: statusFor(introScore, redThreshold) },
        conclusion: { score: conclusionScore, status: statusFor(conclusionScore, redThreshold) },
      },
      computedAt: new Date().toISOString(),
    },
    embeddings: {
      full: fullEmb,
      intro: introEmb,
      conclusion: conclEmb,
    },
  };
}

/** Lagre embeddings + novelty-rapport på artikkelen i samme transaksjon (effekt). */
export async function persistArticleNovelty(
  articleId: string,
  result: ArticleNoveltyResult,
  contentHtml: string,
  title: string,
): Promise<void> {
  const introText = extractIntro(contentHtml);
  const conclusionText = extractConclusion(contentHtml);
  const fullText = `${title}. ${htmlToPlain(contentHtml)}`.slice(0, 8000);

  const persistEmbedding = __overrides.persistArticleEmbedding
    ?? (async (args) => {
      await db.insert(articleEmbeddings).values({
        articleId: args.articleId,
        kind: args.kind,
        sourceText: args.sourceText,
        embedding: args.embedding,
      });
    });

  const inserts: Array<Promise<unknown>> = [];
  if (result.embeddings.full) {
    inserts.push(persistEmbedding({
      articleId, kind: "full", sourceText: fullText, embedding: result.embeddings.full,
    }));
  }
  if (result.embeddings.intro) {
    inserts.push(persistEmbedding({
      articleId, kind: "intro", sourceText: introText, embedding: result.embeddings.intro,
    }));
  }
  if (result.embeddings.conclusion) {
    inserts.push(persistEmbedding({
      articleId, kind: "conclusion", sourceText: conclusionText, embedding: result.embeddings.conclusion,
    }));
  }
  await Promise.all(inserts);

  if (__overrides.persistArticleNoveltyReport) {
    await __overrides.persistArticleNoveltyReport({ articleId, report: result.report });
  } else {
    await db.update(articles)
      .set({ noveltyReport: result.report, updatedAt: new Date() })
      .where(eq(articles.id, articleId));
  }
}

export async function getArticleNoveltyReport(articleId: string): Promise<NoveltyReport | null> {
  if (__overrides.loadArticleNoveltyReport) {
    return await __overrides.loadArticleNoveltyReport(articleId);
  }
  const [a] = await db.select({ noveltyReport: articles.noveltyReport })
    .from(articles).where(eq(articles.id, articleId)).limit(1);
  return (a?.noveltyReport as NoveltyReport | null) ?? null;
}

export async function getBlueprintNoveltyReport(blueprintId: string): Promise<NoveltyReport | null> {
  if (__overrides.loadBlueprintNoveltyReport) {
    return await __overrides.loadBlueprintNoveltyReport(blueprintId);
  }
  const [b] = await db.select({ noveltyReport: articleBlueprints.noveltyReport })
    .from(articleBlueprints).where(eq(articleBlueprints.id, blueprintId)).limit(1);
  return (b?.noveltyReport as NoveltyReport | null) ?? null;
}
