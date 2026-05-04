// Task #822 — Per-front BNPL-konfig service.
//
// `front_bnpl_config`-rader styrer hvilke Klarna-produkter + Vipps Senere
// som tilbys i kassen for en gitt front. Service-laget eksponerer:
//   - `ensureBnplTables()`  — lazy CREATE TABLE IF NOT EXISTS
//   - `listBnplConfigForFront(frontId)`  — alltid full liste (4 metoder)
//   - `evaluateBnplForCheckout(...)`  — filtrer på beløp/segmenter/linjer
//   - `getBnplPuls(days)`  — admin-dashboard-aggregat
//
// Tabell + audit-tabell opprettes idempotent ved første kall, så ny DB
// (eller produksjon før db:push) ikke krasjer admin-shell.

import { db } from "../db";
import { eq, and, desc, sql } from "drizzle-orm";
import {
  frontBnplConfig,
  frontBnplConfigEvents,
  BNPL_METHODS,
  type BnplMethod,
  type FrontBnplConfig,
} from "@shared/schema";
import { payments } from "@shared/schema/payments";
import { logger } from "../logger";

const TAG = "BnplConfig";

let ensurePromise: Promise<void> | null = null;
export function ensureBnplTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS front_bnpl_config (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          method TEXT NOT NULL,
          enabled BOOLEAN NOT NULL DEFAULT FALSE,
          min_order_minor INTEGER NOT NULL DEFAULT 0,
          max_order_minor INTEGER NOT NULL DEFAULT 0,
          allowed_segments TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          min_order_lines INTEGER NOT NULL DEFAULT 0,
          installment_months INTEGER NOT NULL DEFAULT 6,
          updated_by VARCHAR,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS front_bnpl_config_front_method_uq
          ON front_bnpl_config(front_id, method)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS front_bnpl_config_front_idx
          ON front_bnpl_config(front_id)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS front_bnpl_config_events (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR NOT NULL,
          method TEXT NOT NULL,
          action TEXT NOT NULL,
          before_json JSONB,
          after_json JSONB,
          actor_id VARCHAR,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS front_bnpl_config_events_front_idx
          ON front_bnpl_config_events(front_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS front_bnpl_config_events_created_idx
          ON front_bnpl_config_events(created_at)
      `);
    } catch (err) {
      logger.warn(TAG, "ensureBnplTables skipped", { error: String(err) });
      ensurePromise = null;
    }
  })();
  return ensurePromise;
}

export function isBnplMethod(value: string): value is BnplMethod {
  return (BNPL_METHODS as readonly string[]).includes(value);
}

const METHOD_LABELS: Record<BnplMethod, string> = {
  klarna_pay_now: "Klarna nå",
  klarna_pay_later: "Klarna — betal senere",
  klarna_pay_over_time: "Klarna — del opp",
  vipps_senere: "Vipps Senere",
};

export function bnplMethodLabel(method: BnplMethod): string {
  return METHOD_LABELS[method];
}

export interface BnplConfigRow extends Omit<FrontBnplConfig, "updatedAt"> {
  label: string;
  updatedAt: string | null;
}

function rowToConfig(row: FrontBnplConfig): BnplConfigRow {
  return {
    ...row,
    label: bnplMethodLabel(row.method as BnplMethod),
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

/**
 * Returnerer alltid en full liste med alle BNPL-metoder for fronten,
 * fylt med default-rader (enabled=false) for metoder som ikke har en
 * konfig-rad ennå. Det matcher hvordan funksjons-bryter-katalogen viser
 * "ikke aktivert"-tilstander.
 */
export async function listBnplConfigForFront(frontId: string): Promise<BnplConfigRow[]> {
  await ensureBnplTables();
  let rows: FrontBnplConfig[] = [];
  try {
    rows = await db.select().from(frontBnplConfig).where(eq(frontBnplConfig.frontId, frontId));
  } catch (err) {
    logger.warn(TAG, "listBnplConfigForFront failed", { frontId, error: String(err) });
    rows = [];
  }
  const byMethod = new Map(rows.map((r) => [r.method as BnplMethod, r]));
  return BNPL_METHODS.map((m) => {
    const r = byMethod.get(m);
    if (r) return rowToConfig(r);
    return {
      id: "",
      frontId,
      method: m,
      enabled: false,
      minOrderMinor: 0,
      maxOrderMinor: 0,
      allowedSegments: [],
      minOrderLines: 0,
      installmentMonths: m === "klarna_pay_over_time" ? 6 : 0,
      updatedBy: null,
      updatedAt: null,
      label: bnplMethodLabel(m),
    } satisfies BnplConfigRow;
  });
}

export interface BnplUpsertInput {
  frontId: string;
  method: BnplMethod;
  enabled: boolean;
  minOrderMinor: number;
  maxOrderMinor: number;
  allowedSegments: string[];
  minOrderLines: number;
  installmentMonths: number;
  actorId: string | null;
}

export async function upsertBnplConfig(input: BnplUpsertInput): Promise<BnplConfigRow> {
  await ensureBnplTables();
  const existingRows = await db
    .select()
    .from(frontBnplConfig)
    .where(and(eq(frontBnplConfig.frontId, input.frontId), eq(frontBnplConfig.method, input.method)))
    .limit(1);
  const before = existingRows[0] ?? null;
  const values = {
    frontId: input.frontId,
    method: input.method,
    enabled: input.enabled,
    minOrderMinor: Math.max(0, input.minOrderMinor | 0),
    maxOrderMinor: Math.max(0, input.maxOrderMinor | 0),
    allowedSegments: input.allowedSegments.filter((s) => typeof s === "string" && s.length > 0),
    minOrderLines: Math.max(0, input.minOrderLines | 0),
    installmentMonths: Math.max(0, Math.min(60, input.installmentMonths | 0)),
    updatedBy: input.actorId,
  };
  let saved: FrontBnplConfig;
  if (before) {
    const [row] = await db
      .update(frontBnplConfig)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(frontBnplConfig.id, before.id))
      .returning();
    saved = row;
  } else {
    const [row] = await db.insert(frontBnplConfig).values(values).returning();
    saved = row;
  }
  try {
    await db.insert(frontBnplConfigEvents).values({
      frontId: input.frontId,
      method: input.method,
      action: before ? "updated" : "created",
      beforeJson: before ? (before as unknown as Record<string, unknown>) : null,
      afterJson: saved as unknown as Record<string, unknown>,
      actorId: input.actorId,
    });
  } catch (err) {
    logger.warn(TAG, "audit insert failed", { error: String(err) });
  }
  return rowToConfig(saved);
}

export interface BnplEvaluateInput {
  frontId: string;
  orderTotalMinor: number;
  orderLines?: number;
  segments?: ReadonlyArray<string>;
}

export interface BnplOption {
  method: BnplMethod;
  label: string;
  minOrderMinor: number;
  maxOrderMinor: number;
  installmentMonths: number;
  monthlyEstimateMinor: number | null;
}

/**
 * Brukes både av `resolveCheckoutPolicy` og av credit-policy-fallback for
 * å bestemme hvilke BNPL-metoder kunden faktisk kvalifiserer for.
 */
export async function evaluateBnplForCheckout(input: BnplEvaluateInput): Promise<BnplOption[]> {
  const all = await listBnplConfigForFront(input.frontId);
  const orderLines = input.orderLines ?? 0;
  const segments = input.segments ?? [];
  const out: BnplOption[] = [];
  for (const r of all) {
    if (!r.enabled) continue;
    if (r.minOrderMinor > 0 && input.orderTotalMinor < r.minOrderMinor) continue;
    if (r.maxOrderMinor > 0 && input.orderTotalMinor > r.maxOrderMinor) continue;
    if (r.minOrderLines > 0 && orderLines < r.minOrderLines) continue;
    if (r.allowedSegments.length > 0) {
      const hit = segments.some((s) => r.allowedSegments.includes(s));
      if (!hit) continue;
    }
    const months = r.installmentMonths > 0 ? r.installmentMonths : 0;
    const monthlyEstimateMinor =
      r.method === "klarna_pay_over_time" && months > 0
        ? Math.ceil(input.orderTotalMinor / months)
        : null;
    out.push({
      method: r.method as BnplMethod,
      label: r.label,
      minOrderMinor: r.minOrderMinor,
      maxOrderMinor: r.maxOrderMinor,
      installmentMonths: months,
      monthlyEstimateMinor,
    });
  }
  return out;
}

// ---------------------------------------------------------------------
// Task #836 — eksplisitt metadata-feltbygger for PSP-adaptere.
//
// Klarna/Vipps-adapterne gjør `payments.metadata = { ..., ...args.metadata }`
// for å bevare callernes metadata uten å vite om hvert felt. Det fungerer,
// men gjør at en framtidig refaktor (f.eks. allowlist eller filtrering av
// `args.metadata`) lett kan droppe `bnplMethod` uten å feile noen test —
// og dermed stille bryte `kpi-bnpl-puls`-aggregatet som leser
// `payments.metadata->>'bnplMethod'`.
//
// Denne hjelperen lar adapterne spre ett kjent felt eksplisitt (og
// validere det mot `BNPL_METHODS`) slik at persistering av kundens
// BNPL-valg er en kontrakt vi tester direkte i `bnpl.test.ts`, ikke
// en bivirkning av at `args.metadata` tilfeldigvis blir spred siste.
// ---------------------------------------------------------------------
export function bnplMetadataField(
  args: { metadata?: Record<string, unknown> | null | undefined },
): { bnplMethod?: BnplMethod } {
  const v = args?.metadata?.bnplMethod;
  if (typeof v !== "string") return {};
  if (!(BNPL_METHODS as readonly string[]).includes(v)) return {};
  return { bnplMethod: v as BnplMethod };
}

export interface BnplPulsRow {
  method: BnplMethod;
  label: string;
  count: number;
  successCount: number;
  failedCount: number;
  totalMinor: number;
}
export interface BnplPuls {
  windowDays: number;
  rows: BnplPulsRow[];
  totalCount: number;
  totalMinor: number;
}

export async function getBnplPuls(days: number): Promise<BnplPuls> {
  await ensureBnplTables();
  const win = Math.max(1, Math.min(365, days | 0));
  const since = new Date(Date.now() - win * 24 * 60 * 60 * 1000);
  const rows: BnplPulsRow[] = [];
  for (const m of BNPL_METHODS) {
    const provider = m === "vipps_senere" ? "vipps_senere" : "klarna";
    try {
      const res = await db
        .select({
          count: sql<number>`COUNT(*)::int`,
          succeeded: sql<number>`SUM(CASE WHEN status IN ('succeeded','paid','captured','refunded','partially_refunded') THEN 1 ELSE 0 END)::int`,
          failed: sql<number>`SUM(CASE WHEN status IN ('failed','psp_failed','cancelled') THEN 1 ELSE 0 END)::int`,
          total: sql<number>`COALESCE(SUM(amount), 0)::bigint`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.provider, provider),
            sql`${payments.createdAt} >= ${since.toISOString()}`,
            sql`COALESCE(${payments.metadata}->>'bnplMethod', '') = ${m}`,
          ),
        );
      const r = res[0];
      const count = Number(r?.count ?? 0);
      rows.push({
        method: m,
        label: bnplMethodLabel(m),
        count,
        successCount: Number(r?.succeeded ?? 0),
        failedCount: Number(r?.failed ?? 0),
        totalMinor: Number(r?.total ?? 0),
      });
    } catch (err) {
      logger.warn(TAG, "puls aggregate failed", { method: m, error: String(err) });
      rows.push({ method: m, label: bnplMethodLabel(m), count: 0, successCount: 0, failedCount: 0, totalMinor: 0 });
    }
  }
  const totalCount = rows.reduce((s, r) => s + r.count, 0);
  const totalMinor = rows.reduce((s, r) => s + r.totalMinor, 0);
  return { windowDays: win, rows, totalCount, totalMinor };
}

export async function listBnplAudit(frontId: string, limit = 20): Promise<Array<{
  id: string; method: string; action: string; actorId: string | null; createdAt: string;
}>> {
  await ensureBnplTables();
  try {
    const rows = await db
      .select()
      .from(frontBnplConfigEvents)
      .where(eq(frontBnplConfigEvents.frontId, frontId))
      .orderBy(desc(frontBnplConfigEvents.createdAt))
      .limit(Math.max(1, Math.min(100, limit)));
    return rows.map((r) => ({
      id: r.id,
      method: r.method,
      action: r.action,
      actorId: r.actorId,
      createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt)).toISOString(),
    }));
  } catch (err) {
    logger.warn(TAG, "listBnplAudit failed", { frontId, error: String(err) });
    return [];
  }
}
