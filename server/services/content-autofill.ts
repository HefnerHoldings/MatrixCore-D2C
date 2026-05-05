// Task #1138 — Auto-fyll AI-kø fra SEO-radar og cluster-gap.
//
// Når antall artikler i AI-kø + utkast faller under en konfigurerbar terskel
// (default 5), starter denne tjenesten en bakgrunnsjobb som plukker neste
// 3 emner fra prioriterte kilder og legger dem i AI-genereringskøen ved å
// opprette `content_plan_items` med status="approved". Den eksisterende
// `processAutoPipeline`-jobben tar over derfra og genererer utkast.
//
// Kilder, i prioritert rekkefølge:
//   1. seo_gap     — kategorier med <8 publiserte artikler eller svak trafikk
//                    (samme logikk som /api/admin/content/topic-gaps)
//   2. cluster_gap — topic_clusters med pillar men <3 spokes
//   3. seasonal    — neste ubrukte godkjente keyword-suggestion (sesongheuristikk)
//
// Respekterer:
//   • master-bryter (settings.enabled)
//   • daglig cap (default 3 / dag)
//   • månedlig budsjett-cap (NOK) via server/services/ai-budget.ts
//   • eksisterende kannibal-sjekk i pipeline (vi setter bare opp jobben)
//
// Publiserer ALDRI automatisk — stopper på utkast/review.
import { and, count, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import {
  articles,
  categories,
  contentAutoFillRuns,
  contentAutoFillSettings,
  contentPlanItems,
  contentPlans,
  keywordSuggestions,
  pageViews,
  topicClusters,
  type ContentAutoFillSettings,
} from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { checkMonthlyBudget } from "./ai-budget";

export type AutoFillSource = "seo_gap" | "cluster_gap" | "seasonal";

export interface AutoFillCandidate {
  source: AutoFillSource;
  topic: string;
  reason: string;
  categoryId: string | null;
  pillarArticleId: string | null;
  keywordId: string | null;
}

export interface AutoFillRunResult {
  ranAt: string;
  enabled: boolean;
  reason: string;
  queueDepth: number;
  threshold: number;
  todayCount: number;
  dailyCap: number;
  budget: { spentNok: number; capNok: number; ok: boolean };
  enqueued: Array<{ source: AutoFillSource; topic: string; planItemId: string }>;
}

const DEFAULT_SOURCES: ContentAutoFillSettings["sourcesEnabled"] = {
  seoGap: true,
  clusterGap: true,
  seasonal: true,
} as ContentAutoFillSettings["sourcesEnabled"];

// ---------------------------------------------------------------------------
// Settings (singleton)
// ---------------------------------------------------------------------------
export async function getAutoFillSettings(): Promise<ContentAutoFillSettings> {
  const [existing] = await db.select().from(contentAutoFillSettings).limit(1);
  if (existing) return existing;
  const [created] = await db.insert(contentAutoFillSettings).values({}).returning();
  return created;
}

export async function updateAutoFillSettings(
  patch: Partial<Pick<ContentAutoFillSettings, "enabled" | "threshold" | "dailyCap" | "monthlyBudgetNok" | "sourcesEnabled">>,
): Promise<ContentAutoFillSettings> {
  const current = await getAutoFillSettings();
  const [updated] = await db
    .update(contentAutoFillSettings)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(contentAutoFillSettings.id, current.id))
    .returning();
  return updated;
}

// ---------------------------------------------------------------------------
// Queue depth & today's run count
// ---------------------------------------------------------------------------
export async function getQueueDepth(): Promise<number> {
  // AI-kø + utkast = artikler med status draft/scheduled +
  // plan-items som venter på generering (planned/approved/generating).
  const [articleRow] = await db
    .select({ value: count() })
    .from(articles)
    .where(and(inArray(articles.status, ["draft", "scheduled"]), isNull(articles.deletedAt)));
  const [planRow] = await db
    .select({ value: count() })
    .from(contentPlanItems)
    .where(and(inArray(contentPlanItems.status, ["planned", "approved", "generating"]), isNull(contentPlanItems.articleId)));
  return Number(articleRow?.value ?? 0) + Number(planRow?.value ?? 0);
}

export async function getTodayAutoFillRuns(): Promise<{
  count: number;
  items: Array<{
    id: string;
    source: string;
    topic: string;
    planItemId: string | null;
    articleId: string | null;
    status: string;
    createdAt: string;
  }>;
}> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const rows = await db
    .select()
    .from(contentAutoFillRuns)
    .where(gte(contentAutoFillRuns.createdAt, startOfDay))
    .orderBy(desc(contentAutoFillRuns.createdAt));
  return {
    count: rows.length,
    items: rows.map((r) => ({
      id: r.id,
      source: r.source,
      topic: r.topic,
      planItemId: r.planItemId,
      articleId: r.articleId,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

// Brukes av Studio/Artikler for «Auto-foreslått»-badge: returnerer settet
// av plan-item-IDer + article-IDer som stammer fra auto-fyll de siste 30
// dagene. Holdt enkel — én join, små resultatsett.
export interface AutoFillRecentEntry {
  source: AutoFillSource | string;
  topic: string;
  reason: string;
}

export interface AutoFillRecentIndex {
  planItemIds: string[];
  articleIds: string[];
  byPlanItemId: Record<string, AutoFillRecentEntry>;
  byArticleId: Record<string, AutoFillRecentEntry>;
}

export async function getRecentAutoFillIndex(): Promise<AutoFillRecentIndex> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      planItemId: contentAutoFillRuns.planItemId,
      articleId: contentAutoFillRuns.articleId,
      source: contentAutoFillRuns.source,
      topic: contentAutoFillRuns.topic,
      reason: contentAutoFillRuns.reason,
    })
    .from(contentAutoFillRuns)
    .where(gte(contentAutoFillRuns.createdAt, since));

  const byPlanItemId: Record<string, AutoFillRecentEntry> = {};
  const byArticleId: Record<string, AutoFillRecentEntry> = {};
  const planItemIds = new Set<string>();
  const articleIds = new Set<string>();
  for (const r of rows) {
    const entry: AutoFillRecentEntry = {
      source: r.source,
      topic: r.topic,
      reason: r.reason ?? "",
    };
    if (r.planItemId) {
      planItemIds.add(r.planItemId);
      byPlanItemId[r.planItemId] = entry;
    }
    if (r.articleId) {
      articleIds.add(r.articleId);
      byArticleId[r.articleId] = entry;
    }
  }
  // Resolve plan-items → genererte article-IDer via articles.planItemId; arve
  // entry fra plan-item så badge-tooltip i Artikler får riktig kilde+reason.
  if (planItemIds.size > 0) {
    const linked = await db
      .select({ id: articles.id, planItemId: articles.planItemId })
      .from(articles)
      .where(inArray(articles.planItemId, Array.from(planItemIds)));
    for (const a of linked) {
      articleIds.add(a.id);
      const e = a.planItemId ? byPlanItemId[a.planItemId] : undefined;
      if (e) byArticleId[a.id] = e;
    }
  }
  return {
    planItemIds: Array.from(planItemIds),
    articleIds: Array.from(articleIds),
    byPlanItemId,
    byArticleId,
  };
}

// ---------------------------------------------------------------------------
// Candidate selection
// ---------------------------------------------------------------------------
async function pickSeoGapCandidates(limit: number): Promise<AutoFillCandidate[]> {
  if (limit <= 0) return [];
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const catRows = await db.execute<{
    category_id: string;
    category_name: string;
    article_count: number;
    view_count: number;
  }>(sql`
    SELECT
      c.id as category_id,
      c.name as category_name,
      COALESCE(COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'published' AND a.deleted_at IS NULL), 0)::int as article_count,
      COALESCE(SUM(pv.views), 0)::int as view_count
    FROM ${categories} c
    LEFT JOIN ${articles} a ON a.category_id = c.id
    LEFT JOIN (
      SELECT a2.category_id, COUNT(*)::int as views
      FROM ${pageViews} pv2
      JOIN ${articles} a2 ON pv2.url = ('/blogg/' || a2.slug)
      WHERE pv2.created_at >= ${since}
      GROUP BY a2.category_id
    ) pv ON pv.category_id = c.id
    GROUP BY c.id, c.name
    ORDER BY article_count ASC, view_count ASC
    LIMIT 20
  `);

  const out: AutoFillCandidate[] = [];
  for (const row of catRows.rows) {
    if (Number(row.article_count) >= 8 && Number(row.view_count) >= 100) continue;
    const [kw] = await db
      .select({ id: keywordSuggestions.id, keyword: keywordSuggestions.keyword })
      .from(keywordSuggestions)
      .where(and(eq(keywordSuggestions.categoryId, row.category_id), eq(keywordSuggestions.used, false)))
      .orderBy(desc(keywordSuggestions.searchVolume))
      .limit(1);
    if (!kw) continue;
    out.push({
      source: "seo_gap",
      topic: kw.keyword,
      reason: `SEO-gap: ${row.category_name} har ${row.article_count} artikler / ${row.view_count} visninger siste 30d`,
      categoryId: row.category_id,
      pillarArticleId: null,
      keywordId: kw.id,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function pickClusterGapCandidates(limit: number): Promise<AutoFillCandidate[]> {
  if (limit <= 0) return [];
  // Klynger med pillar men <3 spokes. Vi teller via articles.pillarArticleId.
  const rows = await db.execute<{
    cluster_id: string;
    cluster_name: string;
    pillar_article_id: string;
    spoke_count: number;
  }>(sql`
    SELECT
      tc.id as cluster_id,
      tc.name as cluster_name,
      tc.pillar_article_id,
      COALESCE(COUNT(a.id) FILTER (WHERE a.cluster_role = 'spoke' AND a.deleted_at IS NULL), 0)::int as spoke_count
    FROM ${topicClusters} tc
    LEFT JOIN ${articles} a ON a.pillar_article_id = tc.pillar_article_id
    WHERE tc.pillar_article_id IS NOT NULL
    GROUP BY tc.id, tc.name, tc.pillar_article_id
    HAVING COALESCE(COUNT(a.id) FILTER (WHERE a.cluster_role = 'spoke' AND a.deleted_at IS NULL), 0) < 3
    ORDER BY spoke_count ASC
    LIMIT 10
  `);

  const out: AutoFillCandidate[] = [];
  for (const row of rows.rows) {
    // Finn ubrukt keyword som passer pillar-keyword (samme kategori som pillar-artikkelen).
    const [pillar] = await db
      .select({ categoryId: articles.categoryId, title: articles.title, keywords: articles.keywords })
      .from(articles)
      .where(eq(articles.id, row.pillar_article_id))
      .limit(1);
    const catId = pillar?.categoryId ?? null;
    let kw: { id: string; keyword: string } | undefined;
    if (catId) {
      const found = await db
        .select({ id: keywordSuggestions.id, keyword: keywordSuggestions.keyword })
        .from(keywordSuggestions)
        .where(and(eq(keywordSuggestions.categoryId, catId), eq(keywordSuggestions.used, false)))
        .orderBy(desc(keywordSuggestions.searchVolume))
        .limit(1);
      kw = found[0];
    }
    if (!kw) continue;
    out.push({
      source: "cluster_gap",
      topic: kw.keyword,
      reason: `Cluster-gap: «${row.cluster_name}» har ${row.spoke_count} spokes (<3)`,
      categoryId: catId,
      pillarArticleId: row.pillar_article_id,
      keywordId: kw.id,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function pickSeasonalCandidates(limit: number): Promise<AutoFillCandidate[]> {
  if (limit <= 0) return [];
  // Enkel sesong-heuristikk: nyeste ubrukte godkjente keyword-suggestions
  // som ikke allerede er plukket av andre kilder. Eksplisitt sesongkalender
  // er ikke implementert i denne kodebasen — bruker derfor «friskeste
  // ubrukte forslag» som best-effort proxy.
  const rows = await db
    .select({
      id: keywordSuggestions.id,
      keyword: keywordSuggestions.keyword,
      categoryId: keywordSuggestions.categoryId,
    })
    .from(keywordSuggestions)
    .where(and(
      eq(keywordSuggestions.used, false),
      eq(keywordSuggestions.approved, true),
    ))
    .orderBy(desc(keywordSuggestions.createdAt))
    .limit(limit * 2);
  return rows.slice(0, limit).map((r) => ({
    source: "seasonal" as const,
    topic: r.keyword,
    reason: "Sesong-radar: friskt ubrukt nøkkelord-forslag",
    categoryId: r.categoryId,
    pillarArticleId: null,
    keywordId: r.id,
  }));
}

export async function selectCandidates(
  needed: number,
  enabledSources: { seoGap: boolean; clusterGap: boolean; seasonal: boolean },
): Promise<AutoFillCandidate[]> {
  const seen = new Set<string>();
  const out: AutoFillCandidate[] = [];
  const dedupe = (cands: AutoFillCandidate[]) => {
    for (const c of cands) {
      const key = c.topic.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
      if (out.length >= needed) break;
    }
  };

  if (enabledSources.seoGap && out.length < needed) {
    dedupe(await pickSeoGapCandidates(needed - out.length));
  }
  if (enabledSources.clusterGap && out.length < needed) {
    dedupe(await pickClusterGapCandidates(needed - out.length));
  }
  if (enabledSources.seasonal && out.length < needed) {
    dedupe(await pickSeasonalCandidates(needed - out.length));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Plan-item enqueue
// ---------------------------------------------------------------------------
async function getOrCreateCurrentPlan(): Promise<string> {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const [existing] = await db
    .select({ id: contentPlans.id })
    .from(contentPlans)
    .where(and(eq(contentPlans.month, month), eq(contentPlans.year, year)))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(contentPlans)
    .values({ month, year, status: "active", notes: "Auto-fyll AI-kø (Task #1138)" })
    .returning({ id: contentPlans.id });
  return created.id;
}

async function enqueueCandidate(
  planId: string,
  candidate: AutoFillCandidate,
): Promise<{ planItemId: string }> {
  const [item] = await db
    .insert(contentPlanItems)
    .values({
      planId,
      keywordId: candidate.keywordId,
      searchPhrase: candidate.topic,
      categoryId: candidate.categoryId,
      publishDate: new Date(),
      status: "approved",
      track: candidate.pillarArticleId ? "spoke" : "pillar",
      pillarArticleId: candidate.pillarArticleId,
      clusterRole: candidate.pillarArticleId ? "spoke" : "standalone",
      notes: `Auto-fyll: ${candidate.reason}`,
    })
    .returning({ id: contentPlanItems.id });

  // Marker keyword som brukt slik at vi ikke plukker den igjen.
  if (candidate.keywordId) {
    await db
      .update(keywordSuggestions)
      .set({ used: true })
      .where(eq(keywordSuggestions.id, candidate.keywordId));
  }
  return { planItemId: item.id };
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------
export async function runContentAutoFill(): Promise<AutoFillRunResult> {
  const ranAt = new Date().toISOString();
  const settings = await getAutoFillSettings();
  const today = await getTodayAutoFillRuns();
  const queueDepth = await getQueueDepth();
  const budget = await checkMonthlyBudget(settings.monthlyBudgetNok);

  const base: Omit<AutoFillRunResult, "reason"> = {
    ranAt,
    enabled: settings.enabled,
    queueDepth,
    threshold: settings.threshold,
    todayCount: today.count,
    dailyCap: settings.dailyCap,
    budget: { spentNok: budget.spentNok, capNok: budget.capNok, ok: budget.ok },
    enqueued: [],
  };

  if (!settings.enabled) {
    return { ...base, reason: "Master-bryter av" };
  }
  if (queueDepth >= settings.threshold) {
    return { ...base, reason: `Kø (${queueDepth}) ≥ terskel (${settings.threshold})` };
  }
  const remainingDaily = settings.dailyCap - today.count;
  if (remainingDaily <= 0) {
    return { ...base, reason: `Daglig cap (${settings.dailyCap}) nådd` };
  }
  if (!budget.ok) {
    return { ...base, reason: `Månedsbudsjett (${budget.capNok} NOK) brukt opp` };
  }

  // Spec: når kø+utkast er under terskel, plukk neste 3 emner.
  // Begrenset kun av gjenstående daglig cap (budsjett er allerede sjekket
  // over som hard stopp). Vi fyller IKKE bare opp til terskelen — målet er
  // å holde et komfortabelt overhead-buffer.
  const want = Math.min(3, remainingDaily);
  const sources = (settings.sourcesEnabled as { seoGap?: boolean; clusterGap?: boolean; seasonal?: boolean }) || DEFAULT_SOURCES;
  const candidates = await selectCandidates(want, {
    seoGap: sources.seoGap !== false,
    clusterGap: sources.clusterGap !== false,
    seasonal: sources.seasonal !== false,
  });

  if (candidates.length === 0) {
    return { ...base, reason: "Ingen kandidater fra valgte kilder" };
  }

  const planId = await getOrCreateCurrentPlan();
  const enqueued: AutoFillRunResult["enqueued"] = [];
  for (const cand of candidates) {
    try {
      const { planItemId } = await enqueueCandidate(planId, cand);
      await db.insert(contentAutoFillRuns).values({
        source: cand.source,
        topic: cand.topic,
        reason: cand.reason,
        planItemId,
        status: "queued",
      });
      enqueued.push({ source: cand.source, topic: cand.topic, planItemId });
      logger.info("ContentAutoFill", `Enqueued «${cand.topic}» from ${cand.source}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await db.insert(contentAutoFillRuns).values({
        source: cand.source,
        topic: cand.topic,
        reason: cand.reason,
        status: "failed",
        errorMessage: msg,
      });
      logger.error("ContentAutoFill", `Failed to enqueue «${cand.topic}»: ${msg}`);
    }
  }

  return {
    ...base,
    reason: `Auto-fylt ${enqueued.length} emne(r)`,
    enqueued,
  };
}
