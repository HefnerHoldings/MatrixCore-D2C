// Task #1422 — Prune-jobb for `storefront_product_events`.
//
// Tabellen får én rad pr visning/handlekurv-event fra storefronten via
// `/tracking/event` (se `server/services/storefront-product-events-
// ensure.ts`). Uten en oppryddingsjobb vokser den ubegrenset og sakter
// ned trakt-spørringer (segment-service / scroll-engagement m.m.).
//
// Denne jobben kjøres nattlig fra `runDailyTasks` i
// `server/scheduler/index.ts` og sletter rader eldre enn N dager
// (default 365). Retention er konfigurerbar via
// `system_settings.storefront_product_events_retention`. Hver kjøring
// loggføres i `automation_runs` (kind=`storefront_product_events_prune`).

import { z } from "zod";
import { lt } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { storefrontProductEvents } from "@shared/schema/intelligence";
import { recordRunError, recordRunSuccess } from "./run-status";
import { ensureStorefrontProductEventsTable } from "../services/storefront-product-events-ensure";

const TAG = "StorefrontProductEventsPrune";
const RUN_NAME = "storefront_product_events_prune";
const RUN_KIND = "storefront_product_events_prune";
const RUN_REFERENCE = "global";

export const STOREFRONT_PRODUCT_EVENTS_RETENTION_DEFAULT_DAYS = 365;
export const STOREFRONT_PRODUCT_EVENTS_RETENTION_MIN_DAYS = 30;
export const STOREFRONT_PRODUCT_EVENTS_RETENTION_MAX_DAYS = 3650;

export const storefrontProductEventsRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(STOREFRONT_PRODUCT_EVENTS_RETENTION_MIN_DAYS)
    .max(STOREFRONT_PRODUCT_EVENTS_RETENTION_MAX_DAYS)
    .default(STOREFRONT_PRODUCT_EVENTS_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type StorefrontProductEventsRetentionSettings = z.infer<
  typeof storefrontProductEventsRetentionSchema
>;

export const storefrontProductEventsRetentionInputSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(STOREFRONT_PRODUCT_EVENTS_RETENTION_MIN_DAYS)
    .max(STOREFRONT_PRODUCT_EVENTS_RETENTION_MAX_DAYS),
});
export type StorefrontProductEventsRetentionInput = z.infer<
  typeof storefrontProductEventsRetentionInputSchema
>;

function envRetentionOverride(): number | null {
  const raw = process.env.STOREFRONT_PRODUCT_EVENTS_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < STOREFRONT_PRODUCT_EVENTS_RETENTION_MIN_DAYS) return STOREFRONT_PRODUCT_EVENTS_RETENTION_MIN_DAYS;
  if (parsed > STOREFRONT_PRODUCT_EVENTS_RETENTION_MAX_DAYS) return STOREFRONT_PRODUCT_EVENTS_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getStorefrontProductEventsRetentionSettings(): Promise<StorefrontProductEventsRetentionSettings> {
  const raw = await storage.getSystemSetting<unknown>(
    SYSTEM_SETTING_KEYS.STOREFRONT_PRODUCT_EVENTS_RETENTION,
  );
  if (raw) {
    const parsed = storefrontProductEventsRetentionSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", {
      issues: parsed.error.flatten(),
    });
  }
  const envOverride = envRetentionOverride();
  return {
    retentionDays: envOverride ?? STOREFRONT_PRODUCT_EVENTS_RETENTION_DEFAULT_DAYS,
  };
}

export async function updateStorefrontProductEventsRetentionSettings(
  patch: StorefrontProductEventsRetentionInput,
  updatedBy: string | null = null,
): Promise<StorefrontProductEventsRetentionSettings> {
  const next: StorefrontProductEventsRetentionSettings = {
    retentionDays: patch.retentionDays,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await storage.setSystemSetting(
    SYSTEM_SETTING_KEYS.STOREFRONT_PRODUCT_EVENTS_RETENTION,
    next,
  );
  return next;
}

export interface StorefrontProductEventsPruneResult {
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

export async function processStorefrontProductEventsPrune(
  opts: { now?: Date } = {},
): Promise<StorefrontProductEventsPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getStorefrontProductEventsRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = cutoffDate(now, retentionDays);
  const cutoffAt = cutoff.toISOString();

  try {
    await ensureStorefrontProductEventsTable();
    const { db } = await import("../db");
    const deletedRows = await db
      .delete(storefrontProductEvents)
      .where(lt(storefrontProductEvents.createdAt, cutoff))
      .returning({ id: storefrontProductEvents.id });
    const deleted = deletedRows.length;

    const summary = `Slettet ${deleted} storefront-events eldre enn ${cutoffAt} (retention=${retentionDays} dager).`;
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
