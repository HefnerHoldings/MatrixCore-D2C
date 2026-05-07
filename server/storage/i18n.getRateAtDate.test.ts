// Task #1596 — Regresjonstester for `getRateAtDate(base, quote, date)`.
//
// Dekker kantcase som er kritiske for refusjons-flyten:
//   1. Eksakt-match på `effective_date` returnerer den raden.
//   2. Hvis ingen rad finnes på den eksakte datoen, returneres nærmeste
//      tidligere rad (helger/helligdager).
//   3. Tom tabell / ingen rad i hele paret → null.
//   4. Når både en manuell og en ECB-rad finnes for samme dato, vinner
//      manuell-raden (sortering på fetched_at desc, fordi `upsertRate`
//      oppdaterer fetched_at = now() ved override).
//
// Krever DATABASE_URL — hopper over ellers (samme mønster som andre
// integrasjons-tester i suiten).

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { currencyRates } from "@shared/schema";
import {
  ensureI18nColumns,
  getRateAtDate,
  upsertRate,
} from "./i18n";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over getRateAtDate-test (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;
function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) { nodeTest(name, { skip: SKIP_REASON }, fn as never); return; }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

// Bruk et unikt valutapar pr. test-run så vi ikke kolliderer med ekte
// rader (NOK→EUR osv.) eller med parallelle test-runs. Quote-koden er
// begrenset til ASCII-bokstaver så Postgres-text-felt godtar den.
const RUN_SUFFIX = Math.random().toString(36).slice(2, 6).toUpperCase();
const BASE = "NOK";
const QUOTE = `T${RUN_SUFFIX}`; // f.eks. "TX9K2"

async function clearPair(): Promise<void> {
  await db.delete(currencyRates).where(and(
    eq(currencyRates.baseCurrency, BASE),
    eq(currencyRates.quoteCurrency, QUOTE),
  ));
}

before(async () => {
  await ensureI18nColumns();
  await clearPair();
});

after(async () => {
  await clearPair();
});

test("getRateAtDate: eksakt match på effective_date returnerer den raden", async () => {
  await clearPair();
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0850", source: "ecb", effectiveDate: "2026-01-15" });
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0860", source: "ecb", effectiveDate: "2026-01-16" });

  const row = await getRateAtDate(BASE, QUOTE, "2026-01-16");
  assert.ok(row, "forventet en rad");
  assert.equal(row!.effectiveDate, "2026-01-16");
  assert.equal(row!.rate, "0.0860");
});

test("getRateAtDate: ingen eksakt match → nærmeste tidligere rad (helg/helligdag)", async () => {
  await clearPair();
  // Fredag 16. jan har en rad. Lørdag 17. og søndag 18. har ingen.
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0860", source: "ecb", effectiveDate: "2026-01-16" });
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0840", source: "ecb", effectiveDate: "2026-01-12" });

  const sat = await getRateAtDate(BASE, QUOTE, "2026-01-17");
  const sun = await getRateAtDate(BASE, QUOTE, "2026-01-18");
  assert.ok(sat); assert.ok(sun);
  assert.equal(sat!.effectiveDate, "2026-01-16", "lørdag faller tilbake til fredag");
  assert.equal(sun!.effectiveDate, "2026-01-16", "søndag faller tilbake til fredag");
  assert.equal(sat!.rate, "0.0860");
});

test("getRateAtDate: ingen rad for paret → null", async () => {
  await clearPair();
  const row = await getRateAtDate(BASE, QUOTE, "2026-01-15");
  assert.equal(row, null);
});

test("getRateAtDate: kun fremtidige rader, dato før første → null", async () => {
  await clearPair();
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0860", source: "ecb", effectiveDate: "2026-01-16" });
  const row = await getRateAtDate(BASE, QUOTE, "2026-01-10");
  assert.equal(row, null, "ingen tidligere rad finnes — skal ikke plukke en fremtidig rad");
});

test("getRateAtDate: manuell override foretrekkes over ECB samme dag (fetched_at desc)", async () => {
  await clearPair();
  // ECB-raden skrives først, deretter manual som override. `upsertRate`
  // oppdaterer fetched_at = now() ved konflikt på (base, quote, date),
  // så manual-raden får nyeste fetched_at og vinner sorteringen.
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0860", source: "ecb", effectiveDate: "2026-02-02" });
  // Liten forsinkelse for å garantere monoton fetched_at selv på rask DB.
  await new Promise((r) => setTimeout(r, 10));
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0900", source: "manual", effectiveDate: "2026-02-02" });

  const row = await getRateAtDate(BASE, QUOTE, "2026-02-02");
  assert.ok(row);
  // upsertRate oppdaterer source feltet i set-klausulen til input.source
  // ?? "ecb" — dvs. konflikt-raden overskrives med "manual" + ny rate.
  assert.equal(row!.source, "manual", "manuell override skal vinne");
  assert.equal(row!.rate, "0.0900");
});

// Sanity: Drizzle-spørringen takler at `effective_date` er text (YYYY-MM-DD)
// — leksikografisk sortering er ekvivalent med dato-sortering for ISO-format.
test("getRateAtDate: leksikografisk dato-sortering — desember < påfølgende januar", async () => {
  await clearPair();
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0800", source: "ecb", effectiveDate: "2025-12-31" });
  await upsertRate({ baseCurrency: BASE, quoteCurrency: QUOTE, rate: "0.0810", source: "ecb", effectiveDate: "2026-01-02" });

  const newYearsDay = await getRateAtDate(BASE, QUOTE, "2026-01-01");
  assert.ok(newYearsDay);
  assert.equal(newYearsDay!.effectiveDate, "2025-12-31");
  assert.equal(newYearsDay!.rate, "0.0800");
});

// Sluttsjekk: nuke alle test-rader vi måtte ha lagt igjen i edge-cases.
test("cleanup: alle test-rader er ryddet bort", async () => {
  await clearPair();
  const remaining = await db.select({ id: currencyRates.id }).from(currencyRates).where(and(
    eq(currencyRates.baseCurrency, BASE),
    eq(currencyRates.quoteCurrency, QUOTE),
  ));
  assert.equal(remaining.length, 0);
  // inArray-import brukes ikke direkte over, men holder den for symmetri
  // med andre tester som rydder via inArray; eslint flagger ellers.
  void inArray;
});
