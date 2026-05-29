// Task #3172 — Varsle admin (e-post + SMS) når en agent-kjøring trenger godkjenning.
// Task #3205 — Kanal-preferanse (e-post / SMS / begge) lagres i system_settings.
//
// Kalles fra `createAgentRun` i agent-runner.ts etter at raden er lagret.
// Varsling er best-effort: feil kaster aldri ut av kalleren.

import { logger } from "../../logger";
import { db } from "../../db";
import { eq, sql } from "drizzle-orm";
import { agentRuns, type AgentType } from "@shared/schema/agent-runs";
import type { AgentOutput } from "./agent-runner";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";

const TAG = "AgentApprovalNotify";

// Skjema for system_settings-nøkkelen AGENT_APPROVAL_NOTIFY
interface ApprovalNotifySettings {
  channels: "email" | "sms" | "both";
  adminPhone?: string;
}

async function loadNotifySettings(): Promise<ApprovalNotifySettings> {
  try {
    const { getSystemSetting } = await import("../../storage/fronts");
    const setting = await getSystemSetting<ApprovalNotifySettings>(
      SYSTEM_SETTING_KEYS.AGENT_APPROVAL_NOTIFY,
    );
    if (setting && (setting.channels === "email" || setting.channels === "sms" || setting.channels === "both")) {
      return setting;
    }
  } catch {
    // fall through til default
  }
  return { channels: "email" };
}

const ADMIN_FALLBACK_EMAIL = "andre@hefnerholdings.com";

function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function agentLabel(agentType: AgentType): string {
  switch (agentType) {
    case "dunning_intelligence":
      return "Innkrevings-intelligens";
    case "cancellation_save":
      return "Kansellerings-redning";
    case "trial_conversion":
      return "Trial-konvertering";
    default:
      return String(agentType);
  }
}

function riskLabel(riskLevel: string): string {
  switch (riskLevel) {
    case "high":
      return "Høy";
    case "medium":
      return "Medium";
    case "low":
      return "Lav";
    default:
      return riskLevel;
  }
}

function buildControlTowerUrl(): string {
  const base = (
    process.env.PUBLIC_BASE_URL ||
    process.env.BASE_URL ||
    "https://betakaroten.plus"
  ).replace(/\/+$/, "");
  return `${base}/admin/nettbutikk/revenue-senter?tab=agenter`;
}

async function sendApprovalEmail(
  runId: string,
  agentType: AgentType,
  output: AgentOutput,
  adminEmail: string,
): Promise<void> {
  const label = agentLabel(agentType);
  const link = buildControlTowerUrl();
  const subject = `[MatrixCORE] Godkjenning påkrevd — ${label}`;
  const html = `<!doctype html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Agent Control Tower · godkjenning</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">En agent-kjøring venter på godkjenning</h1>
    <p style="margin:0 0 16px 0;color:#d6d3d1;line-height:1.5">
      En kjøring av agenten <strong>${escapeHtml(label)}</strong> krever manuell godkjenning før den kan utføres.
    </p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;color:#d6d3d1;font-size:13px">
      <tr>
        <td style="padding:6px 0;color:#a8a29e">Agent</td>
        <td style="padding:6px 0;text-align:right">${escapeHtml(label)}</td>
      </tr>
      <tr>
        <td style="padding:6px 0;color:#a8a29e">Anbefalt handling</td>
        <td style="padding:6px 0;text-align:right">${escapeHtml(output.recommendedAction)}</td>
      </tr>
      <tr>
        <td style="padding:6px 0;color:#a8a29e">Risikonivå</td>
        <td style="padding:6px 0;text-align:right">${escapeHtml(riskLabel(output.riskLevel))}</td>
      </tr>
      <tr>
        <td style="padding:6px 0;color:#a8a29e">Kjørings-ID</td>
        <td style="padding:6px 0;text-align:right;font-family:monospace;font-size:11px">${escapeHtml(runId)}</td>
      </tr>
    </table>
    <p style="margin:16px 0 0 0">
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#D4AF37;color:#0c0a09;font-weight:700;text-decoration:none;padding:10px 20px;border-radius:4px">
        Gå til Control Tower →
      </a>
    </p>
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">
      MatrixCORE · automatisk godkjennings-varsel. Gå til Control Tower-fanen under Revenue Senter for å godkjenne eller avvise.
    </div>
  </div>
</body>
</html>`;

  const { sendGenericEmail } = await import("../../email");
  await sendGenericEmail({
    to: adminEmail,
    subject,
    html,
    type: "agent_approval_required",
    relatedEntityType: "agent_run",
    relatedEntityId: runId,
    metadata: {
      agentType,
      recommendedAction: output.recommendedAction,
      riskLevel: output.riskLevel,
    },
  });
}

async function sendApprovalSms(
  runId: string,
  agentType: AgentType,
  output: AgentOutput,
  adminPhone: string,
): Promise<void> {
  const label = agentLabel(agentType);
  const link = buildControlTowerUrl();
  const body =
    `[MatrixCORE] Godkjenning påkrevd — ${label}. ` +
    `Anbefaling: ${output.recommendedAction}. ` +
    `Gå til Control Tower: ${link}`;

  const { sendGenericSms } = await import("../../sms");
  const result = await sendGenericSms({
    to: adminPhone,
    body,
    type: "agent_approval_required",
    relatedEntityType: "agent_run",
    relatedEntityId: runId,
  });
  if (!result.ok) {
    logger.warn(TAG, "SMS-varsel returnerte feil fra sendGenericSms", {
      runId,
      error: result.error,
    });
  }
}

export async function notifyApprovalRequired(args: {
  runId: string;
  agentType: AgentType;
  output: AgentOutput;
}): Promise<void> {
  const { runId, agentType, output } = args;

  // Idempotens-sjekk: sett notified_at atomisk; hopp over hvis allerede satt
  let claimed = false;
  try {
    const result = await db.execute(sql`
      UPDATE agent_runs
      SET notified_at = NOW(), updated_at = NOW()
      WHERE id = ${runId}
        AND notified_at IS NULL
    `);
    claimed = (result.rowCount ?? 0) > 0;
  } catch (err) {
    // Hvis agent_runs-tabellen ikke har kolonnen ennå (cold start), log og fortsett
    logger.warn(TAG, "Klarte ikke å sjekke/sette notified_at — sender varsel uansett", {
      runId,
      err: err instanceof Error ? err.message : String(err),
    });
    claimed = true;
  }

  if (!claimed) {
    logger.info(TAG, "Godkjennings-varsel allerede sendt for denne kjøringen — hopper over", { runId });
    return;
  }

  const settings = await loadNotifySettings();

  const adminEmail =
    (process.env.ADMIN_EMAIL || "").trim() || ADMIN_FALLBACK_EMAIL;
  // adminPhone: prioriter DB-overryde, fall tilbake til env-var
  const adminPhone =
    (settings.adminPhone || "").trim() ||
    (process.env.ADMIN_PHONE || "").trim();

  const sendEmail = settings.channels === "email" || settings.channels === "both";
  const sendSms = settings.channels === "sms" || settings.channels === "both";

  const tasks: Promise<void>[] = [];

  if (sendEmail) {
    tasks.push(
      sendApprovalEmail(runId, agentType, output, adminEmail).catch((err) => {
        logger.warn(TAG, "E-post-varsel feilet", {
          runId,
          err: err instanceof Error ? err.message : String(err),
        });
      }),
    );
  }

  if (sendSms && adminPhone) {
    tasks.push(
      sendApprovalSms(runId, agentType, output, adminPhone).catch((err) => {
        logger.warn(TAG, "SMS-varsel feilet", {
          runId,
          err: err instanceof Error ? err.message : String(err),
        });
      }),
    );
  } else if (sendSms && !adminPhone) {
    logger.warn(TAG, "SMS-kanal valgt men adminPhone er ikke konfigurert", { runId });
  }

  await Promise.all(tasks);
}
