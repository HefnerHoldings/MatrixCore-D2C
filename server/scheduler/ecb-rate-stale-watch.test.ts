// Task #941 — Tester for ECB-stale-watch.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben, og
//      `currency_rate_stale` finnes i NotificationType.
//   2. /api/health-route: refererer til getCurrencyConversionHealth.
//   3. Atferd (uten DB): med injiserte deps verifiserer vi at
//      - friske kurser gir status="ok" og ingen varsel
//      - mangler i DB gir status="missing" + varsel
//      - gamle kurser gir status="stale" + varsel
//      - andre tikk innen vinduet er throttlet
//      - recovery sender "ferske igjen"-varsel én gang
//      - lese-feil mot DB gir status="unknown" og varsler ikke

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ECB_STALE_THRESHOLD_MS,
  getCurrencyConversionHealth,
  processEcbRateStaleWatch,
  _resetEcbRateStaleWatchStateForTests,
} from "./ecb-rate-stale-watch";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring ---------------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processEcbRateStaleWatch", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processEcbRateStaleWatch.*await import\("\.\/ecb-rate-stale-watch"\)/s,
  );
  assert.match(src, /processEcbRateStaleWatch\(\)/);
  assert.match(src, /"EcbRateRefreshAndStaleWatch"/);
});

nodeTest("notifications.ts inneholder currency_rate_stale som type", () => {
  const src = readFileSync(path.join(ROOT, "server/notifications.ts"), "utf8");
  assert.match(src, /\| "currency_rate_stale"/);
});

nodeTest("/api/health bruker getCurrencyConversionHealth", () => {
  const src = readFileSync(path.join(ROOT, "server/routes.ts"), "utf8");
  assert.match(src, /getCurrencyConversionHealth/);
  assert.match(src, /"degraded"/);
});

// --- Atferd ---------------------------------------------------------------

interface NotifyCall {
  type: string;
  title: string;
  message: string;
  link?: string;
}

function makeDeps(opts: {
  newest: Date | null | (() => Date | null);
  now?: number;
  fail?: boolean;
}) {
  const calls: NotifyCall[] = [];
  return {
    calls,
    deps: {
      getNewest: async () => {
        if (opts.fail) throw new Error("DB nede");
        const v = typeof opts.newest === "function" ? opts.newest() : opts.newest;
        return v;
      },
      notify: async (
        type: "currency_rate_stale",
        title: string,
        message: string,
        link?: string,
      ) => {
        calls.push({ type, title, message, link });
      },
      now: () => opts.now ?? Date.now(),
    },
  };
}

nodeTest("getCurrencyConversionHealth: friske kurser gir status=ok", async () => {
  const now = Date.parse("2026-05-05T12:00:00Z");
  const newest = new Date(now - 2 * 60 * 60 * 1000); // 2t gammel
  const { deps } = makeDeps({ newest, now });
  const h = await getCurrencyConversionHealth(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, true);
  assert.equal(h.status, "ok");
  assert.equal(h.ageMs, 2 * 60 * 60 * 1000);
});

nodeTest("getCurrencyConversionHealth: gamle kurser gir status=stale", async () => {
  const now = Date.parse("2026-05-05T12:00:00Z");
  const newest = new Date(now - 30 * 60 * 60 * 1000); // 30t gammel
  const { deps } = makeDeps({ newest, now });
  const h = await getCurrencyConversionHealth(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "stale");
});

nodeTest("getCurrencyConversionHealth: tom tabell gir status=missing", async () => {
  const { deps } = makeDeps({ newest: null });
  const h = await getCurrencyConversionHealth(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "missing");
  assert.equal(h.newestRateFetchedAt, null);
});

nodeTest("getCurrencyConversionHealth: DB-feil gir status=unknown", async () => {
  const { deps } = makeDeps({ newest: null, fail: true });
  const h = await getCurrencyConversionHealth(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "unknown");
  assert.ok(h.error);
});

nodeTest("processEcbRateStaleWatch: friske kurser → ingen varsel", async () => {
  _resetEcbRateStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const { deps, calls } = makeDeps({ newest: new Date(now - 60_000), now });
  const r = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(r.alertCreated, false);
  assert.equal(r.recoveryCreated, false);
  assert.equal(r.status, "ok");
  assert.equal(calls.length, 0);
});

nodeTest("processEcbRateStaleWatch: stale → varsel, andre tikk er throttlet", async () => {
  _resetEcbRateStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const newest = new Date(now - 30 * 60 * 60 * 1000);
  const { deps, calls } = makeDeps({ newest, now });

  const first = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(first.alertCreated, true);
  assert.equal(first.status, "stale");
  assert.equal(calls.length, 1);
  assert.match(calls[0].title, /gamle/);
  assert.match(calls[0].message, /30 timer/);

  // Andre tikk 1 time senere — fortsatt stale, men throttlet.
  const deps2 = makeDeps({ newest, now: now + 60 * 60 * 1000 });
  const second = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, deps2.deps);
  assert.equal(second.alertCreated, false);
  assert.equal(second.throttled, true);
  assert.equal(deps2.calls.length, 0);
});

nodeTest("processEcbRateStaleWatch: missing → varsel med 'mangler'-tittel", async () => {
  _resetEcbRateStaleWatchStateForTests();
  const { deps, calls } = makeDeps({ newest: null });
  const r = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(r.alertCreated, true);
  assert.equal(r.status, "missing");
  assert.match(calls[0].title, /mangler/);
});

nodeTest("processEcbRateStaleWatch: recovery sender 'ferske igjen' én gang", async () => {
  _resetEcbRateStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const stale = new Date(now - 30 * 60 * 60 * 1000);
  const fresh = new Date(now + 60_000);

  // Tikk 1: stale → varsel
  const t1 = makeDeps({ newest: stale, now });
  await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, t1.deps);
  assert.equal(t1.calls.length, 1);

  // Tikk 2: ferske kurser → recovery
  const t2 = makeDeps({ newest: fresh, now: now + 2 * 60 * 60 * 1000 });
  const r2 = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, t2.deps);
  assert.equal(r2.recoveryCreated, true);
  assert.equal(t2.calls.length, 1);
  assert.match(t2.calls[0].title, /ferske igjen/);

  // Tikk 3: fortsatt ferske → ingen ekstra varsel
  const t3 = makeDeps({ newest: fresh, now: now + 3 * 60 * 60 * 1000 });
  const r3 = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, t3.deps);
  assert.equal(r3.recoveryCreated, false);
  assert.equal(t3.calls.length, 0);
});

nodeTest("processEcbRateStaleWatch: DB-feil gir status=unknown og varsler én gang", async () => {
  _resetEcbRateStaleWatchStateForTests();
  const { deps, calls } = makeDeps({ newest: null, fail: true });
  const r = await processEcbRateStaleWatch(ECB_STALE_THRESHOLD_MS, deps);
  assert.equal(r.status, "unknown");
  assert.equal(r.ok, false);
  // unknown behandles som "ikke ok" → varsel sendes (drift må vite at vi
  // ikke kan bedømme stale-status)
  assert.equal(calls.length, 1);
});
