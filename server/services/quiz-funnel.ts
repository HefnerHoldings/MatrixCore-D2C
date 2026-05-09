import { Resend } from "resend";
import { makeResend } from "../lib/outbound-guard";
import crypto from "crypto";
import { and, eq, isNull, lte, gte } from "drizzle-orm";
import { db } from "../db";
import {
  discountCodes,
  products,
  quizRecommendationOffers,
  fronts,
  type QuizRecommendationOffer,
} from "@shared/schema";
import { logger } from "../logger";
import { ensureQuizRecommendationOffersTable } from "./quiz-recommendation-offers-ensure";
import { ensureDiscountCodeColumns } from "../storage/system";
import { sendGenericSms } from "../sms";
import type { QuizDiscount, QuizDiscountVariant } from "@shared/contracts/storefront-v1";

const TAG = "QuizFunnel";

interface ResendCreds { apiKey: string; fromEmail: string }
let cachedResend: ResendCreds | null = null;
let resendCheckedAt = 0;

async function getResendCredentials(): Promise<ResendCreds | null> {
  const now = Date.now();
  if (cachedResend) return cachedResend;
  if (now - resendCheckedAt < 5 * 60 * 1000) return null;
  resendCheckedAt = now;
  try {
    const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
    const xReplitToken = process.env.REPL_IDENTITY
      ? "repl " + process.env.REPL_IDENTITY
      : process.env.WEB_REPL_RENEWAL
        ? "depl " + process.env.WEB_REPL_RENEWAL
        : null;
    if (!hostname || !xReplitToken) return null;
    const data = await fetch(
      `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=resend`,
      {
        headers: { Accept: "application/json", "X-Replit-Token": xReplitToken },
        signal: AbortSignal.timeout(5000),
      },
    )
      .then((r) => r.json())
      .then((d: { items?: Array<{ settings?: Record<string, string> }> }) => d.items?.[0]);
    const apiKey = data?.settings?.api_key;
    if (!apiKey) return null;
    cachedResend = {
      apiKey,
      fromEmail: data?.settings?.from_email ?? "Royal Tan <noreply@betakaroten.plus>",
    };
    return cachedResend;
  } catch (err) {
    logger.warn(TAG, "Resend lookup feilet", { err: String(err) });
    return null;
  }
}

/** Synlig for tester — lar dem injisere/restate cachen mellom kjøringer. */
export function _resetResendCacheForTests(): void {
  cachedResend = null;
  resendCheckedAt = 0;
}

function generateCode(prefix = "QUIZ"): string {
  const raw = crypto.randomBytes(6).toString("base64").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const suffix = (raw + crypto.randomBytes(4).toString("hex").toUpperCase()).slice(0, 8);
  return `${prefix}-${suffix}`;
}

async function findProductIdBySlug(slug: string): Promise<string | null> {
  try {
    const [row] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, slug))
      .limit(1);
    return row?.id ?? null;
  } catch {
    return null;
  }
}

async function loadFrontMeta(frontId: string): Promise<{ name: string; slug: string }> {
  try {
    const [row] = await db
      .select({ name: fronts.name, slug: fronts.slug })
      .from(fronts)
      .where(eq(fronts.id, frontId))
      .limit(1);
    if (row) return { name: row.name, slug: row.slug };
  } catch {
    // ignorer
  }
  return { name: "Royal Tan", slug: "default" };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDiscountValue(kind: "percent" | "fixed_ore" | "free_shipping", value: number): string {
  if (kind === "percent") return `${value} %`;
  if (kind === "free_shipping") return "gratis frakt";
  return `kr ${(value / 100).toFixed(0)}`;
}

/**
 * Task #839 — Velg A/B-variant deterministisk basert på sessionToken.
 * Samme sessionToken → samme variant, alltid. Vekt-fordelingen følger
 * `weight`-feltet (heltall) over normaliseringen.
 *
 * Hvis sessionToken er null/tom faller vi tilbake til answerId så vi
 * fortsatt får en deterministisk valg (samme svar = samme variant) i
 * stedet for ren tilfeldighet — det gir en stabil bruker-opplevelse
 * også for klienter som ikke setter sessionToken.
 */
export function pickQuizDiscountVariant(
  variants: QuizDiscountVariant[],
  seed: string,
): QuizDiscountVariant {
  if (variants.length === 0) {
    throw new Error("pickQuizDiscountVariant: tom variant-liste");
  }
  if (variants.length === 1) return variants[0];
  const totalWeight = variants.reduce((sum, v) => sum + Math.max(0, v.weight), 0);
  if (totalWeight <= 0) return variants[0];
  // SHA-256 → første 4 byte som unsigned int → mod totalWeight.
  const digest = crypto.createHash("sha256").update(seed).digest();
  const bucket = digest.readUInt32BE(0) % totalWeight;
  let acc = 0;
  for (const v of variants) {
    acc += Math.max(0, v.weight);
    if (bucket < acc) return v;
  }
  return variants[variants.length - 1];
}

function renderEmail(args: {
  brandName: string;
  code: string;
  kind: "percent" | "fixed_ore" | "free_shipping";
  value: number;
  productSlug: string;
  expiresAt: Date;
  baseUrl: string;
  reminder: boolean;
}): { subject: string; html: string } {
  const valueLabel = formatDiscountValue(args.kind, args.value);
  const expires = args.expiresAt.toLocaleString("nb-NO", { timeZone: "Europe/Oslo" });
  const productUrl = `${args.baseUrl}/produkt/${args.productSlug}`;
  const subject = args.reminder
    ? `Påminnelse: rabatt-koden din utløper snart (${args.code})`
    : `Din personlige rabatt: ${valueLabel} med kode ${args.code}`;
  const heading = args.reminder ? "Koden din utløper snart" : "Takk for at du tok quizen!";
  const intro = args.reminder
    ? `Du har fortsatt en aktiv rabatt-kode på ${valueLabel}. Den utløper ${expires}.`
    : `Basert på svarene dine har vi laget en personlig rabatt-kode på ${valueLabel} til deg.`;
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1c1917">
      <h2 style="color:#1c4f3a">${escapeHtml(heading)}</h2>
      <p>${escapeHtml(intro)}</p>
      <div style="background:#f5f5f4;border:1px solid #e7e5e4;border-radius:8px;padding:16px;text-align:center;margin:16px 0">
        <div style="font-size:11px;color:#78716c;text-transform:uppercase;letter-spacing:0.04em">Din kode</div>
        <div style="font-size:28px;font-weight:700;letter-spacing:0.08em;font-family:monospace">${escapeHtml(args.code)}</div>
        <div style="font-size:12px;color:#78716c;margin-top:4px">Utløper ${escapeHtml(expires)}</div>
      </div>
      <p style="text-align:center">
        <a href="${escapeHtml(productUrl)}" style="display:inline-block;background:#1c4f3a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600">
          Bruk rabatten på ${escapeHtml(args.brandName)}
        </a>
      </p>
      <p style="font-size:12px;color:#78716c;margin-top:24px">
        Koden er personlig og kan kun brukes én gang. Ikke del den med andre.
      </p>
    </div>
  `;
  return { subject, html };
}

function renderSms(args: {
  brandName: string;
  code: string;
  kind: "percent" | "fixed_ore" | "free_shipping";
  value: number;
  productSlug: string;
  expiresAt: Date;
  baseUrl: string;
  reminder: boolean;
}): string {
  const valueLabel = formatDiscountValue(args.kind, args.value);
  const productUrl = `${args.baseUrl}/produkt/${args.productSlug}`;
  const expires = args.expiresAt.toLocaleString("nb-NO", {
    timeZone: "Europe/Oslo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const prefix = args.reminder ? "Påminnelse fra" : "Takk for at du tok quizen hos";
  return `${prefix} ${args.brandName}: Din rabatt-kode ${args.code} (${valueLabel}) utløper ${expires}. Bruk: ${productUrl}`;
}

async function sendOfferSms(args: {
  recipient: string;
  frontId: string;
  code: string;
  kind: "percent" | "fixed_ore" | "free_shipping";
  value: number;
  productSlug: string;
  expiresAt: Date;
  reminder: boolean;
}): Promise<{ status: "sent" | "skipped" | "failed"; error?: string }> {
  const front = await loadFrontMeta(args.frontId);
  const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
  const body = renderSms({
    brandName: front.name,
    code: args.code,
    kind: args.kind,
    value: args.value,
    productSlug: args.productSlug,
    expiresAt: args.expiresAt,
    baseUrl,
    reminder: args.reminder,
  });
  try {
    const result = await sendGenericSms({
      to: args.recipient,
      body,
      type: args.reminder ? "quiz_funnel_reminder_sms" : "quiz_funnel_offer_sms",
      relatedEntityType: "quiz_recommendation_offer",
      frontId: args.frontId,
    });
    if (result.ok) return { status: "sent" };
    return { status: "failed", error: (result.error ?? "sms_failed").slice(0, 500) };
  } catch (err) {
    return { status: "failed", error: String(err).slice(0, 500) };
  }
}

async function sendOfferEmail(args: {
  recipient: string;
  frontId: string;
  code: string;
  kind: "percent" | "fixed_ore" | "free_shipping";
  value: number;
  productSlug: string;
  expiresAt: Date;
  reminder: boolean;
}): Promise<{ status: "sent" | "skipped" | "failed"; error?: string }> {
  const creds = await getResendCredentials();
  if (!creds) {
    logger.info(TAG, "Resend ikke konfigurert — hopper over e-post", {
      reminder: args.reminder,
      frontId: args.frontId,
    });
    return { status: "skipped", error: "resend_not_configured" };
  }
  const front = await loadFrontMeta(args.frontId);
  const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
  const { subject, html } = renderEmail({
    brandName: front.name,
    code: args.code,
    kind: args.kind,
    value: args.value,
    productSlug: args.productSlug,
    expiresAt: args.expiresAt,
    baseUrl,
    reminder: args.reminder,
  });
  try {
    const client = makeResend(creds.apiKey);
    await client.emails.send({
      from: creds.fromEmail,
      to: args.recipient,
      subject,
      html,
    });
    return { status: "sent" };
  } catch (err) {
    return { status: "failed", error: String(err).slice(0, 500) };
  }
}

export interface IssueQuizOfferArgs {
  frontId: string;
  answerId: string;
  quizSlug: string;
  productSlug: string;
  customerEmail: string | null;
  /**
   * Frivillig telefonnummer. Hvis satt + samtykke gitt sendes koden
   * også på SMS i tillegg til e-posten (samme samtykke-regler).
   */
  customerPhone?: string | null;
  /**
   * Eksplisitt markedsføring-samtykke. Hvis false/null sendes ingen
   * e-post/SMS selv om customerEmail/Phone er satt — koden returneres
   * bare i HTTP-responsen og kunden ser den i UI-et.
   */
  marketingConsent: boolean;
  discount: QuizDiscount;
  /**
   * Task #839 — sessionToken (eller annen stabil identifikator) brukt
   * til å hash-fordele kunder mellom A/B-varianter. Faller tilbake til
   * answerId hvis null/tom så valget alltid er deterministisk.
   */
  sessionToken?: string | null;
}

export interface IssueQuizOfferResult {
  offer: QuizRecommendationOffer;
  emailStatus: "sent" | "skipped" | "failed" | "queued";
  smsStatus: "sent" | "skipped" | "failed" | "queued" | null;
  // Task #839 — utvalgt variant (null når regelen ikke hadde varianter).
  variantKey: string | null;
  // Effektive rabatt-felt (variant overstyrer root når valgt).
  kind: "percent" | "fixed_ore" | "free_shipping";
  value: number;
}

export async function issueQuizOffer(args: IssueQuizOfferArgs): Promise<IssueQuizOfferResult> {
  await ensureDiscountCodeColumns();
  await ensureQuizRecommendationOffersTable();

  // Task #839 — velg variant deterministisk basert på sessionToken (eller
  // answerId som fallback). variantKey persisteres så rapporten kan
  // bryte ned konvertering per variant.
  const variants = (args.discount.variants ?? []).filter((v) => v && v.key);
  let variantKey: string | null = null;
  let effective: { kind: "percent" | "fixed_ore" | "free_shipping"; value: number; hours: number; scope: "recommended_product" | "all" } = {
    kind: args.discount.kind,
    value: args.discount.value,
    hours: args.discount.hours,
    scope: args.discount.scope,
  };
  // ≥2 varianter kreves for å aktivere fordeling — én enslig variant gir
  // ingen reell A/B-test, så vi faller tilbake til root-feltene (matcher
  // UI-copy i QuizConfigEditor).
  if (variants.length >= 2) {
    const seed = `${args.quizSlug}:${args.sessionToken && args.sessionToken.length > 0 ? args.sessionToken : args.answerId}`;
    const chosen = pickQuizDiscountVariant(variants, seed);
    variantKey = chosen.key;
    effective = {
      kind: chosen.kind,
      value: chosen.value,
      hours: chosen.hours,
      scope: chosen.scope,
    };
  }

  const expiresAt = new Date(Date.now() + effective.hours * 60 * 60 * 1000);
  // Recommended_product-scope MÅ kunne resolve til en konkret produkt-id;
  // ellers ville koden silent åpnet for hele kassen → omsetnings-lekkasje.
  // Vi feiler heller utstedelsen så storefront-handleren returnerer ingen
  // rabatt (se POST /quiz/answers — try/catch logger og fortsetter).
  let productId: string | null = null;
  if (effective.scope === "recommended_product") {
    productId = await findProductIdBySlug(args.productSlug);
    if (!productId) {
      // Strikt: ikke fall tilbake til scope=all, kunden ville da fått
      // rabatt på alt — kast hardt og logg så regelen kan fikses.
      throw new Error(
        `Quiz-trakt: fant ikke produkt for slug='${args.productSlug}' med scope=recommended_product`,
      );
    }
  }
  const discountType =
    effective.kind === "percent"
      ? "percentage"
      : effective.kind === "free_shipping"
        ? "free_shipping"
        : "fixed_amount";

  let createdCode: typeof discountCodes.$inferSelect | null = null;
  for (let attempt = 0; attempt < 3 && !createdCode; attempt++) {
    const code = generateCode();
    try {
      const [row] = await db.insert(discountCodes).values({
        code,
        description: `Quiz-trakt: ${args.quizSlug} → ${args.productSlug}`,
        discountType,
        discountValue: effective.value,
        minOrderValue: 0,
        maxUses: 1,
        maxUsesPerCustomer: 1,
        startsAt: null,
        expiresAt,
        isActive: true,
        stackable: false,
        channels: [],
        audience: null,
        frontId: args.frontId,
        scope: productId ? "products" : "all",
        scopeIds: productId ? [productId] : [],
        createdByUserId: null,
      }).returning();
      createdCode = row;
    } catch (err) {
      logger.warn(TAG, "discount_code insert kollisjon, prøver igjen", { err: String(err) });
    }
  }
  if (!createdCode) {
    throw new Error("Kunne ikke generere unik rabatt-kode etter 3 forsøk");
  }

  let emailStatus: "sent" | "skipped" | "failed" | "queued" = "queued";
  let emailError: string | null = null;
  let sentEmailAt: Date | null = null;

  if (!args.customerEmail) {
    emailStatus = "skipped";
    emailError = "no_recipient";
  } else if (!args.marketingConsent) {
    // Ingen e-post uten eksplisitt samtykke (GDPR/markedsføring-loven).
    emailStatus = "skipped";
    emailError = "no_consent";
  } else {
    const result = await sendOfferEmail({
      recipient: args.customerEmail,
      frontId: args.frontId,
      code: createdCode.code,
      kind: effective.kind,
      value: effective.value,
      productSlug: args.productSlug,
      expiresAt,
      reminder: false,
    });
    emailStatus = result.status;
    emailError = result.error ?? null;
    if (result.status === "sent") sentEmailAt = new Date();
  }

  // smsStatus er null når kunden ikke har oppgitt telefonnummer.
  const customerPhone = args.customerPhone?.trim() || null;
  let smsStatus: "sent" | "skipped" | "failed" | "queued" | null = null;
  let smsError: string | null = null;
  let smsSentAt: Date | null = null;

  if (customerPhone) {
    if (!args.marketingConsent) {
      smsStatus = "skipped";
      smsError = "no_consent";
    } else {
      const result = await sendOfferSms({
        recipient: customerPhone,
        frontId: args.frontId,
        code: createdCode.code,
        kind: effective.kind,
        value: effective.value,
        productSlug: args.productSlug,
        expiresAt,
        reminder: false,
      });
      smsStatus = result.status;
      smsError = result.error ?? null;
      if (result.status === "sent") smsSentAt = new Date();
    }
  }

  const [offer] = await db.insert(quizRecommendationOffers).values({
    frontId: args.frontId,
    answerId: args.answerId,
    quizSlug: args.quizSlug,
    productSlug: args.productSlug,
    discountCodeId: createdCode.id,
    discountCode: createdCode.code,
    discountKind: effective.kind,
    discountValue: effective.value,
    variantKey,
    customerEmail: args.customerEmail,
    customerPhone,
    marketingConsent: args.marketingConsent,
    emailStatus,
    emailError,
    sentEmailAt,
    smsStatus,
    smsError,
    smsSentAt,
    expiresAt,
  }).returning();

  return { offer, emailStatus, smsStatus, variantKey, kind: effective.kind, value: effective.value };
}

/**
 * Markerer offer-raden som innløst når en ordre faktisk bruker koden.
 * Idempotent og non-fatal: kalles fra ordre-pipelinen rett etter
 * `incrementDiscountCodeUsesAtomic`. Hvis koden ikke kom fra trakten,
 * påvirkes ingen rader (UPDATE ... WHERE returnerer 0).
 */
export async function markQuizOfferRedeemed(
  discountCode: string,
  orderId: string,
): Promise<void> {
  try {
    await ensureQuizRecommendationOffersTable();
    await db.update(quizRecommendationOffers)
      .set({ redeemedOrderId: orderId, redeemedAt: new Date() })
      .where(and(
        eq(quizRecommendationOffers.discountCode, discountCode),
        isNull(quizRecommendationOffers.redeemedOrderId),
      ));
  } catch (err) {
    logger.warn(TAG, "markQuizOfferRedeemed feilet", { err: String(err), discountCode });
  }
}

/**
 * Plukker opp tilbud som nærmer seg utløp (mindre enn 2t igjen) og
 * sender én påminnelses-e-post hvis kunden har gitt samtykke. Idempotent
 * via `reminder_sent_at` (markeres uansett, så vi ikke prøver igjen).
 */
export async function processQuizOfferReminders(now: Date = new Date()): Promise<{ sent: number; skipped: number; failed: number }> {
  await ensureQuizRecommendationOffersTable();
  const twoHoursFromNow = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  let candidates: QuizRecommendationOffer[] = [];
  try {
    candidates = await db
      .select()
      .from(quizRecommendationOffers)
      .where(and(
        isNull(quizRecommendationOffers.reminderSentAt),
        isNull(quizRecommendationOffers.redeemedOrderId),
        lte(quizRecommendationOffers.expiresAt, twoHoursFromNow),
        gte(quizRecommendationOffers.expiresAt, now),
      ))
      .limit(50);
  } catch (err) {
    logger.warn(TAG, "kunne ikke laste reminder-kandidater", { err: String(err) });
    return { sent: 0, skipped: 0, failed: 0 };
  }
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const offer of candidates) {
    if (!offer.marketingConsent) {
      await db.update(quizRecommendationOffers)
        .set({ reminderSentAt: now, reminderEmailStatus: "skipped", reminderEmailError: "no_consent" })
        .where(eq(quizRecommendationOffers.id, offer.id));
      skipped++;
      continue;
    }
    const hasEmail = !!offer.customerEmail;
    const hasPhone = !!offer.customerPhone;

    if (!hasEmail && !hasPhone) {
      await db.update(quizRecommendationOffers)
        .set({ reminderSentAt: now, reminderEmailStatus: "skipped", reminderEmailError: "no_recipient" })
        .where(eq(quizRecommendationOffers.id, offer.id));
      skipped++;
      continue;
    }

    let emailResult: { status: "sent" | "skipped" | "failed"; error?: string } | null = null;
    let smsResult: { status: "sent" | "skipped" | "failed"; error?: string } | null = null;

    if (hasEmail) {
      emailResult = await sendOfferEmail({
        recipient: offer.customerEmail!,
        frontId: offer.frontId,
        code: offer.discountCode,
        kind: (offer.discountKind as "percent" | "fixed_ore" | "free_shipping"),
        value: offer.discountValue,
        productSlug: offer.productSlug,
        expiresAt: offer.expiresAt,
        reminder: true,
      });
    }

    // SMS som fallback når e-post mangler eller feiler.
    if (hasPhone && (!hasEmail || emailResult?.status === "failed")) {
      smsResult = await sendOfferSms({
        recipient: offer.customerPhone!,
        frontId: offer.frontId,
        code: offer.discountCode,
        kind: (offer.discountKind as "percent" | "fixed_ore" | "free_shipping"),
        value: offer.discountValue,
        productSlug: offer.productSlug,
        expiresAt: offer.expiresAt,
        reminder: true,
      });
    }

    await db.update(quizRecommendationOffers)
      .set({
        reminderSentAt: now,
        reminderEmailStatus: emailResult?.status ?? null,
        reminderEmailError: emailResult?.error ?? null,
        reminderSmsStatus: smsResult?.status ?? null,
        reminderSmsError: smsResult?.error ?? null,
      })
      .where(eq(quizRecommendationOffers.id, offer.id));

    const statuses = [emailResult?.status, smsResult?.status].filter(Boolean);
    if (statuses.includes("sent")) sent++;
    else if (statuses.includes("skipped")) skipped++;
    else if (statuses.includes("failed")) failed++;
    else skipped++;
  }
  if (sent + skipped + failed > 0) {
    logger.info(TAG, `Påminnelse: ${sent} sendt, ${skipped} skipped, ${failed} feilet`);
  }
  return { sent, skipped, failed };
}
