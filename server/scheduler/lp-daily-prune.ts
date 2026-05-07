// Task #1541 — Prune-jobb for `campaign_page_segment_views_daily`.
//
// Tabellen får én rad pr (page_id, segment, day) fra `/api/lp/:slug` slik
// at LandingsBygger kan tegne en sparkline pr segment for siste 30 dager.
// For en aktiv side med trafikk fra alle tre segmenter blir det ~1095
// rader pr år; med mange varianter vokser dette merkbart. UI-en viser
// kun 30 dager, så eldre rader er bare arkiv-data.
//
// Denne jobben kjøres nattlig fra `runDailyTasks` i
// `server/scheduler/index.ts` og sletter rader eldre enn N dager
// (default 365). Operasjonen er idempotent — å kjøre den flere ganger
// pr dag sletter bare rader som matcher cutoff'en, og hver kjøring
// loggføres i `automation_runs` (kind='lp_daily_prune').

import { z } from "zod";
import { and, desc, eq, lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { campaignPageSegmentViewsDaily } from "@shared/schema/marketing";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "LpDailyPrune";
const RUN_NAME = "lp_daily_prune";
const RUN_KIND = "lp_daily_prune";
const RUN_REFERENCE = "global";

export const LP_DAILY_RETENTION_DEFAULT_DAYS = 365;
export const LP_DAILY_RETENTION_MIN_DAYS = 30; // UI viser 30 dager — aldri prune nyere enn det
export const LP_DAILY_RETENTION_MAX_DAYS = 3650;

export const lpDailyRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(LP_DAILY_RETENTION_MIN_DAYS)
    .max(LP_DAILY_RETENTION_MAX_DAYS)
    .default(LP_DAILY_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type LpDailyRetentionSettings = z.infer<typeof lpDailyRetentionSchema>;

// Task #1592 — Input-skjema for PUT-endepunktet. Drift setter aldri
// `updatedAt`/`updatedBy` direkte; serveren stempler dem.
export const lpDailyRetentionInputSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(LP_DAILY_RETENTION_MIN_DAYS)
    .max(LP_DAILY_RETENTION_MAX_DAYS),
});
export type LpDailyRetentionInput = z.infer<typeof lpDailyRetentionInputSchema>;

export async function getLpDailyRetentionSettings(): Promise<LpDailyRetentionSettings> {
  const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.LP_DAILY_RETENTION);
  if (!raw) return { retentionDays: LP_DAILY_RETENTION_DEFAULT_DAYS };
  const parsed = lpDailyRetentionSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
      issues: parsed.error.flatten(),
    });
    return { retentionDays: LP_DAILY_RETENTION_DEFAULT_DAYS };
  }
  return parsed.data;
}

// Task #1592 — Lagre ny retention-verdi fra admin-UI. `updatedBy` er
// e-post / id på superadmin som endret verdien (eller null hvis ukjent).
export async function updateLpDailyRetentionSettings(
  patch: LpDailyRetentionInput,
  updatedBy: string | null = null,
): Promise<LpDailyRetentionSettings> {
  const next: LpDailyRetentionSettings = {
    retentionDays: patch.retentionDays,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.LP_DAILY_RETENTION, next);
  return next;
}

export interface LpDailyPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffDay: string;
  deleted: number;
  reason?: string;
}

function cutoffDayString(now: Date, retentionDays: number): string {
  const d = new Date(now.getTime());
  d.setUTCDate(d.getUTCDate() - retentionDays);
  return d.toISOString().split("T")[0];
}

export async function processLpDailyPrune(opts: { now?: Date } = {}): Promise<LpDailyPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getLpDailyRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoffDay = cutoffDayString(now, retentionDays);

  try {
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(campaignPageSegmentViewsDaily)
      .where(lt(campaignPageSegmentViewsDaily.day, cutoffDay))
      .returning({ pageId: campaignPageSegmentViewsDaily.pageId });
    const deleted = deletedRows.length;

    const summary = `Slettet ${deleted} dag-rader eldre enn ${cutoffDay} (retention=${retentionDays} dager).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: { retentionDays, cutoffDay, deleted },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return { status: "completed", retentionDays, cutoffDay, deleted };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "Prune feilet", { error: msg });
    recordRunError(RUN_NAME, msg);
    await persistRunRow({
      status: "failed",
      errorMessage: msg,
      details: { retentionDays, cutoffDay },
    });
    return { status: "failed", retentionDays, cutoffDay, deleted: 0, reason: msg };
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
    logger.warn(TAG, "Kunne ikke lagre automation_runs-rad", { error: String(err) });
  }
}

// ---------------------------------------------------------------------
// Task #1592 — Last-run-status til admin-UI.
// Henter siste rad fra `automation_runs` (kind='lp_daily_prune') og
// pakker den ut til en flat record klienten kan rendre uten å vite
// noe om JSONB-strukturen.
// ---------------------------------------------------------------------
export interface LpDailyPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffDay: string | null;
  deleted: number | null;
}

// Task #1616 — Drift trenger å vite om jobben har sluttet å kjøre selv
// om siste loggførte forsøk ikke nødvendigvis er en `failed`. Vi anser
// jobben som "stale" når siste vellykkede kjøring (status='completed')
// er eldre enn 26 timer (litt slack på den nattlige scheduleren slik at
// en normal driftsforsinkelse ikke trigger varselet).
export const LP_DAILY_PRUNE_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

export async function getLpDailyPruneLastSuccessAt(): Promise<string | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const [row] = await db.select({ finishedAt: automationRuns.finishedAt, startedAt: automationRuns.startedAt })
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, RUN_KIND),
        eq(automationRuns.referenceId, RUN_REFERENCE),
        eq(automationRuns.status, "completed"),
      ))
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    if (!row) return null;
    const ts = row.finishedAt ?? row.startedAt;
    if (!ts) return null;
    return ts instanceof Date ? ts.toISOString() : String(ts);
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-success", { error: String(err) });
    return null;
  }
}

export async function getLpDailyPruneLastRun(): Promise<LpDailyPruneLastRun | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const [row] = await db.select()
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, RUN_KIND),
        eq(automationRuns.referenceId, RUN_REFERENCE),
      ))
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    if (!row) return null;
    const d = (row.details ?? {}) as Record<string, unknown>;
    const num = (k: string): number | null => {
      const v = d[k];
      return typeof v === "number" ? v : null;
    };
    const str = (k: string): string | null => {
      const v = d[k];
      return typeof v === "string" ? v : null;
    };
    return {
      startedAt: row.startedAt instanceof Date
        ? row.startedAt.toISOString()
        : (row.startedAt ? String(row.startedAt) : null),
      finishedAt: row.finishedAt instanceof Date
        ? row.finishedAt.toISOString()
        : (row.finishedAt ? String(row.finishedAt) : null),
      status: row.status as LpDailyPruneLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      retentionDays: num("retentionDays"),
      cutoffDay: str("cutoffDay"),
      deleted: num("deleted"),
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}
