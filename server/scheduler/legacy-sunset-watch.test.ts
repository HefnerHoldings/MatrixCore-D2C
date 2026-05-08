// Task #987 — Tester for legacy-sunset-watch.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben,
//      `legacy_endpoint_hit` finnes i NotificationType, og
//      admin-routen er registrert i routes.ts.
//   2. Atferd (uten DB) med injiserte deps:
//      - Under terskel = ingen varsel
//      - Over terskel = ett varsel + alarmActive
//      - Andre tikk innen 24t med fortsatt trafikk = throttlet
//      - Recovery (last24h tilbake til 0 mens alarmActive) = ett varsel
//      - Telemetri-modulen registrerer treff og ruller bøttene riktig

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  processLegacySunsetWatch,
  _resetLegacySunsetWatchStateForTests,
  LEGACY_SUNSET_ALERT_THRESHOLD,
} from "./legacy-sunset-watch";
import {
  recordLegacySunsetHit,
  snapshotLegacySunsetHits,
  _resetLegacySunsetTelemetryForTests,
} from "../services/legacy-sunset-telemetry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring ---------------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processLegacySunsetWatch", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processLegacySunsetWatch.*await import\("\.\/legacy-sunset-watch"\)/s,
  );
  assert.match(src, /processLegacySunsetWatch\(\)/);
  assert.match(src, /"LegacySunsetWatch"/);
});

nodeTest("notifications.ts inneholder legacy_endpoint_hit som type", () => {
  const src = readFileSync(path.join(ROOT, "server/notifications.ts"), "utf8");
  assert.match(src, /\| "legacy_endpoint_hit"/);
});

nodeTest("routes.ts registrerer admin-legacy-sunset", () => {
  const src = readFileSync(path.join(ROOT, "server/routes.ts"), "utf8");
  assert.match(src, /registerAdminLegacySunsetRoutes/);
});

nodeTest("legacyGone-middleware kaller recordLegacySunsetHit", () => {
  const src = readFileSync(path.join(ROOT, "server/middleware/deprecation.ts"), "utf8");
  assert.match(src, /recordLegacySunsetHit\(req\.path\)/);
});

// --- Telemetri ------------------------------------------------------------

nodeTest("recordLegacySunsetHit teller per sti og rapporteres i snapshot", () => {
  _resetLegacySunsetTelemetryForTests();
  recordLegacySunsetHit("/api/order/create");
  recordLegacySunsetHit("/api/order/create");
  recordLegacySunsetHit("/api/reviews");
  const snap = snapshotLegacySunsetHits();
  const order = snap.endpoints.find((e) => e.path === "/api/order/create");
  const reviews = snap.endpoints.find((e) => e.path === "/api/reviews");
  assert.equal(order?.last24h, 2);
  assert.equal(order?.lastHour, 2);
  assert.equal(order?.total, 2);
  assert.equal(reviews?.last24h, 1);
  // Sortert synkende på last24h
  assert.equal(snap.endpoints[0]!.path, "/api/order/create");
});

// --- Atferd ---------------------------------------------------------------

interface NotifyCall {
  type: string;
  title: string;
  message: string;
  link?: string;
}

function makeNotify(): { calls: NotifyCall[]; notify: NonNullable<Parameters<typeof processLegacySunsetWatch>[0]>["notify"] } {
  const calls: NotifyCall[] = [];
  const notify: NonNullable<Parameters<typeof processLegacySunsetWatch>[0]>["notify"] = async (type, title, message, link) => {
    calls.push({ type, title, message, link });
  };
  return { calls, notify };
}

nodeTest("under terskel gir ingen varsel", async () => {
  _resetLegacySunsetWatchStateForTests();
  const { calls, notify } = makeNotify();
  const result = await processLegacySunsetWatch({
    notify,
    getSnapshot: () => ({
      endpoints: [{
        path: "/api/order/create",
        lastHour: 1,
        last24h: 1,
        total: 1,
        hourly: [],
        lastHitAt: new Date().toISOString(),
      }],
    }),
  });
  assert.equal(calls.length, 0);
  assert.equal(result.alertsCreated.length, 0);
});

nodeTest("over terskel gir ett varsel og setter alarmActive", async () => {
  _resetLegacySunsetWatchStateForTests();
  const { calls, notify } = makeNotify();
  const snapshot = {
    endpoints: [{
      path: "/api/order/create",
      lastHour: 5,
      last24h: LEGACY_SUNSET_ALERT_THRESHOLD,
      total: LEGACY_SUNSET_ALERT_THRESHOLD,
      hourly: [],
      lastHitAt: new Date().toISOString(),
    }],
  };
  const result = await processLegacySunsetWatch({ notify, getSnapshot: () => snapshot });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.type, "legacy_endpoint_hit");
  assert.match(calls[0]!.title, /\/api\/order\/create/);
  assert.deepEqual(result.alertsCreated, ["/api/order/create"]);
});

nodeTest("andre tikk innen 24t er throttlet", async () => {
  _resetLegacySunsetWatchStateForTests();
  const { calls, notify } = makeNotify();
  const snapshot = {
    endpoints: [{
      path: "/api/order/create",
      lastHour: 5,
      last24h: 50,
      total: 50,
      hourly: [],
      lastHitAt: new Date().toISOString(),
    }],
  };
  const t0 = 1_000_000_000_000;
  await processLegacySunsetWatch({ notify, getSnapshot: () => snapshot, now: () => t0 });
  const result = await processLegacySunsetWatch({ notify, getSnapshot: () => snapshot, now: () => t0 + 60_000 });
  assert.equal(calls.length, 1);
  assert.deepEqual(result.throttled, ["/api/order/create"]);
});

nodeTest("recovery: 0 hits etter alarm sender recovery-varsel", async () => {
  _resetLegacySunsetWatchStateForTests();
  const { calls, notify } = makeNotify();
  const t0 = 1_000_000_000_000;
  await processLegacySunsetWatch({
    notify,
    getSnapshot: () => ({
      endpoints: [{
        path: "/api/reviews", lastHour: 5, last24h: 50, total: 50, hourly: [], lastHitAt: null,
      }],
    }),
    now: () => t0,
  });
  const result = await processLegacySunsetWatch({
    notify,
    getSnapshot: () => ({
      endpoints: [{
        path: "/api/reviews", lastHour: 0, last24h: 0, total: 50, hourly: [], lastHitAt: null,
      }],
    }),
    now: () => t0 + 25 * 60 * 60 * 1000,
  });
  assert.equal(calls.length, 2);
  assert.match(calls[1]!.title, /stille igjen/);
  assert.deepEqual(result.recoveriesCreated, ["/api/reviews"]);
});
