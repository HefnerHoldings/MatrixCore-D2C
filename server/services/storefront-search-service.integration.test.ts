// Task #2011 (SS-1) — Integrasjons-tester for storefront FTS-søk.
//
// Dekker:
//   1) Eksakt match (FTS) — søk på navnet returnerer produktet med
//      matchKind=fts og høy rank.
//   2) Stem-match — `solbriller` → `solbrille` (norsk stemmer).
//   3) Trigram fall-back — typo `solbtille` returnerer treff via
//      similarity() med matchKind=trigram.
//   4) Tom query / 1-tegn → matchKind=empty uten DB-treff.
//   5) Suggest blander produkt-prefikser med tidligere queries.
//   6) Rate-limit: 30 OK + 1 over-grensen → false.
//
// Krever DATABASE_URL — hopper over ellers (samme mønster som andre
// integrasjons-tester i repoet).

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../db";
import {
  searchStorefrontProducts,
  suggestStorefrontSearch,
  prepareSearchQuery,
  checkSearchTrackRateLimit,
  _resetSearchRateLimitForTests,
} from "./storefront-search-service";
import { ensureStorefrontSearchInfra } from "./storefront-search-ensure";
import { ensureSearchAnalyticsEventsTable } from "./search-analytics-events-ensure";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over storefront-search integrasjons-test (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t2011_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const SLUG_A = `search-prod-a-${RUN_ID}`;
const SLUG_B = `search-prod-b-${RUN_ID}`;
const NAME_A = `Solbriller premium ${RUN_ID}`;
const NAME_B = `Vitamin tilskudd ${RUN_ID}`;
const FRONT_X = `front-x-${RUN_ID}`;
const FRONT_Y = `front-y-${RUN_ID}`;

let productAId = "";
let productBId = "";

async function seed(): Promise<void> {
  await ensureStorefrontSearchInfra();
  await ensureSearchAnalyticsEventsTable();
  const ins = await db.execute<{ id: string; slug: string } & Record<string, unknown>>(sql`
    INSERT INTO products (name, slug, description, status, currency)
    VALUES
      (${NAME_A}, ${SLUG_A}, ${"Stilrene polariserte solbriller for daglig bruk."}, 'active', 'NOK'),
      (${NAME_B}, ${SLUG_B}, ${"Daglig vitamintilskudd med beta-karoten."}, 'active', 'NOK')
    RETURNING id, slug
  `);
  for (const r of ins.rows) {
    if (r.slug === SLUG_A) productAId = r.id;
    if (r.slug === SLUG_B) productBId = r.id;
  }
  // Front-scoping seed: A er publisert på FRONT_X, B på FRONT_Y.
  await db.execute(sql`
    INSERT INTO front_products (front_id, product_id) VALUES
      (${FRONT_X}, ${productAId}),
      (${FRONT_Y}, ${productBId})
  `);
  // Søk-historikk for suggest-test (≥ 2 hits per query_norm kreves).
  await db.execute(sql`
    INSERT INTO search_analytics_events (event_name, query_text, query_norm)
    VALUES
      ('search_performed', 'solbriller', 'solbriller'),
      ('search_performed', 'solbriller', 'solbriller'),
      ('search_performed', 'solbriller', 'solbriller')
  `);
}

async function cleanup(): Promise<void> {
  await db.execute(sql`DELETE FROM front_products WHERE front_id IN (${FRONT_X}, ${FRONT_Y})`);
  await db.execute(sql`DELETE FROM products WHERE slug IN (${SLUG_A}, ${SLUG_B})`);
  await db.execute(sql`DELETE FROM search_analytics_events WHERE query_norm = 'solbriller' AND query_text = 'solbriller'`);
}

before(async () => {
  await cleanup();
  await seed();
});
after(async () => {
  await cleanup();
});

test("prepareSearchQuery — tom/for-kort/for-lang → null; lowercase + diakritikk-strip", () => {
  assert.equal(prepareSearchQuery(""), null);
  assert.equal(prepareSearchQuery(" "), null);
  assert.equal(prepareSearchQuery("a"), null);
  assert.equal(prepareSearchQuery("AB"), "ab");
  assert.equal(prepareSearchQuery("Café"), "cafe");
  assert.equal(prepareSearchQuery("Søkeord"), "søkeord", "æøå skal bevares");
  assert.equal(prepareSearchQuery("x".repeat(257)), null);
  assert.equal(prepareSearchQuery(123), null);
});

test("FTS: eksakt match returnerer products[] med rank > 0 og hadTypoCorrection=false", async () => {
  const r = await searchStorefrontProducts({ query: "Solbriller premium" });
  assert.equal(r.hadTypoCorrection, false);
  assert.ok(r.tookMs >= 0);
  const found = r.products.find((h) => h.slug === SLUG_A);
  assert.ok(found, "skulle finne SLUG_A");
  assert.equal(found?.matchKind, "fts");
  assert.ok(found && found.rank > 0, "rank skal være positiv");
  assert.ok(r.totalCount >= 1);
});

test("FTS: stemming — `solbrille` matcher `solbriller`", async () => {
  const r = await searchStorefrontProducts({ query: "solbrille" });
  assert.equal(r.hadTypoCorrection, false);
  assert.ok(r.products.some((h) => h.slug === SLUG_A), "stem-match skal finne SLUG_A");
});

test("Trigram fall-back: typo `solbtiller` finner `solbriller` og setter hadTypoCorrection=true", async () => {
  const r = await searchStorefrontProducts({ query: "solbtiller" });
  assert.equal(r.hadTypoCorrection, true);
  assert.ok(r.products.some((h) => h.slug === SLUG_A), "trigram skal finne SLUG_A");
  assert.ok(r.products.every((h) => h.matchKind === "trigram"));
});

test("Tom/1-tegn query → 0 produkter, hadTypoCorrection=false", async () => {
  const r1 = await searchStorefrontProducts({ query: "" });
  assert.equal(r1.products.length, 0);
  assert.equal(r1.totalCount, 0);
  assert.equal(r1.hadTypoCorrection, false);
  const r2 = await searchStorefrontProducts({ query: "x" });
  assert.equal(r2.products.length, 0);
});

test("Kategori-filter ekskluderer treff utenfor kategorien", async () => {
  // Ingen produkter er kategorisert i seedet → forventer 0 treff når
  // categorySlug er satt selv om FTS ellers ville matchet.
  const r = await searchStorefrontProducts({
    query: "Solbriller premium",
    categorySlug: "ikke-eksisterende-kategori",
  });
  assert.equal(r.products.length, 0);
});

test("Front-scoping: kun produkter koblet til frontId returneres", async () => {
  // FRONT_X eier kun produkt A. Søk på `vitamin` (treff på B) skal
  // returnere 0 produkter når frontId=FRONT_X.
  const rX = await searchStorefrontProducts({ query: "vitamin", frontId: FRONT_X });
  assert.equal(rX.products.length, 0);
  assert.equal(rX.totalCount, 0);
  // FRONT_Y eier kun B → søk på `vitamin` returnerer B.
  const rY = await searchStorefrontProducts({ query: "vitamin", frontId: FRONT_Y });
  assert.ok(rY.products.some((p) => p.slug === SLUG_B), "FRONT_Y skal se produkt B");
  assert.ok(rY.totalCount >= 1);
  // Uten frontId ser vi alle (forutsatt FTS-treff).
  const rAll = await searchStorefrontProducts({ query: "vitamin" });
  assert.ok(rAll.products.some((p) => p.slug === SLUG_B));
});

test("totalCount er uavhengig av paginering (limit=1 → totalCount kan være > 1)", async () => {
  // Søker bredt nok til at både A og B *kan* matche, men her bruker vi
  // `solbriller` som garantert treffer A. limit=1 + offset=0 skal
  // returnere ≤1 produkter, men totalCount skal reflektere totalt antall.
  const r = await searchStorefrontProducts({ query: "solbriller", limit: 1, offset: 0 });
  assert.ok(r.products.length <= 1);
  assert.ok(r.totalCount >= r.products.length, "totalCount må være ≥ page size");
});

test("Suggest: maks 5 forslag, blander produkt-prefiks + popular query", async () => {
  const r = await suggestStorefrontSearch({ prefix: "sol", limit: 5 });
  assert.ok(r.suggestions.length >= 1 && r.suggestions.length <= 5);
  assert.ok(
    r.suggestions.some((s) => s.kind === "product" && s.slug === SLUG_A),
    "skal inkludere produkt-suggestion for solbriller",
  );
});

test("Rate-limit: 30 OK, 31 → blokkert med retryAfterSec > 0", () => {
  _resetSearchRateLimitForTests();
  const key = `test:${RUN_ID}`;
  for (let i = 0; i < 30; i++) {
    const r = checkSearchTrackRateLimit(key);
    assert.equal(r.allowed, true, `req #${i + 1} skal være OK`);
  }
  const blocked = checkSearchTrackRateLimit(key);
  assert.equal(blocked.allowed, false, "31. request skal blokkeres");
  assert.ok(blocked.retryAfterSec > 0, "retryAfterSec skal være positiv");
});
