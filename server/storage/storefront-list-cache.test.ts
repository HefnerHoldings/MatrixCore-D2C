// Task #1061 — Tester for storefront-list-cachen i `server/storage/storefront.ts`.
// Vi tester bare invalidate/stats/reset-API-et siden de er deterministiske
// og ikke krever DB. Selve hit/miss-tellingen er dekket indirekte i
// `server/routes/storefront-v1.stubs.test.ts` (mock storage), men vi
// bekrefter her at kontrakten andre filer kaller mot — særlig
// `invalidateStorefrontProductsCache()` fra image-CRUD og admin-skrivere
// — er trygg å kalle uten state.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  invalidateStorefrontProductsCache,
  getStorefrontProductsCacheStats,
  _resetStorefrontProductsCacheForTests,
} from "./storefront";

test("getStorefrontProductsCacheStats: tom cache → 0/0/0/0", () => {
  _resetStorefrontProductsCacheForTests();
  const s = getStorefrontProductsCacheStats();
  assert.equal(s.hits, 0);
  assert.equal(s.misses, 0);
  assert.equal(s.size, 0);
  assert.equal(s.hitRate, 0);
});

test("invalidateStorefrontProductsCache: kjører uten å kaste på tom cache", () => {
  _resetStorefrontProductsCacheForTests();
  invalidateStorefrontProductsCache();
  const s = getStorefrontProductsCacheStats();
  assert.equal(s.size, 0);
});

test("invalidateStorefrontProductsCache: idempotent — flere kall etter hverandre er trygge", () => {
  _resetStorefrontProductsCacheForTests();
  invalidateStorefrontProductsCache();
  invalidateStorefrontProductsCache();
  invalidateStorefrontProductsCache();
  const s = getStorefrontProductsCacheStats();
  assert.equal(s.size, 0);
});

test("_resetStorefrontProductsCacheForTests: nullstiller hits/misses/size", () => {
  // Reset skal alltid være idempotent og etterlate en helt tom telling.
  _resetStorefrontProductsCacheForTests();
  _resetStorefrontProductsCacheForTests();
  const s = getStorefrontProductsCacheStats();
  assert.deepEqual(s, { hits: 0, misses: 0, size: 0, hitRate: 0 });
});
