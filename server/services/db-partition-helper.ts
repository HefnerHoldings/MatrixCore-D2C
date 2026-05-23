// Task #2980 (DB T-E) — Hjelpere for månedlig RANGE-partisjonering av
// vekst-tabeller. Brukes når en telemetri-tabell konverteres til
// `PARTITION BY RANGE (created_at)`. Drizzle støtter ikke deklarativ
// partisjonering, så Drizzle-skjemaet beskriver topp-tabellen (typene
// matcher), mens DDL kjøres som raw SQL.
//
// Designvalg:
//   * Partisjoner navngis `<table>_y<YYYY>m<MM>`.
//   * `ensureMonthlyPartitions(table, monthsAhead, monthsBehind)`
//     oppretter partisjoner forover (default 12 mnd) og tillater
//     å beholde N partisjoner bak nåværende måned.
//   * `dropExpiredMonthlyPartitions(table, retentionMonths)` dropper
//     partisjoner eldre enn cutoffen.
//   * Begge er idempotente og safe å kalle på en ikke-partisjonert
//     tabell — `isTablePartitioned(table)` returnerer false og
//     funksjonene no-op'er da.
//
// Vi DROPPER ikke en partisjonert tabell hvis sjekken sier den ikke er
// partisjonert. Konvertering fra vanlig tabell til partisjonert
// (bulk-kopi, atomic rename) krever vedlikeholds-vindu og kjøres
// manuelt — ikke fra denne hjelpefunksjonen.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const TAG = "DbPartitionHelper";

const TABLE_NAME_RE = /^[a-z_][a-z0-9_]*$/;

function assertSafeTable(table: string): void {
  if (!TABLE_NAME_RE.test(table)) {
    throw new Error(`Ugyldig tabellnavn: ${table}`);
  }
}

interface PartInfoRow { is_partitioned: boolean | null }

export async function isTablePartitioned(table: string): Promise<boolean> {
  assertSafeTable(table);
  try {
    const rows = (await db.execute(sql`
      SELECT (c.relkind = 'p') AS is_partitioned
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = ${table} AND n.nspname = 'public'
      LIMIT 1
    `)).rows as unknown as PartInfoRow[];
    return rows.length > 0 && rows[0].is_partitioned === true;
  } catch (err) {
    logger.warn(TAG, "isTablePartitioned feilet", { table, error: String(err) });
    return false;
  }
}

function monthBoundary(year: number, month1to12: number): string {
  const mm = String(month1to12).padStart(2, "0");
  return `${year}-${mm}-01`;
}

function addMonths(year: number, month1to12: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month1to12 - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function partitionName(table: string, year: number, month1to12: number): string {
  return `${table}_y${year}m${String(month1to12).padStart(2, "0")}`;
}

export interface EnsurePartitionsResult {
  created: string[];
  skipped: string[];
}

export async function ensureMonthlyPartitions(
  table: string,
  monthsAhead = 12,
  now: Date = new Date(),
): Promise<EnsurePartitionsResult> {
  assertSafeTable(table);
  const result: EnsurePartitionsResult = { created: [], skipped: [] };
  if (!(await isTablePartitioned(table))) {
    return result;
  }
  const baseY = now.getUTCFullYear();
  const baseM = now.getUTCMonth() + 1;
  for (let i = 0; i <= monthsAhead; i += 1) {
    const start = addMonths(baseY, baseM, i);
    const end = addMonths(start.year, start.month, 1);
    const name = partitionName(table, start.year, start.month);
    const fromBoundary = monthBoundary(start.year, start.month);
    const toBoundary = monthBoundary(end.year, end.month);
    try {
      await db.execute(sql.raw(
        `CREATE TABLE IF NOT EXISTS ${name} PARTITION OF ${table} ` +
        `FOR VALUES FROM ('${fromBoundary}') TO ('${toBoundary}')`,
      ));
      result.created.push(name);
    } catch (err) {
      result.skipped.push(name);
      logger.warn(TAG, "Kunne ikke opprette partisjon", { name, error: String(err) });
    }
  }
  return result;
}

export interface DropExpiredPartitionsResult {
  dropped: string[];
  kept: string[];
}

interface PartChildRow { partition_name: string; range_from: string | null }

export async function dropExpiredMonthlyPartitions(
  table: string,
  retentionMonths: number,
  now: Date = new Date(),
): Promise<DropExpiredPartitionsResult> {
  assertSafeTable(table);
  const result: DropExpiredPartitionsResult = { dropped: [], kept: [] };
  if (!(await isTablePartitioned(table))) {
    return result;
  }
  const cutoff = addMonths(now.getUTCFullYear(), now.getUTCMonth() + 1, -retentionMonths);
  const cutoffStr = monthBoundary(cutoff.year, cutoff.month);

  let rows: PartChildRow[] = [];
  try {
    rows = (await db.execute(sql`
      SELECT
        c.relname AS partition_name,
        pg_get_expr(c.relpartbound, c.oid) AS bound_expr
      FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
      JOIN pg_class p ON p.oid = i.inhparent
      WHERE p.relname = ${table}
    `)).rows.map((r: any) => {
      const expr: string = String(r.bound_expr ?? "");
      const m = expr.match(/FROM \('([0-9-]+)/);
      return { partition_name: String(r.partition_name), range_from: m ? m[1] : null };
    });
  } catch (err) {
    logger.warn(TAG, "Kunne ikke liste partisjoner", { table, error: String(err) });
    return result;
  }

  for (const row of rows) {
    if (!row.range_from || row.range_from >= cutoffStr) {
      result.kept.push(row.partition_name);
      continue;
    }
    assertSafeTable(row.partition_name);
    try {
      await db.execute(sql.raw(`DROP TABLE IF EXISTS ${row.partition_name}`));
      result.dropped.push(row.partition_name);
    } catch (err) {
      logger.warn(TAG, "Kunne ikke droppe partisjon", { name: row.partition_name, error: String(err) });
    }
  }
  return result;
}

// Batched DELETE-hjelper for ikke-partisjonerte tabeller.
// LIMIT + LOOP for å unngå lang-låsende store transaksjoner.
export interface BatchedDeleteResult {
  totalDeleted: number;
  iterations: number;
  hitMaxIterations: boolean;
}

export interface BatchedDeleteOptions {
  table: string;
  cutoff: Date;
  batchSize?: number;
  maxIterations?: number;
  sleepMsBetween?: number;
  timestampColumn?: string;
  /**
   * Valgfritt ekstra WHERE-fragment som ANDes inn i victims-CTE-en. Brukes
   * for å avgrense pruningen til en delmengde (f.eks. `status = 'failed'`).
   * Caller-kontrollert SQL — må ikke inneholde `;`, `--` eller blokk-
   * kommentar-markører. Tenkt for enkle predikater på status-kolonner.
   */
  extraWhereSql?: string;
}

function assertSafeWhereFragment(frag: string): void {
  if (frag.length === 0 || frag.length > 200) {
    throw new Error("Ugyldig extraWhereSql (lengde)");
  }
  if (/;|--|\/\*|\*\//.test(frag)) {
    throw new Error("Ugyldig extraWhereSql (forbudt tegn)");
  }
}

export async function batchedRetentionDelete(
  opts: BatchedDeleteOptions,
): Promise<BatchedDeleteResult> {
  assertSafeTable(opts.table);
  const tsCol = opts.timestampColumn ?? "created_at";
  assertSafeTable(tsCol);
  const batchSize = Math.min(Math.max(opts.batchSize ?? 10_000, 100), 50_000);
  const maxIterations = opts.maxIterations ?? 100;
  const sleepMs = Math.max(opts.sleepMsBetween ?? 50, 0);
  let extraWhereClause = "";
  if (opts.extraWhereSql) {
    assertSafeWhereFragment(opts.extraWhereSql);
    extraWhereClause = ` AND (${opts.extraWhereSql})`;
  }

  let total = 0;
  let iterations = 0;
  for (let i = 0; i < maxIterations; i += 1) {
    iterations = i + 1;
    let deletedThisRound = 0;
    try {
      const res = (await db.execute(sql.raw(
        `WITH victims AS (` +
        `  SELECT ctid FROM ${opts.table} ` +
        `  WHERE ${tsCol} < '${opts.cutoff.toISOString()}'${extraWhereClause} ` +
        `  LIMIT ${batchSize} ` +
        `) ` +
        `DELETE FROM ${opts.table} t USING victims v WHERE t.ctid = v.ctid`,
      ))) as unknown as { rowCount?: number };
      deletedThisRound = res?.rowCount ?? 0;
    } catch (err) {
      logger.warn(TAG, "batchedRetentionDelete iteration feilet", {
        table: opts.table, iteration: iterations, error: String(err),
      });
      throw err;
    }
    total += deletedThisRound;
    if (deletedThisRound < batchSize) {
      return { totalDeleted: total, iterations, hitMaxIterations: false };
    }
    if (sleepMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, sleepMs));
    }
  }
  return { totalDeleted: total, iterations, hitMaxIterations: true };
}
