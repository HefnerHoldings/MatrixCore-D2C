// Task #1052 — Tester for `invalidateRatingAggregateCache` og
// `getRatingAggregateCacheStats` (rating-aggregat-cachen som lever
// inni `server/storage/storefront.ts`). Testene treffer ikke DB —
// vi sjekker bare at invalidate/stats-API-et oppfører seg som
// forventet, slik at routes som kaller `invalidateRatingAggregateCache`
// kan stole på kontrakten.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  invalidateRatingAggregateCache,
  getRatingAggregateCacheStats,
  _resetRatingAggregateCacheForTests,
} from "./storefront";

test("getRatingAggregateCacheStats: tom cache → 0/0/0/0", () => {
  _resetRatingAggregateCacheForTests();
  const s = getRatingAggregateCacheStats();
  assert.equal(s.hits, 0);
  assert.equal(s.misses, 0);
  assert.equal(s.size, 0);
  assert.equal(s.hitRate, 0);
});

test("invalidateRatingAggregateCache(slug): no-op når slug ikke finnes — kaster ikke", () => {
  _resetRatingAggregateCacheForTests();
  // Ingen feil, ingen state-endring.
  invalidateRatingAggregateCache("ukjent-slug");
  const s = getRatingAggregateCacheStats();
  assert.equal(s.size, 0);
});

test("invalidateRatingAggregateCache(): clear-all kjører uten å kaste på tom cache", () => {
  _resetRatingAggregateCacheForTests();
  invalidateRatingAggregateCache();
  const s = getRatingAggregateCacheStats();
  assert.equal(s.size, 0);
});

test("invalidateRatingAggregateCache(null): behandles som clear-all", () => {
  _resetRatingAggregateCacheForTests();
  invalidateRatingAggregateCache(null);
  const s = getRatingAggregateCacheStats();
  assert.equal(s.size, 0);
});

test("_resetRatingAggregateCacheForTests: nullstiller hits/misses/size", () => {
  // Vi har ingen direkte måte å pumpe hits/misses uten DB, men reset
  // skal alltid være idempotent og etterlate en helt tom telling.
  _resetRatingAggregateCacheForTests();
  _resetRatingAggregateCacheForTests();
  const s = getRatingAggregateCacheStats();
  assert.deepEqual(s, { hits: 0, misses: 0, size: 0, hitRate: 0 });
});
