import { db } from "../db";
import { scheduleRuns, contentPlanItems, articleBlueprints, type ScheduleRun } from "@shared/schema";
import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { logger } from "../logger";

interface DispatchContext {
  mode?: string;
  planItemId?: string | null;
  clusterId?: string | null;
  keyword?: string | null;
}

function readDispatchContext(run: ScheduleRun): DispatchContext {
  const snap = (run.settingsSnapshot ?? {}) as Record<string, unknown>;
  const dispatch = (snap.dispatch ?? {}) as Record<string, unknown>;
  const ctx: DispatchContext = {
    mode: typeof dispatch.mode === "string" ? dispatch.mode : (run.mode ?? undefined),
    planItemId: typeof dispatch.planItemId === "string" ? dispatch.planItemId : null,
    clusterId: typeof dispatch.clusterId === "string" ? dispatch.clusterId : null,
    keyword: typeof dispatch.keyword === "string" ? dispatch.keyword : (run.keyword ?? null),
  };
  return ctx;
}

/**
 * Atomically claim a scheduled run by flipping `scheduled` -> `dispatching`.
 * Returns the updated row if we won the claim, otherwise undefined.
 * This prevents duplicate dispatch when the scheduler tick overlaps itself.
 */
async function claimRun(runId: string): Promise<ScheduleRun | undefined> {
  const [claimed] = await db
    .update(scheduleRuns)
    .set({ status: "dispatching" })
    .where(and(eq(scheduleRuns.id, runId), eq(scheduleRuns.status, "scheduled")))
    .returning();
  return claimed;
}

async function markRunStatus(runId: string, status: string, errorMessage?: string | null): Promise<void> {
  await db
    .update(scheduleRuns)
    .set({
      status,
      errorMessage: errorMessage ?? null,
      ...(status === "running" || status === "completed" ? {} : {}),
      ...(status === "completed" || status === "failed" ? { completedAt: new Date() } : {}),
    })
    .where(eq(scheduleRuns.id, runId));
}

async function dispatchSingle(ctx: DispatchContext): Promise<{ ok: boolean; error?: string }> {
  if (!ctx.planItemId) {
    return { ok: false, error: "Mangler planItemId for single-mode" };
  }
  const { processContentPlanItemById } = await import("./content-generation");
  const result = await processContentPlanItemById(ctx.planItemId);
  if (!result.success) {
    return { ok: false, error: result.error ?? "Generering feilet" };
  }
  return { ok: true };
}

async function dispatchWeekly(): Promise<{ ok: boolean; error?: string; triggered: number }> {
  // Mirror /api/admin/content-plan/generate-week behavior: pick approved items in the
  // current week, fall back to any 5 approved items, then run them sequentially.
  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay() + 1);
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);

  const approvedThisWeek = await db
    .select()
    .from(contentPlanItems)
    .where(and(
      eq(contentPlanItems.status, "approved"),
      sql`${contentPlanItems.publishDate} >= ${weekStart}`,
      sql`${contentPlanItems.publishDate} <= ${weekEnd}`,
    ));

  const triggerItems = approvedThisWeek.length > 0
    ? approvedThisWeek
    : await db.select().from(contentPlanItems).where(eq(contentPlanItems.status, "approved")).limit(5);

  if (triggerItems.length === 0) {
    return { ok: true, triggered: 0 };
  }

  const { processContentPlanItemById } = await import("./content-generation");
  let succeeded = 0;
  for (const item of triggerItems) {
    try {
      const r = await processContentPlanItemById(item.id);
      if (r.success) succeeded += 1;
    } catch (err: unknown) {
      logger.warn("ScheduledRuns", "Weekly item dispatch failed", { id: item.id, error: String(err) });
    }
  }
  return { ok: true, triggered: succeeded };
}

async function dispatchCampaign(ctx: DispatchContext): Promise<{ ok: boolean; error?: string; triggered: number }> {
  if (!ctx.clusterId) {
    return { ok: false, error: "Mangler clusterId for campaign-mode", triggered: 0 };
  }

  // Filter plan items by cluster: blueprints carry the topicClusterId, so we
  // resolve cluster -> blueprint -> contentPlanItem and only run those.
  const clusterBlueprints = await db
    .select({ planItemId: articleBlueprints.contentPlanItemId })
    .from(articleBlueprints)
    .where(eq(articleBlueprints.topicClusterId, ctx.clusterId));

  const planItemIds = Array.from(new Set(clusterBlueprints.map(b => b.planItemId).filter(Boolean) as string[]));

  let items: { id: string }[] = [];
  if (planItemIds.length > 0) {
    items = await db
      .select({ id: contentPlanItems.id })
      .from(contentPlanItems)
      .where(and(
        inArray(contentPlanItems.id, planItemIds),
        sql`${contentPlanItems.status} IN ('approved','planned')`,
      ))
      .limit(6);
  }

  // Backstop: if the cluster has no blueprints yet, mirror the wizard's broad
  // fallback (up to 6 approved/planned items) so the run isn't silently empty.
  if (items.length === 0) {
    items = await db
      .select({ id: contentPlanItems.id })
      .from(contentPlanItems)
      .where(sql`${contentPlanItems.status} IN ('approved','planned')`)
      .limit(6);
  }

  if (items.length === 0) {
    return { ok: true, triggered: 0 };
  }

  const { processContentPlanItemById } = await import("./content-generation");
  let succeeded = 0;
  for (const item of items) {
    try {
      const r = await processContentPlanItemById(item.id);
      if (r.success) succeeded += 1;
    } catch (err: unknown) {
      logger.warn("ScheduledRuns", "Campaign item dispatch failed", { id: item.id, error: String(err) });
    }
  }
  return { ok: true, triggered: succeeded };
}

/**
 * Pure dispatch helper exposed for tests. Given a claimed run, executes the right
 * generate flow based on mode + dispatch context. Does not touch the DB itself.
 */
export async function dispatchClaimedRun(run: ScheduleRun): Promise<{ ok: boolean; error?: string }> {
  const ctx = readDispatchContext(run);
  switch (ctx.mode) {
    case "single":
      return dispatchSingle(ctx);
    case "weekly": {
      const r = await dispatchWeekly();
      return { ok: r.ok, error: r.error };
    }
    case "campaign": {
      const r = await dispatchCampaign(ctx);
      return { ok: r.ok, error: r.error };
    }
    default:
      return { ok: false, error: `Ukjent mode: ${ctx.mode ?? "(null)"}` };
  }
}

let isProcessing = false;

/**
 * Pick up `schedule_runs` rows with status='scheduled' and `scheduledFor <= now()`
 * and dispatch them to the correct generate endpoint based on mode + snapshot.
 * Self-guarded: only one invocation runs at a time.
 */
export async function processScheduledRuns(now: Date = new Date()): Promise<{ processed: number; failed: number }> {
  if (isProcessing) return { processed: 0, failed: 0 };
  isProcessing = true;
  try {
    const due = await db
      .select()
      .from(scheduleRuns)
      .where(and(
        eq(scheduleRuns.status, "scheduled"),
        isNotNull(scheduleRuns.scheduledFor),
        lte(scheduleRuns.scheduledFor, now),
      ))
      .limit(20);

    if (due.length === 0) {
      return { processed: 0, failed: 0 };
    }

    logger.info("ScheduledRuns", `Found ${due.length} due scheduled run(s)`);

    let processed = 0;
    let failed = 0;
    for (const candidate of due) {
      const claimed = await claimRun(candidate.id);
      if (!claimed) continue; // someone else won the claim

      try {
        const result = await dispatchClaimedRun(claimed);
        if (result.ok) {
          await markRunStatus(claimed.id, "completed");
          processed += 1;
        } else {
          await markRunStatus(claimed.id, "failed", result.error ?? "Ukjent feil");
          failed += 1;
          logger.warn("ScheduledRuns", "Dispatch returned not-ok", { id: claimed.id, error: result.error });
        }
      } catch (err: unknown) {
        await markRunStatus(claimed.id, "failed", String(err));
        failed += 1;
        logger.error("ScheduledRuns", "Dispatch threw", { id: claimed.id, error: String(err) });
      }
    }

    return { processed, failed };
  } catch (err: unknown) {
    logger.error("ScheduledRuns", "processScheduledRuns error", { error: String(err) });
    return { processed: 0, failed: 0 };
  } finally {
    isProcessing = false;
  }
}

// Exported for tests so they can validate the dispatch context parser without DB.
export const __testing = { readDispatchContext };
