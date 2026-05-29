// Task #2991 — Nattlig prune-jobb for `wc_inbound_events` og `payment_events`.
//
// `wc_inbound_events` får én rad per WooCommerce-webhook-delivery. På aktive
// sider med høy ordre-frekvens kan det bli tusenvis av rader per dag. Uten
// retention vokser tabellen uten grenser og sakter ned dedupe-oppslag.
//
// PSP-pendanten `payment_events` har samme mønster: én rad per
// webhook-event fra Stripe/Vipps/Klarna. Ingen eksisterende prune-jobb
// dekker den. Begge prunes i samme jobb med felles konfig.
//
// Default retention: 30 dager for begge tabeller.
// Konfigurerbar via system_settings (`wc_inbound_events_retention`) eller
// env `WC_INBOUND_EVENTS_RETENTION_DAYS` / `PAYMENT_EVENTS_RETENTION_DAYS`
// (range 7–365). Begge bruker samme retentionDays-verdi.
// Hver kjøring loggføres i `automation_runs` (kind=`wc_inbound_events_prune`).
//
// Batched via `batchedRetentionDelete` (10k rader pr. iterasjon, 50 ms
// sleep) — samme mønster som `processSystemEventsPrune`.

import { z } from "zod";
import { sql, and, desc, eq } from "drizzle-orm";
import { logger } from "../logger";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { recordRunError, recordRunSuccess } from "./run-status";
import { batchedRetentionDelete } from "../services/db-partition-helper";

const TAG = "WcInboundEventsPrune";
const RUN_NAME = "wc_inbound_events_prune";
const RUN_KIND = "wc_inbound_events_prune";
const RUN_REFERENCE = "global";

export const WC_INBOUND_EVENTS_RETENTION_DEFAULT_DAYS = 30;
export const WC_INBOUND_EVENTS_RETENTION_MIN_DAYS = 7;
export const WC_INBOUND_EVENTS_RETENTION_MAX_DAYS = 365;

export const wcInboundEventsRetentionSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(WC_INBOUND_EVENTS_RETENTION_MIN_DAYS)
    .max(WC_INBOUND_EVENTS_RETENTION_MAX_DAYS)
    .default(WC_INBOUND_EVENTS_RETENTION_DEFAULT_DAYS),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type WcInboundEventsRetentionSettings = z.infer<typeof wcInboundEventsRetentionSchema>;

function envRetentionOverride(envName: string): number | null {
  const raw = process.env[envName];
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < WC_INBOUND_EVENTS_RETENTION_MIN_DAYS) return WC_INBOUND_EVENTS_RETENTION_MIN_DAYS;
  if (parsed > WC_INBOUND_EVENTS_RETENTION_MAX_DAYS) return WC_INBOUND_EVENTS_RETENTION_MAX_DAYS;
  return parsed;
}

export async function getWcInboundEventsRetentionSettings(): Promise<WcInboundEventsRetentionSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.WC_INBOUND_EVENTS_RETENTION);
    if (raw) {
      const parsed = wcInboundEventsRetentionSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
      logger.warn(TAG, "Lagret konfig validerte ikke — bruker default", { issues: parsed.error.flatten() });
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente retention", { error: String(err) });
  }
  const envOverride =
    envRetentionOverride("WC_INBOUND_EVENTS_RETENTION_DAYS") ??
    envRetentionOverride("PAYMENT_EVENTS_RETENTION_DAYS");
  return { retentionDays: envOverride ?? WC_INBOUND_EVENTS_RETENTION_DEFAULT_DAYS };
}

export interface WcInboundEventsPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deletedWc: number;
  deletedPayment: number;
  deleted: number;
  iterations: number;
  hitMaxIterations: boolean;
  reason?: string;
}

export async function processWcInboundEventsPrune(
  opts: { now?: Date } = {},
): Promise<WcInboundEventsPruneResult> {
  const now = opts.now ?? new Date();
  const settings = await getWcInboundEventsRetentionSettings();
  const retentionDays = settings.retentionDays;
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();

  try {
    const wcRes = await batchedRetentionDelete({
      table: "wc_inbound_events",
      cutoff,
      batchSize: 10_000,
      sleepMsBetween: 50,
    });
    const paymentRes = await batchedRetentionDelete({
      table: "payment_events",
      cutoff,
      batchSize: 10_000,
      sleepMsBetween: 50,
    });

    const deletedWc = wcRes.totalDeleted;
    const deletedPayment = paymentRes.totalDeleted;
    const deleted = deletedWc + deletedPayment;
    const iterations = wcRes.iterations + paymentRes.iterations;
    const hitMaxIterations = wcRes.hitMaxIterations || paymentRes.hitMaxIterations;

    const summary = `Slettet ${deleted} rader eldre enn ${cutoffAt} (wc_inbound_events=${deletedWc}, payment_events=${deletedPayment}, retention=${retentionDays}d, ${iterations} iterasjoner).`;
    recordRunSuccess(RUN_NAME, summary);
    await persistRunRow({
      status: "completed",
      details: {
        retentionDays,
        cutoffAt,
        deletedWc,
        deletedPayment,
        deleted,
        iterations,
        hitMaxIterations,
      },
    });
    if (deleted > 0) logger.info(TAG, summary);
    return {
      status: "completed",
      retentionDays,
      cutoffAt,
      deletedWc,
      deletedPayment,
      deleted,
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
      details: { retentionDays, cutoffAt },
    });
    return {
      status: "failed",
      retentionDays,
      cutoffAt,
      deletedWc: 0,
      deletedPayment: 0,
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

export interface WcInboundEventsPruneLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffAt: string | null;
  deletedWc: number | null;
  deletedPayment: number | null;
  deleted: number | null;
}

export async function getWcInboundEventsPruneLastRun(): Promise<WcInboundEventsPruneLastRun | null> {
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
      status: row.status as WcInboundEventsPruneLastRun["status"],
      errorMessage: row.errorMessage ?? null,
      retentionDays: num("retentionDays"),
      cutoffAt: str("cutoffAt"),
      deletedWc: num("deletedWc"),
      deletedPayment: num("deletedPayment"),
      deleted: num("deleted"),
    };
  } catch (err) {
    logger.warn(TAG, "Kunne ikke hente last-run", { error: String(err) });
    return null;
  }
}
