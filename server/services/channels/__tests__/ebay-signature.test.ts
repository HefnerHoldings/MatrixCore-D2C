// Task #2351 — Tester for eBay webhook signatur-verifisering.
//
// Vi genererer en RSA- og en Ed25519-keypair lokalt, signerer en
// payload, og verifiserer at både `parseEbaySignatureHeader` og
// `verifySignatureWithKey` håndterer dem korrekt — inkludert
// avvisning av tuklede payloads og ugyldige headere.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { generateKeyPairSync, sign as cryptoSign, createPublicKey } from "node:crypto";

import {
  parseEbaySignatureHeader,
  verifySignatureWithKey,
  _clearEbayKeyCacheForTests,
} from "../ebay-signature";

function makeHeader(alg: string, kid: string, signature: Buffer, digest = "SHA-256"): string {
  const payload = { alg, kid, signature: signature.toString("base64"), digest };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

test("parseEbaySignatureHeader parser gyldig base64-JSON-header", () => {
  const header = makeHeader("ed25519", "kid_123", Buffer.from("abc"));
  const parsed = parseEbaySignatureHeader(header);
  assert.ok(parsed);
  assert.equal(parsed!.alg, "ed25519");
  assert.equal(parsed!.kid, "kid_123");
  assert.equal(parsed!.digest, "SHA-256");
  assert.equal(parsed!.signature.toString(), "abc");
});

test("parseEbaySignatureHeader avviser tom/ugyldig input", () => {
  assert.equal(parseEbaySignatureHeader(undefined), null);
  assert.equal(parseEbaySignatureHeader(""), null);
  assert.equal(parseEbaySignatureHeader("ikke-base64-json"), null);
  const missingFields = Buffer.from(JSON.stringify({ alg: "ed25519" }), "utf8").toString("base64");
  assert.equal(parseEbaySignatureHeader(missingFields), null);
});

test("verifySignatureWithKey godkjenner gyldig RSA-signatur (RS256) over rå body", () => {
  _clearEbayKeyCacheForTests();
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const body = Buffer.from(JSON.stringify({ notificationId: "n_1", topic: "ITEM_SOLD" }));
  const signature = cryptoSign("SHA256", body, privateKey);
  const parsed = parseEbaySignatureHeader(makeHeader("RSA", "kid_rsa", signature))!;
  const ok = verifySignatureWithKey(parsed, { key: publicKey, algorithm: "RSA" }, body);
  assert.equal(ok, true);
});

test("verifySignatureWithKey avviser tuklet body for RSA", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const body = Buffer.from("{\"orderId\":\"1\"}");
  const signature = cryptoSign("SHA256", body, privateKey);
  const parsed = parseEbaySignatureHeader(makeHeader("RSA", "kid_rsa", signature))!;
  const tampered = Buffer.from("{\"orderId\":\"2\"}");
  const ok = verifySignatureWithKey(parsed, { key: publicKey, algorithm: "RSA" }, tampered);
  assert.equal(ok, false);
});

test("verifySignatureWithKey godkjenner gyldig Ed25519-signatur", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const body = Buffer.from("{\"event\":\"ACCOUNT_DELETION\"}");
  const signature = cryptoSign(null, body, privateKey);
  const parsed = parseEbaySignatureHeader(makeHeader("ed25519", "kid_ed", signature))!;
  const ok = verifySignatureWithKey(parsed, { key: publicKey, algorithm: "ed25519" }, body);
  assert.equal(ok, true);
});

test("verifySignatureWithKey avviser feil-signatur for Ed25519", () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const { publicKey: otherPub } = generateKeyPairSync("ed25519");
  const body = Buffer.from("hello");
  const signature = cryptoSign(null, body, privateKey);
  const parsed = parseEbaySignatureHeader(makeHeader("ed25519", "kid_x", signature))!;
  const ok = verifySignatureWithKey(parsed, { key: otherPub, algorithm: "ed25519" }, body);
  assert.equal(ok, false);
});

// Simulerer key-material slik eBays Notification API leverer det:
// SPKI-base64 uten PEM-wrapper. Den interne `toPem`-helperen wrapper
// dette til `-----BEGIN PUBLIC KEY-----` (SPKI-label) for ALLE
// algoritmer — inkludert RSA. PKCS#1-label (`RSA PUBLIC KEY`) ville
// fått `createPublicKey` til å feile på ekte eBay-RSA-keys.
function rebuildPublicKeyAsEbayWould(publicKey: ReturnType<typeof generateKeyPairSync>["publicKey"]) {
  const spkiDer = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const base64 = spkiDer.toString("base64");
  const pem = `-----BEGIN PUBLIC KEY-----\n${base64.match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----\n`;
  return createPublicKey(pem);
}

test("verifySignatureWithKey håndterer SPKI-base64 RSA-key fra eBays Notification API (RS256 ende-til-ende)", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rebuilt = rebuildPublicKeyAsEbayWould(publicKey);
  const body = Buffer.from(JSON.stringify({ notificationId: "abc", topic: "ITEM_SOLD" }));
  const signature = cryptoSign("SHA256", body, privateKey);
  const parsed = parseEbaySignatureHeader(makeHeader("RSA", "kid_rsa_spki", signature))!;
  const ok = verifySignatureWithKey(parsed, { key: rebuilt, algorithm: "RSA" }, body);
  assert.equal(ok, true);
});

test("verifySignatureWithKey håndterer SPKI-base64 Ed25519-key fra eBays Notification API", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const rebuilt = rebuildPublicKeyAsEbayWould(publicKey);
  const body = Buffer.from("payload");
  const signature = cryptoSign(null, body, privateKey);
  const parsed = parseEbaySignatureHeader(makeHeader("ed25519", "kid_der", signature))!;
  const ok = verifySignatureWithKey(parsed, { key: rebuilt, algorithm: "ed25519" }, body);
  assert.equal(ok, true);
});
