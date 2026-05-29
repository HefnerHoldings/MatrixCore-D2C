// Task #3032 — Prune-jobb for `cdp_customer_activation_log`.
//
// Tabellen får én rad pr. event pr. destinasjon fra activation-relay.
// På travle tenants kan dette bli millioner av rader per måned og
// bremse spørringer i kundeprofilen uten en nattlig prune.
//
// Jobben kjøres nattlig fra `runDailyTasks` i `server/scheduler/index.ts`
// og sletter rader eldre enn N dager (default 90). Retention er
// konfigurerbar via `system_settings.cdp_customer_activation_log_retention`,
// med env-fallback `CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DAYS`.
// Hver kjøring loggføres i `automation_runs`
// (kind=`cdp_customer_activation_log_prune`).

import { z } from "zod";
import { lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { cdpCustomerActivationLog } from "@shared/schema/cdp-activation";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "CdpCustomerActivationLogPrune";
const RUN_NAME = "cdp_customer_activation_log_prune";
const RUN_KIND = "cdp_customer_activation_log_prune";
const RUN_REFERENCE = "global";

export const CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DEFAULT_DAYS = 90;
export const CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MIN_DAYS = 30;
export const CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MAX_DAYS = 730;

export const cdpCustomerActivationLogRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MIN_DAYS)
    .max(CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MAX_DAYS)
    .default(CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type CdpCustomerActivationLogRetentionSettings = z.infer<
  typeof cdpCustomerActivationLogRetentionSchema
>;

function envRetentionOverride(): number | null {
  const raw = process.env.CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MIN_DAYS) {
    return CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MIN_DAYS;
  }
  if (parsed > CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MAX_DAYS) {
    return CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_MAX_DAYS;
  }
  return parsed;
}

export async function getCdpCustomerActivationLogRetentionSettings(): Promise<CdpCustomerActivationLogRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.CDP_CUSTOMER_ACTIVATION_LOG_RETENTION,
    );
    if (raw) {
      const parsed = cdpCustomerActivationLogRetentionSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
        issues: parsed.error.flatten(),
      });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention fra system_settings", {
      error: String(err),
    });
  }
  const envOverride = envRetentionOverride();
  return {
    retentionDays:
      envOverride ?? CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DEFAULT_DAYS,
  };
}

export interface CdpCustomerActivationLogPruneResult {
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

export async function processCdpCustomerActivationLogPrune(
  opts: { now?: Date } = {},
): Promise<CdpCustomerActivationLogPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getCdpCustomerActivationLogRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = cutoffDate(now, retentionDays);
  const cutoffAt = cutoff.toISOString();

  try {
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(cdpCustomerActivationLog)
      .where(lt(cdpCustomerActivationLog.occurredAt, cutoff))
      .returning({ id: cdpCustomerActivationLog.id });
    const deleted = deletedRows.length;

    const summary = `Slettet ${deleted} CDP-aktiverings-logg-rader eldre enn ${cutoffAt} (retention=${retentionDays} dager).`;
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
