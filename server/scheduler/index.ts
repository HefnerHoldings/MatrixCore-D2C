import { storage } from "../storage";
import { processAutoPipeline, processContentPlanAutoGeneration, processContentRefresh, processPerformanceMemory, processSchedule, processScheduledPublishing, recoverStuckItems } from "./content-jobs";
import { processRankTracking, processAutoTuning } from "./analytics-jobs";
import { processAdSync, processWeeklyAdOptimization, processMarketingAiScheduledJobs } from "./marketing-jobs";
import { processAbandonedCartsJob, processDropoutAnalysis, processAutomatedAudienceSync, processCustomerMatchJobPolling, processHypothesisLoopClosing, processModelRetraining, processSubscriptionSync } from "./ecommerce-jobs";

export { processAutoPipeline } from "./content-jobs";
export { processRankTracking, processAutoTuning } from "./analytics-jobs";
export { processAdSync } from "./marketing-jobs";
export { processContentRefresh, processPerformanceMemory, runScheduleNow } from "./content-jobs";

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
  } catch (error) {
    console.error("[Scheduler] Quick tasks error:", error);
  }
}

export async function runScheduler(): Promise<void> {
  try {
    await recoverStuckItems();
    await runQuickTasks();
    await processAutoPipeline();
    await processContentPlanAutoGeneration();
    await processRankTracking();
    await processAutoTuning();
    await processPerformanceMemory();
    await processContentRefresh();
    await processWeeklyAdOptimization();
    await processMarketingAiScheduledJobs();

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
