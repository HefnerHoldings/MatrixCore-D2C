// Sender gavekort-koden til mottakers e-post når et nytt
// kort utstedes (admin-flow eller kjøp-flow). Bruker Resend-konnektoren
// via samme connector-API som communication-log/quiz-funnel.

import { Resend } from "resend";
import { makeResend } from "../lib/outbound-guard";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  giftCardReminderSettings,
  type GiftCard,
  type GiftCardReminderSettings,
  DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS,
  DEFAULT_GIFT_CARD_REMINDER_SUBJECT,
  DEFAULT_GIFT_CARD_REMINDER_HTML,
  DEFAULT_GIFT_CARD_REMINDER_TEXT,
} from "@shared/schema";
import { maskCode } from "./gift-card-balance-service";
import { resolveFrontById } from "./front-resolver";

const TAG = "GiftCardEmail";

interface ResendCreds { apiKey: string; fromEmail: string }
let cachedCreds: ResendCreds | null = null;

async function getResendCreds(): Promise<ResendCreds> {
  if (cachedCreds) return cachedCreds;
  // Task #2249-followup — connector-API er primær for å bevare verifisert
  // `from_email` (operativt satt). Env (`RESEND_API_KEY` + valgfri
  // `RESEND_FROM_EMAIL`) er fallback ved connector-feil/timeout slik at
  // scheduler-jobben (53/53 feilet 2026-05-14) ikke krasjer hele runden.
  try {
    const { requireConnectorSettings } = await import("../lib/replit-connector");
    const settings = await requireConnectorSettings("resend");
    if (settings.api_key) {
      cachedCreds = {
        apiKey: settings.api_key,
        fromEmail: settings.from_email ?? process.env.RESEND_FROM_EMAIL ?? "noreply@betakaroten.plus",
      };
      return cachedCreds;
    }
  } catch (err) {
    logger.warn(TAG, "connector-lookup feilet, prøver RESEND_API_KEY env-fallback", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const envKey = process.env.RESEND_API_KEY;
  if (!envKey) throw new Error("Resend not connected");
  cachedCreds = {
    apiKey: envKey,
    fromEmail: process.env.RESEND_FROM_EMAIL ?? "noreply@betakaroten.plus",
  };
  return cachedCreds;
}

// Slår opp per-front avsender-profil for et gavekort. Faller tilbake til
// global Resend-default hvis fronten ikke har en `emailSender`-profil eller
// `frontId` er null. Dette speiler patterns fra EmailDispatcher slik at
// gavekort-eposter respekterer samme sender-konfig som ordre-eposter.
async function resolveFromAddress(frontId: string | null | undefined): Promise<string> {
  const creds = await getResendCreds();
  if (!frontId) return creds.fromEmail;
  try {
    const ctx = await resolveFrontById(frontId);
    const sender = ctx?.emailSender;
    if (sender?.fromName && sender?.fromEmail) return `${sender.fromName} <${sender.fromEmail}>`;
    if (sender?.fromEmail) return sender.fromEmail;
  } catch (err) {
    logger.warn(TAG, `Kunne ikke resolve front ${frontId}, bruker default sender`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return creds.fromEmail;
}

const HTML_ESCAPE: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => HTML_ESCAPE[ch] ?? ch);
}

function formatKr(ore: number): string {
  return (ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export interface SendGiftCardIssuedEmailArgs {
  card: GiftCard;
  recipientEmail: string;
  designLabel?: string | null;
  fromOverride?: string;
}

export async function sendGiftCardIssuedEmail(args: SendGiftCardIssuedEmailArgs): Promise<{ messageId: string | null }> {
  const creds = await getResendCreds();
  const client = makeResend(creds.apiKey);
  const recipient = escapeHtml(args.card.recipientName ?? "");
  const code = escapeHtml(args.card.code);
  const amount = formatKr(args.card.initialBalanceOre);
  const expires = args.card.expiresAt ? args.card.expiresAt.toLocaleDateString("nb-NO") : "ingen utløpsdato";
  const design = args.designLabel ? `<p style="color:#666;font-size:14px;">Design: ${escapeHtml(args.designLabel)}</p>` : "";
  const subject = `Du har fått et gavekort på kr ${amount}`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#222;">
      <h1 style="margin:0 0 16px;font-size:24px;">Du har fått et gavekort!</h1>
      ${recipient ? `<p>Hei ${recipient},</p>` : ""}
      <p>Her er ditt nye gavekort på <strong>kr ${amount}</strong>.</p>
      <div style="background:#f7f7f9;border:1px solid #e5e5ea;border-radius:8px;padding:20px;margin:20px 0;text-align:center;">
        <div style="font-size:13px;color:#666;letter-spacing:1px;text-transform:uppercase;">Kode</div>
        <div style="font-size:22px;font-family:'Courier New',monospace;font-weight:bold;letter-spacing:3px;margin-top:8px;">${code}</div>
      </div>
      <p>Bruk koden i kassen for å trekke fra beløpet på din neste bestilling. Saldoen kan brukes over flere kjøp inntil den er brukt opp.</p>
      <p style="color:#666;font-size:14px;">Gyldig til: ${escapeHtml(expires)}</p>
      ${design}
      <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
      <p style="color:#888;font-size:12px;">Logg inn på Min side for å se saldo og transaksjons-historikk.</p>
    </div>
  `;
  const text = `Du har fått et gavekort på kr ${formatKr(args.card.initialBalanceOre)}.\n\nKode: ${args.card.code}\nGyldig til: ${args.card.expiresAt ? args.card.expiresAt.toISOString().slice(0, 10) : "ingen utløpsdato"}\n\nBruk koden i kassen for å trekke fra beløpet på din neste bestilling.`;
  const result = await client.emails.send({
    from: args.fromOverride ?? creds.fromEmail,
    to: args.recipientEmail,
    subject,
    html,
    text,
  });
  const messageId = result?.data?.id ?? null;
  logger.info(TAG, `Sendt gavekort-epost til ${args.recipientEmail} for kort ${maskCode(args.card.code)}`, { messageId });
  return { messageId };
}

// Task #848 + #946 — påminnelse N dager før gavekortet utløper. Eier kan
// styre terskler (f.eks. 30/7 default eller egne, som "1") og redigere
// emnefelt + brødtekst per front via `gift_card_reminder_settings`. Avsender
// hentes per-front via `card.issuedFrontId` slik at hver tenant får sin
// egen branding på utgående mail.
export interface SendGiftCardExpiryReminderArgs {
  card: GiftCard;
  recipientEmail: string;
  thresholdDays: number;
  /**
   * Forhåndshentet settings-rad. Scheduler-en henter den én gang for å spare
   * DB-kall i tette pass. Hvis udefinert, slår vi opp on-demand (fallback
   * sti for ad-hoc/manuelle utsendinger).
   */
  settings?: GiftCardReminderSettings | null;
}

// Variabel-substitusjon: erstatter `{navn}` med vars[navn]. Ukjente plassholdere
// beholdes som-er slik at en typo i admin-malen er synlig i utsendingen i
// stedet for å bli stille slukt.
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([\p{L}\p{N}_]+)\}/gu, (_match, key) => {
    return Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : `{${key}}`;
  });
}

// HTML-rendring: variabel-verdier (mottakerNavn, kortKode, …) escapes via
// `escapeHtml` før substitusjon, slik at innholdet i en variabel ikke kan
// injisere markup. Selve malen er admin-kontrollert og rendres uendret.
export function renderTemplateHtml(template: string, vars: Record<string, string>): string {
  const escapedVars: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) escapedVars[k] = escapeHtml(v);
  return renderTemplate(template, escapedVars);
}

// Slår opp innstillinger for en front: prøver eksakt match, faller tilbake
// til global default-rad (frontId IS NULL), og til-slutt til de innebygde
// DEFAULT_*-konstantene slik at funksjonen aldri krasjer.
export async function loadReminderSettingsForFront(
  frontId: string | null,
): Promise<GiftCardReminderSettings | null> {
  try {
    const cond = frontId
      ? or(eq(giftCardReminderSettings.frontId, frontId), isNull(giftCardReminderSettings.frontId))
      : isNull(giftCardReminderSettings.frontId);
    const rows = await db
      .select()
      .from(giftCardReminderSettings)
      .where(and(eq(giftCardReminderSettings.isActive, true), cond));
    if (rows.length === 0) return null;
    // Foretrekk rad som matcher frontId nøyaktig over global default.
    rows.sort((a, b) => {
      if (a.frontId === frontId && b.frontId !== frontId) return -1;
      if (b.frontId === frontId && a.frontId !== frontId) return 1;
      return 0;
    });
    return rows[0] ?? null;
  } catch (err) {
    logger.warn(TAG, "kunne ikke laste reminder-settings, bruker built-in defaults", {
      err: err instanceof Error ? err.message : String(err),
      frontId,
    });
    return null;
  }
}

export function effectiveReminderConfig(settings: GiftCardReminderSettings | null): {
  thresholdsDays: number[];
  subjectTemplate: string;
  bodyHtmlTemplate: string;
  bodyTextTemplate: string;
} {
  return {
    thresholdsDays: settings?.thresholdsDays?.length
      ? settings.thresholdsDays
      : [...DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS],
    subjectTemplate: settings?.subjectTemplate ?? DEFAULT_GIFT_CARD_REMINDER_SUBJECT,
    bodyHtmlTemplate: settings?.bodyHtmlTemplate ?? DEFAULT_GIFT_CARD_REMINDER_HTML,
    bodyTextTemplate: settings?.bodyTextTemplate ?? DEFAULT_GIFT_CARD_REMINDER_TEXT,
  };
}

export async function sendGiftCardExpiryReminderEmail(
  args: SendGiftCardExpiryReminderArgs,
): Promise<{ messageId: string | null }> {
  const creds = await getResendCreds();
  const client = makeResend(creds.apiKey);
  const from = await resolveFromAddress(args.card.issuedFrontId ?? null);
  const settings = args.settings !== undefined
    ? args.settings
    : await loadReminderSettingsForFront(args.card.issuedFrontId ?? null);
  const cfg = effectiveReminderConfig(settings);

  const balance = formatKr(args.card.currentBalanceOre);
  const expires = args.card.expiresAt
    ? args.card.expiresAt.toLocaleDateString("nb-NO", { day: "2-digit", month: "long", year: "numeric" })
    : "snart";
  const daysLeft = args.thresholdDays;
  const vars: Record<string, string> = {
    kortKode: args.card.code,
    saldo: balance,
    utløpsdato: expires,
    utlopsdato: expires, // ASCII-alias for plassholdere uten norske tegn
    dagerIgjen: String(daysLeft),
    mottakerNavn: args.card.recipientName ?? "",
  };

  const subject = renderTemplate(cfg.subjectTemplate, vars);
  const html = renderTemplateHtml(cfg.bodyHtmlTemplate, vars);
  const text = renderTemplate(cfg.bodyTextTemplate, vars);

  const result = await client.emails.send({
    from,
    to: args.recipientEmail,
    subject,
    html,
    text,
  });
  const messageId = result?.data?.id ?? null;
  logger.info(
    TAG,
    `Sendt utløp-påminnelse (${daysLeft}d) til ${args.recipientEmail} for kort ${maskCode(args.card.code)}`,
    { messageId, from, hasOverride: !!settings },
  );
  return { messageId };
}
