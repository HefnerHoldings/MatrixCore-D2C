// Task #2231 — Tester for stale-watch på video-opprydding.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben, og
//      `video_review_uploads_cleanup_stale` finnes i NotificationType.
//   2. Atferd (uten DB): med injiserte deps verifiserer vi at
//      - fersk vellykket kjøring gir status="ok" og ingen varsel
//      - manglende historikk gir status="missing" + varsel
//      - gammel kjøring gir status="stale" + varsel
//      - andre tikk innen vinduet er throttlet
//      - recovery sender "kjører igjen"-varsel én gang
//      - lese-feil mot DB gir status="unknown" og varsler én gang

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
  getVideoReviewUploadsCleanupHealth,
  processVideoReviewUploadsCleanupStaleWatch,
  _resetVideoReviewUploadsCleanupStaleWatchStateForTests,
} from "./video-review-uploads-cleanup-stale-watch";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring ---------------------------------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processVideoReviewUploadsCleanupStaleWatch", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processVideoReviewUploadsCleanupStaleWatch.*await import\(\s*"\.\/video-review-uploads-cleanup-stale-watch"\s*\)/s,
  );
  assert.match(src, /processVideoReviewUploadsCleanupStaleWatch\(\)/);
  assert.match(src, /"VideoReviewUploadsCleanupStaleWatch"/);
});

nodeTest("notifications.ts inneholder video_review_uploads_cleanup_stale som type", () => {
  const src = readFileSync(path.join(ROOT, "server/notifications.ts"), "utf8");
  assert.match(src, /\| "video_review_uploads_cleanup_stale"/);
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
        type: "video_review_uploads_cleanup_stale",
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

nodeTest("getVideoReviewUploadsCleanupHealth: fersk kjøring gir status=ok", async () => {
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const { deps } = makeDeps({ lastSuccess: last, now });
  const h = await getVideoReviewUploadsCleanupHealth(VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, true);
  assert.equal(h.status, "ok");
  assert.equal(h.ageMs, 2 * 60 * 60 * 1000);
});

nodeTest("getVideoReviewUploadsCleanupHealth: gammel kjøring gir status=stale", async () => {
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const { deps } = makeDeps({ lastSuccess: last, now });
  const h = await getVideoReviewUploadsCleanupHealth(VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "stale");
});

nodeTest("getVideoReviewUploadsCleanupHealth: ingen historikk gir status=missing", async () => {
  const { deps } = makeDeps({ lastSuccess: null });
  const h = await getVideoReviewUploadsCleanupHealth(VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "missing");
  assert.equal(h.lastSuccessAt, null);
});

nodeTest("getVideoReviewUploadsCleanupHealth: DB-feil gir status=unknown", async () => {
  const { deps } = makeDeps({ lastSuccess: null, fail: true });
  const h = await getVideoReviewUploadsCleanupHealth(VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS, deps);
  assert.equal(h.ok, false);
  assert.equal(h.status, "unknown");
  assert.ok(h.error);
});

nodeTest("processVideoReviewUploadsCleanupStaleWatch: fersk → ingen varsel", async () => {
  _resetVideoReviewUploadsCleanupStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 60_000).toISOString();
  const { deps, calls } = makeDeps({ lastSuccess: last, now });
  const r = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(r.alertCreated, false);
  assert.equal(r.recoveryCreated, false);
  assert.equal(r.status, "ok");
  assert.equal(calls.length, 0);
});

nodeTest("processVideoReviewUploadsCleanupStaleWatch: stale → varsel, andre tikk er throttlet", async () => {
  _resetVideoReviewUploadsCleanupStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const last = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const { deps, calls } = makeDeps({ lastSuccess: last, now });

  const first = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(first.alertCreated, true);
  assert.equal(first.status, "stale");
  assert.equal(calls.length, 1);
  assert.match(calls[0].title, /døgn/);
  assert.match(calls[0].message, /30 timer/);

  // Andre tikk 1 time senere — fortsatt stale, men throttlet.
  const t2 = makeDeps({ lastSuccess: last, now: now + 60 * 60 * 1000 });
  const second = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    t2.deps,
  );
  assert.equal(second.alertCreated, false);
  assert.equal(second.throttled, true);
  assert.equal(t2.calls.length, 0);
});

nodeTest("processVideoReviewUploadsCleanupStaleWatch: missing → varsel med 'aldri'-tittel", async () => {
  _resetVideoReviewUploadsCleanupStaleWatchStateForTests();
  const { deps, calls } = makeDeps({ lastSuccess: null });
  const r = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(r.alertCreated, true);
  assert.equal(r.status, "missing");
  assert.match(calls[0].title, /aldri/);
});

nodeTest("processVideoReviewUploadsCleanupStaleWatch: recovery sender 'kjører igjen' én gang", async () => {
  _resetVideoReviewUploadsCleanupStaleWatchStateForTests();
  const now = Date.parse("2026-05-05T12:00:00Z");
  const stale = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const fresh = new Date(now + 60_000).toISOString();

  // Tikk 1: stale → varsel
  const t1 = makeDeps({ lastSuccess: stale, now });
  await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    t1.deps,
  );
  assert.equal(t1.calls.length, 1);

  // Tikk 2: fersk kjøring → recovery
  const t2 = makeDeps({ lastSuccess: fresh, now: now + 2 * 60 * 60 * 1000 });
  const r2 = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    t2.deps,
  );
  assert.equal(r2.recoveryCreated, true);
  assert.equal(t2.calls.length, 1);
  assert.match(t2.calls[0].title, /kjører igjen/);

  // Tikk 3: fortsatt fersk → ingen ekstra varsel
  const t3 = makeDeps({ lastSuccess: fresh, now: now + 3 * 60 * 60 * 1000 });
  const r3 = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    t3.deps,
  );
  assert.equal(r3.recoveryCreated, false);
  assert.equal(t3.calls.length, 0);
});

nodeTest("processVideoReviewUploadsCleanupStaleWatch: DB-feil gir status=unknown og varsler én gang", async () => {
  _resetVideoReviewUploadsCleanupStaleWatchStateForTests();
  const { deps, calls } = makeDeps({ lastSuccess: null, fail: true });
  const r = await processVideoReviewUploadsCleanupStaleWatch(
    VIDEO_REVIEW_UPLOADS_CLEANUP_STALE_THRESHOLD_MS,
    deps,
  );
  assert.equal(r.status, "unknown");
  assert.equal(r.ok, false);
  assert.equal(calls.length, 1);
});
