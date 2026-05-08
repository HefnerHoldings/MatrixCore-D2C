// Task #1758 — Composite-vekter normalisert (anomaly:0, total=1.0) +
// gateStatusForScore respekterer terskel-overrides.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_WEIGHTS, computeComposite } from "../behavior-engine/composite";
import { gateStatusForScore } from "../tracking-dispatcher";

describe("Task #1758 — composite-vekter", () => {
  it("summerer til 1.0 (innen flytetall-toleranse)", () => {
    const sum =
      DEFAULT_WEIGHTS.rules +
      DEFAULT_WEIGHTS.supervised +
      DEFAULT_WEIGHTS.anomaly +
      DEFAULT_WEIGHTS.signatures;
    assert.ok(Math.abs(sum - 1) < 1e-9, `sum=${sum}`);
  });

  it("anomaly-vekten er 0 (laget er ikke implementert)", () => {
    assert.equal(DEFAULT_WEIGHTS.anomaly, 0);
  });

  it("score 100/100/100 → 100", () => {
    const { score } = computeComposite({
      rulesScore: 100,
      supervisedScore: 100,
      signaturesScore: 100,
    });
    assert.equal(score, 100);
  });

  it("score 0/0/0 → 0", () => {
    const { score } = computeComposite({
      rulesScore: 0,
      supervisedScore: 0,
      signaturesScore: 0,
    });
    assert.equal(score, 0);
  });
});

describe("Task #1758 — gateStatusForScore", () => {
  const t = { gateApprovedMax: 60, gatePendingReviewMax: 90 };
  it("score ≤ 60 → approved", () => {
    assert.equal(gateStatusForScore(0, t), "approved");
    assert.equal(gateStatusForScore(60, t), "approved");
  });
  it("61–90 → pending_review", () => {
    assert.equal(gateStatusForScore(61, t), "pending_review");
    assert.equal(gateStatusForScore(90, t), "pending_review");
  });
  it("> 90 → rejected", () => {
    assert.equal(gateStatusForScore(91, t), "rejected");
    assert.equal(gateStatusForScore(100, t), "rejected");
  });
  it("respekterer override-terskler", () => {
    assert.equal(
      gateStatusForScore(50, { gateApprovedMax: 40, gatePendingReviewMax: 80 }),
      "pending_review",
    );
    assert.equal(
      gateStatusForScore(85, { gateApprovedMax: 40, gatePendingReviewMax: 80 }),
      "rejected",
    );
  });
});
