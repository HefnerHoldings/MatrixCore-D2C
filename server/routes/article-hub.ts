import type { Express } from "express";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { eq, desc, and, gte, isNotNull, inArray, ne } from "drizzle-orm";
import {
  articles,
  categories,
  contentPlanItems,
  reviewComments,
  aiAuditLogs,
  articleVersions,
  pipelineSettings,
  pipelineSettingsChanges,
  topicClusters,
  auditLogs,
  users,
  articleBlueprints,
  articleQualityReports,
  type BlueprintOutlineSection,
} from "@shared/schema";
import { isValidId } from "./shared";
import type { WidgetSuggestion, NoveltyReport, NoveltyStatus } from "@shared/schema";
import { reviseArticleSection, generateArticleRefresh } from "../anthropic";
import { estimateCostNok } from "../scheduler/content-pipeline";
import { runFullCritic, type CriticInput, type CriticResult } from "../engines/critic-engine";
import { logger } from "../logger";
import { sql } from "drizzle-orm";
import { ensureOrbTables, acknowledgeOrbNotification, acknowledgeOrbNotificationsByEntity } from "../orb-memory";
import { storage } from "../storage";
import { z } from "zod";
import { broadcast } from "../websocket";

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function parseSections(html: string): Array<{ index: number; type: string; preview: string; htmlContent: string }> {
  if (!html) return [];
  const sections: Array<{ index: number; type: string; preview: string; htmlContent: string }> = [];
  const splitPattern = /(<h2[\s>]|<h3[\s>]|<figure[\s>]|<blockquote[\s>]|<div\s+class="key-takeaway"|<div\s+class="faq-section")/i;
  const parts = html.split(splitPattern);
  let buffer = "";
  let sectionIndex = 0;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (splitPattern.test(part)) {
      if (buffer.trim()) {
        const text = stripHtml(buffer);
        if (text) {
          sections.push({ index: sectionIndex++, type: "p", preview: text.slice(0, 100), htmlContent: buffer.trim() });
        }
      }
      buffer = "";
      let fullBlock = part;
      if (i + 1 < parts.length && !splitPattern.test(parts[i + 1])) {
        fullBlock += parts[i + 1];
        i++;
      }
      let type = "p";
      if (/^<h2/i.test(part)) type = "h2";
      else if (/^<h3/i.test(part)) type = "h3";
      else if (/^<figure/i.test(part)) type = "figure";
      else if (/^<blockquote/i.test(part)) type = "blockquote";
      else if (/key-takeaway/i.test(part)) type = "key-takeaway";
      else if (/faq-section/i.test(part)) type = "faq";
      const text = stripHtml(fullBlock);
      sections.push({ index: sectionIndex++, type, preview: text.slice(0, 100), htmlContent: fullBlock.trim() });
    } else {
      buffer += part;
    }
  }
  if (buffer.trim()) {
    const text = stripHtml(buffer);
    if (text) {
      sections.push({ index: sectionIndex++, type: "p", preview: text.slice(0, 100), htmlContent: buffer.trim() });
    }
  }
  return sections;
}

function inferFunnelStage(article: { keywords: string | null; categoryId: string | null }): "cold" | "warm" | "hot" {
  const kw = (article.keywords || "").toLowerCase();
  if (/kjøp|bestill|tilbud|rabatt|pris/.test(kw)) return "hot";
  if (/anmeldelse|erfaring|sammenligning|test/.test(kw)) return "warm";
  return "cold";
}

function buildCriticInput(article: {
  title: string;
  excerpt: string | null;
  content: string;
  shortAnswer: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  categoryId: string | null;
}): CriticInput {
  const intro = stripHtml(article.content || "").slice(0, 600);
  return {
    texts: {
      title: article.title,
      excerpt: article.excerpt || "",
      shortAnswer: article.shortAnswer || "",
      metaTitle: article.metaTitle || "",
      metaDescription: article.metaDescription || "",
      intro,
    },
    angle: {
      hookCategory: "informational",
      trigger: article.keywords || "betakaroten",
      title: article.title,
    },
    funnelStage: inferFunnelStage(article),
    platform: "blog",
  };
}

// Task #637 — typesikker parsing av lagrede widget-forslag (jsonb).
// Filtrerer bort poster som ikke matcher schema-en for å unngå any-cast.
const VALID_WIDGET_POSITIONS: ReadonlySet<WidgetSuggestion["position"]> = new Set([
  "before-first-h2",
  "after-first-h2",
  "before-h2-index",
  "after-h2-index",
  "end-of-article",
]);

function isWidgetSuggestion(value: unknown): value is WidgetSuggestion {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.widgetType === "string" &&
    typeof v.position === "string" &&
    VALID_WIDGET_POSITIONS.has(v.position as WidgetSuggestion["position"]) &&
    typeof v.confidence === "number" &&
    typeof v.reason === "string"
  );
}

function parseStoredWidgetSuggestions(raw: unknown): WidgetSuggestion[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isWidgetSuggestion);
}

// Task #651 — pure helpers ekstrahert ut av handleren slik at vi kan
// dekke aggregerings- og klynge-logikken i node:test uten en levende DB.

/** Bygger den endelige listen av artikkel-IDer som "tilhører" en klynge:
 *  pillaren selv + alle spokes som peker på pillaren via pillarArticleId.
 *  Brukes til å filtrere quality-stats-vinduet til en spesifikk klynge.
 *  - Returnerer `[]` hvis klyngen ikke finnes eller ikke har noen pillar
 *    (handleren tolker tomt array som "tomt resultat" uten DB-runde). */
export function buildClusterArticleIds(
  cluster: { pillarArticleId: string | null } | null | undefined,
  spokes: Array<{ id: string }>,
): string[] {
  if (!cluster?.pillarArticleId) return [];
  const ids = new Set<string>([cluster.pillarArticleId]);
  for (const s of spokes) {
    if (s.id) ids.add(s.id);
  }
  return Array.from(ids);
}

export type QualityStatsRow = {
  id: string;
  noveltyReport: NoveltyReport | null;
  widgetSuggestions: unknown;
  /** Brukes som fallback-bøtte-dato når novelty-rapporten mangler
   *  `computedAt` (eldre rapporter). Aggregeringen tåler null. */
  updatedAt?: Date | null;
};

export type QualityStatsFilters = {
  days: number;
  clusterId: string | null;
  categoryId: string | null;
  /** Task #1027 — når satt, ekskluderes denne artikkelen fra rad-utvalget
   *  som mater novelty-snitt og bøtte-prosenter. Frontend bruker dette i
   *  "Denne artikkelen vs. klyngen"-panelet slik at sammenligningen ikke
   *  inkluderer artikkelen selv (som ellers ville drøyet snittet mot sin
   *  egen score og dempet differanse-pilen). */
  excludeArticleId?: string | null;
};

export type NoveltyTimeseriesBucket = {
  date: string;
  green: number;
  yellow: number;
  red: number;
};

// Task #664 — pipeline-versjon-bytter innenfor samme vindu som tidsserien.
// `date` er UTC-dagsnøkkel (YYYY-MM-DD) som matcher bøtte-nøklene fra
// `buildNoveltyWindow`, slik at frontend kan plassere ReferenceLine direkte
// på X-aksen uten ekstra mapping. Flere endringer samme dag slås sammen
// til ett objekt med begge oppsummeringene.
export type PipelineChangeMarker = {
  date: string;
  summary: string;
};

// Task #1784 — Aggregert oversikt over hvor godt AI-en faktisk fulgte
// blueprint-disposisjonen på tvers av artikler. Per-artikkel-diffen vises
// allerede i Innhold-fanen (OutlineDiffPanel), men redaksjonen trenger et
// klynge-/kategori-vidt bilde for å fange systematiske prompt-svakheter.
export type OutlineArticleMatch = {
  articleId: string;
  title: string;
  slug: string;
  plannedCount: number;
  matchedCount: number;
  missingCount: number;
  /** 0..1 — andel planlagte H2/H3-overskrifter AI-en faktisk skrev. */
  matchRate: number;
};

export type OutlineStats = {
  articlesWithBlueprint: number;
  /** Vektet snitt-match-rate (per artikkel, ikke per overskrift) avrundet
   *  til tre desimaler. Null når ingen artikler i utvalget har blueprint. */
  avgMatchRate: number | null;
  totalPlanned: number;
  totalMatched: number;
  totalMissing: number;
  /** Inntil 10 artikler med flest manglende seksjoner. Sortert primært
   *  etter `missingCount` desc, sekundært etter `matchRate` asc slik at
   *  artikler med høy andel avvik kommer først ved likt antall. */
  topMissing: OutlineArticleMatch[];
};

function normalizeHeading(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export function extractActualHeadings(html: string): Array<{ heading: string; level: "H2" | "H3" }> {
  if (!html) return [];
  const out: Array<{ heading: string; level: "H2" | "H3" }> = [];
  const re = /<(h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const level = m[1].toUpperCase() as "H2" | "H3";
    const heading = m[2].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (heading) out.push({ heading, level });
  }
  return out;
}

/** Speiler `buildOutlineDiff` i `HubTabs.tsx` (klient-siden) men returnerer
 *  bare aggregerte tellinger — ikke per-rad-diffen. Match = en planlagt
 *  overskrift som finnes (case/whitespace-insensitivt) blant artikkelens
 *  faktiske H2/H3. Hvert faktisk match brukes maks én gang. */
export function computeOutlineMatch(
  planned: BlueprintOutlineSection[],
  actual: Array<{ heading: string; level: "H2" | "H3" }>,
): { plannedCount: number; matchedCount: number; missingCount: number } {
  const actualNorm = actual.map((a) => normalizeHeading(a.heading));
  const used = new Set<number>();
  let matched = 0;
  for (const p of planned) {
    const pn = normalizeHeading(p.heading);
    const idx = actualNorm.findIndex((a, i) => !used.has(i) && a === pn);
    if (idx !== -1) {
      used.add(idx);
      matched += 1;
    }
  }
  return {
    plannedCount: planned.length,
    matchedCount: matched,
    missingCount: planned.length - matched,
  };
}

export function aggregateOutlineStats(items: OutlineArticleMatch[]): OutlineStats {
  if (items.length === 0) {
    return {
      articlesWithBlueprint: 0,
      avgMatchRate: null,
      totalPlanned: 0,
      totalMatched: 0,
      totalMissing: 0,
      topMissing: [],
    };
  }
  let totalPlanned = 0;
  let totalMatched = 0;
  let totalMissing = 0;
  let sumRate = 0;
  for (const it of items) {
    totalPlanned += it.plannedCount;
    totalMatched += it.matchedCount;
    totalMissing += it.missingCount;
    sumRate += it.matchRate;
  }
  const topMissing = items
    .filter((i) => i.missingCount > 0)
    .sort((a, b) => (b.missingCount - a.missingCount) || (a.matchRate - b.matchRate))
    .slice(0, 10);
  return {
    articlesWithBlueprint: items.length,
    avgMatchRate: Math.round((sumRate / items.length) * 1000) / 1000,
    totalPlanned,
    totalMatched,
    totalMissing,
    topMissing,
  };
}

export type QualityStatsResponse = {
  filters: QualityStatsFilters;
  articlesAnalyzed: number;
  novelty: {
    total: number;
    counts: Record<NoveltyStatus, number>;
    percentages: Record<NoveltyStatus, number>;
    avgScore: number | null;
    /** Task #1028 — snitt-scores for intro/konklusjon-segmenter når
     *  artiklene har `noveltyReport.segments`. Null når ingen artikkel
     *  i utvalget har segment-data, slik at frontend kan falle stille
     *  tilbake i stedet for å vise 0.00 som "ekte" snitt. */
    introAvgScore: number | null;
    conclusionAvgScore: number | null;
    autoRegenAttempted: number;
    autoRegenSuccess: number;
  };
  /** Task #649 — daglig fordeling av grønn/gul/rød i samme vindu som
   *  `filters.days` definerer. Alltid nøyaktig `filters.days` bøtter,
   *  sortert stigende på dato (UTC), siste bøtte = dagens UTC-dato. */
  buckets: NoveltyTimeseriesBucket[];
  /** Task #664 — pipeline-versjon-bytter innenfor samme vindu, sortert
   *  stigende på dato. Frontend tegner én vertikal markørlinje per rad.
   *  Tom liste = ingen sporede konfig-endringer i vinduet. */
  pipelineChanges: PipelineChangeMarker[];
  widgets: {
    totalSuggestions: number;
    totalInjected: number;
    topTypes: Array<{ widgetType: string; suggested: number; injected: number }>;
  };
  /** Task #1784 — Aggregert disposisjons-treffprosent for artikler i
   *  utvalget som har en blueprint med `outline`. Tom shape (0/0/null/[])
   *  når ingen artikler i utvalget har blueprint. */
  outline: OutlineStats;
};

// Task #649 — pure helper: byggvinduet for den daglige novelty-tidsserien.
// Returnerer nøyaktig `days` UTC-baserte kalenderdager, der den siste alltid
// er dagens UTC-dato. Brukes både til å filtrere artikler i DB og til å
// bygge bøttene som returneres til frontend, slik at filter og bøtter
// alltid er samkjørte.
export function buildNoveltyWindow(days: number, now: Date = new Date()): {
  startUtcMs: number;
  endUtcMs: number;
  dayKeys: string[];
} {
  const safeDays = Number.isFinite(days) && days > 0 ? Math.min(Math.floor(days), 365) : 7;
  const endUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startUtcMs = endUtcMs - (safeDays - 1) * 24 * 60 * 60 * 1000;
  const dayKeys: string[] = [];
  for (let t = startUtcMs; t <= endUtcMs; t += 24 * 60 * 60 * 1000) {
    const d = new Date(t);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    dayKeys.push(`${y}-${m}-${day}`);
  }
  return { startUtcMs, endUtcMs, dayKeys };
}

function ymdUtc(d: Date): string {
  if (!Number.isFinite(d.getTime())) return "";
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Aggregerer quality-stats for en allerede DB-filtrert rad-liste.
 *  - Prosenter rundes til én desimal (Math.round((n/total) * 1000)/10).
 *  - avgScore er null når ingen artikler har en numerisk novelty-score.
 *  - autoRegenSuccess teller bare når `autoRegenAttempted` er sant OG
 *    statusen ikke endte rød (altså regen "lyktes" i å unngå rødt nivå).
 *  - topTypes sorteres etter `injected` desc, og ved likhet etter
 *    `suggested` desc (slik at injiserte widgets alltid vinner over
 *    bare-foreslåtte med samme injected-tall).
 *  - Når aggregert sett er tomt, returnerer vi en stabil tom shape som
 *    matcher fast-path-en i handleren ved tom klynge. */
// Task #664 — pure helper: bygger pipeline-markørene som returneres til
// frontend. Filtrerer endringer som faller utenfor vinduet, bøtter dem
// pr UTC-dag (samme dagsnøkler som novelty-bøttene), og slår sammen flere
// endringer på samme dag til én oppsummering.
export function buildPipelineChangeMarkers(
  changes: Array<{ changedAt: Date | string | null; summary: string | null }>,
  dayKeys: string[],
): PipelineChangeMarker[] {
  if (dayKeys.length === 0) return [];
  const dayKeySet = new Set(dayKeys);
  const byDate = new Map<string, string[]>();
  for (const c of changes) {
    if (!c.summary) continue;
    const d = c.changedAt instanceof Date ? c.changedAt : c.changedAt ? new Date(c.changedAt) : null;
    if (!d || !Number.isFinite(d.getTime())) continue;
    const key = ymdUtc(d);
    if (!dayKeySet.has(key)) continue;
    const arr = byDate.get(key) ?? [];
    arr.push(c.summary);
    byDate.set(key, arr);
  }
  const markers: PipelineChangeMarker[] = [];
  for (const key of dayKeys) {
    const summaries = byDate.get(key);
    if (!summaries || summaries.length === 0) continue;
    markers.push({ date: key, summary: summaries.join(" • ") });
  }
  return markers;
}

export function aggregateQualityStats(
  rows: QualityStatsRow[],
  filters: QualityStatsFilters,
  now: Date = new Date(),
  pipelineChanges: Array<{ changedAt: Date | string | null; summary: string | null }> = [],
  outlineItems: OutlineArticleMatch[] = [],
): QualityStatsResponse {
  const noveltyCounts: Record<NoveltyStatus, number> = { green: 0, yellow: 0, red: 0 };
  let scoreSum = 0;
  let scoreCount = 0;
  // Task #1028 — separate akkumulator for intro/konklusjon-segmenter slik
  // at vi kan vise per-segment-sammenligning mot klyngen i Kvalitet-tab-en.
  let introScoreSum = 0;
  let introScoreCount = 0;
  let conclusionScoreSum = 0;
  let conclusionScoreCount = 0;
  let autoRegenAttempted = 0;
  let autoRegenSuccess = 0;

  const widgetTypeAgg = new Map<string, { suggested: number; injected: number }>();
  let totalSuggestions = 0;
  let totalInjected = 0;

  // Task #649 — daglige bøtter (UTC) for grønn/gul/rød. Bruker
  // `noveltyReport.computedAt` når det finnes, ellers faller vi tilbake
  // til artikkelens `updatedAt` slik at gamle rapporter uten timestamp
  // fortsatt vises.
  const bucketMap = new Map<string, { green: number; yellow: number; red: number }>();

  for (const row of rows) {
    const nr = row.noveltyReport;
    if (nr && (nr.status === "green" || nr.status === "yellow" || nr.status === "red")) {
      noveltyCounts[nr.status] += 1;
      if (typeof nr.score === "number" && Number.isFinite(nr.score)) {
        scoreSum += nr.score;
        scoreCount += 1;
      }
      if (nr.autoRegenAttempted) {
        autoRegenAttempted += 1;
        if (nr.status !== "red") autoRegenSuccess += 1;
      }
      // Task #1028 — segment-snitt. Eldre rapporter mangler `segments`
      // helt, så vi går via valgfrie kjeder og hopper over ikke-numeriske
      // verdier på samme måte som hovedscore-en over.
      const introScore = nr.segments?.intro?.score;
      if (typeof introScore === "number" && Number.isFinite(introScore)) {
        introScoreSum += introScore;
        introScoreCount += 1;
      }
      const conclusionScore = nr.segments?.conclusion?.score;
      if (typeof conclusionScore === "number" && Number.isFinite(conclusionScore)) {
        conclusionScoreSum += conclusionScore;
        conclusionScoreCount += 1;
      }
      const computed = nr.computedAt ? new Date(nr.computedAt) : null;
      const bucketDate =
        computed && Number.isFinite(computed.getTime()) ? computed : row.updatedAt ?? null;
      const key = bucketDate instanceof Date ? ymdUtc(bucketDate) : "";
      if (key) {
        const b = bucketMap.get(key) ?? { green: 0, yellow: 0, red: 0 };
        b[nr.status] += 1;
        bucketMap.set(key, b);
      }
    }
    const suggestions = parseStoredWidgetSuggestions(row.widgetSuggestions);
    for (const s of suggestions) {
      totalSuggestions += 1;
      if (s.injected) totalInjected += 1;
      const bucket = widgetTypeAgg.get(s.widgetType) ?? { suggested: 0, injected: 0 };
      bucket.suggested += 1;
      if (s.injected) bucket.injected += 1;
      widgetTypeAgg.set(s.widgetType, bucket);
    }
  }

  const totalNovelty = noveltyCounts.green + noveltyCounts.yellow + noveltyCounts.red;
  const pct = (n: number) => (totalNovelty === 0 ? 0 : Math.round((n / totalNovelty) * 1000) / 10);

  const topTypes = Array.from(widgetTypeAgg.entries())
    .map(([widgetType, c]) => ({ widgetType, suggested: c.suggested, injected: c.injected }))
    .sort((a, b) => (b.injected - a.injected) || (b.suggested - a.suggested))
    .slice(0, 5);

  // Bygg en sammenhengende serie på `filters.days` UTC-dager (start..end inkl.),
  // slik at frontend får nøyaktig N stolper og kan tegne tomme dager
  // uten ekstra logikk.
  const { dayKeys } = buildNoveltyWindow(filters.days, now);
  const buckets: NoveltyTimeseriesBucket[] = dayKeys.map((key) => {
    const b = bucketMap.get(key) ?? { green: 0, yellow: 0, red: 0 };
    return { date: key, green: b.green, yellow: b.yellow, red: b.red };
  });

  return {
    filters,
    articlesAnalyzed: rows.length,
    novelty: {
      total: totalNovelty,
      counts: noveltyCounts,
      percentages: {
        green: pct(noveltyCounts.green),
        yellow: pct(noveltyCounts.yellow),
        red: pct(noveltyCounts.red),
      },
      avgScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 1000) / 1000 : null,
      introAvgScore:
        introScoreCount > 0 ? Math.round((introScoreSum / introScoreCount) * 1000) / 1000 : null,
      conclusionAvgScore:
        conclusionScoreCount > 0
          ? Math.round((conclusionScoreSum / conclusionScoreCount) * 1000) / 1000
          : null,
      autoRegenAttempted,
      autoRegenSuccess,
    },
    buckets,
    pipelineChanges: buildPipelineChangeMarkers(pipelineChanges, dayKeys),
    widgets: {
      totalSuggestions,
      totalInjected,
      topTypes,
    },
    outline: aggregateOutlineStats(outlineItems),
  };
}

export function registerArticleHubRoutes(app: Express): void {
  // Task #639 — Aggregert kvalitets-dashboard for novelty + widget-data.
  // Leser direkte fra `articles.novelty_report` + `articles.widget_suggestions`
  // (skrevet av scheduler/post-prosessering i Task #637) og returnerer trender
  // som redaksjonen kan filtrere på klynge/kategori og siste 7/30 dager.
  // NB: må registreres FØR `/:articleId`-ruten under, ellers fanger den
  // "quality-stats" som articleId.
  app.get("/api/admin/article-hub/quality-stats", requireAdmin, async (req, res) => {
    try {
      const daysRaw = Number.parseInt(String(req.query.days ?? "7"), 10);
      const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(daysRaw, 365) : 7;

      const clusterIdRaw = typeof req.query.clusterId === "string" ? req.query.clusterId : "";
      const categoryIdRaw = typeof req.query.categoryId === "string" ? req.query.categoryId : "";
      const excludeArticleIdRaw =
        typeof req.query.excludeArticleId === "string" ? req.query.excludeArticleId : "";
      const clusterId = clusterIdRaw && isValidId(clusterIdRaw) ? clusterIdRaw : null;
      const categoryId = categoryIdRaw && isValidId(categoryIdRaw) ? categoryIdRaw : null;
      // Task #1027 — frontend sender artikkelens id i "Denne vs. klyngen"-
      // panelet. Vi ekskluderer raden i DB-spørringen slik at den ikke drar
      // sitt eget snitt og bøtte-prosenter (rapporten sammenlignes mot et
      // rent baseline-utvalg).
      const excludeArticleId =
        excludeArticleIdRaw && isValidId(excludeArticleIdRaw) ? excludeArticleIdRaw : null;

      // Task #649 — DB-vinduet er kalenderbasert i UTC og samkjørt med
      // bøttene som `aggregateQualityStats` produserer (begge bruker
      // `buildNoveltyWindow`). Dermed får redaksjonen alltid presist
      // `days` stolper og bøtte-summer som matcher novelty-totalene.
      const { startUtcMs } = buildNoveltyWindow(days);
      const since = new Date(startUtcMs);

      // Klyngefilter: en artikkel "tilhører" en klynge enten ved å være selve
      // pillaren eller ved å peke på pillaren via pillarArticleId.
      let clusterArticleIds: string[] | null = null;
      if (clusterId) {
        const [cluster] = await db
          .select({ id: topicClusters.id, pillarArticleId: topicClusters.pillarArticleId })
          .from(topicClusters)
          .where(eq(topicClusters.id, clusterId))
          .limit(1);
        if (!cluster?.pillarArticleId) {
          clusterArticleIds = [];
        } else {
          const spokeRows = await db
            .select({ id: articles.id })
            .from(articles)
            .where(eq(articles.pillarArticleId, cluster.pillarArticleId));
          clusterArticleIds = buildClusterArticleIds(cluster, spokeRows);
        }
      }

      const filters: QualityStatsFilters = { days, clusterId, categoryId, excludeArticleId };

      // Task #664 — pipeline-versjon-bytter i samme vindu. Hentes uavhengig
      // av artikkel-filteret (klynge/kategori) siden en pipeline-endring er
      // global og påvirker alle artikler. Begrenset til samme tidsvindu som
      // bøttene slik at markørene alltid er innenfor X-aksen.
      const pipelineChangeRows = await db
        .select({
          changedAt: pipelineSettingsChanges.changedAt,
          summary: pipelineSettingsChanges.summary,
        })
        .from(pipelineSettingsChanges)
        .where(gte(pipelineSettingsChanges.changedAt, since))
        .orderBy(pipelineSettingsChanges.changedAt);

      const conditions = [
        gte(articles.updatedAt, since),
        isNotNull(articles.noveltyReport),
      ];
      if (categoryId) conditions.push(eq(articles.categoryId, categoryId));
      // Task #1027 — ekskluder den åpne artikkelen fra klynge-snittet/bøttene.
      if (excludeArticleId) conditions.push(ne(articles.id, excludeArticleId));
      if (clusterArticleIds !== null) {
        if (clusterArticleIds.length === 0) {
          // Ingen artikler i klyngen → tomt resultat uten ekstra DB-runde.
          // `aggregateQualityStats([], filters)` gir også tomme `buckets`-rader
          // (fyllt med 0/0/0) for hele vinduet, slik at frontend-grafen
          // håndterer tom-tilstanden uten ekstra spesial-logikk. Pipeline-
          // markørene tas likevel med — de er globale og hjelper å forklare
          // hvorfor en klynge-spesifikk fordeling endret seg.
          return res.json(aggregateQualityStats([], filters, new Date(), pipelineChangeRows));
        }
        conditions.push(inArray(articles.id, clusterArticleIds));
      }

      const rows = await db
        .select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          content: articles.content,
          updatedAt: articles.updatedAt,
          noveltyReport: articles.noveltyReport,
          widgetSuggestions: articles.widgetSuggestions,
        })
        .from(articles)
        .where(and(...conditions))
        .limit(2000);

      // Task #1784 — Hent siste blueprint per artikkel i utvalget og bygg
      // outline-match-statistikk. Vi bruker bare den nyeste blueprintens
      // outline (samme valg som ArticleHub-detalj-endepunktet) slik at
      // diff-beregningen matcher det redaksjonen ser i Innhold-fanen.
      const articleIdsForOutline = rows.map((r) => r.id);
      const outlineItems: OutlineArticleMatch[] = [];
      if (articleIdsForOutline.length > 0) {
        const blueprintRows = await db
          .select({
            articleId: articleBlueprints.articleId,
            outline: articleBlueprints.outline,
            updatedAt: articleBlueprints.updatedAt,
          })
          .from(articleBlueprints)
          .where(inArray(articleBlueprints.articleId, articleIdsForOutline));

        const latestByArticle = new Map<string, BlueprintOutlineSection[]>();
        const latestUpdatedAt = new Map<string, number>();
        for (const bp of blueprintRows) {
          if (!bp.articleId) continue;
          if (!Array.isArray(bp.outline) || bp.outline.length === 0) continue;
          const ts = bp.updatedAt instanceof Date ? bp.updatedAt.getTime() : 0;
          const prev = latestUpdatedAt.get(bp.articleId) ?? -1;
          if (ts >= prev) {
            latestUpdatedAt.set(bp.articleId, ts);
            latestByArticle.set(bp.articleId, bp.outline);
          }
        }

        for (const r of rows) {
          const planned = latestByArticle.get(r.id);
          if (!planned || planned.length === 0) continue;
          const actual = extractActualHeadings(r.content || "");
          const m = computeOutlineMatch(planned, actual);
          outlineItems.push({
            articleId: r.id,
            title: r.title,
            slug: r.slug,
            plannedCount: m.plannedCount,
            matchedCount: m.matchedCount,
            missingCount: m.missingCount,
            matchRate:
              m.plannedCount > 0
                ? Math.round((m.matchedCount / m.plannedCount) * 1000) / 1000
                : 0,
          });
        }
      }

      res.json(aggregateQualityStats(
        rows.map(r => ({
          id: r.id,
          noveltyReport: r.noveltyReport as NoveltyReport | null,
          widgetSuggestions: r.widgetSuggestions,
          updatedAt: r.updatedAt ?? null,
        })),
        filters,
        new Date(),
        pipelineChangeRows,
        outlineItems,
      ));
    } catch (error) {
      logger.error("ArticleHub", "Quality stats error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kvalitets-statistikk" });
    }
  });

  // Task #650 — Drill-down fra widget-toppliste til artiklene som faktisk
  // ble matchet av en gitt widget-type. Bruker samme tidsvindu / klynge /
  // kategori-filter som hoved-`quality-stats`-endepunktet og returnerer
  // artikkel-metadata (status, kategori, klynge) + om widgeten ble injisert.
  app.get("/api/admin/article-hub/quality-stats/widget-articles", requireAdmin, async (req, res) => {
    try {
      const widgetType = typeof req.query.type === "string" ? req.query.type.trim() : "";
      if (!widgetType) {
        return res.status(400).json({ error: "Mangler 'type'-parameter" });
      }

      const daysRaw = Number.parseInt(String(req.query.days ?? "7"), 10);
      const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(daysRaw, 365) : 7;

      const clusterIdRaw = typeof req.query.clusterId === "string" ? req.query.clusterId : "";
      const categoryIdRaw = typeof req.query.categoryId === "string" ? req.query.categoryId : "";
      const clusterId = clusterIdRaw && isValidId(clusterIdRaw) ? clusterIdRaw : null;
      const categoryId = categoryIdRaw && isValidId(categoryIdRaw) ? categoryIdRaw : null;

      // Task #1026 — `?all=1` bestiller HELE artikkellisten i stedet for de
      // første 200. Brukes av CSV-eksporten i Kvalitets-dashbordet slik at
      // redaksjonen får komplette rapporter også for store widget-buckets.
      // UI-listen lar fortsatt være å sette flagget og får topp-200 som før.
      const wantsAll = req.query.all === "1" || req.query.all === "true";

      const since = new Date();
      since.setDate(since.getDate() - days);

      // Samme klyngelogikk som /quality-stats: pillar + spokes.
      let clusterArticleIds: string[] | null = null;
      let clusterName: string | null = null;
      if (clusterId) {
        const [cluster] = await db
          .select({ id: topicClusters.id, name: topicClusters.name, pillarArticleId: topicClusters.pillarArticleId })
          .from(topicClusters)
          .where(eq(topicClusters.id, clusterId))
          .limit(1);
        clusterName = cluster?.name ?? null;
        if (!cluster?.pillarArticleId) {
          clusterArticleIds = [];
        } else {
          const spokeRows = await db
            .select({ id: articles.id })
            .from(articles)
            .where(eq(articles.pillarArticleId, cluster.pillarArticleId));
          clusterArticleIds = [cluster.pillarArticleId, ...spokeRows.map(r => r.id)];
        }
      }

      const conditions = [
        gte(articles.updatedAt, since),
        isNotNull(articles.widgetSuggestions),
      ];
      if (categoryId) conditions.push(eq(articles.categoryId, categoryId));
      if (clusterArticleIds !== null) {
        if (clusterArticleIds.length === 0) {
          return res.json({
            filters: { days, clusterId, categoryId, widgetType },
            articles: [],
          });
        }
        conditions.push(inArray(articles.id, clusterArticleIds));
      }

      const rows = await db
        .select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          status: articles.status,
          updatedAt: articles.updatedAt,
          categoryId: articles.categoryId,
          pillarArticleId: articles.pillarArticleId,
          widgetSuggestions: articles.widgetSuggestions,
        })
        .from(articles)
        .where(and(...conditions))
        // Task #1026 — bump scan-taket når CSV-eksporten ber om hele settet
        // (`?all=1`). 2000 dekker UI-en (som uansett bare trenger 200), men
        // CSV må kunne romme hele bucket-en for store kataloger.
        .limit(wantsAll ? 50000 : 2000);

      // Lookup tabell for kategori- og klynge-navn brukt i drill-down listen.
      const categoryIds = Array.from(new Set(rows.map(r => r.categoryId).filter((v): v is string => !!v)));
      const categoryNameById = new Map<string, string>();
      if (categoryIds.length > 0) {
        const catRows = await db
          .select({ id: categories.id, name: categories.name })
          .from(categories)
          .where(inArray(categories.id, categoryIds));
        for (const c of catRows) categoryNameById.set(c.id, c.name);
      }

      // Klynge-navn hentes via pillarArticleId — én klynge per pillar.
      // Vi inkluderer både artiklenes egen `pillarArticleId` (spokes) OG
      // artiklenes egen `id` (pillarer peker ikke på seg selv via spoke-feltet),
      // slik at også selve pillarartikkelen får riktig klyngenavn uavhengig
      // av om brukeren har satt et klyngefilter.
      const pillarLookupIds = Array.from(new Set([
        ...rows.map(r => r.pillarArticleId).filter((v): v is string => !!v),
        ...rows.map(r => r.id),
      ]));
      const clusterNameByPillar = new Map<string, string>();
      if (pillarLookupIds.length > 0) {
        const clusterRows = await db
          .select({ name: topicClusters.name, pillarArticleId: topicClusters.pillarArticleId })
          .from(topicClusters)
          .where(inArray(topicClusters.pillarArticleId, pillarLookupIds));
        for (const c of clusterRows) {
          if (c.pillarArticleId) clusterNameByPillar.set(c.pillarArticleId, c.name);
        }
      }

      const matches: Array<{
        id: string;
        title: string;
        slug: string;
        status: string;
        category: string | null;
        cluster: string | null;
        injected: boolean;
        confidence: number;
        position: WidgetSuggestion["position"];
        reason: string;
        updatedAt: Date;
      }> = [];

      for (const row of rows) {
        const suggestions = parseStoredWidgetSuggestions(row.widgetSuggestions);
        // En artikkel kan ha flere forslag av samme type; pick den med høyest
        // confidence, og marker som injisert hvis NOEN av dem ble injisert.
        const ofType = suggestions.filter(s => s.widgetType === widgetType);
        if (ofType.length === 0) continue;

        const injected = ofType.some(s => s.injected);
        const best = ofType.reduce((acc, s) =>
          (s.confidence ?? 0) > (acc.confidence ?? 0) ? s : acc, ofType[0]);

        matches.push({
          id: row.id,
          title: row.title,
          slug: row.slug,
          status: row.status,
          category: row.categoryId ? (categoryNameById.get(row.categoryId) ?? null) : null,
          // Spoke → klyngen til pillaren den peker på.
          // Pillar → klyngen som har denne artikkelen som pillarArticleId.
          // Ellers: fall tilbake på klynge-navnet fra filter-konteksten.
          cluster: row.pillarArticleId
            ? (clusterNameByPillar.get(row.pillarArticleId) ?? clusterName)
            : (clusterNameByPillar.get(row.id) ?? (clusterArticleIds && clusterArticleIds.includes(row.id) ? clusterName : null)),
          injected,
          confidence: best.confidence,
          position: best.position,
          reason: best.reason,
          updatedAt: row.updatedAt,
        });
      }

      // Sortering: ikke-injisert først — det er de handlingsorienterte sakene
      // ("hvorfor ble denne aldri satt inn?"). Innenfor hver gruppe: høyest
      // confidence, så nyeste oppdatering.
      matches.sort((a, b) => {
        if (a.injected !== b.injected) return a.injected ? 1 : -1;
        if (a.confidence !== b.confidence) return b.confidence - a.confidence;
        return b.updatedAt.getTime() - a.updatedAt.getTime();
      });

      // Task #1026 — UI-en henter topp-200; CSV-eksporten setter `?all=1`
      // og får hele settet slik at "last ned CSV" faktisk gir komplette
      // rapporter, ikke en stille avkortet liste.
      const limited = wantsAll ? matches : matches.slice(0, 200);
      res.json({
        filters: { days, clusterId, categoryId, widgetType },
        articles: limited.map(m => ({
          ...m,
          updatedAt: m.updatedAt.toISOString(),
        })),
      });
    } catch (error) {
      logger.error("ArticleHub", "Widget articles drill-down error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente artikkel-listen" });
    }
  });

  // Task #666 — Vis varsel-historikk og cooldown-status for kvalitets-
  // overvåkeren (`processNoveltyQualityAlerts`). Returnerer de siste N
  // varslene av typene `novelty_red_high` og `auto_regen_low` med
  // metadata (observed/threshold), samt en "cooldown"-blokk per type
  // som forteller når neste varsel tidligst kan fyres. Tersklene
  // (`noveltyRedAlertPct`, `autoRegenSuccessFloor`, `noveltyAlertCooldownHours`)
  // hentes fra `pipelineSettings` slik at UI-en speiler de samme
  // verdiene scheduleren faktisk bruker. Må registreres FØR
  // `/:articleId`-ruten, ellers fanger den "quality-alerts" som articleId.
  app.get("/api/admin/article-hub/quality-alerts", requireAdmin, async (req, res) => {
    try {
      await ensureOrbTables();

      const limitRaw = Number.parseInt(String(req.query.limit ?? "20"), 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 20;

      const [settings] = await db.select().from(pipelineSettings).limit(1);
      const cooldownHoursRaw = settings?.noveltyAlertCooldownHours ?? 24;
      const cooldownHours = Number.isFinite(cooldownHoursRaw) && cooldownHoursRaw > 0
        ? Math.min(Math.max(1, Math.floor(cooldownHoursRaw)), 24 * 30)
        : 24;
      const redAlertPct = Number(settings?.noveltyRedAlertPct ?? 0.30);
      const autoRegenFloor = Number(settings?.autoRegenSuccessFloor ?? 0.50);

      const alertRows = (await db.execute(sql`
        SELECT id, type, title, message, severity, read, metadata,
               created_at, acknowledged_at, acknowledged_by
        FROM orb_notifications
        WHERE type IN ('novelty_red_high', 'auto_regen_low')
        ORDER BY created_at DESC
        LIMIT ${limit}
      `)).rows as Array<{
        id: string;
        type: string;
        title: string;
        message: string;
        severity: string;
        read: boolean;
        metadata: unknown;
        created_at: Date | string;
        acknowledged_at: Date | string | null;
        acknowledged_by: string | null;
      }>;

      const cooldownRows = (await db.execute(sql`
        SELECT type, MAX(created_at) AS last_at
        FROM orb_notifications
        WHERE type IN ('novelty_red_high', 'auto_regen_low')
          AND acknowledged_at IS NULL
          AND created_at > NOW() - (${cooldownHours} || ' hours')::interval
        GROUP BY type
      `)).rows as Array<{ type: string; last_at: Date | string }>;

      const cooldownByType = new Map<string, Date>();
      for (const row of cooldownRows) {
        const lastAt = row.last_at instanceof Date ? row.last_at : new Date(row.last_at);
        if (!Number.isNaN(lastAt.getTime())) cooldownByType.set(row.type, lastAt);
      }

      const buildCooldown = (type: "novelty_red_high" | "auto_regen_low") => {
        const lastAt = cooldownByType.get(type) ?? null;
        if (!lastAt) {
          return { active: false, lastTriggeredAt: null, nextEligibleAt: null, cooldownHours };
        }
        const next = new Date(lastAt.getTime() + cooldownHours * 60 * 60 * 1000);
        return {
          active: next.getTime() > Date.now(),
          lastTriggeredAt: lastAt.toISOString(),
          nextEligibleAt: next.toISOString(),
          cooldownHours,
        };
      };

      const alerts = alertRows.map(row => {
        const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
        const observedRaw = typeof meta.observed === "number" ? meta.observed : null;
        const thresholdRaw = typeof meta.threshold === "number" ? meta.threshold : null;
        const createdAt = row.created_at instanceof Date ? row.created_at : new Date(row.created_at);
        const ackAt = row.acknowledged_at
          ? (row.acknowledged_at instanceof Date ? row.acknowledged_at : new Date(row.acknowledged_at))
          : null;
        return {
          id: row.id,
          type: row.type as "novelty_red_high" | "auto_regen_low",
          title: row.title,
          message: row.message,
          severity: row.severity,
          read: !!row.read,
          observed: observedRaw,
          threshold: thresholdRaw,
          createdAt: Number.isNaN(createdAt.getTime()) ? null : createdAt.toISOString(),
          acknowledgedAt: ackAt && !Number.isNaN(ackAt.getTime()) ? ackAt.toISOString() : null,
          // Task #983 — vis hvilken admin som kvitterte ut varselet i UI-en.
          acknowledgedBy: row.acknowledged_by ?? null,
        };
      });

      res.json({
        alerts,
        cooldown: {
          novelty_red_high: buildCooldown("novelty_red_high"),
          auto_regen_low: buildCooldown("auto_regen_low"),
        },
        thresholds: {
          redAlertPct,
          autoRegenFloor,
          cooldownHours,
        },
      });
    } catch (error) {
      logger.error("ArticleHub", "Quality alerts fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kvalitets-varsler" });
    }
  });

  // Task #666 — Manuell ack av et kvalitets-varsel. Markerer raden som
  // lest OG nullstiller cooldown for varsel-typen (se `isInCooldown` +
  // `acknowledgeOrbNotification`). Brukes når admin har håndtert årsaken
  // og vil at scheduleren skal kunne re-armere varselet umiddelbart hvis
  // problemet vedvarer. Idempotent: returnerer 200 også når raden
  // allerede er ack'et, men 404 hvis ID-en ikke finnes.
  app.post("/api/admin/article-hub/quality-alerts/:id/acknowledge", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: "Ugyldig varsel-ID" });

      await ensureOrbTables();

      const [existing] = (await db.execute(sql`
        SELECT id, type, acknowledged_at
        FROM orb_notifications
        WHERE id = ${id}
        LIMIT 1
      `)).rows as Array<{ id: string; type: string; acknowledged_at: Date | string | null }>;

      if (!existing) return res.status(404).json({ error: "Varsel ikke funnet" });
      if (existing.type !== "novelty_red_high" && existing.type !== "auto_regen_low") {
        return res.status(400).json({ error: "Varsel-typen kan ikke kvitteres ut her" });
      }

      // Task #983 — Slå opp display name / e-post på admin-en som
      // kvitterer ut, slik at andre admins ser hvem som tok ansvar for
      // varselet (ikke bare et tidsstempel).
      let actorName: string | null = null;
      const actorUserId = req.session.userId;
      if (actorUserId) {
        try {
          const [actor] = await db
            .select({ displayName: users.displayName, email: users.email })
            .from(users)
            .where(eq(users.id, actorUserId))
            .limit(1);
          actorName = actor?.displayName || actor?.email || null;
        } catch (lookupError) {
          logger.warn("ArticleHub", "Quality alert ack actor lookup failed", {
            error: String(lookupError),
          });
        }
      }

      const ack = await acknowledgeOrbNotification(id, actorName ?? actorUserId ?? null);

      // Task #983 — Broadcast til andre påloggede admins slik at deres
      // QualityAlertsWidget kan re-fetche og vise "kvittert ut av X kl Y"
      // i sanntid, i stedet for å vente på neste 60s polling.
      broadcast("quality_alert:ack", {
        id,
        type: existing.type,
        acknowledgedAt: ack.acknowledgedAt,
        acknowledgedBy: ack.acknowledgedBy ?? actorName,
        alreadyAcknowledged: ack.rowCount === 0,
      });

      res.json({
        success: true,
        alreadyAcknowledged: ack.rowCount === 0,
        id,
        acknowledgedAt: ack.acknowledgedAt,
        acknowledgedBy: ack.acknowledgedBy ?? actorName,
      });
    } catch (error) {
      logger.error("ArticleHub", "Quality alert acknowledge error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kvittere ut varselet" });
    }
  });

  // Task #984 — La redaksjonen justere de tre tersklene som styrer
  // kvalitets-overvåkeren direkte fra QualityAlertsWidget. Skriver til
  // pipelineSettings via samme upsert som wizard-en, slik at endringene
  // også logges i `pipelineSettingsChanges` (markørlinje i kvalitets-
  // dashbordet) og umiddelbart speiles av cooldown-blokken.
  app.patch("/api/admin/article-hub/quality-alerts/thresholds", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        noveltyRedAlertPct: z.number().min(0).max(1).optional(),
        autoRegenSuccessFloor: z.number().min(0).max(1).optional(),
        noveltyAlertCooldownHours: z.number().int().min(1).max(720).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: "Ugyldige verdier",
          details: parsed.error.flatten(),
        });
      }
      const data = parsed.data;
      if (Object.keys(data).length === 0) {
        return res.status(400).json({ error: "Ingen felt å oppdatere" });
      }
      const updated = await storage.upsertPipelineSettings(data);
      res.json({
        success: true,
        thresholds: {
          redAlertPct: Number(updated.noveltyRedAlertPct ?? 0.30),
          autoRegenFloor: Number(updated.autoRegenSuccessFloor ?? 0.50),
          cooldownHours: Number(updated.noveltyAlertCooldownHours ?? 24),
        },
      });
    } catch (error) {
      logger.error("ArticleHub", "Quality alert thresholds update error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere terskler" });
    }
  });

  app.get("/api/admin/article-hub/:articleId", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const planItem = article.planItemId
        ? (await db.select().from(contentPlanItems).where(eq(contentPlanItems.id, article.planItemId)).limit(1))[0] || null
        : null;

      const [settings] = await db.select().from(pipelineSettings).limit(1);

      const allClusters = await db.select({
        id: topicClusters.id,
        name: topicClusters.name,
        primaryKeyword: topicClusters.primaryKeyword,
        pillarArticleId: topicClusters.pillarArticleId,
      }).from(topicClusters).orderBy(desc(topicClusters.updatedAt));

      let cluster: { id: string; name: string; primaryKeyword: string; pillarArticleId: string | null; pillarTitle: string | null } | null = null;
      const role = article.clusterRole || "standalone";
      const ownPillarId = role === "pillar" ? article.id : article.pillarArticleId;
      if (ownPillarId) {
        const matched = allClusters.find(c => c.pillarArticleId === ownPillarId);
        if (matched) {
          let pillarTitle: string | null = null;
          if (matched.pillarArticleId) {
            const [p] = await db.select({ title: articles.title }).from(articles).where(eq(articles.id, matched.pillarArticleId)).limit(1);
            pillarTitle = p?.title ?? null;
          }
          cluster = { ...matched, pillarTitle };
        }
      }
      const sections = parseSections(article.content || "");
      const comments = await db.select().from(reviewComments).where(eq(reviewComments.articleId, articleId)).orderBy(desc(reviewComments.createdAt));
      const aiAuditRows = await db.select().from(aiAuditLogs).where(eq(aiAuditLogs.articleId, articleId)).orderBy(desc(aiAuditLogs.createdAt)).limit(50);
      const versions = await db.select().from(articleVersions).where(eq(articleVersions.articleId, articleId)).orderBy(desc(articleVersions.createdAt)).limit(20);

      // Task #1526 — Auto-repush pause-hendelser for denne artikkelen.
      // Hentes fra `audit_logs` (skrives av cross-front-publishing-routene
      // og auto-repush-tjenesten) slik at sporings-loggen i Article Hub
      // kan vise når sync ble pauset/skrudd på igjen og når en planlagt
      // re-push ble hoppet over.
      const repushAuditRows = await db.select().from(auditLogs)
        .where(and(
          eq(auditLogs.entityType, "article"),
          eq(auditLogs.entityId, articleId),
          inArray(auditLogs.action, [
            "cross_front_auto_repush_pause_toggle",
            "cross_front_repush_auto_paused",
          ]),
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(30);
      const repushAdminIds = Array.from(new Set(repushAuditRows.map(r => r.adminUser).filter(u => u && u !== "unknown" && u !== "system")));
      const repushAdminRows = repushAdminIds.length > 0
        ? await db.select({ id: users.id, displayName: users.displayName, username: users.username })
            .from(users).where(inArray(users.id, repushAdminIds))
        : [];
      const repushAdminById = new Map(repushAdminRows.map(a => [a.id, a]));
      const repushAuditLog = repushAuditRows.map(row => {
        const admin = repushAdminById.get(row.adminUser);
        return {
          id: row.id,
          createdAt: row.createdAt,
          action: row.action,
          adminUser: row.adminUser,
          adminUserName: admin?.displayName || admin?.username || null,
          details: (row.details ?? null) as Record<string, unknown> | null,
        };
      });

      // Task #42 — Hent blueprintens disposisjon (planlagt H2/H3-skjelett)
      // slik at Hub kan vise "Disposisjon vs. faktisk struktur" i Innhold-fanen.
      let blueprintOutline: BlueprintOutlineSection[] | null = null;
      try {
        const [bp] = await db
          .select({ outline: articleBlueprints.outline })
          .from(articleBlueprints)
          .where(eq(articleBlueprints.articleId, articleId))
          .orderBy(desc(articleBlueprints.updatedAt))
          .limit(1);
        if (bp?.outline && Array.isArray(bp.outline) && bp.outline.length > 0) {
          blueprintOutline = bp.outline;
        }
      } catch (outlineErr) {
        logger.warn("ArticleHub", "Kunne ikke hente blueprint-outline", {
          articleId, error: String(outlineErr),
        });
      }

      const viewCount = article.views ?? 0;

      const effective = {
        tone: planItem?.toneOverride || settings?.defaultTone || null,
        targetAudience: planItem?.targetAudienceOverride || settings?.defaultAudience || null,
        articleLength: planItem?.articleLengthOverride || settings?.defaultLength || "medium",
        imageCount: planItem?.imageCountOverride ?? null,
        internalLinkCount: planItem?.internalLinkCountOverride ?? null,
        widgetSet: planItem?.widgetSetOverride || null,
        externalSources: planItem?.externalSourcesOverride || null,
        variantsCount: planItem?.variantsCount ?? 1,
      };

      // Task #1538 — Når redaktør åpner Article Hub, kvitterer vi ut
      // alle aktive «re-push hoppet over»-orb-varsler for denne
      // artikkelen. Best-effort; hub-fetch skal aldri feile pga ack.
      try {
        await acknowledgeOrbNotificationsByEntity(
          "article",
          articleId,
          "cross_front_repush_auto_paused",
          req.session?.userId ?? null,
        );
      } catch (ackErr) {
        logger.warn("ArticleHub", "Ack av repush-paused-varsler feilet", {
          articleId, error: String(ackErr),
        });
      }

      // Task #2382 (sub-step 1) — Hent siste persisterte kvalitetsrapport
      // så Hub kan vise scoren uten å re-kalle AI ved hver sideoppdatering.
      let latestQualityReport: typeof articleQualityReports.$inferSelect | null = null;
      try {
        const [latest] = await db
          .select()
          .from(articleQualityReports)
          .where(eq(articleQualityReports.articleId, articleId))
          .orderBy(desc(articleQualityReports.createdAt))
          .limit(1);
        latestQualityReport = latest ?? null;
      } catch (qErr) {
        logger.warn("ArticleHub", "Kunne ikke hente kvalitetsrapport", { articleId, error: String(qErr) });
      }

      res.json({
        article,
        planItem,
        sections,
        comments,
        auditLogs: aiAuditRows,
        versions,
        viewCount,
        repushAuditLog,
        blueprintOutline,
        latestQualityReport,
        defaults: {
          tone: settings?.defaultTone || null,
          targetAudience: settings?.defaultAudience || null,
          articleLength: settings?.defaultLength || "medium",
        },
        effective,
        cluster,
        availableClusters: allClusters,
      });
    } catch (error) {
      logger.error("ArticleHub", "Hub fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente artikkel-hub" });
    }
  });

  app.patch("/api/admin/article-hub/:articleId/overrides", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      if (!article.planItemId) {
        return res.status(400).json({ error: "Artikkelen er ikke koblet til en innholdsplan-oppføring" });
      }

      const allowed = [
        "toneOverride", "targetAudienceOverride", "articleLengthOverride",
        "imageCountOverride", "internalLinkCountOverride",
        "widgetSetOverride", "externalSourcesOverride", "variantsCount",
      ];

      const updateData: Record<string, unknown> = { updatedAt: new Date() };
      for (const key of allowed) {
        if (key in req.body) {
          const value = req.body[key];
          if (value === "" || value === undefined) {
            updateData[key] = null;
          } else if (key === "widgetSetOverride" || key === "externalSourcesOverride") {
            updateData[key] = typeof value === "string" ? value : JSON.stringify(value);
          } else {
            updateData[key] = value;
          }
        }
      }

      const [updated] = await db.update(contentPlanItems)
        .set(updateData)
        .where(eq(contentPlanItems.id, article.planItemId))
        .returning();

      res.json({ planItem: updated });
    } catch (error) {
      logger.error("ArticleHub", "Override update error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere overrides" });
    }
  });

  // Task #2413 — Historikk av kvalitets-analyser så redaktøren kan se
  // trenden (sparkline) og hente fram en spesifikk eldre rapport.
  // Returnerer maks 10 nyeste rapporter i synkende rekkefølge.
  app.get("/api/admin/article-hub/:articleId/quality-history", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const limitRaw = Number.parseInt(String(req.query.limit ?? "10"), 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 50) : 10;

      const rows = await db
        .select({
          id: articleQualityReports.id,
          overallScore: articleQualityReports.overallScore,
          hookStrength: articleQualityReports.hookStrength,
          genericityScore: articleQualityReports.genericityScore,
          clarityScore: articleQualityReports.clarityScore,
          funnelFitScore: articleQualityReports.funnelFitScore,
          verdict: articleQualityReports.verdict,
          report: articleQualityReports.report,
          createdAt: articleQualityReports.createdAt,
        })
        .from(articleQualityReports)
        .where(eq(articleQualityReports.articleId, articleId))
        .orderBy(desc(articleQualityReports.createdAt))
        .limit(limit);

      res.json({ reports: rows });
    } catch (error) {
      logger.error("ArticleHub", "Quality history fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente kvalitets-historikk" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/critic", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const input = buildCriticInput(article);
      const result: CriticResult = await runFullCritic(input);

      // Task #2382 (sub-step 1) — Persistens av kvalitetsrapporten.
      try {
        await db.insert(articleQualityReports).values({
          articleId,
          overallScore: result.overallScore,
          hookStrength: result.hookStrength,
          genericityScore: result.genericityScore,
          clarityScore: result.clarityScore,
          funnelFitScore: result.funnelFitScore,
          verdict: result.verdict,
          report: result as unknown as Record<string, unknown>,
          generatedBy: req.session?.userId ?? null,
        });
      } catch (qErr) {
        logger.warn("ArticleHub", "Kunne ikke persistere kvalitetsrapport", { articleId, error: String(qErr) });
      }

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "critic_run",
        userMessage: null,
        aiResponse: JSON.stringify({ verdict: result.verdict, overall: result.overallScore }),
        suggestionType: "critic",
        suggestionPreview: result.weaknessReport.slice(0, 3).join(" | ").slice(0, 240) || "Ingen svakheter funnet",
        wasApplied: false,
        metadata: JSON.stringify(result),
      });

      res.json(result);
    } catch (error) {
      logger.error("ArticleHub", "Critic run error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre kvalitets-AI" });
    }
  });

  // Task #1291 — Rull tilbake en `novelty_auto_regen`-omskriving av
  // intro/konklusjon. Henter audit-raden, bytter den AI-genererte
  // intro/konklusjonen tilbake til originalen som ble snapshot-et i
  // metadata, og logger en ny audit-rad slik at handlingen er sporbar.
  app.post("/api/admin/article-hub/:articleId/novelty-auto-regen/:auditId/rollback", requireAdmin, async (req, res) => {
    try {
      const { articleId, auditId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      if (!isValidId(auditId)) return res.status(400).json({ error: "Ugyldig audit-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const [auditRow] = await db.select().from(aiAuditLogs)
        .where(and(eq(aiAuditLogs.id, auditId), eq(aiAuditLogs.articleId, articleId)))
        .limit(1);
      if (!auditRow) return res.status(404).json({ error: "Audit-rad ikke funnet" });
      if (auditRow.action !== "novelty_auto_regen") {
        return res.status(400).json({ error: "Audit-raden er ikke en novelty_auto_regen-hendelse" });
      }

      let meta: Record<string, unknown> = {};
      try { meta = JSON.parse(auditRow.metadata || "{}"); } catch { meta = {}; }
      const originalIntro = typeof meta.originalIntro === "string" ? meta.originalIntro : null;
      const newIntro = typeof meta.newIntro === "string" ? meta.newIntro : null;
      const originalConclusion = typeof meta.originalConclusion === "string" ? meta.originalConclusion : null;
      const newConclusion = typeof meta.newConclusion === "string" ? meta.newConclusion : null;

      if (!originalIntro && !originalConclusion) {
        return res.status(409).json({ error: "Originalversjon ikke tilgjengelig — denne auto-omskrivingen ble logget før rollback-støtte" });
      }

      let updatedContent = article.content || "";
      const restored: { intro: boolean; conclusion: boolean } = { intro: false, conclusion: false };
      const conflicts: string[] = [];

      if (originalIntro && newIntro) {
        if (updatedContent.includes(newIntro)) {
          updatedContent = updatedContent.replace(newIntro, originalIntro);
          restored.intro = true;
        } else {
          conflicts.push("intro");
        }
      }
      if (originalConclusion && newConclusion) {
        if (updatedContent.includes(newConclusion)) {
          updatedContent = updatedContent.replace(newConclusion, originalConclusion);
          restored.conclusion = true;
        } else {
          conflicts.push("conclusion");
        }
      }

      if (!restored.intro && !restored.conclusion) {
        return res.status(409).json({
          error: "AI-versjonen finnes ikke lenger i artikkelen — kan ikke rulles tilbake automatisk",
          conflicts,
        });
      }

      await db.update(articles).set({ content: updatedContent, updatedAt: new Date() }).where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "novelty_auto_regen_rollback",
        userMessage: null,
        aiResponse: `Rullet tilbake auto-omskriving (intro: ${restored.intro ? "ja" : "nei"}, konklusjon: ${restored.conclusion ? "ja" : "nei"})`,
        suggestionType: "novelty",
        suggestionPreview: `Rollback av audit ${auditId.slice(0, 8)}…`,
        wasApplied: true,
        metadata: JSON.stringify({ rolledBackAuditId: auditId, restored, conflicts }),
      });

      res.json({ success: true, restored, conflicts });
    } catch (error) {
      logger.error("ArticleHub", "Novelty auto-regen rollback error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke rulle tilbake auto-omskriving" });
    }
  });

  // Task #2414 — Rull tilbake en human_pass-kjøring. Setter den AI-genererte
  // originalen (lagret i metadata.originalHtml) tilbake i artikkelen, slik at
  // redaktøren kan beholde et fyllord eller en konnektor som ble fjernet
  // automatisk uten å re-generere hele artikkelen.
  app.post("/api/admin/article-hub/:articleId/human-pass/:auditId/rollback", requireAdmin, async (req, res) => {
    try {
      const { articleId, auditId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      if (!isValidId(auditId)) return res.status(400).json({ error: "Ugyldig audit-ID" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const [auditRow] = await db.select().from(aiAuditLogs)
        .where(and(eq(aiAuditLogs.id, auditId), eq(aiAuditLogs.articleId, articleId)))
        .limit(1);
      if (!auditRow) return res.status(404).json({ error: "Audit-rad ikke funnet" });
      if (auditRow.action !== "human_pass") {
        return res.status(400).json({ error: "Audit-raden er ikke en human_pass-hendelse" });
      }

      let meta: Record<string, unknown> = {};
      try { meta = JSON.parse(auditRow.metadata || "{}"); } catch { meta = {}; }
      const originalHtml = typeof meta.originalHtml === "string" ? meta.originalHtml : null;
      const polishedHtml = typeof meta.polishedHtml === "string" ? meta.polishedHtml : null;

      if (!originalHtml || !polishedHtml) {
        return res.status(409).json({
          error: "Originalversjon ikke tilgjengelig — denne human-pass-kjøringen ble logget før diff-støtte",
        });
      }

      const currentContent = article.content || "";
      // Bytt KUN ut den polerte teksten dersom den fortsatt er i artikkelen.
      // Hvis redaktøren har endret innholdet etterpå, klarer vi ikke å rulle
      // tilbake automatisk og må returnere konflikt.
      if (!currentContent.includes(polishedHtml)) {
        return res.status(409).json({
          error: "Den polerte teksten finnes ikke lenger i artikkelen — kan ikke rulle tilbake automatisk",
        });
      }
      const updatedContent = currentContent.replace(polishedHtml, originalHtml);

      await db.update(articles).set({ content: updatedContent, updatedAt: new Date() })
        .where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "human_pass_rollback",
        userMessage: null,
        aiResponse: `Rullet tilbake human-pass (audit ${auditId.slice(0, 8)}…)`,
        suggestionType: "human_pass",
        suggestionPreview: `Gjenopprettet AI-originalen for ${(meta.removedPhrases as Array<{ phrase: string }> | undefined)?.length ?? 0} fyllord/konnektorer`.slice(0, 240),
        wasApplied: true,
        metadata: JSON.stringify({ rolledBackAuditId: auditId, source: meta.source ?? null }),
      });

      res.json({ success: true });
    } catch (error) {
      logger.error("ArticleHub", "Human-pass rollback error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke rulle tilbake human-pass" });
    }
  });

  // Task #2434 — Tilbakestill ÉN frase fra et human-pass (i stedet for å rulle
  // tilbake hele passet). Re-polerer originalHtml med den valgte frasen i en
  // skip-liste, og bytter ut den nåværende «desired»-versjonen i artikkelen
  // med den nye. Idempotent: spør med samme `phrase` to ganger gir 200 uten å
  // endre noe. Loggføres som `human_pass_partial_rollback` for sporbarhet.
  app.post("/api/admin/article-hub/:articleId/human-pass/:auditId/rollback-phrase", requireAdmin, async (req, res) => {
    try {
      const { articleId, auditId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      if (!isValidId(auditId)) return res.status(400).json({ error: "Ugyldig audit-ID" });

      const phraseSchema = z.object({ phrase: z.string().trim().min(1).max(240) });
      const parsed = phraseSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Mangler eller ugyldig `phrase` i body" });
      }
      const { phrase } = parsed.data;

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const [auditRow] = await db.select().from(aiAuditLogs)
        .where(and(eq(aiAuditLogs.id, auditId), eq(aiAuditLogs.articleId, articleId)))
        .limit(1);
      if (!auditRow) return res.status(404).json({ error: "Audit-rad ikke funnet" });
      if (auditRow.action !== "human_pass") {
        return res.status(400).json({ error: "Audit-raden er ikke en human_pass-hendelse" });
      }

      let meta: Record<string, unknown> = {};
      try { meta = JSON.parse(auditRow.metadata || "{}"); } catch { meta = {}; }
      const originalHtml = typeof meta.originalHtml === "string" ? meta.originalHtml : null;
      const polishedHtml = typeof meta.polishedHtml === "string" ? meta.polishedHtml : null;
      const removedPhrasesRaw = Array.isArray(meta.removedPhrases) ? meta.removedPhrases : [];
      const removedPhrases = removedPhrasesRaw.filter(
        (r): r is { phrase: string; count?: number; category?: string } =>
          typeof r === "object" && r !== null && typeof (r as { phrase?: unknown }).phrase === "string",
      );
      const restoredPhrases = Array.isArray(meta.restoredPhrases)
        ? (meta.restoredPhrases as unknown[]).filter((s): s is string => typeof s === "string")
        : [];
      const partialDesiredContent = typeof meta.partialDesiredContent === "string"
        ? (meta.partialDesiredContent as string)
        : null;

      if (!originalHtml || !polishedHtml) {
        return res.status(409).json({
          error: "Originalversjon ikke tilgjengelig — denne human-pass-kjøringen ble logget før diff-støtte",
        });
      }

      const phraseInRemoved = removedPhrases.find((r) => r.phrase === phrase);
      if (!phraseInRemoved) {
        return res.status(400).json({ error: "Frasen ble ikke fjernet av dette human-passet" });
      }

      // Idempotens — frasen er allerede gjenopprettet.
      if (restoredPhrases.includes(phrase)) {
        return res.json({ success: true, alreadyRestored: true, restoredPhrases });
      }

      const { applyHumanPassWithDiff } = await import("../services/content-human-pass");
      const desiredBefore = partialDesiredContent
        ?? (restoredPhrases.length === 0
          ? polishedHtml
          : applyHumanPassWithDiff(originalHtml, { skipPhrases: restoredPhrases }).polishedHtml);
      const desiredAfter = applyHumanPassWithDiff(originalHtml, {
        skipPhrases: [...restoredPhrases, phrase],
      }).polishedHtml;

      if (desiredBefore === desiredAfter) {
        // Skip-en hadde ingen effekt (pattern matchet ikke noe i originalHtml lenger,
        // f.eks. fordi den ble dekket av en annen fjerning). Marker som restored
        // for sporbarhet, men ingen tekst-endring trengs.
        const updatedRestored = [...restoredPhrases, phrase];
        const updatedMeta = { ...meta, restoredPhrases: updatedRestored };
        await db.update(aiAuditLogs)
          .set({ metadata: JSON.stringify(updatedMeta) })
          .where(eq(aiAuditLogs.id, auditId));
        await db.insert(aiAuditLogs).values({
          articleId,
          action: "human_pass_partial_rollback",
          userMessage: null,
          aiResponse: `Markerte «${phrase}» som tilbakestilt (ingen tekst-endring nødvendig)`,
          suggestionType: "human_pass",
          suggestionPreview: `Frase «${phrase}» — ingen effekt på nåværende tekst`.slice(0, 240),
          wasApplied: false,
          metadata: JSON.stringify({ rolledBackAuditId: auditId, phrase, noop: true }),
        });
        return res.json({ success: true, noop: true, restoredPhrases: updatedRestored });
      }

      const currentContent = article.content || "";
      if (!currentContent.includes(desiredBefore)) {
        return res.status(409).json({
          error: "Den polerte teksten finnes ikke lenger uendret i artikkelen — kan ikke gjeninnføre frasen automatisk",
        });
      }
      const updatedContent = currentContent.replace(desiredBefore, desiredAfter);

      await db.update(articles).set({ content: updatedContent, updatedAt: new Date() })
        .where(eq(articles.id, articleId));

      const updatedRestored = [...restoredPhrases, phrase];
      const updatedMeta = {
        ...meta,
        restoredPhrases: updatedRestored,
        partialDesiredContent: desiredAfter,
      };
      await db.update(aiAuditLogs)
        .set({ metadata: JSON.stringify(updatedMeta) })
        .where(eq(aiAuditLogs.id, auditId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "human_pass_partial_rollback",
        userMessage: null,
        aiResponse: `Gjeninnførte «${phrase}» fra human-pass (audit ${auditId.slice(0, 8)}…)`,
        suggestionType: "human_pass",
        suggestionPreview: `Tilbakestilte enkelt-frase: «${phrase}»`.slice(0, 240),
        wasApplied: true,
        metadata: JSON.stringify({
          rolledBackAuditId: auditId,
          phrase,
          category: phraseInRemoved.category ?? "filler",
          source: meta.source ?? null,
        }),
      });

      res.json({ success: true, restoredPhrases: updatedRestored });
    } catch (error) {
      logger.error("ArticleHub", "Human-pass partial rollback error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke tilbakestille frasen" });
    }
  });

  // Task #637 — novelty-rapport for artikkel (cached + force-refresh)
  app.get("/api/admin/article-hub/:articleId/novelty", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const refresh = req.query.refresh === "1" || req.query.refresh === "true";

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      if (!refresh && article.noveltyReport) return res.json(article.noveltyReport);

      const { computeArticleNovelty, persistArticleNovelty } = await import("../engines/novelty-engine");
      const result = await computeArticleNovelty(articleId, article.content || "", article.title);
      if (!result) return res.status(503).json({ error: "Embedding-tjenesten svarte ikke" });
      await persistArticleNovelty(articleId, result, article.content || "", article.title);
      res.json(result.report);
    } catch (error) {
      logger.error("ArticleHub", "Novelty fetch error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente novelty-rapport" });
    }
  });

  // Task #637 — widget-forslag for artikkel (genererer hver gang fra HTML)
  app.get("/api/admin/article-hub/:articleId/widget-suggestions", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const { recommendWidgets } = await import("../engines/widget-recommender");
      const stored = parseStoredWidgetSuggestions(article.widgetSuggestions);
      const fresh = recommendWidgets(article.content || "");
      // Task #637 — bevar "injected"-flagg ved å matche på en stabil
      // sammensatt nøkkel (widgetType + position + h2Index + reason). En
      // ren widgetType-nøkkel er ikke unik nok: samme type kan dukke opp
      // ved flere h2-indekser eller med ulike begrunnelser, og en injisert
      // forekomst skulle da feilaktig "smitte" på et nytt forslag.
      const keyOf = (s: WidgetSuggestion) =>
        `${s.widgetType}|${s.position}|${s.h2Index ?? -1}|${s.reason}`;
      const injectedKeys = new Map<string, string | undefined>();
      for (const s of stored) {
        if (s.injected === true) injectedKeys.set(keyOf(s), s.injectedAt);
      }
      const merged: WidgetSuggestion[] = fresh.map((s) => {
        const k = keyOf(s);
        if (injectedKeys.has(k)) {
          return { ...s, injected: true, injectedAt: injectedKeys.get(k) };
        }
        return s;
      });
      await db.update(articles).set({ widgetSuggestions: merged, updatedAt: new Date() }).where(eq(articles.id, articleId));
      res.json(merged);
    } catch (error) {
      logger.error("ArticleHub", "Widget suggestions error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente widget-forslag" });
    }
  });

  // Task #637 — manuelt injiser ett widget-forslag
  app.post("/api/admin/article-hub/:articleId/widget-suggestions/inject", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });
      const { suggestionIndex } = req.body as { suggestionIndex?: number };
      if (typeof suggestionIndex !== "number") return res.status(400).json({ error: "Mangler suggestionIndex" });

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const stored = parseStoredWidgetSuggestions(article.widgetSuggestions);
      const target = stored[suggestionIndex];
      if (!target) return res.status(404).json({ error: "Widget-forslag ikke funnet" });
      if (target.injected === true) return res.status(409).json({ error: "Widgeten er allerede satt inn" });

      const { injectWidget } = await import("../engines/widget-recommender");
      const newContent = injectWidget(article.content || "", target);
      const now = new Date().toISOString();
      const updatedSuggestions = stored.map((s, i) => i === suggestionIndex ? { ...s, injected: true, injectedAt: now } : s);

      await db.update(articles).set({
        content: newContent,
        widgetSuggestions: updatedSuggestions,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "widget_inject",
        userMessage: null,
        aiResponse: `Satt inn ${target.widgetType} (${target.position})`,
        suggestionType: "widget",
        suggestionPreview: target.reason,
        wasApplied: true,
        metadata: JSON.stringify(target),
      });

      res.json({ success: true, suggestion: updatedSuggestions[suggestionIndex] });
    } catch (error) {
      logger.error("ArticleHub", "Widget inject error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke sette inn widgeten" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/fix-segment", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const { weakness, instruction, target: rawTarget, sectionIndex: rawSectionIndex } = req.body as {
        weakness?: string;
        instruction?: string;
        target?: "title" | "excerpt" | "metaTitle" | "metaDescription" | "shortAnswer" | "section" | "intro" | "conclusion";
        sectionIndex?: number;
      };

      if (!rawTarget) return res.status(400).json({ error: "Mangler felt 'target'" });
      const directive = instruction || weakness || "Forbedre dette segmentet basert på identifisert svakhet";

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      // Task #637 — `intro`/`conclusion` mapper til første/siste seksjon. Brukes
      // av NoveltyPanel når novelty-rapporten flagger høy likhet på et segment.
      let target: "title" | "excerpt" | "metaTitle" | "metaDescription" | "shortAnswer" | "section" = rawTarget as never;
      let sectionIndex: number | undefined = rawSectionIndex;
      if (rawTarget === "intro" || rawTarget === "conclusion") {
        const allSections = parseSections(article.content || "");
        if (allSections.length === 0) {
          return res.status(400).json({ error: "Artikkelen har ingen seksjoner å skrive om" });
        }
        target = "section";
        sectionIndex = rawTarget === "intro" ? allSections[0].index : allSections[allSections.length - 1].index;
      }

      let revised: string | null = null;
      let updateField: string | null = null;

      if (target === "section") {
        if (typeof sectionIndex !== "number") return res.status(400).json({ error: "Mangler sectionIndex for seksjons-fix" });
        const sections = parseSections(article.content || "");
        const section = sections.find(s => s.index === sectionIndex);
        if (!section) return res.status(404).json({ error: "Seksjon ikke funnet" });

        const revisedHtml = await reviseArticleSection(article.content || "", section.htmlContent, directive, article.title);
        const updatedContent = (article.content || "").replace(section.htmlContent, revisedHtml);
        await db.update(articles).set({ content: updatedContent, updatedAt: new Date() }).where(eq(articles.id, articleId));

        await db.insert(reviewComments).values({
          articleId,
          sectionIndex,
          comment: `[AI-fix] ${directive}`,
          actionTaken: "ai_revised",
        });
        revised = revisedHtml;
      } else {
        const fieldMap: Record<string, { field: keyof typeof articles.$inferSelect; current: string | null }> = {
          title: { field: "title", current: article.title },
          excerpt: { field: "excerpt", current: article.excerpt },
          metaTitle: { field: "metaTitle", current: article.metaTitle },
          metaDescription: { field: "metaDescription", current: article.metaDescription },
          shortAnswer: { field: "shortAnswer", current: article.shortAnswer },
        };
        const conf = fieldMap[target];
        if (!conf) return res.status(400).json({ error: `Ugyldig target: ${target}` });

        const wrappedHtml = `<section>${conf.current || ""}</section>`;
        const result = await reviseArticleSection(article.content || "", wrappedHtml, directive, article.title);
        revised = stripHtml(result);
        updateField = String(conf.field);

        const updateData: Record<string, unknown> = { updatedAt: new Date() };
        updateData[updateField] = revised;
        await db.update(articles).set(updateData as never).where(eq(articles.id, articleId));
      }

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "fix_segment",
        userMessage: directive,
        aiResponse: revised?.slice(0, 500) || null,
        suggestionType: target,
        suggestionPreview: revised?.slice(0, 240) || null,
        wasApplied: true,
        metadata: JSON.stringify({ target, sectionIndex, weakness }),
      });

      res.json({ success: true, target, sectionIndex, revised });
    } catch (error) {
      logger.error("ArticleHub", "Fix segment error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fikse segmentet" });
    }
  });

  // Task #1783 — målrettet AI-fix av disposisjons-avvik. Tar imot diff-rader
  // fra `OutlineDiffPanel` (missing/added/reordered) og kaller
  // `generateArticleRefresh` med svakheter formulert kun rundt disposisjonen,
  // slik at redaktøren slipper å regenerere hele artikkelen manuelt.
  app.post("/api/admin/article-hub/:articleId/fix-outline", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const HeadingZ = z.object({
        heading: z.string().min(1).max(500),
        level: z.enum(["H2", "H3"]),
      });
      const BodyZ = z.object({
        plannedOutline: z.array(HeadingZ).max(200),
        missing: z.array(HeadingZ).max(200).optional(),
        added: z.array(HeadingZ).max(200).optional(),
        reordered: z.array(HeadingZ).max(200).optional(),
        preview: z.boolean().optional(),
      });
      const parsed = BodyZ.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig diff-data", details: parsed.error.flatten() });
      }
      const { plannedOutline, missing = [], added = [], reordered = [] } = parsed.data;
      // Task #1848 — `?preview=true` (eller `preview: true` i body) returnerer
      // det AI-foreslåtte resultatet UTEN å skrive over artikkelen, slik at
      // redaktøren kan inspisere og godkjenne/forkaste forslaget først.
      const previewMode = parsed.data.preview === true || req.query?.preview === "true";

      if (missing.length === 0 && added.length === 0 && reordered.length === 0) {
        return res.status(400).json({ error: "Ingen disposisjons-avvik å fikse" });
      }

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const weaknesses: string[] = [];
      if (missing.length > 0) {
        weaknesses.push(
          `Artikkelen mangler følgende planlagte seksjoner: ${missing.map(h => `${h.level} "${h.heading}"`).join("; ")}`,
        );
      }
      if (added.length > 0) {
        weaknesses.push(
          `Artikkelen inneholder følgende uplanlagte seksjoner som bør fjernes eller integreres i nærliggende seksjoner: ${added.map(h => `${h.level} "${h.heading}"`).join("; ")}`,
        );
      }
      if (reordered.length > 0) {
        weaknesses.push(
          `Følgende seksjoner har feil rekkefølge eller nivå sammenlignet med blueprinten: ${reordered.map(h => `${h.level} "${h.heading}"`).join("; ")}`,
        );
      }

      const improvementSuggestions: string[] = [
        "Behold artikkelens grunnleggende tema, vinkling og stemme — endre KUN disposisjonen",
        "Følg den planlagte disposisjonen nøyaktig (samme overskrifter, samme rekkefølge, samme H2/H3-nivåer)",
        `Planlagt disposisjon i riktig rekkefølge:\n${plannedOutline.map((h, i) => `${i + 1}. ${h.level} ${h.heading}`).join("\n")}`,
        "Behold eksisterende seksjons-innhold når en planlagt overskrift allerede finnes — flytt heller blokken enn å skrive den om",
        "Skriv nytt innhold for manglende seksjoner i samme stil og dybde som resten av artikkelen",
      ];

      // Task #1849 — mål både kostnad (token-bruk → NOK) og varighet for hver
      // fix_outline-kjøring slik at AI-historikken kan vise hva en målrettet
      // fiks koster sammenlignet med en full regenerering.
      const fixStartedAt = Date.now();
      const refreshed = await generateArticleRefresh({
        existingTitle: article.title,
        existingContent: article.content || "",
        existingExcerpt: article.excerpt || "",
        existingMetaTitle: article.metaTitle || "",
        existingMetaDescription: article.metaDescription || "",
        keywords: article.keywords || "",
        weaknesses,
        improvementSuggestions,
      });
      const fixDurationMs = Date.now() - fixStartedAt;
      const fixUsage = refreshed.usage ?? { inputTokens: 0, outputTokens: 0 };
      const fixCostNok = estimateCostNok(fixUsage);

      const fixedCounts = { missing: missing.length, added: added.length, reordered: reordered.length };
      const auditMetadata = {
        missing: missing.map(h => `${h.level} ${h.heading}`),
        added: added.map(h => `${h.level} ${h.heading}`),
        reordered: reordered.map(h => `${h.level} ${h.heading}`),
      };

      if (previewMode) {
        await db.insert(aiAuditLogs).values({
          articleId,
          action: "fix_outline_preview",
          userMessage: weaknesses.join(" | "),
          aiResponse: refreshed.title,
          suggestionType: "outline",
          suggestionPreview: refreshed.excerpt?.slice(0, 240) || null,
          wasApplied: false,
          metadata: JSON.stringify({ ...auditMetadata, preview: true }),
        });

        return res.json({
          success: true,
          preview: true,
          fixed: fixedCounts,
          current: {
            title: article.title,
            content: article.content || "",
            excerpt: article.excerpt || "",
            metaTitle: article.metaTitle || "",
            metaDescription: article.metaDescription || "",
            shortAnswer: article.shortAnswer || "",
          },
          proposed: {
            title: refreshed.title,
            content: refreshed.content,
            excerpt: refreshed.excerpt,
            metaTitle: refreshed.metaTitle,
            metaDescription: refreshed.metaDescription,
            shortAnswer: refreshed.shortAnswer || "",
          },
        });
      }

      await db.update(articles).set({
        title: refreshed.title,
        content: refreshed.content,
        excerpt: refreshed.excerpt,
        metaTitle: refreshed.metaTitle,
        metaDescription: refreshed.metaDescription,
        shortAnswer: refreshed.shortAnswer || article.shortAnswer,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "fix_outline",
        userMessage: weaknesses.join(" | "),
        aiResponse: refreshed.title,
        suggestionType: "outline",
        suggestionPreview: refreshed.excerpt?.slice(0, 240) || null,
        wasApplied: true,
        metadata: JSON.stringify({
          ...auditMetadata,
          usage: fixUsage,
          durationMs: fixDurationMs,
          costNok: fixCostNok,
        }),
      });

      res.json({
        success: true,
        title: refreshed.title,
        fixed: fixedCounts,
        costNok: fixCostNok,
        durationMs: fixDurationMs,
      });
    } catch (error) {
      logger.error("ArticleHub", "Fix outline error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fikse disposisjonen" });
    }
  });

  // Task #1848 — Anvend et tidligere forhåndsvist fix-outline-forslag.
  // Klienten sender det allerede AI-genererte innholdet tilbake (fra preview-
  // responsen) slik at vi unngår en ny AI-runde og garanterer at det redaktøren
  // godkjente er det som faktisk skrives til artikkelen.
  app.post("/api/admin/article-hub/:articleId/fix-outline/apply", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const BodyZ = z.object({
        proposed: z.object({
          title: z.string().min(1).max(500),
          content: z.string(),
          excerpt: z.string(),
          metaTitle: z.string(),
          metaDescription: z.string(),
          shortAnswer: z.string().optional().default(""),
        }),
        fixed: z.object({
          missing: z.number().int().nonnegative(),
          added: z.number().int().nonnegative(),
          reordered: z.number().int().nonnegative(),
        }).optional(),
      });
      const parsed = BodyZ.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig forslag-data", details: parsed.error.flatten() });
      }
      const { proposed, fixed } = parsed.data;

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      await db.update(articles).set({
        title: proposed.title,
        content: proposed.content,
        excerpt: proposed.excerpt,
        metaTitle: proposed.metaTitle,
        metaDescription: proposed.metaDescription,
        shortAnswer: proposed.shortAnswer || article.shortAnswer,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "fix_outline",
        userMessage: "Godkjent fra forhåndsvisning",
        aiResponse: proposed.title,
        suggestionType: "outline",
        suggestionPreview: proposed.excerpt?.slice(0, 240) || null,
        wasApplied: true,
        metadata: JSON.stringify({ appliedFromPreview: true, fixed: fixed || null }),
      });

      res.json({ success: true, title: proposed.title, fixed: fixed || null });
    } catch (error) {
      logger.error("ArticleHub", "Fix outline apply error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke anvende forslaget" });
    }
  });

  // Task #1848 — Logg at redaktøren forkastet et forhåndsvist fix-outline-
  // forslag. Egen audit-rad (`fix_outline_discarded`, wasApplied=false) gjør
  // det mulig å skille avvist AI-arbeid fra det som ble anvendt.
  app.post("/api/admin/article-hub/:articleId/fix-outline/discard", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const BodyZ = z.object({
        proposedTitle: z.string().max(500).optional(),
        proposedExcerpt: z.string().max(2000).optional(),
        fixed: z.object({
          missing: z.number().int().nonnegative(),
          added: z.number().int().nonnegative(),
          reordered: z.number().int().nonnegative(),
        }).optional(),
        reason: z.string().max(500).optional(),
      });
      const parsed = BodyZ.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.flatten() });
      }
      const { proposedTitle, proposedExcerpt, fixed, reason } = parsed.data;

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "fix_outline_discarded",
        userMessage: reason || "Forkastet fra forhåndsvisning",
        aiResponse: proposedTitle || null,
        suggestionType: "outline",
        suggestionPreview: proposedExcerpt?.slice(0, 240) || null,
        wasApplied: false,
        metadata: JSON.stringify({ discarded: true, fixed: fixed || null }),
      });

      res.json({ success: true });
    } catch (error) {
      logger.error("ArticleHub", "Fix outline discard error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke logge avvisning" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/variants", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const count = Math.min(3, Math.max(2, Number(req.body?.count) || 2));

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const variants: Array<{
        index: number;
        title: string;
        content: string;
        excerpt: string;
        metaTitle: string;
        metaDescription: string;
        shortAnswer: string;
        angle: string;
      }> = [];

      const angles = [
        "Fokuser på en sterkere, mer nysgjerrighetsdrevet hook og en mer narrativ åpning",
        "Vri vinklingen mot konkrete fakta, tall og forskning — mer dataorientert tone",
        "Vri vinklingen mot personlig opplevelse og kundefortellinger — varmere tone",
      ];

      for (let i = 0; i < count; i++) {
        const angle = angles[i] || angles[0];
        try {
          const refreshed = await generateArticleRefresh({
            existingTitle: article.title,
            existingContent: article.content || "",
            existingExcerpt: article.excerpt || "",
            existingMetaTitle: article.metaTitle || "",
            existingMetaDescription: article.metaDescription || "",
            keywords: article.keywords || "",
            weaknesses: [angle],
            improvementSuggestions: [
              "Behold artikkelens grunnleggende tema og slug",
              "Lever en tydelig variant med ny vinkling",
              `Variant ${i + 1} av ${count}`,
            ],
          });
          variants.push({
            index: i,
            title: refreshed.title,
            content: refreshed.content,
            excerpt: refreshed.excerpt,
            metaTitle: refreshed.metaTitle,
            metaDescription: refreshed.metaDescription,
            shortAnswer: refreshed.shortAnswer || "",
            angle,
          });
        } catch (err) {
          logger.error("ArticleHub", `Variant ${i} failed`, { error: String(err) });
        }
      }

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "generate_variants",
        userMessage: `Generer ${count} varianter`,
        aiResponse: variants.map(v => v.title).join(" | "),
        suggestionType: "variants",
        suggestionPreview: variants.map(v => v.title).join(" | ").slice(0, 240),
        wasApplied: false,
        metadata: JSON.stringify({ count, generated: variants.length }),
      });

      res.json({ success: true, variants, generated: variants.length });
    } catch (error) {
      logger.error("ArticleHub", "Variants error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke generere varianter" });
    }
  });

  app.post("/api/admin/article-hub/:articleId/regenerate", requireAdmin, async (req, res) => {
    try {
      const { articleId } = req.params;
      if (!isValidId(articleId)) return res.status(400).json({ error: "Ugyldig artikkel-ID" });

      const { instruction, weaknesses, improvementSuggestions } = req.body as {
        instruction?: string;
        weaknesses?: string[];
        improvementSuggestions?: string[];
      };

      const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });

      const directiveWeaknesses = Array.isArray(weaknesses) && weaknesses.length > 0
        ? weaknesses
        : instruction
          ? [instruction]
          : ["Forbedre artikkelens generelle kvalitet"];

      // Task #1849 — speil målingen fra fix_outline-ruta slik at AI-historikken
      // har et reelt baseline (full regen) å sammenligne fix-kostnadene mot.
      const regenStartedAt = Date.now();
      const refreshed = await generateArticleRefresh({
        existingTitle: article.title,
        existingContent: article.content || "",
        existingExcerpt: article.excerpt || "",
        existingMetaTitle: article.metaTitle || "",
        existingMetaDescription: article.metaDescription || "",
        keywords: article.keywords || "",
        weaknesses: directiveWeaknesses,
        improvementSuggestions: improvementSuggestions && improvementSuggestions.length > 0
          ? improvementSuggestions
          : ["Behold artikkelens grunnleggende tema og slug", "Lever en sterkere, mer tydelig versjon"],
      });
      const regenDurationMs = Date.now() - regenStartedAt;
      const regenUsage = refreshed.usage ?? { inputTokens: 0, outputTokens: 0 };
      const regenCostNok = estimateCostNok(regenUsage);

      await db.update(articles).set({
        title: refreshed.title,
        content: refreshed.content,
        excerpt: refreshed.excerpt,
        metaTitle: refreshed.metaTitle,
        metaDescription: refreshed.metaDescription,
        shortAnswer: refreshed.shortAnswer || article.shortAnswer,
        updatedAt: new Date(),
      }).where(eq(articles.id, articleId));

      await db.insert(aiAuditLogs).values({
        articleId,
        action: "regenerate_article",
        userMessage: instruction || directiveWeaknesses.join("; "),
        aiResponse: refreshed.title,
        suggestionType: "regenerate",
        suggestionPreview: refreshed.excerpt?.slice(0, 240) || null,
        wasApplied: true,
        metadata: JSON.stringify({
          weaknesses: directiveWeaknesses,
          usage: regenUsage,
          durationMs: regenDurationMs,
          costNok: regenCostNok,
        }),
      });

      res.json({ success: true, title: refreshed.title, costNok: regenCostNok, durationMs: regenDurationMs });
    } catch (error) {
      logger.error("ArticleHub", "Regenerate error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fornye artikkelen" });
    }
  });
}
