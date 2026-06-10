import { Resend } from 'resend';
import type { InsertCommunicationLog } from '@shared/schema';
import { getDefaultTemplate, interpolateTemplate } from './email-templates-defaults';
import { formatPriceWithBase, type RatesTable } from '@shared/lib/money';
import {
  formatOrderEmailPrice as sharedFormatOrderEmailPrice,
  type FormatOrderEmailPriceOptions,
} from './services/order-currency-format';

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Task #895 / #936 — last alle valuta-kurser fra DB inn i en flat
// ratetabell. Bruker `getCachedRatesTable` (TTL ~10 min) så vi unngår
// ~20 SELECT-er per ordrebekreftelse. Kaster aldri — ved feil returnerer
// cachen en tom tabell slik at `formatPriceWithBase` faller tilbake til
// regnskapsvalutaen.
async function loadCurrencyRatesTable(): Promise<RatesTable> {
  const { getCachedRatesTable } = await import('./services/currency/rates-cache');
  return getCachedRatesTable();
}

// Task #895 — felles formatter for ordrekvitteringens pris-felter.
// Eksportert for at tester kan verifisere at malen får riktig
// valuta-symbol uten å gå via Resend. Beløpene er i hele valuta-enheter
// (kroner/euro/dollar) — ikke minor units — fordi det er det
// `sendOrderConfirmationEmail` blir kalt med fra dagens kallere.
export interface BuildOrderPriceVarsInput {
  productPrice: number;
  shippingPrice: number;
  totalPrice: number;
  orderCurrency: string;
  displayCurrency: string | null;
  locale: string;
  /** Kun for tester — injeksjon av rates-tabell uten å treffe DB. */
  rates?: RatesTable;
}

export interface OrderPriceVars {
  productPriceFormatted: string;
  shippingPriceFormatted: string;
  totalPriceFormatted: string;
}

export async function buildOrderPriceVars(input: BuildOrderPriceVarsInput): Promise<OrderPriceVars> {
  const orderCcy = (input.orderCurrency || 'NOK').toUpperCase();
  const displayCcy = input.displayCurrency ? input.displayCurrency.toUpperCase() : null;
  const rates = input.rates ?? (displayCcy && displayCcy !== orderCcy ? await loadCurrencyRatesTable() : {});
  const fmt = (amountMajor: number) => formatPriceWithBase({
    amountMinor: Math.round(amountMajor * 100),
    baseCurrency: orderCcy,
    displayCurrency: displayCcy,
    locale: input.locale,
    rates,
  });
  return {
    productPriceFormatted: fmt(input.productPrice),
    shippingPriceFormatted: fmt(input.shippingPrice),
    totalPriceFormatted: fmt(input.totalPrice),
  };
}

// Task #935 — variant av `buildOrderPriceVars` for kvitterings-maler som
// bare har ett beløp (refusjon, faktura-utstedt). Tar minor units (øre)
// så vi unngår øre→kr-konverteringer i kallere som henter direkte fra
// `invoices.amount` / `withdrawal_requests.refund_amount`. Returnerer
// samme «displayCcy (NOK)»-streng som `buildOrderPriceVars` bruker,
// med samme rates-fallback (tom tabell ⇒ kun base).
export interface BuildSingleAmountVarInput {
  /** Beløp i minor units (øre for NOK). */
  amountMinor: number;
  orderCurrency: string;
  displayCurrency: string | null;
  locale: string;
  /** Kun for tester — injeksjon av rates-tabell uten å treffe DB. */
  rates?: RatesTable;
}

export async function buildSingleAmountVar(input: BuildSingleAmountVarInput): Promise<string> {
  const orderCcy = (input.orderCurrency || 'NOK').toUpperCase();
  const displayCcy = input.displayCurrency ? input.displayCurrency.toUpperCase() : null;
  const rates = input.rates ?? (displayCcy && displayCcy !== orderCcy ? await loadCurrencyRatesTable() : {});
  return formatPriceWithBase({
    amountMinor: Math.round(input.amountMinor),
    baseCurrency: orderCcy,
    displayCurrency: displayCcy,
    locale: input.locale,
    rates,
  });
}

async function logCommunication(data: InsertCommunicationLog): Promise<void> {
  try {
    const { storage } = await import('./storage');
    await storage.createCommunicationLog(data);
  } catch (err) {
    console.error('[CommLog] Failed to log communication:', err);
  }
}

interface LogAndSendOptions {
  type: string;
  to: string;
  recipientName?: string;
  from: string;
  subject: string;
  html: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  metadata?: Record<string, unknown>;
  // Task #486 — front-id for tenant-billing-måling. Best-effort: hvis null
  // (system-mail uten kjent front), telles ikke på noen kvote.
  frontId?: string | null;
}

async function logAndSend(client: Resend, options: LogAndSendOptions): Promise<string | null> {
  try {
    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      console.warn(`[OUTBOUND BLOCKED] E-post ikke sendt (dev-modus) → ${options.to} | ${options.subject}`);
      await logCommunication({
        channel: "email",
        type: options.type,
        recipientAddress: options.to,
        recipientName: options.recipientName || null,
        senderAddress: options.from,
        subject: options.subject,
        htmlContent: options.html,
        status: "blocked_dev",
        relatedEntityType: options.relatedEntityType || null,
        relatedEntityId: options.relatedEntityId || null,
        metadata: options.metadata || null,
      });
      return null;
    }
    // Task #448 — fang Resend-id-en så daglig backup-pull kan reconcilie events.
    // Task #846 — returnér providerMessageId slik at survey_invitations kan
    // lagre den og webhook-en kan synke åpninger/leveranse direkte.
    const sendResult = await client.emails.send({
      from: options.from,
      to: options.to,
      subject: options.subject,
      html: options.html,
    });
    const providerMessageId = sendResult?.data?.id ?? null;
    const metaWithId = providerMessageId
      ? { ...(options.metadata || {}), provider: "resend", providerMessageId }
      : (options.metadata || null);
    await logCommunication({
      channel: "email",
      type: options.type,
      recipientAddress: options.to,
      recipientName: options.recipientName || null,
      senderAddress: options.from,
      subject: options.subject,
      htmlContent: options.html,
      status: "sent",
      relatedEntityType: options.relatedEntityType || null,
      relatedEntityId: options.relatedEntityId || null,
      metadata: metaWithId,
    });
    // Task #486 — tenant-billing-måling (best-effort, kaster aldri).
    if (options.frontId) {
      try {
        const { recordUsage } = await import("./services/tenant-billing/meters");
        await recordUsage(options.frontId, "emails", 1);
      } catch { /* ignore */ }
    }
    return providerMessageId;
  } catch (error) {
    await logCommunication({
      channel: "email",
      type: options.type,
      recipientAddress: options.to,
      recipientName: options.recipientName || null,
      senderAddress: options.from,
      subject: options.subject,
      htmlContent: options.html,
      status: "failed",
      errorMessage: error instanceof Error ? error.message : String(error),
      relatedEntityType: options.relatedEntityType || null,
      relatedEntityId: options.relatedEntityId || null,
      metadata: options.metadata || null,
    });
    throw error;
  }
}

async function getCredentials() {
  const { requireConnectorSettings } = await import('./lib/replit-connector');
  const settings = await requireConnectorSettings('resend');
  if (!settings.api_key) {
    throw new Error('Resend not connected');
  }
  return { apiKey: settings.api_key, fromEmail: settings.from_email };
}

// Task #1014 — eksportert slik at scheduler-jobber (f.eks. ukentlig
// connector-rapport) kan sende e-post med vedlegg via Resend-klienten
// direkte. `sendGenericEmail` støtter ikke `attachments`.
export async function getResendClient() {
  const { apiKey, fromEmail } = await getCredentials();
  const { makeResend } = await import("./lib/outbound-guard");
  return { client: makeResend(apiKey), fromEmail };
}

async function loadTemplateState(type: string): Promise<{ exists: boolean; isActive: boolean; subject?: string; htmlContent?: string }> {
  try {
    const { storage } = await import('./storage');
    const dbTemplate = await storage.getEmailTemplateByType(type);
    if (dbTemplate) {
      return {
        exists: true,
        isActive: dbTemplate.isActive !== false,
        subject: dbTemplate.subject,
        htmlContent: dbTemplate.htmlContent,
      };
    }
  } catch (err) {
    console.error('[Email] Failed to load template from DB, using default:', err);
  }
  return { exists: false, isActive: true };
}

function resolveTemplate(type: string, variables: Record<string, string>): { subject: string; html: string } {
  const defaultTpl = getDefaultTemplate(type);
  if (!defaultTpl) throw new Error(`No default template found for type: ${type}`);
  return {
    subject: interpolateTemplate(defaultTpl.subject, variables),
    html: interpolateTemplate(defaultTpl.htmlContent, variables),
  };
}

async function resolveTemplateWithDb(
  type: string,
  variables: Record<string, string>,
  opts?: { frontId?: string | null },
): Promise<{ subject: string; html: string } | null> {
  const state = await loadTemplateState(type);
  if (state.exists && !state.isActive) {
    console.log(`[Email] Skipping ${type} — template deactivated by admin`);
    return null;
  }
  // Task #2248 — auto-inject brand-tokens fra front. Brukerleverte variables
  // overstyrer hvis kalleren allerede har satt en brand-verdi (sjelden).
  const { resolveFrontBrand, brandTokens } = await import("./services/front-brand");
  const brand = await resolveFrontBrand(opts?.frontId ?? null);
  const merged: Record<string, string> = { ...brandTokens(brand), ...variables };
  if (state.exists && state.subject && state.htmlContent) {
    return {
      subject: interpolateTemplate(state.subject, merged),
      html: interpolateTemplate(state.htmlContent, merged),
    };
  }
  return resolveTemplate(type, merged);
}

export async function sendFraudAlert(order: {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  fraudScore: number;
  fraudFlags: string | null;
  orderValue: number;
  createdAt: Date | string;
}, adminEmail: string): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const flags = order.fraudFlags ? JSON.parse(order.fraudFlags) : [];
    const flagsList = flags.map((f: string) => `<li style="color:#dc2626;margin:4px 0">${escapeHtml(f)}</li>`).join('');
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const __tpl = await resolveTemplateWithDb("fraud_alert", {
      orderId: order.id,
      firstName: escapeHtml(order.firstName),
      lastName: escapeHtml(order.lastName),
      phone: escapeHtml(order.phone),
      email: escapeHtml(order.email),
      orderValue: String(order.orderValue),
      fraudScore: String(order.fraudScore),
      fraudFlags: flagsList,
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "fraud_alert", to: adminEmail, from, subject, html, relatedEntityType: "order", relatedEntityId: order.id });
    console.log(`[Email] Fraud alert sent for order ${order.id}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send fraud alert:', error);
    return false;
  }
}

export async function sendOrderPendingEmail(
  customerEmail: string,
  firstName: string,
  // Task #950 — valgfri pris-kontekst slik at pending-eposten kan vise
  // ordretotalen i kundens valgte valuta + NOK i parantes (samme mønster
  // som ordre-bekreftelses-eposten). Når `totalPrice` mangler beholder
  // malen sin opprinnelige form uten beløpsblokk.
  priceCtx?: {
    totalPrice: number;
    displayCurrency?: string | null;
    displayLocale?: string | null;
    currencyRates?: RatesTable;
  },
  // Task #2248 — front-aware brand resolution.
  frontId?: string | null,
): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const { resolveFrontBrand } = await import('./services/front-brand');
    const brand = await resolveFrontBrand(frontId ?? null);
    const from = fromEmail || brand.brandFromEmail;

    let totalPriceFormatted = "";
    if (priceCtx) {
      const formatted = sharedFormatOrderEmailPrice({
        amountKr: priceCtx.totalPrice,
        baseCurrency: "NOK",
        baseLocale: "nb-NO",
        displayCurrency: priceCtx.displayCurrency ?? null,
        displayLocale: priceCtx.displayLocale ?? null,
        rates: priceCtx.currencyRates ?? {},
      });
      // Render som " på <beløp>" så den glir naturlig inn i takke-setningen.
      // Tom streng når kallere ikke gir pris-kontekst.
      totalPriceFormatted = ` på ${formatted}`;
    }

    const __tpl = await resolveTemplateWithDb("order_pending", {
      firstName: escapeHtml(firstName),
      // Task #950 — render-variabel som default-malen flettes inn med.
      // Tom streng ⇒ malen viser ingen beløpslinje (bakoverkompatibel
      // for kallere som ikke sender pris-kontekst).
      totalPriceFormatted: escapeHtml(totalPriceFormatted),
    }, { frontId: frontId ?? null });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "order_pending", to: customerEmail, recipientName: firstName, from, subject, html, frontId: frontId ?? null });
    console.log(`[Email] Order pending email sent to ${customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send order pending email:', error);
    return false;
  }
}

export async function sendReviewEmail(params: {
  adminEmail: string;
  articleTitle: string;
  articleExcerpt: string;
  publishDate: string;
  magicLinkUrl: string;
  sectionCount: number;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const __tpl = await resolveTemplateWithDb("article_review", {
      articleTitle: escapeHtml(params.articleTitle),
      articleExcerpt: escapeHtml(params.articleExcerpt),
      publishDate: escapeHtml(params.publishDate),
      sectionCount: String(params.sectionCount),
      magicLinkUrl: params.magicLinkUrl,
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "article_review", to: params.adminEmail, from, subject, html, relatedEntityType: "article" });
    console.log(`[Email] Review email sent for article: ${params.articleTitle}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send review email:', error);
    return false;
  }
}

export async function sendContentPlanReadyEmail(params: {
  adminEmail: string;
  monthName: string;
  year: number;
  itemCount: number;
  pillarCount: number;
  researchCount: number;
  adminUrl: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const __tpl = await resolveTemplateWithDb("content_plan", {
      monthName: escapeHtml(params.monthName),
      year: String(params.year),
      itemCount: String(params.itemCount),
      pillarCount: String(params.pillarCount),
      researchCount: String(params.researchCount),
      adminUrl: params.adminUrl,
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "content_plan", to: params.adminEmail, from, subject, html });
    console.log(`[Email] Content plan ready email sent for ${params.monthName} ${params.year}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send content plan ready email:', error);
    return false;
  }
}

export async function sendAbandonedCartEmail(cart: {
  email: string;
  firstName: string;
  phone: string;
  recoveryToken: string;
  // Task #2248 — front-id fra abandoned_carts.front_id (eller orders.front_id).
  frontId?: string | null;
}, baseUrl: string): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    // Task #332: bind token til e-post-hash slik at en lekket recovery-URL
    // ikke kan kombineres med en gjettet token for å hente ut PII.
    const { emailBindingHash } = await import("./security/lookup-token");
    const eh = emailBindingHash(cart.email);
    const recoveryLink = `${baseUrl}/bestill?recover=${cart.recoveryToken}&eh=${eh}`;
    const brand = await (await import('./services/front-brand')).resolveFrontBrand(cart.frontId ?? null);
    const from = fromEmail || brand.brandFromEmail;

    const __tpl = await resolveTemplateWithDb("abandoned_cart", {
      firstName: escapeHtml(cart.firstName),
      recoveryLink,
    }, { frontId: cart.frontId ?? null });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "abandoned_cart", to: cart.email, recipientName: cart.firstName, from, subject, html, relatedEntityType: "abandoned_cart", frontId: cart.frontId ?? null });
    console.log(`[Email] Abandoned cart email sent to ${cart.email}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send abandoned cart email:', error);
    return false;
  }
}

export async function sendAdSyncErrorEmail(platform: string, errorMsg: string, consecutiveErrors: number): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const adminEmail = process.env.ADMIN_EMAIL || 'andre@hefnerholdings.com';
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const __tpl = await resolveTemplateWithDb("ad_sync_error", {
      platform: escapeHtml(platform),
      errorMsg: escapeHtml(errorMsg),
      consecutiveErrors: String(consecutiveErrors),
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "ad_sync_error", to: adminEmail, from, subject, html, metadata: { platform, consecutiveErrors } });
    console.log(`[Email] Ad sync error alert sent for ${platform}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send ad sync error email:', error);
    return false;
  }
}

export async function sendPortalAlertEmail(params: {
  recipientEmail: string;
  recipientName: string;
  campaignName: string;
  kpiType: string;
  actualValue: number;
  threshold: number;
  operator: string;
  alertLevel: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();

    const levelColors: Record<string, string> = {
      kritisk: "#dc2626",
      advarsel: "#f59e0b",
      info: "#3b82f6",
    };
    const levelLabels: Record<string, string> = {
      kritisk: "KRITISK",
      advarsel: "ADVARSEL",
      info: "INFO",
    };
    const color = levelColors[params.alertLevel] || "#3b82f6";
    const label = levelLabels[params.alertLevel] || "INFO";
    const operatorLabel = params.operator === "over" ? "over" : "under";
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const __tpl = await resolveTemplateWithDb("portal_alert", {
      campaignName: escapeHtml(params.campaignName),
      kpiType: params.kpiType.toUpperCase(),
      actualValue: String(params.actualValue),
      threshold: String(params.threshold),
      operatorLabel,
      alertLabel: label,
      alertColor: color,
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "portal_alert", to: params.recipientEmail, recipientName: params.recipientName, from, subject, html, relatedEntityType: "campaign", metadata: { campaignName: params.campaignName, alertLevel: params.alertLevel } });
    console.log(`[Email] Portal alert sent to ${params.recipientEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send portal alert:', error);
    return false;
  }
}

export async function sendReviewRequestEmail(params: {
  customerEmail: string;
  firstName: string;
  reviewUrl: string;
  videoReviewUrl?: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
    const videoReviewUrl = params.videoReviewUrl || params.reviewUrl.replace("/anmeldelse", "/videoanmeldelse") || `${baseUrl}/videoanmeldelse`;
    const __tpl = await resolveTemplateWithDb("review_request", {
      firstName: escapeHtml(params.firstName),
      reviewUrl: params.reviewUrl,
      videoReviewUrl,
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "review_request", to: params.customerEmail, recipientName: params.firstName, from, subject: subject, html: html });
    console.log(`[Email] Review request email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send review request email:', error);
    return false;
  }
}

// Task #881 — formatter pris for ordre-kvitteringer. Hvis kunden valgte en
// annen visnings-valuta i kassen (orders.display_currency != base) viser
// vi visnings-prisen primært og base-prisen i parantes — slik takk-sidens
// `order_currency_notice` allerede signaliserer. Når kursdata mangler
// faller vi tilbake til kun base-valuta så vi aldri sender feil pris.
//
// Task #950 — selve implementasjonen ble flyttet til
// `server/services/order-currency-format.ts` så SMS- og inkasso-flyten
// kan bruke samme helper. Re-eksporten her bevarer eksisterende kallere.
export function formatOrderEmailPrice(opts: FormatOrderEmailPriceOptions): string {
  return sharedFormatOrderEmailPrice(opts);
}

export async function sendOrderConfirmationEmail(params: {
  customerEmail: string;
  firstName: string;
  orderNumber: string;
  productName: string;
  productDescription: string;
  productPrice: number;
  shippingPrice: number;
  totalPrice: number;
  subscriptionInfo?: string;
  customerPhone?: string;
  referralCode?: string;
  referralUrl?: string;
  recommendedProducts?: Array<{ name: string; price: number; url?: string }>;
  // Task #881 — visnings-valuta + locale fra orders.display_currency /
  // display_locale. Når satt formatteres beløpene primært i denne
  // valutaen med base-prisen i parantes. NULL = vis kun base-valuta
  // (NOK / nb-NO).
  displayCurrency?: string | null;
  displayLocale?: string | null;
  // Currency-rates-tabellen (NOK→quote osv.). Bygges av kallere via
  // buildRatesTable(currency_rates). Brukes av formatOrderEmailPrice
  // for å konvertere base→display.
  currencyRates?: RatesTable;
  // Task #2248 — front-id fra orders.front_id slik at brand-tokens og
  // avsender-adresse hentes fra riktig tenant.
  frontId?: string | null;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const brand = await (await import('./services/front-brand')).resolveFrontBrand(params.frontId ?? null);
    const from = fromEmail || brand.brandFromEmail;

    const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
    const minSideUrl = params.customerPhone
      ? `${baseUrl}/min-side?phone=${encodeURIComponent(params.customerPhone)}`
      : `${baseUrl}/min-side`;

    // Task #881 — bygg formatterte pris-strenger som inkluderer både
    // visnings- og base-valuta når kunden valgte en annen valuta i
    // kassen. Bruker samme `formatPrice` fra `shared/lib/money.ts` som
    // storefronten, så tall, separator og symbol-plassering matcher.
    const baseCurrency = "NOK";
    const baseLocale = "nb-NO";
    const displayCurrency = params.displayCurrency ?? null;
    const displayLocale = params.displayLocale ?? null;
    const rates = params.currencyRates ?? {};
    const productPriceFormatted = formatOrderEmailPrice({
      amountKr: params.productPrice,
      baseCurrency, baseLocale, displayCurrency, displayLocale, rates,
    });
    const shippingPriceFormatted = formatOrderEmailPrice({
      amountKr: params.shippingPrice,
      baseCurrency, baseLocale, displayCurrency, displayLocale, rates,
    });
    const totalPriceFormatted = formatOrderEmailPrice({
      amountKr: params.totalPrice,
      baseCurrency, baseLocale, displayCurrency, displayLocale, rates,
    });

    // Render anbefalte produkter som enkle linjer (1–2 stk). Pris
    // formatteres med samme display+base-logikk som hovedordren.
    const recommendedHtml = (params.recommendedProducts ?? [])
      .slice(0, 4)
      .map((p) => {
        const priceLabel = formatOrderEmailPrice({
          amountKr: p.price,
          baseCurrency, baseLocale, displayCurrency, displayLocale, rates,
        });
        const label = `${escapeHtml(p.name)} — ${escapeHtml(priceLabel)}`;
        return p.url
          ? `<p style="margin:6px 0;color:#1C1C1C;font-size:13px"><a href="${escapeHtml(p.url)}" style="color:#C9A432;text-decoration:none">• ${label}</a></p>`
          : `<p style="margin:6px 0;color:#1C1C1C;font-size:13px">• ${label}</p>`;
      })
      .join("");

    const __tpl = await resolveTemplateWithDb("order_confirmation", {
      firstName: escapeHtml(params.firstName),
      orderNumber: escapeHtml(params.orderNumber),
      productName: escapeHtml(params.productName),
      productDescription: escapeHtml(params.productDescription),
      // Behold de gamle numeriske variablene for bakoverkompatibilitet
      // med admin-tilpassede maler — de viser fortsatt kun base-pris.
      productPrice: String(params.productPrice),
      shippingPrice: String(params.shippingPrice),
      totalPrice: String(params.totalPrice),
      // Task #881 — nye formatterte variabler som default-templaten
      // bruker. Inneholder visnings-valuta + base-valuta i parantes når
      // kunden valgte en annen valuta i kassen.
      productPriceFormatted: escapeHtml(productPriceFormatted),
      shippingPriceFormatted: escapeHtml(shippingPriceFormatted),
      totalPriceFormatted: escapeHtml(totalPriceFormatted),
      subscriptionInfo: params.subscriptionInfo ? escapeHtml(params.subscriptionInfo) : "",
      minSideUrl,
      referralCode: params.referralCode ? escapeHtml(params.referralCode) : "",
      referralUrl: params.referralUrl || `${baseUrl}/verv`,
      recommendedProducts: recommendedHtml || `<p style="margin:0;color:#999;font-size:13px">Se hele utvalget på <a href="${baseUrl}" style="color:#C9A432;text-decoration:none">betakaroten.plus</a></p>`,
    }, { frontId: params.frontId ?? null });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "order_confirmation", to: params.customerEmail, recipientName: params.firstName, from, subject, html, relatedEntityType: "order", relatedEntityId: params.orderNumber, frontId: params.frontId ?? null });
    console.log(`[Email] Order confirmation email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send order confirmation email:', error);
    return false;
  }
}

// Task #748 — Win-back-flow for kansellerte abonnenter. Step 1/2/3 styres
// av samme sender med templateType-parameter; planlegges i `winback_queue`
// og plukkes opp av processWinbackQueue.
export async function sendWinbackEmail(params: {
  customerEmail: string;
  firstName: string;
  templateType: "winback_step1" | "winback_step2" | "winback_step3";
  reactivateUrl?: string;
  discountAmount?: number;
  discountCode?: string;
  // Task #2518 — kunde-/front-id slik at win-back-malen kan vise
  // personaliserte produkt-anbefalinger med klikk-sporing.
  customerId?: string | null;
  frontId?: string | null;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;
    const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
    const reactivateUrl = params.reactivateUrl || `${baseUrl}/min-side/abonnement?reaktiver=1`;

    // Task #2518 — bygg anbefalings-blokk (3–4 produkter, personlig
    // hvis customerId er kjent, trending ellers). Helperen logger
    // impressions og bygger sporings-URLer.
    let recommendedHtml = "";
    try {
      const { buildEmailRecommendationsBlock } = await import(
        "./services/email/recommendations-block"
      );
      const recs = await buildEmailRecommendationsBlock({
        kind: params.templateType,
        customerId: params.customerId ?? null,
        frontId: params.frontId ?? null,
        baseUrl,
        limit: 4,
      });
      recommendedHtml = recs.html;
    } catch (recErr) {
      console.warn('[Email] winback recommendations build failed:', recErr);
    }

    const vars: Record<string, string> = {
      firstName: escapeHtml(params.firstName),
      minSideUrl: `${baseUrl}/min-side`,
      reactivateUrl,
      recommendedProducts: recommendedHtml,
    };
    if (params.templateType === "winback_step3") {
      vars.discountAmount = String(params.discountAmount ?? 200);
      vars.discountCode = escapeHtml(params.discountCode ?? "VELKOMMEN-TILBAKE");
    }

    const __tpl = await resolveTemplateWithDb(params.templateType, vars);
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: params.templateType, to: params.customerEmail, recipientName: params.firstName, from, subject, html });
    console.log(`[Email] Winback ${params.templateType} sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send winback email:', error);
    return false;
  }
}

export async function sendVideoApprovedEmail(params: {
  customerEmail: string;
  firstName: string;
  giftCardCode: string;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const __tpl = await resolveTemplateWithDb("video_approved", {
      firstName: escapeHtml(params.firstName),
      giftCardCode: escapeHtml(params.giftCardCode),
    });
    if (!__tpl) return false;
    const { subject, html } = __tpl;

    await logAndSend(client, { type: "video_approved", to: params.customerEmail, recipientName: params.firstName, from, subject, html });
    console.log(`[Email] Video approved email sent to ${params.customerEmail}`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send video approved email:', error);
    return false;
  }
}

export async function sendCustomerPortalEmail(params: {
  to: string;
  templateType: string;
  variables: Record<string, string>;
  frontId?: string | null;
}): Promise<boolean> {
  const r = await sendCustomerPortalEmailWithMessageId(params);
  return r.ok;
}

// Task #846 — variant av sendCustomerPortalEmail som returnerer Resend-ens
// messageId i tillegg til ok-flagget. Brukes av survey-invitasjons-flyten
// slik at vi kan persiste `survey_invitations.message_id` og synke
// åpninger/leveringer fra Resend-webhooken direkte. Tar også valgfri
// `subjectOverride` slik at A/B-emnefelt-test kan injisere variant-tittel
// uten å duplisere maler.
export async function sendCustomerPortalEmailWithMessageId(params: {
  to: string;
  templateType: string;
  variables: Record<string, string>;
  subjectOverride?: string;
  // Task #2248 — front-id (kunde- eller ordre-kontekst) for tenant-aware brand.
  frontId?: string | null;
}): Promise<{ ok: boolean; messageId: string | null }> {
  try {
    const { client, fromEmail } = await getResendClient();
    const brand = await (await import('./services/front-brand')).resolveFrontBrand(params.frontId ?? null);
    const from = fromEmail || brand.brandFromEmail;

    const escaped: Record<string, string> = {};
    for (const [k, v] of Object.entries(params.variables)) {
      escaped[k] = escapeHtml(String(v ?? ''));
    }

    const __tpl = await resolveTemplateWithDb(params.templateType, escaped, { frontId: params.frontId ?? null });
    if (!__tpl) return { ok: false, messageId: null };
    const { subject, html } = __tpl;
    const finalSubject = params.subjectOverride && params.subjectOverride.trim().length > 0
      ? params.subjectOverride.trim()
      : subject;

    const messageId = await logAndSend(client, {
      type: params.templateType,
      to: params.to,
      from,
      subject: finalSubject,
      html,
      relatedEntityType: 'customer_portal',
    });
    return { ok: true, messageId };
  } catch (error) {
    console.error(`[Email] Failed to send customer portal email (${params.templateType}):`, error);
    return { ok: false, messageId: null };
  }
}

export async function sendUserInviteEmail(params: {
  to: string;
  acceptUrl: string;
  role: string;
  inviterName?: string | null;
  expiresAt: Date;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

    const brand = await (await import('./services/front-brand')).resolveFrontBrand();
    const inviter = params.inviterName ? escapeHtml(params.inviterName) : `${brand.brandName}-teamet`;
    const expires = params.expiresAt.toLocaleDateString('nb-NO', {
      day: '2-digit', month: 'long', year: 'numeric',
    });

    const subject = `Du er invitert til ${brand.brandName} admin (${params.role})`;
    const html = `
<!doctype html><html lang="nb"><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:32px;color:#0f172a">
  <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;border:1px solid #e2e8f0;padding:32px">
    <tr><td>
      <h1 style="margin:0 0 8px;font-size:20px;color:#0f172a">Velkommen til ${brand.brandName} admin</h1>
      <p style="margin:0 0 16px;color:#475569;line-height:1.5">${inviter} har invitert deg til admin-panelet med rollen <strong>${escapeHtml(params.role)}</strong>.</p>
      <p style="margin:0 0 24px;color:#475569;line-height:1.5">Klikk knappen under for å sette passord og fullføre kontoen din. Lenken er gyldig til <strong>${expires}</strong>.</p>
      <p style="margin:0 0 24px"><a href="${params.acceptUrl}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600">Aksepter invitasjon</a></p>
      <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.5">Hvis knappen ikke virker, kopier denne lenken inn i nettleseren:<br><span style="word-break:break-all">${params.acceptUrl}</span></p>
    </td></tr>
  </table>
</body></html>`;

    await logAndSend(client, {
      type: 'user_invite',
      to: params.to,
      from,
      subject,
      html,
      relatedEntityType: 'user_invite',
      metadata: { role: params.role, expiresAt: params.expiresAt.toISOString() },
    });
    console.log(`[Email] Invite sent to ${params.to} (role=${params.role})`);
    return true;
  } catch (error) {
    console.error('[Email] Failed to send invite email:', error);
    return false;
  }
}

// Task #452 — generisk send for cross-channel og marketing-flows.
// Bruker rå HTML/tekst uten template-lookup. Returnerer ok/feil slik at
// orkestreringslag kan telle suksess pr kanal.
export async function sendGenericEmail(params: {
  to: string;
  subject: string;
  html?: string;
  text?: string;
  recipientName?: string;
  type?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  metadata?: Record<string, unknown>;
  // Task #486 — front-id for tenant-billing-måling.
  frontId?: string | null;
  // Task #2250 — valgfrie PDF/binær-vedlegg. Når satt sender vi via
  // Resend SDK direkte (logAndSend støtter ikke attachments) men beholder
  // samme communication_logs-kontrakt: én rad pr utsending med status
  // sent/failed/blocked_dev og samme metadata-form.
  attachments?: Array<{ filename: string; content: Buffer }>;
}): Promise<{ ok: boolean; error?: string }> {
  const html = params.html ?? `<p>${escapeHtml(params.text ?? "")}</p>`;
  const type = params.type ?? "marketing_generic";
  // Front-aware from-adresse: hvis kalleren oppgir frontId bruker vi
  // brand-resolveren slik at f.eks. Ditt Selskap sender med Ditt Selskap-avsender.
  const brand = await (await import('./services/front-brand')).resolveFrontBrand(params.frontId ?? null);
  const from = brand.brandFromEmail;
  // Task #905 — sendGenericEmail er kontrakt-mässig "logger alltid": kallere
  // (f.eks. /reply-fritekst-grenen) hopper bevisst over å skrive en ekstra
  // communication_logs-rad fordi vi lover å logge selv. Tidligere bailet vi
  // ut FØR logAndSend hvis getResendClient kastet (f.eks. ingen Resend-
  // konfig i test-env), noe som førte til at meldingen "forsvant" fra
  // Kunde-Hub-tidslinjen. Vi splitter derfor try/catch så vi alltid skriver
  // én rad — enten "sent", "failed" (Resend-API feilet) eller "failed"
  // (ingen Resend-klient).
  let client: Resend;
  let fromEmail: string;
  try {
    const r = await getResendClient();
    client = r.client;
    fromEmail = r.fromEmail || from;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    await logCommunication({
      channel: "email",
      type,
      recipientAddress: params.to,
      recipientName: params.recipientName ?? null,
      senderAddress: from,
      subject: params.subject,
      htmlContent: html,
      status: "failed",
      errorMessage: msg,
      relatedEntityType: params.relatedEntityType ?? null,
      relatedEntityId: params.relatedEntityId ?? null,
      metadata: params.metadata ?? null,
    });
    return { ok: false, error: msg };
  }
  // Task #2250 — attachments-grenen: Resend krever attachments i selve
  // emails.send-kallet, så vi må forbi logAndSend og logge selv. Vi
  // beholder logAndSend-kontrakten (status sent/failed/blocked_dev,
  // providerMessageId i metadata, frontId-måling).
  if (params.attachments && params.attachments.length > 0) {
    const attMeta = params.attachments.map((a) => a.filename);
    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      console.warn(`[OUTBOUND BLOCKED] E-post med vedlegg ikke sendt → ${params.to} | ${params.subject}`);
      await logCommunication({
        channel: "email",
        type,
        recipientAddress: params.to,
        recipientName: params.recipientName ?? null,
        senderAddress: fromEmail,
        subject: params.subject,
        htmlContent: html,
        status: "blocked_dev",
        relatedEntityType: params.relatedEntityType ?? null,
        relatedEntityId: params.relatedEntityId ?? null,
        metadata: { ...(params.metadata ?? {}), attachmentFilenames: attMeta },
      });
      return { ok: true };
    }
    try {
      const sendResult = await client.emails.send({
        from: fromEmail,
        to: params.to,
        subject: params.subject,
        html,
        ...(params.text ? { text: params.text } : {}),
        attachments: params.attachments.map((a) => ({
          filename: a.filename,
          content: a.content.toString("base64"),
        })),
      });
      const apiError = (sendResult as { error?: { message?: string } } | undefined)?.error;
      if (apiError) {
        const msg = apiError.message ?? "Resend-feil";
        await logCommunication({
          channel: "email",
          type,
          recipientAddress: params.to,
          recipientName: params.recipientName ?? null,
          senderAddress: fromEmail,
          subject: params.subject,
          htmlContent: html,
          status: "failed",
          errorMessage: msg,
          relatedEntityType: params.relatedEntityType ?? null,
          relatedEntityId: params.relatedEntityId ?? null,
          metadata: { ...(params.metadata ?? {}), attachmentFilenames: attMeta },
        });
        return { ok: false, error: msg };
      }
      const providerMessageId = (sendResult as { data?: { id?: string } } | undefined)?.data?.id ?? null;
      const metaWithId: Record<string, unknown> = {
        ...(params.metadata ?? {}),
        attachmentFilenames: attMeta,
      };
      if (providerMessageId) {
        metaWithId.provider = "resend";
        metaWithId.providerMessageId = providerMessageId;
      }
      await logCommunication({
        channel: "email",
        type,
        recipientAddress: params.to,
        recipientName: params.recipientName ?? null,
        senderAddress: fromEmail,
        subject: params.subject,
        htmlContent: html,
        status: "sent",
        relatedEntityType: params.relatedEntityType ?? null,
        relatedEntityId: params.relatedEntityId ?? null,
        metadata: metaWithId,
      });
      if (params.frontId) {
        try {
          const { recordUsage } = await import("./services/tenant-billing/meters");
          await recordUsage(params.frontId, "emails", 1);
        } catch { /* ignore */ }
      }
      return { ok: true };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await logCommunication({
        channel: "email",
        type,
        recipientAddress: params.to,
        recipientName: params.recipientName ?? null,
        senderAddress: fromEmail,
        subject: params.subject,
        htmlContent: html,
        status: "failed",
        errorMessage: msg,
        relatedEntityType: params.relatedEntityType ?? null,
        relatedEntityId: params.relatedEntityId ?? null,
        metadata: { ...(params.metadata ?? {}), attachmentFilenames: attMeta },
      });
      return { ok: false, error: msg };
    }
  }

  try {
    await logAndSend(client, {
      type,
      to: params.to,
      from: fromEmail,
      subject: params.subject,
      html,
      recipientName: params.recipientName,
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
      metadata: params.metadata,
      frontId: params.frontId ?? null,
    });
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, error: msg };
  }
}

// Task #2615 — kort "vi har refundert" transaksjons-e-post til kunden
// når booking/billett-utstedelse feilet ETTER vellykket Stripe-betaling
// og vi automatisk refunderte intent-en. Best-effort: hvis Resend ikke
// er koblet på (typisk i utvikling) returnerer vi {ok:false} og kalleren
// kan logge det uten å feile selve refusjons-flyten.
export async function sendAutoRefundEmail(params: {
  to: string;
  firstName?: string | null;
  amountOre: number;
  currency?: string | null;
  kind: string;            // "booking_prepayment" | "ticket_purchase" | ...
  reason: string;          // "refunded" | "intent_cancelled"
  intentId: string;
  frontId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const kindLabel =
      params.kind === "ticket_purchase" ? "billettkjøpet"
      : params.kind === "booking_prepayment" ? "bookingen"
      : "bestillingen";
    const reasonLabel =
      params.reason === "intent_cancelled"
        ? "Vi måtte avbryte før belastningen ble fullført"
        : "Bestillingen kunne ikke fullføres";
    const ccy = (params.currency || "nok").toUpperCase();
    const amountFormatted = await buildSingleAmountVar({
      amountMinor: params.amountOre,
      orderCurrency: ccy,
      displayCurrency: null,
      locale: "nb-NO",
    });
    const intentRef = params.intentId.length > 18
      ? `${params.intentId.slice(0, 14)}…${params.intentId.slice(-4)}`
      : params.intentId;
    const minSideUrl = (process.env.STOREFRONT_PUBLIC_URL || "").replace(/\/$/, "") + "/min-side";

    const tpl = await resolveTemplateWithDb("auto_refund_receipt", {
      firstName: escapeHtml(params.firstName || "kunde"),
      amountFormatted: escapeHtml(amountFormatted),
      reasonLabel: escapeHtml(reasonLabel),
      kindLabel: escapeHtml(kindLabel),
      intentRef: escapeHtml(intentRef),
      minSideUrl,
    }, { frontId: params.frontId ?? null });
    if (!tpl) return { ok: false, error: "Mal deaktivert" };

    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || (await (await import('./services/front-brand')).resolveFrontBrand(params.frontId ?? null)).brandFromEmail;
    await logAndSend(client, {
      type: "auto_refund_receipt",
      to: params.to,
      recipientName: params.firstName || undefined,
      from,
      subject: tpl.subject,
      html: tpl.html,
      relatedEntityType: "stripe_payment_intent",
      relatedEntityId: params.intentId,
      frontId: params.frontId ?? null,
      metadata: { amountOre: params.amountOre, currency: ccy, kind: params.kind, reason: params.reason },
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

// Task #1717 — send gavekort-kvittering (PDF som vedlegg) til kundens
// registrerte e-post fra Min side. Bruker samme template-oppslag som
// andre kunde-mailer (DB-mal slår default; deaktivert mal ⇒ vi sender
// ingenting og rapporterer ok=false). Vi går utenom `logAndSend`-helpen
// fordi Resend SDK-en trenger `attachments`-feltet, og logger
// communication_logs manuelt på samme form som logAndSend.
export async function sendGiftCardReceiptEmail(params: {
  to: string;
  recipientName?: string | null;
  pdf: Buffer;
  pdfFilename: string;
  variables: {
    firstName: string;
    maskedCode: string;
    currentBalanceFormatted: string;
    initialBalanceFormatted: string;
    txCount: string;
    minSideUrl: string;
  };
  relatedEntityType?: string;
  relatedEntityId?: string;
  metadata?: Record<string, unknown>;
}): Promise<{ ok: boolean; error?: string }> {
  const tpl = await resolveTemplateWithDb("gift_card_receipt", {
    firstName: escapeHtml(params.variables.firstName),
    maskedCode: escapeHtml(params.variables.maskedCode),
    currentBalanceFormatted: escapeHtml(params.variables.currentBalanceFormatted),
    initialBalanceFormatted: escapeHtml(params.variables.initialBalanceFormatted),
    txCount: escapeHtml(params.variables.txCount),
    minSideUrl: params.variables.minSideUrl,
  });
  if (!tpl) {
    return { ok: false, error: "Mal deaktivert" };
  }
  const { subject, html } = tpl;
  const fallbackFrom = (await (await import('./services/front-brand')).resolveFrontBrand()).brandFromEmail;

  // Dev-block (samme semantikk som logAndSend) — logg som blocked_dev,
  // ikke send.
  if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
    console.warn(`[OUTBOUND BLOCKED] Gavekort-kvittering ikke sendt → ${params.to}`);
    await logCommunication({
      channel: "email",
      type: "gift_card_receipt",
      recipientAddress: params.to,
      recipientName: params.recipientName ?? null,
      senderAddress: fallbackFrom,
      subject,
      htmlContent: html,
      status: "blocked_dev",
      relatedEntityType: params.relatedEntityType ?? null,
      relatedEntityId: params.relatedEntityId ?? null,
      metadata: params.metadata ?? null,
    });
    return { ok: true };
  }

  let client: Resend;
  let fromEmail: string;
  try {
    const r = await getResendClient();
    client = r.client;
    fromEmail = r.fromEmail || fallbackFrom;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logCommunication({
      channel: "email",
      type: "gift_card_receipt",
      recipientAddress: params.to,
      recipientName: params.recipientName ?? null,
      senderAddress: fallbackFrom,
      subject,
      htmlContent: html,
      status: "failed",
      errorMessage: msg,
      relatedEntityType: params.relatedEntityType ?? null,
      relatedEntityId: params.relatedEntityId ?? null,
      metadata: params.metadata ?? null,
    });
    return { ok: false, error: msg };
  }

  try {
    const sendResult = await client.emails.send({
      from: fromEmail,
      to: params.to,
      subject,
      html,
      attachments: [{
        filename: params.pdfFilename,
        content: params.pdf.toString("base64"),
      }],
    });
    if ((sendResult as { error?: { message?: string } } | undefined)?.error) {
      const msg = (sendResult as { error: { message?: string } }).error.message ?? "Resend-feil";
      throw new Error(msg);
    }
    const providerMessageId = (sendResult as { data?: { id?: string } } | undefined)?.data?.id ?? null;
    const metaWithId = providerMessageId
      ? { ...(params.metadata || {}), provider: "resend", providerMessageId, attachmentFilename: params.pdfFilename }
      : { ...(params.metadata || {}), attachmentFilename: params.pdfFilename };
    await logCommunication({
      channel: "email",
      type: "gift_card_receipt",
      recipientAddress: params.to,
      recipientName: params.recipientName ?? null,
      senderAddress: fromEmail,
      subject,
      htmlContent: html,
      status: "sent",
      relatedEntityType: params.relatedEntityType ?? null,
      relatedEntityId: params.relatedEntityId ?? null,
      metadata: metaWithId,
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logCommunication({
      channel: "email",
      type: "gift_card_receipt",
      recipientAddress: params.to,
      recipientName: params.recipientName ?? null,
      senderAddress: fromEmail,
      subject,
      htmlContent: html,
      status: "failed",
      errorMessage: msg,
      relatedEntityType: params.relatedEntityType ?? null,
      relatedEntityId: params.relatedEntityId ?? null,
      metadata: params.metadata ?? null,
    });
    return { ok: false, error: msg };
  }
}

// Task #437 — generisk admin-varsel for driftskø-overvåker. Bruker rå HTML
// (ingen template-lookup) siden alarmene har deterministisk markup bygget i
// notifications/driftsko-alerts.ts.
// Task #3150 — Intern varslingsmail til admin når en kunde sender inn
// kansellerings-survey. Throttle: maks 1 e-post per abonnement per time
// (in-memory; prosess-restart nullstiller telleren, men det er OK siden
// survey-dataen uansett er idempotent i DB).
const SURVEY_NOTIFY_THROTTLE_MS = 60 * 60 * 1000;
const _surveyNotifyThrottle = new Map<string, number>();

export async function sendCancellationSurveyNotification(params: {
  subscriptionId: string;
  customerEmail: string | null | undefined;
  customerPhone: string | null | undefined;
  reason: string;
  freeText: string | null | undefined;
  savedBy: string | null | undefined;
}): Promise<boolean> {
  // Throttle — unngå spam hvis kunden sender inn survey flere ganger
  const now = Date.now();
  const lastSent = _surveyNotifyThrottle.get(params.subscriptionId);
  if (lastSent && now - lastSent < SURVEY_NOTIFY_THROTTLE_MS) {
    return false;
  }

  // Task #3164 — Les mottakere fra system_settings, fall tilbake til env-var.
  let recipients: string[] = [];
  try {
    const { storage: _storage } = await import('./storage');
    const stored = await _storage.getSystemSetting<string[]>("cancellation_survey_notify_recipients");
    if (Array.isArray(stored) && stored.length > 0) {
      recipients = stored.map((e) => e.trim()).filter(Boolean);
    }
  } catch {
    // Fallback til env-var nedenfor
  }
  if (recipients.length === 0) {
    const envEmail = (process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL || "").trim();
    if (envEmail) recipients = [envEmail];
  }
  if (recipients.length === 0) {
    console.warn("[Email] Ingen mottakere for kansellerings-survey-varsel (verken system_settings eller SUPPORT_EMAIL/ADMIN_EMAIL satt)");
    return false;
  }

  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || "MatrixCORE <noreply@betakaroten.plus>";

    const contactLine = params.customerEmail
      ? `<p><strong>E-post:</strong> ${escapeHtml(params.customerEmail)}</p>`
      : "";
    const phoneLine = params.customerPhone
      ? `<p><strong>Telefon:</strong> ${escapeHtml(params.customerPhone)}</p>`
      : "";
    const freeTextLine = params.freeText
      ? `<p><strong>Fritekst:</strong> ${escapeHtml(params.freeText)}</p>`
      : "";
    const savedByLine = params.savedBy
      ? `<p><strong>Reddet av tilbud:</strong> ${escapeHtml(params.savedBy)}</p>`
      : "";

    const html = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto">
<h2 style="color:#1a1a1a;margin-top:0">Nytt kansellerings-svar</h2>
<p>En kunde har levert svar på kansellerings-undersøkelsen.</p>
<hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
<p><strong>Abonnement:</strong> ${escapeHtml(params.subscriptionId)}</p>
${contactLine}${phoneLine}<p><strong>Årsak:</strong> ${escapeHtml(params.reason)}</p>
${freeTextLine}${savedByLine}
<hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
<p style="color:#999;font-size:12px">Sendt automatisk fra MatrixCORE. Svar til kunden direkte på deres kontaktadresse.</p>
</div>`;

    for (const recipient of recipients) {
      await logAndSend(client, {
        type: "cancellation_survey_notify",
        to: recipient,
        from,
        subject: `[Kansellering] Nytt survey-svar — ${params.reason}`,
        html,
        relatedEntityType: "subscription",
        relatedEntityId: params.subscriptionId,
        metadata: { reason: params.reason },
      });
    }

    _surveyNotifyThrottle.set(params.subscriptionId, now);
    return true;
  } catch (error) {
    console.error("[Email] Failed to send cancellation survey notification:", error);
    return false;
  }
}

export async function sendDriftskoAlertEmail(params: {
  to: string;
  subject: string;
  html: string;
  metadata?: Record<string, unknown>;
}): Promise<boolean> {
  try {
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail || 'MatrixCORE <noreply@betakaroten.plus>';
    await logAndSend(client, {
      type: "driftsko_alert",
      to: params.to,
      from,
      subject: params.subject,
      html: params.html,
      relatedEntityType: "driftsko_alert",
      metadata: params.metadata,
    });
    return true;
  } catch (error) {
    console.error('[Email] Failed to send driftskø alert:', error);
    return false;
  }
}
