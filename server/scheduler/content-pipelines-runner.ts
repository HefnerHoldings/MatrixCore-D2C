// Task #636 — InnholdsAutomatikk runtime engine.
//
// Plukker opp aktive content_pipelines og kjører dem basert på trigger
// og lastRunAt. For hver pipeline finner vi en plan-item som ikke
// allerede er prosessert av en annen pipeline (lock via
// automation_runs.details->>'planItemId') og kjører eksisterende
// processContentPlanItemById. Resultatet loggføres i automation_runs
// slik at status-pillen er ærlig.
//
// Trigger-semantikk (pipeline.trigger er fritekst i UI):
//   - Inneholder "weekly" / "ukentlig"  → kjør én gang per uke
//   - Inneholder "low" / "lav"           → kjør kun hvis det finnes
//                                          plan-items med lav score
//   - Ellers (inkl. "daily")             → minst 24t mellom kjøringer
import { db } from "../db";
import { eq, and, lte, or, asc, sql, notInArray, gte } from "drizzle-orm";
import { contentPipelines, contentPlanItems, articles, type ContentPipeline } from "@shared/schema";
import { automationRuns } from "@shared/schema/admin-modules";
import { startRun, finishRun } from "../services/automation/run-history";
import { storage } from "../storage";
import { logger } from "../logger";

const TAG = "ContentPipelinesRunner";

// Task #2195 — AI-først publisering: defaultkrav for at runneren skal
// publisere uten review. Pipeline.settings kan overstyre per pipeline
// via `publishMinSeoScore` / `publishMinLlmScore` (begge integer 0..100).
const DEFAULT_AI_FIRST_MIN_SEO_SCORE = 70;
const DEFAULT_AI_FIRST_MIN_LLM_SCORE = 60;

interface AiFirstDecision {
  mode: "ai_first" | "human_first";
  attempted: boolean;
  published: boolean;
  reason: string;
  seoScore: number | null;
  llmScore: number | null;
  minSeoScore: number;
  minLlmScore: number;
}

function readThreshold(settings: unknown, key: string, fallback: number): number {
  if (settings && typeof settings === "object") {
    const raw = (settings as Record<string, unknown>)[key];
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  }
  return fallback;
}

async function maybeAutoPublishArticle(
  pipeline: ContentPipeline,
  articleId: string,
  planItemId: string,
): Promise<AiFirstDecision> {
  const mode: "ai_first" | "human_first" =
    pipeline.publishMode === "ai_first" ? "ai_first" : "human_first";
  const minSeo = readThreshold(pipeline.settings, "publishMinSeoScore", DEFAULT_AI_FIRST_MIN_SEO_SCORE);
  const minLlm = readThreshold(pipeline.settings, "publishMinLlmScore", DEFAULT_AI_FIRST_MIN_LLM_SCORE);
  const base: AiFirstDecision = {
    mode,
    attempted: false,
    published: false,
    reason: "",
    seoScore: null,
    llmScore: null,
    minSeoScore: minSeo,
    minLlmScore: minLlm,
  };
  if (mode !== "ai_first") {
    base.reason = "human_first_requires_review";
    return base;
  }
  base.attempted = true;
  const [row] = await db
    .select({
      id: articles.id,
      status: articles.status,
      slug: articles.slug,
      title: articles.title,
      publishedAt: articles.publishedAt,
      seoScore: articles.seoScore,
      llmScore: articles.llmScore,
      frontId: articles.frontId,
    })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1);
  if (!row) {
    base.reason = "article_not_found";
    return base;
  }
  base.seoScore = row.seoScore ?? null;
  base.llmScore = row.llmScore ?? null;
  if (row.status === "published") {
    base.published = true;
    base.reason = "already_published";
    return base;
  }
  if (row.seoScore == null || row.llmScore == null) {
    base.reason = "missing_quality_scores";
    return base;
  }
  if (row.seoScore < minSeo || row.llmScore < minLlm) {
    base.reason = "below_quality_threshold";
    return base;
  }

  try {
    await storage.updateArticle(articleId, {
      status: "published",
      publishedAt: row.publishedAt ?? new Date(),
      reviewStatus: "approved",
    });
    await db
      .update(contentPlanItems)
      .set({ status: "published" })
      .where(eq(contentPlanItems.id, planItemId));
    base.published = true;
    base.reason = "auto_published";
  } catch (err) {
    base.reason = `publish_failed: ${err instanceof Error ? err.message : String(err)}`;
    logger.warn(TAG, `AI-først publisering feilet for ${articleId}: ${base.reason}`);
    return base;
  }

  // Best-effort IndexNow-varsling (samme mønster som processScheduledPublishing).
  try {
    const { notifyContentChange } = await import("../indexnow");
    await notifyContentChange([row.slug], "publish");
  } catch (err) {
    logger.warn(TAG, `IndexNow-varsling feilet for ${row.slug}: ${String(err)}`);
  }
  return base;
}

function isWeeklyTrigger(trigger: string): boolean {
  const t = trigger.toLowerCase();
  return t.includes("weekly") || t.includes("ukentlig") || t.includes("uke");
}

function isLowTrafficTrigger(trigger: string): boolean {
  const t = trigger.toLowerCase();
  return t.includes("low") || t.includes("lav");
}

function isDueByTrigger(pipeline: ContentPipeline, now: Date): boolean {
  const last = pipeline.lastRunAt ? new Date(pipeline.lastRunAt).getTime() : 0;
  const elapsed = now.getTime() - last;
  const trigger = (pipeline.trigger ?? "").toLowerCase();
  if (trigger === "manual") return false;
  if (isWeeklyTrigger(trigger)) return elapsed >= 7 * 24 * 60 * 60 * 1000;
  if (trigger.includes("hour")) return elapsed >= 60 * 60 * 1000;
  // Default: minst 24t mellom kjøringer.
  return elapsed >= 24 * 60 * 60 * 1000;
}

// Henter plan-item-ID-er som er prosessert av en automation_run
// (uansett pipeline) de siste 7 dagene. Brukes for å hindre at to
// pipelines plukker opp samme plan-item samtidig — en pragmatisk
// claim-mekanisme inntil plan-items får en eksplisitt pipelineId-
// kolonne (oppfølgings-task #642).
async function recentlyProcessedPlanItemIds(): Promise<string[]> {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ id: sql<string>`(${automationRuns.details}->>'planItemId')::text` })
    .from(automationRuns)
    .where(
      and(
        eq(automationRuns.kind, "content_pipeline"),
        gte(automationRuns.startedAt, since),
        sql`${automationRuns.details}->>'planItemId' IS NOT NULL`,
      ),
    );
  return rows.map((r) => r.id).filter((s): s is string => Boolean(s));
}

async function pickNextPlanItem(
  pipeline: ContentPipeline,
  excludeIds: string[],
): Promise<{ id: string; searchPhrase: string } | null> {
  const conditions = [
    or(eq(contentPlanItems.status, "approved"), eq(contentPlanItems.status, "planned")),
    lte(contentPlanItems.publishDate, new Date()),
  ];
  if (excludeIds.length > 0) {
    conditions.push(notInArray(contentPlanItems.id, excludeIds));
  }
  // Trigger-semantikk: low-traffic-pipelines plukker plan-items med
  // estimatedTraffic <= 50. Andre triggere har ingen ekstra filter.
  if (isLowTrafficTrigger(pipeline.trigger ?? "")) {
    conditions.push(
      or(
        sql`${contentPlanItems.estimatedTraffic} IS NULL`,
        lte(contentPlanItems.estimatedTraffic, 50),
      )!,
    );
  }
  const [item] = await db
    .select({ id: contentPlanItems.id, searchPhrase: contentPlanItems.searchPhrase })
    .from(contentPlanItems)
    .where(and(...conditions))
    .orderBy(asc(contentPlanItems.publishDate))
    .limit(1);
  return item ?? null;
}

export async function processContentPipelinesJob(): Promise<void> {
  let active: ContentPipeline[];
  try {
    active = await db
      .select()
      .from(contentPipelines)
      .where(eq(contentPipelines.status, "active"));
  } catch (err) {
    logger.warn(TAG, `List pipelines failed: ${String(err)}`);
    return;
  }
  if (active.length === 0) return;

  const now = new Date();
  // Hent claim-listen én gang per tick — alle pipelines i denne ticken
  // ekskluderer samme allerede-prosesserte items, men de oppdateres
  // mellom hver pipeline ved å legge til lokalt plukket id.
  const claimedIds = new Set<string>(await recentlyProcessedPlanItemIds());

  for (const pipeline of active) {
    if (!isDueByTrigger(pipeline, now)) continue;

    const runId = await startRun({
      kind: "content_pipeline",
      referenceId: pipeline.id,
      frontId: pipeline.frontId,
      details: { trigger: pipeline.trigger, model: pipeline.model },
    });

    try {
      const item = await pickNextPlanItem(pipeline, Array.from(claimedIds));
      if (!item) {
        await finishRun({
          runId,
          status: "skipped",
          details: { reason: "no_due_plan_item", trigger: pipeline.trigger },
        });
        await db
          .update(contentPipelines)
          .set({ lastRunAt: new Date(), updatedAt: new Date() })
          .where(eq(contentPipelines.id, pipeline.id));
        continue;
      }
      // Reserver med en gang slik at neste pipeline i samme tick ikke
      // plukker samme item.
      claimedIds.add(item.id);

      const { processContentPlanItemById } = await import("./content-generation");
      const result = await processContentPlanItemById(item.id);

      // Oppdater pipeline-tellere/markører.
      const newRunCount7d = (pipeline.runCount7d ?? 0) + 1;
      await db
        .update(contentPipelines)
        .set({
          lastRunAt: new Date(),
          runCount7d: newRunCount7d,
          updatedAt: new Date(),
        })
        .where(eq(contentPipelines.id, pipeline.id));

      if (result.success) {
        // Task #2382 (sub-step 7) — kjør auto-forbedring én gang.
        // Best-effort; pipeline-statusen påvirkes ikke.
        let autoImprove: { ran: boolean; before?: number; after?: number } | undefined;
        try {
          if (result.articleId) {
            const { runAutoImprovementForArticle } = await import("../services/article-auto-improvement");
            const r = await runAutoImprovementForArticle(result.articleId);
            autoImprove = { ran: r.ran, before: r.beforeScore, after: r.afterScore };
          }
        } catch (improveErr) {
          logger.warn(TAG, `Auto-improvement post-step feilet: ${String(improveErr)}`);
        }
        // Task #2195 — AI-først-pipelines skal publisere uten review
        // når kvalitets-scoren er over terskelen. Human-først går alltid
        // til review-køen uavhengig av legacy `autoPublish`-flagg.
        let aiFirst: AiFirstDecision | undefined;
        if (result.articleId) {
          try {
            aiFirst = await maybeAutoPublishArticle(pipeline, result.articleId, item.id);
          } catch (publishErr) {
            logger.warn(TAG, `AI-først-evaluering feilet: ${String(publishErr)}`);
          }
        }
        await finishRun({
          runId,
          status: "completed",
          details: { planItemId: item.id, articleId: result.articleId, searchPhrase: item.searchPhrase, trigger: pipeline.trigger, autoImprove, aiFirst },
        });
        logger.info(TAG, `Pipeline "${pipeline.name}" generated article ${result.articleId} for "${item.searchPhrase}"`);
      } else {
        await finishRun({
          runId,
          status: "failed",
          errorMessage: result.error ?? "Ukjent feil i artikkel-generering",
          details: { planItemId: item.id, searchPhrase: item.searchPhrase, trigger: pipeline.trigger },
          notifyTitle: `Innholdspipeline feilet: ${pipeline.name}`,
          notifyLink: "/admin/innhold/auto",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await finishRun({
        runId,
        status: "failed",
        errorMessage: msg,
        notifyTitle: `Innholdspipeline feilet: ${pipeline.name}`,
        notifyLink: "/admin/innhold/auto",
      });
      logger.error(TAG, `Pipeline "${pipeline.name}" failed: ${msg}`);
    }
  }
}
