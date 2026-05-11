// Task #2006 (RR-4) — Signerte tokens for kunde-vendt retur-status-side.
//
// Vi har ingen `jsonwebtoken` i dependency-treet. I stedet bruker vi en
// minimalistisk JWT-lignende token-format med HMAC-SHA256:
//
//   base64url(headerJson) + "." + base64url(payloadJson) + "." +
//     base64url(hmacSha256(header.payload, secret))
//
// Payload: { wid: <withdrawalRequestId>, exp: <unix-seconds>, iat: <unix-seconds> }
//
// Token har 30 dagers gyldighet (matcher resten av RR-4-spec). Hvis
// `STOREFRONT_RETURN_TOKEN_SECRET` ikke er satt faller vi tilbake til
// `SESSION_SECRET` for å unngå at funksjonen breaker dev-miljø — men
// vi logger en warn da prod ALLTID skal ha en dedikert secret.

import crypto from "crypto";
import { logger } from "../logger";

const TAG = "ReturnStatusToken";
const TOKEN_TTL_DAYS = 30;

function getSecret(): string {
  const dedicated = process.env.STOREFRONT_RETURN_TOKEN_SECRET;
  if (dedicated && dedicated.length >= 16) return dedicated;
  const session = process.env.SESSION_SECRET;
  if (session && session.length >= 16) {
    logger.warn(TAG, "STOREFRONT_RETURN_TOKEN_SECRET ikke satt — bruker SESSION_SECRET som fallback");
    return session;
  }
  // Fail-closed: i prod/staging KREVER vi en ekte secret. Tokens autoriserer
  // tilgang til retur-statusen for en kunde — en hardkodet fallback ville
  // gjort dem trivielt forfalskbare hvis miljøet er feil-konfigurert.
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "STOREFRONT_RETURN_TOKEN_SECRET (eller SESSION_SECRET ≥ 16 tegn) MÅ være satt i produksjon — " +
        "uten dette kan retur-status-tokens forfalskes.",
    );
  }
  // Bare for lokal `npm run dev` / vitest — krever eksplisitt opt-in
  // via NODE_ENV !== "production". Logger warn så det ikke blir oversett.
  logger.warn(TAG, "Bruker dev-default secret (kun NODE_ENV != production). Sett STOREFRONT_RETURN_TOKEN_SECRET.");
  return "dev-return-status-token-secret-do-not-use-in-prod";
}

function b64url(buf: Buffer | string): string {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return b.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const std = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(std, "base64");
}

export interface ReturnStatusTokenPayload {
  wid: string;
  iat: number;
  exp: number;
}

export function issueReturnStatusToken(withdrawalId: string, ttlDays = TOKEN_TTL_DAYS): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: ReturnStatusTokenPayload = {
    wid: withdrawalId,
    iat: now,
    exp: now + ttlDays * 24 * 60 * 60,
  };
  const header = { alg: "HS256", typ: "RSTK" };
  const head = b64url(JSON.stringify(header));
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(
    crypto.createHmac("sha256", getSecret()).update(`${head}.${body}`).digest(),
  );
  return `${head}.${body}.${sig}`;
}

export function verifyReturnStatusToken(token: string):
  | { ok: true; payload: ReturnStatusTokenPayload }
  | { ok: false; error: "malformed" | "bad_signature" | "expired" } {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return { ok: false, error: "malformed" };
    const [head, body, sig] = parts;
    const expected = b64url(
      crypto.createHmac("sha256", getSecret()).update(`${head}.${body}`).digest(),
    );
    // crypto.timingSafeEqual krever lik bytes-lengde
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, error: "bad_signature" };
    }
    const payload = JSON.parse(b64urlDecode(body).toString("utf8")) as ReturnStatusTokenPayload;
    if (!payload.wid || typeof payload.exp !== "number") {
      return { ok: false, error: "malformed" };
    }
    if (payload.exp * 1000 < Date.now()) {
      return { ok: false, error: "expired" };
    }
    return { ok: true, payload };
  } catch {
    return { ok: false, error: "malformed" };
  }
}

export function buildReturnStatusUrl(withdrawalId: string, opts?: { baseUrl?: string }): string {
  const base = (opts?.baseUrl ?? process.env.STOREFRONT_PUBLIC_URL ?? "").replace(/\/+$/, "");
  const token = issueReturnStatusToken(withdrawalId);
  return `${base}/retur/status/${token}`;
}
