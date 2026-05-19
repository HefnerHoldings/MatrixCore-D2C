// Task #2653 — Proaktiv varsling til tenant-admin når et BaaS-webhook-
// endepunkt nærmer seg eller når auto-disable-terskelen i
// `webhook-dispatcher.ts` (consecutive_failures >= 10).
//
// To distinkte varsler:
//   - "near_threshold" sendes FØRSTE gang counter passerer 5 i en feil-
//     episode (kalleren har allerede satt notifiedNearThresholdAt for å
//     dedupe). Forteller utvikler at endepunktet er på vei mot disable
//     og at hen bør reagere før vi slår det av.
//   - "auto_disabled" sendes når counter når 10 og endpoint slås av.
//
// Mottaker: Vi bruker `tenants.settings.notificationEmail` hvis satt,
// ellers eierens e-post (users.email via tenants.owner_user_id), ellers
// global `ADMIN_EMAIL`. Dette speiler hvordan resten av plattformen
// finner tenant-admin (se f.eks. sendAdSyncErrorEmail i server/email.ts).

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

const TAG = "WebhookEndpointAlerts";

interface AlertEndpoint {
  id: string;
  url: string;
  description: string | null;
  tenantId: string;
  consecutiveFailures: number;
  errorMessage: string | null;
  responseCode: number | null;
}

export type WebhookAlertKind = "near_threshold" | "auto_disabled";

async function resolveTenantAdminEmail(tenantId: string): Promise<string | null> {
  try {
    const rows = (await db.execute(sql`
      SELECT t.settings, u.email AS owner_email
      FROM tenants t
      LEFT JOIN users u ON u.id = t.owner_user_id
      WHERE t.id = ${tenantId}
      LIMIT 1
    `)).rows as Array<{ settings: unknown; owner_email: string | null }>;
    const row = rows[0];
    if (row) {
      const settings = (row.settings ?? {}) as Record<string, unknown>;
      const fromSettings = typeof settings.notificationEmail === "string"
        ? settings.notificationEmail.trim()
        : "";
      if (fromSettings) return fromSettings;
      if (row.owner_email && row.owner_email.includes("@")) return row.owner_email;
    }
  } catch (err) {
    logger.warn(TAG, "Klarte ikke slå opp tenant-admin-e-post", {
      tenantId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const fallback = (process.env.ADMIN_EMAIL ?? "").trim();
  return fallback || null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderSubject(kind: WebhookAlertKind, ep: AlertEndpoint): string {
  if (kind === "auto_disabled") {
    return `[MatrixCORE] Webhook-endepunkt auto-deaktivert — ${ep.url}`;
  }
  return `[MatrixCORE] Webhook-endepunkt nærmer seg auto-disable (${ep.consecutiveFailures}/10) — ${ep.url}`;
}

function renderHtml(kind: WebhookAlertKind, ep: AlertEndpoint): string {
  const heading = kind === "auto_disabled"
    ? "Webhook-endepunkt er auto-deaktivert"
    : "Webhook-endepunkt nærmer seg auto-disable";
  const intro = kind === "auto_disabled"
    ? `Endepunktet under har feilet 10 ganger på rad og er nå slått av. ` +
      `Ingen nye webhook-leveranser sendes før dere re-enabler det fra ` +
      `<code>Admin → Utvikler → Webhooks</code>.`
    : `Endepunktet under har feilet ${ep.consecutiveFailures} ganger på rad. ` +
      `Vi auto-deaktiverer ved 10. Sjekk mottakeren før det skjer.`;
  const errorBlock = ep.errorMessage || ep.responseCode
    ? `<p><strong>Siste feil:</strong> ${ep.responseCode ? `HTTP ${ep.responseCode}` : "nettverksfeil"}` +
      (ep.errorMessage ? ` — ${escapeHtml(ep.errorMessage)}` : "") +
      `</p>`
    : "";
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif; max-width: 600px;">
      <h2 style="color: ${kind === "auto_disabled" ? "#dc2626" : "#f59e0b"};">${heading}</h2>
      <p>${intro}</p>
      <table style="border-collapse: collapse; width: 100%; margin-top: 12px;">
        <tr><td style="padding: 4px 8px; color: #555;">URL</td><td style="padding: 4px 8px;"><code>${escapeHtml(ep.url)}</code></td></tr>
        ${ep.description ? `<tr><td style="padding: 4px 8px; color: #555;">Beskrivelse</td><td style="padding: 4px 8px;">${escapeHtml(ep.description)}</td></tr>` : ""}
        <tr><td style="padding: 4px 8px; color: #555;">Påfølgende feil</td><td style="padding: 4px 8px;">${ep.consecutiveFailures} / 10</td></tr>
      </table>
      ${errorBlock}
      <p style="margin-top: 16px;">
        Åpne <a href="/admin/_shell/utvikler">Admin → Utvikler → Webhooks</a> for
        å se leveranselogg, kjøre replay eller justere varslings-innstillinger
        (varsling kan slås av pr. endepunkt).
      </p>
    </div>
  `;
}

export async function sendWebhookEndpointAlert(
  kind: WebhookAlertKind,
  ep: AlertEndpoint,
): Promise<void> {
  try {
    const to = await resolveTenantAdminEmail(ep.tenantId);
    if (!to) {
      logger.warn(TAG, "Ingen tenant-admin-e-post funnet — varsel droppet", {
        tenantId: ep.tenantId, endpointId: ep.id, kind,
      });
      return;
    }
    const { getResendClient } = await import("../../email");
    const { client, fromEmail } = await getResendClient();
    const from = fromEmail
      || (await (await import("../front-brand")).resolveFrontBrand()).brandFromEmail;
    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      logger.info(TAG, "OUTBOUND BLOCKED — varsel ikke sendt (dev-modus)", {
        tenantId: ep.tenantId, endpointId: ep.id, kind, to,
      });
      return;
    }
    await client.emails.send({
      from,
      to,
      subject: renderSubject(kind, ep),
      html: renderHtml(kind, ep),
    });
    logger.info(TAG, "Sendte webhook-varsel", {
      tenantId: ep.tenantId, endpointId: ep.id, kind, to,
    });
  } catch (err) {
    logger.warn(TAG, "Klarte ikke sende webhook-varsel", {
      tenantId: ep.tenantId, endpointId: ep.id, kind,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const __testing = { resolveTenantAdminEmail, renderSubject, renderHtml };
