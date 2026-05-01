// Task #480 — Tester for `computeFrontHealth` (pure helper brukt av
// network-admin-endepunktet). Validerer regel-matrisen som bestemmer
// helse-status (ok/warn/down) per front basert på aktiv-flagg, antall
// admin-tildelinger og sist-innloggings-vindu.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { computeFrontHealth, FRONT_HEALTH_LOGIN_WINDOW_MS } from "./admin-me";

const NOW = new Date(Date.UTC(2026, 3, 30, 12, 0, 0));

function daysAgo(n: number): Date {
  return new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);
}

test("computeFrontHealth: inaktiv front → down (uavhengig av admin/login)", () => {
  assert.equal(
    computeFrontHealth({ isActive: false, adminCount: 5, lastLoginAt: NOW, now: NOW }),
    "down",
  );
});

test("computeFrontHealth: ingen admin-tildeling → warn", () => {
  assert.equal(
    computeFrontHealth({ isActive: true, adminCount: 0, lastLoginAt: NOW, now: NOW }),
    "warn",
  );
});

test("computeFrontHealth: ingen sist-innlogging → warn", () => {
  assert.equal(
    computeFrontHealth({ isActive: true, adminCount: 1, lastLoginAt: null, now: NOW }),
    "warn",
  );
});

test("computeFrontHealth: innlogging eldre enn 14 dager → warn", () => {
  assert.equal(
    computeFrontHealth({ isActive: true, adminCount: 1, lastLoginAt: daysAgo(15), now: NOW }),
    "warn",
  );
});

test("computeFrontHealth: innlogging akkurat på 14-dagers grensen → ok (inklusiv)", () => {
  const onTheLimit = new Date(NOW.getTime() - FRONT_HEALTH_LOGIN_WINDOW_MS);
  assert.equal(
    computeFrontHealth({ isActive: true, adminCount: 1, lastLoginAt: onTheLimit, now: NOW }),
    "ok",
  );
});

test("computeFrontHealth: innlogging i dag + admin + aktiv → ok", () => {
  assert.equal(
    computeFrontHealth({ isActive: true, adminCount: 3, lastLoginAt: NOW, now: NOW }),
    "ok",
  );
});

test("computeFrontHealth: 13 dager gammel innlogging fortsatt ok", () => {
  assert.equal(
    computeFrontHealth({ isActive: true, adminCount: 2, lastLoginAt: daysAgo(13), now: NOW }),
    "ok",
  );
});

// Task #480 — operative helse-signaler (drift-status / disputer / payment failures).
test("computeFrontHealth: åpne disputer → warn", () => {
  assert.equal(
    computeFrontHealth({
      isActive: true,
      adminCount: 1,
      lastLoginAt: NOW,
      now: NOW,
      openDisputes: 1,
      orders30d: 100,
      paymentFailures30d: 0,
    }),
    "warn",
  );
});

test("computeFrontHealth: payment-failure-rate ≥ 5% → warn", () => {
  assert.equal(
    computeFrontHealth({
      isActive: true,
      adminCount: 1,
      lastLoginAt: NOW,
      now: NOW,
      openDisputes: 0,
      orders30d: 100,
      paymentFailures30d: 5,
    }),
    "warn",
  );
});

test("computeFrontHealth: payment-failure-rate < 5% fortsatt ok", () => {
  assert.equal(
    computeFrontHealth({
      isActive: true,
      adminCount: 1,
      lastLoginAt: NOW,
      now: NOW,
      openDisputes: 0,
      orders30d: 100,
      paymentFailures30d: 4,
    }),
    "ok",
  );
});

test("computeFrontHealth: 0 ordre + 0 failures → ingen feilrate-warn", () => {
  assert.equal(
    computeFrontHealth({
      isActive: true,
      adminCount: 1,
      lastLoginAt: NOW,
      now: NOW,
      openDisputes: 0,
      orders30d: 0,
      paymentFailures30d: 0,
    }),
    "ok",
  );
});

test("computeFrontHealth: down vinner over alle andre signaler", () => {
  assert.equal(
    computeFrontHealth({
      isActive: false,
      adminCount: 5,
      lastLoginAt: NOW,
      now: NOW,
      openDisputes: 99,
      orders30d: 1000,
      paymentFailures30d: 1000,
    }),
    "down",
  );
});
