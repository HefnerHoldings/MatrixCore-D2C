import { test } from "node:test";
import { strict as assert } from "node:assert";
import { jobQueue, type JobProgressMeta } from "./job-queue";

function settle(): Promise<void> {
  return new Promise((r) => setImmediate(r));
}

test("job-queue: progress and ETA fields are exposed for running jobs (Task #430)", async () => {
  let registered = false;
  let updateFn: ((pct: number, msg: string, meta?: JobProgressMeta) => void) | null = null;
  let releaseHandler: (() => void) | null = null;

  jobQueue.registerHandler("image-generation", async (_job, updateProgress) => {
    registered = true;
    updateFn = updateProgress;
    return new Promise<void>((resolve) => {
      releaseHandler = () => resolve();
    });
  });

  const job = jobQueue.enqueue("image-generation", "Test bilde-genering", {});
  await settle();
  await settle();

  assert.equal(registered, true, "handler should run");
  assert.equal(job.status, "processing", "job should be processing");

  // Simulate startedAt being 10 s in the past so ETA can be derived from elapsed time.
  job.startedAt = new Date(Date.now() - 10_000);

  // 50 % progress over 10 s elapsed → ETA ≈ 10 s.
  updateFn!(50, "Halvveis", { phaseLabel: "Fase 2 av 4" });
  assert.equal(job.progress, 50);
  assert.equal(job.phaseLabel, "Fase 2 av 4");
  assert.equal(job.progressMessage, "Halvveis");
  assert.ok(job.etaMs !== null && job.etaMs >= 9_000 && job.etaMs <= 11_000,
    `ETA from percent should be ~10 000 ms, got ${job.etaMs}`);

  // x of y items: 4/10 done in 10 s → 6 items × 2.5 s/item ≈ 15 000 ms remaining.
  updateFn!(40, "Synker WooCommerce", {
    itemsDone: 4,
    itemsTotal: 10,
    itemsUnit: "produkter",
  });
  assert.equal(job.itemsDone, 4);
  assert.equal(job.itemsTotal, 10);
  assert.equal(job.itemsUnit, "produkter");
  assert.ok(job.etaMs !== null && job.etaMs >= 14_000 && job.etaMs <= 16_000,
    `ETA from x-of-y should be ~15 000 ms, got ${job.etaMs}`);

  // Clear unit by passing empty string.
  updateFn!(45, "Fortsetter", { itemsUnit: "" });
  assert.equal(job.itemsUnit, null);

  // Bounds-clamping on percent.
  updateFn!(150, "Off-by-one");
  assert.equal(job.progress, 100);
  updateFn!(-20, "Negativ");
  assert.equal(job.progress, 0);

  releaseHandler!();
  await settle();
  await settle();

  assert.equal(job.status, "completed");
  assert.equal(job.progress, 100);
  assert.equal(job.etaMs, 0, "ETA should be cleared to 0 when job completes");
});
