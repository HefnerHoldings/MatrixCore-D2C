//
// Rene funksjoner, ingen DB. Vi setter en stabil secret via env-vari-
// ablen så HMAC-en blir deterministisk i CI.

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.REPLENISHMENT_PREDICTION_SECRET = "test-secret-818-stable";

const { signPrefillToken, verifyPrefillToken } = await import("./replenishment-token");

test("signPrefillToken: roundtripper predictionId via verifyPrefillToken", () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  const token = signPrefillToken(id);
  const parsed = verifyPrefillToken(token);
  assert.ok(parsed);
  assert.equal(parsed!.predictionId, id);
});

test("signPrefillToken: forskjellige id-er gir forskjellige tokens", () => {
  const a = signPrefillToken("id-a");
  const b = signPrefillToken("id-b");
  assert.notEqual(a, b);
});

test("verifyPrefillToken: avviser tomt input", () => {
  assert.equal(verifyPrefillToken(""), null);
  assert.equal(verifyPrefillToken("ingen-prikk"), null);
});

test("verifyPrefillToken: avviser feil HMAC", () => {
  const token = signPrefillToken("noe-id");
  const [idPart] = token.split(".");
  const tampered = `${idPart}.${"x".repeat(32)}`;
  assert.equal(verifyPrefillToken(tampered), null);
});

test("verifyPrefillToken: avviser endret id-del (HMAC matcher ikke lenger)", () => {
  const token = signPrefillToken("orig-id");
  const [, hmac] = token.split(".");
  const fakeIdPart = Buffer.from("annen-id", "utf8").toString("base64url");
  const tampered = `${fakeIdPart}.${hmac}`;
  assert.equal(verifyPrefillToken(tampered), null);
});

test("verifyPrefillToken: avviser ugyldig base64", () => {
  assert.equal(verifyPrefillToken("!!!.0123456789abcdef0123456789abcdef"), null);
});
