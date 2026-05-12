// Task #2117 — Tester for HMAC-signaturverifisering på affiliate-postback.
// Pure helper-test (ingen DB-avhengighet) som dekker happy-path, feil
// secret, stale timestamp og malformed header — alle de kritiske grenene
// koden må håndtere før vi tar imot en penge-relevant kommisjon.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
import { verifyPostbackSignature } from "./affiliate-postback-service";

const SECRET = "s3cr3t-test-key";
const NOW = 1_700_000_000_000; // ms

function sign(rawBody: string, tSec: number, secret = SECRET): string {
  const v1 = createHmac("sha256", secret).update(`${tSec}.${rawBody}`).digest("hex");
  return `t=${tSec},v1=${v1}`;
}

test("verifyPostbackSignature: gyldig signatur innen vindu → ok", () => {
  const body = JSON.stringify({ partnerId: "p1", externalId: "x1", baseAmountOre: 1000 });
  const tSec = Math.floor(NOW / 1000);
  const header = sign(body, tSec);
  const out = verifyPostbackSignature(body, header, SECRET, NOW);
  assert.equal(out.ok, true);
});

test("verifyPostbackSignature: feil secret → bad_signature", () => {
  const body = "{}";
  const tSec = Math.floor(NOW / 1000);
  const header = sign(body, tSec, "annet-secret");
  const out = verifyPostbackSignature(body, header, SECRET, NOW);
  assert.equal(out.ok, false);
  assert.equal((out as { reason: string }).reason, "bad_signature");
});

test("verifyPostbackSignature: stale timestamp (>5 min) → stale_signature", () => {
  const body = "{}";
  const tSec = Math.floor(NOW / 1000) - 6 * 60;
  const header = sign(body, tSec);
  const out = verifyPostbackSignature(body, header, SECRET, NOW);
  assert.equal(out.ok, false);
  assert.equal((out as { reason: string }).reason, "stale_signature");
});

test("verifyPostbackSignature: manglende header → missing_signature", () => {
  const out = verifyPostbackSignature("{}", undefined, SECRET, NOW);
  assert.equal(out.ok, false);
  assert.equal((out as { reason: string }).reason, "missing_signature");
});

test("verifyPostbackSignature: malformed header → malformed_signature", () => {
  const out = verifyPostbackSignature("{}", "ikke-noe-format", SECRET, NOW);
  assert.equal(out.ok, false);
  assert.equal((out as { reason: string }).reason, "malformed_signature");
});

test("verifyPostbackSignature: rebody-tukling (samme t, endret body) → bad_signature", () => {
  const original = JSON.stringify({ baseAmountOre: 1000 });
  const tampered = JSON.stringify({ baseAmountOre: 9999 });
  const tSec = Math.floor(NOW / 1000);
  const header = sign(original, tSec);
  const out = verifyPostbackSignature(tampered, header, SECRET, NOW);
  assert.equal(out.ok, false);
  assert.equal((out as { reason: string }).reason, "bad_signature");
});
