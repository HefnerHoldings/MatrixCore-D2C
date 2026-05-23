// Task #225 — CheckoutPipeline.create(orderInput)
//
// Sentral funksjon som kjører hele sekvensen for én ordre:
//   1.  bot-vern v1            honeypot, submit-tid, IP/phone rate-limit
//   2.  validering             zod-schema mot input
//   3.  normalisering          phone/email/address/name
//   4.  policy-resolve         checkout-type + tillatte betalingsmetoder
//   5.  identitets-graf-record noder + kanter, mutasjons-signaler
//   6.  blacklist + geo        legges til av identity-graf
//   7.  basis-fraud-score      runFraudCheck (legges på toppen)
//   8.  SMS-verifiserings-policy  → 422 hvis kreves og ikke verifisert
//   9.  kreditt-sjekk (faktura) → 422 hvis blokk + fallback, 403 hvis ikke
//   10. fraud-blokk            score 91+ → 403, kun forskuddsbetalings-PSP
//   11. consents + fingerprint
//   12. ordre-opprettelse + identity-edges
//   13. tracking-gate-status   sett basert på score-bånd
//   14. respons                {ok, orderId, trackingGateStatus, requirePsp?}
import { z } from "zod";
import { db } from "../db";
import { eq, sql, and, gt } from "drizzle-orm";
import {
  checkoutAttempts,
  orderFingerprints,
  type TrackingGateStatus,
  type OrderVerificationStatus,
} from "@shared/schema/checkout";
import { customerConsents } from "@shared/schema/fronts";
import { orders, customers, type InsertOrder, type InsertCustomer } from "@shared/schema/orders";
import { runFraudCheck } from "../fraud-engine";
import { evaluateBehavioralRisk } from "./behavior-engine";
import { recordOrderAndEvaluate } from "./identity-graph";
import { evaluateCredit } from "./credit-policy";
import { hasValidBypass, consumeConfirmationToken } from "./sms-verification";
import { gateStatusForScore } from "./tracking-dispatcher";
import { getFraudThresholds } from "./fraud-policy";
import { resolveCheckoutPolicy } from "../checkout/policy";
import { normalizePhone, normalizeEmail, isValidE164 } from "../checkout/normalize";
import { logger } from "../logger";
import { storage } from "../storage";
import { DiscountPerCustomerLimitError } from "../storage/system";

// Task #1758 — terskler hentes nå fra `system_settings.fraud_thresholds` via
// `getFraudThresholds()`. Snapshot tas én gang per pipeline-kjøring så alle
// gates (FINAL_BLOCK_SCORE-grenen, REVIEW_BAND_MIN-grenen og dispatcher-
// gate) bruker samme verdier. Defaults beholdes som fallback.
const MIN_SUBMIT_MS = 3000;
const RATE_LIMIT_IP_PER_MIN = 10;
const RATE_LIMIT_PHONE_PER_HOUR = 5;

export const checkoutSubmitSchema = z.object({
  // Identitet
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().min(5).max(30),
  address: z.string().min(2).max(200),
  zipCode: z.string().min(2).max(10),
  city: z.string().min(1).max(100),
  // Task #1944 — B2B-felter. Sendes valgfritt fra storefront-checkout
  // når kunden har valgt "kjøp som bedrift". Brukes bare som lookup-
  // nøkkel for B2B-prislisten (resolvePriceListForCustomer matcher på
  // customerId først, deretter orgNumber). Snapshotes også på `orders`.
  companyName: z.string().max(200).nullable().optional(),
  orgNumber: z.string().max(20).nullable().optional(),
  // Forretning
  productId: z.string().nullable().optional(),
  marketCode: z.string().min(2).max(2).default("NO"),
  frontId: z.string().nullable().optional(),
  paymentMethod: z.enum(["invoice", "vipps", "card", "klarna", "stripe"]).default("invoice"),
  // Task #822 — valgt BNPL-produkt; revalideres mot front_bnpl_config + bnpl_methods
  // og audit-logges på checkout_attempts.metadata. Brukes ikke til å overstyre
  // paymentMethod (det er klienten som har valgt klarna/vipps som container).
  bnplMethod: z.enum(["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"]).nullable().optional(),
  orderAmount: z.number().int().positive(),
  currency: z.string().default("NOK"),
  // Task #821 — valutaen kunden så i kassen. Lagres som `display_currency`
  // på ordren så kvittering/admin kan vise opprinnelig valg, mens
  // `currency` (ovenfor) forblir bokført regnskapsvaluta.
  displayCurrency: z.string().nullable().optional(),
  // Task #881 — locale kunden så i kassen (nb-NO/en-GB/…). Lagres som
  // `display_locale` på ordren så ordre-bekreftelses-e-posten kan
  // formattere display-valutaen etter samme språk.
  displayLocale: z.string().min(2).max(10).nullable().optional(),
  items: z.array(z.object({
    productId: z.string().nullable().optional(),
    productName: z.string(),
    productSlug: z.string().nullable().optional(),
    sku: z.string().nullable().optional(),
    quantity: z.number().int().positive(),
    unitPrice: z.number().int().nonnegative(),
    // Task #1976 — Bundle-instans som denne linjen tilhører. Settes av
    // storefront når linjen er en del av en bundle, og brukes av
    // discount-scope=`bundle` til å begrense en kode til konkrete
    // bundles.id. Valgfritt — eksisterende klienter berøres ikke.
    bundleId: z.string().nullable().optional(),
    // Task #1977 — Bundle B-4: når raden kommer fra et bundle-kjøp,
    // bærer disse koblingen til bundlen + komponent-slot + variant-SKU.
    // Persisteres som-er på order_items slik at admin/refund/3PL kan
    // ekspandere kjøpet til komponenter etter ordreoppretting.
    parentBundleId: z.string().nullable().optional(),
    bundleInstanceId: z.string().nullable().optional(),
    bundleComponentId: z.string().nullable().optional(),
    variantSku: z.string().nullable().optional(),
  })).default([]),
  // Bot-vern + fingerprint
  honeypot: z.string().optional(),
  submitTimeMs: z.number().int().nonnegative().optional(),
  fingerprint: z.object({
    screenWidth: z.number().int().nullable().optional(),
    screenHeight: z.number().int().nullable().optional(),
    pixelRatio: z.number().int().nullable().optional(),
    timezone: z.string().nullable().optional(),
    language: z.string().nullable().optional(),
    canvasHash: z.string().nullable().optional(),
    audioHash: z.string().nullable().optional(),
    webglVendor: z.string().nullable().optional(),
    doNotTrack: z.boolean().optional(),
  }).partial().optional(),
  // Verifikasjon
  verificationToken: z.string().nullable().optional(),
  // Consents (samtykker)
  acceptTerms: z.boolean().default(false),
  acceptMarketing: z.boolean().default(false),
  termsVersionId: z.string().nullable().optional(),
  // Attribution
  utmSource: z.string().nullable().optional(),
  utmMedium: z.string().nullable().optional(),
  utmCampaign: z.string().nullable().optional(),
  utmTerm: z.string().nullable().optional(),
  utmContent: z.string().nullable().optional(),
  fbc: z.string().nullable().optional(),
  fbp: z.string().nullable().optional(),
  gclid: z.string().nullable().optional(),
  fbclid: z.string().nullable().optional(),
  visitorId: z.string().nullable().optional(),
  // Task #301 — analytics-sesjon-id (samme namespace som behaviorTracker
  // på frontend, ikke Express-cookien). Brukes til å slå opp adferds-
  // metrikker for denne checkout-økten.
  behaviorSessionId: z.string().nullable().optional(),
  referrer: z.string().nullable().optional(),
  landingPage: z.string().nullable().optional(),
  // Task #748 — kunde kan løse inn intern kreditt (kr) på dette kjøpet.
  // Server validerer mot ledger-saldo FØR ordren persisteres og reduserer
  // orderValue selv — vi stoler aldri på at frontend allerede har trukket
  // fra. Hvis kunden ber om mer kreditt enn de har tilgjengelig avvises
  // checkouten. Abonnement-fornyelser bruker en separat kanal og berøres
  // ikke av dette feltet.
  creditApplied: z.number().int().nonnegative().optional(),
  // Task #748 — verve-kode fanget på landingsside / via ?ref=. Når kunden
  // gjennomfører første ordre konverteres den (idempotent) og 100 kr i
  // intern kreditt utdeles til både verver og vervet kunde.
  referralCode: z.string().min(1).max(40).nullable().optional(),
  // Rå rabattkode; server slår opp, re-validerer og innløser atomisk
  // inne i ordre-transaksjonen.
  discountCode: z.string().min(1).max(50).nullable().optional(),
});

export type CheckoutSubmitInput = z.infer<typeof checkoutSubmitSchema>;

export interface CheckoutContext {
  ipAddress: string | null;
  ipCountry: string | null;
  userAgent: string | null;
  // Task #1534 — Hvilket kunde-segment fronten serverte for besøket
  // (lest fra `mc_segment`-cookien i checkout-routen). Brukes til å
  // inkrementere `campaign_pages.conversions_by_segment` etter at
  // ordren er opprettet, slik at CVR-rapporten kan vise ekte konvertering
  // pr segment.
  segment?: string | null;
}

export type CheckoutOutcome =
  | { ok: true; orderId: string; trackingGateStatus: TrackingGateStatus; verificationStatus: OrderVerificationStatus; requirePsp?: false }
  | { ok: false; httpStatus: 400 | 403 | 422 | 429; code: string; message: string; requirePsp?: boolean; providers?: string[]; verificationId?: string; phoneMasked?: string }
;

// ---------------------------------------------------------------------
// Bot-vern v1
// ---------------------------------------------------------------------
async function runBotChecks(input: CheckoutSubmitInput, ctx: CheckoutContext): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (input.honeypot) {
    return { ok: false, reason: "honeypot" };
  }
  if (input.submitTimeMs !== undefined && input.submitTimeMs < MIN_SUBMIT_MS) {
    return { ok: false, reason: "too_fast" };
  }
  // Rate-limit per IP (10/min) og per phone (5/hour)
  if (ctx.ipAddress) {
    const oneMinAgo = new Date(Date.now() - 60 * 1000);
    const ipCount = (await db.execute(sql`
      SELECT COUNT(*)::int AS c FROM checkout_attempts
      WHERE ip_address = ${ctx.ipAddress} AND attempt_kind = 'submit'
        AND created_at > ${oneMinAgo}
    `)).rows[0] as { c: number } | undefined;
    if ((ipCount?.c ?? 0) >= RATE_LIMIT_IP_PER_MIN) return { ok: false, reason: "ip_rate_limit" };
  }
  const phoneN = normalizePhone(input.phone, input.marketCode);
  if (phoneN) {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const phoneCount = (await db.execute(sql`
      SELECT COUNT(*)::int AS c FROM checkout_attempts
      WHERE phone = ${phoneN} AND attempt_kind = 'submit'
        AND created_at > ${oneHourAgo}
    `)).rows[0] as { c: number } | undefined;
    if ((phoneCount?.c ?? 0) >= RATE_LIMIT_PHONE_PER_HOUR) return { ok: false, reason: "phone_rate_limit" };
  }
  return { ok: true };
}

async function logAttempt(input: CheckoutSubmitInput, ctx: CheckoutContext, outcome: string, reason?: string): Promise<void> {
  try {
    await db.insert(checkoutAttempts).values({
      attemptKind: "submit",
      ipAddress: ctx.ipAddress,
      phone: normalizePhone(input.phone, input.marketCode) || null,
      outcome,
      reason: reason ?? null,
      metadata: { paymentMethod: input.paymentMethod, marketCode: input.marketCode, bnplMethod: input.bnplMethod ?? null } as Record<string, unknown>,
    });
  } catch {
    // audit-tabellen kan ikke kollapse hovedflyten
  }
}

// ---------------------------------------------------------------------
// SMS-verifiserings-policy
// ---------------------------------------------------------------------
async function shouldRequireVerification(args: {
  phone: string;
  customerId: string | null;
  orderAmount: number;
  fraudScore: number;
  identityFlags: string[];
  paymentMethod: string;
  policyAlwaysVerify?: boolean;
  frontId?: string | null;
}): Promise<boolean> {
  // Customer-bypass (90 dager)
  if (await hasValidBypass(args.phone)) return false;
  // Hvis policy alltid verifiser
  if (args.policyAlwaysVerify) return true;
  // Identitets-mutasjon → krever
  if (args.identityFlags.length > 0) return true;
  // Høy fraud-score → krever
  if (args.fraudScore >= 31) return true;
  // Stor sum → krever
  if (args.orderAmount >= 200000) return true; // 2000 NOK
  // Faktura-verifisering: hvis fronten har skrudd på `invoice_verification`
  // krever vi SMS-kode for ALLE fakturakjøp (ikke bare nye kunder). Bypass-
  // sjekken over hopper allerede over de som har vært verifisert siste 90
  // dager, så returnerende kunder slipper bryet.
  if (args.paymentMethod === "invoice" && args.frontId) {
    try {
      const { isFrontFeatureEnabled } = await import("./front-features");
      if (await isFrontFeatureEnabled(args.frontId, "invoice_verification")) {
        return true;
      }
    } catch {
      // Feil i feature-oppslag skal aldri blokkere checkout — vi faller
      // tilbake til original-policy under.
    }
  }
  // Faktura-fallback default: ny kunde → krever
  if (args.paymentMethod === "invoice" && !args.customerId) return true;
  return false;
}

// ---------------------------------------------------------------------
// Hovedmetoden
// ---------------------------------------------------------------------
export async function createCheckout(rawInput: unknown, ctx: CheckoutContext): Promise<CheckoutOutcome> {
  // 1+2) Validering
  const parsed = checkoutSubmitSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, httpStatus: 400, code: "validation_failed", message: parsed.error.issues[0]?.message ?? "invalid input" };
  }
  const input = parsed.data;

  // Bot-vern
  const bot = await runBotChecks(input, ctx);
  if (!bot.ok) {
    await logAttempt(input, ctx, bot.reason);
    if (bot.reason === "honeypot" || bot.reason === "too_fast") {
      // Silent reject — vi later som om det fungerte for å ikke gi feedback til botten
      return { ok: false, httpStatus: 400, code: "bot_rejected", message: "Skjemaet ble avvist." };
    }
    return { ok: false, httpStatus: 429, code: "rate_limited", message: "For mange forsøk. Vent litt og prøv igjen." };
  }

  // 3) Normalisering — Task #3100: alle telefon-numre lagres som E.164
  // (`+47…`, `+46…`). Ugyldig format avvises eksplisitt i stedet for å
  // få lagret i blandet format (som tidligere brøt SMS-verifisering).
  const phoneN = normalizePhone(input.phone, input.marketCode);
  if (!isValidE164(phoneN)) {
    await logAttempt(input, ctx, "validation_failed", "phone_not_e164");
    return {
      ok: false,
      httpStatus: 422,
      code: "phone_invalid",
      message: "Ugyldig telefonnummer. Skriv inn et gyldig nummer (f.eks. +47 99 88 77 66).",
    };
  }
  const emailN = normalizeEmail(input.email);

  // 4) Policy-resolve. Vi sender med ordrebeløp/linjer + et minimalt
  // server-utledet segment-sett (Task #822), slik at policy.bnplMethods
  // gjenspeiler ekte kvalifisering for denne ordren — ikke en åpen liste.
  const phoneNForSeg = phoneN || null;
  const segs: string[] = [];
  if (phoneNForSeg) {
    try {
      const r = await db.execute(sql`SELECT 1 FROM customers WHERE phone = ${phoneNForSeg} LIMIT 1`);
      if ((r.rows ?? []).length > 0) segs.push("authed", "returning");
    } catch {
      // segments-utledning er best-effort
    }
  }
  const policy = await resolveCheckoutPolicy({
    productId: input.productId ?? null,
    marketCode: input.marketCode,
    frontId: input.frontId ?? null,
    orderTotalMinor: input.orderAmount,
    orderLines: input.items.length,
    segments: segs.length > 0 ? segs : null,
  });
  if (!policy.allowedPaymentMethods.includes(input.paymentMethod)) {
    await logAttempt(input, ctx, "rate_limited", "payment_method_not_allowed");
    return { ok: false, httpStatus: 400, code: "payment_method_not_allowed", message: `Betalingsmetoden ${input.paymentMethod} er ikke tillatt for dette produktet.` };
  }

  // Task #822 — hvis kunden har valgt en BNPL-metode må vi revalidere
  // den mot front_bnpl_config (beløp/segmenter/linjer) og bnpl_methods-
  // featuren. Dette hindrer at en klient bare kan POST-e en hvilken som
  // helst BNPL-verdi forbi UI-policy-en.
  if (input.bnplMethod && input.frontId) {
    const eligible = policy.bnplMethods.map((b) => b.method);
    if (!eligible.includes(input.bnplMethod)) {
      await logAttempt(input, ctx, "rate_limited", `bnpl_not_eligible:${input.bnplMethod}`);
      return { ok: false, httpStatus: 400, code: "bnpl_not_eligible", message: `BNPL-metoden ${input.bnplMethod} er ikke tilgjengelig for denne ordren.` };
    }
  }

  // 5+6+7) Identitets-graf + basis-fraud (parallelt)
  // Vi bygger grafen FØR vi skriver ordre — først evaluering uten orderId,
  // så registrerer vi noder/kanter etter at ordre er opprettet (steg 12).
  const [graphPre, fraud] = await Promise.all([
    recordOrderAndEvaluate({
      orderId: null,
      customerId: null,
      phone: input.phone,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      address: input.address,
      zipCode: input.zipCode,
      city: input.city,
      ipCountry: ctx.ipCountry,
    }),
    runFraudCheck({
      phone: input.phone,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      address: input.address,
      zipCode: input.zipCode,
      city: input.city,
      ipAddress: ctx.ipAddress ?? undefined,
      paymentMethod: input.paymentMethod,
      orderValue: input.orderAmount,
      visitorId: input.visitorId ?? undefined,
    }),
  ]);

  // 7.5) Behavioral motor (Task #301) — leser signal_event_buffer +
  // behavioral_session_metrics, kobler regelmotor + signaturmatch og
  // returnerer ett 0–100-tall som vektes inn i totalScore.
  let behavioralScore = 0;
  let signatureMatchIds: string[] = [];
  let behavioralBreakdown: Record<string, unknown> | null = null;
  try {
    const behav = await evaluateBehavioralRisk({
      visitorId: input.visitorId ?? "anonymous",
      // Bruk den analytics-sesjon-id-en som behaviorTracker sender
      // til /api/tracking/behavior — ikke Express-session-cookien.
      sessionId: input.behaviorSessionId ?? null,
      ipAddress: ctx.ipAddress ?? null,
      email: input.email,
      phone: phoneN,
      fingerprintHash: input.fingerprint?.canvasHash ?? null,
      persist: true,
    });
    behavioralScore = behav.compositeScore;
    signatureMatchIds = behav.signatureMatchIds;
    behavioralBreakdown = behav.breakdown as unknown as Record<string, unknown>;
    if (behav.manualLabelOverride === "confirmed_fraud") {
      logger.warn("CheckoutPipeline", "Behavior override = confirmed_fraud", { visitorId: input.visitorId });
    }
  } catch (err) {
    logger.warn("CheckoutPipeline", "evaluateBehavioralRisk failed (soft)", { error: err instanceof Error ? err.message : String(err) });
  }

  // Behavioral-score vektes inn med 30 % i totalScore — så den kan
  // dytte en allerede høy score inn i review/blokk-bånd uten å overstyre
  // eksisterende grafsignaler. Holdes klippet til 0–100.
  const baseScore = (fraud.score ?? 0) + graphPre.scoreDelta;
  const totalScore = Math.max(0, Math.min(100, Math.round(baseScore + behavioralScore * 0.3)));
  const allFlags = [
    ...(fraud.flags ?? []),
    ...graphPre.flags,
    ...(behavioralScore >= 60 ? [`behavioral_high:${behavioralScore}`] : []),
    ...(signatureMatchIds.length > 0 ? [`signature_match:${signatureMatchIds.length}`] : []),
  ];

  // Hent eksisterende kunde for å sjekke bypass / customerId
  const existingCustomerRows = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, phoneN)).limit(1);
  const existingCustomerId = existingCustomerRows[0]?.id ?? null;

  // 8) SMS-verifiserings-policy
  const verifNeeded = await shouldRequireVerification({
    phone: input.phone,
    customerId: existingCustomerId,
    orderAmount: input.orderAmount,
    fraudScore: totalScore,
    identityFlags: graphPre.flags,
    paymentMethod: input.paymentMethod,
    frontId: input.frontId ?? null,
  });

  let verificationStatus: OrderVerificationStatus = verifNeeded ? "required" : "not_required";

  if (verifNeeded) {
    if (!input.verificationToken) {
      await logAttempt(input, ctx, "rate_limited", "verification_required");
      return {
        ok: false,
        httpStatus: 422,
        code: "verification_required",
        message: "SMS-bekreftelse kreves før ordren kan opprettes.",
      };
    }
    // Task #3100 — bruk allerede-normalisert E.164 (`phoneN`) + marked,
    // så SE/DK/FI-lokalt format matcher det som ble lagret ved request.
    const tok = await consumeConfirmationToken(input.verificationToken, phoneN, input.marketCode);
    if (!tok.ok) {
      return { ok: false, httpStatus: 422, code: "verification_invalid", message: "Verifiserings-token er ugyldig eller utløpt." };
    }
    verificationStatus = "verified";
  }

  // 9) Kreditt-sjekk (kun faktura)
  let requirePsp = false;
  let pspProviders: string[] = [];
  if (input.paymentMethod === "invoice") {
    const credit = await evaluateCredit({
      customerId: existingCustomerId,
      frontId: input.frontId ?? null,
      marketCode: input.marketCode,
      orderAmount: input.orderAmount,
    });
    if (credit.decision === "blocked") {
      await logAttempt(input, ctx, "rate_limited", `credit_blocked:${credit.blockReason}`);
      return {
        ok: false,
        httpStatus: 403,
        code: "credit_blocked",
        message: `Kan ikke gi faktura: ${credit.blockReason ?? "kreditt-policy avviste"}.`,
      };
    }
    if (credit.decision === "fallback") {
      await logAttempt(input, ctx, "allowed", `credit_fallback:${credit.blockReason}`);
      requirePsp = true;
      pspProviders = credit.fallbackProviders.length > 0 ? credit.fallbackProviders : policy.fallbackProviders;
      return {
        ok: false,
        httpStatus: 422,
        code: "credit_blocked_with_fallback",
        message: `Kan ikke gi faktura nå (${credit.blockReason}). Velg en annen betalingsmetode.`,
        requirePsp: true,
        providers: pspProviders,
      };
    }
  }

  // 10) Fraud-blokk: score over finalBlockScore
  // Task #1758 — terskler hentes fra system_settings (Svindel-senter > tuning).
  // Task #1758-fix — per-front terskler: pass ordrens frontId så admin
  // sin per-front-tuning faktisk slår inn på enforcement-pathen.
  const fraudThresholds = await getFraudThresholds(input.frontId ?? null).catch(() => ({
    reviewBandMin: DEFAULT_REVIEW_BAND_MIN,
    finalBlockScore: DEFAULT_FINAL_BLOCK_SCORE,
    gateApprovedMax: 60,
    gatePendingReviewMax: 90,
  }));
  if (totalScore >= fraudThresholds.finalBlockScore) {
    await logAttempt(input, ctx, "rate_limited", `fraud_block:${totalScore}`);
    // Tilby kun forskuddsbetalings-PSP-er som fallback
    return {
      ok: false,
      httpStatus: 403,
      code: "fraud_blocked",
      message: "Ordren kunne ikke opprettes. Velg forskuddsbetaling for å fortsette.",
      requirePsp: true,
      providers: ["stripe", "vipps"],
    };
  }

  // Task #748 — kreditt-innløsning er en finansiell handling og må
  // bevise at den som sender inn checkouten faktisk eier kontoen.
  // Vi krever en fersk SMS-bekreftelse (verificationStatus === 'verified'),
  // som beviser kontroll over kundens telefonnummer. Vi tar IKKE imot
  // noe "innlogget" flagg fra request-body — det ville være trivielt
  // å forfalske. Hvis kreditt-portalen senere får en server-side sesjon
  // kan denne grenen utvides til også å akseptere det beviset, men
  // aldri fra body.
  if (input.creditApplied && input.creditApplied > 0) {
    const phoneVerified = verificationStatus === "verified";
    if (!phoneVerified) {
      await logAttempt(input, ctx, "rate_limited", "credit_requires_auth");
      return {
        ok: false,
        httpStatus: 422,
        code: "verification_required",
        message: "SMS-bekreftelse kreves for å bruke kreditt.",
      };
    }
    if (existingCustomerId) {
      const creditSvc = await import("./credit-service");
      const balance = await creditSvc.getBalance(existingCustomerId);
      if (input.creditApplied > balance) {
        await logAttempt(input, ctx, "rate_limited", `credit_insufficient:${input.creditApplied}>${balance}`);
        return {
          ok: false,
          httpStatus: 422,
          code: "credit_insufficient",
          // Ikke avslør eksakt saldo — bare at det ikke er nok.
          message: "Du har ikke nok tilgjengelig kreditt for dette beløpet.",
        };
      }
    }
  }
  // Den faktiske kappen + reduksjonen av orderValue gjøres inne i
  // transaksjonen, etter at advisory-lock er tatt og saldoen er lest
  // på nytt. Settes her som let så vi kan referere etterpå.
  let creditToApply = 0;
  let finalOrderValue = input.orderAmount;

  // 11+12+13) Atomisk: opprett ordre, fingerprint, consents, identity-graf
  const trackingGateStatus = gateStatusForScore(totalScore, fraudThresholds);
  const orderStatus = totalScore >= fraudThresholds.reviewBandMin ? "review" : "pending";

  // Task #2412 — Legacy `priceListId`-snapshot på checkout-ordre er
  // fjernet sammen med `price_lists`-tabellene. Pris-resolvering for
  // B2B i checkout går nå via unified-resolveren i admin/B2B-flyten.
  // Storefront-checkout bruker linjeprisene som ble vist for kunden.

  const orderInsert: InsertOrder = {
    firstName: input.firstName,
    lastName: input.lastName,
    email: input.email,
    phone: phoneN,
    address: input.address,
    zipCode: input.zipCode,
    city: input.city,
    orderValue: finalOrderValue,
    currency: input.currency,
    displayCurrency: input.displayCurrency ?? null,
    displayLocale: input.displayLocale ?? null,
    status: orderStatus,
    paymentMethod: input.paymentMethod,
    paymentStatus: requirePsp ? "psp_pending" : (input.paymentMethod === "invoice" ? "invoice_pending" : "psp_pending"),
    fraudScore: totalScore,
    fraudFlags: allFlags.join("; "),
    identityMutationFlags: graphPre.flags,
    verificationRequired: verifNeeded,
    verificationStatus,
    verifiedAt: verificationStatus === "verified" ? new Date() : null,
    trackingGateStatus,
    customerId: existingCustomerId,
    frontId: input.frontId ?? null,
    utmSource: input.utmSource ?? null,
    utmMedium: input.utmMedium ?? null,
    utmCampaign: input.utmCampaign ?? null,
    utmTerm: input.utmTerm ?? null,
    utmContent: input.utmContent ?? null,
    referrer: input.referrer ?? null,
    landingPage: input.landingPage ?? null,
    visitorId: input.visitorId ?? null,
    gclid: input.gclid ?? null,
    fbclid: input.fbclid ?? null,
    ipAddress: ctx.ipAddress ?? null,
    userAgent: ctx.userAgent ?? null,
    // Snapshot-feltene overskrives inne i tx hvis en gyldig kode innløses.
    discountCode: null,
    discountAmount: 0,
    freeShipping: false,
    // Task #805 — persister verve-koden ordren ble lagt med, slik at
    // konverterings-belønningen kan tildeles ved leveranse.
    referralCode: input.referralCode?.trim() || null,
    // Task #1944/#2412 — B2B-snapshot. orgNumber er nøkkelen identity-
    // grafen matcher på; companyName lever på `customers`-raden.
    orgNumber: input.orgNumber?.trim() || null,
  };

  let createdOrderId: string;
  try {
    createdOrderId = await db.transaction(async (tx) => {
      // Task #748 — atomisk kreditt-debit: ta advisory-lock på customerId,
      // les saldo på nytt, kapp mot ordretotalen, og inserter både
      // ledger-debit OG ordre-rad i samme transaksjon. Hvis noe svikter
      // rulles begge tilbake, så vi committer aldri en redusert ordre
      // uten en korresponderende debit i ledgeren.
      if (existingCustomerId && input.creditApplied && input.creditApplied > 0) {
        const creditSvc = await import("./credit-service");
        const redeemed = await creditSvc.redeemCredit({
          customerId: existingCustomerId,
          orderId: "pending", // dummy — vi oppdaterer note nedenfor med ekte id
          requestedAmount: input.creditApplied,
          orderTotal: input.orderAmount,
        }, tx);
        creditToApply = redeemed;
        finalOrderValue = input.orderAmount - redeemed;
      }

      let discountSnapshot: { code: string; amount: number; freeShipping: boolean; codeId: string } | null = null;
      const rawDiscountCode = input.discountCode?.trim();
      if (rawDiscountCode && rawDiscountCode.length > 0) {
        const codeN = rawDiscountCode.toUpperCase();
        // Task #1963 — Front-scopet oppslag: eksakt front-match først,
        // global fallback. Forhindrer non-deterministisk plukk når
        // samme kode-streng eksisterer på flere fronter.
        const dc = await storage.getDiscountCodeByCode(codeN, input.frontId ?? null, tx);
        if (!dc) {
          throw Object.assign(new Error("discount_unknown"), { __discountReason: "Ukjent rabatt-kode" });
        }
        const now = Date.now();
        if (!dc.isActive) throw Object.assign(new Error("discount_inactive"), { __discountReason: "Koden er pauset" });
        if (dc.startsAt && dc.startsAt.getTime() > now) throw Object.assign(new Error("discount_not_started"), { __discountReason: "Koden er ikke aktiv enda" });
        if (dc.expiresAt && dc.expiresAt.getTime() < now) throw Object.assign(new Error("discount_expired"), { __discountReason: "Koden er utløpt" });
        // Task #1963 — `minOrderValue` lagres som ØRE; dividér før vi
        // viser feilmeldingen så kunden får ekte kroner (ikke "kr 9900"
        // når terskelen er 99 kr). `finalOrderValue` er også ØRE her
        // (input.orderAmount er beløp-i-øre fra storefront).
        if (dc.minOrderValue && finalOrderValue < dc.minOrderValue) {
          const minKr = Math.floor(dc.minOrderValue / 100);
          throw Object.assign(new Error("discount_min_order"), { __discountReason: `Krever minst kr ${minKr} i ordre` });
        }
        if (dc.frontId && dc.frontId !== (input.frontId ?? null)) {
          throw Object.assign(new Error("discount_front"), { __discountReason: "Koden gjelder ikke denne fronten" });
        }
        // Task #1965 — Promotion-paraply (R-3).
        // 1) Auto-rabatter kan ALDRI tas inn via en kode-input.
        if ((dc.triggerKind ?? "code") === "auto") {
          throw Object.assign(new Error("discount_unknown"), { __discountReason: "Ukjent rabatt-kode" });
        }
        // 2) appliesTo: checkout-pipelinen er engangskjøps-konteksten.
        const { appliesToMatches: _appliesToMatches, evaluateAudienceRules: _evaluateAudienceRules, loadCustomerSnapshot: _loadCustomerSnapshot } =
          await import("./promotion-segment-resolver");
        if (!_appliesToMatches(dc.appliesTo, "one_time")) {
          throw Object.assign(new Error("discount_applies_to"), {
            __discountReason: "Koden gjelder kun abonnement",
            __discountErrorCode: "APPLIES_TO_MISMATCH",
          });
        }
        // 3) Audience-rules — kjør resolveren mot kjent kunde-identitet.
        if (dc.audienceRules && Object.keys(dc.audienceRules).length > 0) {
          const snapshot = await _loadCustomerSnapshot({
            customerId: existingCustomerId ?? null,
            email: input.email ?? null,
            phone: input.phone ?? null,
          });
          const audience = _evaluateAudienceRules(dc.audienceRules, snapshot);
          if (!audience.match) {
            const failed = audience.reasons.find((r) => !r.ok);
            throw Object.assign(new Error("discount_audience"), {
              __discountReason: failed?.reason ?? "Koden gjelder ikke for deg",
              __discountErrorCode: "AUDIENCE_MISMATCH",
            });
          }
        }
        // Task #1965 — Stack-matrix: hvis kupong har eksplisitt
        // stackWith-liste OG denne ikke er åpen ('code' er IKKE i lista
        // = enslig kupong), så signaliserer vi at andre auto-promos
        // ikke kan stable. Konkret stacking-check skjer mot eventuelle
        // auto-promos i et seinere steg (når R-3 utvides). For nå
        // håndhever vi at en kupong med tom `stackWith` står alene
        // ved at vi ikke aksepterer flere koder per ordre (dagens
        // pipeline tillater bare ÉN code-input — invariant bevart).
        const scopeIds = (dc.scopeIds ?? []) as string[];
        if (dc.scope === "products" && scopeIds.length > 0) {
          const itemProductIds = input.items.map((i) => i.productId).filter((id): id is string => !!id);
          if (!itemProductIds.some((id) => scopeIds.includes(id))) {
            throw Object.assign(new Error("discount_product_scope"), { __discountReason: "Koden gjelder ingen av produktene i kurven" });
          }
        }
        // Task #1963 — Kategori-scope verifiseres nå mot
        // `product_category_assignments` (Task #1885). Hvis noen produkter
        // i kurven er mappet til en av scope-kategoriene, slipper koden
        // gjennom. Gamle "fail-closed"-regelen ble fjernet.
        // Task #1976 — Bundle-scope: minst én linje må tilhøre en av
        // de spesifiserte bundles.id. Linjenes `bundleId` settes av
        // storefronten når linjen er del av en bundle-instans.
        if (dc.scope === "bundle" && scopeIds.length > 0) {
          const itemBundleIds = input.items.map((i) => i.bundleId).filter((id): id is string => !!id);
          if (!itemBundleIds.some((id) => scopeIds.includes(id))) {
            throw Object.assign(new Error("discount_bundle_scope"), { __discountReason: "Koden gjelder ingen av bundlene i kurven" });
          }
        }
        if (dc.scope === "categories" && scopeIds.length > 0) {
          const itemProductIds = input.items.map((i) => i.productId).filter((id): id is string => !!id);
          let matched = false;
          if (itemProductIds.length > 0) {
            const hits = await tx.execute<{ c: number }>(sql`
              SELECT COUNT(*)::int AS c FROM product_category_assignments
              WHERE product_id = ANY(${itemProductIds}::text[])
                AND category_id = ANY(${scopeIds}::text[])
            `);
            const row = (hits as { rows?: Array<{ c: number }> }).rows?.[0]
              ?? (Array.isArray(hits) ? (hits as Array<{ c: number }>)[0] : null);
            matched = Number(row?.c ?? 0) > 0;
          }
          if (!matched) {
            throw Object.assign(new Error("discount_category_scope"), { __discountReason: "Koden gjelder ingen av produktene i kurven" });
          }
        }

        let amount = 0;
        if (dc.discountType === "percentage") {
          amount = Math.round((finalOrderValue * dc.discountValue) / 100);
        } else if (dc.discountType === "fixed_amount") {
          amount = Math.min(dc.discountValue, finalOrderValue);
        } else if (dc.discountType === "tiered" || dc.discountType === "bxgy" || dc.discountType === "bundle_fixed") {
          // Task #1966 — Avanserte typer (R-4). Faktisk uttrekk i pipeline,
          // ikke kun preview i /apply. `input.items[].price` er ØRE pr.
          // enhet (samme normalisering som finalOrderValue).
          const { computeAdvancedDiscountAmountOre } = await import("./discount-advanced-pricing");
          const pricingItems = input.items.map((it) => ({
            productId: it.productId ?? null,
            unitPriceOre: Math.max(0, Math.round(it.price ?? 0)),
            quantity: Math.max(0, it.quantity ?? 0),
          }));
          amount = computeAdvancedDiscountAmountOre(dc, {
            orderAmountOre: finalOrderValue,
            items: pricingItems,
          });
          // Kvalifiserings-feil: bxgy/bundle som ikke matcher kurven
          // returnerer 0 — da skal koden avvises (ikke "konsumeres" som
          // 0-kr-rabatt). Trapp uten matchende trinn = samme regel.
          if (amount <= 0) {
            throw Object.assign(new Error("discount_advanced_no_match"), {
              __discountReason: dc.discountType === "bxgy"
                ? "Kurven mangler kvalifiserende produkter for koden"
                : dc.discountType === "bundle_fixed"
                  ? "Kurven mangler bundle-produkter for koden"
                  : "Ordren når ikke noe rabatt-trinn",
              __discountErrorCode: "ADVANCED_NO_MATCH",
            });
          }
          amount = Math.min(amount, finalOrderValue);
        }
        const isFreeShipping = dc.discountType === "free_shipping";

        // Task #1963 — Atomisk innløsning: SELECT ... FOR UPDATE inni
        // tx-en serialiserer samtidige checkouts pr. kode, slik at både
        // `maxUses` OG `maxUsesPerCustomer` håndheves uten race. Vi
        // kjenner ikke ordren-id-en enda, så audit-raden skrives like
        // etter ordre-inserten med samme tx (ON CONFLICT DO NOTHING).
        const emailNorm = normalizeEmail(input.email) || null;
        const phoneNorm = normalizePhone(input.phone, input.marketCode) || null;
        let incremented: Awaited<ReturnType<typeof storage.incrementDiscountCodeUsesAtomic>>;
        try {
          incremented = await storage.incrementDiscountCodeUsesAtomic(dc.id, tx, {
            // orderId utelates her — vi har ikke ordren-id-en enda. Audit-
            // raden insertes like under (post-ordre-insert) i samme tx.
            customerId: existingCustomerId ?? null,
            customerEmailNorm: emailNorm,
            customerPhoneNorm: phoneNorm,
            frontId: input.frontId ?? null,
            amountOre: amount,
            enforceMaxUsesPerCustomer: true,
          });
        } catch (e) {
          if (e instanceof DiscountPerCustomerLimitError) {
            throw Object.assign(new Error("discount_per_customer"), {
              __discountReason: e.message,
              __discountErrorCode: e.code,
            });
          }
          throw e;
        }
        if (!incremented) {
          throw Object.assign(new Error("discount_exhausted"), {
            __discountReason: "Koden er ikke lenger tilgjengelig",
            __discountErrorCode: "EXHAUSTED",
          });
        }
        discountSnapshot = { code: dc.code, amount, freeShipping: isFreeShipping, codeId: dc.id };
        finalOrderValue = Math.max(0, finalOrderValue - amount);
      }

      // Task #1965 — Promotion-paraply (R-3) for engangskjøp.
      // Etter kupong-blokken: hent auto-promotions som matcher kunden
      // og konteksten, kjør stack-policyen mot eventuell kupong, og
      // legg på vinnerne som ekstra rabattlinjer. Stack-matrisen er
      // deterministisk: combinePromotionsByPriority sorterer etter
      // priority desc + id-tiebreak og dropper alt som ikke er
      // gjensidig stackbart.
      const autoPromoSnapshots: Array<{ code: string; codeId: string; amount: number }> = [];
      try {
        const { combinePromotionsByPriority } = await import("./promotion-stack-policy");
        const { evaluateAudienceRules: _eval, loadCustomerSnapshot: _snap, appliesToMatches: _apptos } =
          await import("./promotion-segment-resolver");
        const allCodes = await storage.listDiscountCodes();
        const nowMs = Date.now();
        const candidates = allCodes.filter((c) => (c.triggerKind ?? "code") === "auto"
          && c.isActive
          && (!c.startsAt || c.startsAt.getTime() <= nowMs)
          && (!c.expiresAt || c.expiresAt.getTime() >= nowMs)
          && (!c.frontId || c.frontId === (input.frontId ?? null))
          && _apptos(c.appliesTo, "one_time")
          && (c.maxUses == null || c.usesCount < c.maxUses)
          && (c.discountType === "percentage" || c.discountType === "fixed_amount")
          && (!c.minOrderValue || finalOrderValue + (discountSnapshot?.amount ?? 0) >= c.minOrderValue));
        if (candidates.length > 0) {
          const snap = (existingCustomerId || input.email || input.phone)
            ? await _snap({ customerId: existingCustomerId ?? null, email: input.email ?? null, phone: input.phone ?? null })
            : null;
          const audienceMatched = candidates.filter((c) => _eval(c.audienceRules ?? null, snap).match);
          const refs = audienceMatched.map((c) => ({
            id: c.id,
            kind: "auto" as const,
            priority: c.priority ?? 0,
            stackWith: (c.stackWith ?? []) as import("@shared/schema").PromotionStackKind[],
          }));
          if (discountSnapshot) {
            const dcMain = await storage.getDiscountCodeById(discountSnapshot.codeId);
            if (dcMain) {
              refs.push({
                id: `__kupong_${dcMain.id}`,
                kind: "code" as const as "auto",
                priority: dcMain.priority ?? 1000,
                stackWith: (dcMain.stackWith ?? []) as import("@shared/schema").PromotionStackKind[],
              } as never);
            }
          }
          const winners = combinePromotionsByPriority(refs as never);
          const winnerIds = new Set(winners.map((w) => w.id));
          for (const promo of audienceMatched) {
            if (!winnerIds.has(promo.id)) continue;
            const promoAmount = promo.discountType === "percentage"
              ? Math.round((finalOrderValue * promo.discountValue) / 100)
              : Math.min(promo.discountValue, finalOrderValue);
            if (promoAmount <= 0) continue;
            try {
              const incremented = await storage.incrementDiscountCodeUsesAtomic(promo.id, tx, {
                customerId: existingCustomerId ?? null,
                customerEmailNorm: normalizeEmail(input.email) || null,
                customerPhoneNorm: normalizePhone(input.phone, input.marketCode) || null,
                frontId: input.frontId ?? null,
                amountOre: promoAmount,
                enforceMaxUsesPerCustomer: true,
              });
              if (incremented) {
                autoPromoSnapshots.push({ code: promo.code, codeId: promo.id, amount: promoAmount });
                finalOrderValue = Math.max(0, finalOrderValue - promoAmount);
              }
            } catch (_e) {
              // Per-customer-grense eller annen race: hopp over auto-promo,
              // fortsett med resten. Vi lar IKKE en auto-promo blokkere
              // checkout — kupong-koden er allerede applied.
            }
          }
        }
      } catch (e) {
        // Auto-promotion-resolveren skal aldri felle hele checkout-en.
        // Logg-en og kjør videre med kun kupong-rabatten (om noen).
        console.warn("[checkout] auto-promotion-resolusjon feilet:", String(e));
      }
      const totalAutoAmount = autoPromoSnapshots.reduce((s, p) => s + p.amount, 0);

      const [row] = await tx.insert(orders).values({
        ...orderInsert,
        orderValue: finalOrderValue,
        discountCode: discountSnapshot?.code ?? (autoPromoSnapshots[0]?.code ?? null),
        // Task #1965 — `discountAmount` representerer total rabatt på
        // ordren (kupong + auto-promotions). Audit-radene under skiller
        // bidragene per kode.
        discountAmount: (discountSnapshot?.amount ?? 0) + totalAutoAmount,
        freeShipping: discountSnapshot?.freeShipping ?? false,
      }).returning({ id: orders.id });
      const orderId = row.id;

      // Task #2373 — Lønnsomhetsmotor Fase 2: fest CAC fra UTM ↔ ad_spend
      // ved konverterings-tidspunktet. Best-effort + fire-and-forget så
      // checkout-flyten ikke blir tregere eller blokkert. Senere recompute
      // (ved fulfillment / retur) leser av samme felt.
      void (async () => {
        try {
          const { attachMarketingCac } = await import("./profit-engine/order-economics");
          await attachMarketingCac(orderId);
        } catch {
          // best-effort
        }
      })();

      // Task #1963 — audit-rad for innløsningen. Skrives ETTER ordre-
      // inserten så vi har en gyldig orderId å snapshote, og INNI samme
      // tx slik at en rollback fjerner både ordren, telleren og audit-
      // raden samtidig.
      if (discountSnapshot) {
        await tx.execute(sql`
          INSERT INTO discount_code_uses
            (discount_code_id, order_id, customer_id, customer_email_norm, customer_phone_norm, front_id, amount_ore, status)
          VALUES (
            ${discountSnapshot.codeId},
            ${orderId},
            ${existingCustomerId ?? null},
            ${normalizeEmail(input.email) || null},
            ${normalizePhone(input.phone, input.marketCode) || null},
            ${input.frontId ?? null},
            ${discountSnapshot.amount},
            'active'
          )
          ON CONFLICT (discount_code_id, order_id) DO NOTHING
        `);
      }
      // Task #1965 — En audit-rad pr. auto-promotion som ble applied,
      // sånn at omsetnings-attribusjonen og /top-by-revenue-rapportene
      // også teller auto-rabatter.
      for (const ap of autoPromoSnapshots) {
        await tx.execute(sql`
          INSERT INTO discount_code_uses
            (discount_code_id, order_id, customer_id, customer_email_norm, customer_phone_norm, front_id, amount_ore, status)
          VALUES (
            ${ap.codeId},
            ${orderId},
            ${existingCustomerId ?? null},
            ${normalizeEmail(input.email) || null},
            ${normalizePhone(input.phone, input.marketCode) || null},
            ${input.frontId ?? null},
            ${ap.amount},
            'active'
          )
          ON CONFLICT (discount_code_id, order_id) DO NOTHING
        `);
      }

      // Oppdater debit-raden med ekte orderId så ledgeren refererer
      // korrekt til ordren (inserten over brukte 'pending' før vi visste id-en).
      if (creditToApply > 0 && existingCustomerId) {
        await tx.execute(sql`
          UPDATE customer_credits
            SET order_id = ${orderId},
                note = ${'Innløst ved kjøp ordre ' + orderId}
            WHERE customer_id = ${existingCustomerId}
              AND kind = 'redeem'
              AND order_id = 'pending'
              AND amount = ${-creditToApply}
        `);
      }

      // Task #301 — composite-score + signaturtreff (kolonnene legges til av
      // ensureBehavioralTables; ikke i Drizzle-schema for å unngå migrasjons-
      // krav på eksisterende tabell).
      // Drizzle's `sql` template ekspanderer JS-arrays til komma-separerte
      // params (`($1,$2)`), som Postgres tolker som record — ikke text[].
      // Vi bygger derfor array-literalet eksplisitt, og bruker `'{}'::text[]`
      // når det ikke finnes signaturtreff.
      const sigArrSql =
        signatureMatchIds.length === 0
          ? sql`'{}'::text[]`
          : sql`ARRAY[${sql.join(
              signatureMatchIds.map((s) => sql`${s}`),
              sql`, `,
            )}]::text[]`;
      await tx.execute(sql`
        UPDATE orders
          SET composite_fraud_score = ${behavioralScore},
              signature_match_ids = ${sigArrSql}
          WHERE id = ${orderId}
      `);

      // Items
      if (input.items.length > 0) {
        // Task #2492 — Marketplace-splitt. Slå opp vendor_id + kategori +
        // tenant_id pr produkt og resolve kommisjon før INSERT, slik at
        // hver linje snapshot-er hva vendor får og hva plattformen tar.
        // Produkter uten vendor får null på alle tre marketplace-felter.
        const productIds = input.items.map((i) => i.productId).filter((id): id is string => !!id);
        const productMeta = new Map<string, { vendorId: string | null; categorySlug: string | null; tenantId: string | null; commissionBps: number | null }>();
        if (productIds.length > 0) {
          const rows = await tx.execute(sql`
            SELECT id, vendor_id, category, tenant_id, vendor_commission_bps
              FROM products WHERE id IN (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)})
          `);
          for (const r of (rows as unknown as { rows: Array<{ id: string; vendor_id: string | null; category: string | null; tenant_id: string | null; vendor_commission_bps: number | null }> }).rows ?? []) {
            productMeta.set(r.id, {
              vendorId: r.vendor_id,
              categorySlug: r.category,
              tenantId: r.tenant_id,
              commissionBps: r.vendor_commission_bps,
            });
          }
        }
        // Task #2979 — Batched commission-lookup. `loadCommissionIndex`
        // henter alle relevante product/category/vendor-regler for hele
        // cart-en i 3 queries totalt (uansett antall linjer). Tidligere
        // gjorde vi 3 queries pr. linje (30 ved 10-vare-cart).
        const { loadCommissionIndex, pickRuleFromIndex } = await import("./marketplace/commission");
        // Index-en scopes til den dominerende tenant-en blant cart-linjene
        // (samme adferd som før: hver linje ble resolved mot sin egen
        // meta.tenantId, men i praksis er en cart enstemmig per tenant).
        const indexTenant = (() => {
          for (const i of input.items) {
            const m = i.productId ? productMeta.get(i.productId) : undefined;
            if (m?.tenantId) return m.tenantId;
          }
          return "default";
        })();
        const commissionLines = input.items.map((i) => {
          const meta = i.productId ? productMeta.get(i.productId) : undefined;
          return {
            vendorId: meta?.vendorId ?? null,
            productId: i.productId ?? null,
            categorySlug: meta?.categorySlug ?? null,
          };
        });
        const commissionIndex = await loadCommissionIndex(indexTenant, commissionLines)
          .catch(() => ({ productRules: new Map(), categoryRules: new Map(), vendorDefaults: new Map() }));

        const enrichedItems = input.items.map((i) => {
          const meta = i.productId ? productMeta.get(i.productId) : undefined;
          const vendorId = meta?.vendorId ?? null;
          let vendorAmountOre: number | null = null;
          let platformCommissionOre: number | null = null;
          if (vendorId) {
            const lineTotal = (i.unitPrice ?? 0) * (i.quantity ?? 1);
            if (meta?.commissionBps != null) {
              // Per-produkt-override på products.vendor_commission_bps.
              platformCommissionOre = Math.round((lineTotal * meta.commissionBps) / 10000);
              vendorAmountOre = lineTotal - platformCommissionOre;
            } else {
              const rule = pickRuleFromIndex(commissionIndex, {
                vendorId,
                productId: i.productId ?? null,
                categorySlug: meta?.categorySlug ?? null,
              });
              // Re-bruker samme prosent/floor-logikk som resolveCommission.
              const bps = rule?.bps ?? 1500;
              let platCom = Math.round((lineTotal * bps) / 10000);
              const min = rule?.minAmountOre ?? 0;
              if (min > 0 && platCom < min && lineTotal > 0) {
                platCom = Math.min(lineTotal, min);
              }
              platformCommissionOre = platCom;
              vendorAmountOre = lineTotal - platCom;
            }
          }
          return {
            product_id: i.productId ?? null,
            product_name: i.productName,
            product_slug: i.productSlug ?? null,
            sku: i.sku ?? null,
            quantity: i.quantity,
            unit_price: i.unitPrice,
            parent_bundle_id: i.parentBundleId ?? null,
            bundle_instance_id: i.bundleInstanceId ?? null,
            bundle_component_id: i.bundleComponentId ?? null,
            variant_sku: i.variantSku ?? null,
            vendor_id: vendorId,
            vendor_amount_ore: vendorAmountOre,
            platform_commission_ore: platformCommissionOre,
          };
        });
        // Task #1977 — Bundle B-4: skriver også de fire bundle-koblings-
        // kolonnene per linje (legacy-kall sender `null` på alle fire og
        // INSERT-en oppfører seg som før).
        await tx.execute(sql`
          INSERT INTO order_items (order_id, product_id, product_name, product_slug, sku, quantity, unit_price, parent_bundle_id, bundle_instance_id, bundle_component_id, variant_sku, vendor_id, vendor_amount_ore, platform_commission_ore)
          SELECT ${orderId}, x.product_id, x.product_name, x.product_slug, x.sku, x.quantity, x.unit_price, x.parent_bundle_id, x.bundle_instance_id, x.bundle_component_id, x.variant_sku, x.vendor_id, x.vendor_amount_ore, x.platform_commission_ore
            FROM jsonb_to_recordset(${JSON.stringify(enrichedItems)}::jsonb)
              AS x(product_id text, product_name text, product_slug text, sku text, quantity int, unit_price int, parent_bundle_id text, bundle_instance_id text, bundle_component_id text, variant_sku text, vendor_id text, vendor_amount_ore int, platform_commission_ore int)
        `);

        // Task #2763 / #2979 — Felles handlekurv: hvis noen linjer har
        // vendor_id splittes ordren i én fulfillment-ordre pr. vendor.
        // Splittet er en ren DB-operasjon (ingen 3PL-kall her — bookning
        // skjer senere via egen idempotent jobb), så vi kjører det INNI
        // samme transaksjon som ordre-inserten. En feil her ruller hele
        // ordren tilbake — ellers risikerte vi en committed ordre uten
        // tilhørende fulfillment-rad og en stille payout-feil for vendor.
        //
        // Task #2986 — Unntak: når feature-flagget
        // `checkout_fulfillment_deferred_retry` er på OG feilen er en
        // *ikke-fatal* `FulfillmentDeferrableError` (vendor inactive /
        // KYC pending / payouts deaktivert), velger vi heller å committe
        // ordren og skrive en intensjons-rad i `automation_runs`. En
        // idempotent scheduler-jobb plukker raden opp og prøver splittet
        // på nytt i bakgrunnen. Fatale feil (DB-constraint, ugyldig
        // payload, ukjent vendor) ruller fortsatt hele ordren tilbake.
        if (enrichedItems.some((i) => i.vendor_id)) {
          const { createFulfillmentOrdersForOrder, FulfillmentDeferrableError } =
            await import("./marketplace/fulfillment");
          const fulfillmentTenant = (input as { tenantId?: string }).tenantId ?? "default";
          try {
            // Savepoint: en throw fra splittet ruller bare delvis insert av
            // fulfillment-rader tilbake — ordren overlever i ytre tx.
            await tx.transaction(async (sp) => {
              await createFulfillmentOrdersForOrder({
                tenantId: fulfillmentTenant,
                orderId,
                tx: sp,
              });
            });
          } catch (err) {
            const isDeferrable = err instanceof FulfillmentDeferrableError;
            let deferEnabled = false;
            if (isDeferrable) {
              try {
                const { isEnabled } = await import("./feature-flags");
                deferEnabled = await isEnabled("checkout_fulfillment_deferred_retry", {
                  frontId: input.frontId ?? null,
                  subjectId: orderId,
                });
              } catch {
                deferEnabled = false;
              }
            }
            if (!isDeferrable || !deferEnabled) {
              throw err;
            }
            // Skriv intensjons-rad i samme ytre tx. Partial unique på
            // (kind, idempotency_key) hindrer duplikater hvis checkout
            // retries med samme orderId (skal ikke skje, men forsvar i dybden).
            const { automationRuns } = await import("@shared/schema");
            await tx.insert(automationRuns).values({
              kind: "fulfillment_split_retry",
              referenceId: orderId,
              frontId: input.frontId ?? null,
              status: "pending",
              idempotencyKey: orderId,
              errorMessage: err.message,
              details: {
                code: err.code,
                vendorId: err.vendorId,
                tenantId: fulfillmentTenant,
                attempts: 0,
                lastAttemptAt: null,
              } as Record<string, unknown>,
            }).onConflictDoNothing();
            logger.warn("CheckoutPipeline", "fulfillment deferred to background retry", {
              orderId, code: err.code, vendorId: err.vendorId,
            });
          }
        }
      }

      // Fingerprint
      const fp = input.fingerprint ?? {};
      await tx.insert(orderFingerprints).values({
        orderId,
        ipAddress: ctx.ipAddress,
        ipCountry: ctx.ipCountry,
        userAgent: ctx.userAgent,
        screenWidth: fp.screenWidth ?? null,
        screenHeight: fp.screenHeight ?? null,
        pixelRatio: fp.pixelRatio ?? null,
        timezone: fp.timezone ?? null,
        language: fp.language ?? null,
        canvasHash: fp.canvasHash ?? null,
        audioHash: fp.audioHash ?? null,
        webglVendor: fp.webglVendor ?? null,
        doNotTrack: fp.doNotTrack ?? false,
        fbp: input.fbp ?? null,
        fbc: input.fbc ?? null,
        submitTimeMs: input.submitTimeMs ?? null,
        honeypotFilled: false,
      });

      // Consents
      if (input.acceptTerms) {
        await tx.insert(customerConsents).values({
          customerId: existingCustomerId,
          orderId,
          frontId: input.frontId ?? null,
          termsVersionId: input.termsVersionId ?? null,
          kind: "terms_accept",
          granted: true,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
      }
      if (input.acceptMarketing) {
        await tx.insert(customerConsents).values({
          customerId: existingCustomerId,
          orderId,
          frontId: input.frontId ?? null,
          termsVersionId: input.termsVersionId ?? null,
          kind: "marketing_accept",
          granted: true,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
      }

      return orderId;
    });
  } catch (err) {
    const reason = (err as { __discountReason?: string } | null)?.__discountReason;
    if (typeof reason === "string") {
      await logAttempt(input, ctx, "rate_limited", `discount_invalid:${(err as Error).message}`);
      return { ok: false, httpStatus: 400, code: "discount_invalid", message: reason };
    }
    logger.error("CheckoutPipeline", "Atomic order create failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, httpStatus: 400, code: "order_create_failed", message: "Kunne ikke opprette ordre. Prøv igjen." };
  }

  // Task #2493 — Snapshot skatte-beregning per ordre-linje. Kjøres ETTER
  // at ordre + items er committet, slik at vi har stabile orderItem-id-er
  // å peke på. Best-effort: feil her må ikke rulle tilbake ordren.
  void (async () => {
    try {
      const { calculateAndPersistTaxes } = await import("./tax");
      // Hent også produkt-MVA-kategori via JOIN, så reduserte satser
      // (e-bok/mat) faktisk anvendes ved snapshot. Kategori-default
      // i tax-providerne er 'standard' når NULL.
      const itemRows = await db.execute<{
        id: string; unit_price: number; quantity: number; tax_category: string | null;
      }>(sql`
        SELECT oi.id, oi.unit_price, oi.quantity, p.tax_category
          FROM order_items oi
          LEFT JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ${createdOrderId}
      `);
      const lines = (itemRows.rows ?? []).map((r) => ({
        orderItemId: r.id,
        taxableAmountOre: (Number(r.unit_price) || 0) * (Number(r.quantity) || 1),
        quantity: Number(r.quantity) || 1,
        productCategory: (r.tax_category ?? "standard") as
          | "standard" | "reduced" | "super_reduced" | "zero" | "exempt"
          | "ebook" | "food" | "clothing" | "digital_service",
      }));
      if (lines.length === 0) return;
      const tenantRows = await db.execute<{ tenant_id: string | null }>(sql`
        SELECT tenant_id FROM orders WHERE id = ${createdOrderId} LIMIT 1
      `);
      const tenantId = tenantRows.rows?.[0]?.tenant_id ?? null;
      await calculateAndPersistTaxes({
        orderId: createdOrderId,
        tenantId,
        address: {
          countryCode: (input.marketCode ?? "NO").toUpperCase(),
          postalCode: input.zipCode,
          city: input.city,
        },
        lines,
        isB2B: !!input.orgNumber,
        customerVatNumber: input.orgNumber ?? null,
      });

      // Task #2493/#2757 — auto-generér CN22/CN23 ved forsendelse ut av
      // tollunion (NO sender til alt utenom NO). PostNord/Bring-adapteren
      // leser den nyeste raden ved pakke-bestilling.
      const dest = (input.marketCode ?? "NO").toUpperCase();
      const { requiresCustomsDeclaration, generateCustomsDeclaration } = await import("./tax");
      if (requiresCustomsDeclaration(dest, "NO")) {
        // Task #2757 — Bruk faktisk ECB-kurs NOK→EUR fra rates-cache i
        // stedet for den gamle hardkodede 11.5-faktoren. Fallback til
        // 11.5 hvis ingen kurs er sync'et ennå (CI/uten ECB-tilgang).
        let nokPerEur = 11.5;
        try {
          const { getCachedRatesTable } = await import("./currency/rates-cache");
          const { getRate } = await import("@shared/lib/money");
          const table = await getCachedRatesTable();
          const r = getRate(table, "NOK", "EUR");
          if (r && r > 0) nokPerEur = 1 / r;
        } catch { /* behold fallback */ }

        // Task #2757 — Hent SKU-spesifikke HS-koder + vekter i stedet for
        // hardkodede "9999.99.99" og 250 g. SKU-er uten HS-kode får
        // generisk fallback; vekter faller tilbake på products.weight_grams
        // eller systemets default-pakkevekt.
        const enriched = await db.execute<{
          id: string;
          unit_price: number;
          quantity: number;
          sku: string | null;
          product_name: string | null;
          weight_grams: number | null;
          hs_code: string | null;
        }>(sql`
          SELECT oi.id, oi.unit_price, oi.quantity, oi.sku, oi.product_name,
                 p.weight_grams,
                 hs.hs_code
            FROM order_items oi
            LEFT JOIN products p ON p.id = oi.product_id
            LEFT JOIN product_hs_codes hs ON hs.sku = oi.sku
           WHERE oi.order_id = ${createdOrderId}
        `);

        const { resolveDefaultParcelWeightGrams } = await import("./auto-tuning-config");
        let fallbackWeight = 250;
        try { fallbackWeight = await resolveDefaultParcelWeightGrams(); } catch { /* keep */ }

        const items = (enriched.rows ?? []).map((r) => {
          const unitOre = Number(r.unit_price) || 0;
          const qty = Number(r.quantity) || 1;
          return {
            hsCode: r.hs_code ?? "9999.99.99",
            description: r.product_name ?? r.sku ?? "Vare",
            quantity: qty,
            unitValueEurCents: Math.round(unitOre / nokPerEur),
            weightGrams: r.weight_grams && r.weight_grams > 0 ? r.weight_grams : fallbackWeight,
          };
        });
        if (items.length > 0) {
          try {
            await generateCustomsDeclaration({
              orderId: createdOrderId,
              destinationCountry: dest,
              originCountry: "NO",
              items,
            });
          } catch (e) {
            logger.warn("CheckoutPipeline", "customs declaration failed (order still committed)", {
              orderId: createdOrderId, error: e instanceof Error ? e.message : String(e),
            });
          }
        }
      }
    } catch (err) {
      logger.warn("CheckoutPipeline", "tax snapshot failed (order still committed)", {
        orderId: createdOrderId, error: err instanceof Error ? err.message : String(err),
      });
    }
  })();

  // Skriv identity-graf-kanter etterpå (krever orderId)
  try {
    await recordOrderAndEvaluate({
      orderId: createdOrderId,
      customerId: existingCustomerId,
      phone: input.phone,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      address: input.address,
      zipCode: input.zipCode,
      city: input.city,
      ipCountry: ctx.ipCountry,
    });
  } catch (err) {
    logger.warn("CheckoutPipeline", "Identity graph post-write failed (order still committed)", {
      orderId: createdOrderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Task #805 — opprett (eller hent) en permanent verve-kode for den
  // kjøpende kunden umiddelbart ved ordre-fullføring, slik at koden
  // finnes i `referrals`-tabellen og kan deles ut via ordre-bekreftelse
  // og portal-API uten lazy-create. Best-effort: feil her må aldri
  // hindre at selve ordren committes. Hvis vi ikke har en customerId
  // for kjøperen ennå (førstegangskunde), upserter vi via telefon
  // først så referral-raden får referrer_customer_id satt.
  try {
    let buyerCustomerId = existingCustomerId;
    if (!buyerCustomerId && phoneN) {
      const upserted = await storage.upsertCustomerByPhone({
        phone: phoneN,
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        totalRevenue: 0,
      } satisfies Partial<InsertCustomer> as InsertCustomer);
      buyerCustomerId = upserted?.id ?? null;
      // Backfill orders.customerId så ordre-oppslag senere kan finne
      // koden via kunden uten å re-upserte.
      if (buyerCustomerId) {
        try {
          await db.execute(sql`
            UPDATE orders SET customer_id = ${buyerCustomerId}
              WHERE id = ${createdOrderId} AND customer_id IS NULL
          `);
        } catch (err) {
          logger.warn("CheckoutPipeline", "Backfill of orders.customer_id failed", {
            orderId: createdOrderId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
    if (buyerCustomerId) {
      const referralSvc = await import("./referral-service");
      await referralSvc.getOrCreateReferralCode(buyerCustomerId);
    }
  } catch (err) {
    logger.warn("CheckoutPipeline", "Referral code provisioning failed (order still committed)", {
      orderId: createdOrderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Task #805 — verve-konvertering (100 kr til verver + vervet kunde)
  // skjer IKKE lenger ved checkout. Den er flyttet til delivery-hooken
  // i `server/services/threepl/shipment-service.ts` (når ordren får
  // status='completed'). Det matcher Done-kriteriet "krediteres ved
  // leveranse" og hindrer at vi krediterer fraud-/cancelled-ordrer.
  // Selve `referralCode` persisteres på ordren (over) slik at
  // delivery-hooken finner riktig kode uten å re-parse request-state.

  // Task #1534 — Tilbakefør konverteringen til landings-siden ordren kom
  // fra (UTM utmContent eller `/lp/<slug>` i landingPage), og tell på
  // segmentet fronten serverte. Best-effort: en feil her må ikke kollapse
  // selve checkout-svaret.
  try {
    const { recordCampaignPageConversion } = await import("./campaign-page-conversion-service");
    await recordCampaignPageConversion({
      utmContent: input.utmContent ?? null,
      landingPage: input.landingPage ?? null,
      segment: ctx.segment ?? "anonymous",
      // Task #1543 — Indirekte attribusjon: hvis verken utmContent eller
      // /lp/<slug> er satt på checkouten, slår vi opp landings-side-besøk
      // for samme besøker/sesjon i `touchpoints` innenfor attribusjons-
      // vinduet (default 7 dager).
      visitorId: input.visitorId ?? null,
      sessionId: input.behaviorSessionId ?? null,
    });
  } catch (err) {
    logger.warn("CheckoutPipeline", "campaign-page conversion bump failed (soft)", {
      orderId: createdOrderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Task #1966 — Post-commit-emit av rabatt-innløsning til
  // platform-event-buss (connector-registry). Best-effort: feil her
  // må aldri ruller tilbake ordren — den er allerede committet.
  try {
    if (discountSnapshot && createdOrderId) {
      const { emitDiscountCodeRedeemed } = await import("./discount-redemption-events");
      await emitDiscountCodeRedeemed({
        discountCodeId: discountSnapshot.codeId,
        code: discountSnapshot.code,
        orderId: createdOrderId,
        amountOre: discountSnapshot.amount,
        frontId: input.frontId ?? null,
        occurredAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    logger.warn("CheckoutPipeline", "discount-redemption-emit feilet (soft)", {
      orderId: createdOrderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Task #3014 — Server-side conversion-relay. Post-commit (samme
  // mønster som #2976): vi committer event til CDP-outbox-en og lar
  // aktiverings-laget asynkront levere til Meta CAPI / TikTok Events /
  // Google Enhanced Conversions / Klaviyo. event_id matcher klient-
  // pixel for dedupe. Best-effort: en feil her må aldri rulle tilbake
  // ordren som allerede er committet.
  try {
    const { publishCustomerEvent } = await import("./cdp/customer-event-bus");
    const { readConsentState } = await import("./cdp/consent-gate");
    const orderRows = await db.execute<{
      total_inc_vat: number | null; currency: string | null; tenant_id: string | null;
    }>(sql`SELECT total_inc_vat, currency, tenant_id FROM orders WHERE id = ${createdOrderId} LIMIT 1`);
    const oRow = ((orderRows as unknown as { rows: Array<{
      total_inc_vat: number | null; currency: string | null; tenant_id: string | null;
    }> }).rows ?? [])[0];
    const valueOre = Math.max(0, Math.round(Number(oRow?.total_inc_vat ?? 0)));
    const consent = await readConsentState(buyerCustomerId);
    await publishCustomerEvent({
      tenantId: oRow?.tenant_id ?? null,
      frontId: input.frontId ?? null,
      customerId: buyerCustomerId ?? null,
      anonymousId: input.behaviorSessionId ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      eventName: "purchase",
      eventId: `order:${createdOrderId}`,
      payload: {
        orderId: createdOrderId,
        valueOre,
        currency: oRow?.currency ?? input.currency ?? "NOK",
        email: input.email ?? null,
        phone: input.phone ?? null,
      },
      consent,
    });
  } catch (err) {
    logger.warn("CheckoutPipeline", "CDP activation-relay publish feilet (soft)", {
      orderId: createdOrderId, error: err instanceof Error ? err.message : String(err),
    });
  }

  await logAttempt(input, ctx, "allowed", `score:${totalScore} gate:${trackingGateStatus}`);

  return {
    ok: true,
    orderId: createdOrderId,
    trackingGateStatus,
    verificationStatus,
  };
}
