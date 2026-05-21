// Task #636 — felles run-history-helper for automation-runners.
//
// Hver runner (sms-flows, content-pipelines, report-definitions,
// automation-flows, ai-pulse) kaller startRun() ved kjørestart og
// finishRun() ved enten suksess eller feil. Ved feil opprettes en
// admin-notifikasjon (`automation_failed`) automatisk slik at
// admin-UI viser en rød pille og driften fanges i Varsler.
//
// Honest-status-kontrakt: en automation_runs-rad skal alltid finishes
// (status != 'running') før vi gir kontrollen tilbake til kalleren.

import { db } from "../../db";
import { automationRuns } from "@shared/schema";
import { eq } from "drizzle-orm";
import { createAdminNotification } from "../../notifications";
import { logger } from "../../logger";
import { invalidateModulesHealthCache } from "../matrixcore/modules-health";

export type AutomationRunKind =
  | "sms_flow"
  | "content_pipeline"
  | "report_definition"
  | "automation_flow"
  | "ai_pulse"
  // Task #1976 — Sesong-scheduler for bundles (auto-flip basert på
  // valid_from/valid_to). Én rad pr. tick som faktisk endret status.
  | "bundle_season_flip"
  // Task #2373 — nattlig backfill av snapshot for ordre uten faktisk-margin-rad.
  | "order_economics_backfill"
  // Task #3015 — Lønnsomhets-konsoll: nattlige jobber for profit_facts,
  // AI-insights og alarm-regler.
  | "profit_facts_snapshot"
  | "profit_insights_ai"
  | "profit_alert_rules";

export type AutomationRunStatus = "running" | "completed" | "failed" | "skipped";

export interface StartRunArgs {
  kind: AutomationRunKind;
  referenceId: string;
  frontId?: string | null;
  details?: Record<string, unknown>;
}

export async function startRun(args: StartRunArgs): Promise<string> {
  const [row] = await db
    .insert(automationRuns)
    .values({
      kind: args.kind,
      referenceId: args.referenceId,
      frontId: args.frontId ?? null,
      status: "running",
      details: (args.details ?? {}) as Record<string, unknown>,
    })
    .returning({ id: automationRuns.id });
  return row.id;
}

export interface FinishRunArgs {
  runId: string;
  status: Exclude<AutomationRunStatus, "running">;
  errorMessage?: string | null;
  details?: Record<string, unknown>;
  // Brukes for varselet — fritt-tekst label til admin-UI.
  notifyTitle?: string;
  notifyLink?: string;
  // Task #680 — Når true, hopper finishRun over auto-notifikasjonen
  // ved failed-status. Brukes av automation-flows-runner som har en
  // egen streak-basert varslings-strategi (én alert per N-på-rad-
  // streak istedenfor én per kjøring) og må unngå dobbelt-varsling.
  suppressNotification?: boolean;
}

export async function finishRun(args: FinishRunArgs): Promise<void> {
  const truncatedError = args.errorMessage ? args.errorMessage.slice(0, 500) : null;

  await db
    .update(automationRuns)
    .set({
      status: args.status,
      errorMessage: truncatedError,
      details: (args.details ?? {}) as Record<string, unknown>,
      finishedAt: new Date(),
    })
    .where(eq(automationRuns.id, args.runId));

  // Task #2940 — fersk modul-status så snart en kjøring blir ferdig.
  // `automation_runs` har ingen tenant_id-kolonne, så vi clearer hele
  // cachen via SharedCache (postgres-notify i prod) — det er rimelig
  // billig og repopuleres ved neste GET.
  if (args.status === "completed" || args.status === "failed") {
    try {
      invalidateModulesHealthCache();
    } catch (err) {
      logger.warn("AutomationRun", `modules-health invalidate failed: ${String(err)}`);
    }
  }

  if (args.status === "failed" && !args.suppressNotification) {
    try {
      const title = args.notifyTitle ?? "Automatisering feilet";
      const message = truncatedError ?? "Ukjent feil — se kjøre-historikk for detaljer.";
      await createAdminNotification(
        "automation_failed",
        title,
        message,
        args.notifyLink ?? null,
      );
    } catch (err) {
      logger.warn("AutomationRun", `Notify failed for run ${args.runId}: ${String(err)}`);
    }
  }
}

/**
 * Praktisk wrapper som kjører en async-jobb og automatisk loggfører
 * start/finish. Returnerer payload fra fn — eller kaster videre etter
 * å ha markert runnet som failed.
 */
export async function withRunHistory<T>(
  args: StartRunArgs & { notifyTitle?: string; notifyLink?: string },
  fn: (runId: string) => Promise<T>,
): Promise<T> {
  const runId = await startRun(args);
  try {
    const result = await fn(runId);
    await finishRun({ runId, status: "completed" });
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await finishRun({
      runId,
      status: "failed",
      errorMessage: msg,
      notifyTitle: args.notifyTitle,
      notifyLink: args.notifyLink,
    });
    throw err;
  }
}
