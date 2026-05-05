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

// Task #1070 — Shared-store-modus: bekreft at en delt transport
// propagerer storefront-produkt-list-invaliderings-events til andre
// `SharedCache`-instanser som lytter på samme kanal. Vi bygger to
// instanser hånd over samme in-memory-transport for å simulere to
// server-prosesser (Postgres LISTEN/NOTIFY har samme semantikk:
// alle abonnenter på kanalen får meldingen).
import { SharedCache, _createInMemoryTransportForTests } from "../cache/shared-cache";
import type { StorefrontProduct } from "./storefront";

test("Shared-store: invalidateStorefrontProductsCache fra én prosess tømmer cachen i en annen", async () => {
  const transport = _createInMemoryTransportForTests();
  // Vi bruker den ekte modulens cache-kanal-navn så vi tester
  // kontrakten andre prosesser faktisk vil lytte på.
  const remote = new SharedCache<StorefrontProduct[]>({
    name: "remote-list",
    channel: "storefront_list_cache",
    ttlMs: 60_000,
    transport,
  });
  remote.set("100", [] as StorefrontProduct[]);
  assert.equal(remote.getStats().size, 1);
  // Lokal invalidate (default-transport, in-memory) propagerer ikke til
  // `remote` siden den bruker en *annen* transport-instans — vi
  // simulerer i stedet et NOTIFY-event direkte på samme transport.
  // Vi gjør det ved å publisere en clear-all-melding fra en annen
  // SharedCache-instans på samme transport.
  const sender = new SharedCache<StorefrontProduct[]>({
    name: "sender-list",
    channel: "storefront_list_cache",
    ttlMs: 60_000,
    transport,
  });
  sender.invalidate();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(remote.getStats().size, 0, "remote-cachen skulle tømmes av delt-transport-event");
});
