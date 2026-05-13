// Task #2202 — Unit-tester for nøkkel-genereringen og test-helperne
// i `admin-articles-suggestions`. Vi tester ikke selve Postgres-laget
// her (det ligger bak `db` og krever en levende test-DB) — nøkkel-
// kontrakten er derimot kritisk: identiske prompts MÅ gi samme nøkkel
// uansett prosess, ellers er hele cross-process-cachen verdiløs.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  cacheKey,
  _suggestionCacheStatsForTests,
} from "./admin-articles-suggestions";

test("cacheKey er deterministisk for samme (articleId, field, prompt)", () => {
  const a = cacheKey("art-1", "headline", "Skriv en kort tittel om sol");
  const b = cacheKey("art-1", "headline", "Skriv en kort tittel om sol");
  assert.equal(a, b);
});

test("cacheKey trimmer prompt før hashing", () => {
  const a = cacheKey("art-1", "headline", "Hei verden");
  const b = cacheKey("art-1", "headline", "  Hei verden  \n");
  assert.equal(a, b);
});

test("cacheKey skiller på articleId, field og prompt", () => {
  const base = cacheKey("art-1", "headline", "p");
  assert.notEqual(base, cacheKey("art-2", "headline", "p"));
  assert.notEqual(base, cacheKey("art-1", "seo", "p"));
  assert.notEqual(base, cacheKey("art-1", "headline", "p2"));
});

test("cacheKey starter alltid med `${articleId}:${field}:`", () => {
  const k = cacheKey("art-42", "paragraph", "innhold");
  assert.ok(k.startsWith("art-42:paragraph:"));
});

test("_suggestionCacheStatsForTests returnerer felt-strukturen vi forventer", () => {
  const s = _suggestionCacheStatsForTests();
  assert.ok(typeof s.hitsL1 === "number");
  assert.ok(typeof s.hitsL2 === "number");
  assert.ok(typeof s.misses === "number");
  assert.ok(typeof s.hitRate === "number");
  assert.ok(typeof s.l1Size === "number");
});
