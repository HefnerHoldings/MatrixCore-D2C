import { storage } from "../storage";
import { logger } from "../logger";
import { processAutoPipeline, processContentPlanAutoGeneration, recoverStuckItems } from "./content-pipeline";
import { processContentRefresh, processPerformanceMemory, processSchedule, processScheduledPublishing } from "./content-generation";
import { processRankTracking, processAutoTuning, processGSCSync, processAiCitationCheck, processCannibalizationAnalysis, processGA4Sync } from "./analytics-jobs";
import { processAdSync, processWeeklyAdOptimization, processMarketingAiScheduledJobs, processAdmarketSync, processPortalAlerts } from "./marketing-jobs";
import { processAbandonedCartsJob, processDropoutAnalysis, processAutomatedAudienceSync, processCustomerMatchJobPolling, processHypothesisLoopClosing, processModelRetraining, processSubscriptionSync, processConversionRetry, processReviewRequests } from "./ecommerce-jobs";

export { processAutoPipeline } from "./content-pipeline";
export { processRankTracking, processAutoTuning, processGSCSync, processAiCitationCheck, processCannibalizationAnalysis, processGA4Sync } from "./analytics-jobs";
export { processAdSync, processAdmarketSync } from "./marketing-jobs";
export { processContentRefresh, processPerformanceMemory, runScheduleNow } from "./content-generation";

let lastKeywordSync = 0;

async function processTrackedKeywordSync(): Promise<void> {
  try {
    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;
    if (now - lastKeywordSync < ONE_DAY) return;

    const { syncTrackedKeywords } = await import("../routes/seo-tools");
    const result = await syncTrackedKeywords();
    lastKeywordSync = now;
    logger.info("TrackedKeywords", `Sync: ${result.collected} nye, ${result.updated} oppdatert${result.errors.length > 0 ? `, ${result.errors.length} feil` : ""}`);
  } catch (error: unknown) {
    logger.error("TrackedKeywords", "Sync error", { error: String(error) });
  }
}

interface WatcherJobRow { failed: number; stuck: number }
interface WatcherPipelineRow { last_activity: Date | null }
interface WatcherFraudRow { new_fraud: number }
interface WatcherAdSyncRow { platform: string; consecutive_errors: number; sync_error: string | null }

async function runOrbProactiveWatcher(): Promise<void> {
  try {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    const { createOrbNotification, ensureOrbTables } = await import("../orb-memory");
    await ensureOrbTables();

    let jobStats: WatcherJobRow = { failed: 0, stuck: 0 };
    try {
      const [row] = (await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE status = 'failed')::int as failed,
          COUNT(*) FILTER (WHERE status = 'processing' AND updated_at < NOW() - INTERVAL '2 hours')::int as stuck
        FROM job_queue
      `)).rows as unknown as WatcherJobRow[];
      if (row) jobStats = row;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if ((jobStats.failed || 0) > 5) {
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = 'job_failures' AND read = false AND created_at > NOW() - INTERVAL '1 hour'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification("job_failures", "Mange mislykkede jobber", `${jobStats.failed} jobber har feilet i jobbkøen`, "error");
      }
    }

    if ((jobStats.stuck || 0) > 0) {
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = 'stuck_jobs' AND read = false AND created_at > NOW() - INTERVAL '1 hour'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification("stuck_jobs", "Stranded jobber oppdaget", `${jobStats.stuck} jobb(er) har vært under prosessering i over 2 timer`, "warning");
      }
    }

    let pipelineRow: WatcherPipelineRow | null = null;
    try {
      const [row] = (await db.execute(sql`
        SELECT MAX(updated_at) as last_activity
        FROM content_plan_items
        WHERE status IN ('completed', 'published', 'generating', 'approved')
      `)).rows as unknown as WatcherPipelineRow[];
      if (row) pipelineRow = row;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if (pipelineRow?.last_activity) {
      const hoursSince = Math.round((Date.now() - new Date(pipelineRow.last_activity).getTime()) / 3600000);
      if (hoursSince > 12) {
        const existing = (await db.execute(sql`
          SELECT id FROM orb_notifications WHERE type = 'pipeline_stall' AND read = false AND created_at > NOW() - INTERVAL '4 hours'
        `)).rows;
        if (!existing.length) {
          await createOrbNotification("pipeline_stall", "Innholdspipeline stoppet", `Pipeline har vært inaktiv i ${hoursSince} timer — siste aktivitet: ${new Date(pipelineRow.last_activity).toLocaleString("nb-NO")}`, "warning");
          try {
            const { createAdminNotification } = await import("../notifications");
            await createAdminNotification(
              'pipeline_stop',
              'Innholdspipeline stoppet',
              `Pipeline har vært inaktiv i ${hoursSince} timer.`,
              '/admin/autopilot',
            );
          } catch (err: unknown) {
            logger.error("Scheduler", "Failed to create pipeline_stop notification", { error: String(err) });
          }
        }
      }
    }

    let fraudRow: WatcherFraudRow = { new_fraud: 0 };
    try {
      const [row] = (await db.execute(sql`
        SELECT COUNT(*)::int as new_fraud
        FROM orders
        WHERE fraud_score > 60
          AND created_at > NOW() - INTERVAL '1 hour'
      `)).rows as unknown as WatcherFraudRow[];
      if (row) fraudRow = row;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if ((fraudRow.new_fraud || 0) >= 3) {
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = 'fraud_spike' AND read = false AND created_at > NOW() - INTERVAL '2 hours'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification("fraud_spike", "Svindelspike oppdaget", `${fraudRow.new_fraud} nye ordrer med høy svindelrisiko siste time`, "error");
      }
    }

    let adSyncFailures: WatcherAdSyncRow[] = [];
    try {
      adSyncFailures = (await db.execute(sql`
        SELECT platform, consecutive_errors, sync_error
        FROM ad_platform_connections
        WHERE consecutive_errors >= 3
          AND status != 'disabled'
      `)).rows as unknown as WatcherAdSyncRow[];
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    for (const conn of adSyncFailures) {
      const notifType = `ad_sync_failure_${conn.platform}`;
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = ${notifType} AND read = false AND created_at > NOW() - INTERVAL '4 hours'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification(
          notifType,
          `Ad-synk feilet: ${conn.platform}`,
          `${conn.consecutive_errors} påfølgende feil for ${conn.platform}-tilkobling. Siste feil: ${conn.sync_error || "ukjent"}`,
          "error"
        );
      }
    }
  } catch (error: unknown) {
    logger.error("OrbWatcher", "Error", { error: String(error) });
  }
}

async function runQuickTasks(): Promise<void> {
  try {
    const publishedCount = await storage.publishScheduledArticles();
    if (publishedCount > 0) {
      logger.info("Scheduler", `Published ${publishedCount} scheduled article(s)`);
    }

    const unpublishedCount = await storage.unpublishScheduledArticles();
    if (unpublishedCount > 0) {
      logger.info("Scheduler", `Unpublished ${unpublishedCount} article(s)`);
    }

    await runOrbProactiveWatcher();
    await processScheduledPublishing();
    await processAbandonedCartsJob();
    await processAdSync();
    await processDropoutAnalysis();
    await processAutomatedAudienceSync();
    await processCustomerMatchJobPolling();
    await processHypothesisLoopClosing();
    await processModelRetraining();
    await processSubscriptionSync();
    await processConversionRetry();
    await processReviewRequests();
    await processExpiredExperiments();

    const now = Date.now();
    const ONE_HOUR = 60 * 60 * 1000;
    if (now - lastIncrementalHistorySync > ONE_HOUR) {
      await processCustomerHistorySync(false);
      lastIncrementalHistorySync = now;
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Quick tasks error", { error: String(error) });
  }
}

let lastFullHistorySync = 0;
let lastIncrementalHistorySync = 0;

async function processCustomerHistorySync(isFull: boolean): Promise<void> {
  try {
    const { syncCustomerHistory } = await import("../customer-intelligence");
    const result = await syncCustomerHistory(!isFull);
    logger.info("Scheduler", `Kundehistorikk ${isFull ? "full" : "inkrementell"} synk: ${result.total} kunder, ${result.newCustomers} nye, ${result.highRisk} høyrisiko, ${result.criticalRisk} kritisk`);
  } catch (error: unknown) {
    logger.error("Scheduler", "Customer history sync error", { error: String(error) });
  }
}

export async function runScheduler(): Promise<void> {
  try {
    await recoverStuckItems();
    await runQuickTasks();
    await processAutoPipeline();
    await processContentPlanAutoGeneration();
    await processRankTracking();
    await processGSCSync();
    await processGA4Sync();
    await processTrackedKeywordSync();
    await processAutoTuning();
    await processPerformanceMemory();
    await processContentRefresh();
    await processWeeklyAdOptimization();
    await processAdmarketSync();
    await processMarketingAiScheduledJobs();
    await processPortalAlerts();
    await processAiCitationCheck();
    await processCannibalizationAnalysis();

    const now = Date.now();
    const SIX_HOURS = 6 * 60 * 60 * 1000;
    if (now - lastFullHistorySync > SIX_HOURS) {
      await processCustomerHistorySync(true);
      lastFullHistorySync = now;
      lastIncrementalHistorySync = now;
    }

    const dueSchedules = await storage.getDueSchedules();
    
    if (dueSchedules.length === 0) {
      return;
    }

    logger.info("Scheduler", `Found ${dueSchedules.length} due schedule(s)`);

    for (const schedule of dueSchedules) {
      const articlesToGenerate = schedule.maxArticlesPerRun || 1;
      
      for (let i = 0; i < articlesToGenerate; i++) {
        await processSchedule(schedule);
      }
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Error running scheduler", { error: String(error) });
  }
}

async function processExpiredExperiments(): Promise<void> {
  try {
    const { db } = await import("../db");
    const { eq, lte, sql } = await import("drizzle-orm");
    const { and, gte } = await import("drizzle-orm");

    let rows: Array<{ id: string; name: string; startDate: Date; endDate: Date; baselineMetrics: unknown }> = [];
    try {
      rows = (await db.execute(sql`
        SELECT id, name, start_date as "startDate", end_date as "endDate", baseline_metrics as "baselineMetrics"
        FROM content_experiments
        WHERE status = 'active' AND end_date <= NOW()
      `)).rows as typeof rows;
    } catch { return; }

    if (rows.length === 0) return;

    const { articles } = await import("@shared/schema");

    for (const exp of rows) {
      const publishedAfterStart = (await db.execute(sql`
        SELECT
          COALESCE(AVG(views), 0)::int as "avgViews",
          COALESCE(AVG(seo_score), 0)::int as "avgSeo",
          COUNT(*)::int as "count"
        FROM articles
        WHERE status = 'published' AND published_at >= ${exp.startDate}
      `)).rows as Array<{ avgViews: number; avgSeo: number; count: number }>;

      const expMetrics = {
        avgViews: Number(publishedAfterStart[0]?.avgViews) || 0,
        avgSeoScore: Number(publishedAfterStart[0]?.avgSeo) || 0,
        articleCount: Number(publishedAfterStart[0]?.count) || 0,
      };

      let recommendation = "Utilstrekkelig data for anbefaling";
      if (expMetrics.articleCount >= 3) {
        const baselineMetrics = exp.baselineMetrics as Record<string, number> | null;
        if (baselineMetrics?.avgViews) {
          const viewDiff = ((expMetrics.avgViews - baselineMetrics.avgViews) / baselineMetrics.avgViews) * 100;
          if (viewDiff > 10) recommendation = `Behold — ${Math.round(viewDiff)}% økning i trafikk`;
          else if (viewDiff < -10) recommendation = `Rull tilbake — ${Math.round(Math.abs(viewDiff))}% nedgang i trafikk`;
          else recommendation = "Juster videre — ingen signifikant endring observert";
        }
      }

      await db.execute(sql`
        UPDATE content_experiments
        SET status = 'completed',
            experiment_metrics = ${JSON.stringify(expMetrics)}::jsonb,
            ai_recommendation = ${recommendation},
            updated_at = NOW()
        WHERE id = ${exp.id}
      `);
      logger.info("Scheduler", `Experiment "${exp.name}" auto-completed with recommendation: ${recommendation}`);
    }
  } catch (error: unknown) {
    logger.warn("Scheduler", "Experiment evaluation error (non-critical)", { error: String(error) });
  }
}

let fullSchedulerInterval: NodeJS.Timeout | null = null;
let quickTasksInterval: NodeJS.Timeout | null = null;
let isSchedulerRunning = false;
let isQuickTasksRunning = false;

export function startScheduler(intervalMinutes: number = 180): void {
  if (fullSchedulerInterval) {
    logger.info("Scheduler", "Already running");
    return;
  }

  logger.info("Scheduler", `Starting — full pipeline every ${intervalMinutes}min, quick tasks every 5min`);

  import("../fraud-engine").then(({ backfillNormalizedAddressHashes }) => {
    backfillNormalizedAddressHashes().catch((e: unknown) => logger.warn("Scheduler", "Address backfill failed", { error: String(e) }));
  }).catch((e: unknown) => logger.warn("Scheduler", "Fraud engine import failed", { error: String(e) }));
  
  runScheduler();

  quickTasksInterval = setInterval(async () => {
    if (isQuickTasksRunning) return;
    isQuickTasksRunning = true;
    try {
      await runQuickTasks();
    } finally {
      isQuickTasksRunning = false;
    }
  }, 5 * 60 * 1000);
  
  fullSchedulerInterval = setInterval(async () => {
    if (isSchedulerRunning) return;
    isSchedulerRunning = true;
    try {
      await runScheduler();
    } finally {
      isSchedulerRunning = false;
    }
  }, intervalMinutes * 60 * 1000);
}

export function stopScheduler(): void {
  if (fullSchedulerInterval) {
    clearInterval(fullSchedulerInterval);
    fullSchedulerInterval = null;
  }
  if (quickTasksInterval) {
    clearInterval(quickTasksInterval);
    quickTasksInterval = null;
  }
  logger.info("Scheduler", "Stopped");
}
