// Task #2695 — Minimalt RFC 6238 TOTP-bibliotek (HMAC-SHA1, 6 sifre, 30s).
// Vi unngår eksterne avhengigheter (otplib/speakeasy) ved å implementere
// algoritmen direkte mot Node `crypto`. Holdes bevisst lite så det er lett
// å revidere. Brukes for 2FA-steg-opp etter SSO-pålogging.
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateBase32Secret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("invalid_base32_char");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function counterToBuffer(counter: number): Buffer {
  // 64-bit big-endian counter — JS-tall holder helt opp til ~9e15 unix-sek,
  // som er langt ut over praktisk levetid for denne koden.
  const buf = Buffer.alloc(8);
  let n = counter;
  for (let i = 7; i >= 0; i--) {
    buf[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return buf;
}

export function generateTotp(secretBase32: string, atUnixSec?: number, period = 30, digits = 6): string {
  const t = Math.floor((atUnixSec ?? Math.floor(Date.now() / 1000)) / period);
  const key = base32Decode(secretBase32);
  const hmac = createHmac("sha1", key).update(counterToBuffer(t)).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return (code % mod).toString().padStart(digits, "0");
}

// Validerer en innsendt kode mot et ±1-vindu (90 sek totalt) for å være
// snill mot klokke-skew. Bruker timingSafeEqual for å unngå tidsanalyse.
export function verifyTotp(secretBase32: string, code: string, opts: { window?: number; period?: number; digits?: number; atUnixSec?: number } = {}): boolean {
  const window = opts.window ?? 1;
  const period = opts.period ?? 30;
  const digits = opts.digits ?? 6;
  const cleaned = (code || "").replace(/\s+/g, "");
  if (!/^\d+$/.test(cleaned) || cleaned.length !== digits) return false;
  const now = opts.atUnixSec ?? Math.floor(Date.now() / 1000);
  for (let dt = -window; dt <= window; dt++) {
    const expected = generateTotp(secretBase32, now + dt * period, period, digits);
    try {
      const a = Buffer.from(expected);
      const b = Buffer.from(cleaned);
      if (a.length === b.length && timingSafeEqual(a, b)) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

// Bygger en otpauth://-URL som kan kodes til QR for Google Authenticator,
// 1Password, Authy osv. Issuer/account havner i navnet brukeren ser.
export function buildOtpAuthUrl(args: { secretBase32: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${args.issuer}:${args.account}`);
  const params = new URLSearchParams({
    secret: args.secretBase32,
    issuer: args.issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
