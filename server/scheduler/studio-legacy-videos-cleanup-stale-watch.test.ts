// Task #2610 — Tester for stale-watch på studio-legacy-video-opprydding.
//
// Speiler `video-review-uploads-cleanup-stale-watch.test.ts` slik at
// vi får samme dekning: wiring i scheduler/index.ts, NotificationType
// inneholder den nye varselet, og at watch-jobben oppfører seg riktig
// ved fersk/stale/missing/unknown/recovery.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
  getStudioLegacyVideosCleanupHealth,
  processStudioLegacyVideosCleanupStaleWatch,
  _resetStudioLegacyVideosCleanupStaleWatchStateForTests,
} from "./studio-legacy-videos-cleanup-stale-watch";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring ---------------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processStudioLegacyVideosCleanupStaleWatch", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processStudioLegacyVideosCleanupStaleWatch.*await import\(\s*"\.\/studio-legacy-videos-cleanup-stale-watch"\s*\)/s,
  );
  assert.match(src, /processStudioLegacyVideosCleanupStaleWatch\(\)/);
  assert.match(src, /"StudioLegacyVideosCleanupStaleWatch"/);
});

nodeTest("notifications.ts inneholder studio_legacy_videos_cleanup_stale som type", () => {
  const src = readFileSync(path.join(ROOT, "server/notifications.ts"), "utf8");
  assert.match(src, /\| "studio_legacy_videos_cleanup_stale"/);
});

// --- Atferd ---------------------------------------------------------------

interface NotifyCall {
  type: string;
  title: string;
  message: string;
  link?: string;
}

function makeDeps(opts: {
  lastSuccess: string | null | (() => string | null);
  now?: number;
  fail?: boolean;
}) {
  const calls: NotifyCall[] = [];
  return {
    calls,
    deps: {
      getLastSuccess: async () => {
        if (opts.fail) throw new Error("DB nede");
        const v = typeof opts.lastSuccess === "function" ? opts.lastSuccess() : opts.lastSuccess;
        return v;
      },
      notify: async (
        type: "studio_legacy_videos_cleanup_stale",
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

nodeTest("getStudioLegacyVideosCleanupHealth: fersk kjøring gir status=ok", async () => {
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const { deps } = makeDeps({ lastSuccess: last, now });
  const h = await getStudioLegacyVideosCleanupHealth(STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, true);
  assert.equal(h.status, "ok");
  assert.equal(h.ageMs, 2 * 60 * 60 * 1000);
});

nodeTest("getStudioLegacyVideosCleanupHealth: gammel kjøring gir status=stale", async () => {
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const { deps } = makeDeps({ lastSuccess: last, now });
  const h = await getStudioLegacyVideosCleanupHealth(STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "stale");
});

nodeTest("getStudioLegacyVideosCleanupHealth: ingen historikk gir status=missing", async () => {
  const { deps } = makeDeps({ lastSuccess: null });
  const h = await getStudioLegacyVideosCleanupHealth(STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "missing");
  assert.equal(h.lastSuccessAt, null);
});

nodeTest("getStudioLegacyVideosCleanupHealth: DB-feil gir status=unknown", async () => {
  const { deps } = makeDeps({ lastSuccess: null, fail: true });
  const h = await getStudioLegacyVideosCleanupHealth(STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "unknown");
  assert.ok(h.error);
});

nodeTest("processStudioLegacyVideosCleanupStaleWatch: fersk → ingen varsel", async () => {
  _resetStudioLegacyVideosCleanupStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 60_000).toISOString();
  const { deps, calls } = makeDeps({ lastSuccess: last, now });
  const r = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(r.alertCreated, false);
  assert.equal(r.recoveryCreated, false);
  assert.equal(r.status, "ok");
  assert.equal(calls.length, 0);
});

nodeTest("processStudioLegacyVideosCleanupStaleWatch: stale → varsel, andre tikk er throttlet", async () => {
  _resetStudioLegacyVideosCleanupStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const { deps, calls } = makeDeps({ lastSuccess: last, now });

  const first = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(first.alertCreated, true);
  assert.equal(first.status, "stale");
  assert.equal(calls.length, 1);
  assert.match(calls[0].title, /døgn/);
  assert.match(calls[0].message, /30 timer/);

  const t2 = makeDeps({ lastSuccess: last, now: now + 60 * 60 * 1000 });
  const second = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    t2.deps,
  );
  assert.equal(second.alertCreated, false);
  assert.equal(second.throttled, true);
  assert.equal(t2.calls.length, 0);
});

nodeTest("processStudioLegacyVideosCleanupStaleWatch: missing → varsel med 'aldri'-tittel", async () => {
  _resetStudioLegacyVideosCleanupStaleWatchStateForTests();
  const { deps, calls } = makeDeps({ lastSuccess: null });
  const r = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(r.alertCreated, true);
  assert.equal(r.status, "missing");
  assert.match(calls[0].title, /aldri/);
});

nodeTest("processStudioLegacyVideosCleanupStaleWatch: recovery sender 'kjører igjen' én gang", async () => {
  _resetStudioLegacyVideosCleanupStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const stale = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const fresh = new Date(now + 60_000).toISOString();

  const t1 = makeDeps({ lastSuccess: stale, now });
  await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    t1.deps,
  );
  assert.equal(t1.calls.length, 1);

  const t2 = makeDeps({ lastSuccess: fresh, now: now + 2 * 60 * 60 * 1000 });
  const r2 = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    t2.deps,
  );
  assert.equal(r2.recoveryCreated, true);
  assert.equal(t2.calls.length, 1);
  assert.match(t2.calls[0].title, /kjører igjen/);

  const t3 = makeDeps({ lastSuccess: fresh, now: now + 3 * 60 * 60 * 1000 });
  const r3 = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    t3.deps,
  );
  assert.equal(r3.recoveryCreated, false);
  assert.equal(t3.calls.length, 0);
});

nodeTest("processStudioLegacyVideosCleanupStaleWatch: DB-feil gir status=unknown og varsler én gang", async () => {
  _resetStudioLegacyVideosCleanupStaleWatchStateForTests();
  const { deps, calls } = makeDeps({ lastSuccess: null, fail: true });
  const r = await processStudioLegacyVideosCleanupStaleWatch(
    STUDIO_LEGACY_VIDEOS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(r.status, "unknown");
  assert.equal(r.ok, false);
  assert.equal(calls.length, 1);
});
