// Task #3034 — contract + helpers for fraud-gate på konverterings-relay.
//
// DB-avhengig logikk testes indirekte via integration-flow. Denne suiten
// validerer kontrakts-endringene og adapter-mappingene som ikke krever DB.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOMER_EVENT_NAMES,
  customerEventSchema,
  requiredConsentForEvent,
} from "../../../../shared/contracts/cdp-activation";

describe("Task #3034 — cdp-activation contract", () => {
  it("inkluderer purchase_excluded og lead i event-navn-listen", () => {
    assert.ok((CUSTOMER_EVENT_NAMES as readonly string[]).includes("purchase_excluded"));
    assert.ok((CUSTOMER_EVENT_NAMES as readonly string[]).includes("lead"));
  });

  it("purchase_excluded krever INGEN consent (negativt signal må alltid kunne sendes)", () => {
    assert.deepEqual(requiredConsentForEvent("purchase_excluded"), []);
  });

  it("lead krever kun tracking-consent", () => {
    assert.deepEqual(requiredConsentForEvent("lead"), ["tracking"]);
  });

  it("purchase krever fortsatt marketing-consent (uendret)", () => {
    assert.deepEqual(requiredConsentForEvent("purchase"), ["marketing"]);
  });

  const baseEvent = {
    tenantId: null, frontId: null, customerId: null, profileId: null,
    anonymousId: null, identityKey: null,
    occurredAt: new Date().toISOString(),
  };

  it("aksepterer purchase_excluded i customerEventSchema", () => {
    const parsed = customerEventSchema.safeParse({
      ...baseEvent,
      eventId: "evt_test:excluded",
      eventName: "purchase_excluded",
      payload: { orderId: "ord_1", reason: "chargeback" },
      consent: { marketing: false, tracking: false, personalization: false },
    });
    assert.equal(parsed.success, true);
  });

  it("aksepterer lead i customerEventSchema", () => {
    const parsed = customerEventSchema.safeParse({
      ...baseEvent,
      eventId: "lead:ord_2",
      eventName: "lead",
      payload: { orderId: "ord_2", leadSource: "invoice_holdback" },
      consent: { marketing: false, tracking: true, personalization: false },
    });
    assert.equal(parsed.success, true);
  });
});

describe("Task #3034 — adapter trackExclude er definert", () => {
  it("Meta CAPI eksporterer trackExclude", async () => {
    const { metaCapiAdapter } = await import("../destinations/meta-capi");
    assert.equal(typeof metaCapiAdapter.trackExclude, "function");
  });

  it("TikTok Events eksporterer trackExclude", async () => {
    const { tiktokEventsAdapter } = await import("../destinations/tiktok-events");
    assert.equal(typeof tiktokEventsAdapter.trackExclude, "function");
  });

  it("Google Enhanced eksporterer trackExclude", async () => {
    const { googleEnhancedAdapter } = await import("../destinations/google-enhanced");
    assert.equal(typeof googleEnhancedAdapter.trackExclude, "function");
  });

  it("Klaviyo Events eksporterer trackExclude", async () => {
    const { klaviyoEventsAdapter } = await import("../destinations/klaviyo-events");
    assert.equal(typeof klaviyoEventsAdapter.trackExclude, "function");
  });
});
