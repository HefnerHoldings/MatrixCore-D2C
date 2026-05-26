// Task #3169 — Vitest unit tests for ruleBasedClassify in dunning-agent.
// Ingen DB-avhengighet — rene logikk-tester.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ruleBasedClassify } from "./dunning-agent";

describe("ruleBasedClassify", () => {
  test("hard decline + lav LTV → no_action", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-1",
      declineType: "hard",
      ltvOre: 40000,
    });
    assert.equal(result.action, "no_action");
    assert.equal(result.riskLevel, "low");
    assert.equal(result.requiresApproval, false);
  });

  test("hard decline + høy LTV → personal_email + godkjenning", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-2",
      declineType: "hard",
      ltvOre: 500000,
    });
    assert.equal(result.action, "personal_email");
    assert.equal(result.riskLevel, "high");
    assert.equal(result.requiresApproval, true);
  });

  test("lav planverdi + lav helse → no_action", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-3",
      declineType: "soft",
      planValueOre: 10000,
      paymentHealthScore: 30,
    });
    assert.equal(result.action, "no_action");
    assert.equal(result.riskLevel, "low");
  });

  test("høy LTV + åpen support-ticket → grace_period + godkjenning", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-4",
      declineType: "soft",
      ltvOre: 300000,
      hasOpenSupportTicket: true,
      paymentHealthScore: 50,
    });
    assert.equal(result.action, "grace_period");
    assert.equal(result.riskLevel, "high");
    assert.equal(result.requiresApproval, true);
  });

  test("god helse (>= 70) → standard_retry_sms", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-5",
      declineType: "soft",
      paymentHealthScore: 80,
    });
    assert.equal(result.action, "standard_retry_sms");
    assert.equal(result.riskLevel, "low");
    assert.equal(result.requiresApproval, false);
  });

  test("middels helse + høy planverdi → payment_link", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-6",
      declineType: "soft",
      paymentHealthScore: 50,
      planValueOre: 60000,
    });
    assert.equal(result.action, "payment_link");
    assert.equal(result.riskLevel, "medium");
    assert.equal(result.requiresApproval, false);
  });

  test("default case (middels helse + lav planverdi) → standard_retry_sms", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-7",
      declineType: "soft",
      paymentHealthScore: 50,
      planValueOre: 30000,
    });
    assert.equal(result.action, "standard_retry_sms");
    assert.equal(result.riskLevel, "medium");
  });

  test("ingen input → fallback til defaults (standard_retry_sms)", () => {
    const result = ruleBasedClassify({
      subscriptionId: "sub-8",
    });
    assert.equal(result.action, "standard_retry_sms");
  });
});
