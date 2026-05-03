import crypto from "crypto";

function getSecret(): string {
  return process.env.REFERRAL_TOKEN_SECRET
    ?? process.env.SESSION_SECRET
    ?? "dev-only-referral-secret-change-me";
}

export function signReferralToken(orderId: string): string {
  return crypto
    .createHmac("sha256", getSecret())
    .update(`referral:${orderId}`)
    .digest("base64url")
    .slice(0, 32);
}

export function verifyReferralToken(orderId: string, token: string): boolean {
  if (!orderId || !token) return false;
  const expected = signReferralToken(orderId);
  if (token.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(token));
  } catch {
    return false;
  }
}
