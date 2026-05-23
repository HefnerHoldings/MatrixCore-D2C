// Task #2501 — Ukentlig kundeservice-rapport pr. e-post.
// Kjøres mandager 07 (Oslo-tid) fra `runDailyTasks`. Per tenant aggregerer
// vi rapporten via `buildHelpdeskReport`, sender til alle aktive
// `helpdesk_report_subscriptions` med CSV-vedlegg, og bruker
// `last_sent_week_key` for idempotens.
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { helpdeskReportSubscriptions } from "@shared/schema";
import { buildHelpdeskReport, reportToCsv, type HelpdeskReport } from "../services/helpdesk/reports";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "HelpdeskWeeklyReport";
const RUN_NAME = "helpdesk-weekly-report";

function osloDateParts(now: Date): { year: number; month: number; day: number; hour: number; weekday: number } {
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

function isoWeekKey(now: Date): string {
  const { year, month, day } = osloDateParts(now);
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayNum = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function fmtMin(v: number | null): string {
  if (v == null) return "—";
  if (v < 90) return `${v.toFixed(1).replace(".", ",")} min`;
  const h = v / 60;
  return `${h.toFixed(1).replace(".", ",")} t`;
}

function fmtPct(v: number | null): string {
  if (v == null) return "—";
  return `${(v * 100).toFixed(1).replace(".", ",")}%`;
}

function fmtScore(v: number | null): string {
  if (v == null) return "—";
  return v.toFixed(2).replace(".", ",");
}

function renderHtml(report: HelpdeskReport, weekKey: string): string {
  const t = report.totals;
  const rows = report.perAgent.slice(0, 20).map((a) => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eee">${escapeHtml(a.displayName ?? "(utildelt)")}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${a.ticketsHandled}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${a.ticketsResolved}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${fmtScore(a.csatAverage)} (${a.csatResponses})</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${fmtMin(a.firstResponseAvgMinutes)}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${a.slaFirstResponseTotal ? fmtPct(a.slaFirstResponseMet / a.slaFirstResponseTotal) : "—"}</td>
    </tr>
  `).join("");
  const channels = report.perChannel.map((c) => `
    <tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eee">${escapeHtml(c.channel)}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${c.ticketsCreated}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${c.ticketsResolved}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${fmtScore(c.csatAverage)}</td>
    </tr>
  `).join("");
  return `
    <div style="font-family:system-ui,sans-serif;color:#1c1917">
      <h2 style="margin:0 0 4px 0">Kundeservice-ukerapport · ${escapeHtml(weekKey)}</h2>
      <div style="font-size:12px;color:#78716c;margin-bottom:12px">Periode: ${escapeHtml(report.fromIso.slice(0,10))} – ${escapeHtml(report.toIso.slice(0,10))}</div>
      <table style="border-collapse:collapse;font-size:13px;margin-bottom:16px">
        <tr><td style="padding:4px 12px 4px 0">Saker opprettet</td><td><b>${t.ticketsCreated}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0">Saker løst</td><td><b>${t.ticketsResolved}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0">CSAT-snitt (${t.csatResponses} svar)</td><td><b>${fmtScore(t.csatAverage)}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0">Snitt første-svar</td><td><b>${fmtMin(t.firstResponseAvgMinutes)}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0">Snitt løse-tid</td><td><b>${fmtMin(t.resolutionAvgMinutes)}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0">SLA første-svar</td><td><b>${fmtPct(t.slaFirstResponseRatio)}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0">SLA løsning</td><td><b>${fmtPct(t.slaResolutionRatio)}</b></td></tr>
      </table>
      <h3 style="margin:12px 0 6px 0;font-size:14px">Pr. agent</h3>
      <table style="border-collapse:collapse;font-size:13px;width:100%">
        <thead><tr style="background:#f5f5f4">
          <th style="padding:6px 8px;text-align:left">Agent</th>
          <th style="padding:6px 8px;text-align:right">Saker</th>
          <th style="padding:6px 8px;text-align:right">Løst</th>
          <th style="padding:6px 8px;text-align:right">CSAT</th>
          <th style="padding:6px 8px;text-align:right">Første-svar</th>
          <th style="padding:6px 8px;text-align:right">SLA FRT</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="6" style="padding:8px;color:#78716c">Ingen saker i perioden.</td></tr>`}</tbody>
      </table>
      <h3 style="margin:16px 0 6px 0;font-size:14px">Pr. kanal</h3>
      <table style="border-collapse:collapse;font-size:13px;width:100%">
        <thead><tr style="background:#f5f5f4">
          <th style="padding:6px 8px;text-align:left">Kanal</th>
          <th style="padding:6px 8px;text-align:right">Saker</th>
          <th style="padding:6px 8px;text-align:right">Løst</th>
          <th style="padding:6px 8px;text-align:right">CSAT</th>
        </tr></thead>
        <tbody>${channels || `<tr><td colspan="4" style="padding:8px;color:#78716c">Ingen saker i perioden.</td></tr>`}</tbody>
      </table>
      ${renderAiAgentSection(report)}
      <p style="font-size:12px;color:#78716c;margin-top:16px">Full data ligger i CSV-vedlegget.</p>
    </div>
  `;
}

// Task #3024 — AI-agent-snapshot i ukentlig rapport. Viser deflection-rate,
// CSAT-delta (agent vs menneske), kost-per-sak og uke-til-uke-trend, samt
// budsjett-brudd hvis aktivt.
function renderAiAgentSection(report: HelpdeskReport): string {
  const ai = report.aiAgent;
  if (!ai || ai.ticketsHandled === 0) return "";
  const fmtKr = (ore: number) => `${(ore / 100).toFixed(2)} kr`;
  const fmtDelta = (cur: number, prev: number, unit: "pct" | "kr" | "score") => {
    const diff = cur - prev;
    const sign = diff > 0 ? "+" : "";
    if (unit === "pct") return `${sign}${(diff * 100).toFixed(1)} pp`;
    if (unit === "kr") return `${sign}${(diff / 100).toFixed(2)} kr`;
    return `${sign}${diff.toFixed(2)}`;
  };
  const breachRow = ai.budget?.breached
    ? `<tr><td style="padding:4px 12px 4px 0;color:#b91c1c">Budsjett-brudd</td><td><b style="color:#b91c1c">Over med ${fmtKr(ai.budget.overspendOre)} / sak</b></td></tr>`
    : (ai.budget ? `<tr><td style="padding:4px 12px 4px 0">Budsjett-terskel</td><td><b>${fmtKr(ai.budget.costPerTicketThresholdOre)} / sak</b></td></tr>` : "");
  const prev = ai.previous;
  const trendRows = prev ? `
    <tr><td style="padding:4px 12px 4px 0;color:#78716c">Δ deflection (uke-til-uke)</td><td>${fmtDelta(ai.deflectionRate, prev.deflectionRate, "pct")}</td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#78716c">Δ kost/sak (uke-til-uke)</td><td>${fmtDelta(ai.averageCostPerTicketOre, prev.averageCostPerTicketOre, "kr")}</td></tr>
  ` : "";
  return `
    <h3 style="margin:16px 0 6px 0;font-size:14px">AI-helpdesk-agent (siste ${ai.windowDays} dager)</h3>
    <table style="border-collapse:collapse;font-size:13px">
      <tr><td style="padding:4px 12px 4px 0">Saker håndtert</td><td><b>${ai.ticketsHandled}</b></td></tr>
      <tr><td style="padding:4px 12px 4px 0">Deflection-rate</td><td><b>${(ai.deflectionRate * 100).toFixed(1)} %</b></td></tr>
      <tr><td style="padding:4px 12px 4px 0">Kost / sak (snitt)</td><td><b>${fmtKr(ai.averageCostPerTicketOre)}</b></td></tr>
      <tr><td style="padding:4px 12px 4px 0">Total LLM-kost</td><td><b>${fmtKr(ai.totalCostOre)}</b></td></tr>
      <tr><td style="padding:4px 12px 4px 0">CSAT etter agent (${ai.csatAfterAgentResponses} svar)</td><td><b>${fmtScore(ai.csatAfterAgentAverage)}</b></td></tr>
      <tr><td style="padding:4px 12px 4px 0">CSAT etter menneske (${ai.csatAfterHumanResponses} svar)</td><td><b>${fmtScore(ai.csatAfterHumanAverage)}</b></td></tr>
      <tr><td style="padding:4px 12px 4px 0">CSAT-delta (agent − menneske)</td><td><b>${ai.csatDelta != null ? ai.csatDelta.toFixed(2) : "—"}</b></td></tr>
      ${breachRow}
      ${trendRows}
    </table>
  `;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export interface HelpdeskWeeklyReportRunResult {
  status: "completed" | "skipped" | "failed";
  reason?: string;
  weekKey: string;
  tenantsProcessed: number;
  emailsSent: number;
  emailsFailed: number;
}

export async function runHelpdeskWeeklyReport(opts: {
  trigger: "scheduler" | "manual";
  now?: Date;
  tenantId?: string;
} = { trigger: "scheduler" }): Promise<HelpdeskWeeklyReportRunResult> {
  const now = opts.now ?? new Date();
  const weekKey = isoWeekKey(now);
  const result: HelpdeskWeeklyReportRunResult = {
    status: "skipped", weekKey, tenantsProcessed: 0, emailsSent: 0, emailsFailed: 0,
  };

  if (opts.trigger === "scheduler") {
    // Mandag, fra og med kl. 07 Oslo. Idempotens via
    // `last_sent_week_key` sikrer kun én utsending pr. ISO-uke selv om
    // hourly-tasks kjører flere ganger på mandag morgen.
    const parts = osloDateParts(now);
    if (parts.weekday !== 1 || parts.hour < 7) {
      return { ...result, reason: "outside_window" };
    }
  }

  let subs;
  try {
    subs = await db.select().from(helpdeskReportSubscriptions)
      .where(eq(helpdeskReportSubscriptions.enabled, true));
  } catch (err) {
    logger.warn(TAG, "kunne ikke hente abonnementer", { error: String(err) });
    return { ...result, status: "failed", reason: String(err) };
  }
  if (opts.tenantId) subs = subs.filter((s) => s.tenantId === opts.tenantId);

  // Grupper pr. tenant.
  const perTenant = new Map<string, typeof subs>();
  for (const s of subs) {
    if (opts.trigger === "scheduler" && s.lastSentWeekKey === weekKey) continue;
    if (!perTenant.has(s.tenantId)) perTenant.set(s.tenantId, [] as typeof subs);
    perTenant.get(s.tenantId)!.push(s);
  }

  if (perTenant.size === 0) {
    return { ...result, reason: "no_pending_subscribers" };
  }

  const { getResendClient } = await import("../email");
  const { client, fromEmail } = await getResendClient();
  const { resolveFrontBrand } = await import("../services/front-brand");
  const from = fromEmail || (await resolveFrontBrand()).brandFromEmail;

  let processed = 0;
  let sent = 0;
  let failed = 0;

  for (const [tenantId, list] of perTenant) {
    let report: HelpdeskReport;
    try {
      report = await buildHelpdeskReport(tenantId, 7, now);
    } catch (err) {
      logger.warn(TAG, `report-bygging feilet for tenant ${tenantId}`, { error: String(err) });
      continue;
    }
    processed++;
    const csv = reportToCsv(report);
    const html = renderHtml(report, weekKey);
    const subject = `[Helpdesk] Ukerapport ${weekKey} — ${report.totals.ticketsCreated} saker, CSAT ${fmtScore(report.totals.csatAverage)}`;
    const filename = `kundeservice-ukerapport-${weekKey}.csv`;
    const attachment = Buffer.from("\uFEFF" + csv, "utf-8").toString("base64");

    for (const sub of list) {
      try {
        const r = await client.emails.send({
          from, to: sub.email, subject, html,
          attachments: [{ filename, content: attachment }],
        });
        if (r.error) { failed++; logger.warn(TAG, `Resend-feil ${sub.email}`, { error: String(r.error) }); continue; }
        sent++;
        await db.update(helpdeskReportSubscriptions)
          .set({ lastSentWeekKey: weekKey })
          .where(eq(helpdeskReportSubscriptions.id, sub.id));
      } catch (err) {
        failed++;
        logger.warn(TAG, `kunne ikke sende til ${sub.email}`, { error: String(err) });
      }
    }
  }

  const summary = `Uke ${weekKey}: ${processed} tenant(er), ${sent} e-post sendt${failed ? `, ${failed} feilet` : ""}.`;
  if (sent > 0 || processed > 0) recordRunSuccess(RUN_NAME, summary);
  else if (failed > 0) recordRunError(RUN_NAME, summary);

  return {
    status: failed > 0 && sent === 0 ? "failed" : "completed",
    weekKey, tenantsProcessed: processed, emailsSent: sent, emailsFailed: failed,
  };
}
