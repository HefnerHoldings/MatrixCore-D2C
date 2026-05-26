// Task #3169 — Vitest unit tests for ruleBasedOffer in cancellation-save-agent.
// Ingen DB-avhengighet — rene logikk-tester.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ruleBasedOffer } from "./cancellation-save-agent";

describe("ruleBasedOffer", () => {
  test("lav planverdi + lav LTV → no_action", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-1",
      reason: "price",
      planValueOre: 5000,
      ltvOre: 10000,
    });
    assert.equal(result.offer, "no_action");
    assert.equal(result.requiresApproval, false);
  });

  test("gjentatt kansellering (>= 2) → no_action", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-2",
      reason: "price",
      planValueOre: 50000,
      ltvOre: 200000,
      previousCancellations: 3,
    });
    assert.equal(result.offer, "no_action");
  });

  test("årsak: price → discount_20pct_3months + godkjenning", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-3",
      reason: "price",
      planValueOre: 50000,
      ltvOre: 200000,
    });
    assert.equal(result.offer, "discount_20pct_3months");
    assert.equal(result.channel, "email");
    assert.equal(result.requiresApproval, true);
  });

  test("årsak: not_using + abonnementsalder > 6 mnd → pause", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-4",
      reason: "not_using",
      planValueOre: 50000,
      ltvOre: 200000,
      subscriptionAgeMonths: 10,
    });
    assert.equal(result.offer, "pause");
    assert.equal(result.requiresApproval, false);
  });

  test("årsak: not_using + abonnementsalder <= 6 mnd → support_call", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-5",
      reason: "not_using",
      planValueOre: 50000,
      ltvOre: 200000,
      subscriptionAgeMonths: 3,
    });
    assert.equal(result.offer, "support_call");
  });

  test("årsak: missing_feature → feature_demo", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-6",
      reason: "missing_feature",
      planValueOre: 50000,
      ltvOre: 200000,
    });
    assert.equal(result.offer, "feature_demo");
    assert.equal(result.channel, "email");
  });

  test("årsak: not_a_fit + lav LTV → no_action", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-7",
      reason: "not_a_fit",
      planValueOre: 50000,
      ltvOre: 50000,
    });
    assert.equal(result.offer, "no_action");
  });

  test("årsak: not_a_fit + høy LTV → support_call + godkjenning", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-8",
      reason: "not_a_fit",
      planValueOre: 50000,
      ltvOre: 150000,
    });
    assert.equal(result.offer, "support_call");
    assert.equal(result.requiresApproval, true);
  });

  test("årsak: support_experience + høy churn → SMS", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-9",
      reason: "support_experience",
      planValueOre: 50000,
      ltvOre: 200000,
      churnProbability: 85,
    });
    assert.equal(result.offer, "support_call");
    assert.equal(result.channel, "sms");
    assert.equal(result.requiresApproval, true);
  });

  test("årsak: support_experience + lav churn → email", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-10",
      reason: "support_experience",
      planValueOre: 50000,
      ltvOre: 200000,
      churnProbability: 40,
    });
    assert.equal(result.offer, "support_call");
    assert.equal(result.channel, "email");
  });

  test("årsak: found_alternative + høy planverdi → discount", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-11",
      reason: "found_alternative",
      planValueOre: 80000,
      ltvOre: 200000,
    });
    assert.equal(result.offer, "discount_20pct_3months");
    assert.equal(result.requiresApproval, true);
  });

  test("årsak: found_alternative + lav planverdi → no_action", () => {
    const result = ruleBasedOffer({
      subscriptionId: "sub-12",
      reason: "found_alternative",
      planValueOre: 30000,
      ltvOre: 200000,
    });
    assert.equal(result.offer, "no_action");
  });
});
