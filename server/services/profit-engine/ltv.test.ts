// Task #2374 — Pure-helper-tester for LTV-segmentering (Fase 3).
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { aggregateCohort, classifyOrderSegment } from "./ltv";

test("classifyOrderSegment: subscription cycle1", () => {
  assert.equal(
    classifyOrderSegment({ isB2b: false, isSubscription: true, cycleNumber: 1, hasRecentActivity: true }),
    "subscription-cycle1",
  );
});

test("classifyOrderSegment: subscription cycle3+", () => {
  assert.equal(
    classifyOrderSegment({ isB2b: false, isSubscription: true, cycleNumber: 4, hasRecentActivity: true }),
    "subscription-cycle3plus",
  );
});

test("classifyOrderSegment: B2B vip vs standard", () => {
  assert.equal(
    classifyOrderSegment({ isB2b: true, isSubscription: false, cycleNumber: null, hasRecentActivity: true }),
    "b2b-vip",
  );
  assert.equal(
    classifyOrderSegment({ isB2b: true, isSubscription: false, cycleNumber: null, hasRecentActivity: false }),
    "b2b-standard",
  );
});

test("classifyOrderSegment: B2C active vs churned", () => {
  assert.equal(
    classifyOrderSegment({ isB2b: false, isSubscription: false, cycleNumber: null, hasRecentActivity: true }),
    "b2c-active",
  );
  assert.equal(
    classifyOrderSegment({ isB2b: false, isSubscription: false, cycleNumber: null, hasRecentActivity: false }),
    "b2c-churned",
  );
});

test("aggregateCohort: tom liste ⇒ ingen segmenter", () => {
  const aggs = aggregateCohort([]);
  assert.equal(aggs.length, 0);
});

test("aggregateCohort: konfidens øker med kohort-størrelse", () => {
  const small = Array.from({ length: 5 }, (_, i) => ({
    customerKey: `c${i}`,
    segmentKey: "b2c-active",
    orderValueOre: 10000,
    monthsSinceFirst: 1,
    isActive: true,
  }));
  const big = Array.from({ length: 250 }, (_, i) => ({
    customerKey: `c${i % 200}`,
    segmentKey: "b2c-active",
    orderValueOre: 10000,
    monthsSinceFirst: 2,
    isActive: i % 2 === 0,
  }));
  const aSmall = aggregateCohort(small);
  const aBig = aggregateCohort(big);
  assert.ok(aBig[0].confidence > aSmall[0].confidence);
  assert.equal(aBig[0].confidence, 1);
});

test("aggregateCohort: avgOrdersPerLifetime = ordrer / unique customers", () => {
  const rows = [
    { customerKey: "a", segmentKey: "b2c-active", orderValueOre: 1000, monthsSinceFirst: 1, isActive: true },
    { customerKey: "a", segmentKey: "b2c-active", orderValueOre: 1000, monthsSinceFirst: 2, isActive: true },
    { customerKey: "b", segmentKey: "b2c-active", orderValueOre: 1000, monthsSinceFirst: 1, isActive: true },
  ];
  const aggs = aggregateCohort(rows);
  assert.equal(aggs.length, 1);
  assert.equal(aggs[0].cohortSize, 2);
  assert.ok(Math.abs(aggs[0].avgOrdersPerLifetime - 1.5) < 0.001);
});

test("aggregateCohort: churn-rate basert på isActive-flag", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    customerKey: `c${i}`,
    segmentKey: "b2c-churned",
    orderValueOre: 5000,
    monthsSinceFirst: 6,
    isActive: i < 3,
  }));
  const aggs = aggregateCohort(rows);
  assert.equal(aggs[0].cohortSize, 10);
  assert.ok(Math.abs(aggs[0].churnRate - 0.7) < 0.001);
});

test("summarizePricingRules: mustBlock når severity=block er violated", async () => {
  const { summarizePricingRules } = await import("./index");
  const result = summarizePricingRules([
    { rule: { id: "r1", severity: "block" } as any, violated: true, reason: "for lav" },
    { rule: { id: "r2", severity: "warn" } as any, violated: true, reason: "advarsel" },
  ]);
  assert.equal(result.mustBlock, true);
  assert.equal(result.hasWarn, true);
  assert.equal(result.blockReasons.length, 1);
  assert.equal(result.warnReasons.length, 1);
});

test("summarizePricingRules: ingen mustBlock når kun warn", async () => {
  const { summarizePricingRules } = await import("./index");
  const result = summarizePricingRules([
    { rule: { id: "r1", severity: "warn" } as any, violated: true, reason: "advarsel" },
  ]);
  assert.equal(result.mustBlock, false);
  assert.equal(result.hasWarn, true);
});

test("summarizePricingRules: ikke-violated regler teller ikke", async () => {
  const { summarizePricingRules } = await import("./index");
  const result = summarizePricingRules([
    { rule: { id: "r1", severity: "block" } as any, violated: false, reason: "ok" },
  ]);
  assert.equal(result.mustBlock, false);
  assert.equal(result.hasWarn, false);
  assert.equal(result.blockReasons.length, 0);
});
