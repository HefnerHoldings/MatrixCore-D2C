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
import { lt } from "drizzle-orm";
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
