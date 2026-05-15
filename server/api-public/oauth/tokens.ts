// Token-helpere for OAuth 2.0. Tokens er ugjennomsiktige random-strenger
// med prefix `mco_at_…` (access) og `mco_rt_…` (refresh). Kun SHA-256-
// hash lagres i DB.
import { createHash, randomBytes } from "crypto";

export const ACCESS_TOKEN_PREFIX = "mco_at_";
export const REFRESH_TOKEN_PREFIX = "mco_rt_";
export const CLIENT_ID_PREFIX = "mco_cid_";
export const CLIENT_SECRET_PREFIX = "mco_csec_";

// Levetider (sekunder).
export const ACCESS_TOKEN_TTL_S = 3600;          // 1 time
export const REFRESH_TOKEN_TTL_S = 30 * 24 * 3600; // 30 dager
export const AUTH_CODE_TTL_S = 600;              // 10 min

export function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function generateAccessToken(): { raw: string; hash: string } {
  const raw = `${ACCESS_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { raw, hash: sha256Hex(raw) };
}

export function generateRefreshToken(): { raw: string; hash: string } {
  const raw = `${REFRESH_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { raw, hash: sha256Hex(raw) };
}

export function generateAuthorizationCode(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: sha256Hex(raw) };
}

export function generateClientId(): string {
  return `${CLIENT_ID_PREFIX}${randomBytes(12).toString("base64url")}`;
}

export function generateClientSecret(): { raw: string; hash: string } {
  const raw = `${CLIENT_SECRET_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { raw, hash: sha256Hex(raw) };
}

export function isAccessToken(raw: string | null | undefined): boolean {
  return typeof raw === "string" && raw.startsWith(ACCESS_TOKEN_PREFIX);
}

// PKCE-verifier: S256 = base64url(sha256(verifier))
export function verifyPkce(
  verifier: string,
  challenge: string,
  method: string,
): boolean {
  if (method === "plain") return verifier === challenge;
  if (method === "S256") {
    const computed = createHash("sha256").update(verifier).digest("base64url");
    return computed === challenge;
  }
  return false;
}

// Constant-time string compare (forhindrer timing-leak ved secret-sjekk).
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
