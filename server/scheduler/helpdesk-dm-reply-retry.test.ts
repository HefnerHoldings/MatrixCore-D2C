// Task #2848 — Tester for auto-retry av helpdesk DM-svar.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben med 5-min tick.
//   2. Backoff: eksponentiell vekst capset til 2 t, første retry = 5 min.
//   3. MAX_ATTEMPTS er lavere enn e-post-jobben (DM-tokens kan være
//      permanent ugyldige, så vi gir opp raskere).
//   4. isPermanentDmError klassifiserer missing_credential, 4xx og
//      TikTok-business-feil som permanent; 5xx og ukjente exceptions
//      som transient.
//   5. isRetryableDispatchMeta: ok=false uten permanent feil ⇒ retry;
//      permanent feil ⇒ ikke retry; manualFollowupRequired ⇒ ikke retry;
//      ok=true ⇒ ikke retry.
//   6. dispatchMeta-shape gjenbrukes fra e-post-modulen (samme
//      retryAttempts/lastRetryAt/history/manualFollowupRequired-felter).

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  backoffForAttempts,
  isPermanentDmError,
  isRetryableDispatchMeta,
  MAX_ATTEMPTS,
} from "./helpdesk-dm-reply-retry";
import {
  buildRetryDispatchMeta,
  MAX_ATTEMPTS as EMAIL_MAX_ATTEMPTS,
} from "./helpdesk-email-reply-retry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

nodeTest("scheduler/index.ts importerer og kaller processHelpdeskDmReplyRetries", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processHelpdeskDmReplyRetries.*await import\("\.\/helpdesk-dm-reply-retry"\)/s,
  );
  assert.match(src, /processHelpdeskDmReplyRetries\(\)/);
});

nodeTest("scheduler/index.ts registrerer helpdesk-dm-retry på en 5-min tick", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /helpdeskDmReplyRetryInterval\s*=\s*setInterval/);
  assert.match(src, /helpdeskDmReplyRetryInterval[\s\S]*?5\s*\*\s*60\s*\*\s*1000/);
});

nodeTest("scheduler/index.ts rydder helpdesk-dm-retry-intervall ved stopp", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(src, /clearInterval\(helpdeskDmReplyRetryInterval\)/);
});

nodeTest("backoffForAttempts gir eksponentiell vekst capset til 2 timer", () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  assert.equal(backoffForAttempts(0), 5 * MIN);
  assert.equal(backoffForAttempts(1), 10 * MIN);
  assert.equal(backoffForAttempts(2), 20 * MIN);
  assert.equal(backoffForAttempts(5), 2 * HOUR); // cap
});

nodeTest("MAX_ATTEMPTS er lavere enn e-post-jobbens (DM-tokens kan være permanent ugyldige)", () => {
  assert.ok(MAX_ATTEMPTS >= 2, `MAX_ATTEMPTS=${MAX_ATTEMPTS} for lavt`);
  assert.ok(
    MAX_ATTEMPTS < EMAIL_MAX_ATTEMPTS,
    `DM MAX_ATTEMPTS (${MAX_ATTEMPTS}) bør være < email MAX_ATTEMPTS (${EMAIL_MAX_ATTEMPTS})`,
  );
});

nodeTest("isPermanentDmError: missing_credential er permanent", () => {
  assert.equal(isPermanentDmError("missing_credential"), true);
});

nodeTest("isPermanentDmError: missing_routing_metadata er permanent", () => {
  assert.equal(isPermanentDmError("missing_routing_metadata"), true);
});

nodeTest("isPermanentDmError: unsupported_provider er permanent", () => {
  assert.equal(isPermanentDmError("unsupported_provider"), true);
});

nodeTest("isPermanentDmError: meta:4xx er permanent (token/permission)", () => {
  assert.equal(isPermanentDmError("meta:401:Invalid OAuth access token"), true);
  assert.equal(isPermanentDmError("meta:403:permission denied"), true);
  assert.equal(isPermanentDmError("meta:400:bad request"), true);
});

nodeTest("isPermanentDmError: tiktok:4xx er permanent", () => {
  assert.equal(isPermanentDmError("tiktok:401"), true);
  assert.equal(isPermanentDmError("tiktok:403:forbidden"), true);
});

nodeTest("isPermanentDmError: tiktok business-error-kode er permanent", () => {
  assert.equal(isPermanentDmError("tiktok:40100:Access token invalid"), true);
  assert.equal(isPermanentDmError("tiktok:50000:internal"), true);
});

nodeTest("isPermanentDmError: meta:5xx er IKKE permanent (transient)", () => {
  assert.equal(isPermanentDmError("meta:500:internal"), false);
  assert.equal(isPermanentDmError("meta:503:unavailable"), false);
});

nodeTest("isPermanentDmError: tiktok:5xx (HTTP) er IKKE permanent", () => {
  assert.equal(isPermanentDmError("tiktok:500"), false);
  assert.equal(isPermanentDmError("tiktok:502"), false);
});

nodeTest("isPermanentDmError: ukjente/network-feil er IKKE permanent", () => {
  assert.equal(isPermanentDmError("fetch failed"), false);
  assert.equal(isPermanentDmError("ECONNRESET"), false);
  assert.equal(isPermanentDmError(null), false);
  assert.equal(isPermanentDmError(undefined), false);
});

nodeTest("isRetryableDispatchMeta: ok=false + transient feil ⇒ retry", () => {
  assert.equal(
    isRetryableDispatchMeta({ ok: false, error: "meta:503:unavailable" }),
    true,
  );
  assert.equal(isRetryableDispatchMeta({ ok: false, error: "fetch failed" }), true);
});

nodeTest("isRetryableDispatchMeta: ok=false + permanent feil ⇒ IKKE retry", () => {
  assert.equal(
    isRetryableDispatchMeta({ ok: false, error: "missing_credential" }),
    false,
  );
  assert.equal(
    isRetryableDispatchMeta({ ok: false, error: "meta:401:bad token" }),
    false,
  );
});

nodeTest("isRetryableDispatchMeta: manualFollowupRequired stopper retry", () => {
  assert.equal(
    isRetryableDispatchMeta({
      ok: false,
      error: "meta:503",
      manualFollowupRequired: true,
    }),
    false,
  );
});

nodeTest("isRetryableDispatchMeta: vellykket send er ikke retry-bart", () => {
  assert.equal(isRetryableDispatchMeta({ ok: true, dryRun: false }), false);
  assert.equal(isRetryableDispatchMeta({ ok: true, dryRun: true }), false);
});

nodeTest("isRetryableDispatchMeta: null/undefined gir false", () => {
  assert.equal(isRetryableDispatchMeta(null), false);
  assert.equal(isRetryableDispatchMeta(undefined), false);
});

nodeTest("dispatchMeta-shape: buildRetryDispatchMeta gir samme felter (retryAttempts/lastRetryAt/history/manualFollowupRequired) for DM", () => {
  const sentAt = new Date("2026-05-19T10:00:00Z");
  const attemptedAt = new Date("2026-05-19T10:05:00Z");
  const { meta } = buildRetryDispatchMeta(
    {
      prev: { ok: false, error: "meta:503:unavailable", dryRun: false },
      sentAt,
      attemptedAt,
      result: { ok: true, externalMessageId: "ig_msg_123" },
    },
    MAX_ATTEMPTS,
  );
  assert.equal(meta.retryAttempts, 1);
  assert.equal(meta.ok, true);
  assert.equal(meta.externalMessageId, "ig_msg_123");
  assert.equal(meta.lastRetryAt, attemptedAt.toISOString());
  assert.equal(meta.history?.length, 2);
  assert.equal(meta.history?.[0].error, "meta:503:unavailable");
});

nodeTest("dispatchMeta-shape: setter manualFollowupRequired ved DM-MAX_ATTEMPTS uten suksess", () => {
  const { meta, exhausted } = buildRetryDispatchMeta(
    {
      prev: { ok: false, error: "meta:503", retryAttempts: MAX_ATTEMPTS - 1, history: [] },
      sentAt: new Date("2026-05-19T10:00:00Z"),
      attemptedAt: new Date("2026-05-19T11:00:00Z"),
      result: { ok: false, error: "meta:503" },
    },
    MAX_ATTEMPTS,
  );
  assert.equal(meta.retryAttempts, MAX_ATTEMPTS);
  assert.equal(meta.manualFollowupRequired, true);
  assert.equal(exhausted, true);
});

nodeTest("processHelpdeskDmReplyRetries finnes som eksportert async-funksjon", async () => {
  const mod = await import("./helpdesk-dm-reply-retry");
  assert.equal(typeof mod.processHelpdeskDmReplyRetries, "function");
});
