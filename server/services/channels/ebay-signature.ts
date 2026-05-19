// Task #2351 — Verifiser eBay Notification API-webhooks med ekte
// signaturnøkkel.
//
// eBay sender `x-ebay-signature` som en base64-encodet JSON-streng:
//   { "alg": "ed25519" | "RSA" | "ECDSA",
//     "kid": "<key-id>",
//     "signature": "<base64-signature>",
//     "digest": "SHA-256" }
//
// Public key hentes fra Notification API:
//   GET https://api.ebay.com/commerce/notification/v1/public_key/{kid}
//   ⇒ { key: "<DER/PEM-body>", algorithm: "ed25519"|"RSA"|"ECDSA",
//        digest: "SHA-256" }
//
// Signaturen er beregnet over rå request-body. Vi cacher key pr. kid
// (på tvers av kanaler — eBays kid-er er globalt unike) og prøver på
// nytt opp til 3 ganger ved transient feil mot Notification API.

import { createPublicKey, verify as cryptoVerify, type KeyObject } from "crypto";
import type { Channel } from "@shared/schema";
import { logger } from "../../logger";
import {
  channelConnectorId,
  getCachedToken,
  loadSecrets,
  marketplaceFetch,
  settingOrNull,
} from "./marketplace-base";

const TAG = "EbaySignature";

export interface ParsedEbaySignature {
  alg: string;
  kid: string;
  signature: Buffer;
  digest: string;
}

interface CachedKey {
  key: KeyObject;
  algorithm: string;
  expiresAt: number;
}

const PUBLIC_KEY_TTL_MS = 6 * 60 * 60 * 1000; // 6 timer
const keyCache = new Map<string, CachedKey>();

/** Eksportert for tester. */
export function _clearEbayKeyCacheForTests(): void {
  keyCache.clear();
}

/** Parser `x-ebay-signature`-header. Returnerer null hvis ugyldig format. */
export function parseEbaySignatureHeader(header: string | undefined): ParsedEbaySignature | null {
  if (!header || typeof header !== "string") return null;
  let json: unknown;
  try {
    const decoded = Buffer.from(header, "base64").toString("utf8");
    json = JSON.parse(decoded);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const obj = json as Record<string, unknown>;
  const alg = typeof obj.alg === "string" ? obj.alg : null;
  const kid = typeof obj.kid === "string" ? obj.kid : null;
  const sig = typeof obj.signature === "string" ? obj.signature : null;
  const digest = typeof obj.digest === "string" ? obj.digest : "SHA-256";
  if (!alg || !kid || !sig) return null;
  let signature: Buffer;
  try {
    signature = Buffer.from(sig, "base64");
  } catch {
    return null;
  }
  if (signature.length === 0) return null;
  return { alg, kid, signature, digest };
}

function endpointFor(channel: Channel) {
  const sandbox = settingOrNull(channel, "sandbox") === "true"
    || (channel.settings as Record<string, unknown> | null)?.sandbox === true;
  return {
    api: sandbox ? "https://api.sandbox.ebay.com" : "https://api.ebay.com",
    auth: sandbox ? "https://api.sandbox.ebay.com/identity/v1/oauth2/token" : "https://api.ebay.com/identity/v1/oauth2/token",
  };
}

/**
 * Henter application-token (client_credentials) for å kalle
 * Notification API. Bruker samme token-cache som adapteret, men med
 * egen cache-key for å unngå kollisjon med user-token-en.
 */
async function getEbayApplicationToken(channel: Channel): Promise<string> {
  return getCachedToken(`ebay-app:${channel.id}`, async () => {
    const s = await loadSecrets(channel, ["client_id", "client_secret"]);
    if (!s.client_id || !s.client_secret) {
      throw new Error("eBay client_id/client_secret mangler for å hente notification public key");
    }
    const ep = endpointFor(channel);
    const basic = Buffer.from(`${s.client_id}:${s.client_secret}`).toString("base64");
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      scope: "https://api.ebay.com/oauth/api_scope",
    });
    const res = await marketplaceFetch<{ access_token: string; expires_in: number }>(ep.auth, {
      method: "POST",
      body,
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      channelType: channel.type,
      operation: "eBay application token",
    });
    return { token: res.data.access_token, expiresInSeconds: res.data.expires_in ?? 7200 };
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toPem(keyMaterial: string): string {
  const trimmed = keyMaterial.trim();
  if (trimmed.startsWith("-----BEGIN")) return trimmed;
  // eBays Notification API returnerer SPKI-base64 uten PEM-wrapper for
  // alle algoritmer (RSA, Ed25519, ECDSA) — derfor alltid
  // `PUBLIC KEY`-label (ikke `RSA PUBLIC KEY` som er PKCS#1).
  const base64 = trimmed.replace(/\s+/g, "");
  const lines = base64.match(/.{1,64}/g) ?? [base64];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----\n`;
}

/**
 * Henter public key for `kid` fra eBays Notification API. Cacher
 * resultatet i prosess-minne i ~6 timer. Prøver på nytt med
 * exponential backoff ved 5xx/network-feil (eBay roterer nøkler
 * jevnlig, så et lite vindu med flap er normalt).
 */
export async function fetchEbayPublicKey(channel: Channel, kid: string): Promise<CachedKey> {
  const cacheKey = `${channel.id}:${kid}`;
  const cached = keyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const ep = endpointFor(channel);
  let lastErr: unknown = null;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const token = await getEbayApplicationToken(channel);
      const res = await marketplaceFetch<{ key: string; algorithm?: string; digest?: string }>(
        `${ep.api}/commerce/notification/v1/public_key/${encodeURIComponent(kid)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          channelType: channel.type,
          operation: `eBay public_key ${kid}`,
        },
      );
      const algorithm = (res.data.algorithm ?? "RSA").toUpperCase();
      const pem = toPem(res.data.key, algorithm);
      const key = createPublicKey(pem);
      const entry: CachedKey = { key, algorithm, expiresAt: Date.now() + PUBLIC_KEY_TTL_MS };
      keyCache.set(cacheKey, entry);
      return entry;
    } catch (err) {
      lastErr = err;
      logger.warn(TAG, "henting av eBay public key feilet — prøver igjen", {
        channelId: channel.id,
        kid,
        attempt,
        error: String(err instanceof Error ? err.message : err),
      });
      if (attempt < maxAttempts) {
        await sleep(250 * Math.pow(2, attempt - 1));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("eBay public key kunne ikke hentes");
}

/**
 * Verifiserer en innkommende eBay-webhook. Returnerer `ok: true` ved
 * gyldig signatur, ellers `ok: false` med en kort grunn.
 */
export async function verifyEbayWebhook(
  channel: Channel,
  rawBody: Buffer,
  signatureHeader: string | undefined,
): Promise<{ ok: boolean; reason?: string }> {
  const parsed = parseEbaySignatureHeader(signatureHeader);
  if (!parsed) return { ok: false, reason: "ugyldig x-ebay-signature-header" };
  let keyEntry: CachedKey;
  try {
    keyEntry = await fetchEbayPublicKey(channel, parsed.kid);
  } catch (err) {
    return { ok: false, reason: `kunne ikke hente eBay public key (kid=${parsed.kid}): ${String(err instanceof Error ? err.message : err)}` };
  }
  return { ok: verifySignatureWithKey(parsed, keyEntry, rawBody), reason: `eBay JWS ${keyEntry.algorithm}` };
}

/** Eksportert for tester — verifiserer mot en allerede-hentet key. */
export function verifySignatureWithKey(
  parsed: ParsedEbaySignature,
  keyEntry: { key: KeyObject; algorithm: string },
  rawBody: Buffer,
): boolean {
  try {
    const alg = (parsed.alg || keyEntry.algorithm || "").toLowerCase();
    if (alg.includes("ed25519")) {
      return cryptoVerify(null, rawBody, keyEntry.key, parsed.signature);
    }
    // RSA (RS256) og ECDSA (ES256) bruker SHA-256 over rå body.
    return cryptoVerify("SHA256", rawBody, keyEntry.key, parsed.signature);
  } catch (err) {
    logger.warn(TAG, "signatur-verifisering kastet", { error: String(err instanceof Error ? err.message : err) });
    return false;
  }
}
