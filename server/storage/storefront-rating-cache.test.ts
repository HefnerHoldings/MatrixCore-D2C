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

// Task #1070 — Shared-store-modus: en NOTIFY-event på rating-kanalen
// skal tømme remote sin lokale kopi (per-slug eller clear-all). Vi
// bygger to SharedCache-instanser hånd over samme in-memory-transport
// for å simulere to server-prosesser.
import { SharedCache, _createInMemoryTransportForTests } from "../cache/shared-cache";
import type { StorefrontProductRating } from "./storefront";

test("Shared-store: invalidateRatingAggregateCache(slug) fra én prosess tømmer slug i annen", async () => {
  const transport = _createInMemoryTransportForTests();
  const remote = new SharedCache<StorefrontProductRating | null>({
    name: "remote-rating",
    channel: "storefront_rating_cache",
    ttlMs: 60_000,
    transport,
  });
  remote.set("slug-a", { average: 4.5, count: 10 });
  remote.set("slug-b", { average: 3.0, count: 2 });
  const sender = new SharedCache<StorefrontProductRating | null>({
    name: "sender-rating",
    channel: "storefront_rating_cache",
    ttlMs: 60_000,
    transport,
  });
  sender.invalidate("slug-a");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(remote.get("slug-a"), undefined, "slug-a skulle blitt tømt fra remote");
  assert.deepEqual(remote.get("slug-b"), { average: 3.0, count: 2 }, "slug-b skulle bli stående");
});

test("Shared-store: clear-all NOTIFY tømmer hele rating-cachen i annen prosess", async () => {
  const transport = _createInMemoryTransportForTests();
  const remote = new SharedCache<StorefrontProductRating | null>({
    name: "remote-rating-2",
    channel: "storefront_rating_cache_clear",
    ttlMs: 60_000,
    transport,
  });
  remote.set("a", { average: 5, count: 1 });
  remote.set("b", null);
  const sender = new SharedCache<StorefrontProductRating | null>({
    name: "sender-rating-2",
    channel: "storefront_rating_cache_clear",
    ttlMs: 60_000,
    transport,
  });
  sender.invalidate();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(remote.getStats().size, 0);
});
