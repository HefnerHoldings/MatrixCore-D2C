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
import { lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { campaignPageSegmentViewsDaily } from "@shared/schema/marketing";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "LpDailyPrune";
const RUN_NAME = "lp_daily_prune";
const RUN_KIND = "lp_daily_prune";
const RUN_REFERENCE = "global";

const DEFAULT_RETENTION_DAYS = 365;
const MIN_RETENTION_DAYS = 30; // UI viser 30 dager — aldri prune nyere enn det
const MAX_RETENTION_DAYS = 3650;

export const lpDailyRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(MIN_RETENTION_DAYS)
    .max(MAX_RETENTION_DAYS)
    .default(DEFAULT_RETENTION_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type LpDailyRetentionSettings = z.infer<typeof lpDailyRetentionSchema>;

export async function getLpDailyRetentionSettings(): Promise<LpDailyRetentionSettings> {
  const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.LP_DAILY_RETENTION);
  if (!raw) return { retentionDays: DEFAULT_RETENTION_DAYS };
  const parsed = lpDailyRetentionSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
      issues: parsed.error.flatten(),
    });
    return { retentionDays: DEFAULT_RETENTION_DAYS };
  }
  return parsed.data;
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
