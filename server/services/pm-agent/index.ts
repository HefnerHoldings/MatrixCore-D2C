// Task #2967 — PM-agent orkestrator. Eksporterer:
//   * runAllSignals()        — kjør alle signal-adaptere; logger til automation_runs
//   * runDailySummary()      — bygg + send daglig sammendrag pr tenant
//   * planWeek()             — re-eksporterer planner.runPlanner
//   * seedAgentCapabilities  — re-eksport for server-startup-bootstrap

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { automationRuns } from "@shared/schema";
import { runHelpdeskSignal } from "./signals/helpdesk";
import { runEmailSignal } from "./signals/email";
import { runLowStockSignal } from "./signals/low-stock";
import { runConnectorHealthSignal } from "./signals/connector-health";
import { runMarketingSignal } from "./signals/marketing-signals";
import { runFraudAlertSignal } from "./signals/fraud-alerts";

const TAG = "pm-agent/index";

export { seedAgentCapabilities } from "./bootstrap";
export { runAgentTask } from "./runner";
export { runPlanner } from "./planner";

const SIGNALS: Array<{ slug: string; fn: () => Promise<{ scanned: number; created: number; errors: number }> }> = [
  { slug: "helpdesk", fn: runHelpdeskSignal },
  { slug: "email", fn: runEmailSignal },
  { slug: "low-stock", fn: runLowStockSignal },
  { slug: "connector-health", fn: runConnectorHealthSignal },
  { slug: "marketing-signals", fn: runMarketingSignal },
  { slug: "fraud-alerts", fn: runFraudAlertSignal },
];

export interface AllSignalsResult {
  totalScanned: number;
  totalCreated: number;
  errors: number;
  perAdapter: Record<string, { scanned: number; created: number; errors: number }>;
  durationMs: number;
}

let signalsRunning = false;

export async function runAllSignals(): Promise<AllSignalsResult> {
  if (signalsRunning) {
    logger.info(TAG, "Hopper over: forrige kjøring ikke ferdig");
    return { totalScanned: 0, totalCreated: 0, errors: 0, perAdapter: {}, durationMs: 0 };
  }
  signalsRunning = true;
  const startedAt = Date.now();
  const result: AllSignalsResult = { totalScanned: 0, totalCreated: 0, errors: 0, perAdapter: {}, durationMs: 0 };

  for (const s of SIGNALS) {
    const [runRow] = await db
      .insert(automationRuns)
      .values({ kind: `pm_signal_${s.slug}`, referenceId: "system", status: "running" })
      .returning();
    try {
      const r = await s.fn();
      result.perAdapter[s.slug] = r;
      result.totalScanned += r.scanned;
      result.totalCreated += r.created;
      result.errors += r.errors;
      await db
        .update(automationRuns)
        .set({ status: "completed", finishedAt: new Date(), details: r as unknown as Record<string, unknown> })
        .where(sql`id = ${runRow.id}`);
    } catch (e) {
      result.errors++;
      await db
        .update(automationRuns)
        .set({ status: "failed", finishedAt: new Date(), errorMessage: String(e).slice(0, 500) })
        .where(sql`id = ${runRow.id}`);
      logger.warn(TAG, `Signal ${s.slug} feilet: ${String(e)}`);
    }
  }

  result.durationMs = Date.now() - startedAt;
  signalsRunning = false;
  return result;
}

export interface DailySummaryResult {
  tenantsSummarized: number;
  emailsSent: number;
  orbPulsesEmitted: number;
}

export async function runDailySummary(): Promise<DailySummaryResult> {
  const out: DailySummaryResult = { tenantsSummarized: 0, emailsSent: 0, orbPulsesEmitted: 0 };
  try {
    // Hent aggregert pr tenant: hvor mange tasks ble laget av PM-agenten
    // siste 24t + hvor mange agent-runs ble kjørt + total kost.
    const rows = (
      await db.execute(sql`
        SELECT
          t.tenant_id,
          COUNT(*) FILTER (WHERE t.created_at > NOW() - INTERVAL '24 hours' AND t.source_kind <> 'manual')::int AS new_inbox,
          (
            SELECT COUNT(*)::int FROM task_agent_runs r
            JOIN tasks tt ON tt.id = r.task_id
            WHERE tt.tenant_id = t.tenant_id AND r.created_at > NOW() - INTERVAL '24 hours'
          ) AS runs_24h,
          (
            SELECT COALESCE(SUM(r.cost_ore), 0)::int FROM task_agent_runs r
            JOIN tasks tt ON tt.id = r.task_id
            WHERE tt.tenant_id = t.tenant_id AND r.created_at > NOW() - INTERVAL '24 hours'
          ) AS cost_ore_24h
        FROM tasks t
        WHERE t.created_at > NOW() - INTERVAL '7 days'
        GROUP BY t.tenant_id
      `)
    ).rows as Array<{ tenant_id: string; new_inbox: number; runs_24h: number; cost_ore_24h: number }>;

    for (const row of rows) {
      out.tenantsSummarized++;
      // Hent prosjekt-eier-e-poster for dette tenantet (best effort).
      try {
        const ownerRows = (
          await db.execute(sql`
            SELECT DISTINCT u.email
            FROM projects p
            JOIN users u ON u.id = p.owner_user_id
            WHERE p.tenant_id = ${row.tenant_id} AND p.archived_at IS NULL
              AND u.email IS NOT NULL
            LIMIT 20
          `)
        ).rows as Array<{ email: string }>;
        const emails = ownerRows.map((r) => r.email).filter(Boolean);
        if (emails.length > 0) {
          try {
            const { getResendClient } = await import("../../email");
            const resend = await getResendClient();
            if (resend) {
              await resend.emails.send({
                from: process.env.RESEND_FROM_EMAIL ?? "noreply@hefnerholdings.com",
                to: emails,
                subject: `PM-agent — sammendrag siste døgn`,
                html: `
                  <h2>PM-agent: oppsummering</h2>
                  <ul>
                    <li>Nye innboks-oppgaver: <strong>${row.new_inbox}</strong></li>
                    <li>Agent-kjøringer: <strong>${row.runs_24h}</strong></li>
                    <li>AI-kost (øre): <strong>${row.cost_ore_24h}</strong></li>
                  </ul>
                  <p>Se detaljer i admin under «Prosjekter → Innboks».</p>
                `,
                text: `PM-agent siste døgn: ${row.new_inbox} nye innboks-oppgaver, ${row.runs_24h} agent-kjøringer, ${row.cost_ore_24h} øre kost.`,
              });
              out.emailsSent++;
            }
          } catch (e) {
            logger.info(TAG, `Mail-utsending hoppet over: ${String(e).slice(0, 200)}`);
          }
        }
      } catch (e) {
        logger.info(TAG, `Eier-lookup feilet for ${row.tenant_id}: ${String(e).slice(0, 200)}`);
      }

      // Orb-puls.
      try {
        const { createOrbNotification } = await import("../../orb-memory");
        await createOrbNotification(
          "pm-agent",
          "PM-agent: daglig sammendrag",
          `${row.new_inbox} nye, ${row.runs_24h} kjøringer, ${row.cost_ore_24h} øre.`,
          "info",
          { tenantId: row.tenant_id, ...row },
        );
        out.orbPulsesEmitted++;
      } catch (e) {
        logger.info(TAG, `Orb-puls feilet: ${String(e).slice(0, 200)}`);
      }
    }
  } catch (e) {
    logger.warn(TAG, `Daily-summary feilet: ${String(e)}`);
  }
  return out;
}
