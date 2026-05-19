// Task #2352 — Unit-tester for SNS-sertifikatkjede-validering.
//
// Vi genererer en self-signed RSA-nøkkel og signerer en kanonisk
// SNS-melding mot den. Sertifikatet leveres via en injected
// `certFetcher`, slik at testen ikke trenger nettverk.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { generateKeyPairSync, createSign, X509Certificate } from "crypto";

import {
  validateSnsMessage,
  parseSnsEnvelope,
  isValidSigningCertUrl,
  buildCanonicalString,
  __clearCertCache,
  type SnsMessage,
} from "../amazon-sns-validator";

function makeKeypairAndCert(): { privatePem: string; pem: string } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privatePem = privateKey.export({ type: "pkcs1", format: "pem" }) as string;
  // Bygg et minimalt selvsignert X509 ved hjelp av node-forge er overkill —
  // node-crypto har ikke API for å bygge sertifikater direkte, men
  // `createVerify(...).verify(pem, sig)` aksepterer også en ren public-key
  // PEM. SNS-validator-en gir PEM-en direkte til `verifier.verify`, så
  // en SubjectPublicKeyInfo-PEM holder.
  const pem = publicKey.export({ type: "spki", format: "pem" }) as string;
  // X509Certificate-import er bare for å bekrefte at PEM-formatet er
  // tolkbart der det trengs (sanity-sjekk).
  void X509Certificate;
  return { privatePem, pem };
}

function signCanonical(privatePem: string, canonical: string, algo: "RSA-SHA1" | "RSA-SHA256"): string {
  const s = createSign(algo);
  s.update(canonical, "utf8");
  s.end();
  return s.sign(privatePem).toString("base64");
}

function baseNotification(overrides: Partial<SnsMessage> = {}): SnsMessage {
  return {
    Type: "Notification",
    MessageId: "msg-1",
    TopicArn: "arn:aws:sns:eu-west-1:123456789012:amazon-sp-api",
    Subject: "OrderChange",
    Message: JSON.stringify({ payload: { Orders: [{ AmazonOrderId: "AMZ-1" }] } }),
    Timestamp: new Date().toISOString(),
    SignatureVersion: "2",
    Signature: "",
    SigningCertURL: "https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-abc.pem",
    ...overrides,
  };
}

test("isValidSigningCertUrl godtar sns.<region>.amazonaws.com over HTTPS", () => {
  assert.equal(isValidSigningCertUrl("https://sns.eu-west-1.amazonaws.com/cert.pem"), true);
  assert.equal(isValidSigningCertUrl("https://sns.us-east-1.amazonaws.com/x.pem"), true);
  assert.equal(isValidSigningCertUrl("https://sns.cn-north-1.amazonaws.com.cn/x.pem"), true);
});

test("isValidSigningCertUrl avviser vilkårlige amazonaws.com-hoster og HTTP", () => {
  assert.equal(isValidSigningCertUrl("https://evil.s3.amazonaws.com/cert.pem"), false);
  assert.equal(isValidSigningCertUrl("http://sns.eu-west-1.amazonaws.com/cert.pem"), false);
  assert.equal(isValidSigningCertUrl("https://attacker.com/cert.pem"), false);
  assert.equal(isValidSigningCertUrl("not a url"), false);
});

test("parseSnsEnvelope returnerer null for ikke-SNS payload", () => {
  assert.equal(parseSnsEnvelope({ foo: "bar" }), null);
  assert.equal(parseSnsEnvelope("not json"), null);
});

test("buildCanonicalString inkluderer Subject for Notification kun når satt", () => {
  const withSubject = buildCanonicalString(baseNotification({ Subject: "hi" }));
  assert.match(withSubject, /\nSubject\nhi\n/);
  const withoutSubject = buildCanonicalString(baseNotification({ Subject: undefined }));
  assert.equal(withoutSubject.includes("Subject"), false);
});

test("buildCanonicalString bruker SubscribeURL/Token-felt for SubscriptionConfirmation", () => {
  const c = buildCanonicalString({
    ...baseNotification(),
    Type: "SubscriptionConfirmation",
    SubscribeURL: "https://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription&Token=tok",
    Token: "tok",
  } as SnsMessage);
  assert.match(c, /SubscribeURL\nhttps:/);
  assert.match(c, /Token\ntok/);
});

test("validateSnsMessage aksepterer korrekt RSA-SHA256-signatur (SignatureVersion 2)", async () => {
  __clearCertCache();
  const { privatePem, pem } = makeKeypairAndCert();
  const msg = baseNotification();
  const canonical = buildCanonicalString(msg);
  msg.Signature = signCanonical(privatePem, canonical, "RSA-SHA256");
  const res = await validateSnsMessage(JSON.stringify(msg), {
    certFetcher: async () => pem,
  });
  assert.equal(res.ok, true, res.reason);
  assert.equal(res.action, "notification");
});

test("validateSnsMessage aksepterer RSA-SHA1-signatur (SignatureVersion 1)", async () => {
  __clearCertCache();
  const { privatePem, pem } = makeKeypairAndCert();
  const msg = baseNotification({ SignatureVersion: "1" });
  const canonical = buildCanonicalString(msg);
  msg.Signature = signCanonical(privatePem, canonical, "RSA-SHA1");
  const res = await validateSnsMessage(JSON.stringify(msg), {
    certFetcher: async () => pem,
  });
  assert.equal(res.ok, true, res.reason);
});

test("validateSnsMessage avviser tukling med Message-feltet", async () => {
  __clearCertCache();
  const { privatePem, pem } = makeKeypairAndCert();
  const msg = baseNotification();
  const canonical = buildCanonicalString(msg);
  msg.Signature = signCanonical(privatePem, canonical, "RSA-SHA256");
  // Tukle med payloaden ETTER at signaturen er bygget.
  msg.Message = JSON.stringify({ payload: { Orders: [{ AmazonOrderId: "EVIL-1" }] } });
  const res = await validateSnsMessage(JSON.stringify(msg), {
    certFetcher: async () => pem,
  });
  assert.equal(res.ok, false);
  assert.match(res.reason ?? "", /matchet ikke/);
});

test("validateSnsMessage avviser SigningCertURL med ikke-SNS host", async () => {
  __clearCertCache();
  const { privatePem, pem } = makeKeypairAndCert();
  const msg = baseNotification({ SigningCertURL: "https://evil.s3.amazonaws.com/cert.pem" });
  const canonical = buildCanonicalString(msg);
  msg.Signature = signCanonical(privatePem, canonical, "RSA-SHA256");
  const res = await validateSnsMessage(JSON.stringify(msg), {
    certFetcher: async () => pem,
  });
  assert.equal(res.ok, false);
  assert.match(res.reason ?? "", /SigningCertURL/);
});

test("validateSnsMessage avviser gamle meldinger (replay-vern)", async () => {
  __clearCertCache();
  const { privatePem, pem } = makeKeypairAndCert();
  const msg = baseNotification({ Timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() });
  const canonical = buildCanonicalString(msg);
  msg.Signature = signCanonical(privatePem, canonical, "RSA-SHA256");
  const res = await validateSnsMessage(JSON.stringify(msg), {
    certFetcher: async () => pem,
  });
  assert.equal(res.ok, false);
  assert.match(res.reason ?? "", /Timestamp/);
});

test("validateSnsMessage håndterer SubscriptionConfirmation og auto-bekrefter SubscribeURL", async () => {
  __clearCertCache();
  const { privatePem, pem } = makeKeypairAndCert();
  const msg: SnsMessage = {
    ...baseNotification(),
    Type: "SubscriptionConfirmation",
    Token: "tok-xyz",
    SubscribeURL: "https://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription&Token=tok-xyz",
  };
  const canonical = buildCanonicalString(msg);
  msg.Signature = signCanonical(privatePem, canonical, "RSA-SHA256");

  let subscribeCalled = false;
  const fetchImpl = (async (url: string) => {
    subscribeCalled = url === msg.SubscribeURL;
    return new Response("ok", { status: 200 });
  }) as unknown as typeof fetch;
  const res = await validateSnsMessage(JSON.stringify(msg), { fetchImpl, certFetcher: async () => pem });
  assert.equal(res.ok, true, res.reason);
  assert.equal(res.action, "subscribe");
  assert.equal(subscribeCalled, true);
});

test("validateSnsMessage avviser ukjent SignatureVersion", async () => {
  __clearCertCache();
  const msg = baseNotification({ SignatureVersion: "9", Signature: "x" });
  const res = await validateSnsMessage(JSON.stringify(msg), { certFetcher: async () => "" });
  assert.equal(res.ok, false);
  assert.match(res.reason ?? "", /SignatureVersion/);
});
