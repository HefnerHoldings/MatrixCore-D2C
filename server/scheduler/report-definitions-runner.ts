// Task #636 — RapportBygger runtime engine.
//
// Plukker opp report_definitions med isActive=true og nextRunAt<=now,
// kjører en enkel data-spørring basert på dataSource, sender resultatet
// som CSV-vedlegg til alle recipients via Resend, og oppdaterer
// lastSentAt + nextRunAt. Hver kjøring loggføres i automation_runs.
//
// Schedule-strenger som støttes (i samsvar med UI-builderen):
//   - 'daily'                     → +24t fra siste kjøring
//   - 'weekly'                    → +7d
//   - 'monthly'                   → +30d
//   - 'manual' / null / ukjent    → ingen automatisk planlegging
import { db } from "../db";
import { eq, and, lte, or, isNull, sql, gte, desc, inArray } from "drizzle-orm";
import { reportDefinitions, orders, articles, type ReportDefinition } from "@shared/schema";
import { startRun, finishRun } from "../services/automation/run-history";
import { logger } from "../logger";
import { Resend } from "resend";
import PDFDocument from "pdfkit";

const TAG = "ReportDefinitionsRunner";

let cachedResend: { client: Resend; fromEmail: string } | null = null;

async function getResend(): Promise<{ client: Resend; fromEmail: string } | null> {
  if (cachedResend) return cachedResend;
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
      { headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken } },
    ).then((r) => r.json()).then((d: { items?: Array<{ settings?: Record<string, string> }> }) => d.items?.[0]);
    const settings = data?.settings ?? {};
    if (!settings.api_key) return null;
    cachedResend = {
      client: new Resend(settings.api_key),
      fromEmail: settings.from_email || "Royal Tan <noreply@betakaroten.plus>",
    };
    return cachedResend;
  } catch {
    return null;
  }
}

function nextRunFromSchedule(schedule: string | null, from: Date = new Date()): Date | null {
  if (!schedule) return null;
  const ms = (() => {
    switch (schedule.toLowerCase()) {
      case "daily":   return 24 * 60 * 60 * 1000;
      case "weekly":  return 7 * 24 * 60 * 60 * 1000;
      case "monthly": return 30 * 24 * 60 * 60 * 1000;
      default:        return null;
    }
  })();
  if (ms === null) return null;
  return new Date(from.getTime() + ms);
}

interface ReportRows {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  summary: string;
}

async function generateReportRows(def: ReportDefinition): Promise<ReportRows> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  switch (def.dataSource) {
    case "orders": {
      const cond = and(
        gte(orders.createdAt, since),
        def.frontId ? eq(orders.frontId, def.frontId) : undefined,
      );
      const rows = await db
        .select({
          id: orders.id,
          wooOrderId: orders.wooOrderId,
          firstName: orders.firstName,
          totalAmount: orders.totalAmount,
          wooStatus: orders.wooStatus,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(cond)
        .orderBy(desc(orders.createdAt))
        .limit(1000);
      const totalRow = await db
        .select({ c: sql<number>`count(*)::int`, s: sql<number>`COALESCE(SUM(${orders.totalAmount})::int, 0)` })
        .from(orders)
        .where(cond);
      return {
        columns: ["id", "wooOrderId", "firstName", "totalAmount", "wooStatus", "createdAt"],
        rows: rows.map((r) => ({ ...r, createdAt: r.createdAt?.toISOString?.() ?? r.createdAt })),
        summary: `${totalRow[0]?.c ?? 0} ordre, omsetning kr ${totalRow[0]?.s ?? 0} (siste 30 dager)`,
      };
    }
    case "articles": {
      const rows = await db
        .select({
          id: articles.id,
          title: articles.title,
          status: articles.status,
          publishedAt: articles.publishedAt,
        })
        .from(articles)
        .where(gte(articles.createdAt, since))
        .orderBy(desc(articles.createdAt))
        .limit(1000);
      return {
        columns: ["id", "title", "status", "publishedAt"],
        rows: rows.map((r) => ({ ...r, publishedAt: r.publishedAt?.toISOString?.() ?? r.publishedAt })),
        summary: `${rows.length} artikler (siste 30 dager)`,
      };
    }
    default:
      return { columns: [], rows: [], summary: `Ukjent datakilde: ${def.dataSource}` };
  }
}

function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowsToCsv(report: ReportRows): string {
  const head = report.columns.map(escapeCsv).join(",");
  const body = report.rows.map((row) => report.columns.map((c) => escapeCsv((row as Record<string, unknown>)[c])).join(",")).join("\n");
  return `${head}\n${body}`;
}

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rowsToHtmlTable(report: ReportRows): string {
  const head = report.columns.map((c) => `<th style="text-align:left;border-bottom:1px solid #ccc;padding:6px 10px">${escapeHtml(c)}</th>`).join("");
  const body = report.rows
    .map(
      (row) =>
        `<tr>${report.columns
          .map((c) => `<td style="border-bottom:1px solid #eee;padding:6px 10px">${escapeHtml((row as Record<string, unknown>)[c])}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

async function rowsToPdf(report: ReportRows, title: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(16).text(title, { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor("#333").text(report.summary);
    doc.moveDown(0.5);
    doc.fillColor("#000").fontSize(9);
    // Enkel tabell — én kolonne per linje for kompakthet og PDF-lesbarhet.
    for (const row of report.rows.slice(0, 200)) {
      const line = report.columns.map((c) => `${c}: ${(row as Record<string, unknown>)[c] ?? ""}`).join("  |  ");
      doc.text(line);
    }
    if (report.rows.length > 200) {
      doc.moveDown(0.5).fillColor("#666").text(`… og ${report.rows.length - 200} flere rader (avkortet i PDF)`, { italic: true });
    }
    doc.end();
  });
}

async function dispatchReport(def: ReportDefinition, report: ReportRows): Promise<{ delivered: number; skipped: string[] }> {
  if (def.recipients.length === 0) return { delivered: 0, skipped: ["no_recipients"] };

  const safeName = def.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const subject = `Rapport: ${def.name}`;
  const format = (def.format ?? "csv").toLowerCase();

  // Task #643 — test-injection-seam. Når en stub er installert hopper
  // vi over Resend-oppslag og leverer via stubben i stedet. Catch-en
  // dekker BARE selve dynamiske importen — feil i stub-kallet skal
  // kastes videre, ellers ville en flaky stub stille bytte til ekte
  // Resend-stien og skjule problemet.
  let stub: ReturnType<typeof import("../services/automation/test-stubs").getRuntimeStub<"reportSend">> = null;
  try {
    const mod = await import("../services/automation/test-stubs");
    stub = mod.getRuntimeStub("reportSend");
  } catch { /* registry-modulen kunne ikke lastes — fall through */ }
  if (stub) {
    let delivered = 0;
    const skipped: string[] = [];
    for (const to of def.recipients) {
      const r = await stub({ to, subject, html: `<p>Stubbed: ${escapeHtml(def.name)}</p>`, format });
      if (r.ok) delivered++;
      else skipped.push(`${to}: ${r.error ?? "unknown"}`);
    }
    return { delivered, skipped };
  }

  const resend = await getResend();
  if (!resend) return { delivered: 0, skipped: ["resend_not_configured"] };

  // Bygg innhold + ev. vedlegg basert på valgt format.
  let html: string;
  let attachments: Array<{ filename: string; content: string }> | undefined;

  switch (format) {
    case "html": {
      // HTML-rapport rendres inline i e-postkroppen, ingen vedlegg.
      html = `
<p>Hei,</p>
<p>Her er den planlagte rapporten <strong>${escapeHtml(def.name)}</strong>.</p>
<p>${escapeHtml(report.summary)}</p>
${rowsToHtmlTable(report)}
<p style="margin-top:16px">– MatrixCore-automatisering</p>`;
      attachments = undefined;
      break;
    }
    case "pdf": {
      const pdfBuffer = await rowsToPdf(report, def.name);
      html = `
<p>Hei,</p>
<p>Her er den planlagte rapporten <strong>${escapeHtml(def.name)}</strong>.</p>
<p>${escapeHtml(report.summary)}</p>
<p>PDF-rapporten ligger som vedlegg.</p>
<p>– MatrixCore-automatisering</p>`;
      attachments = [{ filename: `${safeName}.pdf`, content: pdfBuffer.toString("base64") }];
      break;
    }
    case "csv":
    default: {
      const csv = rowsToCsv(report);
      html = `
<p>Hei,</p>
<p>Her er den planlagte rapporten <strong>${escapeHtml(def.name)}</strong>.</p>
<p>${escapeHtml(report.summary)}</p>
<p>CSV-data ligger som vedlegg.</p>
<p>– MatrixCore-automatisering</p>`;
      attachments = [{ filename: `${safeName}.csv`, content: Buffer.from(csv, "utf-8").toString("base64") }];
      break;
    }
  }

  let delivered = 0;
  const skipped: string[] = [];
  for (const to of def.recipients) {
    try {
      await resend.client.emails.send({
        from: resend.fromEmail,
        to,
        subject,
        html,
        attachments,
      });
      delivered++;
    } catch (err) {
      skipped.push(`${to}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { delivered, skipped };
}

export async function processReportDefinitionsJob(): Promise<void> {
  const now = new Date();
  let due: ReportDefinition[];
  try {
    // Whitelist støttede schedules (daily/weekly/monthly). Tidligere
    // versjoner aksepterte 'quarterly' og evt. fritekst — uten denne
    // whitelisten ville nextRunFromSchedule returnere null, nextRunAt
    // bli stående NULL, og raden ville bli plukket opp ved hver tick
    // (perpetual re-run / spam).
    due = await db
      .select()
      .from(reportDefinitions)
      .where(
        and(
          eq(reportDefinitions.isActive, true),
          inArray(reportDefinitions.schedule, ["daily", "weekly", "monthly"]),
          or(isNull(reportDefinitions.nextRunAt), lte(reportDefinitions.nextRunAt, now)),
        ),
      );
  } catch (err) {
    logger.warn(TAG, `List report-definitions failed: ${String(err)}`);
    return;
  }
  if (due.length === 0) return;

  for (const def of due) {
    const runId = await startRun({
      kind: "report_definition",
      referenceId: def.id,
      frontId: def.frontId,
      details: { schedule: def.schedule, dataSource: def.dataSource, recipients: def.recipients.length },
    });

    try {
      const report = await generateReportRows(def);
      const dispatch = await dispatchReport(def, report);

      const next = nextRunFromSchedule(def.schedule, now);
      await db
        .update(reportDefinitions)
        .set({
          lastSentAt: dispatch.delivered > 0 ? now : def.lastSentAt,
          nextRunAt: next,
          updatedAt: now,
        })
        .where(eq(reportDefinitions.id, def.id));

      if (dispatch.delivered === 0 && dispatch.skipped.length > 0) {
        await finishRun({
          runId,
          status: "failed",
          errorMessage: `Ingen mottaker fikk rapporten. ${dispatch.skipped.join("; ")}`,
          details: { rows: report.rows.length, recipients: def.recipients.length, skipped: dispatch.skipped },
          notifyTitle: `Rapport feilet: ${def.name}`,
          notifyLink: "/admin/matrixcore/rapport",
        });
      } else {
        await finishRun({
          runId,
          status: "completed",
          details: {
            rows: report.rows.length,
            delivered: dispatch.delivered,
            skipped: dispatch.skipped,
            summary: report.summary,
          },
        });
        if (dispatch.delivered > 0) {
          logger.info(TAG, `Report "${def.name}" delivered to ${dispatch.delivered}/${def.recipients.length} recipient(s)`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await finishRun({
        runId,
        status: "failed",
        errorMessage: msg,
        notifyTitle: `Rapport feilet: ${def.name}`,
        notifyLink: "/admin/matrixcore/rapport",
      });
      logger.error(TAG, `Report "${def.name}" failed: ${msg}`);
    }
  }
}
