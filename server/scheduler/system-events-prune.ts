// Task #2980 (DB T-E) — Nattlig prune-jobb for `system_events`.
//
// `system_events` brukes som catch-all event-logg for drifts-/AI-/SEO-
// jobber. Uten retention vokser den ubegrenset og gjør
// admin-dashbordet (live drift-feed) tregt. Default 30 dager.
// Konfigurerbar via system_settings (`system_events_retention`) eller
// env `SYSTEM_EVENTS_RETENTION_DAYS` (range 7–365). Hver kjøring
// loggføres i `automation_runs` (kind=`system_events_prune`).
//
// Implementasjonen bruker `batchedRetentionDelete` (10k rader pr.
// iterasjon, 50 ms sleep mellom) for å unngå lang-låsende DELETE.

import { z } from "zod";
import { sql, and, desc, eq } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { recordRunError, recordRunSuccess } from "./run-status";
import { batchedRetentionDelete } from "../services/db-partition-helper";

const TAG = "SystemEventsPrune";
const RUN_NAME = "system_events_prune";
const RUN_KIND = "system_events_prune";
const RUN_REFERENCE = "global";

export const SYSTEM_EVENTS_RETENTION_DEFAULT_DAYS = 30;
export const SYSTEM_EVENTS_RETENTION_MIN_DAYS = 7;
export const SYSTEM_EVENTS_RETENTION_MAX_DAYS = 365;

export const systemEventsRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(SYSTEM_EVENTS_RETENTION_MIN_DAYS)
    .max(SYSTEM_EVENTS_RETENTION_MAX_DAYS)
    .default(SYSTEM_EVENTS_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type SystemEventsRetentionSettings = z.infer<typeof systemEventsRetentionSchema>;

function envRetentionOverride(): number | null {
  const raw = process.env.SYSTEM_EVENTS_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < SYSTEM_EVENTS_RETENTION_MIN_DAYS) return SYSTEM_EVENTS_RETENTION_MIN_DAYS;
  if (parsed > SYSTEM_EVENTS_RETENTION_MAX_DAYS) return SYSTEM_EVENTS_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getSystemEventsRetentionSettings(): Promise<SystemEventsRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.SYSTEM_EVENTS_RETENTION);
    if (raw) {
      const parsed = systemEventsRetentionSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention", { error: String(err) });
  }
  const envOverride = envRetentionOverride();
  return { retentionDays: envOverride ?? SYSTEM_EVENTS_RETENTION_DEFAULT_DAYS };
}

export interface SystemEventsPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deleted: number;
  iterations: number;
  hitMaxIterations: boolean;
  reason?: string;
}

export async function processSystemEventsPrune(
  opts: { now?: Date } = {},
): Promise<SystemEventsPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getSystemEventsRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();

  try {
    const res = await batchedRetentionDelete({
      table: "system_events",
      cutoff,
      batchSize: 10_000,
      sleepMsBetween: 50,
    });
    const summary = `Slettet ${res.totalDeleted} system_events-rader eldre enn ${cutoffAt} (${res.iterations} iterasjoner, retention=${retentionDays}d).`;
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

export interface SystemEventsPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deleted: number | null;
}

export async function getSystemEventsPruneLastRun(): Promise<SystemEventsPruneLastRun | null> {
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
      status: row.status as SystemEventsPruneLastRun["status"],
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
