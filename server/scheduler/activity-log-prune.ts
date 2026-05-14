// Task #2280 — Prune-jobb for `audit_logs` (samlet aktivitetslogg).
//
// Default retention er 365 dager. Konfigurerbar via system_settings
// (`activity_log_retention`) eller env `ACTIVITY_LOG_RETENTION_DAYS`
// (range 30-1825). Hver kjøring loggføres i `automation_runs`
// (kind=`activity_log_prune`).

import { z } from "zod";
import { sql, and, desc, eq, lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { auditLogs } from "@shared/schema";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "ActivityLogPrune";
const RUN_NAME = "activity_log_prune";
const RUN_KIND = "activity_log_prune";
const RUN_REFERENCE = "global";

export const ACTIVITY_LOG_RETENTION_DEFAULT_DAYS = 365;
export const ACTIVITY_LOG_RETENTION_MIN_DAYS = 30;
export const ACTIVITY_LOG_RETENTION_MAX_DAYS = 1825;

export const activityLogRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(ACTIVITY_LOG_RETENTION_MIN_DAYS)
    .max(ACTIVITY_LOG_RETENTION_MAX_DAYS)
    .default(ACTIVITY_LOG_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type ActivityLogRetentionSettings = z.infer<typeof activityLogRetentionSchema>;

function envRetentionOverride(): number | null {
  const raw = process.env.ACTIVITY_LOG_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < ACTIVITY_LOG_RETENTION_MIN_DAYS) return ACTIVITY_LOG_RETENTION_MIN_DAYS;
  if (parsed > ACTIVITY_LOG_RETENTION_MAX_DAYS) return ACTIVITY_LOG_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getActivityLogRetentionSettings(): Promise<ActivityLogRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.ACTIVITY_LOG_RETENTION);
    if (raw) {
      const parsed = activityLogRetentionSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention fra system_settings", { error: String(err) });
  }
  const envOverride = envRetentionOverride();
  return { retentionDays: envOverride ?? ACTIVITY_LOG_RETENTION_DEFAULT_DAYS };
}

export async function updateActivityLogRetentionSettings(
  patch: { retentionDays: number },
  updatedBy: string | null = null,
): Promise<ActivityLogRetentionSettings> {
  const next: ActivityLogRetentionSettings = {
    retentionDays: patch.retentionDays,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.ACTIVITY_LOG_RETENTION, next);
  return next;
}

export interface ActivityLogPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deleted: number;
  reason?: string;
}

export async function processActivityLogPrune(
  opts: { now?: Date } = {},
): Promise<ActivityLogPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getActivityLogRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();

  try {
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(auditLogs)
      .where(lt(auditLogs.createdAt, cutoff))
      .returning({ id: auditLogs.id });
    const deleted = deletedRows.length;
    const summary = `Slettet ${deleted} audit-rader eldre enn ${cutoffAt} (retention=${retentionDays} dager).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({ status: "completed", details: { retentionDays, cutoffAt, deleted } });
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
    return { status: "failed", retentionDays, cutoffAt, deleted: 0, reason: msg };
  }
}

async function persistRunRow(row: {
  status: "completed" | "failed";
  errorMessage?: string | null;
  details: Record<string, unknown>;
}): Promise<void> {
  try {
    const { db } = await import("../db");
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
