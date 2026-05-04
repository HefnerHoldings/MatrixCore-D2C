// Sender gavekort-koden til mottakers e-post når et nytt
// kort utstedes (admin-flow eller kjøp-flow). Bruker Resend-konnektoren
// via samme connector-API som communication-log/quiz-funnel.

import { Resend } from "resend";
import { logger } from "../logger";
import type { GiftCard } from "@shared/schema";
import { maskCode } from "./gift-card-balance-service";

const TAG = "GiftCardEmail";

interface ResendCreds { apiKey: string; fromEmail: string }
let cachedCreds: ResendCreds | null = null;

async function getResendCreds(): Promise<ResendCreds> {
  if (cachedCreds) return cachedCreds;
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;
  if (!hostname || !xReplitToken) throw new Error("Replit connector not configured");
  const data = await fetch(
    "https://" + hostname + "/api/v2/connection?include_secrets=true&connector_names=resend",
    { headers: { Accept: "application/json", "X-Replit-Token": xReplitToken } },
  ).then((r) => r.json()).then((d: { items?: Array<{ settings?: Record<string, string> }> }) => d.items?.[0]);
  const apiKey = data?.settings?.api_key;
  if (!apiKey) throw new Error("Resend not connected");
  cachedCreds = {
    apiKey,
    fromEmail: data?.settings?.from_email ?? "noreply@betakaroten.plus",
  };
  return cachedCreds;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
  const client = new Resend(creds.apiKey);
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
