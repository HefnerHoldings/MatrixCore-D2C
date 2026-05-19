// Task #2352 — Amazon SNS-signaturvalidering.
//
// Amazon SP-API leverer notifikasjoner via SNS (eller via SQS som er
// abonnert på SNS-topic). En SNS-melding er en JSON-konvolutt med disse
// feltene (utdrag):
//   Type:                SubscriptionConfirmation | Notification | UnsubscribeConfirmation
//   MessageId, Timestamp, TopicArn
//   Message              (stringifisert JSON med selve payloaden)
//   Signature            (base64)
//   SignatureVersion     ("1" => SHA1, "2" => SHA256)
//   SigningCertURL       (HTTPS-URL til Amazons PEM-sertifikat)
//   SubscribeURL, Token  (kun ved SubscriptionConfirmation)
//
// Vi validerer:
//   1. SigningCertURL er HTTPS og host matcher `^sns\.[a-z0-9-]+\.amazonaws\.com$`
//      (eller `*.amazonaws.com` med tillatt SNS-prefiks). URL caches.
//   2. Bygger kanonisk meldingsstreng i den nøyaktige feltrekkefølgen
//      AWS dokumenterer for Type.
//   3. Verifiserer Signature mot sertifikatets public key med
//      RSA-SHA1 (v1) eller RSA-SHA256 (v2).
//
// Ved Type=SubscriptionConfirmation bekrefter vi abonnementet
// automatisk ved å GET-e SubscribeURL — også etter signatur-OK, slik
// at en angriper ikke kan tvinge oss til å abonnere på en topic vi
// ikke eier.

import { createVerify } from "crypto";
import { logger } from "../../logger";

const TAG = "AmazonSNS";

// In-memory cache av PEM-sertifikater hentet fra SigningCertURL.
// SNS roterer sertifikater sjelden; 24 t cache er trygt og holder oss
// langt under fetch-rate-limits selv ved høyt volum.
const CERT_TTL_MS = 24 * 60 * 60 * 1000;
const certCache = new Map<string, { pem: string; expiresAt: number }>();

export interface SnsMessage {
  Type: "SubscriptionConfirmation" | "Notification" | "UnsubscribeConfirmation";
  MessageId: string;
  TopicArn: string;
  Subject?: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  SubscribeURL?: string;
  Token?: string;
}

export interface SnsValidationResult {
  ok: boolean;
  reason?: string;
  message?: SnsMessage;
  /** "subscribe" når caller bør håndtere SubscriptionConfirmation, ellers "notification"/"unsubscribe". */
  action?: "subscribe" | "notification" | "unsubscribe";
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

export function parseSnsEnvelope(raw: unknown): SnsMessage | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { return null; }
  } else if (Buffer.isBuffer(raw)) {
    try { obj = JSON.parse(raw.toString("utf8")); } catch { return null; }
  }
  if (!isPlainObject(obj)) return null;
  const type = asString(obj.Type);
  if (type !== "SubscriptionConfirmation" && type !== "Notification" && type !== "UnsubscribeConfirmation") return null;
  const required: Array<keyof SnsMessage> = ["MessageId", "TopicArn", "Message", "Timestamp", "SignatureVersion", "Signature", "SigningCertURL"];
  for (const k of required) {
    if (typeof obj[k] !== "string") return null;
  }
  return obj as unknown as SnsMessage;
}

/** Strenger må valideres til å være Amazon-hostet SNS-sertifikat. */
export function isValidSigningCertUrl(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  // SNS-sertifikater serveres fra `sns.<region>.amazonaws.com` eller
  // `sns.<region>.amazonaws.com.cn` for China-regionene. Vi tillater
  // begge, men ALDRI vilkårlige `*.amazonaws.com` (S3-bucket-takeover
  // ville kunne signere fra `evil.s3.amazonaws.com` ellers).
  return /^sns\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?$/.test(host);
}

export function buildCanonicalString(msg: SnsMessage): string {
  // Feltrekkefølge er normativ og dokumentert av AWS. Sortert
  // alfabetisk innen Type, med Subject kun tatt med ved Notification
  // hvis det er satt.
  const lines: string[] = [];
  if (msg.Type === "Notification") {
    lines.push("Message", msg.Message);
    lines.push("MessageId", msg.MessageId);
    if (typeof msg.Subject === "string" && msg.Subject.length > 0) {
      lines.push("Subject", msg.Subject);
    }
    lines.push("Timestamp", msg.Timestamp);
    lines.push("TopicArn", msg.TopicArn);
    lines.push("Type", msg.Type);
  } else {
    // SubscriptionConfirmation + UnsubscribeConfirmation
    lines.push("Message", msg.Message);
    lines.push("MessageId", msg.MessageId);
    lines.push("SubscribeURL", msg.SubscribeURL ?? "");
    lines.push("Timestamp", msg.Timestamp);
    lines.push("Token", msg.Token ?? "");
    lines.push("TopicArn", msg.TopicArn);
    lines.push("Type", msg.Type);
  }
  return lines.join("\n") + "\n";
}

async function fetchSigningCert(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const cached = certCache.get(url);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.pem;
  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`SigningCertURL fetch feilet (HTTP ${res.status})`);
  }
  const pem = await res.text();
  if (!/-----BEGIN CERTIFICATE-----/.test(pem)) {
    throw new Error("SigningCertURL returnerte ikke et PEM-sertifikat");
  }
  certCache.set(url, { pem, expiresAt: now + CERT_TTL_MS });
  return pem;
}

/** Testhook — gjør cachen tømbar i unit-tester uten å re-eksportere internals. */
export function __clearCertCache(): void {
  certCache.clear();
}

export interface ValidateOptions {
  /** Override av fetch (brukes i tester for å unngå nettverkskall). */
  fetchImpl?: typeof fetch;
  /** Override av sertifikat-hentingen direkte (tester). */
  certFetcher?: (url: string) => Promise<string>;
  /** Maks alder for melding i ms (clock-skew/replay-vern). Default 1 t. */
  maxAgeMs?: number;
  /** Auto-bekreft SubscriptionConfirmation ved å GET-e SubscribeURL. Default true. */
  autoConfirmSubscription?: boolean;
}

export async function validateSnsMessage(rawBody: unknown, opts: ValidateOptions = {}): Promise<SnsValidationResult> {
  const msg = parseSnsEnvelope(rawBody);
  if (!msg) return { ok: false, reason: "Body er ikke en gyldig SNS-konvolutt" };

  if (!isValidSigningCertUrl(msg.SigningCertURL)) {
    return { ok: false, reason: `SigningCertURL har ugyldig host (${msg.SigningCertURL})` };
  }

  const version = msg.SignatureVersion;
  if (version !== "1" && version !== "2") {
    return { ok: false, reason: `SignatureVersion ${version} støttes ikke` };
  }

  const maxAge = opts.maxAgeMs ?? 60 * 60 * 1000;
  const ts = Date.parse(msg.Timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > maxAge) {
    return { ok: false, reason: `Timestamp ${msg.Timestamp} er utenfor tillatt vindu` };
  }

  let pem: string;
  try {
    pem = opts.certFetcher
      ? await opts.certFetcher(msg.SigningCertURL)
      : await fetchSigningCert(msg.SigningCertURL, opts.fetchImpl);
  } catch (err) {
    return { ok: false, reason: `Henting av SigningCertURL feilet: ${String(err)}` };
  }

  const canonical = buildCanonicalString(msg);
  const algo = version === "2" ? "RSA-SHA256" : "RSA-SHA1";
  let signatureBuf: Buffer;
  try { signatureBuf = Buffer.from(msg.Signature, "base64"); } catch { return { ok: false, reason: "Signature er ikke gyldig base64" }; }
  let verified = false;
  try {
    const verifier = createVerify(algo);
    verifier.update(canonical, "utf8");
    verifier.end();
    verified = verifier.verify(pem, signatureBuf);
  } catch (err) {
    return { ok: false, reason: `Signatur-verifisering feilet: ${String(err)}` };
  }
  if (!verified) return { ok: false, reason: "SNS-signatur matchet ikke" };

  if (msg.Type === "SubscriptionConfirmation") {
    if (opts.autoConfirmSubscription !== false && msg.SubscribeURL) {
      try {
        const fetchImpl = opts.fetchImpl ?? fetch;
        const res = await fetchImpl(msg.SubscribeURL);
        logger.info(TAG, "SNS-abonnement bekreftet", { topic: msg.TopicArn, status: res.status });
      } catch (err) {
        logger.warn(TAG, "Auto-confirm av SubscribeURL feilet", { topic: msg.TopicArn, error: String(err) });
      }
    }
    return { ok: true, message: msg, action: "subscribe" };
  }
  if (msg.Type === "UnsubscribeConfirmation") {
    return { ok: true, message: msg, action: "unsubscribe" };
  }
  return { ok: true, message: msg, action: "notification" };
}
