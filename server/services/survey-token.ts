// HMAC-signering av engangs-invitasjons-tokens for undersøkelser
// Følger samme mønster som referral-token.ts: tokenId + sig
// med base64url. Bruker eget secret-felt (SURVEY_TOKEN_SECRET) med
// fallback til SESSION_SECRET.

import crypto from "crypto";

function getSecret(): string {
  const explicit = process.env.SURVEY_TOKEN_SECRET ?? process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SURVEY_TOKEN_SECRET (eller SESSION_SECRET) må være satt i produksjon");
  }
  // Kun tillatt i test/dev — bygges fra prosess-pid for å unngå at en
  // statisk fallback-verdi noensinne brukes på tvers av miljøer.
  return `dev-survey-secret-${process.pid}-${process.platform}`;
}

function sign(tokenId: string): string {
  return crypto
    .createHmac("sha256", getSecret())
    .update(`survey:${tokenId}`)
    .digest("base64url")
    .slice(0, 32);
}

/** Lager et nytt token-par (id, public-token). Public-token-en er det
 *  vi setter i invitasjons-URL-en: `${tokenId}.${signature}`. */
export function createSurveyToken(): { tokenId: string; token: string } {
  const tokenId = crypto.randomUUID().replace(/-/g, "");
  const sig = sign(tokenId);
  return { tokenId, token: `${tokenId}.${sig}` };
}

/** Returnerer tokenId hvis signaturen er gyldig, ellers null. */
export function verifySurveyToken(token: string | null | undefined): string | null {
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
