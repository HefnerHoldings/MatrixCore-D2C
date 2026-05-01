// Tester for SSRF-guard og connect-rollback i woo-credentials-laget.
// Vi tester de pure URL-validerings- og DNS-resolveringsfunksjonene via
// public test-overflaten (testWooCredentials), siden de er private.
// connectWooSite-flyten har integration-tester som krever DB; her dekker
// vi det viktige sikkerhetsnivået: at brukerstyrte URL-er ikke kan nå
// interne nettverk.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { testWooCredentials } from "./credentials";

const DUMMY_KEY = "ck_xxxxxxxx";
const DUMMY_SECRET = "cs_xxxxxxxx";

test("SSRF: literal localhost blokkeres", async () => {
  const r = await testWooCredentials({
    baseUrl: "https://localhost/foo",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /localhost/);
});

test("SSRF: literal privat IPv4 (192.168.x.x) blokkeres", async () => {
  const r = await testWooCredentials({
    baseUrl: "https://192.168.1.1",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /intern IP/);
});

test("SSRF: literal cloud-metadata 169.254.169.254 blokkeres", async () => {
  const r = await testWooCredentials({
    baseUrl: "https://169.254.169.254/latest/meta-data",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /intern IP/);
});

test("SSRF: literal IPv6 loopback ::1 blokkeres", async () => {
  const r = await testWooCredentials({
    baseUrl: "https://[::1]/wp",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /(IPv6|localhost|intern)/);
});

test("SSRF: http blokkeres (krever https)", async () => {
  const r = await testWooCredentials({
    baseUrl: "http://example.com",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /https/);
});

test("SSRF: .internal-suffix blokkeres", async () => {
  const r = await testWooCredentials({
    baseUrl: "https://store.internal/api",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /interne domener/);
});

test("SSRF: DNS-resolved privat IP blokkeres (localtest.me → 127.0.0.1)", async () => {
  // localtest.me er et offentlig kjent rebind-domene som peker til
  // 127.0.0.1. Hvis maskinen som kjører testen ikke kan slå opp DNS
  // (f.eks. offline CI), godtar vi også "Klarte ikke å slå opp host".
  const r = await testWooCredentials({
    baseUrl: "https://localtest.me",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /(intern IP via DNS|Klarte ikke å slå opp host)/);
});

test("SSRF: ugyldig URL gir feilmelding (ikke fetch)", async () => {
  const r = await testWooCredentials({
    baseUrl: "ikke-en-url",
    consumerKey: DUMMY_KEY,
    consumerSecret: DUMMY_SECRET,
  });
  assert.equal(r.ok, false);
  assert.equal(r.status, 0);
});
