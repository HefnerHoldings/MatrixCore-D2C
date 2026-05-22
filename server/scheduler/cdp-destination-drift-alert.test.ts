// Task #3018 — Tester for evalueringen i CDP-destinasjon-drift-watcheren.
//
// Vi dekker:
//   - drop-rate > 10% trigger
//   - success-rate < 80% trigger
//   - p95-latens > 5000 ms trigger
//   - lavt volum (< minTotalEvents) gir IKKE alert (støy-dempning)
//   - alle metrikker innenfor terskel gir ingen breach
//   - aktivt snooze-vindu undertrykker

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  evaluateDestinationDrift,
  evaluateDeliverySilence,
  mergeBreaches,
  isSnoozeActive,
  resolveRecipientsForTenant,
  cdpDestinationAlertRecipientsSchema,
  DEFAULT_MIN_TOTAL_EVENTS,
  SILENT_HOURS_THRESHOLD,
  DELIVERY_RATE_CRITICAL_THRESHOLD,
} from "./cdp-destination-drift-alert";
import type {
  DestinationMetricsSummary,
  DestinationDeliveryHealth,
} from "../services/cdp/activation-telemetry";

function health(overrides: Partial<DestinationDeliveryHealth>): DestinationDeliveryHealth {
  return {
    destinationId: "dest-1",
    destinationName: "Meta CAPI",
    destinationType: "meta_capi",
    tenantId: null,
    windowMinutes: 24 * 60,
    eventsSent: 100,
    eventsDropped: 0,
    eventsFailed: 0,
    eventsTotal: 100,
    deliveryRate: 1,
    lastSuccessAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    hoursSinceLastSuccess: 5 / 60,
    ...overrides,
  };
}

function row(overrides: Partial<DestinationMetricsSummary>): DestinationMetricsSummary {
  return {
    destinationId: "dest-1",
    destinationName: "Meta CAPI (RT)",
    destinationType: "meta_capi",
    windowMinutes: 60,
    eventsSent: 100,
    eventsDropped: 0,
    eventsFailed: 0,
    successRate: 1,
    dropRate: 0,
    p95LatencyMs: 200,
    avgLatencyMs: 150,
    ...overrides,
  };
}

test("alle metrikker grønne → ingen breach", () => {
  const out = evaluateDestinationDrift([row({})]);
  assert.equal(out.length, 0);
});

test("drop-rate over terskel trigger drop_rate-kind", () => {
  const out = evaluateDestinationDrift([
    row({ eventsSent: 80, eventsDropped: 20, dropRate: 0.20, successRate: 0.80 }),
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].kinds.sort(), ["drop_rate"]);
});

test("success-rate under terskel trigger success_rate-kind", () => {
  const out = evaluateDestinationDrift([
    row({ eventsSent: 60, eventsFailed: 40, successRate: 0.60, dropRate: 0 }),
  ]);
  assert.equal(out.length, 1);
  assert.ok(out[0].kinds.includes("success_rate"));
});

test("p95-latens over terskel trigger p95_latency-kind", () => {
  const out = evaluateDestinationDrift([
    row({ p95LatencyMs: 8000 }),
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].kinds, ["p95_latency"]);
});

test("lavt volum (< minTotalEvents) gir IKKE alert", () => {
  const out = evaluateDestinationDrift([
    row({ eventsSent: 1, eventsDropped: 2, dropRate: 0.66, successRate: 0.33 }),
  ]);
  assert.equal(out.length, 0);
});

test("minTotalEvents-grensen er DEFAULT_MIN_TOTAL_EVENTS (20)", () => {
  // Med totalt 20 events og drop-rate 50% skal vi få breach.
  const out = evaluateDestinationDrift([
    row({ eventsSent: 10, eventsDropped: 10, dropRate: 0.5, successRate: 0.5 }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].totalEvents, DEFAULT_MIN_TOTAL_EVENTS);
});

test("flere brudd samles på samme destinasjon", () => {
  const out = evaluateDestinationDrift([
    row({
      eventsSent: 50, eventsDropped: 30, eventsFailed: 20,
      dropRate: 0.30, successRate: 0.50, p95LatencyMs: 9000,
    }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].kinds.length, 3);
});

test("snooze i fremtiden = aktiv", () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  assert.equal(isSnoozeActive({ "dest-1": future }, "dest-1"), true);
});

test("snooze i fortiden = ikke aktiv", () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  assert.equal(isSnoozeActive({ "dest-1": past }, "dest-1"), false);
});

test("snooze for annen destinasjon påvirker ikke", () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  assert.equal(isSnoozeActive({ "dest-2": future }, "dest-1"), false);
});

// Task #3036 — Silence / delivery_rate_critical-evaluator

test("silence: ingen vellykket levering på >6t mens trafikk fortsetter trigger silent", () => {
  const out = evaluateDeliverySilence([
    health({
      eventsSent: 0, eventsFailed: 100, eventsTotal: 100,
      deliveryRate: 0, lastSuccessAt: null, hoursSinceLastSuccess: null,
    }),
  ]);
  assert.equal(out.length, 1);
  assert.ok(out[0].kinds.includes("silent"));
});

test("silence: nylig vellykket levering gir IKKE alert", () => {
  const out = evaluateDeliverySilence([
    health({ hoursSinceLastSuccess: 1 }),
  ]);
  assert.equal(out.length, 0);
});

test("silence: terskelen er SILENT_HOURS_THRESHOLD", () => {
  const out = evaluateDeliverySilence([
    health({ hoursSinceLastSuccess: SILENT_HOURS_THRESHOLD + 0.5, eventsSent: 50, eventsFailed: 50, deliveryRate: 0.5 }),
  ]);
  assert.equal(out.length, 1);
});

test("delivery_rate_critical: < 50% trigger eget kind", () => {
  const out = evaluateDeliverySilence([
    health({ eventsSent: 30, eventsFailed: 70, eventsTotal: 100, deliveryRate: 0.30 }),
  ]);
  assert.equal(out.length, 1);
  assert.ok(out[0].kinds.includes("delivery_rate_critical"));
});

test("delivery_rate_critical: terskel er DELIVERY_RATE_CRITICAL_THRESHOLD", () => {
  // Akkurat på terskel (0.50) skal IKKE trigge (< criticalRate).
  const out = evaluateDeliverySilence([
    health({ eventsSent: 50, eventsFailed: 50, eventsTotal: 100, deliveryRate: DELIVERY_RATE_CRITICAL_THRESHOLD }),
  ]);
  assert.equal(out.length, 0);
});

test("lavt volum (< minTotalEvents) demper silence-alarmen", () => {
  const out = evaluateDeliverySilence([
    health({
      eventsSent: 0, eventsFailed: 5, eventsTotal: 5,
      deliveryRate: 0, lastSuccessAt: null, hoursSinceLastSuccess: null,
    }),
  ]);
  assert.equal(out.length, 0);
});

test("mergeBreaches: samme destinasjon med ulike kinds samles", () => {
  const a = evaluateDestinationDrift([
    row({ eventsSent: 80, eventsDropped: 20, dropRate: 0.20, successRate: 0.80 }),
  ]);
  const b = evaluateDeliverySilence([
    health({ eventsSent: 30, eventsFailed: 70, eventsTotal: 100, deliveryRate: 0.30 }),
  ]);
  const merged = mergeBreaches(a, b);
  assert.equal(merged.length, 1);
  assert.ok(merged[0].kinds.includes("drop_rate"));
  assert.ok(merged[0].kinds.includes("delivery_rate_critical"));
});

// Task #3039 — push-mottakere (e-post + Slack) pr. tenant

test("resolveRecipientsForTenant: tenant arver global e-post + legger på egen", () => {
  const cfg = cdpDestinationAlertrecipientsParse({
    global: { email: ["ops@matrixcore.app"], slackWebhook: null },
    perTenant: {
      "tenant-a": { email: ["a@kunde.no"], slackWebhook: null },
    },
  });
  const r = resolveRecipientsForTenant(cfg, "tenant-a");
  assert.deepEqual(r.email.sort(), ["a@kunde.no", "ops@matrixcore.app"]);
  assert.equal(r.slackWebhook, null);
});

test("resolveRecipientsForTenant: tenant-Slack-webhook overstyrer global", () => {
  const cfg = cdpDestinationAlertrecipientsParse({
    global: { email: [], slackWebhook: "https://hooks.slack.com/services/global" },
    perTenant: {
      "tenant-a": { email: [], slackWebhook: "https://hooks.slack.com/services/a" },
    },
  });
  const r = resolveRecipientsForTenant(cfg, "tenant-a");
  assert.equal(r.slackWebhook, "https://hooks.slack.com/services/a");
});

test("resolveRecipientsForTenant: ukjent tenant faller tilbake til global", () => {
  const cfg = cdpDestinationAlertrecipientsParse({
    global: { email: ["ops@matrixcore.app"], slackWebhook: "https://hooks.slack.com/services/global" },
    perTenant: {},
  });
  const r = resolveRecipientsForTenant(cfg, "tenant-xyz");
  assert.deepEqual(r.email, ["ops@matrixcore.app"]);
  assert.equal(r.slackWebhook, "https://hooks.slack.com/services/global");
});

test("resolveRecipientsForTenant: null tenant gir kun global", () => {
  const cfg = cdpDestinationAlertrecipientsParse({
    global: { email: ["ops@matrixcore.app"], slackWebhook: null },
    perTenant: { "tenant-a": { email: ["a@kunde.no"], slackWebhook: null } },
  });
  const r = resolveRecipientsForTenant(cfg, null);
  assert.deepEqual(r.email, ["ops@matrixcore.app"]);
});

test("resolveRecipientsForTenant: dedupliserer e-post som finnes både globalt og pr. tenant", () => {
  const cfg = cdpDestinationAlertrecipientsParse({
    global: { email: ["ops@matrixcore.app"], slackWebhook: null },
    perTenant: {
      "tenant-a": { email: ["ops@matrixcore.app", "a@kunde.no"], slackWebhook: null },
    },
  });
  const r = resolveRecipientsForTenant(cfg, "tenant-a");
  assert.equal(r.email.length, 2);
});

function cdpDestinationAlertrecipientsParse(raw: unknown) {
  return cdpDestinationAlertRecipientsSchema.parse(raw);
}

test("evaluateDeliverySilence propagerer tenantId til breach", () => {
  const out = evaluateDeliverySilence([
    health({ tenantId: "tenant-a", hoursSinceLastSuccess: 24 }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].tenantId, "tenant-a");
});

test("mergeBreaches: ulike destinasjoner forblir separate", () => {
  const a = evaluateDeliverySilence([
    health({ destinationId: "a", hoursSinceLastSuccess: 24 }),
  ]);
  const b = evaluateDeliverySilence([
    health({ destinationId: "b", eventsSent: 10, eventsFailed: 90, eventsTotal: 100, deliveryRate: 0.10 }),
  ]);
  const merged = mergeBreaches(a, b);
  assert.equal(merged.length, 2);
});
