// Task #1965 — pure unit-tester for promotion-segment-resolver.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateAudienceRules, appliesToMatches, type CustomerSnapshot } from "./promotion-segment-resolver";

const baseCustomer: CustomerSnapshot = {
  customerId: "cust_1",
  email: "ola@example.test",
  phone: "47900000000",
  totalOrders: 5,
  rfmSegment: "Loyal Customers",
  hasActiveSubscription: true,
  countryCode: "NO",
  tags: ["vip"],
  segmentIds: ["seg_a"],
};

describe("evaluateAudienceRules", () => {
  it("matcher når regelsettet er tomt eller null (bakoverkompat.)", () => {
    assert.equal(evaluateAudienceRules(null, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({}, baseCustomer).match, true);
  });

  it("firstOrderOnly: gjest = match, kunde med ordre = ingen match", () => {
    const r1 = evaluateAudienceRules({ firstOrderOnly: true }, null);
    assert.equal(r1.match, true);
    const r2 = evaluateAudienceRules({ firstOrderOnly: true }, baseCustomer);
    assert.equal(r2.match, false);
    assert.match(r2.reasons[0].reason, /5 tidligere/);
  });

  it("firstOrderOnly: kunde med 0 ordre = match", () => {
    const r = evaluateAudienceRules(
      { firstOrderOnly: true },
      { ...baseCustomer, totalOrders: 0 },
    );
    assert.equal(r.match, true);
  });

  it("rfmTier: matcher liste-medlem", () => {
    assert.equal(
      evaluateAudienceRules({ rfmTier: ["Loyal Customers", "Champions"] }, baseCustomer).match,
      true,
    );
    assert.equal(
      evaluateAudienceRules({ rfmTier: ["Champions"] }, baseCustomer).match,
      false,
    );
  });

  it("hasActiveSubscription: respekterer både true og false", () => {
    assert.equal(evaluateAudienceRules({ hasActiveSubscription: true }, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({ hasActiveSubscription: false }, baseCustomer).match, false);
    assert.equal(
      evaluateAudienceRules({ hasActiveSubscription: false }, { ...baseCustomer, hasActiveSubscription: false }).match,
      true,
    );
  });

  it("geoCountry: case-insensitiv match", () => {
    assert.equal(evaluateAudienceRules({ geoCountry: ["no", "se"] }, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({ geoCountry: ["SE"] }, baseCustomer).match, false);
  });

  it("customerTags: match hvis minst én tag overlapper", () => {
    assert.equal(evaluateAudienceRules({ customerTags: ["vip"] }, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({ customerTags: ["VIP"] }, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({ customerTags: ["other"] }, baseCustomer).match, false);
  });

  it("customerSegmentId: match hvis kunden er medlem", () => {
    assert.equal(evaluateAudienceRules({ customerSegmentId: "seg_a" }, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({ customerSegmentId: "seg_z" }, baseCustomer).match, false);
  });

  it("minOrderCount: håndhever terskelen", () => {
    assert.equal(evaluateAudienceRules({ minOrderCount: 5 }, baseCustomer).match, true);
    assert.equal(evaluateAudienceRules({ minOrderCount: 6 }, baseCustomer).match, false);
  });

  it("kombinerer alle regler med AND — én feil = no-match", () => {
    const r = evaluateAudienceRules(
      { firstOrderOnly: true, hasActiveSubscription: true },
      baseCustomer,
    );
    assert.equal(r.match, false);
    assert.equal(r.reasons.some((x) => x.rule === "firstOrderOnly" && !x.ok), true);
    assert.equal(r.reasons.some((x) => x.rule === "hasActiveSubscription" && x.ok), true);
  });
});

describe("appliesToMatches", () => {
  it("'all' matcher alt", () => {
    assert.equal(appliesToMatches("all", "one_time"), true);
    assert.equal(appliesToMatches("all", "subscription"), true);
    assert.equal(appliesToMatches(undefined, "subscription"), true);
  });

  it("respekterer 'one_time' / 'subscription'", () => {
    assert.equal(appliesToMatches("one_time", "one_time"), true);
    assert.equal(appliesToMatches("one_time", "subscription"), false);
    assert.equal(appliesToMatches("subscription", "subscription"), true);
    assert.equal(appliesToMatches("subscription", "one_time"), false);
  });
});
