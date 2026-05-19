// Task #2866 — Nattlig roll-up av `tenant_cost_events` til
// `tenant_cost_rollups` (én rad pr. tenant × dag × kategori × sub).
//
// Idempotent: kjøres mot et UTC-dag-vindu og bruker
// `INSERT … ON CONFLICT DO UPDATE` slik at re-kjøring for samme dag
// overskriver aggregatet (viktig hvis bakvendte emittere skriver
// retroaktivt). Default vindu = forrige UTC-dag, men kan kjøres for
// et vilkårlig antall dager tilbake.
//
// I tillegg evaluerer jobben budsjetter pr. tenant og sender varsel
// (én pr. (budget, periodMonth, threshold)) til notify_email via
// Resend-emitteren. Vi sender ALDRI 80%-varselet samme natt som
// 100%-varselet hvis begge nettopp ble passert — alerts-tabellen
// dedupliserer pr. (budget, periodMonth, threshold).
import { sql, eq, and } from "drizzle-orm";
import { db } from "../db";
import {
  tenantCostBudgetAlerts,
  tenantCostBudgets,
  type TenantCostBudget,
} from "@shared/schema";
import { evaluateTenantBudgets } from "../services/observability/tenant-cost-aggregates";
import { logger } from "../logger";

const TAG = "TenantCostRollup";

function utcDayStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export interface RollupResult {
  daysProcessed: number;
  rowsUpserted: number;
  budgetAlertsSent: number;
}

export async function processTenantCostRollup(opts?: {
  now?: Date;
  daysBack?: number;
  includeDbSnapshot?: boolean;
}): Promise<RollupResult> {
  const now = opts?.now ?? new Date();
  const daysBack = Math.max(1, Math.min(opts?.daysBack ?? 1, 31));

  let rowsUpserted = 0;
  for (let i = 1; i <= daysBack; i++) {
    const dayStart = utcDayStart(new Date(now.getTime() - i * 24 * 60 * 60 * 1000));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    try {
      // Task #2866 — For category='api' beregnes amount_ore som
      // CEIL(SUM(quantity)/1000.0) (1 øre / 1000 kall) ved rollup-tid.
      // Events-tabellen lagrer amount_ore=0 for api slik at vi bevarer
      // full volum-troskap uavhengig av flush-vindu. Andre kategorier
      // bruker SUM(amount_ore) som før.
      const r = await db.execute(sql`
        INSERT INTO tenant_cost_rollups
          (tenant_id, period_start, granularity, category, sub_category,
           quantity, amount_ore, event_count, updated_at)
        SELECT tenant_id,
               ${dayStart}::timestamp AS period_start,
               'day' AS granularity,
               category,
               sub_category,
               COALESCE(SUM(quantity), 0) AS quantity,
               CASE
                 WHEN category = 'api'
                   THEN GREATEST(0, CEIL(COALESCE(SUM(quantity), 0)::numeric / 1000.0))::int
                 ELSE COALESCE(SUM(amount_ore), 0)::int
               END AS amount_ore,
               COUNT(*)::int AS event_count,
               NOW() AS updated_at
        FROM tenant_cost_events
        WHERE occurred_at >= ${dayStart}
          AND occurred_at <  ${dayEnd}
        GROUP BY tenant_id, category, sub_category
        ON CONFLICT (tenant_id, period_start, granularity, category, sub_category)
        DO UPDATE SET
          quantity    = EXCLUDED.quantity,
          amount_ore  = EXCLUDED.amount_ore,
          event_count = EXCLUDED.event_count,
          updated_at  = NOW()
      `);
      rowsUpserted += (r as { rowCount?: number }).rowCount ?? 0;
    } catch (err) {
      logger.warn(TAG, "rollup-day failed", {
        day: dayStart.toISOString(),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Task #2866 — DB-storage-snapshot kjøres KUN når caller eksplisitt
  // ber om det (typisk fra `runDailyTasks` én gang per UTC-dag).
  // Hourly-tikks må IKKE trigge dette — det ville inflere kost-events
  // og fakturatall.
  if (opts?.includeDbSnapshot) {
    try {
      await snapshotTenantDatabaseStorage(now);
    } catch (err) {
      logger.warn(TAG, "snapshotDatabaseStorage failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const budgetAlertsSent = await processBudgetAlerts(now);

  logger.info(TAG, "Rollup completed", { daysBack, rowsUpserted, budgetAlertsSent });
  return { daysProcessed: daysBack, rowsUpserted, budgetAlertsSent };
}

// Tabeller vi måler tenant-DB-footprint over. Bevisst smal liste —
// dette er hot data (ordre/kunder/produkter/telemetri) som typisk
// utgjør >95% av en tenants DB-bruk. Operatører kan utvide via env.
const DB_STORAGE_TABLES = (
  process.env.TENANT_COST_DB_TABLES ??
  "orders,customers,products,telemetry_events,tenant_cost_events"
)
  .split(",")
  .map((s) => s.trim())
  .filter((s) => s.length > 0 && /^[a-z_][a-z0-9_]*$/i.test(s));

export async function snapshotTenantDatabaseStorage(now: Date): Promise<void> {
  const { recordTenantCost } = await import("../services/observability/tenant-cost-emitter");
  const dayKey = now.toISOString().slice(0, 10);
  for (const table of DB_STORAGE_TABLES) {
    // Sjekk at tabellen finnes og har `tenant_id`.
    const hasTenantCol = await db.execute<{ exists: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table} AND column_name = 'tenant_id'
      ) AS exists
    `);
    if (!hasTenantCol.rows[0]?.exists) continue;

    const totalBytesRow = await db.execute<{ size: string }>(sql`
      SELECT COALESCE(pg_total_relation_size(${"public." + table}::regclass), 0)::text AS size
    `);
    const totalBytes = Number(totalBytesRow.rows[0]?.size ?? "0");
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) continue;

    const totalRowsRow = await db.execute<{ c: string }>(sql.raw(
      `SELECT COUNT(*)::text AS c FROM "${table}"`
    ));
    const totalRows = Number(totalRowsRow.rows[0]?.c ?? "0");
    if (!totalRows) continue;
    const bytesPerRow = totalBytes / totalRows;

    const perTenant = await db.execute<{ tenant_id: string; c: string }>(sql.raw(
      `SELECT tenant_id::text AS tenant_id, COUNT(*)::text AS c
         FROM "${table}"
        WHERE tenant_id IS NOT NULL
        GROUP BY tenant_id`
    ));
    for (const row of perTenant.rows) {
      const rows = Number(row.c);
      if (!rows) continue;
      const bytes = Math.round(rows * bytesPerRow);
      if (bytes <= 0) continue;
      const refId = `${table}:${dayKey}`;
      // Idempotency-guard: skip hvis vi allerede har skrevet snapshot
      // for denne (tenant, tabell, dag). Beskytter mot dobbel-billing
      // ved retries eller multi-node-kjøringer.
      const existsRow = await db.execute<{ exists: boolean }>(sql`
        SELECT EXISTS (
          SELECT 1 FROM tenant_cost_events
          WHERE tenant_id = ${row.tenant_id}
            AND ref_type = 'db_snapshot'
            AND ref_id = ${refId}
        ) AS exists
      `);
      if (existsRow.rows[0]?.exists) continue;
      await recordTenantCost({
        tenantId: row.tenant_id,
        category: "storage",
        subCategory: `db:${table}`,
        quantity: bytes,
        unit: "bytes",
        refType: "db_snapshot",
        refId,
        occurredAt: now,
      }).catch(() => { /* best-effort */ });
    }
  }
}

async function processBudgetAlerts(now: Date): Promise<number> {
  let sent = 0;
  try {
    const tenants = await db.execute<{ tenant_id: string }>(sql`
      SELECT DISTINCT tenant_id FROM tenant_cost_budgets WHERE tenant_id IS NOT NULL
    `);
    for (const row of tenants.rows) {
      const statuses = await evaluateTenantBudgets({ tenantId: row.tenant_id, now });
      for (const s of statuses) {
        for (const threshold of s.triggered) {
          const inserted = await maybeRecordAlert(s.budget, s.periodMonth, threshold, s.spentOre);
          if (inserted) {
            sent++;
            await sendBudgetAlertEmail(s.budget, s.periodMonth, threshold, s.spentOre).catch((err) => {
              logger.warn(TAG, "budget alert email failed", {
                budgetId: s.budget.id,
                error: err instanceof Error ? err.message : String(err),
              });
            });
          }
        }
      }
    }
  } catch (err) {
    logger.warn(TAG, "processBudgetAlerts failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return sent;
}

async function maybeRecordAlert(
  budget: TenantCostBudget,
  periodMonth: string,
  threshold: number,
  spentOre: number,
): Promise<boolean> {
  try {
    const r = await db.insert(tenantCostBudgetAlerts).values({
      budgetId: budget.id,
      tenantId: budget.tenantId,
      periodMonth,
      thresholdPct: threshold,
      amountOreAtTrigger: spentOre,
    }).onConflictDoNothing().returning({ id: tenantCostBudgetAlerts.id });
    return r.length > 0;
  } catch (err) {
    logger.warn(TAG, "alert insert failed", {
      budgetId: budget.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function sendBudgetAlertEmail(
  budget: TenantCostBudget,
  periodMonth: string,
  threshold: number,
  spentOre: number,
): Promise<void> {
  if (!budget.notifyEmail) return;
  const { makeResend } = await import("../lib/outbound-guard");
  const resend = makeResend();
  if (!resend) return;
  const categoryLabel = budget.category ?? "Total";
  const from = process.env.RESEND_DEFAULT_FROM ?? "MatrixCORE <no-reply@matrixcore.no>";
  const subject = `Kost-varsel: ${categoryLabel} har passert ${threshold}% av budsjettet (${periodMonth})`;
  const body = `
    <p>Hei,</p>
    <p>Tenant <code>${budget.tenantId}</code> har brukt <strong>${(spentOre / 100).toFixed(2)} NOK</strong>
       av et månedlig budsjett på <strong>${(budget.monthlyBudgetOre / 100).toFixed(2)} NOK</strong>
       for kategori <strong>${categoryLabel}</strong> i ${periodMonth}.</p>
    <p>Varselet utløses ved ${threshold}% bruk.</p>
    <p>Logg inn på MatrixCORE → Drift-konsoll → Kost-attribusjon for detaljer.</p>
  `;
  await resend.emails.send({
    from,
    to: budget.notifyEmail,
    subject,
    html: body,
  });
}
