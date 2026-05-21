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
  isSnoozeActive,
  DEFAULT_MIN_TOTAL_EVENTS,
} from "./cdp-destination-drift-alert";
import type { DestinationMetricsSummary } from "../services/cdp/activation-telemetry";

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
