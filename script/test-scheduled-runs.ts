/**
 * Verification test for scheduled runs background dispatch (task #60).
 *
 * Run with: tsx script/test-scheduled-runs.ts
 *
 * This test seeds a `schedule_runs` row with status='scheduled' and a past
 * `scheduledFor`, then asserts that processScheduledRuns() picks it up,
 * claims it, dispatches via the right path, and updates status to either
 * 'completed' or 'failed' (with an explanatory error message). It also
 * verifies that runs scheduled in the future are left untouched.
 */

import assert from "node:assert/strict";
import { db } from "../server/db";
import { scheduleRuns, contentPlans, contentPlanItems } from "../shared/schema";
import { eq, inArray, sql } from "drizzle-orm";
import { processScheduledRuns, dispatchClaimedRun } from "../server/scheduler/scheduled-runs";

interface CleanupRecord {
  runIds: string[];
  planItemIds: string[];
  planIds: string[];
}
const cleanup: CleanupRecord = { runIds: [], planItemIds: [], planIds: [] };

async function teardown() {
  if (cleanup.runIds.length > 0) {
    await db.delete(scheduleRuns).where(inArray(scheduleRuns.id, cleanup.runIds));
  }
  if (cleanup.planItemIds.length > 0) {
    await db.delete(contentPlanItems).where(inArray(contentPlanItems.id, cleanup.planItemIds));
  }
  if (cleanup.planIds.length > 0) {
    await db.delete(contentPlans).where(inArray(contentPlans.id, cleanup.planIds));
  }
}

async function createPlanItem(status: string): Promise<string> {
  // Use raw SQL with explicit column lists so we don't depend on Drizzle
  // emitting columns (e.g. tone_override, variants_count) that may not yet
  // exist in the live database when running outside a fresh migration.
  const planRows = await db.execute(sql`
    INSERT INTO content_plans (month, year, status, notes)
    VALUES (1, 2099, 'draft', 'test fixture for scheduled-runs test')
    RETURNING id
  `);
  const planId = (planRows.rows[0] as { id: string }).id;
  cleanup.planIds.push(planId);

  const itemRows = await db.execute(sql`
    INSERT INTO content_plan_items (plan_id, search_phrase, publish_date, status)
    VALUES (${planId}, 'scheduled-runs-test-keyword', NOW(), ${status})
    RETURNING id
  `);
  const itemId = (itemRows.rows[0] as { id: string }).id;
  cleanup.planItemIds.push(itemId);
  return itemId;
}

async function insertScheduled(opts: {
  scheduledFor: Date;
  status: string;
  mode: "single" | "weekly" | "campaign";
  dispatch?: Record<string, unknown>;
}): Promise<string> {
  const [row] = await db.insert(scheduleRuns).values({
    status: opts.status,
    mode: opts.mode,
    scheduledFor: opts.scheduledFor,
    settingsSnapshot: opts.dispatch ? { dispatch: opts.dispatch } : null,
  }).returning({ id: scheduleRuns.id });
  cleanup.runIds.push(row.id);
  return row.id;
}

async function fetchRun(id: string) {
  const [row] = await db.select().from(scheduleRuns).where(eq(scheduleRuns.id, id)).limit(1);
  return row;
}

async function main() {
  console.log("[scheduled-runs-test] starting");

  // ---- Test 1: a run with a past scheduledFor + invalid dispatch context
  // should be picked up and marked failed (graceful failure path).
  const pastId = await insertScheduled({
    scheduledFor: new Date(Date.now() - 60_000),
    status: "scheduled",
    mode: "single",
    // intentionally missing planItemId so dispatch returns ok:false
    dispatch: { mode: "single", planItemId: null },
  });

  // ---- Test 2: a run with a future scheduledFor must be left alone.
  const futureId = await insertScheduled({
    scheduledFor: new Date(Date.now() + 24 * 60 * 60 * 1000),
    status: "scheduled",
    mode: "single",
    dispatch: { mode: "single", planItemId: "should-not-be-touched" },
  });

  // ---- Test 3: an unknown mode should fail with a clear error.
  const unknownModeId = await insertScheduled({
    scheduledFor: new Date(Date.now() - 30_000),
    status: "scheduled",
    mode: "single",
    dispatch: { mode: "mystery-mode" },
  });

  const result = await processScheduledRuns(new Date());
  console.log("[scheduled-runs-test] processScheduledRuns result:", result);

  // Past row should now be 'failed' with errorMessage set, completedAt populated.
  const pastRow = await fetchRun(pastId);
  assert.ok(pastRow, "past row should exist");
  assert.equal(pastRow.status, "failed", "past run should be marked failed (no planItemId)");
  assert.ok(pastRow.errorMessage && pastRow.errorMessage.includes("planItemId"), `errorMessage should mention planItemId, got: ${pastRow.errorMessage}`);
  assert.ok(pastRow.completedAt instanceof Date, "completedAt should be populated on failed run");
  console.log("[scheduled-runs-test] ✓ past run with missing planItemId marked failed");

  // Future row must still be 'scheduled'.
  const futureRow = await fetchRun(futureId);
  assert.ok(futureRow, "future row should exist");
  assert.equal(futureRow.status, "scheduled", "future run should not be touched");
  assert.equal(futureRow.errorMessage, null, "future run should have no errorMessage");
  console.log("[scheduled-runs-test] ✓ future run untouched");

  // Unknown mode should be marked failed with a clear error.
  const unknownRow = await fetchRun(unknownModeId);
  assert.ok(unknownRow, "unknown mode row should exist");
  assert.equal(unknownRow.status, "failed", "unknown mode should be marked failed");
  assert.ok(unknownRow.errorMessage && unknownRow.errorMessage.toLowerCase().includes("ukjent mode"), `errorMessage should mention 'Ukjent mode', got: ${unknownRow.errorMessage}`);
  console.log("[scheduled-runs-test] ✓ unknown mode marked failed with clear error");

  // ---- Test 4: claim semantics — re-running processScheduledRuns should not
  // re-process already-completed/failed rows (status guard works).
  const beforeRerun = await fetchRun(pastId);
  await processScheduledRuns(new Date());
  const afterRerun = await fetchRun(pastId);
  assert.equal(afterRerun?.status, beforeRerun?.status, "second tick should not change failed run status");
  assert.equal(afterRerun?.errorMessage, beforeRerun?.errorMessage, "second tick should not overwrite errorMessage");
  console.log("[scheduled-runs-test] ✓ failed runs are not re-claimed on subsequent ticks");

  // ---- Test 5: positive path — a scheduled `single` run with a real planItemId
  // is claimed and routed into the generator. We assert the *wiring*: the row
  // is claimed (status moves out of 'scheduled'), the dispatcher actually
  // invoked processContentPlanItemById (errorMessage does NOT match the
  // pre-dispatch validation messages), completedAt is set, and the run isn't
  // re-claimed on subsequent ticks. We do not assert success of the underlying
  // generator itself — it depends on AI keys + a fully-migrated DB beyond the
  // scope of this task.
  const realPlanItemId = await createPlanItem("planned");
  const positiveRunId = await insertScheduled({
    scheduledFor: new Date(Date.now() - 1000),
    status: "scheduled",
    mode: "single",
    dispatch: { mode: "single", planItemId: realPlanItemId },
  });

  await processScheduledRuns(new Date());

  const positiveRow = await fetchRun(positiveRunId);
  assert.ok(positiveRow, "positive-path row should exist");
  assert.notEqual(positiveRow.status, "scheduled", "scheduler must move row out of 'scheduled' once dispatched");
  assert.ok(
    positiveRow.status === "completed" || positiveRow.status === "failed",
    `run should reach a terminal status (completed/failed), got ${positiveRow.status}`,
  );
  assert.ok(positiveRow.completedAt instanceof Date, "completedAt should be set on terminal status");
  // Verify the dispatcher did NOT bail out at the pre-dispatch validation —
  // i.e. it actually entered processContentPlanItemById with the planItemId.
  if (positiveRow.status === "failed") {
    assert.ok(
      positiveRow.errorMessage && !positiveRow.errorMessage.includes("Mangler planItemId"),
      `errorMessage should not be the missing-planItemId guard, got: ${positiveRow.errorMessage}`,
    );
    assert.ok(
      positiveRow.errorMessage && !positiveRow.errorMessage.includes("Ukjent mode"),
      `errorMessage should not be the unknown-mode guard, got: ${positiveRow.errorMessage}`,
    );
  }
  console.log("[scheduled-runs-test] ✓ positive-path single dispatch with real planItemId is routed into generator");

  // A second tick must not re-claim the now-terminal positive-path row.
  const beforePositiveRerun = await fetchRun(positiveRunId);
  await processScheduledRuns(new Date());
  const afterPositiveRerun = await fetchRun(positiveRunId);
  assert.equal(afterPositiveRerun?.status, beforePositiveRerun?.status, "second tick must not re-claim positive-path row");
  console.log("[scheduled-runs-test] ✓ positive-path row is not re-claimed");

  // ---- Test 6: dispatchClaimedRun is callable in isolation and returns a
  // structured result (used by the scheduler tick).
  const directResult = await dispatchClaimedRun({
    id: "test-id",
    scheduleId: null,
    status: "dispatching",
    articleId: null,
    keyword: null,
    categoryId: null,
    imageGenerated: false,
    errorMessage: null,
    mode: "single",
    settingsSnapshot: { dispatch: { mode: "single", planItemId: null } },
    costEstimatedNok: null,
    costActualNok: null,
    qualityAvg: null,
    imageQualityAvg: null,
    manualEditsCount: 0,
    suggestionsGenerated: null,
    suggestionsAccepted: null,
    scheduledFor: new Date(),
    startedAt: new Date(),
    completedAt: null,
  });
  assert.equal(directResult.ok, false, "missing planItemId should return ok:false");
  assert.ok(directResult.error && directResult.error.includes("planItemId"));
  console.log("[scheduled-runs-test] ✓ dispatchClaimedRun returns structured failure for missing context");

  console.log("[scheduled-runs-test] ALL TESTS PASSED");
}

main()
  .catch((err) => {
    console.error("[scheduled-runs-test] FAILED:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await teardown().catch((e) => console.error("[scheduled-runs-test] teardown error:", e));
    process.exit(process.exitCode ?? 0);
  });
