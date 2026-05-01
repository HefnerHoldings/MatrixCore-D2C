import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  scheduleRuns,
  aiAuditLogs,
  imageVariants,
  topicClusters,
  pipelineSettings,
  aiFeedbackRules,
  articles,
  articleBlueprints,
  type ScheduleRunSuggestion,
} from "@shared/schema";

/**
 * Deterministic thresholds for the suggestion engine.
 * Documented as constants so non-engineers can tune them in code review.
 */
export const SUGGESTION_THRESHOLDS = {
  /** When the average image quality (0–100) across the run drops below this we suggest more variants */
  imageQualityFloor: 65,
  /** Default bump applied to `visualEngineV2Variants` when image quality is low */
  imageVariantBumpTo: 5,
  /** Minimum number of articles in the sample we need before we suggest manual-edit rules */
  manualEditMinArticles: 2,
  /** Fraction of articles in the sample with manual edits before we suggest a rule */
  manualEditRatio: 2 / 3,
  /** Cluster is "missing spokes" if its spoke count is below this floor */
  clusterSpokeFloor: 3,
  /** Task #637 — andel artikler med "red" novelty-status før vi foreslår å
   *  senke artikkel-novelty-terskelen (=mer aksept for likhet ⇒ færre auto-regen) */
  noveltyRedRatio: 0.5,
  /** Hvor mye vi senker terskelen i ett hopp */
  noveltyThresholdStep: 0.03,
  /** Vi foreslår aldri lavere enn dette */
  noveltyThresholdFloor: 0.7,
} as const;

export type SuggestionContextMode = "weekly" | "campaign" | "single";

export interface RunImageQualityAggregate {
  /** average quality score of selected variants across the run, 0-100 */
  imageQualityAvg: number | null;
  /** number of articles in the sample */
  articleCount: number;
  /** current configured variant count from pipeline_settings.visualEngineV2Variants */
  currentVariantCount: number;
}

export interface RunManualEditAggregate {
  /** number of articles in the sample that had at least one `manual_edit` audit-log entry */
  articlesWithManualEdits: number;
  /** total articles in the sample */
  articleCount: number;
  /** dominant tone/segment tag observed across edited articles (best-effort, may be null) */
  dominantSegment: string | null;
}

export interface ClusterGapAggregate {
  clusterId: string;
  clusterName: string;
  spokeCount: number;
}

/** Task #637 — aggregat for novelty-status på artiklene i denne run-prøven */
export interface NoveltyAggregate {
  /** antall artikler med report.status === 'red' */
  redCount: number;
  /** antall artikler i utvalget som har en novelty-rapport */
  withReportCount: number;
  /** dagens artikkel-terskel (red threshold) — 0 hvis ukjent */
  currentThreshold: number;
}

export interface SuggestionInput {
  scheduleRunIds: string[];
  imageQuality: RunImageQualityAggregate;
  manualEdits: RunManualEditAggregate;
  clusterGaps: ClusterGapAggregate[];
  novelty: NoveltyAggregate;
  /** active rules in `ai_feedback_rules` so we can avoid suggesting duplicates */
  activeRuleTexts: string[];
}

// ---------- Pure rule functions ----------

export function suggestImageQualityBump(input: SuggestionInput): ScheduleRunSuggestion | null {
  const { imageQuality } = input;
  if (imageQuality.imageQualityAvg == null) return null;
  if (imageQuality.articleCount < 1) return null;
  if (imageQuality.imageQualityAvg >= SUGGESTION_THRESHOLDS.imageQualityFloor) return null;
  if (imageQuality.currentVariantCount >= SUGGESTION_THRESHOLDS.imageVariantBumpTo) return null;

  const fromCount = imageQuality.currentVariantCount;
  const toCount = SUGGESTION_THRESHOLDS.imageVariantBumpTo;
  return {
    type: "config_image_variants",
    label: `Bilde-kvalitet falt til snitt ${imageQuality.imageQualityAvg.toFixed(0)} på ${imageQuality.articleCount} artikkel(er) — øk variant-antallet fra ${fromCount} til ${toCount}.`,
    autoChecked: true,
    payload: {
      settingKey: "visualEngineV2Variants",
      fromValue: fromCount,
      toValue: toCount,
      observedQuality: Math.round(imageQuality.imageQualityAvg),
      articleCount: imageQuality.articleCount,
    },
  };
}

export function suggestManualEditRule(input: SuggestionInput): ScheduleRunSuggestion | null {
  const { manualEdits, activeRuleTexts } = input;
  if (manualEdits.articleCount < SUGGESTION_THRESHOLDS.manualEditMinArticles) return null;
  const ratio = manualEdits.articlesWithManualEdits / Math.max(1, manualEdits.articleCount);
  if (ratio < SUGGESTION_THRESHOLDS.manualEditRatio) return null;

  const segmentLabel = manualEdits.dominantSegment ?? "intro";
  const ruleText = `Tonen i ${segmentLabel} må strammes inn — redaktøren har redigert dette manuelt på ${manualEdits.articlesWithManualEdits} av ${manualEdits.articleCount} artikler.`;
  const normalized = ruleText.toLowerCase();
  if (activeRuleTexts.some(t => t.toLowerCase() === normalized)) return null;

  return {
    type: "rule_manual_edit",
    label: `Du redigerte ${segmentLabel} manuelt på ${manualEdits.articlesWithManualEdits} av ${manualEdits.articleCount} artikler — lagre tonen som AI-regel.`,
    autoChecked: true,
    payload: {
      ruleText,
      category: "tone",
      weight: 7,
      segment: segmentLabel,
      articlesEdited: manualEdits.articlesWithManualEdits,
      articleCount: manualEdits.articleCount,
    },
  };
}

export function suggestClusterGap(input: SuggestionInput): ScheduleRunSuggestion | null {
  const gap = input.clusterGaps.find(c => c.spokeCount < SUGGESTION_THRESHOLDS.clusterSpokeFloor);
  if (!gap) return null;
  const missing = SUGGESTION_THRESHOLDS.clusterSpokeFloor - gap.spokeCount;
  return {
    type: "plan_cluster_spokes",
    label: `Cluster "${gap.clusterName}" mangler ${missing} spoke-artikkel${missing === 1 ? "" : "er"} — prioriter spoke-artikler ved neste planlegging.`,
    autoChecked: false,
    payload: {
      clusterId: gap.clusterId,
      clusterName: gap.clusterName,
      currentSpokeCount: gap.spokeCount,
      targetSpokeCount: SUGGESTION_THRESHOLDS.clusterSpokeFloor,
    },
  };
}

/**
 * Task #637 — når mange artikler får rød novelty-status, foreslår vi en
 * STRATEGI-justering først: en ny AI-regel som tvinger varierte søkeord og
 * vinkling i neste batch. Dette adresserer rotårsaken (for like artikler)
 * fremfor å bare akseptere mer overlapp.
 */
export function suggestNoveltyStrategyDiversify(input: SuggestionInput): ScheduleRunSuggestion | null {
  const { novelty, activeRuleTexts } = input;
  if (!novelty || novelty.withReportCount < SUGGESTION_THRESHOLDS.manualEditMinArticles) return null;
  const ratio = novelty.redCount / Math.max(1, novelty.withReportCount);
  if (ratio < SUGGESTION_THRESHOLDS.noveltyRedRatio) return null;

  const ruleText = "Varier søkeord og vinkling mellom artikler i samme batch — unngå å gjenbruke samme hook, åpningspåstand eller målgruppe på artikler som dekker overlappende emner.";
  const normalized = ruleText.toLowerCase();
  if (activeRuleTexts.some(t => t.toLowerCase() === normalized)) return null;

  return {
    type: "rule_novelty_diversify",
    label: `${novelty.redCount} av ${novelty.withReportCount} artikler havnet i rød novelty-status — legg til AI-regel som krever variert søkeord/vinkling i neste batch.`,
    autoChecked: true,
    payload: {
      ruleText,
      category: "strategy",
      weight: 8,
      redCount: novelty.redCount,
      sampleSize: novelty.withReportCount,
    },
  };
}

/**
 * Task #637 — sekundær: hvis strategi-regelen allerede finnes (eller redaktør
 * ikke ønsker å endre vinkling), tilby å senke artikkel-terskelen ett hakk
 * slik at færre artikler trigger auto-omskriving.
 */
export function suggestNoveltyThresholdAdjust(input: SuggestionInput): ScheduleRunSuggestion | null {
  const { novelty, activeRuleTexts } = input;
  if (!novelty || novelty.withReportCount < SUGGESTION_THRESHOLDS.manualEditMinArticles) return null;
  const ratio = novelty.redCount / Math.max(1, novelty.withReportCount);
  if (ratio < SUGGESTION_THRESHOLDS.noveltyRedRatio) return null;

  // Bare foreslå terskel-justering hvis strategi-regelen allerede er i bruk
  // (ellers er strategi-endringen primær). Dette unngår å redusere kvalitet
  // før vi har prøvd å variere innholdet.
  const strategyRule = "varier søkeord og vinkling mellom artikler i samme batch";
  const hasStrategyRule = activeRuleTexts.some(t => t.toLowerCase().includes(strategyRule));
  if (!hasStrategyRule) return null;

  const fromValue = novelty.currentThreshold || 0.82;
  const toValue = Math.max(SUGGESTION_THRESHOLDS.noveltyThresholdFloor, +(fromValue - SUGGESTION_THRESHOLDS.noveltyThresholdStep).toFixed(2));
  if (toValue >= fromValue) return null;
  return {
    type: "config_novelty_threshold",
    label: `Strategi-regelen er allerede aktiv, men ${novelty.redCount}/${novelty.withReportCount} artikler er fortsatt rød — vurder å senke terskelen fra ${fromValue.toFixed(2)} til ${toValue.toFixed(2)}.`,
    autoChecked: false,
    payload: {
      settingKey: "articleNoveltyThreshold",
      fromValue,
      toValue,
      redCount: novelty.redCount,
      sampleSize: novelty.withReportCount,
    },
  };
}

const RULE_FUNCTIONS = [
  suggestImageQualityBump,
  suggestManualEditRule,
  suggestClusterGap,
  suggestNoveltyStrategyDiversify,
  suggestNoveltyThresholdAdjust,
] as const;

export function buildSuggestions(input: SuggestionInput): ScheduleRunSuggestion[] {
  const out: ScheduleRunSuggestion[] = [];
  for (const fn of RULE_FUNCTIONS) {
    const result = fn(input);
    if (result) out.push(result);
    if (out.length >= 4) break;
  }
  return out;
}

// ---------- Orchestrator ----------

export interface ComputeRunSuggestionsArgs {
  /** how many of the most recent schedule_runs to look at, 1–3 */
  lastN?: number;
  contextMode?: SuggestionContextMode;
  /** optional context id (e.g. campaignId, scheduleId) — currently used to scope to a schedule */
  contextId?: string | null;
}

export interface ComputeRunSuggestionsResult {
  scheduleRunIds: string[];
  suggestions: ScheduleRunSuggestion[];
  aggregate: SuggestionInput;
}

async function loadImageQualityAggregate(articleIds: string[]): Promise<RunImageQualityAggregate> {
  let currentVariantCount = 3;
  try {
    const settings = await db
      .select({ variants: pipelineSettings.visualEngineV2Variants })
      .from(pipelineSettings)
      .limit(1);
    currentVariantCount = settings[0]?.variants ?? 3;
  } catch {
    // pipeline_settings may be out of sync with the schema — fall back to default
    currentVariantCount = 3;
  }

  if (articleIds.length === 0) {
    return { imageQualityAvg: null, articleCount: 0, currentVariantCount };
  }

  try {
    const rows = await db
      .select({
        articleId: imageVariants.articleId,
        avgQuality: sql<number | null>`AVG(${imageVariants.qualityScore})::float`,
      })
      .from(imageVariants)
      .where(and(
        inArray(imageVariants.articleId, articleIds),
        eq(imageVariants.isSelected, true),
        isNotNull(imageVariants.qualityScore),
      ))
      .groupBy(imageVariants.articleId);

    if (rows.length === 0) {
      return { imageQualityAvg: null, articleCount: 0, currentVariantCount };
    }
    const avg = rows.reduce((sum, r) => sum + (r.avgQuality ?? 0), 0) / rows.length;
    return {
      imageQualityAvg: Number.isFinite(avg) ? avg : null,
      articleCount: rows.length,
      currentVariantCount,
    };
  } catch {
    return { imageQualityAvg: null, articleCount: 0, currentVariantCount };
  }
}

async function loadManualEditsAggregate(articleIds: string[]): Promise<RunManualEditAggregate> {
  if (articleIds.length === 0) {
    return { articlesWithManualEdits: 0, articleCount: 0, dominantSegment: null };
  }
  let rows: Array<{ articleId: string | null; metadata: string | null }> = [];
  try {
    rows = await db
      .select({
        articleId: aiAuditLogs.articleId,
        metadata: aiAuditLogs.metadata,
      })
      .from(aiAuditLogs)
      .where(and(
        inArray(aiAuditLogs.articleId, articleIds),
        eq(aiAuditLogs.action, "manual_edit"),
      ));
  } catch {
    return { articlesWithManualEdits: 0, articleCount: articleIds.length, dominantSegment: null };
  }

  const editedSet = new Set<string>();
  const segmentCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.articleId) editedSet.add(row.articleId);
    if (row.metadata) {
      try {
        const meta = JSON.parse(row.metadata) as { fieldsEdited?: unknown };
        if (Array.isArray(meta.fieldsEdited)) {
          for (const field of meta.fieldsEdited) {
            if (typeof field === "string") {
              segmentCounts.set(field, (segmentCounts.get(field) ?? 0) + 1);
            }
          }
        }
      } catch {
        // ignore malformed metadata
      }
    }
  }

  let dominantSegment: string | null = null;
  let dominantCount = 0;
  for (const [segment, count] of segmentCounts) {
    if (count > dominantCount) {
      dominantCount = count;
      dominantSegment = segment;
    }
  }

  return {
    articlesWithManualEdits: editedSet.size,
    articleCount: articleIds.length,
    dominantSegment,
  };
}

async function loadNoveltyAggregate(articleIds: string[]): Promise<NoveltyAggregate> {
  let currentThreshold = 0;
  try {
    const settings = await db
      .select({ t: pipelineSettings.articleNoveltyThreshold })
      .from(pipelineSettings)
      .limit(1);
    currentThreshold = settings[0]?.t ?? 0.82;
  } catch {
    currentThreshold = 0.82;
  }
  if (articleIds.length === 0) return { redCount: 0, withReportCount: 0, currentThreshold };
  try {
    const rows = await db
      .select({ id: articles.id, report: articles.noveltyReport })
      .from(articles)
      .where(inArray(articles.id, articleIds));
    let red = 0;
    let withReport = 0;
    for (const r of rows) {
      const rep = r.report as { status?: string } | null;
      if (!rep) continue;
      withReport++;
      if (rep.status === "red") red++;
    }
    return { redCount: red, withReportCount: withReport, currentThreshold };
  } catch {
    return { redCount: 0, withReportCount: 0, currentThreshold };
  }
}

async function loadClusterGaps(): Promise<ClusterGapAggregate[]> {
  try {
    const rows = await db
      .select({
        id: topicClusters.id,
        name: topicClusters.name,
        spokeCount: sql<number>`COALESCE((
          SELECT COUNT(*)::int FROM ${articles}
          WHERE ${articles.pillarArticleId} = ${topicClusters.pillarArticleId}
            AND ${articles.clusterRole} = 'spoke'
        ), 0)`,
      })
      .from(topicClusters)
      .orderBy(desc(topicClusters.updatedAt));

    return rows.map(r => ({
      clusterId: r.id,
      clusterName: r.name,
      spokeCount: Number(r.spokeCount ?? 0),
    }));
  } catch {
    // topic_clusters table may not exist yet — return no gaps
    return [];
  }
}

export async function computeRunSuggestions(
  args: ComputeRunSuggestionsArgs = {},
): Promise<ComputeRunSuggestionsResult> {
  const lastN = Math.min(Math.max(args.lastN ?? 3, 1), 3);

  // Task #637 — kontekstuell scoping av "siste kjøring":
  //   campaign → samme schedule (contextId = scheduleId)
  //   single   → samme plan-item (contextId = contentPlanItemId, oversettes
  //              via blueprint → article)
  //   weekly/utelatt → siste N runs uavhengig av kontekst
  let runs: Array<{ id: string; articleId: string | null; scheduleId: string | null }>;
  if (args.contextMode === "campaign" && args.contextId) {
    runs = await db
      .select({ id: scheduleRuns.id, articleId: scheduleRuns.articleId, scheduleId: scheduleRuns.scheduleId })
      .from(scheduleRuns)
      .where(eq(scheduleRuns.scheduleId, args.contextId))
      .orderBy(desc(scheduleRuns.startedAt))
      .limit(lastN);
  } else if (args.contextMode === "single" && args.contextId) {
    // Finn artikler tilhørende dette plan-item via blueprints og hent
    // tilhørende runs. Hvis ingen tidligere runs finnes for plan-item-en
    // faller vi tilbake til siste N globale runs slik at vi alltid har
    // noe å foreslå.
    const blueprintArticleIds = await db
      .select({ articleId: articleBlueprints.articleId })
      .from(articleBlueprints)
      .where(eq(articleBlueprints.contentPlanItemId, args.contextId));
    const articleIdList = blueprintArticleIds.map(b => b.articleId).filter((id): id is string => Boolean(id));
    if (articleIdList.length > 0) {
      runs = await db
        .select({ id: scheduleRuns.id, articleId: scheduleRuns.articleId, scheduleId: scheduleRuns.scheduleId })
        .from(scheduleRuns)
        .where(inArray(scheduleRuns.articleId, articleIdList))
        .orderBy(desc(scheduleRuns.startedAt))
        .limit(lastN);
    } else {
      runs = await db
        .select({ id: scheduleRuns.id, articleId: scheduleRuns.articleId, scheduleId: scheduleRuns.scheduleId })
        .from(scheduleRuns)
        .orderBy(desc(scheduleRuns.startedAt))
        .limit(lastN);
    }
  } else {
    runs = await db
      .select({ id: scheduleRuns.id, articleId: scheduleRuns.articleId, scheduleId: scheduleRuns.scheduleId })
      .from(scheduleRuns)
      .orderBy(desc(scheduleRuns.startedAt))
      .limit(lastN);
  }

  const scheduleRunIds = runs.map(r => r.id);
  const articleIds = runs.map(r => r.articleId).filter((id): id is string => Boolean(id));

  const [imageQuality, manualEdits, clusterGaps, novelty, activeRules] = await Promise.all([
    loadImageQualityAggregate(articleIds),
    loadManualEditsAggregate(articleIds),
    loadClusterGaps(),
    loadNoveltyAggregate(articleIds),
    db
      .select({ rule: aiFeedbackRules.rule })
      .from(aiFeedbackRules)
      .where(eq(aiFeedbackRules.isActive, true))
      .catch(() => [] as Array<{ rule: string }>),
  ]);

  const aggregate: SuggestionInput = {
    scheduleRunIds,
    imageQuality,
    manualEdits,
    clusterGaps,
    novelty,
    activeRuleTexts: activeRules.map(r => r.rule),
  };

  return {
    scheduleRunIds,
    suggestions: buildSuggestions(aggregate),
    aggregate,
  };
}
