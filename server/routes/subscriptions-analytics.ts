// Task #1869 — Aggregat-endepunkter for Abo UX-løft (MRR-movement,
// frivillig vs ufrivillig churn-split, kohort-retensjon og CLV-trend).
// Holdes i egen fil for å unngå å vokse `subscriptions-admin.ts` med
// SQL-tunge handlere — ren read-only og lett å putte cache foran.

import type { Express } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";

// Hvor mange måneder bakover vi tilbyr default. UI klemmer 1..24.
function clampMonths(input: unknown, fallback: number): number {
  const n = Number(input);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(24, Math.max(1, Math.floor(n)));
}

function clampDays(input: unknown, fallback: number): number {
  const n = Number(input);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(180, Math.max(1, Math.floor(n)));
}

export interface MrrMovementRow {
  month: string;            // YYYY-MM
  newMrrOre: number;        // nye abo som startet
  expansionMrrOre: number;  // plan-bytter / pris-økninger
  contractionMrrOre: number;// plan-bytter / pris-reduksjon
  churnMrrOre: number;      // tap fra avsluttede/utløpte abo
  netMrrOre: number;
}

export interface ChurnSplitRow {
  voluntary: number;   // status=cancelled (kunden valgte å si opp)
  involuntary: number; // status=expired ELLER siste-status='on-hold' før kansellering
  voluntaryRevenueOre: number;
  involuntaryRevenueOre: number;
}

export interface CohortRetentionCell {
  cohortMonth: string;     // YYYY-MM
  cohortSize: number;
  retained: number[];      // index 0 = mnd 0, 1 = mnd 1, …
}

export interface ClvTrendRow {
  cohortMonth: string;     // YYYY-MM (kunde startet i denne måneden)
  cohortSize: number;
  avgClvOre: number;       // snitt CLV på kunder med abo i kohorten
}

export function registerSubscriptionAnalyticsRoutes(app: Express): void {
  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/mrr-movement?months=12
  //
  // Stacked MRR-bevegelse: nye, ekspansjon, kontraksjon, churn.
  // Ekspansjon/kontraksjon hentes fra `subscription_events`-rader
  // av kind=`plan_changed`, `swap_plan` eller `price_overridden` med
  // `payload.deltaOre`. Kjør-ordren her er fail-safe — manglende
  // events gir bare 0 for de respektive seriene.
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/mrr-movement", requireAdmin, asyncHandler(async (req, res) => {
    const months = clampMonths(req.query.months, 12);

    const rows = await db.execute(sql`
      WITH months AS (
        SELECT to_char(generate_series(
          date_trunc('month', now()) - (${months - 1}::int * interval '1 month'),
          date_trunc('month', now()),
          interval '1 month'
        ), 'YYYY-MM') AS month
      ),
      starts AS (
        SELECT to_char(date_trunc('month', start_date), 'YYYY-MM') AS month,
               coalesce(sum(recurring_amount), 0)::bigint AS new_mrr
        FROM subscriptions
        WHERE engine = 'internal'
          AND start_date >= date_trunc('month', now()) - (${months - 1}::int * interval '1 month')
        GROUP BY 1
      ),
      ends AS (
        SELECT to_char(date_trunc('month', coalesce(cancelled_date, end_date)), 'YYYY-MM') AS month,
               coalesce(sum(recurring_amount), 0)::bigint AS churn_mrr
        FROM subscriptions
        WHERE engine = 'internal'
          AND status IN ('cancelled', 'expired')
          AND coalesce(cancelled_date, end_date) >= date_trunc('month', now()) - (${months - 1}::int * interval '1 month')
        GROUP BY 1
      ),
      expansion AS (
        SELECT to_char(date_trunc('month', e.created_at), 'YYYY-MM') AS month,
               coalesce(sum(case when (e.payload->>'deltaOre')::bigint > 0
                                 then (e.payload->>'deltaOre')::bigint else 0 end), 0)::bigint AS expansion_mrr,
               coalesce(sum(case when (e.payload->>'deltaOre')::bigint < 0
                                 then -(e.payload->>'deltaOre')::bigint else 0 end), 0)::bigint AS contraction_mrr
        FROM subscription_events e
        WHERE e.kind IN ('plan_changed', 'swap_plan', 'price_overridden')
          AND e.created_at >= date_trunc('month', now()) - (${months - 1}::int * interval '1 month')
          AND e.payload ? 'deltaOre'
        GROUP BY 1
      )
      SELECT m.month,
             coalesce(s.new_mrr, 0)::bigint AS new_mrr,
             coalesce(x.expansion_mrr, 0)::bigint AS expansion_mrr,
             coalesce(x.contraction_mrr, 0)::bigint AS contraction_mrr,
             coalesce(en.churn_mrr, 0)::bigint AS churn_mrr
      FROM months m
      LEFT JOIN starts s USING (month)
      LEFT JOIN ends en USING (month)
      LEFT JOIN expansion x USING (month)
      ORDER BY m.month ASC
    `);

    const out: MrrMovementRow[] = (rows.rows as Array<Record<string, unknown>>).map((r) => {
      const newMrr = Number(r.new_mrr ?? 0);
      const exp = Number(r.expansion_mrr ?? 0);
      const con = Number(r.contraction_mrr ?? 0);
      const churn = Number(r.churn_mrr ?? 0);
      return {
        month: String(r.month),
        newMrrOre: newMrr,
        expansionMrrOre: exp,
        contractionMrrOre: con,
        churnMrrOre: churn,
        netMrrOre: newMrr + exp - con - churn,
      };
    });

    res.json({ months, rows: out });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/churn-split?days=30
  //
  // Heuristikk så lenge vi ikke har en eksplisitt cancellation_reason-
  // kolonne på subscriptions:
  //   Frivillig  : status='cancelled' OG cancel_at_period_end=true
  //                (kunden valgte å si opp)
  //   Ufrivillig : status='expired' (utløpte uten betaling)
  //                ELLER status='cancelled' OG cancel_at_period_end=false
  //                (system-kansellering etter mislykket betaling)
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/churn-split", requireAdmin, asyncHandler(async (req, res) => {
    const days = clampDays(req.query.days, 30);

    const rows = await db.execute(sql`
      WITH cancelled_subs AS (
        SELECT id,
               recurring_amount,
               status,
               coalesce(cancel_at_period_end, false) AS cape
        FROM subscriptions
        WHERE engine = 'internal'
          AND status IN ('cancelled', 'expired')
          AND coalesce(cancelled_date, end_date) >= now() - (${days}::int * interval '1 day')
      )
      SELECT
        count(*) FILTER (WHERE status = 'cancelled' AND cape = true)::int AS voluntary,
        count(*) FILTER (WHERE status = 'expired' OR (status = 'cancelled' AND cape = false))::int AS involuntary,
        coalesce(sum(recurring_amount) FILTER (WHERE status = 'cancelled' AND cape = true), 0)::bigint AS voluntary_rev,
        coalesce(sum(recurring_amount) FILTER (WHERE status = 'expired' OR (status = 'cancelled' AND cape = false)), 0)::bigint AS involuntary_rev
      FROM cancelled_subs
    `);

    const r = (rows.rows[0] ?? {}) as Record<string, unknown>;
    const out: ChurnSplitRow = {
      voluntary: Number(r.voluntary ?? 0),
      involuntary: Number(r.involuntary ?? 0),
      voluntaryRevenueOre: Number(r.voluntary_rev ?? 0),
      involuntaryRevenueOre: Number(r.involuntary_rev ?? 0),
    };
    res.json({ days, ...out });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/cohort-retention?months=6
  //
  // Klassisk kohort-tabell: hver rad er én start-måned. `retained[i]`
  // er antall abo i kohorten som fortsatt var aktive eller hadde
  // forrige fornying i måned `i` etter start-måneden.
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/cohort-retention", requireAdmin, asyncHandler(async (req, res) => {
    const months = clampMonths(req.query.months, 6);

    const rows = await db.execute(sql`
      WITH cohorts AS (
        SELECT id,
               date_trunc('month', start_date)::date AS cohort_month,
               coalesce(cancelled_date, end_date) AS ended_at
        FROM subscriptions
        WHERE engine = 'internal'
          AND start_date IS NOT NULL
          AND start_date >= date_trunc('month', now()) - (${months - 1}::int * interval '1 month')
      ),
      months_grid AS (
        SELECT generate_series(0, ${months - 1}::int) AS m_offset
      ),
      retention AS (
        SELECT c.cohort_month,
               g.m_offset,
               count(*) FILTER (
                 WHERE c.ended_at IS NULL
                    OR c.ended_at >= c.cohort_month + (g.m_offset * interval '1 month')
               )::int AS retained
        FROM cohorts c
        CROSS JOIN months_grid g
        WHERE c.cohort_month + (g.m_offset * interval '1 month') <= now()
        GROUP BY 1, 2
      ),
      sizes AS (
        SELECT cohort_month, count(*)::int AS cohort_size
        FROM cohorts
        GROUP BY 1
      )
      SELECT to_char(s.cohort_month, 'YYYY-MM') AS cohort_month,
             s.cohort_size,
             coalesce(array_agg(r.retained ORDER BY r.m_offset)
                        FILTER (WHERE r.m_offset IS NOT NULL), '{}'::int[]) AS retained
      FROM sizes s
      LEFT JOIN retention r USING (cohort_month)
      GROUP BY s.cohort_month, s.cohort_size
      ORDER BY s.cohort_month ASC
    `);

    const out: CohortRetentionCell[] = (rows.rows as Array<Record<string, unknown>>).map((r) => ({
      cohortMonth: String(r.cohort_month),
      cohortSize: Number(r.cohort_size ?? 0),
      retained: Array.isArray(r.retained) ? (r.retained as unknown[]).map((v) => Number(v ?? 0)) : [],
    }));
    res.json({ months, rows: out });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/clv-trend?months=12
  //
  // Snitt-CLV per kohort-måned (basert på subscription start-month).
  // Trekker fra `customers.clv` for kunder som har abo som startet i
  // kohorten — speiler hvordan "abo-kunder" tjener over tid.
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/clv-trend", requireAdmin, asyncHandler(async (req, res) => {
    const months = clampMonths(req.query.months, 12);

    const rows = await db.execute(sql`
      WITH cohorts AS (
        SELECT DISTINCT
               c.id AS customer_id,
               coalesce(c.clv, 0)::bigint AS clv,
               to_char(date_trunc('month', s.start_date), 'YYYY-MM') AS cohort_month
        FROM subscriptions s
        JOIN customers c ON c.id = s.customer_id
        WHERE s.engine = 'internal'
          AND s.start_date IS NOT NULL
          AND s.start_date >= date_trunc('month', now()) - (${months - 1}::int * interval '1 month')
      )
      SELECT cohort_month,
             count(*)::int AS cohort_size,
             coalesce(round(avg(clv))::bigint, 0) AS avg_clv
      FROM cohorts
      GROUP BY cohort_month
      ORDER BY cohort_month ASC
    `);

    const out: ClvTrendRow[] = (rows.rows as Array<Record<string, unknown>>).map((r) => ({
      cohortMonth: String(r.cohort_month),
      cohortSize: Number(r.cohort_size ?? 0),
      avgClvOre: Number(r.avg_clv ?? 0),
    }));
    res.json({ months, rows: out });
  }));
}
