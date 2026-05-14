// Task #1014 — Ukentlig "topp gjentakende mappinger"-rapport på e-post.
//
// Bygger samme CSV som
// `GET /api/admin/connectors/mappings/health-alerts/recurring?days=7`
// (med includeAcked=true) og sender den som vedlegg til en konfigurerbar
// mottakerliste mandag morgen kl 07:xx Europe/Oslo. E-posten inneholder
// en kort norsk oppsummering, en topp-3-tabell og selve CSV-en som
// vedlegg slik at drift kan klippe rett inn i Excel.
//
// Konfig (`SYSTEM_SETTING_KEYS.CONNECTOR_WEEKLY_REPORT`):
//   - enabled        — av/på fra admin
//   - recipients     — liste av e-postadresser
//   - emptyBehavior  — "skip" (default) eller "send_empty"
//   - days/limit     — vindu og rad-grense for aggregatet (default 7/10)
//
// Idempotens: én rad pr. ISO-uke i `automation_runs`
// (kind='connector_weekly_report', referenceId='global'). Selve jobben
// gates til mandag og time === 7 Europe/Oslo, så `runHourlyTasks` kan
// trygt kalle den hver time uten å sende dobbelt.

import { z } from "zod";
import { and, desc, eq, gte } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import {
  loadRecurringAlerts,
  type RecurringAlertItem,
} from "../services/connectors/recurring-alerts-aggregate";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "ConnectorWeeklyReport";
const RUN_NAME = "connector_weekly_report";
const RUN_KIND = "connector_weekly_report";
const RUN_REFERENCE = "global";

// ---------------------------------------------------------------------
// Konfig-skjema
// ---------------------------------------------------------------------
const emailSchema = z.string().trim().email();
export const connectorWeeklyReportSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  recipients: z.array(emailSchema).max(20).default([]),
  emptyBehavior: z.enum(["skip", "send_empty"]).default("skip"),
  days: z.number().int().min(1).max(90).default(7),
  limit: z.number().int().min(1).max(50).default(10),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type ConnectorWeeklyReportSettings = z.infer<typeof connectorWeeklyReportSettingsSchema>;

// PUT-input — bruker setter aldri updatedAt/updatedBy selv; recipients
// dedupliseres + lower-case'es på e-post.
export const connectorWeeklyReportSettingsInputSchema = z.object({
  enabled: z.boolean().optional(),
  recipients: z.array(emailSchema).max(20).optional(),
  emptyBehavior: z.enum(["skip", "send_empty"]).optional(),
  days: z.number().int().min(1).max(90).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
export type ConnectorWeeklyReportSettingsInput = z.infer<typeof connectorWeeklyReportSettingsInputSchema>;

const DEFAULT_SETTINGS: ConnectorWeeklyReportSettings = {
  enabled: false,
  recipients: [],
  emptyBehavior: "skip",
  days: 7,
  limit: 10,
};

export async function getConnectorWeeklyReportSettings(): Promise<ConnectorWeeklyReportSettings> {
  const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.CONNECTOR_WEEKLY_REPORT);
  if (!raw) return { ...DEFAULT_SETTINGS };
  const parsed = connectorWeeklyReportSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    return { ...DEFAULT_SETTINGS };
  }
  return parsed.data;
}

function dedupeRecipients(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export async function updateConnectorWeeklyReportSettings(
  patch: ConnectorWeeklyReportSettingsInput,
  updatedBy: string | null = null,
): Promise<ConnectorWeeklyReportSettings> {
  const current = await getConnectorWeeklyReportSettings();
  const next: ConnectorWeeklyReportSettings = {
    ...current,
    ...patch,
    recipients: patch.recipients ? dedupeRecipients(patch.recipients) : current.recipients,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.CONNECTOR_WEEKLY_REPORT, next);
  return next;
}

// ---------------------------------------------------------------------
// Norsk locale-formatering (server-side speiling av klient-formatters)
// ---------------------------------------------------------------------
function csvEscapeNb(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[;"\r\n]/.test(s) || s !== s.trim()) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
function formatSecondsNb(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return sec.toFixed(1).replace(".", ",");
}
function formatTimestampNb(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("nb-NO", {
      timeZone: "Europe/Oslo",
      dateStyle: "short", timeStyle: "short",
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

const KIND_LABEL: Record<string, string> = {
  webhook_provider: "Webhook",
  ad_platform: "Annonse",
  threepl: "3PL",
  payment_provider: "Betaling",
  accounting: "Regnskap",
  email_sms: "Kommunikasjon",
  catalog: "Katalog",
  generic: "Generisk",
};

interface ConnectorRow {
  id: string;
  kind: string;
  provider: string;
  displayName: string | null;
}

async function loadConnectorMap(connectorIds: string[]): Promise<Map<string, ConnectorRow>> {
  if (connectorIds.length === 0) return new Map();
  const { db } = await import("../db");
  const { inArray } = await import("drizzle-orm");
  const { connectorsInstalled } = await import("@shared/schema/connectors");
  const rows = await db
    .select({
      id: connectorsInstalled.id,
      kind: connectorsInstalled.kind,
      provider: connectorsInstalled.provider,
      displayName: connectorsInstalled.displayName,
    })
    .from(connectorsInstalled)
    .where(inArray(connectorsInstalled.id, connectorIds));
  return new Map(rows.map((r) => [r.id, r as ConnectorRow]));
}

function connectorLabelFor(connectorId: string, row: ConnectorRow | undefined): string {
  if (!row) return `Slettet connector (${connectorId})`;
  const dn = row.displayName?.trim();
  if (dn) return dn;
  const kindLabel = KIND_LABEL[row.kind] ?? row.kind;
  return `${kindLabel} · ${row.provider}`;
}

/** Bygger CSV-en i nøyaktig samme format som UI-en eksporterer når
 *  "Inkluderer kvitterte"-toggle er PÅ. Eksportert for forhåndsvisning
 *  fra admin-route. */
export async function buildConnectorWeeklyReportCsv(items: RecurringAlertItem[]): Promise<string> {
  const connectorMap = await loadConnectorMap(Array.from(new Set(items.map((i) => i.connectorId))));
  const headers = [
    "connector",
    "source_path",
    "target_event",
    "status",
    "antall_alarmer",
    "antall_friskmeldte",
    "antall_kvitterte",
    "snittvarighet_sekunder",
    "sist_hendelse",
  ];
  const rows = items.map((r) => [
    connectorLabelFor(r.connectorId, connectorMap.get(r.connectorId)),
    r.sourcePath ?? "(slettet regel)",
    r.targetEvent ?? "(ukjent target)",
    r.status,
    String(r.alertCount),
    String(r.resolvedCount),
    String(r.ackedCount),
    formatSecondsNb(r.avgDurationMs),
    formatTimestampNb(r.lastEventAt),
  ].map(csvEscapeNb).join(";"));
  return [headers.join(";"), ...rows].join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------
// Oslo-tid og ISO-uke
// ---------------------------------------------------------------------
function osloDateParts(now: Date = new Date()): { year: number; month: number; day: number; hour: number; weekday: number } {
  // weekday: 1 = mandag … 7 = søndag (matcher ISO-8601)
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hour12: false, weekday: "short",
  });
  const parts = fmt.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wkMap: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    year: parseInt(get("year"), 10),
    month: parseInt(get("month"), 10),
    day: parseInt(get("day"), 10),
    hour: parseInt(get("hour"), 10),
    weekday: wkMap[get("weekday")] ?? 1,
  };
}

function isoWeekKey(now: Date = new Date()): string {
  const { year, month, day } = osloDateParts(now);
  // ISO-week-beregning på en UTC-dato avledet fra Oslo-datoen.
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayNum = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------
// E-post-rendering
// ---------------------------------------------------------------------
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderEmail(opts: {
  items: RecurringAlertItem[];
  connectorMap: Map<string, ConnectorRow>;
  weekKey: string;
  days: number;
  isEmpty: boolean;
}): { subject: string; html: string; text: string } {
  const { items, connectorMap, weekKey, days, isEmpty } = opts;
  const dateLabel = new Intl.DateTimeFormat("nb-NO", {
    timeZone: "Europe/Oslo", day: "2-digit", month: "long", year: "numeric",
  }).format(new Date());
  const totalAlerts = items.reduce((sum, r) => sum + r.alertCount, 0);
  const subject = isEmpty
    ? `[MatrixCORE] Ukerapport mapping-helse · ${weekKey} · ingen gjentakende alarmer`
    : `[MatrixCORE] Ukerapport mapping-helse · ${weekKey} · ${items.length} mapping${items.length === 1 ? "" : "er"} (${totalAlerts} alarmer)`;

  const top3 = items.slice(0, 3).map((r, i) => {
    const label = connectorLabelFor(r.connectorId, connectorMap.get(r.connectorId));
    return `${i + 1}. ${label} — ${r.sourcePath ?? "(slettet regel)"} → ${r.targetEvent ?? "(ukjent)"} · ${r.alertCount} alarm${r.alertCount === 1 ? "" : "er"} (${r.status})`;
  }).join("\n");

  const text = isEmpty
    ? `Ingen gjentakende mapping-alarmer registrert siste ${days} dager.\n\nUkerapport ${weekKey} · ${dateLabel}.\n\nCSV-vedlegget inneholder kun kolonneoverskriftene.`
    : `Topp ${items.length} mapping-regler med flest alarm-hendelser siste ${days} dager (${totalAlerts} alarmer totalt).\n\n${top3}\n\nFull liste i CSV-vedlegget. Ukerapport ${weekKey} · ${dateLabel}.`;

  const top3Html = items.slice(0, 3).map((r, i) => {
    const label = escapeHtml(connectorLabelFor(r.connectorId, connectorMap.get(r.connectorId)));
    const src = escapeHtml(r.sourcePath ?? "(slettet regel)");
    const tgt = escapeHtml(r.targetEvent ?? "(ukjent target)");
    const statusBadge = r.status === "kvittert"
      ? `<span style="background:#1f2d3d;color:#cde3ee;padding:1px 6px;border-radius:10px;font-size:10px">kvittert</span>`
      : `<span style="background:#143a2e;color:#a3e0c7;padding:1px 6px;border-radius:10px;font-size:10px">friskmeldt</span>`;
    return `
      <tr>
        <td style="padding:6px 8px;color:#a8a29e;font-size:11px">#${i + 1}</td>
        <td style="padding:6px 8px;color:#fafaf9;font-size:12px"><strong>${label}</strong> ${statusBadge}<br><code style="font-size:11px;color:#d6d3d1">${src} → ${tgt}</code></td>
        <td style="padding:6px 8px;text-align:right;color:#fafaf9;font-size:12px"><strong>${r.alertCount}</strong></td>
      </tr>`;
  }).join("");

  const body = isEmpty
    ? `<p style="color:#a8a29e;font-size:13px;margin:12px 0">
         Ingen mapping-regler trigget gjentakende alarmer siste ${days} dager. CSV-vedlegget inneholder kun kolonneoverskriftene.
       </p>`
    : `<p style="color:#a8a29e;font-size:13px;margin:12px 0 8px 0">
         Topp ${items.length} mapping-regler med flest alarm-hendelser siste ${days} dager — totalt
         <strong style="color:#fafaf9">${totalAlerts}</strong> alarmer.
       </p>
       <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:8px">
         <thead><tr>
           <th style="text-align:left;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">#</th>
           <th style="text-align:left;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">Mapping</th>
           <th style="text-align:right;padding:6px 8px;color:#78716c;font-weight:500;border-bottom:1px solid #292524">Alarmer</th>
         </tr></thead>
         <tbody>${top3Html}</tbody>
       </table>
       <p style="color:#a8a29e;font-size:11px;margin:16px 0 0 0">Full topp-${items.length}-liste følger i CSV-vedlegget.</p>`;

  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:640px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Ukerapport · mapping-helse</div>
    <h1 style="margin:0 0 4px 0;font-size:18px;color:#fafaf9">Topp gjentakende mappinger</h1>
    <div style="font-size:11px;color:#78716c;margin-bottom:8px">${escapeHtml(weekKey)} · ${escapeHtml(dateLabel)} · vindu ${days} dager</div>
    ${body}
    <hr style="border:none;border-top:1px solid #292524;margin:24px 0 12px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk ukerapport hver mandag 07:00 Europe/Oslo. Endre mottakere og av/på i Integrasjoner-fanen.</div>
  </div>
</body></html>`;
  return { subject, html, text };
}

// ---------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------
async function sendWeeklyReportEmail(args: {
  recipients: string[];
  subject: string;
  html: string;
  text: string;
  csv: string;
  weekKey: string;
}): Promise<{ sent: number; failed: number; errors: string[] }> {
  // Direkte bruk av Resend-klienten; sendGenericEmail støtter ikke vedlegg.
  const { getResendClient } = await import("../email");
  const { client, fromEmail } = await getResendClient();
  const { resolveFrontBrand } = await import("../services/front-brand");
  const from = fromEmail || (await resolveFrontBrand()).brandFromEmail;
  const filename = `ukerapport-mapping-toppliste-${args.weekKey}.csv`;
  const attachmentBase64 = Buffer.from("\uFEFF" + args.csv, "utf-8").toString("base64");

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  for (const to of args.recipients) {
    try {
      const result = await client.emails.send({
        from,
        to,
        subject: args.subject,
        html: args.html,
        text: args.text,
        attachments: [{
          filename,
          content: attachmentBase64,
        }],
      });
      if (result.error) {
        failed++;
        errors.push(`${to}: ${result.error.message ?? String(result.error)}`);
      } else {
        sent++;
      }
    } catch (err) {
      failed++;
      errors.push(`${to}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { sent, failed, errors };
}

// ---------------------------------------------------------------------
// Hoved-jobb
// ---------------------------------------------------------------------
export interface ConnectorWeeklyReportRunResult {
  status: "completed" | "skipped" | "failed";
  reason?: string;
  weekKey: string;
  itemsCount: number;
  totalAlerts: number;
  recipients: number;
  sent: number;
  failed: number;
  trigger: "scheduler" | "manual";
}

export async function runConnectorWeeklyReport(opts: {
  trigger: "scheduler" | "manual";
  now?: Date;
} = { trigger: "scheduler" }): Promise<ConnectorWeeklyReportRunResult> {
  const now = opts.now ?? new Date();
  const trigger = opts.trigger;
  const weekKey = isoWeekKey(now);
  const settings = await getConnectorWeeklyReportSettings();

  const baseResult: ConnectorWeeklyReportRunResult = {
    status: "skipped",
    reason: "",
    weekKey,
    itemsCount: 0,
    totalAlerts: 0,
    recipients: settings.recipients.length,
    sent: 0,
    failed: 0,
    trigger,
  };

  if (trigger === "scheduler") {
    const parts = osloDateParts(now);
    if (parts.weekday !== 1 || parts.hour !== 7) {
      return { ...baseResult, reason: "outside_window" };
    }
    if (!settings.enabled) {
      return { ...baseResult, reason: "disabled" };
    }
  }

  if (settings.recipients.length === 0) {
    const reason = "no_recipients";
    if (trigger === "scheduler") {
      logger.warn(TAG, "Konfigurert som aktiv men ingen mottakere — hopper over");
    }
    return { ...baseResult, reason };
  }

  // Idempotens pr. ISO-uke for scheduler-trigger. Manuell kjøring fra
  // admin-UI får alltid lov (drift kan teste utsendingen).
  if (trigger === "scheduler") {
    try {
      const { db } = await import("../db");
      const { automationRuns } = await import("@shared/schema/admin-modules");
      const recent = await db.select({ id: automationRuns.id, details: automationRuns.details })
        .from(automationRuns)
        .where(and(
          eq(automationRuns.kind, RUN_KIND),
          eq(automationRuns.referenceId, RUN_REFERENCE),
          gte(automationRuns.startedAt, new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000)),
        ))
        .orderBy(desc(automationRuns.startedAt))
        .limit(20);
      for (const r of recent) {
        const wk = (r.details as { weekKey?: string } | null)?.weekKey;
        if (wk === weekKey) {
          return { ...baseResult, reason: "already_ran_this_week" };
        }
      }
    } catch (err) {
      logger.warn(TAG, "Idempotens-sjekk feilet, fortsetter likevel", { error: String(err) });
    }
  }

  let aggregate;
  try {
    aggregate = await loadRecurringAlerts({
      days: settings.days,
      limit: settings.limit,
      includeAcked: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Aggregering feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { weekKey, trigger, phase: "aggregate" },
    });
    return { ...baseResult, status: "failed", reason: msg };
  }

  const items = aggregate.items;
  const totalAlerts = items.reduce((sum, r) => sum + r.alertCount, 0);
  const isEmpty = items.length === 0;

  if (isEmpty && settings.emptyBehavior === "skip") {
    const reason = "empty_skip";
    recordRunSuccess(RUN_NAME, `Ingen gjentakende alarmer denne uken (uke ${weekKey}) — hoppet over.`);
    await persistRunRow({
      status: "skipped",
      details: { weekKey, trigger, reason, settings: redactSettings(settings) },
    });
    return { ...baseResult, status: "skipped", reason, itemsCount: 0, totalAlerts: 0 };
  }

  const csv = await buildConnectorWeeklyReportCsv(items);
  const connectorMap = await loadConnectorMap(Array.from(new Set(items.map((i) => i.connectorId))));
  const { subject, html, text } = renderEmail({
    items, connectorMap, weekKey, days: settings.days, isEmpty,
  });

  let sent = 0;
  let failed = 0;
  let errors: string[] = [];
  try {
    const r = await sendWeeklyReportEmail({
      recipients: settings.recipients, subject, html, text, csv, weekKey,
    });
    sent = r.sent; failed = r.failed; errors = r.errors;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Resend-utsending feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { weekKey, trigger, phase: "send", itemsCount: items.length, totalAlerts },
    });
    return { ...baseResult, status: "failed", reason: msg, itemsCount: items.length, totalAlerts };
  }

  const status: "completed" | "failed" = sent > 0 ? "completed" : "failed";
  const summary = `Uke ${weekKey}: ${items.length} mapping(er), ${totalAlerts} alarmer, ${sent}/${settings.recipients.length} e-post sendt${failed ? `, ${failed} feilet` : ""}.`;
  if (status === "completed") recordRunSuccess(RUN_NAME, summary);
  else recordRunError(RUN_NAME, `Alle ${settings.recipients.length} e-poster feilet: ${errors.join("; ")}`);

  await persistRunRow({
    status,
    errorMessage: status === "failed" ? errors.join("; ") : null,
    details: {
      weekKey, trigger,
      itemsCount: items.length,
      totalAlerts,
      recipients: settings.recipients.length,
      sent, failed,
      errors: errors.slice(0, 10),
      settings: redactSettings(settings),
    },
  });

  logger.info(TAG, summary);
  return {
    ...baseResult, status,
    itemsCount: items.length,
    totalAlerts,
    sent, failed,
    reason: status === "failed" ? errors.join("; ") : undefined,
  };
}

function redactSettings(s: ConnectorWeeklyReportSettings) {
  return {
    enabled: s.enabled,
    emptyBehavior: s.emptyBehavior,
    days: s.days,
    limit: s.limit,
    recipientCount: s.recipients.length,
  };
}

async function persistRunRow(row: {
  status: "completed" | "failed" | "skipped";
  errorMessage?: string | null;
  details: Record<string, unknown>;
}): Promise<void> {
  try {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    await db.insert(automationRuns).values({
      kind: RUN_KIND,
      referenceId: RUN_REFERENCE,
      frontId: null,
      status: row.status,
      errorMessage: row.errorMessage ?? null,
      details: row.details,
    });
    await db.execute(sql`
      UPDATE automation_runs SET finished_at = NOW()
      WHERE kind = ${RUN_KIND} AND reference_id = ${RUN_REFERENCE} AND finished_at IS NULL
    `);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke lagre automation_runs-rad", { error: String(err) });
  }
}

// ---------------------------------------------------------------------
// Last-run-status til UI-en
// ---------------------------------------------------------------------
export interface ConnectorWeeklyReportLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "skipped" | "running" | null;
  errorMessage: string | null;
  weekKey: string | null;
  itemsCount: number | null;
  totalAlerts: number | null;
  recipients: number | null;
  sent: number | null;
  failed: number | null;
  trigger: string | null;
  reason: string | null;
}

export async function getConnectorWeeklyReportLastRun(): Promise<ConnectorWeeklyReportLastRun | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const [row] = await db.select()
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, RUN_KIND),
        eq(automationRuns.referenceId, RUN_REFERENCE),
      ))
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    if (!row) return null;
    const d = (row.details ?? {}) as Record<string, unknown>;
    const num = (k: string): number | null => {
      const v = d[k];
      return typeof v === "number" ? v : null;
    };
    const str = (k: string): string | null => {
      const v = d[k];
      return typeof v === "string" ? v : null;
    };
    return {
      startedAt: row.startedAt instanceof Date ? row.startedAt.toISOString() : (row.startedAt ? String(row.startedAt) : null),
      finishedAt: row.finishedAt instanceof Date ? row.finishedAt.toISOString() : (row.finishedAt ? String(row.finishedAt) : null),
      status: row.status as ConnectorWeeklyReportLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      weekKey: str("weekKey"),
      itemsCount: num("itemsCount"),
      totalAlerts: num("totalAlerts"),
      recipients: num("recipients"),
      sent: num("sent"),
      failed: num("failed"),
      trigger: str("trigger"),
      reason: str("reason"),
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}

/** Test-only / scheduler-helper. */
export async function processConnectorWeeklyReport(): Promise<ConnectorWeeklyReportRunResult> {
  return runConnectorWeeklyReport({ trigger: "scheduler" });
}
