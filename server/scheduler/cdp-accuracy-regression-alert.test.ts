// Task #2359 — Tester for terskel-evalueringen i regresjons-alerten.
// Vi dekker:
//   - lower-is-better-modeller (Brier/MAPE) trigger på STIGENDE metrikk
//   - higher-is-better-modeller (treffrate) trigger på FALLENDE metrikk
//   - en forbedring (motsatt retning) blir IKKE klassifisert som regresjon
//   - for lite samples i siste eval undertrykker varsel
//   - baseline-vinduet ekskluderer punkter eldre enn baselineDays

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  evaluateAccuracyRegression,
  DEFAULT_REGRESSION_THRESHOLDS,
  type AccuracyHistoryPoint,
  type RegressionThresholds,
} from "./cdp-accuracy-regression-alert";

const NOW = new Date("2026-05-15T00:00:00Z");
const DAY = 86_400_000;

function pt(daysAgo: number, metricBp: number, sampleSize = 200): AccuracyHistoryPoint {
  return {
    evaluatedAt: new Date(+NOW - daysAgo * DAY).toISOString(),
    metricBp,
    sampleSize,
  };
}

const THRESHOLDS: RegressionThresholds = {
  ...DEFAULT_REGRESSION_THRESHOLDS,
  regressionPct: 0.25,
  baselineDays: 30,
  minSamples: 50,
};

test("lower-is-better (churn): Brier som stiger 30% mot baseline trigger varsel", () => {
  const history = {
    churn: [
      pt(20, 1000),
      pt(15, 1000),
      pt(10, 1000),
      pt(5, 1000),
      pt(0, 1400, 200), // 40% høyere enn baseline-snitt 1000
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].model, "churn");
  assert.equal(out[0].lowerIsBetter, true);
  assert.ok(out[0].regressionPct > 0.25);
  assert.equal(out[0].baselineMetricBp, 1000);
  assert.equal(out[0].latestMetricBp, 1400);
});

test("lower-is-better (clv): MAPE som SYNKER skal IKKE varsle (forbedring)", () => {
  const history = {
    clv: [
      pt(20, 2000),
      pt(15, 2000),
      pt(10, 2000),
      pt(5, 2000),
      pt(0, 1000), // halvert MAPE = forbedring
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 0);
});

test("higher-is-better (best_channel): treffrate som FALLER 30% trigger varsel", () => {
  const history = {
    best_channel: [
      pt(20, 5000),
      pt(15, 5000),
      pt(10, 5000),
      pt(5, 5000),
      pt(0, 3000), // -40% mot baseline 5000
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].model, "best_channel");
  assert.equal(out[0].lowerIsBetter, false);
  assert.ok(out[0].regressionPct > 0.25);
});

test("higher-is-better: treffrate som STIGER skal IKKE varsle (forbedring)", () => {
  const history = {
    best_send_time: [
      pt(20, 4000),
      pt(15, 4000),
      pt(10, 4000),
      pt(5, 4000),
      pt(0, 6000), // +50% = forbedring
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 0);
});

test("for lite samples i siste eval undertrykker varsel", () => {
  const history = {
    churn: [
      pt(20, 1000, 200),
      pt(10, 1000, 200),
      pt(0, 2000, 5), // høy regresjon men n=5 < minSamples=50
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 0);
});

test("baseline-vinduet ekskluderer punkter eldre enn baselineDays", () => {
  // Eldre punkt på 100 (godt) er > 30 d gammelt, så det skal ikke trekke
  // baseline-snittet ned. Bare punktet på 1000 fra dag -10 gjelder.
  const history = {
    churn: [
      pt(60, 100), // utenfor baseline-vinduet
      pt(10, 1000),
      pt(0, 1400, 200), // +40% mot baseline 1000 — varsel
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].baselineSampleCount, 1);
  assert.equal(out[0].baselineMetricBp, 1000);
});

test("akkurat på terskel skal IKKE varsle (strikt > )", () => {
  const history = {
    churn: [
      pt(10, 1000),
      pt(0, 1250, 200), // nøyaktig +25%
    ],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 0);
});

test("ingen baseline-punkter (kun ett punkt) skal IKKE varsle", () => {
  const history = {
    churn: [pt(0, 9999, 200)],
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 0);
});

test("flere modeller evalueres uavhengig — én regresjon, én forbedring", () => {
  const history = {
    churn: [pt(10, 1000), pt(0, 1500, 200)], // +50% lower-is-better → varsel
    best_channel: [pt(10, 5000), pt(0, 6000, 200)], // +20% higher-is-better → forbedring
  };
  const out = evaluateAccuracyRegression(history, THRESHOLDS, null, NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].model, "churn");
});
