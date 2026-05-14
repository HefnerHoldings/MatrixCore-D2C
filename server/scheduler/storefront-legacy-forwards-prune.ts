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

import { sql, lt } from "drizzle-orm";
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

function envRetentionOverride(): number | null {
  const raw = process.env.STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS) return STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS;
  if (parsed > STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS) return STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS;
  return parsed;
}

async function getRetentionDays(): Promise<number> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.STOREFRONT_LEGACY_FORWARDS_RETENTION,
    );
    if (raw && typeof (raw as { retentionDays?: unknown }).retentionDays === "number") {
      const v = Math.floor((raw as { retentionDays: number }).retentionDays);
      if (
        v >= STOREFRONT_LEGACY_FORWARDS_RETENTION_MIN_DAYS &&
        v <= STOREFRONT_LEGACY_FORWARDS_RETENTION_MAX_DAYS
      ) {
        return v;
      }
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention fra system_settings", { error: String(err) });
  }
  return envRetentionOverride() ?? STOREFRONT_LEGACY_FORWARDS_RETENTION_DEFAULT_DAYS;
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
