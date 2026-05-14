// Task #2267 — Prune-jobb for `storefront_legacy_forward_buckets`.
//
// Tabellen får én rad pr (kind, time-bøtte) for v1-endepunkter som
// fortsatt round-tripper gjennom `callLegacy`. Drift bruker tellerne til
// å prioritere migreringsrekkefølge — vi trenger bare 24t/7d-historikk
// for det formålet, så default retention er 30 dager.
//
// Konfigurerbar via `system_settings.storefront_legacy_forwards_retention`
// eller env `STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS` (range 7–365).
// Hver kjøring loggføres i `automation_runs`
// (kind=`storefront_legacy_forwards_prune`).
//
// Task #2270 — Eksponert som GET/PUT/run-now for admin (mønster speiler
// `ai-suggestion-latency-prune` og `storefront-product-events-prune`).

import { z } from "zod";
import { sql, and, desc, eq, lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { storefrontLegacyForwardBuckets } from "@shared/schema/storefront-legacy-forwards";
import { _ensureLegacyForwardsTableForTests as ensureLegacyForwardsTable } from "../services/legacy-forwarding-telemetry";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "StorefrontLegacyForwardsPrune";
const RUN_NAME = "storefront_legacy_forwards_prune";
const RUN_KIND = "storefront_legacy_forwards_prune";
const RUN_REFERENCE = "global";

export const STOREFRONT_LEGACY_FORWARDS_RETENTION_DEFAULT_DAYS = 30;
export const STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS = 7;
export const STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS = 365;

export const storefrontLegacyForwardsRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS)
    .max(STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS)
    .default(STOREFRONT_LEGACY_FORWARDS_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type StorefrontLegacyForwardsRetentionSettings = z.infer<
  typeof storefrontLegacyForwardsRetentionSchema
>;

// Task #2270 — Input-skjema for PUT-endepunktet. Drift setter aldri
// `updatedAt`/`updatedBy` direkte; serveren stempler dem.
export const storefrontLegacyForwardsRetentionInputSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS)
    .max(STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS),
});
export type StorefrontLegacyForwardsRetentionInput = z.infer<
  typeof storefrontLegacyForwardsRetentionInputSchema
>;

function envRetentionOverride(): number | null {
  const raw = process.env.STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS) return STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS;
  if (parsed > STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS) return STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getStorefrontLegacyForwardsRetentionSettings(): Promise<StorefrontLegacyForwardsRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.STOREFRONT_LEGACY_FORWARDS_RETENTION,
    );
    if (raw) {
      const parsed = storefrontLegacyForwardsRetentionSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
        issues: parsed.error.flatten(),
      });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention fra system_settings", { error: String(err) });
  }
  const envOverride = envRetentionOverride();
  return {
    retentionDays: envOverride ?? STOREFRONT_LEGACY_FORWARDS_RETENTION_DEFAULT_DAYS,
  };
}

export async function updateStorefrontLegacyForwardsRetentionSettings(
  patch: StorefrontLegacyForwardsRetentionInput,
  updatedBy: string | null = null,
): Promise<StorefrontLegacyForwardsRetentionSettings> {
  const next: StorefrontLegacyForwardsRetentionSettings = {
    retentionDays: patch.retentionDays,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(
    SYSTEM_SETTING_KEYS.STOREFRONT_LEGACY_FORWARDS_RETENTION,
    next,
  );
  return next;
}

async function getRetentionDays(): Promise<number> {
  const settings = await getStorefrontLegacyForwardsRetentionSettings();
  return settings.retentionDays;
}

export interface StorefrontLegacyForwardsPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deleted: number;
  reason?: string;
}

export async function processStorefrontLegacyForwardsPrune(
  opts: { now?: Date } = {},
): Promise<StorefrontLegacyForwardsPruneResult> {
  const now = opts.now ?? new Date();
  const retentionDays = await getRetentionDays();
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();

  try {
    await ensureLegacyForwardsTable();
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(storefrontLegacyForwardBuckets)
      .where(lt(storefrontLegacyForwardBuckets.bucketStart, cutoff))
      .returning({ id: storefrontLegacyForwardBuckets.id });
    const deleted = deletedRows.length;
    const summary = `Slettet ${deleted} legacy-forward-buckets eldre enn ${cutoffAt} (retention=${retentionDays} dager).`;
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

// ---------------------------------------------------------------------
// Task #2269 — Last-run-status + stale-watch til admin-UI. Følger samme
// mønster som `storefront-product-events-prune.ts` slik at klienten kan
// rendre last-run-kort og stale-banner uten å vite noe om JSONB-strukturen.
// ---------------------------------------------------------------------
export interface StorefrontLegacyForwardsPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deleted: number | null;
}

// Den nattlige scheduleren kjører jobben én gang i døgnet; vi gir litt
// slack (26 timer) før vi flagger den som "stale" i admin-UI.
export const STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;

export async function getStorefrontLegacyForwardsPruneLastSuccessAt(): Promise<string | null> {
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

export async function getStorefrontLegacyForwardsPruneLastRun(): Promise<StorefrontLegacyForwardsPruneLastRun | null> {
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
      status: row.status as StorefrontLegacyForwardsPruneLastRun["status"],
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

// ---------------------------------------------------------------------
// Task #2270 — Last-run-status + stale-watch til admin-UI. Speiler
// `storefront-product-events-prune.ts`.
// ---------------------------------------------------------------------
export interface StorefrontLegacyForwardsPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deleted: number | null;
}

export const STOREFRONT_LEGACY_FORWARDS_PRUNE_STALE_THRESHOLD_MS =
  26 * 60 * 60 * 1000;

export async function getStorefrontLegacyForwardsPruneLastSuccessAt(): Promise<string | null> {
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

export async function getStorefrontLegacyForwardsPruneLastRun(): Promise<StorefrontLegacyForwardsPruneLastRun | null> {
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
      status: row.status as StorefrontLegacyForwardsPruneLastRun["status"],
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
