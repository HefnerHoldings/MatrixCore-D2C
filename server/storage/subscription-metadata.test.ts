// Task #1868 — Write-time validering av subscriptions.metadata.
//
// Testene her dekker selve schema-laget (parse + assert) samt at
// route-skjemaet for PUT /api/admin/internal-subscriptions/:id/metadata
// avviser kjente ugyldige varianter — uten å trenge en faktisk DB.
// (Storage-laget kalles av routes/scheduler i prod; helper-funksjonen
// `assertSubscriptionMetadata` kaster ZodError som routes-laget vrir
// til 400.)

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { ZodError } from "zod";
import {
  assertSubscriptionMetadata,
  parseSubscriptionMetadata,
  subscriptionMetadataSchema,
} from "../../shared/schema/subscription-metadata";

test("parseSubscriptionMetadata: tom/null payload tolkes som none-PSP", () => {
  assert.deepEqual(parseSubscriptionMetadata(null), { psp: "none" });
  assert.deepEqual(parseSubscriptionMetadata(undefined), { psp: "none" });
  assert.deepEqual(parseSubscriptionMetadata({}), { psp: "none" });
});

test("parseSubscriptionMetadata: gyldig Vipps med agreementId", () => {
  const result = parseSubscriptionMetadata({ psp: "vipps", agreementId: "agr_abc123" });
  assert.deepEqual(result, { psp: "vipps", agreementId: "agr_abc123" });
});

test("parseSubscriptionMetadata: Vipps uten agreementId returnerer null", () => {
  assert.equal(parseSubscriptionMetadata({ psp: "vipps" }), null);
  assert.equal(parseSubscriptionMetadata({ psp: "vipps", agreementId: "" }), null);
});

test("parseSubscriptionMetadata: Stripe krever både customerId og subscriptionId", () => {
  assert.equal(parseSubscriptionMetadata({ psp: "stripe", customerId: "c_1" }), null);
  assert.equal(parseSubscriptionMetadata({ psp: "stripe", subscriptionId: "s_1" }), null);
  const ok = parseSubscriptionMetadata({ psp: "stripe", customerId: "c_1", subscriptionId: "s_1" });
  assert.deepEqual(ok, { psp: "stripe", customerId: "c_1", subscriptionId: "s_1" });
});

test("parseSubscriptionMetadata: ukjent psp avvises", () => {
  assert.equal(parseSubscriptionMetadata({ psp: "paypal", token: "x" }), null);
});

test("assertSubscriptionMetadata: kaster ZodError ved Vipps uten agreementId", () => {
  assert.throws(() => assertSubscriptionMetadata({ psp: "vipps" }), ZodError);
  assert.throws(() => assertSubscriptionMetadata({ psp: "vipps", agreementId: "" }), ZodError);
});

test("assertSubscriptionMetadata: kaster ZodError ved manglende psp-diskriminator", () => {
  assert.throws(() => assertSubscriptionMetadata({ agreementId: "x" }), ZodError);
  assert.throws(() => assertSubscriptionMetadata({}), ZodError);
});

test("assertSubscriptionMetadata: aksepterer none-payload", () => {
  assert.deepEqual(assertSubscriptionMetadata({ psp: "none" }), { psp: "none" });
});

test("subscriptionMetadataSchema.safeParse: brukes av PUT-metadata-route og gir issues", () => {
  const r = subscriptionMetadataSchema.safeParse({ psp: "vipps" });
  assert.equal(r.success, false);
  if (!r.success) {
    // Skal inneholde minst én issue om manglende agreementId.
    const hasAgreementIssue = r.error.issues.some((i) =>
      i.path.includes("agreementId") || JSON.stringify(i).includes("agreementId"),
    );
    assert.ok(hasAgreementIssue, "Expected an issue mentioning agreementId");
  }
});

test("subscriptionMetadataSchema.safeParse: aksepterer gyldig Klarna", () => {
  const r = subscriptionMetadataSchema.safeParse({ psp: "klarna", recurringToken: "tok_1" });
  assert.equal(r.success, true);
});
