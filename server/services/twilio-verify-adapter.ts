// Twilio Verify-adapter (valgfri).
//
// I dag genererer sms-verification.ts egen 6-sifret kode og sender den via
// Twilio Messaging API (twilio.messages.create). Det fungerer, men Twilio
// Verify (et separat produkt) gir oss flere ting gratis:
//
//   - Smart routing (velger raskeste rute per land)
//   - Bedre delivery-rate i utlandet
//   - Innebygd rate-limit/brute-force-vern på provider-siden
//   - Voice-fallback hvis SMS feiler
//
// Denne adapteren wrapper Verify API-et og eksponerer to funksjoner som
// matcher mønsteret i sms-verification.ts. Hvis TWILIO_VERIFY_SERVICE_SID
// IKKE er satt, returnerer `isTwilioVerifyEnabled()` false og kalleren
// faller tilbake til den eksisterende custom-flyten.
//
// Verify lagrer ingen kode lokalt — Twilio holder state. Vi lagrer bare
// en `provider_sid` (Verification SID) i checkout_verifications-raden så
// vi kan slå opp på neste kall.

import { logger } from "../logger";

export function isTwilioVerifyEnabled(): boolean {
  return !!(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_VERIFY_SERVICE_SID
  );
}

export interface VerifyStartResult {
  ok: boolean;
  /** Twilio Verification SID — lagres lokalt og brukes ved /confirm. */
  verificationSid?: string;
  status?: string;
  error?: string;
}

export interface VerifyCheckResult {
  ok: boolean;
  /** Twilio's status: "approved" | "pending" | "canceled" osv. */
  status?: string;
  error?: string;
}

/**
 * Start en verifisering. Twilio sender SMS automatisk.
 */
export async function startTwilioVerification(phoneE164: string): Promise<VerifyStartResult> {
  if (!isTwilioVerifyEnabled()) return { ok: false, error: "verify_disabled" };
  try {
    const { default: twilio } = await import("twilio");
    const client = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!);
    const verification = await client.verify.v2
      .services(process.env.TWILIO_VERIFY_SERVICE_SID!)
      .verifications.create({ to: phoneE164, channel: "sms" });
    return { ok: true, verificationSid: verification.sid, status: verification.status };
  } catch (err) {
    logger.error("TwilioVerify", "start failed", {
      phone: phoneE164,
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, error: String(err) };
  }
}

/**
 * Sjekk en kode mot Twilio Verify. ok=true når status = "approved".
 */
export async function checkTwilioVerification(phoneE164: string, code: string): Promise<VerifyCheckResult> {
  if (!isTwilioVerifyEnabled()) return { ok: false, error: "verify_disabled" };
  try {
    const { default: twilio } = await import("twilio");
    const client = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!);
    const check = await client.verify.v2
      .services(process.env.TWILIO_VERIFY_SERVICE_SID!)
      .verificationChecks.create({ to: phoneE164, code });
    return { ok: check.status === "approved", status: check.status };
  } catch (err) {
    // Twilio returnerer 404 hvis koden er feil eller utløpt — det er ikke
    // en server-feil, så vi logger som info, ikke error.
    logger.info("TwilioVerify", "check failed", {
      phone: phoneE164,
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, error: String(err) };
  }
}
