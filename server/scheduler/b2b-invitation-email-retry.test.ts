// Task #2726 — Tester for bakgrunns-retry av B2B-invitasjons-e-poster.
//
// Vi dekker:
//   1. Wiring: scheduler/index.ts importerer og kaller jobben.
//   2. Backoff: eksponentiell vekst capset til 4t, første retry = 15min.
//   3. Helper-eksport: `sendB2bInvitationEmail` finnes i felles modul.

import { test as nodeTest } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { backoffForAttempts } from "./b2b-invitation-email-retry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

nodeTest("scheduler/index.ts importerer og kaller processB2bInvitationEmailRetries", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processB2bInvitationEmailRetries.*await import\("\.\/b2b-invitation-email-retry"\)/s,
  );
  assert.match(src, /processB2bInvitationEmailRetries\(\)/);
});

nodeTest("backoffForAttempts gir eksponentiell vekst capset til 4 timer", () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  assert.equal(backoffForAttempts(1), 15 * MIN);
  assert.equal(backoffForAttempts(2), 30 * MIN);
  assert.equal(backoffForAttempts(3), 60 * MIN);
  assert.equal(backoffForAttempts(4), 2 * HOUR);
  assert.equal(backoffForAttempts(5), 4 * HOUR);
  // cap
  assert.equal(backoffForAttempts(10), 4 * HOUR);
});

nodeTest("sendB2bInvitationEmail eksporteres fra felles invitation-email modul", () => {
  const src = readFileSync(
    path.join(ROOT, "server/services/b2b/invitation-email.ts"),
    "utf8",
  );
  assert.match(src, /export async function sendB2bInvitationEmail/);
  assert.match(src, /export async function dismissInviteFailureAlerts/);
});

nodeTest("storefront-b2b.ts bruker sendB2bInvitationEmail fra felles modul", () => {
  const src = readFileSync(
    path.join(ROOT, "server/routes/storefront-b2b.ts"),
    "utf8",
  );
  assert.match(
    src,
    /from "\.\.\/services\/b2b\/invitation-email"/,
  );
  assert.match(src, /sendB2bInvitationEmail\(/);
});
