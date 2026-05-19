// Task #2844 — Tester for auto-retry av helpdesk e-post-svar.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben.
//   2. Backoff: eksponentiell vekst capset til 2 t, første retry = 5 min.
//   3. isRetryableDispatchMeta: ok=false ⇒ retry; dryRun+resend_unavailable
//      ⇒ retry; outbound_blocked ⇒ ikke retry; manualFollowupRequired
//      ⇒ ikke retry; ok=true ⇒ ikke retry.
//   4. Email-adapter setter `reason` på dry-run-resultatet slik at
//      retry-scheduleren kan skille mellom transient og blokkert.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  backoffForAttempts,
  buildRetryDispatchMeta,
  isRetryableDispatchMeta,
  MAX_ATTEMPTS,
} from "./helpdesk-email-reply-retry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

nodeTest("scheduler/index.ts importerer og kaller processHelpdeskEmailReplyRetries", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processHelpdeskEmailReplyRetries.*await import\("\.\/helpdesk-email-reply-retry"\)/s,
  );
  assert.match(src, /processHelpdeskEmailReplyRetries\(\)/);
});

nodeTest("scheduler/index.ts registrerer helpdesk-email-retry på en 5-min tick", () => {
  // For at backoff-trappa (5/10/20/40/80/120 min) skal respekteres må
  // jobben tickes mye oftere enn hourly. Verifiserer at egen
  // setInterval-wrapper finnes med 5-min cadence.
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /helpdeskEmailReplyRetryInterval\s*=\s*setInterval/);
  assert.match(src, /helpdeskEmailReplyRetryInterval[\s\S]*?5\s*\*\s*60\s*\*\s*1000/);
});

nodeTest("backoffForAttempts gir eksponentiell vekst capset til 2 timer", () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  assert.equal(backoffForAttempts(0), 5 * MIN);
  assert.equal(backoffForAttempts(1), 10 * MIN);
  assert.equal(backoffForAttempts(2), 20 * MIN);
  assert.equal(backoffForAttempts(3), 40 * MIN);
  assert.equal(backoffForAttempts(4), 80 * MIN);
  assert.equal(backoffForAttempts(5), 2 * HOUR); // cap
  assert.equal(backoffForAttempts(10), 2 * HOUR);
});

nodeTest("MAX_ATTEMPTS er begrenset slik at vi ikke evig-retryer", () => {
  assert.ok(MAX_ATTEMPTS >= 3 && MAX_ATTEMPTS <= 10, `MAX_ATTEMPTS=${MAX_ATTEMPTS}`);
});

nodeTest("isRetryableDispatchMeta: ok=false er retry-bart", () => {
  assert.equal(isRetryableDispatchMeta({ ok: false, error: "boom" }), true);
});

nodeTest("isRetryableDispatchMeta: dryRun + resend_unavailable er retry-bart", () => {
  assert.equal(
    isRetryableDispatchMeta({ ok: true, dryRun: true, reason: "resend_unavailable" }),
    true,
  );
});

nodeTest("isRetryableDispatchMeta: dryRun + outbound_blocked er IKKE retry-bart", () => {
  assert.equal(
    isRetryableDispatchMeta({ ok: true, dryRun: true, reason: "outbound_blocked" }),
    false,
  );
});

nodeTest("isRetryableDispatchMeta: manualFollowupRequired stopper retry", () => {
  assert.equal(
    isRetryableDispatchMeta({ ok: false, error: "boom", manualFollowupRequired: true }),
    false,
  );
});

nodeTest("isRetryableDispatchMeta: vellykket send er ikke retry-bart", () => {
  assert.equal(isRetryableDispatchMeta({ ok: true, dryRun: false }), false);
});

nodeTest("isRetryableDispatchMeta: null/undefined gir false", () => {
  assert.equal(isRetryableDispatchMeta(null), false);
  assert.equal(isRetryableDispatchMeta(undefined), false);
});

nodeTest("email-adapter setter reason='resend_unavailable' og 'outbound_blocked' på dry-run", () => {
  const src = readFileSync(
    path.join(ROOT, "server/services/helpdesk/email-adapter.ts"),
    "utf8",
  );
  assert.match(src, /reason:\s*"resend_unavailable"/);
  assert.match(src, /reason:\s*"outbound_blocked"/);
});

nodeTest("buildRetryDispatchMeta: snapshot-er opprinnelig feil i history første gang", () => {
  const sentAt = new Date("2026-05-19T10:00:00Z");
  const attemptedAt = new Date("2026-05-19T10:05:00Z");
  const { meta } = buildRetryDispatchMeta({
    prev: { ok: false, error: "Resend timeout", dryRun: false },
    sentAt,
    attemptedAt,
    result: { ok: true, dryRun: false, externalMessageId: "re_123" },
  });
  assert.equal(meta.retryAttempts, 1);
  assert.equal(meta.ok, true);
  assert.equal(meta.externalMessageId, "re_123");
  // Historikken må ha BÅDE opprinnelig feil OG vellykket retry.
  assert.equal(meta.history?.length, 2);
  assert.deepEqual(meta.history?.[0], {
    at: sentAt.toISOString(),
    ok: false,
    dryRun: false,
    error: "Resend timeout",
    reason: null,
  });
  assert.equal(meta.history?.[1].ok, true);
  assert.equal(meta.history?.[1].at, attemptedAt.toISOString());
});

nodeTest("buildRetryDispatchMeta: snapshot-er IKKE opprinnelig feil på nytt ved senere retry", () => {
  const sentAt = new Date("2026-05-19T10:00:00Z");
  const prev = {
    ok: false,
    error: "second_failure",
    dryRun: false,
    retryAttempts: 1,
    history: [
      { at: sentAt.toISOString(), ok: false, dryRun: false, error: "Resend timeout", reason: null },
      { at: "2026-05-19T10:05:00Z", ok: false, dryRun: false, error: "second_failure", reason: null },
    ],
  };
  const { meta } = buildRetryDispatchMeta({
    prev,
    sentAt,
    attemptedAt: new Date("2026-05-19T10:15:00Z"),
    result: { ok: true, dryRun: false, externalMessageId: "re_456" },
  });
  assert.equal(meta.retryAttempts, 2);
  // Original-snapshotten skal IKKE dupliseres.
  assert.equal(meta.history?.length, 3);
  assert.equal(meta.history?.[0].error, "Resend timeout");
  assert.equal(meta.history?.[2].ok, true);
});

nodeTest("buildRetryDispatchMeta: setter manualFollowupRequired ved MAX_ATTEMPTS uten suksess", () => {
  const sentAt = new Date("2026-05-19T10:00:00Z");
  const { meta, exhausted } = buildRetryDispatchMeta({
    prev: { ok: false, error: "Resend down", retryAttempts: MAX_ATTEMPTS - 1, history: [] },
    sentAt,
    attemptedAt: new Date("2026-05-19T14:00:00Z"),
    result: { ok: false, error: "still down" },
  });
  assert.equal(meta.retryAttempts, MAX_ATTEMPTS);
  assert.equal(meta.manualFollowupRequired, true);
  assert.equal(exhausted, true);
});

nodeTest("buildRetryDispatchMeta: outbound_blocked teller som suksess (ingen manualFollowup)", () => {
  const { sentForReal, exhausted, meta } = buildRetryDispatchMeta({
    prev: { ok: false, error: "Resend down", retryAttempts: MAX_ATTEMPTS - 1 },
    sentAt: new Date("2026-05-19T10:00:00Z"),
    attemptedAt: new Date("2026-05-19T14:00:00Z"),
    result: { ok: true, dryRun: true, reason: "outbound_blocked" },
  });
  assert.equal(sentForReal, false);
  assert.equal(exhausted, false);
  assert.notEqual(meta.manualFollowupRequired, true);
});

nodeTest("helpdesk-admin reply-route propagerer dispatch.reason til dispatchMeta", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/helpdesk-admin.ts"),
    "utf8",
  );
  assert.match(src, /reason:\s*dispatch\.reason\s*\?\?\s*null/);
});
