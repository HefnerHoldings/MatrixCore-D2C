// Task #2980 (DB T-E) — Nattlig prune-jobb for `referral_tracking_events`.
//
// Den raskest-voksende tracking-tabellen i MatrixCORE (én rad pr.
// referral-link-klikk/-deling). Default 90 dager retention.
// Konfigurerbar via system_settings (`referral_tracking_events_retention`)
// eller env `REFERRAL_TRACKING_EVENTS_RETENTION_DAYS` (range 30–730).
// Loggføres i `automation_runs` (kind=`referral_tracking_events_prune`).
//
// Batched via `batchedRetentionDelete` (10k rader pr. iterasjon, 50 ms
// sleep) for å unngå lang-låsende DELETE.

import { z } from "zod";
import { sql, and, desc, eq } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { recordRunError, recordRunSuccess } from "./run-status";
import { batchedRetentionDelete } from "../services/db-partition-helper";
import { ensureReferralTrackingEventsTable } from "../services/referral-tracking-events-ensure";

const TAG = "ReferralTrackingEventsPrune";
const RUN_NAME = "referral_tracking_events_prune";
const RUN_KIND = "referral_tracking_events_prune";
const RUN_REFERENCE = "global";

export const REFERRAL_TRACKING_EVENTS_RETENTION_DEFAULT_DAYS = 90;
export const REFERRAL_TRACKING_EVENTS_RETENTION_MIN_DAYS = 30;
export const REFERRAL_TRACKING_EVENTS_RETENTION_MAX_DAYS = 730;

export const referralTrackingEventsRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(REFERRAL_TRACKING_EVENTS_RETENTION_MIN_DAYS)
    .max(REFERRAL_TRACKING_EVENTS_RETENTION_MAX_DAYS)
    .default(REFERRAL_TRACKING_EVENTS_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type ReferralTrackingEventsRetentionSettings = z.infer<
  typeof referralTrackingEventsRetentionSchema
>;

function envRetentionOverride(): number | null {
  const raw = process.env.REFERRAL_TRACKING_EVENTS_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < REFERRAL_TRACKING_EVENTS_RETENTION_MIN_DAYS) return REFERRAL_TRACKING_EVENTS_RETENTION_MIN_DAYS;
  if (parsed > REFERRAL_TRACKING_EVENTS_RETENTION_MAX_DAYS) return REFERRAL_TRACKING_EVENTS_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getReferralTrackingEventsRetentionSettings(): Promise<ReferralTrackingEventsRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.REFERRAL_TRACKING_EVENTS_RETENTION,
    );
    if (raw) {
      const parsed = referralTrackingEventsRetentionSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention", { error: String(err) });
  }
  const envOverride = envRetentionOverride();
  return { retentionDays: envOverride ?? REFERRAL_TRACKING_EVENTS_RETENTION_DEFAULT_DAYS };
}

export interface ReferralTrackingEventsPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deleted: number;
  iterations: number;
  hitMaxIterations: boolean;
  reason?: string;
}

export async function processReferralTrackingEventsPrune(
  opts: { now?: Date } = {},
): Promise<ReferralTrackingEventsPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getReferralTrackingEventsRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();

  try {
    await ensureReferralTrackingEventsTable();
    const res = await batchedRetentionDelete({
      table: "referral_tracking_events",
      cutoff,
      batchSize: 10_000,
      sleepMsBetween: 50,
    });
    const summary = `Slettet ${res.totalDeleted} referral_tracking_events-rader eldre enn ${cutoffAt} (${res.iterations} iterasjoner, retention=${retentionDays}d).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: {
        retentionDays,
        cutoffAt,
        deleted: res.totalDeleted,
        iterations: res.iterations,
        hitMaxIterations: res.hitMaxIterations,
      },
    });
    if (res.totalDeleted > 0) logger.info(TAG, summary);
    return {
      status: "completed",
      retentionDays,
      cutoffAt,
      deleted: res.totalDeleted,
      iterations: res.iterations,
      hitMaxIterations: res.hitMaxIterations,
    };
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

export interface ReferralTrackingEventsPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deleted: number | null;
}

export async function getReferralTrackingEventsPruneLastRun(): Promise<ReferralTrackingEventsPruneLastRun | null> {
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
      status: row.status as ReferralTrackingEventsPruneLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      retentionDays: typeof d.retentionDays === "number" ? d.retentionDays : null,
      cutoffAt: typeof d.cutoffAt === "string" ? d.cutoffAt : null,
      deleted: typeof d.deleted === "number" ? d.deleted : null,
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}
