// Task #1280 — Unit-tester for terskel-konfigen (ren validering uten DB).
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_INSIGHT_THRESHOLDS,
  validateThresholdsPartial,
} from "../insights-thresholds";

describe("validateThresholdsPartial", () => {
  it("aksepterer en tom partial", () => {
    assert.deepEqual(validateThresholdsPartial({}), {});
  });

  it("plukker bare ut kjente nøkler og caster til number", () => {
    const out = validateThresholdsPartial({
      roasDropMinRatio: "0.4",
      ukjent: 1,
      contentGapDaysSinceLastPublish: 7,
    } as unknown as Record<string, unknown>);
    assert.deepEqual(out, { roasDropMinRatio: 0.4, contentGapDaysSinceLastPublish: 7 });
  });

  it("kaster på ratio over 1", () => {
    assert.throws(() => validateThresholdsPartial({ roasDropMinRatio: 1.5 }));
  });

  it("kaster på negativ verdi", () => {
    assert.throws(() => validateThresholdsPartial({ minActionableScore: -1 }));
  });

  it("aksepterer gyldige bytter for alle felter", () => {
    const out = validateThresholdsPartial({
      minActionableScore: 50,
      roasDropMinRatio: 0.1,
      conversionDropMinRatio: 0.5,
      conversionMinVisitorsPerWeek: 30,
      trackingFailureSuccessRate: 0.95,
      trackingFailureMinEvents: 50,
      contentGapDaysSinceLastPublish: 7,
    });
    assert.equal(Object.keys(out).length, 7);
  });
});

describe("DEFAULT_INSIGHT_THRESHOLDS", () => {
  it("matcher historisk hardkodede verdier (bakoverkompatibilitet)", () => {
    // Fanger utilsiktet drift mot tidligere produksjons-defaults.
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.minActionableScore, 30);
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.roasDropMinRatio, 0.25);
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.conversionDropMinRatio, 0.2);
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.conversionMinVisitorsPerWeek, 100);
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.trackingFailureSuccessRate, 0.9);
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.trackingFailureMinEvents, 20);
    assert.equal(DEFAULT_INSIGHT_THRESHOLDS.contentGapDaysSinceLastPublish, 14);
  });
});
