// Task #3118 — Tester for push-provider-feilrate-watcheren.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  evaluatePushProviderBreaches,
  buildPushAlertCopy,
  FAILURE_RATE_THRESHOLD,
  ABSOLUTE_FAILURES_THRESHOLD,
  MIN_ATTEMPTS,
  type PushProviderFailureRow,
} from "./push-provider-failure-alert";

function row(overrides: Partial<PushProviderFailureRow> = {}): PushProviderFailureRow {
  return {
    tenantId: "tenant-1",
    provider: "apns",
    attempts: 100,
    failed: 0,
    topErrorCode: null,
    topErrorCount: 0,
    ...overrides,
  };
}

test("ingen feil → ingen brudd", () => {
  const out = evaluatePushProviderBreaches([row({ failed: 0 })]);
  assert.equal(out.length, 0);
});

test("få forsøk (under MIN_ATTEMPTS) gir ikke alert selv ved 100% feil", () => {
  const out = evaluatePushProviderBreaches([
    row({ attempts: MIN_ATTEMPTS - 1, failed: MIN_ATTEMPTS - 1 }),
  ]);
  assert.equal(out.length, 0);
});

test("feil-rate over terskel (25%) trigger failure_rate-grunn", () => {
  const out = evaluatePushProviderBreaches([
    row({ attempts: 20, failed: 6 }), // 30%
  ]);
  assert.equal(out.length, 1);
  assert.ok(out[0].reasons.includes("failure_rate"));
  assert.equal(out[0].failureRate, 0.3);
});

test("feil-rate på terskel-grensen (25%) trigger IKKE (strengt > )", () => {
  const out = evaluatePushProviderBreaches([
    row({ attempts: 20, failed: 5 }), // 25% nøyaktig
  ]);
  assert.equal(out.length, 0);
});

test("absolutte feil ≥ 10 trigger absolute_failures-grunn selv ved lav rate", () => {
  const out = evaluatePushProviderBreaches([
    row({ attempts: 200, failed: 10 }), // 5% rate
  ]);
  assert.equal(out.length, 1);
  assert.ok(out[0].reasons.includes("absolute_failures"));
  assert.ok(!out[0].reasons.includes("failure_rate"));
});

test("både rate og absolutt → begge grunner", () => {
  const out = evaluatePushProviderBreaches([
    row({ attempts: 30, failed: 15 }), // 50% og ≥10
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].reasons.sort(), ["absolute_failures", "failure_rate"]);
});

test("kun rader som overstiger terskel returneres", () => {
  const out = evaluatePushProviderBreaches([
    row({ tenantId: "t1", attempts: 100, failed: 1 }), // ok
    row({ tenantId: "t2", attempts: 100, failed: 50 }), // brudd
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].tenantId, "t2");
});

test("buildPushAlertCopy: warning-severity ved moderat feilrate", () => {
  const breach = evaluatePushProviderBreaches([
    row({ attempts: 20, failed: 6 }),
  ])[0];
  const { title, message, severity } = buildPushAlertCopy(breach);
  assert.equal(severity, "warning");
  assert.match(title, /APNS/);
  assert.match(message, /30 min/);
  assert.match(message, /6 feilede/);
});

test("buildPushAlertCopy: critical-severity ved ≥75% feilrate", () => {
  const breach = evaluatePushProviderBreaches([
    row({ provider: "fcm", attempts: 20, failed: 18 }),
  ])[0];
  const { severity, title } = buildPushAlertCopy(breach);
  assert.equal(severity, "critical");
  assert.match(title, /FCM/);
});

test("buildPushAlertCopy: critical-severity ved ≥25 absolutte feil", () => {
  const breach = evaluatePushProviderBreaches([
    row({ provider: "web_push", attempts: 200, failed: 30 }),
  ])[0];
  const { severity } = buildPushAlertCopy(breach);
  assert.equal(severity, "critical");
});

test("buildPushAlertCopy nevner topp-feilkode når den finnes", () => {
  const breach = evaluatePushProviderBreaches([
    row({ attempts: 20, failed: 10, topErrorCode: "apns_403", topErrorCount: 9 }),
  ])[0];
  const { message } = buildPushAlertCopy(breach);
  assert.match(message, /apns_403/);
  assert.match(message, /9 av 10/);
});

test("FAILURE_RATE_THRESHOLD og ABSOLUTE_FAILURES_THRESHOLD matcher task-spec", () => {
  assert.equal(FAILURE_RATE_THRESHOLD, 0.25);
  assert.equal(ABSOLUTE_FAILURES_THRESHOLD, 10);
});
