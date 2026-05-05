// Task #909 — Eskalering av storefront-status til drift via SMS + e-post.
//
// `storefront_down`-varselet (og recovery) lagres i admin-innboksen og
// kringkastes på websocket via `createAdminNotification`, men hvis ingen er
// logget inn (helger/natt) kan utfallet ligge i timevis. Drift har bedt om
// en konfigurerbar mottakerliste som vekkes via SMS + e-post når terskelen
// krysses, og som får closing-melding når storefronten svarer igjen.
//
// Mottakerlisten ligger i `health.escalationContacts` (se
// `storefrontEscalationContactSchema` i shared/schema/fronts.ts) og
// redigeres fra StorefrontDeploy-kortet i admin. Hver utsending logges
// til `communication_logs` (via `sendGenericEmail` / `sendGenericSms`)
// med type `storefront_status_alert` slik at vi kan se i ettertid at
// meldingene faktisk gikk ut.

import { logger } from "../../logger";
import type { StorefrontEscalationContact } from "@shared/schema";

const TAG = "StorefrontEscalation";

export type StorefrontEscalationKind = "down" | "recovery";

export interface DispatchStorefrontEscalationParams {
  kind: StorefrontEscalationKind;
  title: string;
  message: string;
  link?: string | null;
  contacts: StorefrontEscalationContact[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildHtml(params: { title: string; message: string; kind: StorefrontEscalationKind; link?: string | null }): string {
  const accent = params.kind === "down" ? "#dc2626" : "#16a34a";
  const heading = params.kind === "down" ? "Storefront NEDE" : "Storefront OPPE igjen";
  const link = params.link
    ? `<p style="margin-top:16px"><a href="${escapeHtml(params.link)}" style="color:#D4AF37;font-weight:600;text-decoration:none">Åpne MatrixCORE →</a></p>`
    : "";
  return `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${accent};margin-bottom:8px">Storefront-eskalering · ${heading}</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">${escapeHtml(params.title)}</h1>
    <p style="margin:0;color:#d6d3d1;line-height:1.5;white-space:pre-wrap">${escapeHtml(params.message)}</p>
    ${link}
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk eskalering fra live-statussjekken. Endre mottakere under MatrixCORE → Storefront-deploy → Live-statussjekk.</div>
  </div>
</body></html>`;
}

function buildSmsBody(params: { title: string; message: string; kind: StorefrontEscalationKind }): string {
  const head = params.kind === "down"
    ? "[MatrixCORE] STOREFRONT NEDE"
    : "[MatrixCORE] Storefront oppe igjen";
  const full = `${head}\n${params.title}\n${params.message}`;
  return full.length > 600 ? `${full.slice(0, 597)}...` : full;
}

export interface StorefrontEscalationDispatchResult {
  emailsSent: number;
  emailsFailed: number;
  smsSent: number;
  smsFailed: number;
  errors: string[];
}

export async function dispatchStorefrontEscalation(
  params: DispatchStorefrontEscalationParams,
): Promise<StorefrontEscalationDispatchResult> {
  const result: StorefrontEscalationDispatchResult = {
    emailsSent: 0,
    emailsFailed: 0,
    smsSent: 0,
    smsFailed: 0,
    errors: [],
  };

  if (params.contacts.length === 0) return result;

  const subjectPrefix = params.kind === "down" ? "[STOREFRONT NEDE]" : "[Storefront OPPE]";
  const subject = `${subjectPrefix} ${params.title}`;
  const html = buildHtml({ title: params.title, message: params.message, kind: params.kind, link: params.link });
  const smsBody = buildSmsBody({ title: params.title, message: params.message, kind: params.kind });
  const type = `storefront_status_alert_${params.kind}`;

  for (const contact of params.contacts) {
    const email = (contact.email ?? "").trim();
    const phone = (contact.phone ?? "").trim();

    if (email) {
      try {
        const { sendGenericEmail } = await import("../../email");
        const out = await sendGenericEmail({
          to: email,
          subject,
          html,
          recipientName: contact.name || undefined,
          type,
          relatedEntityType: "storefront_deploy",
          relatedEntityId: contact.id,
          metadata: { kind: params.kind, contactId: contact.id, contactName: contact.name },
        });
        if (out.ok) {
          result.emailsSent += 1;
        } else {
          result.emailsFailed += 1;
          result.errors.push(`e-post ${email}: ${out.error ?? "ukjent feil"}`);
        }
      } catch (err) {
        result.emailsFailed += 1;
        result.errors.push(`e-post ${email}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (phone) {
      try {
        const { sendGenericSms } = await import("../../sms");
        const out = await sendGenericSms({
          to: phone,
          body: smsBody,
          recipientName: contact.name || undefined,
          type,
          relatedEntityType: "storefront_deploy",
          relatedEntityId: contact.id,
        });
        if (out.ok) {
          result.smsSent += 1;
        } else {
          result.smsFailed += 1;
          result.errors.push(`sms ${phone}: ${out.error ?? "ukjent feil"}`);
        }
      } catch (err) {
        result.smsFailed += 1;
        result.errors.push(`sms ${phone}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (result.errors.length > 0) {
    logger.warn(TAG, "Eskalering hadde feilede leveranser", {
      kind: params.kind,
      ...result,
    });
  } else {
    logger.info(TAG, "Eskalering sendt", {
      kind: params.kind,
      emailsSent: result.emailsSent,
      smsSent: result.smsSent,
    });
  }

  return result;
}
