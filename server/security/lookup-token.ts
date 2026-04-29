// One-time signed lookup tokens.
//
// Brukes av offentlige PII-endepunkter (`/api/order/lookup`) for å sikre at
// tokenet faktisk er utstedt fra checkout-flyten vår, ikke gjettet eller
// gjenbrukt. Token består av:
//   payload = base64url(JSON.stringify({ p, n, e }))   // purpose, nonce, exp
//   signature = base64url(HMAC_SHA256(secret, payload))
//   token = `${payload}.${signature}`
//
// Hver utstedelse er unik (random nonce). Verifikasjon sjekker signatur,
// utløp, valgfri binding (e-post-hash el.l.), og at tokenet ikke er brukt
// før (in-memory used-set som tømmes når TTL er passert).
//
// Designet bevisst lett: ingen DB-skriving — bulk-misbruk stoppes av
// rate-limit på `/api/order/lookup-token` + en gang-bruk-sjekken her.
import crypto from "crypto";

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 min — tokenet skal brukes raskt

interface TokenPayload {
  p: string;        // purpose, f.eks. "order-lookup"
  n: string;        // nonce
  e: number;        // exp epoch ms
  b?: string;       // optional binding (e.g. e-post-hash)
}

const usedTokens = new Map<string, number>(); // nonce -> exp epoch ms

setInterval(() => {
  const now = Date.now();
  for (const [nonce, exp] of usedTokens) {
    if (exp <= now) usedTokens.delete(nonce);
  }
}, 60 * 1000).unref?.();

function getSecret(): string {
  const secret =
    process.env.LOOKUP_TOKEN_SECRET ||
    process.env.SESSION_SECRET ||
    "";
  if (!secret) {
    // Hard-fail i prod, men gi dev-fallback så lokalt utviklingsoppsett
    // ikke krasjer før secrets er satt.
    if (process.env.NODE_ENV === "production") {
      throw new Error("LOOKUP_TOKEN_SECRET (eller SESSION_SECRET) må være satt i produksjon");
    }
    return "dev-only-lookup-token-secret-change-me";
  }
  return secret;
}

function b64u(buf: Buffer): string {
  return buf.toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function b64uDecode(s: string): Buffer {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Buffer.from(padded, "base64");
}

function sign(payload: string): string {
  return b64u(crypto.createHmac("sha256", getSecret()).update(payload).digest());
}

export function issueLookupToken(opts: {
  purpose: string;
  bind?: string | null;
  ttlMs?: number;
}): { token: string; expiresAt: number } {
  const exp = Date.now() + (opts.ttlMs ?? DEFAULT_TTL_MS);
  const payload: TokenPayload = {
    p: opts.purpose,
    n: crypto.randomBytes(12).toString("hex"),
    e: exp,
  };
  if (opts.bind) payload.b = opts.bind;
  const enc = b64u(Buffer.from(JSON.stringify(payload), "utf8"));
  const sig = sign(enc);
  return { token: `${enc}.${sig}`, expiresAt: exp };
}

export type LookupTokenVerification =
  | { ok: true; payload: TokenPayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" | "wrong_purpose" | "wrong_binding" | "already_used" };

export function verifyLookupToken(token: string, opts: {
  purpose: string;
  bind?: string | null;
}): LookupTokenVerification {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return { ok: false, reason: "malformed" };
  }
  const [enc, sig] = token.split(".");
  if (!enc || !sig) return { ok: false, reason: "malformed" };
  const expected = sign(enc);
  // Konstanttids-sammenligning.
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "bad_signature" };
  }
  let payload: TokenPayload;
  try {
    payload = JSON.parse(b64uDecode(enc).toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (payload.p !== opts.purpose) return { ok: false, reason: "wrong_purpose" };
  if (typeof payload.e !== "number" || payload.e < Date.now()) {
    return { ok: false, reason: "expired" };
  }
  if (opts.bind && payload.b !== opts.bind) {
    return { ok: false, reason: "wrong_binding" };
  }
  if (usedTokens.has(payload.n)) {
    return { ok: false, reason: "already_used" };
  }
  return { ok: true, payload };
}

// Markér token som brukt. Skal kalles ETTER vellykket verify når endepunktet
// faktisk har returnert sensitive data.
export function consumeLookupToken(token: string): void {
  if (!token || !token.includes(".")) return;
  const [enc] = token.split(".");
  try {
    const payload: TokenPayload = JSON.parse(b64uDecode(enc).toString("utf8"));
    if (payload?.n && typeof payload.e === "number") {
      usedTokens.set(payload.n, payload.e);
    }
  } catch {
    // ignore
  }
}

// Hjelper: stabil hash av e-post for token-binding. Bevisst kort så vi kan
// trygt putte den i URL-er (SMS) uten å avsløre hele e-posten.
export function emailBindingHash(email: string): string {
  const norm = email.trim().toLowerCase();
  return crypto.createHmac("sha256", getSecret()).update(`acr|${norm}`).digest("hex").slice(0, 16);
}
