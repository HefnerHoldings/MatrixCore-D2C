// HMAC-signert resume-token for åpne survey-tilbud.
// Samme mønster som survey-token.ts men med eget prefix slik at
// invitasjons- og resume-tokens ikke kan forveksles.

import crypto from "crypto";

function getSecret(): string {
  const explicit = process.env.SURVEY_TOKEN_SECRET ?? process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SURVEY_TOKEN_SECRET (eller SESSION_SECRET) må være satt i produksjon");
  }
  return `dev-survey-secret-${process.pid}-${process.platform}`;
}

function sign(tokenId: string): string {
  return crypto
    .createHmac("sha256", getSecret())
    .update(`survey_resume:${tokenId}`)
    .digest("base64url")
    .slice(0, 32);
}

export function createResumeToken(): { tokenId: string; token: string } {
  const tokenId = crypto.randomUUID().replace(/-/g, "");
  return { tokenId, token: `${tokenId}.${sign(tokenId)}` };
}

export function reconstructResumeToken(tokenId: string): string {
  return `${tokenId}.${sign(tokenId)}`;
}

export function verifyResumeToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [tokenId, sig] = parts;
  if (!tokenId || !sig) return null;
  const expected = sign(tokenId);
  if (expected.length !== sig.length) return null;
  try {
    const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
    return ok ? tokenId : null;
  } catch {
    return null;
  }
}
