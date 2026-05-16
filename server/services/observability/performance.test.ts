// Task #2489 — Validerer pure-logikk i performance-modulen.
// Bekrefter at metric-whitelist er fail-closed og at standard-tersklene
// dekker alle kjente metric-koder.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPerformanceMetric } from "./performance";
import { PERFORMANCE_DEFAULTS, PERFORMANCE_METRICS } from "@shared/schema";

describe("Task #2489 — isPerformanceMetric", () => {
  it("godtar alle kjente metric-koder", () => {
    for (const m of PERFORMANCE_METRICS) {
      assert.equal(isPerformanceMetric(m), true);
    }
  });
  it("avviser ukjente koder (fail-closed)", () => {
    assert.equal(isPerformanceMetric("XYZ"), false);
    assert.equal(isPerformanceMetric(""), false);
    assert.equal(isPerformanceMetric("__proto__"), false);
  });
});

describe("Task #2489 — PERFORMANCE_DEFAULTS dekker hele whitelist-en", () => {
  it("har terskel for hver metric — ingen undefined fall-back", () => {
    for (const m of PERFORMANCE_METRICS) {
      const v = PERFORMANCE_DEFAULTS[m];
      assert.equal(typeof v, "number", `Mangler default for ${m}`);
      assert.ok(v > 0);
    }
  });
});
