// Task #2211 — Prune-jobb for `ai_suggestion_latency_samples`.
//
// Tabellen får én rad per kall til `POST /api/admin/articles/:id/suggestions`
// (se `server/services/ai-suggestion-latency.ts`) og vokser ubegrenset.
// Selv med to indekser blir aggregering tregere over tid. UI-en/varslene
// ser bare på siste 60 min / 15 min, så eldre samples er ren historikk.
//
// Jobben kjøres nattlig fra `runDailyTasks` i `server/scheduler/index.ts`
// og sletter samples eldre enn N dager (default 30). Retention er
// konfigurerbar via `system_settings.ai_suggestion_latency_retention`,
// med env-fallback `AI_SUGGESTION_LATENCY_RETENTION_DAYS`. Hver kjøring
// loggføres i `automation_runs` (kind=`ai_suggestion_latency_prune`).

import { z } from "zod";
import { and, desc, eq, lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { aiSuggestionLatencySamples } from "@shared/schema";
import { recordRunError, recordRunSuccess } from "./run-status";
import { ensureLatencyTable } from "../services/ai-suggestion-latency";

const TAG = "AiSuggestionLatencyPrune";
const RUN_NAME = "ai_suggestion_latency_prune";
const RUN_KIND = "ai_suggestion_latency_prune";
const RUN_REFERENCE = "global";

export const AI_SUGGESTION_LATENCY_RETENTION_DEFAULT_DAYS = 30;
export const AI_SUGGESTION_LATENCY_RETENTION_MIN_DAYS = 1;
export const AI_SUGGESTION_LATENCY_RETENTION_MAX_DAYS = 365;

export const aiSuggestionLatencyRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(AI_SUGGESTION_LATENCY_RETENTION_MIN_DAYS)
    .max(AI_SUGGESTION_LATENCY_RETENTION_MAX_DAYS)
    .default(AI_SUGGESTION_LATENCY_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type AiSuggestionLatencyRetentionSettings = z.infer<
  typeof aiSuggestionLatencyRetentionSchema
>;

// Task #2216 — Input-skjema for PUT-endepunktet. Drift setter aldri
// `updatedAt`/`updatedBy` direkte; serveren stempler dem.
export const aiSuggestionLatencyRetentionInputSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(AI_SUGGESTION_LATENCY_RETENTION_MIN_DAYS)
    .max(AI_SUGGESTION_LATENCY_RETENTION_MAX_DAYS),
});
export type AiSuggestionLatencyRetentionInput = z.infer<
  typeof aiSuggestionLatencyRetentionInputSchema
>;

function envRetentionOverride(): number | null {
  const raw = process.env.AI_SUGGESTION_LATENCY_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < AI_SUGGESTION_LATENCY_RETENTION_MIN_DAYS) return AI_SUGGESTION_LATENCY_RETENTION_MIN_DAYS;
  if (parsed > AI_SUGGESTION_LATENCY_RETENTION_MAX_DAYS) return AI_SUGGESTION_LATENCY_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getAiSuggestionLatencyRetentionSettings(): Promise<AiSuggestionLatencyRetentionSettings> {
  const raw = await storage.getSystemSetting<unknown>(
    SYSTEM_SETTING_KEYS.AI_SUGGESTION_LATENCY_RETENTION,
  );
  if (raw) {
    const parsed = aiSuggestionLatencyRetentionSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
      issues: parsed.error.flatten(),
    });
  }
  const envOverride = envRetentionOverride();
  return {
    retentionDays: envOverride ?? AI_SUGGESTION_LATENCY_RETENTION_DEFAULT_DAYS,
  };
}

// Task #2216 — Lagre ny retention-verdi fra admin-UI. `updatedBy` er
// e-post / id på superadmin som endret verdien (eller null hvis ukjent).
export async function updateAiSuggestionLatencyRetentionSettings(
  patch: AiSuggestionLatencyRetentionInput,
  updatedBy: string | null = null,
): Promise<AiSuggestionLatencyRetentionSettings> {
  const next: AiSuggestionLatencyRetentionSettings = {
    retentionDays: patch.retentionDays,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(
    SYSTEM_SETTING_KEYS.AI_SUGGESTION_LATENCY_RETENTION,
    next,
  );
  return next;
}

export interface AiSuggestionLatencyPruneResult {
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

export async function processAiSuggestionLatencyPrune(
  opts: { now?: Date } = {},
): Promise<AiSuggestionLatencyPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getAiSuggestionLatencyRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = cutoffDate(now, retentionDays);
  const cutoffAt = cutoff.toISOString();

  try {
    await ensureLatencyTable();
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(aiSuggestionLatencySamples)
      .where(lt(aiSuggestionLatencySamples.occurredAt, cutoff))
      .returning({ id: aiSuggestionLatencySamples.id });
    const deleted = deletedRows.length;

    const summary = `Slettet ${deleted} latency-samples eldre enn ${cutoffAt} (retention=${retentionDays} dager).`;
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
// Task #2216 — Last-run-status til admin-UI.
// Henter siste rad fra `automation_runs`
// (kind='ai_suggestion_latency_prune') og pakker den ut til en flat
// record klienten kan rendre uten å vite noe om JSONB-strukturen.
// Stale-vakt: drift varsles hvis siste vellykkede kjøring er eldre
// enn 26 timer (litt slack på den nattlige scheduleren).
// ---------------------------------------------------------------------
export interface AiSuggestionLatencyPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deleted: number | null;
}

export const AI_SUGGESTION_LATENCY_PRUNE_STALE_THRESHOLD_MS =
  26 * 60 * 60 * 1000;

export async function getAiSuggestionLatencyPruneLastSuccessAt(): Promise<string | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const [row] = await db
      .select({ finishedAt: automationRuns.finishedAt, startedAt: automationRuns.startedAt })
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

export async function getAiSuggestionLatencyPruneLastRun(): Promise<AiSuggestionLatencyPruneLastRun | null> {
  try {
    const { db } = await import("../db");
    const { automationRuns } = await import("@shared/schema/admin-modules");
    const [row] = await db
      .select()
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
      status: row.status as AiSuggestionLatencyPruneLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      retentionDays: num("retentionDays"),
      cutoffAt: str("cutoffAt"),
      deleted: num("deleted"),
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}
