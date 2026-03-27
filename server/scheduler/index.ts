import { storage } from "../storage";
import { processAutoPipeline, processContentPlanAutoGeneration, processContentRefresh, processPerformanceMemory, processSchedule, processScheduledPublishing, recoverStuckItems } from "./content-jobs";
import { processRankTracking, processAutoTuning, processGSCSync, processAiCitationCheck, processCannibalizationAnalysis } from "./analytics-jobs";
import { processAdSync, processWeeklyAdOptimization, processMarketingAiScheduledJobs } from "./marketing-jobs";
import { processAbandonedCartsJob, processDropoutAnalysis, processAutomatedAudienceSync, processCustomerMatchJobPolling, processHypothesisLoopClosing, processModelRetraining, processSubscriptionSync, processConversionRetry, processReviewRequests } from "./ecommerce-jobs";

export { processAutoPipeline } from "./content-jobs";
export { processRankTracking, processAutoTuning, processGSCSync, processAiCitationCheck, processCannibalizationAnalysis } from "./analytics-jobs";
export { processAdSync } from "./marketing-jobs";
export { processContentRefresh, processPerformanceMemory, runScheduleNow } from "./content-jobs";

let lastKeywordSync = 0;

async function processTrackedKeywordSync(): Promise<void> {
  try {
    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;
    if (now - lastKeywordSync < ONE_DAY) return;

    const { syncTrackedKeywords } = await import("../routes/seo-tools");
    const result = await syncTrackedKeywords();
    lastKeywordSync = now;
    console.log(`[TrackedKeywords] Sync: ${result.collected} nye, ${result.updated} oppdatert${result.errors.length > 0 ? `, ${result.errors.length} feil` : ""}`);
  } catch (error) {
    console.error("[TrackedKeywords] Sync error:", error);
  }
}

async function runQuickTasks(): Promise<void> {
  try {
    const publishedCount = await storage.publishScheduledArticles();
    if (publishedCount > 0) {
      console.log(`[Scheduler] Published ${publishedCount} scheduled article(s)`);
    }

    const unpublishedCount = await storage.unpublishScheduledArticles();
    if (unpublishedCount > 0) {
      console.log(`[Scheduler] Unpublished ${unpublishedCount} article(s)`);
    }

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

    const now = Date.now();
    const ONE_HOUR = 60 * 60 * 1000;
    if (now - lastIncrementalHistorySync > ONE_HOUR) {
      await processCustomerHistorySync(false);
      lastIncrementalHistorySync = now;
    }
  } catch (error) {
    console.error("[Scheduler] Quick tasks error:", error);
  }
}

let lastFullHistorySync = 0;
let lastIncrementalHistorySync = 0;

async function processCustomerHistorySync(isFull: boolean): Promise<void> {
  try {
    const { syncCustomerHistory } = await import("../customer-intelligence");
    const result = await syncCustomerHistory(!isFull);
    console.log(`[Scheduler] Kundehistorikk ${isFull ? "full" : "inkrementell"} synk: ${result.total} kunder, ${result.newCustomers} nye, ${result.highRisk} høyrisiko, ${result.criticalRisk} kritisk`);
  } catch (error) {
    console.error("[Scheduler] Customer history sync error:", error);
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
    await processTrackedKeywordSync();
    await processAutoTuning();
    await processPerformanceMemory();
    await processContentRefresh();
    await processWeeklyAdOptimization();
    await processMarketingAiScheduledJobs();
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

    console.log(`[Scheduler] Found ${dueSchedules.length} due schedule(s)`);

    for (const schedule of dueSchedules) {
      const articlesToGenerate = schedule.maxArticlesPerRun || 1;
      
      for (let i = 0; i < articlesToGenerate; i++) {
        await processSchedule(schedule);
      }
    }
  } catch (error) {
    console.error('[Scheduler] Error running scheduler:', error);
  }
}

let fullSchedulerInterval: NodeJS.Timeout | null = null;
let quickTasksInterval: NodeJS.Timeout | null = null;
let isSchedulerRunning = false;
let isQuickTasksRunning = false;

export function startScheduler(intervalMinutes: number = 180): void {
  if (fullSchedulerInterval) {
    console.log('[Scheduler] Already running');
    return;
  }

  console.log(`[Scheduler] Starting — full pipeline every ${intervalMinutes}min, quick tasks every 5min`);

  import("../fraud-engine").then(({ backfillNormalizedAddressHashes }) => {
    backfillNormalizedAddressHashes().catch(() => {});
  }).catch(() => {});
  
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
  console.log('[Scheduler] Stopped');
}
