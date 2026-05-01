// Task #481 — SecretStore: kryptering, rotering, listing maskerer.

import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { encryptValue, decryptValue, _resetCachedKeyForTests } from "./secret-store";

before(() => {
  // Bruk dev-fallback (deterministisk) — vi sletter cache så modulen
  // re-leser env. Vi setter ikke CONNECTOR_MASTER_KEY her med vilje.
  delete process.env.CONNECTOR_MASTER_KEY;
  // NODE_ENV må IKKE være 'production' for at fallback skal aktiveres.
  if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
  _resetCachedKeyForTests();
});

describe("SecretStore: kryptering", () => {
  it("encrypt/decrypt round-trip gir identisk klartekst", () => {
    const plaintext = "sk_live_5T5oU3rA-secret-Key-Value!";
    const enc = encryptValue(plaintext);
    assert.equal(enc.keyVersion, 1);
    assert.notEqual(enc.ciphertext, plaintext, "ciphertext skal ikke være lik klartekst");
    assert.ok(enc.iv.length > 0);
    assert.ok(enc.authTag.length > 0);
    const dec = decryptValue(enc);
    assert.equal(dec, plaintext);
  });

  it("to ciphertext av samme klartekst er forskjellige (tilfeldig IV)", () => {
    const a = encryptValue("hemmelig-1");
    const b = encryptValue("hemmelig-1");
    assert.notEqual(a.ciphertext, b.ciphertext);
    assert.notEqual(a.iv, b.iv);
    assert.equal(decryptValue(a), "hemmelig-1");
    assert.equal(decryptValue(b), "hemmelig-1");
  });

  it("decrypt med forfalsket authTag kaster", () => {
    const enc = encryptValue("noe");
    const broken = { ...enc, authTag: Buffer.from("0000000000000000").toString("base64") };
    assert.throws(() => decryptValue(broken));
  });

  it("decrypt med endret ciphertext kaster (GCM-integritet)", () => {
    const enc = encryptValue("test123");
    const buf = Buffer.from(enc.ciphertext, "base64");
    buf[0] = (buf[0] ^ 0xff) & 0xff;  // flip biter
    const broken = { ...enc, ciphertext: buf.toString("base64") };
    assert.throws(() => decryptValue(broken));
  });

  it("støtter Unicode og lange verdier", () => {
    const big = "🔐 noen 𝒖𝒕𝒇-𝟖 tegn ".repeat(200);
    const enc = encryptValue(big);
    assert.equal(decryptValue(enc), big);
  });

  it("master-key fra CONNECTOR_MASTER_KEY brukes når satt og 64 hex-tegn", () => {
    const hex = "ab".repeat(32);  // 64 hex
    process.env.CONNECTOR_MASTER_KEY = hex;
    _resetCachedKeyForTests();
    const enc1 = encryptValue("dette");
    // Endre nøkkel — dekryptering med opprinnelig nøkkel skal feile
    process.env.CONNECTOR_MASTER_KEY = "cd".repeat(32);
    _resetCachedKeyForTests();
    assert.throws(() => decryptValue(enc1));
    // Returner til opprinnelig nøkkel
    process.env.CONNECTOR_MASTER_KEY = hex;
    _resetCachedKeyForTests();
    assert.equal(decryptValue(enc1), "dette");
    delete process.env.CONNECTOR_MASTER_KEY;
    _resetCachedKeyForTests();
  });
});
