// Task #2781 — Send WCAG-rapport på e-post når en front faller under 70
// i score (eller har kritiske avvik). Throttling: maks én e-post pr.
// front pr. uke (7 dager rullerende).
//
// Mottaker: alle `front_users` med rolle "owner" for fronten, deduplisert
// på e-post. Faller stille hvis ingen eier finnes (logges som info — det
// er ikke en feil, bare ingen å varsle).

import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import { db } from "../../db";
import {
  wcagScanRuns,
  frontUsers,
  users,
  fronts,
  frontAlertSettingsSchema,
  DEFAULT_FRONT_WCAG_ALERT,
  type FrontWcagAlert,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "WcagAlertEmail";
const THROTTLE_DAYS = 7;

interface Finding {
  id?: string;
  impact?: string | null;
  help?: string | null;
  helpUrl?: string | null;
  description?: string | null;
  nodeCount?: number;
}

interface MaybeSendArgs {
  runId: string;
  frontId: string;
  url: string;
  score: number;
  criticalCount: number;
  violationCount: number;
  findings: Finding[];
  // Task #2797 — Manuell "send på nytt" fra front-detaljvisningen
  // overstyrer både throttling og score-terskelen for én utsendelse.
  force?: boolean;
}

export type WcagAlertEmailResult =
  | { status: "skipped"; reason: string }
  | { status: "sent"; recipients: string[] };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderFindingsRows(findings: Finding[]): string {
  const top = findings.slice(0, 5);
  if (top.length === 0) {
    return `<tr><td colspan="3" style="padding:8px;color:#78716c">Ingen detaljerte avvik registrert.</td></tr>`;
  }
  return top.map((f) => {
    const impact = escapeHtml(f.impact ?? "ukjent");
    const help = escapeHtml(f.help ?? f.id ?? "Ukjent avvik");
    const nodes = Number.isFinite(f.nodeCount) ? f.nodeCount : 0;
    const link = f.helpUrl
      ? `<br><a href="${escapeHtml(f.helpUrl)}" style="color:#0f766e;font-size:12px">Les mer</a>`
      : "";
    return `<tr>
      <td style="padding:8px;border-bottom:1px solid #e7e5e4;text-transform:uppercase;font-size:11px;color:#78716c">${impact}</td>
      <td style="padding:8px;border-bottom:1px solid #e7e5e4">${help}${link}</td>
      <td style="padding:8px;border-bottom:1px solid #e7e5e4;text-align:right;color:#78716c">${nodes}</td>
    </tr>`;
  }).join("");
}

async function loadFrontWcagConfig(frontId: string): Promise<FrontWcagAlert> {
  try {
    const [row] = await db
      .select({ alertSettings: fronts.alertSettings })
      .from(fronts)
      .where(eq(fronts.id, frontId))
      .limit(1);
    if (!row) return DEFAULT_FRONT_WCAG_ALERT;
    const parsed = frontAlertSettingsSchema.parse(row.alertSettings ?? {});
    return parsed.wcag ?? DEFAULT_FRONT_WCAG_ALERT;
  } catch (err) {
    logger.warn(TAG, "Ugyldig alert_settings.wcag — bruker default", {
      frontId, error: String(err),
    });
    return DEFAULT_FRONT_WCAG_ALERT;
  }
}

export async function getOwnerRecipients(frontId: string): Promise<string[]> {
  const rows = await db
    .select({ email: users.email, active: users.active })
    .from(frontUsers)
    .innerJoin(users, eq(users.id, frontUsers.userId))
    .where(and(eq(frontUsers.frontId, frontId), eq(frontUsers.role, "owner")));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    if (!r.active) continue;
    const email = (r.email ?? "").trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(email);
  }
  return out;
}

async function wasAlertSentRecently(frontId: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - THROTTLE_DAYS * 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ id: wcagScanRuns.id })
    .from(wcagScanRuns)
    .where(and(
      eq(wcagScanRuns.frontId, frontId),
      isNotNull(wcagScanRuns.alertEmailSentAt),
      gt(wcagScanRuns.alertEmailSentAt, cutoff),
    ))
    .orderBy(desc(wcagScanRuns.alertEmailSentAt))
    .limit(1);
  return !!row;
}

async function getFrontName(frontId: string): Promise<string> {
  const [row] = await db
    .select({ name: fronts.name })
    .from(fronts)
    .where(eq(fronts.id, frontId))
    .limit(1);
  return row?.name ?? frontId;
}

function buildEmail(args: {
  frontName: string;
  url: string;
  score: number;
  criticalCount: number;
  violationCount: number;
  findings: Finding[];
}): { subject: string; html: string; text: string } {
  const subject = `WCAG-varsel: ${args.frontName} har score ${args.score}/100`;
  const rows = renderFindingsRows(args.findings);
  const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1c1917;max-width:640px;margin:0 auto;padding:24px">
  <h2 style="margin:0 0 12px">Tilgjengelighets-varsel</h2>
  <p style="margin:0 0 16px;color:#44403c">
    Nattlig WCAG 2.2-skann av <strong>${escapeHtml(args.frontName)}</strong> ga lav score
    eller fant kritiske avvik. Vurder å rette opp så snart som mulig.
  </p>
  <table style="border-collapse:collapse;margin:0 0 20px">
    <tr><td style="padding:4px 12px 4px 0;color:#78716c">URL</td><td style="padding:4px 0"><a href="${escapeHtml(args.url)}" style="color:#0f766e">${escapeHtml(args.url)}</a></td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#78716c">Score</td><td style="padding:4px 0;font-weight:600">${args.score}/100</td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#78716c">Kritiske avvik</td><td style="padding:4px 0;font-weight:600;color:${args.criticalCount > 0 ? "#b91c1c" : "#1c1917"}">${args.criticalCount}</td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#78716c">Totalt avvik</td><td style="padding:4px 0">${args.violationCount}</td></tr>
  </table>
  <h3 style="margin:0 0 8px;font-size:14px">Topp 5 avvik</h3>
  <table style="width:100%;border-collapse:collapse;border-top:1px solid #e7e5e4">
    <thead>
      <tr style="background:#fafaf9">
        <th style="padding:8px;text-align:left;font-size:11px;color:#78716c;border-bottom:1px solid #e7e5e4">Alvor</th>
        <th style="padding:8px;text-align:left;font-size:11px;color:#78716c;border-bottom:1px solid #e7e5e4">Beskrivelse</th>
        <th style="padding:8px;text-align:right;font-size:11px;color:#78716c;border-bottom:1px solid #e7e5e4">Noder</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <p style="margin:24px 0 0;font-size:12px;color:#78716c">
    Du mottar dette fordi du står som eier av fronten. Throttling: maks én e-post pr. front pr. uke.
  </p>
</body></html>`;
  const text = [
    `WCAG-varsel: ${args.frontName}`,
    `URL: ${args.url}`,
    `Score: ${args.score}/100`,
    `Kritiske avvik: ${args.criticalCount}`,
    `Totalt avvik: ${args.violationCount}`,
    "",
    "Topp avvik:",
    ...args.findings.slice(0, 5).map((f, i) =>
      `${i + 1}. [${f.impact ?? "ukjent"}] ${f.help ?? f.id ?? "Ukjent"} (${f.nodeCount ?? 0} noder)`,
    ),
  ].join("\n");
  return { subject, html, text };
}

export async function maybeSendWcagAlert(args: MaybeSendArgs): Promise<WcagAlertEmailResult> {
  const force = args.force === true;

  // Task #2798 — Per-front-konfig styrer terskel og mottakere. Default
  // matcher tidligere hardkodet policy (terskel 70, kritiske teller alltid,
  // bare eier-brukere får varsel).
  // Task #2797 — `force` (manuell "send på nytt" fra front-detaljvisningen)
  // overstyrer både disabled/terskel og throttling for én utsendelse.
  const cfg = await loadFrontWcagConfig(args.frontId);
  if (!force && !cfg.enabled) return { status: "skipped", reason: "disabled" };

  const triggers =
    args.score < cfg.scoreThreshold ||
    (cfg.criticalAlwaysTriggers && args.criticalCount > 0);
  if (!force && !triggers) return { status: "skipped", reason: "above_threshold" };

  if (!force && await wasAlertSentRecently(args.frontId)) {
    return { status: "skipped", reason: "throttled" };
  }

  const ownerRecipients = cfg.replaceOwnerRecipients
    ? []
    : await getOwnerRecipients(args.frontId);
  const seen = new Set<string>();
  const recipients: string[] = [];
  for (const email of [...ownerRecipients, ...cfg.extraRecipients]) {
    const trimmed = email.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push(trimmed);
  }
  if (recipients.length === 0) {
    logger.info(TAG, "No recipients for front", { frontId: args.frontId });
    return { status: "skipped", reason: "no_recipients" };
  }

  const frontName = await getFrontName(args.frontId);
  const { subject, html, text } = buildEmail({
    frontName,
    url: args.url,
    score: args.score,
    criticalCount: args.criticalCount,
    violationCount: args.violationCount,
    findings: args.findings,
  });

  let client: { emails: { send: (opts: unknown) => Promise<{ data?: { id?: string } | null; error?: { message?: string } | null }> } };
  let fromEmail: string;
  try {
    const { getResendClient } = await import("../../email");
    const c = await getResendClient();
    client = c.client as typeof client;
    fromEmail = c.fromEmail;
  } catch (err) {
    logger.warn(TAG, "Resend not available — skipping alert", { error: String(err) });
    return { status: "skipped", reason: "no_resend" };
  }

  let anySent = false;
  for (const to of recipients) {
    try {
      const result = await client.emails.send({ from: fromEmail, to, subject, html, text });
      if (result?.error) {
        logger.warn(TAG, "Resend reported error", { to, error: result.error.message ?? String(result.error) });
      } else {
        anySent = true;
      }
    } catch (err) {
      logger.warn(TAG, "Failed to send WCAG alert", { to, error: String(err) });
    }
  }

  if (!anySent) return { status: "skipped", reason: "send_failed" };

  await db.update(wcagScanRuns)
    .set({ alertEmailSentAt: new Date() })
    .where(eq(wcagScanRuns.id, args.runId));

  logger.info(TAG, "WCAG alert sent", {
    runId: args.runId,
    frontId: args.frontId,
    score: args.score,
    criticalCount: args.criticalCount,
    recipients: recipients.length,
  });
  return { status: "sent", recipients };
}
