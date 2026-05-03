// Signert engangs-token for proaktiv replenishment-prefill.
//
// Mønster speilet fra `referral-token.ts`: HMAC-SHA256 over
// `replenishment:<predictionId>` med en secret fra env. Vi koder
// predictionId-en inn i selve tokenet (`<id-base64url>.<hmac>`) slik at
// /forhandsfyll-ruten kan ta én enkelt :token-parameter.
//
// Idempotens og engangs-bruk: prediksjons-raden har `usedAt`. Klikk
// nummer to ser usedAt != null og avslår med "already_used". Selve
// HMAC-en er deterministisk per predictionId, så vi trenger ikke lagre
// tokenet i DB.

import crypto from "crypto";

function getSecret(): string {
  const secret =
    process.env.REPLENISHMENT_PREDICTION_SECRET
    ?? process.env.REFERRAL_TOKEN_SECRET
    ?? process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "REPLENISHMENT_PREDICTION_SECRET (or fallback REFERRAL_TOKEN_SECRET / SESSION_SECRET) "
      + "må være satt i produksjon — fail-closed for å beskytte engangs-tokenet.",
    );
  }
  return "dev-only-replenishment-secret-change-me";
}

function signature(predictionId: string): string {
  return crypto
    .createHmac("sha256", getSecret())
    .update(`replenishment:${predictionId}`)
    .digest("base64url")
    .slice(0, 32);
}

export function signPrefillToken(predictionId: string): string {
  if (!predictionId) throw new Error("predictionId required");
  const idPart = Buffer.from(predictionId, "utf8").toString("base64url");
  return `${idPart}.${signature(predictionId)}`;
}

export interface ParsedPrefillToken {
  predictionId: string;
}

export function verifyPrefillToken(token: string): ParsedPrefillToken | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [idPart, providedHmac] = parts;
  if (!idPart || !providedHmac) return null;
  let predictionId: string;
  try {
    predictionId = Buffer.from(idPart, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!predictionId) return null;
  const expected = signature(predictionId);
  if (providedHmac.length !== expected.length) return null;
  try {
    if (crypto.timingSafeEqual(Buffer.from(providedHmac), Buffer.from(expected))) {
      return { predictionId };
    }
  } catch {
    return null;
  }
  return null;
}
