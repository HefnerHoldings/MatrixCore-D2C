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

export interface SuggestionInput {
  scheduleRunIds: string[];
  imageQuality: RunImageQualityAggregate;
  manualEdits: RunManualEditAggregate;
  clusterGaps: ClusterGapAggregate[];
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

const RULE_FUNCTIONS = [
  suggestImageQualityBump,
  suggestManualEditRule,
  suggestClusterGap,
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

  const baseQuery = db
    .select({
      id: scheduleRuns.id,
      articleId: scheduleRuns.articleId,
      scheduleId: scheduleRuns.scheduleId,
    })
    .from(scheduleRuns)
    .orderBy(desc(scheduleRuns.startedAt))
    .limit(lastN);

  const runs = args.contextMode === "campaign" && args.contextId
    ? await db
        .select({
          id: scheduleRuns.id,
          articleId: scheduleRuns.articleId,
          scheduleId: scheduleRuns.scheduleId,
        })
        .from(scheduleRuns)
        .where(eq(scheduleRuns.scheduleId, args.contextId))
        .orderBy(desc(scheduleRuns.startedAt))
        .limit(lastN)
    : await baseQuery;

  const scheduleRunIds = runs.map(r => r.id);
  const articleIds = runs.map(r => r.articleId).filter((id): id is string => Boolean(id));

  const [imageQuality, manualEdits, clusterGaps, activeRules] = await Promise.all([
    loadImageQualityAggregate(articleIds),
    loadManualEditsAggregate(articleIds),
    loadClusterGaps(),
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
    activeRuleTexts: activeRules.map(r => r.rule),
  };

  return {
    scheduleRunIds,
    suggestions: buildSuggestions(aggregate),
    aggregate,
  };
}
