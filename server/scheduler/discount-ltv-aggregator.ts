// Task #1966 — Aggregat for "rabatt-koder vs. LTV per kunde".
//
// Kjører fra runHourlyTasks (idempotent, billig SELECT). Beregner
// snitt-LTV (sum av alle ordre-verdier ØRE pr kunde) for kunder som
// noensinne har brukt en gitt kode, sammenlignet med snitt-LTV for
// kunder som ALDRI har brukt en kode på samme front. Cachen lagres
// i `system_settings` under `DISCOUNT_LTV_CACHE` slik at admin-LTV-
// rapporten kan rendre instant.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { setSystemSetting } from "../storage/fronts";
import { logger } from "../logger";

export interface DiscountLtvRow {
  discountCodeId: string;
  code: string;
  frontId: string | null;
  customers: number;
  totalRevenueOre: number;
  avgLtvOre: number;
  baselineAvgLtvOre: number;
  upliftPct: number; // (avg - baseline) / baseline * 100, 0 hvis baseline 0
  // Task #1966 — Retention-rate: andelen av redeemers som har lagt
  // MINST én ordre etter sin første rabatt-innløsning. 0..1.
  retentionRate: number;
  baselineRetentionRate: number;
}

export interface DiscountLtvCachePayload {
  generatedAt: string;
  /** Vinduet aggregatet er regnet over (måneder). */
  windowMonths: number;
  rows: DiscountLtvRow[];
}

// Task #1966 — Spec sier 12-måneders LTV-vindu. Vi parameteriserer via
// konstant så det er enkelt å justere ved senere kalibrering.
const WINDOW_MONTHS = 12;

export async function processDiscountLtvAggregation(): Promise<DiscountLtvCachePayload> {
  try {
    // 1) Per-kode-LTV på 12-måneders vindu + retention-rate.
    //    `redeemers` plukker første-innløsnings-tidspunkt pr (kode,
    //    kunde) for retention-beregning. `per_customer` summerer
    //    ordre-verdi i 12-mnd-vinduet f.o.m. første innløsning.
    //    `retained` markerer redeemers med MINST én ordre etter første
    //    innløsning (samme front-scope som koden).
    const perCodeRes = await db.execute<{
      discount_code_id: string;
      code: string;
      front_id: string | null;
      customers: string | number;
      total_revenue_ore: string | number;
      retained: string | number;
    }>(sql`
      WITH redeemers AS (
        SELECT u.discount_code_id, u.customer_id, u.front_id,
               MIN(u.created_at) AS first_redeemed_at
          FROM discount_code_uses u
         WHERE u.status = 'active' AND u.customer_id IS NOT NULL
         GROUP BY u.discount_code_id, u.customer_id, u.front_id
      ),
      per_customer AS (
        SELECT r.discount_code_id, r.customer_id, r.front_id,
               r.first_redeemed_at,
               COALESCE(SUM(o.order_value), 0)::bigint AS rev,
               COUNT(o.id) FILTER (WHERE o.created_at > r.first_redeemed_at) AS later_orders
          FROM redeemers r
          LEFT JOIN orders o
            ON o.customer_id = r.customer_id
           AND (r.front_id IS NULL OR o.front_id = r.front_id)
           AND o.status = 'completed'
           AND o.created_at >= r.first_redeemed_at
           AND o.created_at < r.first_redeemed_at + INTERVAL '${sql.raw(String(WINDOW_MONTHS))} months'
         GROUP BY r.discount_code_id, r.customer_id, r.front_id, r.first_redeemed_at
      )
      SELECT pc.discount_code_id,
             dc.code,
             dc.front_id,
             COUNT(*)::bigint                               AS customers,
             SUM(pc.rev)::bigint                            AS total_revenue_ore,
             COUNT(*) FILTER (WHERE later_orders > 0)::bigint AS retained
        FROM per_customer pc
        JOIN discount_codes dc ON dc.id = pc.discount_code_id
       GROUP BY pc.discount_code_id, dc.code, dc.front_id
       ORDER BY SUM(pc.rev) DESC
       LIMIT 200
    `);

    // 2) Baseline pr front: snitt-LTV (12 mnd fra første ordre) +
    //    retention-rate for kunder som ALDRI har brukt en rabatt-kode.
    const baselineRes = await db.execute<{
      front_id: string | null;
      avg_ore: string | number;
      retention_rate: string | number;
    }>(sql`
      WITH discount_customers AS (
        SELECT DISTINCT customer_id FROM discount_code_uses
         WHERE customer_id IS NOT NULL AND status = 'active'
      ),
      first_orders AS (
        SELECT o.customer_id, MIN(o.created_at) AS first_at, o.front_id
          FROM orders o
         WHERE o.status = 'completed' AND o.customer_id IS NOT NULL
           AND o.customer_id NOT IN (SELECT customer_id FROM discount_customers)
         GROUP BY o.customer_id, o.front_id
      ),
      per_customer AS (
        SELECT f.front_id, f.customer_id, f.first_at,
               COALESCE(SUM(o.order_value), 0)::bigint AS rev,
               COUNT(o.id) FILTER (WHERE o.created_at > f.first_at) AS later_orders
          FROM first_orders f
          LEFT JOIN orders o
            ON o.customer_id = f.customer_id
           AND o.front_id = f.front_id
           AND o.status = 'completed'
           AND o.created_at >= f.first_at
           AND o.created_at < f.first_at + INTERVAL '${sql.raw(String(WINDOW_MONTHS))} months'
         GROUP BY f.front_id, f.customer_id, f.first_at
      )
      SELECT front_id,
             COALESCE(AVG(rev), 0)::bigint AS avg_ore,
             COALESCE(
               (COUNT(*) FILTER (WHERE later_orders > 0))::numeric
               / NULLIF(COUNT(*), 0),
               0
             )::float AS retention_rate
        FROM per_customer
       GROUP BY front_id
    `);

    const baselineByFront = new Map<string | null, { avgOre: number; retention: number }>();
    const baselineRows = (baselineRes as { rows?: Array<{ front_id: string | null; avg_ore: string | number; retention_rate: string | number }> }).rows ?? [];
    for (const r of baselineRows) {
      baselineByFront.set(r.front_id ?? null, {
        avgOre: Number(r.avg_ore ?? 0),
        retention: Number(r.retention_rate ?? 0),
      });
    }
    // Global baseline = snitt av per-front-baselines når koden er global.
    const globalBaselineAvg = baselineRows.length === 0
      ? 0
      : Math.round(baselineRows.reduce((a, r) => a + Number(r.avg_ore ?? 0), 0) / baselineRows.length);
    const globalBaselineRetention = baselineRows.length === 0
      ? 0
      : baselineRows.reduce((a, r) => a + Number(r.retention_rate ?? 0), 0) / baselineRows.length;

    const codeRows = (perCodeRes as { rows?: Array<{ discount_code_id: string; code: string; front_id: string | null; customers: string | number; total_revenue_ore: string | number; retained: string | number }> }).rows ?? [];
    const rows: DiscountLtvRow[] = codeRows.map((r) => {
      const customers = Number(r.customers ?? 0);
      const totalRevenueOre = Number(r.total_revenue_ore ?? 0);
      const retained = Number(r.retained ?? 0);
      const avgLtvOre = customers > 0 ? Math.round(totalRevenueOre / customers) : 0;
      const retentionRate = customers > 0 ? Math.round((retained / customers) * 1000) / 1000 : 0;
      const baseline = r.front_id ? baselineByFront.get(r.front_id) : undefined;
      const baselineAvgLtvOre = baseline?.avgOre ?? globalBaselineAvg;
      const baselineRetentionRate = baseline?.retention ?? globalBaselineRetention;
      const upliftPct = baselineAvgLtvOre > 0
        ? Math.round(((avgLtvOre - baselineAvgLtvOre) / baselineAvgLtvOre) * 1000) / 10
        : 0;
      return {
        discountCodeId: r.discount_code_id,
        code: r.code,
        frontId: r.front_id ?? null,
        customers,
        totalRevenueOre,
        avgLtvOre,
        baselineAvgLtvOre,
        upliftPct,
        retentionRate,
        baselineRetentionRate: Math.round(baselineRetentionRate * 1000) / 1000,
      };
    });

    const payload: DiscountLtvCachePayload = {
      generatedAt: new Date().toISOString(),
      windowMonths: WINDOW_MONTHS,
      rows,
    };
    await setSystemSetting("DISCOUNT_LTV_CACHE", payload);
    logger.info("DiscountLtv", `Aggregert LTV for ${rows.length} koder`);
    return payload;
  } catch (err) {
    logger.warn("DiscountLtv", "Aggregat feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { generatedAt: new Date().toISOString(), windowMonths: WINDOW_MONTHS, rows: [] };
  }
}
