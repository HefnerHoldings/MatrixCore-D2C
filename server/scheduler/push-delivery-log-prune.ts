// Task #3120 — Nattlig prune-jobb for `push_delivery_log` (Task #3107).
// Task #3123 — Behold mislykkede leveringer lenger enn vellykkede.
//
// `push_delivery_log` får én rad pr. forsøkt push-device pr. send. På en
// aktiv tenant med store kampanjer vokser tabellen raskt til millioner
// av rader. Default 30 dagers retention for `ok`/`skipped`, 90 dager for
// `failed` (mer verdifullt for feilsøking — FCM 404, APNS
// BadDeviceToken, web-push 410 Gone osv.). Konfigurerbar via
// system_settings (`push_delivery_log_retention`) eller env
// `PUSH_DELIVERY_LOG_RETENTION_DAYS` / `PUSH_DELIVERY_LOG_FAILED_RETENTION_DAYS`
// (range 7–365). Failed-retention klampes opp til minst ok-retention.
// Loggføres i `automation_runs` (kind=`push_delivery_log_prune`).
//
// Batched via `batchedRetentionDelete` (10k rader pr. iterasjon, 50 ms
// sleep) for å unngå lang-låsende DELETE — samme mønster som
// `processSystemEventsPrune` og `processReferralTrackingEventsPrune`.
// To pass: ett for `status <> 'failed'` (kort retention) og ett for
// `status = 'failed'` (lang retention).

import { z } from "zod";
import { sql, and, desc, eq } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { recordRunError, recordRunSuccess } from "./run-status";
import { batchedRetentionDelete } from "../services/db-partition-helper";

const TAG = "PushDeliveryLogPrune";
const RUN_NAME = "push_delivery_log_prune";
const RUN_KIND = "push_delivery_log_prune";
const RUN_REFERENCE = "global";

export const PUSH_DELIVERY_LOG_RETENTION_DEFAULT_DAYS = 30;
export const PUSH_DELIVERY_LOG_FAILED_RETENTION_DEFAULT_DAYS = 90;
export const PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS = 7;
export const PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS = 365;

export const pushDeliveryLogRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS)
    .max(PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS)
    .default(PUSH_DELIVERY_LOG_RETENTION_DEFAULT_DAYS),
  // Task #3123 — Egen, typisk lengre retention for `status='failed'`-rader.
  // Klampes opp til minst `retentionDays` ved bruk (failed bør aldri
  // slettes før vellykkede med samme alder).
  failedRetentionDays: z
    .number()
    .int()
    .min(PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS)
    .max(PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS)
    .default(PUSH_DELIVERY_LOG_FAILED_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type PushDeliveryLogRetentionSettings = z.infer<
  typeof pushDeliveryLogRetentionSchema
>;

function clampDays(value: number): number {
  if (value < PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS) return PUSH_DELIVERY_LOG_RETENTION_MIN_DAYS;
  if (value > PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS) return PUSH_DELIVERY_LOG_RETENTION_MAX_DAYS;
  return value;
}

function envOverride(envName: string): number | null {
  const raw = process.env[envName];
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  return clampDays(parsed);
}

export async function getPushDeliveryLogRetentionSettings(): Promise<PushDeliveryLogRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.PUSH_DELIVERY_LOG_RETENTION,
    );
    if (raw) {
      const parsed = pushDeliveryLogRetentionSchema.safeParse(raw);
      if (parsed.success) {
        const failed = Math.max(parsed.data.failedRetentionDays, parsed.data.retentionDays);
        return { ...parsed.data, failedRetentionDays: failed };
      }
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention", { error: String(err) });
  }
  const retentionDays = envOverride("PUSH_DELIVERY_LOG_RETENTION_DAYS") ?? PUSH_DELIVERY_LOG_RETENTION_DEFAULT_DAYS;
  const failedEnv = envOverride("PUSH_DELIVERY_LOG_FAILED_RETENTION_DAYS") ?? PUSH_DELIVERY_LOG_FAILED_RETENTION_DEFAULT_DAYS;
  const failedRetentionDays = Math.max(failedEnv, retentionDays);
  return { retentionDays, failedRetentionDays };
}

export interface PushDeliveryLogPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  failedRetentionDays: number;
  cutoffAt: string;
  failedCutoffAt: string;
  deleted: number;
  deletedOk: number;
  deletedFailed: number;
  iterations: number;
  hitMaxIterations: boolean;
  reason?: string;
}

export async function processPushDeliveryLogPrune(
  opts: { now?: Date } = {},
): Promise<PushDeliveryLogPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getPushDeliveryLogRetentionSettings();
  const retentionDays = settings.retentionDays;
  const failedRetentionDays = Math.max(settings.failedRetentionDays, retentionDays);
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const failedCutoff = new Date(now.getTime() - failedRetentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();
  const failedCutoffAt = failedCutoff.toISOString();

  try {
    // Pass 1 — kort retention for ikke-failed (`ok`, `skipped`).
    const okRes = await batchedRetentionDelete({
      table: "push_delivery_log",
      cutoff,
      batchSize: 10_000,
      sleepMsBetween: 50,
      extraWhereSql: "status <> 'failed'",
    });
    // Pass 2 — lengre retention for `failed`-rader.
    const failedRes = await batchedRetentionDelete({
      table: "push_delivery_log",
      cutoff: failedCutoff,
      batchSize: 10_000,
      sleepMsBetween: 50,
      extraWhereSql: "status = 'failed'",
    });
    const deleted = okRes.totalDeleted + failedRes.totalDeleted;
    const iterations = okRes.iterations + failedRes.iterations;
    const hitMaxIterations = okRes.hitMaxIterations || failedRes.hitMaxIterations;
    const summary = `Slettet ${deleted} push_delivery_log-rader (${okRes.totalDeleted} ok/skipped < ${cutoffAt} [${retentionDays}d], ${failedRes.totalDeleted} failed < ${failedCutoffAt} [${failedRetentionDays}d], ${iterations} iterasjoner).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: {
        retentionDays,
        failedRetentionDays,
        cutoffAt,
        failedCutoffAt,
        deleted,
        deletedOk: okRes.totalDeleted,
        deletedFailed: failedRes.totalDeleted,
        iterations,
        hitMaxIterations,
      },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return {
      status: "completed",
      retentionDays,
      failedRetentionDays,
      cutoffAt,
      failedCutoffAt,
      deleted,
      deletedOk: okRes.totalDeleted,
      deletedFailed: failedRes.totalDeleted,
      iterations,
      hitMaxIterations,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Prune feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { retentionDays, failedRetentionDays, cutoffAt, failedCutoffAt },
    });
    return {
      status: "failed",
      retentionDays,
      failedRetentionDays,
      cutoffAt,
      failedCutoffAt,
      deleted: 0,
      deletedOk: 0,
      deletedFailed: 0,
      iterations: 0,
      hitMaxIterations: false,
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

export interface PushDeliveryLogPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  failedRetentionDays: number | null;
  cutoffAt: string | null;
  failedCutoffAt: string | null;
  deleted: number | null;
  deletedOk: number | null;
  deletedFailed: number | null;
}

export async function getPushDeliveryLogPruneLastRun(): Promise<PushDeliveryLogPruneLastRun | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const [row] = await db
      .select()
      .from(automationRuns)
      .where(and(eq(automationRuns.kind, RUN_KIND), eq(automationRuns.referenceId, RUN_REFERENCE)))
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    if (!row) return null;
    const d = (row.details ?? {}) as Record<string, unknown>;
    return {
      startedAt: row.startedAt instanceof Date ? row.startedAt.toISOString() : (row.startedAt ? String(row.startedAt) : null),
      finishedAt: row.finishedAt instanceof Date ? row.finishedAt.toISOString() : (row.finishedAt ? String(row.finishedAt) : null),
      status: row.status as PushDeliveryLogPruneLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      retentionDays: typeof d.retentionDays === "number" ? d.retentionDays : null,
      failedRetentionDays: typeof d.failedRetentionDays === "number" ? d.failedRetentionDays : null,
      cutoffAt: typeof d.cutoffAt === "string" ? d.cutoffAt : null,
      failedCutoffAt: typeof d.failedCutoffAt === "string" ? d.failedCutoffAt : null,
      deleted: typeof d.deleted === "number" ? d.deleted : null,
      deletedOk: typeof d.deletedOk === "number" ? d.deletedOk : null,
      deletedFailed: typeof d.deletedFailed === "number" ? d.deletedFailed : null,
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}
