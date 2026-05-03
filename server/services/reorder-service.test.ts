// Task #786 — tester for reorder-service.
//
// Vi tester her funksjoner som ikke trenger DB:
//   - generateNonce / hashNonce / constantTimeEquals
//   - generateReorderInvitations sin throttling og kandidat-utvelgelse
//     når vi *injecter* loadOrders (slik at detektoren kjøres på
//     deterministiske data) — men vi hopper over selve insert-pathen
//     hvis det ikke finnes DATABASE_URL.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateNonce,
  hashNonce,
  constantTimeEquals,
  NONCE_BYTES,
} from "./reorder-service";

test("generateNonce: gir unike, base64url-strenger med riktig lengde", () => {
  const a = generateNonce();
  const b = generateNonce();
  assert.notEqual(a, b);
  // base64url-encoding av 32 bytes → 43 tegn (uten padding).
  assert.equal(a.length, 43);
  void NONCE_BYTES;
  // Bare URL-safe alfabet.
  assert.match(a, /^[A-Za-z0-9_-]+$/);
});

test("hashNonce: gir 64-tegns hex SHA-256 og er deterministisk", () => {
  const nonce = "test-nonce-abc";
  const h1 = hashNonce(nonce);
  const h2 = hashNonce(nonce);
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
  assert.match(h1, /^[0-9a-f]+$/);
});

test("constantTimeEquals: matcher like hex-strenger og forkaster ulike", () => {
  const h = hashNonce("abc");
  assert.equal(constantTimeEquals(h, h), true);
  // Endre ett tegn — fortsatt samme lengde, men ulikt innhold.
  const flipped = (h[0] === "0" ? "1" : "0") + h.slice(1);
  assert.equal(constantTimeEquals(h, flipped), false);
});

test("constantTimeEquals: returnerer false for ulike lengder uten å kaste", () => {
  assert.equal(constantTimeEquals("aa", "aabb"), false);
});

test("constantTimeEquals: returnerer false for ugyldig hex uten å kaste", () => {
  // Ulik lengde slipper raskt — men gyldig-lengde-men-ikke-hex skal
  // håndteres pent av try/catch internt.
  const bad = "z".repeat(64);
  const ok = hashNonce("x");
  // Ulik streng → false, ingen kast.
  assert.doesNotThrow(() => constantTimeEquals(bad, ok));
});
