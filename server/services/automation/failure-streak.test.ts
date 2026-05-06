// Task #680 — Enhetstester for streak-deteksjons-helperne. Pure
// JS-logikk uten DB / fetch — kjører i node:test runner.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  computeFailureStreak,
  readFailureStreakThreshold,
  streakAlreadyAlerted,
  isFailureStreakAlertingPaused,
  DEFAULT_FAILURE_STREAK_THRESHOLD,
  MIN_FAILURE_STREAK_THRESHOLD,
  MAX_FAILURE_STREAK_THRESHOLD,
  type StreakRun,
} from "./failure-streak";

const f = (id: string, details: Record<string, unknown> = {}): StreakRun => ({ id, status: "failed", details });
const c = (id: string): StreakRun => ({ id, status: "completed" });
const s = (id: string): StreakRun => ({ id, status: "skipped" });
const r = (id: string): StreakRun => ({ id, status: "running" });

test("computeFailureStreak: tom liste → 0", () => {
  assert.equal(computeFailureStreak([]), 0);
});

test("computeFailureStreak: bare failures gir full lengde", () => {
  assert.equal(computeFailureStreak([f("1"), f("2"), f("3")]), 3);
});

test("computeFailureStreak: completed bryter streaken", () => {
  assert.equal(computeFailureStreak([f("1"), f("2"), c("3"), f("4")]), 2);
});

test("computeFailureStreak: nyeste er completed → 0", () => {
  assert.equal(computeFailureStreak([c("1"), f("2"), f("3")]), 0);
});

test("computeFailureStreak: skipped/running hopper over uten å bryte", () => {
  assert.equal(computeFailureStreak([f("1"), s("2"), f("3"), r("4"), f("5")]), 3);
});

test("readFailureStreakThreshold: undefined/manglende → default", () => {
  assert.equal(readFailureStreakThreshold(undefined), DEFAULT_FAILURE_STREAK_THRESHOLD);
  assert.equal(readFailureStreakThreshold({}), DEFAULT_FAILURE_STREAK_THRESHOLD);
  assert.equal(readFailureStreakThreshold({ failureStreakThreshold: "abc" as unknown as number }), DEFAULT_FAILURE_STREAK_THRESHOLD);
});

test("readFailureStreakThreshold: klemmer til [MIN, MAX]", () => {
  assert.equal(readFailureStreakThreshold({ failureStreakThreshold: 0 }), MIN_FAILURE_STREAK_THRESHOLD);
  assert.equal(readFailureStreakThreshold({ failureStreakThreshold: 1 }), MIN_FAILURE_STREAK_THRESHOLD);
  assert.equal(readFailureStreakThreshold({ failureStreakThreshold: 5 }), 5);
  assert.equal(readFailureStreakThreshold({ failureStreakThreshold: 999 }), MAX_FAILURE_STREAK_THRESHOLD);
});

test("readFailureStreakThreshold: floor på desimaltall", () => {
  assert.equal(readFailureStreakThreshold({ failureStreakThreshold: 4.7 }), 4);
});

test("streakAlreadyAlerted: tom/manglende settings → false", () => {
  assert.equal(streakAlreadyAlerted(undefined), false);
  assert.equal(streakAlreadyAlerted(null), false);
  assert.equal(streakAlreadyAlerted({}), false);
});

test("streakAlreadyAlerted: flow-flagg activeFailureStreakAlerted=true → true", () => {
  assert.equal(streakAlreadyAlerted({ activeFailureStreakAlerted: true }), true);
});

test("streakAlreadyAlerted: flagg false eller annen verdi → false", () => {
  assert.equal(streakAlreadyAlerted({ activeFailureStreakAlerted: false }), false);
  assert.equal(streakAlreadyAlerted({ activeFailureStreakAlerted: "true" as unknown as boolean }), false);
});

// Task #1313 — Pause-bryter for streak-varsling.
test("isFailureStreakAlertingPaused: tom/manglende settings → false", () => {
  assert.equal(isFailureStreakAlertingPaused(undefined), false);
  assert.equal(isFailureStreakAlertingPaused(null), false);
  assert.equal(isFailureStreakAlertingPaused({}), false);
});

test("isFailureStreakAlertingPaused: failureStreakAlertsPaused=true → true", () => {
  assert.equal(isFailureStreakAlertingPaused({ failureStreakAlertsPaused: true }), true);
});

test("isFailureStreakAlertingPaused: ikke-boolean truthy verdi → false (krever streng true)", () => {
  assert.equal(isFailureStreakAlertingPaused({ failureStreakAlertsPaused: "true" as unknown as boolean }), false);
  assert.equal(isFailureStreakAlertingPaused({ failureStreakAlertsPaused: 1 as unknown as boolean }), false);
  assert.equal(isFailureStreakAlertingPaused({ failureStreakAlertsPaused: false }), false);
});
