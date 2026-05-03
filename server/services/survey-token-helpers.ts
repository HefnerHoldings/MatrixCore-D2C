// Hjelpe-funksjon: rekonstruér public-token-strengen fra et lagret tokenId.
// Holdes i egen fil for å unngå sirkulær import med dispatcher-en.
import crypto from "crypto";

function getSecret(): string {
  const explicit = process.env.SURVEY_TOKEN_SECRET ?? process.env.SESSION_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SURVEY_TOKEN_SECRET (eller SESSION_SECRET) må være satt i produksjon");
  }
  return `dev-survey-secret-${process.pid}-${process.platform}`;
}

export function reconstructSurveyToken(tokenId: string): string {
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(`survey:${tokenId}`)
    .digest("base64url")
    .slice(0, 32);
  return `${tokenId}.${sig}`;
}
