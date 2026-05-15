// Task #2361 — Prune-jobb for `cdp_model_accuracy_history`.
//
// Tabellen får én rad pr. (tenant, modell) hver gang nattlig
// `processCdpModelTraining` kjører drift-evaluering. Over tid blir
// dette tusenvis av rader, og uten retention vokser den ubegrenset.
// UI-en viser bare en kortere historikk, så eldre rader er ren
// arkiv-data og kan trygt prunes.
//
// Jobben kjøres nattlig fra `runDailyTasks` i `server/scheduler/index.ts`
// og sletter rader eldre enn N dager (default 365). Retention er
// konfigurerbar via `system_settings.cdp_accuracy_history_retention`,
// med env-fallback `CDP_ACCURACY_HISTORY_RETENTION_DAYS`. Hver
// kjøring loggføres i `automation_runs`
// (kind=`cdp_accuracy_history_prune`).

import { z } from "zod";
import { lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { cdpModelAccuracyHistory } from "@shared/schema/cdp";
import { recordRunError, recordRunSuccess } from "./run-status";
import { ensureCdpTables } from "../services/cdp/ensure-tables";

const TAG = "CdpAccuracyHistoryPrune";
const RUN_NAME = "cdp_accuracy_history_prune";
const RUN_KIND = "cdp_accuracy_history_prune";
const RUN_REFERENCE = "global";

export const CDP_ACCURACY_HISTORY_RETENTION_DEFAULT_DAYS = 365;
export const CDP_ACCURACY_HISTORY_RETENTION_MIN_DAYS = 30;
export const CDP_ACCURACY_HISTORY_RETENTION_MAX_DAYS = 730;

export const cdpAccuracyHistoryRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(CDP_ACCURACY_HISTORY_RETENTION_MIN_DAYS)
    .max(CDP_ACCURACY_HISTORY_RETENTION_MAX_DAYS)
    .default(CDP_ACCURACY_HISTORY_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type CdpAccuracyHistoryRetentionSettings = z.infer<
  typeof cdpAccuracyHistoryRetentionSchema
>;

function envRetentionOverride(): number | null {
  const raw = process.env.CDP_ACCURACY_HISTORY_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < CDP_ACCURACY_HISTORY_RETENTION_MIN_DAYS) {
    return CDP_ACCURACY_HISTORY_RETENTION_MIN_DAYS;
  }
  if (parsed > CDP_ACCURACY_HISTORY_RETENTION_MAX_DAYS) {
    return CDP_ACCURACY_HISTORY_RETENTION_MAX_DAYS;
  }
  return parsed;
}

export async function getCdpAccuracyHistoryRetentionSettings(): Promise<CdpAccuracyHistoryRetentionSettings> {
  const raw = await storage.getSystemSetting<unknown>(
    SYSTEM_SETTING_KEYS.CDP_ACCURACY_HISTORY_RETENTION,
  );
  if (raw) {
    const parsed = cdpAccuracyHistoryRetentionSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
      issues: parsed.error.flatten(),
    });
  }
  const envOverride = envRetentionOverride();
  return {
    retentionDays:
      envOverride ?? CDP_ACCURACY_HISTORY_RETENTION_DEFAULT_DAYS,
  };
}

export interface CdpAccuracyHistoryPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deleted: number;
  reason?: string;
}

function cutoffDate(now: Date, retentionDays: number): Date {
  const d = new Date(now.getTime());
  d.setUTCDate(d.getUTCDate() - retentionDays);
  return d;
}

export async function processCdpAccuracyHistoryPrune(
  opts: { now?: Date } = {},
): Promise<CdpAccuracyHistoryPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getCdpAccuracyHistoryRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = cutoffDate(now, retentionDays);
  const cutoffAt = cutoff.toISOString();

  try {
    await ensureCdpTables();
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(cdpModelAccuracyHistory)
      .where(lt(cdpModelAccuracyHistory.evaluatedAt, cutoff))
      .returning({ id: cdpModelAccuracyHistory.id });
    const deleted = deletedRows.length;

    const summary = `Slettet ${deleted} CDP-treffsikkerhet-rader eldre enn ${cutoffAt} (retention=${retentionDays} dager).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: { retentionDays, cutoffAt, deleted },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return { status: "completed", retentionDays, cutoffAt, deleted };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Prune feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { retentionDays, cutoffAt },
    });
    return {
      status: "failed",
      retentionDays,
      cutoffAt,
      deleted: 0,
      reason: msg,
    };
  }
}

async function persistRunRow(row: {
  status: "completed" | "failed";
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
    logger.warn(TAG, "Kunne ikke lagre automation_runs-rad", {
      error: String(err),
    });
  }
}
