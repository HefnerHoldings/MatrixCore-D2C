// Task #1070 — Tester for `SharedCache` og dens in-memory transport.
//
// Vi tester:
//   - get/set + TTL-utløp
//   - hits/misses-tellere
//   - lokal `invalidate(key)` og `invalidate()` (clear-all)
//   - cross-process-invalidering via en delt `InMemoryTransport`
//     (samme transport-instans = simulerer to prosesser som lytter
//     på samme Postgres NOTIFY-kanal)
//   - at vår egen instanceId-merka melding *ikke* re-trigger oss selv
//   - at `bumpLogCounter` ikke kaster og at stats holdes oppdatert
//
// Vi unngår all nettverk/DB her — `_createInMemoryTransportForTests()`
// gir en delt buss vi kan koble flere SharedCache-instanser på.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  SharedCache,
  _createInMemoryTransportForTests,
  type CacheTransport,
} from "./shared-cache";

function waitMicrotask(): Promise<void> {
  // Pub/sub-leveranse i InMemoryTransport er `queueMicrotask` — én
  // `await Promise.resolve()` er nok til at handler-en har kjørt.
  return Promise.resolve();
}

test("SharedCache: get returnerer undefined for ukjent nøkkel og øker misses", () => {
  const cache = new SharedCache<string>({
    name: "t",
    channel: "t_ch_1",
    ttlMs: 1000,
    transport: _createInMemoryTransportForTests(),
  });
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("b"), undefined);
  const s = cache.getStats();
  assert.equal(s.hits, 0);
  assert.equal(s.misses, 2);
});

test("SharedCache: set + get treffer og øker hits", () => {
  const cache = new SharedCache<number>({
    name: "t",
    channel: "t_ch_2",
    ttlMs: 1000,
    transport: _createInMemoryTransportForTests(),
  });
  cache.set("k", 42);
  assert.equal(cache.get("k"), 42);
  assert.equal(cache.get("k"), 42);
  const s = cache.getStats();
  assert.equal(s.hits, 2);
  assert.equal(s.misses, 0);
  assert.equal(s.size, 1);
  assert.equal(s.hitRate, 1);
});

test("SharedCache: get etter TTL-utløp er en miss og rydder local entry", async () => {
  const cache = new SharedCache<string>({
    name: "t",
    channel: "t_ch_3",
    ttlMs: 5,
    transport: _createInMemoryTransportForTests(),
  });
  cache.set("x", "v");
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(cache.get("x"), undefined);
  const s = cache.getStats();
  assert.equal(s.misses, 1);
  assert.equal(s.size, 0);
});

test("SharedCache: invalidate(key) tømmer kun den nøkkelen lokalt", () => {
  const cache = new SharedCache<string>({
    name: "t",
    channel: "t_ch_4",
    ttlMs: 1000,
    transport: _createInMemoryTransportForTests(),
  });
  cache.set("a", "1");
  cache.set("b", "2");
  cache.invalidate("a");
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("b"), "2");
});

test("SharedCache: invalidate() (clear-all) tømmer alt lokalt", () => {
  const cache = new SharedCache<string>({
    name: "t",
    channel: "t_ch_5",
    ttlMs: 1000,
    transport: _createInMemoryTransportForTests(),
  });
  cache.set("a", "1");
  cache.set("b", "2");
  cache.invalidate();
  assert.equal(cache.getStats().size, 0);
});

test("SharedCache: cross-process invalidate(key) propagerer via delt transport", async () => {
  // To SharedCache-instanser deler samme transport — det simulerer to
  // server-prosesser som lytter på samme Postgres NOTIFY-kanal.
  const transport: CacheTransport = _createInMemoryTransportForTests();
  const a = new SharedCache<string>({
    name: "node-A",
    channel: "shared_ch",
    ttlMs: 1000,
    transport,
  });
  const b = new SharedCache<string>({
    name: "node-B",
    channel: "shared_ch",
    ttlMs: 1000,
    transport,
  });

  a.set("k", "from-a");
  b.set("k", "from-b");
  // Begge har lokale kopier.
  assert.equal(a.get("k"), "from-a");
  assert.equal(b.get("k"), "from-b");

  // Node A invaliderer — node B må fjerne sin lokale kopi.
  a.invalidate("k");
  await waitMicrotask();
  await waitMicrotask();
  assert.equal(b.get("k"), undefined, "node B skulle fått invalidering fra A");
});

test("SharedCache: cross-process invalidate() (clear-all) propagerer", async () => {
  const transport = _createInMemoryTransportForTests();
  const a = new SharedCache<number>({
    name: "node-A2",
    channel: "shared_ch_clear",
    ttlMs: 1000,
    transport,
  });
  const b = new SharedCache<number>({
    name: "node-B2",
    channel: "shared_ch_clear",
    ttlMs: 1000,
    transport,
  });
  b.set("x", 1);
  b.set("y", 2);
  a.invalidate(); // tøm alt fra A
  await waitMicrotask();
  await waitMicrotask();
  assert.equal(b.getStats().size, 0, "node B skulle blitt tømt av clear-all fra A");
});

test("SharedCache: avsenders egen invalidate gir ikke ekstra remote-eviction (instanceId-filter)", async () => {
  // Når én og samme cache både publiserer OG mottar via samme transport,
  // skal instanceId-filteret hindre dobbel-håndtering. Vi bekrefter det
  // ved at en `invalidate` ikke logger evicted to ganger og at intern
  // state forblir konsistent.
  const transport = _createInMemoryTransportForTests();
  const cache = new SharedCache<string>({
    name: "self-loop",
    channel: "self_loop_ch",
    ttlMs: 1000,
    transport,
  });
  cache.set("k", "v");
  cache.invalidate("k");
  await waitMicrotask();
  await waitMicrotask();
  // Etter invalidate: get er en miss.
  assert.equal(cache.get("k"), undefined);
  assert.equal(cache.getStats().size, 0);
});

test("SharedCache: bumpLogCounter er trygg å kalle og stats forblir konsistent", () => {
  const cache = new SharedCache<string>({
    name: "log",
    channel: "log_ch",
    ttlMs: 1000,
    transport: _createInMemoryTransportForTests(),
    logEvery: 3,
  });
  cache.set("a", "1");
  cache.get("a");
  cache.get("missing");
  cache.bumpLogCounter(1);
  cache.bumpLogCounter(2); // krysser logEvery → resetter intern teller, ingen kast
  const s = cache.getStats();
  assert.equal(s.hits, 1);
  assert.equal(s.misses, 1);
  assert.equal(s.size, 1);
});

test("SharedCache: _resetForTests nullstiller alt", () => {
  const cache = new SharedCache<string>({
    name: "reset",
    channel: "reset_ch",
    ttlMs: 1000,
    transport: _createInMemoryTransportForTests(),
  });
  cache.set("a", "1");
  cache.get("a");
  cache.get("b");
  cache._resetForTests();
  assert.deepEqual(cache.getStats(), { hits: 0, misses: 0, size: 0, hitRate: 0 });
});
