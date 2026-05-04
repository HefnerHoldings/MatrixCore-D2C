// Task #755 — Unit-tester for KustomAdapter.verifyWebhook.
//
// Disse testene er rene CPU-tester (ingen DB, ingen HTTP) og kjører
// alltid via `scripts/run-tests.sh`. De dekker:
//   - gyldig HMAC-signatur → returnerer parsed event
//   - gyldig signatur med `sha256=`-prefix → returnerer parsed event
//   - gyldig signatur med Stripe-stil `t=...,v1=...` + replay-protection
//   - tampered payload → kaster `webhook_signature_invalid` (401)
//   - manglende header → kaster `kustom_webhook_unsigned` (401)
//   - tom header → kaster `kustom_webhook_unsigned` (401)
//   - feil secret → kaster `webhook_signature_invalid` (401)
//   - malformed signatur (ikke-hex tegn) → kaster `webhook_signature_invalid`
//   - replay-attack (gammelt timestamp) → kaster `webhook_signature_invalid`
//   - body som ikke er JSON → kaster `kustom_webhook_invalid` (400)
//   - payload uten `id` → kaster `kustom_webhook_invalid` (401)
//
// Vi konstruerer adapteren med dummy api-key/merchant-id slik at
// constructor-validering passerer; ingen utgående HTTP gjøres.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import crypto from "node:crypto";

import { KustomAdapter, parseKustomSignatureHeader } from "./kustom-adapter";
import { PaymentProviderError } from "./payment-provider";

const SECRET = "kustom-test-webhook-secret-abc123";
const WRONG_SECRET = "kustom-test-webhook-secret-WRONG";

function buildAdapter(secret: string = SECRET): KustomAdapter {
  return new KustomAdapter({
    frontId: null,
    providerAccountId: "kustom_test_acct",
    mode: "test",
    apiKey: "dummy-api-key",
    merchantId: "dummy-merchant-id",
    webhookSecret: secret,
  });
}

function hmacHex(secret: string, body: string, timestamp?: number): string {
  const hmac = crypto.createHmac("sha256", secret);
  if (timestamp !== undefined) hmac.update(`${timestamp}.`);
  hmac.update(Buffer.from(body, "utf8"));
  return hmac.digest("hex");
}

function buildPayload(id = "evt_kustom_test_1", type = "session.completed"): string {
  return JSON.stringify({
    id,
    type,
    created: "2026-05-04T10:00:00Z",
    data: { session_id: "ks_sess_123", reference: "ref_abc", amount: 19900 },
  });
}

// ---------------------------------------------------------------------------
// Positive paths
// ---------------------------------------------------------------------------

test("kustom verifyWebhook: gyldig HMAC (rå hex) returnerer parsed event", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_ok_raw");
  const sig = hmacHex(SECRET, body);
  const verified = adapter.verifyWebhook(body, sig);
  assert.equal(verified.eventId, "evt_ok_raw");
  assert.equal(verified.eventType, "session.completed");
  assert.deepEqual(verified.data, {
    session_id: "ks_sess_123",
    reference: "ref_abc",
    amount: 19900,
  });
});

test("kustom verifyWebhook: gyldig HMAC med sha256=-prefix returnerer parsed event", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_ok_prefix");
  const sig = `sha256=${hmacHex(SECRET, body)}`;
  const verified = adapter.verifyWebhook(body, sig);
  assert.equal(verified.eventId, "evt_ok_prefix");
});

test("kustom verifyWebhook: gyldig HMAC med Stripe-stil t=...,v1=... + ferskt timestamp", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_ok_stripe_style");
  const ts = Math.floor(Date.now() / 1000);
  const sig = `t=${ts},v1=${hmacHex(SECRET, body, ts)}`;
  const verified = adapter.verifyWebhook(body, sig);
  assert.equal(verified.eventId, "evt_ok_stripe_style");
});

test("kustom verifyWebhook: gyldig HMAC når rawBody er Buffer (ikke string)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_ok_buffer");
  const buf = Buffer.from(body, "utf8");
  const sig = hmacHex(SECRET, body);
  const verified = adapter.verifyWebhook(buf, sig);
  assert.equal(verified.eventId, "evt_ok_buffer");
});

test("kustom verifyWebhook: hex-signatur er case-insensitive (uppercase)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_ok_upper");
  const sig = hmacHex(SECRET, body).toUpperCase();
  const verified = adapter.verifyWebhook(body, sig);
  assert.equal(verified.eventId, "evt_ok_upper");
});

// ---------------------------------------------------------------------------
// Negative paths — signature failures (must throw PaymentProviderError)
// ---------------------------------------------------------------------------

test("kustom verifyWebhook: tampered payload kaster webhook_signature_invalid (401)", () => {
  const adapter = buildAdapter();
  const original = buildPayload("evt_tamper");
  // Signatur over ORIGINAL body, men vi sender en tuklet body videre.
  const sig = hmacHex(SECRET, original);
  const tampered = original.replace('"amount":19900', '"amount":1');
  assert.notEqual(tampered, original, "tampered payload skal være forskjellig fra original");
  assert.throws(
    () => adapter.verifyWebhook(tampered, sig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError, `forventet PaymentProviderError, fikk ${err}`);
      assert.equal((err as PaymentProviderError).code, "webhook_signature_invalid");
      assert.equal((err as PaymentProviderError).httpStatus, 401);
      return true;
    },
  );
});

test("kustom verifyWebhook: manglende signatur-header kaster kustom_webhook_unsigned (401)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_no_header");
  assert.throws(
    () => adapter.verifyWebhook(body, ""),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "kustom_webhook_unsigned");
      assert.equal((err as PaymentProviderError).httpStatus, 401);
      return true;
    },
  );
});

test("kustom verifyWebhook: header med kun whitespace kaster kustom_webhook_unsigned (401)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_ws_header");
  assert.throws(
    () => adapter.verifyWebhook(body, "   \t  "),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "kustom_webhook_unsigned");
      return true;
    },
  );
});

test("kustom verifyWebhook: signert med feil secret kaster webhook_signature_invalid (401)", () => {
  const adapter = buildAdapter(SECRET);
  const body = buildPayload("evt_wrong_secret");
  // Angriper signerer med en HELT annen secret. Lengden matcher
  // (HMAC-SHA256 → alltid 64 hex-tegn), så timing-safe-equal kjører
  // og må feile.
  const forgedSig = hmacHex(WRONG_SECRET, body);
  assert.throws(
    () => adapter.verifyWebhook(body, forgedSig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "webhook_signature_invalid");
      assert.equal((err as PaymentProviderError).httpStatus, 401);
      return true;
    },
  );
});

test("kustom verifyWebhook: ikke-hex tegn i signatur kaster webhook_signature_invalid (401)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_bad_hex");
  // 64 tegn, men inneholder 'z' som ikke er gyldig hex.
  const badSig = "z".repeat(64);
  assert.throws(
    () => adapter.verifyWebhook(body, badSig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "webhook_signature_invalid");
      return true;
    },
  );
});

test("kustom verifyWebhook: signatur med odd lengde kaster webhook_signature_invalid (401)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_odd_len");
  const sig = hmacHex(SECRET, body).slice(0, 63); // 63 tegn = ikke gyldig hex
  assert.throws(
    () => adapter.verifyWebhook(body, sig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "webhook_signature_invalid");
      return true;
    },
  );
});

test("kustom verifyWebhook: replay (timestamp 1 time gammelt) kaster webhook_signature_invalid (401)", () => {
  const adapter = buildAdapter();
  const body = buildPayload("evt_replay");
  const oldTs = Math.floor(Date.now() / 1000) - 3600;
  // Signaturen er kryptografisk gyldig for det gamle tidsstempelet,
  // men vi avviser fordi ts ligger utenfor toleranse-vinduet.
  const sig = `t=${oldTs},v1=${hmacHex(SECRET, body, oldTs)}`;
  assert.throws(
    () => adapter.verifyWebhook(body, sig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "webhook_signature_invalid");
      assert.equal((err as PaymentProviderError).httpStatus, 401);
      return true;
    },
  );
});

test("kustom verifyWebhook: body som ikke er JSON kaster kustom_webhook_invalid (400)", () => {
  const adapter = buildAdapter();
  const body = "this-is-not-json";
  const sig = hmacHex(SECRET, body);
  assert.throws(
    () => adapter.verifyWebhook(body, sig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "kustom_webhook_invalid");
      assert.equal((err as PaymentProviderError).httpStatus, 400);
      return true;
    },
  );
});

test("kustom verifyWebhook: payload uten event-id kaster kustom_webhook_invalid (401)", () => {
  const adapter = buildAdapter();
  // Gyldig signert JSON, men `id`-feltet mangler — uten det mister vi
  // dedupe-evnen i payment_events-UNIQUE-indexet.
  const body = JSON.stringify({ type: "session.completed", data: {} });
  const sig = hmacHex(SECRET, body);
  assert.throws(
    () => adapter.verifyWebhook(body, sig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "kustom_webhook_invalid");
      return true;
    },
  );
});

test("kustom verifyWebhook: tom body kaster kustom_webhook_body_empty (401)", () => {
  const adapter = buildAdapter();
  const sig = hmacHex(SECRET, "");
  assert.throws(
    () => adapter.verifyWebhook("", sig),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).code, "kustom_webhook_body_empty");
      assert.equal((err as PaymentProviderError).httpStatus, 401);
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// parseKustomSignatureHeader — direkte tester for header-parseren.
// ---------------------------------------------------------------------------

test("parseKustomSignatureHeader: rå hex returnerer hex uten timestamp", () => {
  const r = parseKustomSignatureHeader("abcdef0123456789");
  assert.equal(r.hex, "abcdef0123456789");
  assert.equal(r.timestamp, null);
});

test("parseKustomSignatureHeader: sha256=-prefix strippes", () => {
  const r = parseKustomSignatureHeader("sha256=DEADBEEF");
  assert.equal(r.hex, "DEADBEEF");
  assert.equal(r.timestamp, null);
});

test("parseKustomSignatureHeader: Stripe-stil t=...,v1=... parses", () => {
  const r = parseKustomSignatureHeader("t=1700000000,v1=abc123,v0=ignored");
  assert.equal(r.hex, "abc123");
  assert.equal(r.timestamp, 1700000000);
});

test("parseKustomSignatureHeader: tomt header returnerer tomme verdier", () => {
  const r = parseKustomSignatureHeader("   ");
  assert.equal(r.hex, "");
  assert.equal(r.timestamp, null);
});
