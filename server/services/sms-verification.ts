// Task #225 — SmsVerificationService.
//
// SMS-koder for ordre-pipelinen. Bevisst separat fra `customer_login_codes`
// (som brukes for Min-side-innlogging) for å unngå mål-konflikt og at en
// person som kjører checkout overskriver sin egen innloggings-kode.
//
// - 6-sifret kode, bcrypt-hash, 10 minutter TTL, max 5 forsøk
// - Rate-limit per phone: 60 sek mellom forsøk, 3 koder per 30 min
// - Rate-limit per IP: 5 phones per time
// - SMS-tekst: "Din matrixCORE-bekreftelseskode er XXXXXX. Gyldig i 10
//   minutter. Ikke del koden."
import { db } from "../db";
import { eq, and, gt, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import {
  checkoutVerifications,
  checkoutAttempts,
  type CheckoutVerification,
} from "@shared/schema/checkout";
import { customers } from "@shared/schema/orders";
import { logger } from "../logger";
import { normalizePhone } from "../checkout/normalize";
import {
  isTwilioVerifyEnabled,
  startTwilioVerification,
  checkTwilioVerification,
} from "./twilio-verify-adapter";

const CODE_TTL_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const PHONE_COOLDOWN_MS = 60 * 1000;
const PHONE_DAILY_WINDOW_MS = 30 * 60 * 1000;
const PHONE_DAILY_LIMIT = 3;
const IP_PHONES_WINDOW_MS = 60 * 60 * 1000;
const IP_PHONES_LIMIT = 5;
const VERIFICATION_BYPASS_DAYS = 90;

export interface RequestInput {
  phone: string;
  orderDraftId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  // Task #3100 — ISO-3166 alpha-2 marked-kode brukes som default-land
  // når input-telefonen er på lokalt format uten +/00-prefiks, slik at
  // SE/DK/FI-kunder også får et E.164-nummer.
  marketCode?: string | null;
}

export type RequestResult =
  | { ok: true; verificationId: string; phoneMasked: string; expiresInSec: number }
  | { ok: false; code: "rate_limited" | "blacklisted" | "sms_failed"; reason?: string };

export interface ConfirmInput {
  verificationId: string;
  code: string;
  ipAddress: string | null;
}

export type ConfirmResult =
  | { ok: true; token: string; phone: string }
  | { ok: false; code: "not_found" | "expired" | "max_attempts" | "wrong_code" };

function generateCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function maskPhone(phone: string): string {
  if (!phone || phone.length < 4) return phone;
  return phone.slice(0, 4) + " " + "*".repeat(Math.max(0, phone.length - 8)) + " " + phone.slice(-4);
}

async function logAttempt(kind: string, ip: string | null, phone: string | null, outcome: string, reason?: string): Promise<void> {
  try {
    await db.insert(checkoutAttempts).values({ attemptKind: kind, ipAddress: ip, phone, outcome, reason: reason ?? null });
  } catch {
    // Audit-tabellen kan ikke kollapse hovedflyten.
  }
}

async function checkRateLimits(phone: string, ip: string | null): Promise<{ ok: true } | { ok: false; reason: string }> {
  // Phone cooldown 60s
  const cooldownCutoff = new Date(Date.now() - PHONE_COOLDOWN_MS);
  const recent = await db
    .select({ id: checkoutVerifications.id })
    .from(checkoutVerifications)
    .where(and(eq(checkoutVerifications.phone, phone), gt(checkoutVerifications.createdAt, cooldownCutoff)))
    .limit(1);
  if (recent.length > 0) return { ok: false, reason: "Vent 60 sekunder før du ber om ny kode" };

  // Phone daily limit 3 / 30 min
  const dailyCutoff = new Date(Date.now() - PHONE_DAILY_WINDOW_MS);
  const dailyCount = (await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM checkout_verifications
    WHERE phone = ${phone} AND created_at > ${dailyCutoff}
  `)).rows[0] as { c: number } | undefined;
  if ((dailyCount?.c ?? 0) >= PHONE_DAILY_LIMIT) {
    return { ok: false, reason: `Maks ${PHONE_DAILY_LIMIT} koder per ${Math.round(PHONE_DAILY_WINDOW_MS / 60000)} min` };
  }

  // IP-limit: 5 unike phones per time
  if (ip) {
    const ipCutoff = new Date(Date.now() - IP_PHONES_WINDOW_MS);
    const ipCount = (await db.execute(sql`
      SELECT COUNT(DISTINCT phone)::int AS c FROM checkout_verifications
      WHERE ip_address = ${ip} AND created_at > ${ipCutoff}
    `)).rows[0] as { c: number } | undefined;
    if ((ipCount?.c ?? 0) >= IP_PHONES_LIMIT) {
      return { ok: false, reason: `For mange telefoner fra denne IP-en` };
    }
  }
  return { ok: true };
}

export async function requestVerificationCode(input: RequestInput): Promise<RequestResult> {
  const phone = normalizePhone(input.phone, input.marketCode);
  if (!phone) {
    await logAttempt("sms_request", input.ipAddress, null, "rate_limited", "invalid_phone");
    return { ok: false, code: "rate_limited", reason: "Ugyldig telefonnummer" };
  }

  const limit = await checkRateLimits(phone, input.ipAddress);
  if (!limit.ok) {
    await logAttempt("sms_request", input.ipAddress, phone, "rate_limited", limit.reason);
    return { ok: false, code: "rate_limited", reason: limit.reason };
  }

  // Hvis Twilio Verify er konfigurert lar vi Twilio holde state og sende
  // SMS-en. Vi lagrer bare verification-id-en deres i providerSid-feltet
  // (gjenbruker confirmationToken-kolonnen som transport-felt — den er
  // allerede satt for å holde en opaque streng). Lokal codeHash settes
  // til en sentinel slik at confirmVerificationCode kan rute riktig.
  const useTwilioVerify = isTwilioVerifyEnabled();

  const code = useTwilioVerify ? "" : generateCode();
  const codeHash = useTwilioVerify ? "twilio-verify" : await bcrypt.hash(code, 10);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  let smsSent = false;
  let verifySid: string | null = null;

  if (useTwilioVerify) {
    const result = await startTwilioVerification(phone);
    if (result.ok && result.verificationSid) {
      smsSent = true;
      verifySid = result.verificationSid;
    } else {
      logger.error("SmsVerification", "Twilio Verify start failed", {
        phone,
        error: result.error,
      });
    }
  }

  const [row] = await db
    .insert(checkoutVerifications)
    .values({
      phone,
      orderDraftId: input.orderDraftId ?? null,
      codeHash,
      status: "pending",
      attempts: 0,
      expiresAt,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      // Lagrer Twilio Verify SID i confirmationToken-feltet så
      // confirmVerificationCode kan finne det igjen. Konsumeres ikke før
      // brukeren har tastet inn riktig kode.
      confirmationToken: verifySid,
    })
    .returning({ id: checkoutVerifications.id });

  if (!useTwilioVerify) {
    // Custom-flyt: vi sender vår egen SMS via Twilio Messaging API.
    const text = `Din matrixCORE-bekreftelseskode er ${code}. Gyldig i 10 minutter. Ikke del koden.`;
    try {
      const { default: twilioMod } = await import("twilio");
      const twilioClient = twilioMod(process.env.TWILIO_ACCOUNT_SID ?? "", process.env.TWILIO_AUTH_TOKEN ?? "");
      const fromNumber = process.env.TWILIO_PHONE_NUMBER ?? "";
      const { blockTwilioSend } = await import("../lib/outbound-guard");
      if (process.env.NODE_ENV === "production" && fromNumber && !blockTwilioSend(phone)) {
        await twilioClient.messages.create({ body: text, from: fromNumber, to: phone });
        smsSent = true;
      } else {
        logger.info("SmsVerification", `[DEV] Verification code for ${phone}: ${code}`);
        smsSent = true;
      }
    } catch (err) {
      logger.error("SmsVerification", "Twilio send failed", {
        phone,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (!smsSent) {
    await logAttempt("sms_request", input.ipAddress, phone, "rate_limited", "sms_provider_failed");
    return { ok: false, code: "sms_failed", reason: "Kunne ikke sende SMS — prøv igjen" };
  }

  await logAttempt("sms_request", input.ipAddress, phone, "allowed");
  return {
    ok: true,
    verificationId: row.id,
    phoneMasked: maskPhone(phone),
    expiresInSec: Math.floor(CODE_TTL_MS / 1000),
  };
}

export async function confirmVerificationCode(input: ConfirmInput): Promise<ConfirmResult> {
  const rows = await db
    .select()
    .from(checkoutVerifications)
    .where(eq(checkoutVerifications.id, input.verificationId))
    .limit(1);
  const row = rows[0] as CheckoutVerification | undefined;
  if (!row) {
    await logAttempt("sms_confirm", input.ipAddress, null, "rate_limited", "not_found");
    return { ok: false, code: "not_found" };
  }
  if (row.status !== "pending") {
    return { ok: false, code: row.status === "expired" ? "expired" : "not_found" };
  }
  if (row.expiresAt < new Date()) {
    await db.update(checkoutVerifications).set({ status: "expired" }).where(eq(checkoutVerifications.id, row.id));
    return { ok: false, code: "expired" };
  }
  if ((row.attempts ?? 0) >= MAX_ATTEMPTS) {
    await db.update(checkoutVerifications).set({ status: "cancelled" }).where(eq(checkoutVerifications.id, row.id));
    return { ok: false, code: "max_attempts" };
  }

  const cleanCode = String(input.code ?? "").trim();

  // Twilio Verify-rad: row.codeHash === "twilio-verify". Sjekk koden mot
  // Twilio i stedet for bcrypt — Twilio holder state og rate-limit selv.
  let ok: boolean;
  if (row.codeHash === "twilio-verify") {
    const verifyResult = await checkTwilioVerification(row.phone, cleanCode);
    ok = verifyResult.ok;
  } else {
    ok = await bcrypt.compare(cleanCode, row.codeHash);
  }

  if (!ok) {
    await db
      .update(checkoutVerifications)
      .set({ attempts: (row.attempts ?? 0) + 1 })
      .where(eq(checkoutVerifications.id, row.id));
    await logAttempt("sms_confirm", input.ipAddress, row.phone, "rate_limited", "wrong_code");
    return { ok: false, code: "wrong_code" };
  }

  const token = crypto.randomBytes(24).toString("hex");
  const tokenExpires = new Date(Date.now() + TOKEN_TTL_MS);
  await db
    .update(checkoutVerifications)
    .set({
      status: "consumed",
      consumedAt: new Date(),
      confirmationToken: token,
      confirmationTokenExpiresAt: tokenExpires,
    })
    .where(eq(checkoutVerifications.id, row.id));

  // Bypass i 90 dager for kjent kunde
  try {
    const cust = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.phone, row.phone))
      .limit(1);
    if (cust[0]) {
      const bypass = new Date(Date.now() + VERIFICATION_BYPASS_DAYS * 24 * 60 * 60 * 1000);
      await db
        .update(customers)
        .set({ lastVerifiedAt: new Date(), verificationBypassUntil: bypass })
        .where(eq(customers.id, cust[0].id));
    }
  } catch (err) {
    logger.warn("SmsVerification", "Failed to mark customer verified", {
      phone: row.phone,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  await logAttempt("sms_confirm", input.ipAddress, row.phone, "allowed");
  return { ok: true, token, phone: row.phone };
}

/**
 * Brukes av CheckoutPipeline for å verifisere at et token er gyldig
 * og knyttet til den faktiske telefonen som ordren bruker.
 */
export async function consumeConfirmationToken(
  token: string,
  expectedPhone: string,
  marketCode?: string | null,
): Promise<{ ok: boolean }> {
  if (!token) return { ok: false };
  // Task #3100 — bruk samme marked-default som checkout-pipelinen, slik
  // at lokale SE/DK/FI-numre matcher den E.164-versjonen vi lagret ved
  // request-tidspunktet.
  const phone = normalizePhone(expectedPhone, marketCode);
  const rows = await db
    .select()
    .from(checkoutVerifications)
    .where(and(eq(checkoutVerifications.confirmationToken, token), eq(checkoutVerifications.phone, phone)))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false };
  if (!row.confirmationTokenExpiresAt || row.confirmationTokenExpiresAt < new Date()) return { ok: false };
  return { ok: true };
}

/**
 * Sjekker om en kunde har gyldig verifiserings-bypass (90 dager).
 */
export async function hasValidBypass(phone: string): Promise<boolean> {
  const phoneN = normalizePhone(phone);
  if (!phoneN) return false;
  const rows = await db
    .select({ until: customers.verificationBypassUntil })
    .from(customers)
    .where(eq(customers.phone, phoneN))
    .limit(1);
  const until = rows[0]?.until;
  if (!until) return false;
  return until > new Date();
}
