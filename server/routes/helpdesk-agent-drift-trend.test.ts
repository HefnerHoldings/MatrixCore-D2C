// Task #3067 — Tester for uke-over-uke-varselet i drift-trend-API-et.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeWoWAlert } from "./helpdesk-agent-drift-trend";

function point(daysAgo: number, intent: number) {
  const ts = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
  return {
    generated_at: ts,
    total_cases: 40,
    intent_precision: intent,
    deflection_rate_actual: 0.42,
    deflection_rate_expected: 0.42,
    hallucination_rate: 0.02,
    failed_cases: 0,
  };
}

describe("helpdesk-agent drift-trend WoW-varsel (#3067)", () => {
  it("returnerer ingen varsling når historikken er tom", () => {
    const a = computeWoWAlert([]);
    assert.equal(a.triggered, false);
    assert.equal(a.message, null);
  });

  it("varsler IKKE når intent-presisjon er stabil", () => {
    const pts = [
      point(13, 0.98), point(10, 0.99), point(8, 0.98),
      point(5, 0.98), point(3, 0.99), point(1, 0.97), point(0.1, 0.98),
    ].sort((a, b) => a.generated_at.localeCompare(b.generated_at));
    const a = computeWoWAlert(pts);
    assert.equal(a.triggered, false);
    assert.ok(a.currentWeekAvg !== null && a.previousWeekAvg !== null);
  });

  it("varsler når intent-presisjon faller mer enn 5 pp uke-over-uke", () => {
    const pts = [
      point(13, 1.0), point(10, 1.0), point(8, 1.0),
      point(5, 0.92), point(3, 0.90), point(1, 0.91), point(0.1, 0.90),
    ].sort((a, b) => a.generated_at.localeCompare(b.generated_at));
    const a = computeWoWAlert(pts);
    assert.equal(a.triggered, true);
    assert.ok(a.message && a.message.includes("pp uke-over-uke"));
    assert.ok((a.deltaPp ?? 0) < -0.05);
  });

  it("varsler IKKE når kun én uke har data", () => {
    const pts = [point(3, 0.7), point(1, 0.7)]
      .sort((a, b) => a.generated_at.localeCompare(b.generated_at));
    const a = computeWoWAlert(pts);
    assert.equal(a.triggered, false);
    assert.equal(a.previousWeekAvg, null);
  });
});
