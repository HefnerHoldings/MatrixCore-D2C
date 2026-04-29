// Task #384 — Regresjonstester for paginering- og filter-helperne brukt
// av admin-listen over interne abonnementer. Vi tester de rene
// helperne (`buildNextWindowRange`, `normalizeAdminListParams`) som
// dekker det vanskeligste i kontrakten — vinduberegning og
// param-validering — uten å trenge en faktisk database.
//
// Kjøres som del av `test`-validering (se scripts/run-tests.sh).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  buildNextWindowRange,
  normalizeAdminListParams,
  type NextWindow,
} from "./subscriptions";

// ---------------------------------------------------------------------------
// buildNextWindowRange — fornyings-vindu
// ---------------------------------------------------------------------------

const NOW = new Date(Date.UTC(2026, 3, 15, 12, 30, 0)); // 15. april 2026 12:30 UTC
const startOfTodayIso = "2026-04-15T00:00:00.000Z";
const startOfTomorrowIso = "2026-04-16T00:00:00.000Z";

test("nextWindow=today: dekker hele dagen, eksklusiv slutt = i morgen 00:00", () => {
  const range = buildNextWindowRange("today", NOW);
  assert.ok(range);
  assert.equal(range!.start!.toISOString(), startOfTodayIso);
  assert.equal(range!.end!.toISOString(), startOfTomorrowIso);
});

test("nextWindow=next7: dag 0..7 — slutt er åtte dager fram (eksklusiv)", () => {
  const range = buildNextWindowRange("next7", NOW);
  assert.ok(range);
  assert.equal(range!.start!.toISOString(), startOfTodayIso);
  assert.equal(range!.end!.toISOString(), "2026-04-23T00:00:00.000Z");
});

test("nextWindow=next30: dag 0..30 — slutt er 31 dager fram (eksklusiv)", () => {
  const range = buildNextWindowRange("next30", NOW);
  assert.ok(range);
  assert.equal(range!.start!.toISOString(), startOfTodayIso);
  assert.equal(range!.end!.toISOString(), "2026-05-16T00:00:00.000Z");
});

test("nextWindow=overdue: ingen nedre grense, slutt er starten på i dag", () => {
  const range = buildNextWindowRange("overdue", NOW);
  assert.ok(range);
  assert.equal(range!.start, null);
  assert.equal(range!.end!.toISOString(), startOfTodayIso);
});

test("nextWindow=null/undefined returnerer null (ikke noe filter brukt)", () => {
  assert.equal(buildNextWindowRange(null, NOW), null);
  assert.equal(buildNextWindowRange(undefined, NOW), null);
  // Ukjente strenger godtas ikke heller — TS forhindrer normalt, men
  // sjekk runtime-fall-through eksplisitt.
  assert.equal(buildNextWindowRange("noe-rart" as unknown as NextWindow, NOW), null);
});

// ---------------------------------------------------------------------------
// normalizeAdminListParams — paginering + filter-validering
// ---------------------------------------------------------------------------

test("normalizeAdminListParams: tom query gir defaults (limit=25, offset=0)", () => {
  const p = normalizeAdminListParams({});
  assert.equal(p.limit, 25);
  assert.equal(p.offset, 0);
  assert.equal(p.status, undefined);
  assert.equal(p.planId, undefined);
  assert.equal(p.search, undefined);
  assert.equal(p.nextWindow, undefined);
});

test("normalizeAdminListParams: limit klampes til [1, 100]", () => {
  assert.equal(normalizeAdminListParams({ limit: "0" }).limit, 1);
  assert.equal(normalizeAdminListParams({ limit: "9999" }).limit, 100);
  assert.equal(normalizeAdminListParams({ limit: "-5" }).limit, 1);
  assert.equal(normalizeAdminListParams({ limit: "ikke-tall" }).limit, 25);
});

test("normalizeAdminListParams: offset gulvgrensesettes til 0", () => {
  assert.equal(normalizeAdminListParams({ offset: "-10" }).offset, 0);
  assert.equal(normalizeAdminListParams({ offset: "50" }).offset, 50);
  assert.equal(normalizeAdminListParams({ offset: "ikke-tall" }).offset, 0);
});

test("normalizeAdminListParams: ukjent status forkastes (whitelist)", () => {
  assert.equal(normalizeAdminListParams({ status: "drop-table" }).status, undefined);
  assert.equal(normalizeAdminListParams({ status: "active" }).status, "active");
  assert.equal(normalizeAdminListParams({ status: "on-hold" }).status, "on-hold");
});

test("normalizeAdminListParams: ukjent nextWindow forkastes (whitelist)", () => {
  assert.equal(normalizeAdminListParams({ nextWindow: "yesterday" }).nextWindow, undefined);
  assert.equal(normalizeAdminListParams({ nextWindow: "today" }).nextWindow, "today");
  assert.equal(normalizeAdminListParams({ nextWindow: "overdue" }).nextWindow, "overdue");
});

test("normalizeAdminListParams: search og planId trimmes; tomt blir undefined", () => {
  const a = normalizeAdminListParams({ search: "  ola@nordmann.no  ", planId: " plan-1 " });
  assert.equal(a.search, "ola@nordmann.no");
  assert.equal(a.planId, "plan-1");
  const b = normalizeAdminListParams({ search: "   ", planId: "" });
  assert.equal(b.search, undefined);
  assert.equal(b.planId, undefined);
});

test("normalizeAdminListParams: ikke-streng input ignoreres trygt", () => {
  // Express gir noen ganger arrays/objects — sjekk at vi ikke krasjer.
  const p = normalizeAdminListParams({ status: ["active", "paused"], search: { foo: 1 } });
  assert.equal(p.status, undefined);
  assert.equal(p.search, undefined);
});
