// Task #1869 — Aggregat-endepunkter for Abo UX-løft (MRR-movement,
// frivillig vs ufrivillig churn-split, kohort-retensjon og CLV-trend).
// Holdes i egen fil for å unngå å vokse `subscriptions-admin.ts` med
// SQL-tunge handlere — ren read-only og lett å putte cache foran.

import type { Express } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { processSubscriptionMrrSnapshot } from "../scheduler/subscription-mrr-snapshot";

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

  // ---------------------------------------------------------------
  // GET /api/admin/analytics/mrr
  //   ?months=12          (default 12; overstyres av from+to)
  //   &from=YYYY-MM-DD    (eksplisitt start-dato; krever også to=)
  //   &to=YYYY-MM-DD      (eksplisitt slutt-dato; krever også from=)
  //   &planId=<id>        (filtrer til én plan)
  //
  // Task #3142 — MRR-dashboard med Activation/Expansion/Contraction.
  // Aggregerer subscription_mrr_snapshots og returnerer:
  //   - series: månedlig MRR-bevegelse (aggregert fra daglige snapshots)
  //   - kpis:   Total MRR, ARR, vekstrate, aktive abonnenter, churn rate,
  //             snitt MRR per kunde, estimert LTV
  //   - plans:  drilldown per plan (siste snapshotdato i perioden)
  // ---------------------------------------------------------------
  app.get("/api/admin/analytics/mrr", requireAdmin, asyncHandler(async (req, res) => {
    const planId = typeof req.query.planId === "string" && req.query.planId ? req.query.planId : null;

    // Dato-range: eksplisitt from+to har forrang over months.
    let fromStr: string;
    let toStr: string;
    let months: number;

    const qFrom = typeof req.query.from === "string" ? req.query.from : null;
    const qTo   = typeof req.query.to   === "string" ? req.query.to   : null;

    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    if (qFrom && qTo && ISO_DATE_RE.test(qFrom) && ISO_DATE_RE.test(qTo) && qFrom <= qTo) {
      fromStr = qFrom;
      toStr   = qTo;
      // Approksimert antall måneder for KPI-kontekst.
      const diffMs = new Date(toStr).getTime() - new Date(fromStr).getTime();
      months = Math.max(1, Math.round(diffMs / (30 * 24 * 3600 * 1000)));
    } else {
      months = clampMonths(req.query.months ?? 12, 12);
      const toDate   = new Date();
      const fromDate = new Date(toDate);
      fromDate.setMonth(fromDate.getMonth() - (months - 1));
      fromDate.setDate(1);
      fromStr = fromDate.toISOString().split("T")[0];
      toStr   = toDate.toISOString().split("T")[0];
    }

    // Månedlige serier fra snapshots (aggregert pr. YYYY-MM).
    // Serierader:
    //   existing_mrr = SISTE DAG i måneden (tilstandsverdi — summering ville blåst opp ~30x).
    //   aktiverings-/ekspansjons-/kontraksjon-/churn-buckets = SUM (disse er flyt-verdier).
    //   active_count = SISTE DAG i måneden.
    //
    // planId = null  → bruk aggregat-rader (plan_id IS NULL)
    // planId = <id>  → bruk per-plan-rader (plan_id = planId) — aggregat-rader inkluderes IKKE
    const planColFilter = planId
      ? sql`AND plan_id = ${planId}`
      : sql`AND plan_id IS NULL`;

    const seriesRows = await db.execute(sql`
      WITH last_day_per_month AS (
        SELECT DISTINCT ON (to_char(date::date, 'YYYY-MM'))
          to_char(date::date, 'YYYY-MM') AS month,
          existing_mrr_ore,
          active_count
        FROM subscription_mrr_snapshots
        WHERE date >= ${fromStr}
          AND date <= ${toStr}
          ${planColFilter}
        ORDER BY to_char(date::date, 'YYYY-MM'), date DESC
      ),
      flows AS (
        SELECT
          to_char(date::date, 'YYYY-MM') AS month,
          SUM(activation_mrr_ore)::bigint  AS activation_mrr,
          SUM(expansion_mrr_ore)::bigint   AS expansion_mrr,
          SUM(contraction_mrr_ore)::bigint AS contraction_mrr,
          SUM(churn_mrr_ore)::bigint       AS churn_mrr
        FROM subscription_mrr_snapshots
        WHERE date >= ${fromStr}
          AND date <= ${toStr}
          ${planColFilter}
        GROUP BY 1
      )
      SELECT
        l.month,
        l.existing_mrr_ore::bigint             AS existing_mrr,
        l.active_count::int                    AS active_count,
        COALESCE(f.activation_mrr,  0)         AS activation_mrr,
        COALESCE(f.expansion_mrr,   0)         AS expansion_mrr,
        COALESCE(f.contraction_mrr, 0)         AS contraction_mrr,
        COALESCE(f.churn_mrr,       0)         AS churn_mrr
      FROM last_day_per_month l
      LEFT JOIN flows f USING (month)
      ORDER BY l.month ASC
    `);

    // KPIs: siste dag i perioden, respekterer planId-filter.
    const latestRows = await db.execute(sql`
      SELECT
        existing_mrr_ore + activation_mrr_ore + expansion_mrr_ore AS total_mrr_ore,
        existing_mrr_ore,
        activation_mrr_ore,
        expansion_mrr_ore,
        contraction_mrr_ore,
        churn_mrr_ore,
        active_count
      FROM subscription_mrr_snapshots
      WHERE date <= ${toStr}
        ${planColFilter}
      ORDER BY date DESC
      LIMIT 1
    `);

    // Nest-siste snapshot for vekstrate (en måned tilbake fra siste snapshot).
    const prevRows = await db.execute(sql`
      SELECT
        existing_mrr_ore + activation_mrr_ore + expansion_mrr_ore AS total_mrr_ore
      FROM subscription_mrr_snapshots
      WHERE date < (
        SELECT MAX(date) FROM subscription_mrr_snapshots
        WHERE date <= ${toStr}
          ${planColFilter}
      )
      ${planColFilter}
      ORDER BY date DESC
      LIMIT 1
    `);

    // Drilldown per plan (siste snapshot per plan i perioden).
    // Ignoreres når planId er satt (bruker da series + KPIs for den planen).
    const planRows = planId
      ? { rows: [] }
      : await db.execute(sql`
          SELECT DISTINCT ON (plan_id)
            plan_id,
            plan_name,
            active_count,
            existing_mrr_ore + activation_mrr_ore + expansion_mrr_ore AS mrr_ore,
            activation_mrr_ore,
            expansion_mrr_ore,
            contraction_mrr_ore,
            churn_mrr_ore,
            date
          FROM subscription_mrr_snapshots
          WHERE plan_id IS NOT NULL
            AND date >= ${fromStr}
            AND date <= ${toStr}
          ORDER BY plan_id, date DESC
        `);

    // Sparkline-data: siste 8 måneder netMRR per plan (flyt-verdier summert per måned).
    const sparklineRows = planId
      ? { rows: [] }
      : await db.execute(sql`
          SELECT
            plan_id,
            to_char(date::date, 'YYYY-MM') AS month,
            SUM(activation_mrr_ore + expansion_mrr_ore - contraction_mrr_ore - churn_mrr_ore)::bigint AS net_mrr
          FROM subscription_mrr_snapshots
          WHERE plan_id IS NOT NULL
            AND date >= (date_trunc('month', now()) - interval '7 months')::date
          GROUP BY plan_id, month
          ORDER BY plan_id, month ASC
        `);

    const sparklineMap = new Map<string, number[]>();
    for (const row of sparklineRows.rows as Array<Record<string, unknown>>) {
      const pid = String(row.plan_id ?? "");
      const net = Number(row.net_mrr ?? 0);
      if (!sparklineMap.has(pid)) sparklineMap.set(pid, []);
      sparklineMap.get(pid)!.push(net);
    }

    // Fallback: hvis ingen snapshots, les direkte fra subscriptions-tabellen.
    let latestMrr = 0;
    let latestActiveCount = 0;
    let latestChurnOre = 0;
    if (latestRows.rows.length === 0) {
      const liveRows = await db.execute(sql`
        SELECT
          COALESCE(SUM(recurring_amount), 0)::bigint AS mrr_ore,
          COUNT(*)::int AS active_count
        FROM subscriptions
        WHERE engine = 'internal'
          AND status IN ('active', 'trialing', 'past_due')
      `);
      const lr = (liveRows.rows[0] ?? {}) as Record<string, unknown>;
      latestMrr = Number(lr.mrr_ore ?? 0);
      latestActiveCount = Number(lr.active_count ?? 0);
    } else {
      const lr = (latestRows.rows[0] ?? {}) as Record<string, unknown>;
      latestMrr = Number(lr.total_mrr_ore ?? 0);
      latestActiveCount = Number(lr.active_count ?? 0);
      latestChurnOre = Number(lr.churn_mrr_ore ?? 0);
    }

    const prevMrr = prevRows.rows.length > 0
      ? Number((prevRows.rows[0] as Record<string, unknown>).total_mrr_ore ?? 0)
      : 0;

    const arr = latestMrr * 12;
    const growthRate = prevMrr > 0 ? ((latestMrr - prevMrr) / prevMrr) * 100 : 0;
    const avgMrrPerCustomer = latestActiveCount > 0 ? latestMrr / latestActiveCount : 0;
    // Churn rate = churn MRR / forrige periode MRR. Fallback fra aktiv MRR.
    const churnRate = latestMrr > 0 && latestChurnOre > 0 ? (latestChurnOre / latestMrr) * 100 : 0;
    const estimatedLtv = churnRate > 0 ? avgMrrPerCustomer / (churnRate / 100) : 0;

    const series = (seriesRows.rows as Array<Record<string, unknown>>).map((r) => ({
      month: String(r.month),
      existingMrrOre: Number(r.existing_mrr ?? 0),
      activationMrrOre: Number(r.activation_mrr ?? 0),
      expansionMrrOre: Number(r.expansion_mrr ?? 0),
      contractionMrrOre: Number(r.contraction_mrr ?? 0),
      churnMrrOre: Number(r.churn_mrr ?? 0),
      activeCount: Number(r.active_count ?? 0),
      netMrrOre: Number(r.activation_mrr ?? 0) + Number(r.expansion_mrr ?? 0) - Number(r.contraction_mrr ?? 0) - Number(r.churn_mrr ?? 0),
    }));

    // Beregn datadeknings-informasjon: hvilke måneder i det forespurte
    // vinduet mangler snapshot-data. En måned regnes som «dekket» når den
    // finnes i series-raden (dvs. at det finnes minst ett snapshot den måneden).
    const coveredMonthsSet = new Set(series.map((r) => r.month));
    const allRequestedMonths: string[] = [];
    {
      const cursor = new Date(fromStr + "T00:00:00Z");
      cursor.setUTCDate(1);
      const end = new Date(toStr + "T00:00:00Z");
      while (cursor <= end) {
        allRequestedMonths.push(cursor.toISOString().slice(0, 7));
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      }
    }
    const missingMonths = allRequestedMonths.filter((m) => !coveredMonthsSet.has(m));
    const dataCompleteness = {
      requestedMonths: allRequestedMonths.length,
      coveredMonths: coveredMonthsSet.size,
      missingMonths,
      isComplete: missingMonths.length === 0,
    };

    const plans = (planRows.rows as Array<Record<string, unknown>>).map((r) => {
      const pid = String(r.plan_id ?? "");
      return {
        planId: pid,
        planName: r.plan_name ? String(r.plan_name) : pid,
        activeCount: Number(r.active_count ?? 0),
        mrrOre: Number(r.mrr_ore ?? 0),
        activationMrrOre: Number(r.activation_mrr_ore ?? 0),
        expansionMrrOre: Number(r.expansion_mrr_ore ?? 0),
        contractionMrrOre: Number(r.contraction_mrr_ore ?? 0),
        churnMrrOre: Number(r.churn_mrr_ore ?? 0),
        date: String(r.date ?? ""),
        sparkline: (sparklineMap.get(pid) ?? []).slice(-8),
      };
    });

    res.json({
      months,
      from: fromStr,
      to: toStr,
      series,
      plans,
      dataCompleteness,
      kpis: {
        totalMrrOre: latestMrr,
        arrOre: arr,
        growthRatePct: Number(growthRate.toFixed(2)),
        activeSubscribers: latestActiveCount,
        churnRatePct: Number(churnRate.toFixed(2)),
        avgMrrPerCustomerOre: Math.round(avgMrrPerCustomer),
        estimatedLtvOre: Math.round(estimatedLtv),
      },
    });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/cancellation-survey/export?days=90
  //
  // Task #3175 — eksporter rådata som CSV for støtte-stab.
  // Kolonner: date, reason, free_text, saved_by, subscription_id
  // Filnavn inkluderer periode og dagens dato.
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/cancellation-survey/export", requireAdmin, asyncHandler(async (req, res) => {
    const days = clampDays(req.query.days, 90);
    const tenantId = (req as { tenantContext?: { tenantId: string } | null }).tenantContext?.tenantId ?? null;
    const tenantFilter = tenantId ? sql`AND tenant_id = ${tenantId}` : sql``;

    const rows = await db.execute(sql`
      SELECT created_at, reason, free_text, saved_by, subscription_id
      FROM subscription_cancellation_responses
      WHERE created_at >= now() - (${days}::int * interval '1 day')
        ${tenantFilter}
      ORDER BY created_at DESC
    `);

    const today = new Date().toISOString().split("T")[0];
    const filename = `kansellering-survey-${days}d-${today}.csv`;

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    const escapeCell = (v: unknown): string => {
      if (v === null || v === undefined) return "";
      const s = String(v);
      if (s.includes('"') || s.includes(",") || s.includes("\n") || s.includes("\r")) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const header = ["date", "reason", "free_text", "saved_by", "subscription_id"];
    res.write(header.join(",") + "\r\n");

    for (const r of rows.rows as Array<Record<string, unknown>>) {
      const line = [
        escapeCell(r.created_at ? String(r.created_at).slice(0, 10) : ""),
        escapeCell(r.reason),
        escapeCell(r.free_text),
        escapeCell(r.saved_by),
        escapeCell(r.subscription_id),
      ].join(",");
      res.write(line + "\r\n");
    }

    res.end();
  }));

  // GET /api/admin/subscriptions/cancellation-survey?days=90
  //
  // Task #3141 — aggregert rapport: reason-fordeling + frekstekst-liste.
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/cancellation-survey", requireAdmin, asyncHandler(async (req, res) => {
    const days = clampDays(req.query.days, 90);
    // Task #3141 — tenant-isolasjon: scope til adminens tenant hvis tilgjengelig.
    const tenantId = (req as { tenantContext?: { tenantId: string } | null }).tenantContext?.tenantId ?? null;
    const tenantFilter = tenantId ? sql`AND tenant_id = ${tenantId}` : sql``;

    const reasonRows = await db.execute(sql`
      SELECT reason, count(*)::int AS count
      FROM subscription_cancellation_responses
      WHERE created_at >= now() - (${days}::int * interval '1 day')
        ${tenantFilter}
      GROUP BY reason
      ORDER BY count DESC
    `);

    const freeTextRows = await db.execute(sql`
      SELECT id, subscription_id, customer_id, reason, free_text, saved_by, created_at
      FROM subscription_cancellation_responses
      WHERE free_text IS NOT NULL
        AND free_text <> ''
        AND created_at >= now() - (${days}::int * interval '1 day')
        ${tenantFilter}
      ORDER BY created_at DESC
      LIMIT 200
    `);

    const savedByRows = await db.execute(sql`
      SELECT saved_by, count(*)::int AS count
      FROM subscription_cancellation_responses
      WHERE created_at >= now() - (${days}::int * interval '1 day')
        ${tenantFilter}
      GROUP BY saved_by
    `);

    res.json({
      days,
      reasonDistribution: (reasonRows.rows as Array<Record<string, unknown>>).map((r) => ({
        reason: String(r.reason),
        count: Number(r.count ?? 0),
      })),
      freeTextResponses: (freeTextRows.rows as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        subscriptionId: String(r.subscription_id),
        customerId: r.customer_id ? String(r.customer_id) : null,
        reason: String(r.reason),
        freeText: String(r.free_text),
        savedBy: String(r.saved_by),
        createdAt: String(r.created_at),
      })),
      savedByDistribution: (savedByRows.rows as Array<Record<string, unknown>>).map((r) => ({
        savedBy: String(r.saved_by),
        count: Number(r.count ?? 0),
      })),
    });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/:subscriptionId/cancellation-survey
  //
  // Task #3165 — hent kansellerings-survey-svar for ett spesifikt abonnement.
  // Bruker subscriptionId som primær oppslag (unique index i tabellen).
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/:subscriptionId/cancellation-survey", requireAdmin, asyncHandler(async (req, res) => {
    const { subscriptionCancellationResponses } = await import("@shared/schema");
    const { eq, and } = await import("drizzle-orm");
    const tenantId = (req as { tenantContext?: { tenantId: string } | null }).tenantContext?.tenantId ?? null;
    const conditions = [eq(subscriptionCancellationResponses.subscriptionId, req.params.subscriptionId)];
    if (tenantId) conditions.push(eq(subscriptionCancellationResponses.tenantId, tenantId));
    const rows = await db
      .select()
      .from(subscriptionCancellationResponses)
      .where(and(...conditions))
      .limit(1);
    res.json({ response: rows[0] ?? null });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/cancellation-survey/customer/:customerId
  //
  // Task #3141 — vis kansellerings-svar for én spesifikk kunde.
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/cancellation-survey/customer/:customerId", requireAdmin, asyncHandler(async (req, res) => {
    const { subscriptionCancellationResponses } = await import("@shared/schema");
    const { eq, and } = await import("drizzle-orm");
    const tenantId = (req as { tenantContext?: { tenantId: string } | null }).tenantContext?.tenantId ?? null;
    const conditions = [eq(subscriptionCancellationResponses.customerId, req.params.customerId)];
    if (tenantId) conditions.push(eq(subscriptionCancellationResponses.tenantId, tenantId));
    const rows = await db
      .select()
      .from(subscriptionCancellationResponses)
      .where(and(...conditions))
      .orderBy(subscriptionCancellationResponses.createdAt);
    res.json({ responses: rows });
  }));

  // ---------------------------------------------------------------
  // GET /api/admin/subscriptions/cancellation-ai-summary?tenantId=...
  //
  // Task #3141 — returnerer siste ukentlige Claude-summary for tenant.
  // Task #3162 — inkluderer recentResponseCount (fritekst-svar siden forrige analyse).
  // ---------------------------------------------------------------
  app.get("/api/admin/subscriptions/cancellation-ai-summary", requireAdmin, asyncHandler(async (req, res) => {
    const { getSystemSetting } = await import("../storage/fronts");
    const contextTenantId = (req as { tenantContext?: { tenantId: string } | null }).tenantContext?.tenantId;
    const tenantId = contextTenantId ?? "matrixcore";
    const key = `cancellation_survey_ai_summary_${tenantId}`;
    const summary = await getSystemSetting<{ suggestions: string[]; generatedAt: string; basedOn: number }>(key);

    const since = summary ? new Date(summary.generatedAt).toISOString() : new Date(0).toISOString();
    const countResult = await db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
      FROM subscription_cancellation_responses
      WHERE tenant_id = ${tenantId}
        AND free_text IS NOT NULL
        AND free_text <> ''
        AND created_at >= ${since}
    `);
    const rawCount = (countResult as unknown as { rows: { count: number }[] }).rows;
    const recentResponseCount: number = rawCount[0]?.count ?? 0;

    res.json({ summary: summary ?? null, recentResponseCount });
  }));

  // ---------------------------------------------------------------
  // POST /api/admin/subscriptions/cancellation-ai-summary/trigger
  //
  // Task #3162 — manuell trigger av AI-analyse for nåværende tenant.
  // ---------------------------------------------------------------
  app.post("/api/admin/subscriptions/cancellation-ai-summary/trigger", requireAdmin, asyncHandler(async (req, res) => {
    const { getSystemSetting } = await import("../storage/fronts");
    const { runCancellationSurveySummaryForTenant } = await import("../scheduler/cancellation-survey-summary");
    const contextTenantId = (req as { tenantContext?: { tenantId: string } | null }).tenantContext?.tenantId;
    const tenantId = contextTenantId ?? "matrixcore";

    // Bruk siste analyse-tidspunkt som `since`, slik at triggeren dekker samme
    // periode som recentResponseCount — all historikk (epoch) hvis ingen analyse finnes.
    const key = `cancellation_survey_ai_summary_${tenantId}`;
    const existing = await getSystemSetting<{ generatedAt: string }>(key);
    const since = existing ? new Date(existing.generatedAt) : undefined;

    await runCancellationSurveySummaryForTenant(tenantId, since);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------
  // POST /api/admin/analytics/mrr/backfill?months=12
  //
  // Task #3146 — Fyll MRR-grafen med historiske data.
  // Beregner ett snapshot per månedsslutt for de siste N månedene
  // + ett snapshot for i dag. Idempotent — trygt å kjøre flere ganger
  // (processSubscriptionMrrSnapshot sletter og re-skriver pr. dag).
  //
  // Strategi: ett datapunkt per måned (siste dag i måneden, eller
  // i dag for inneværende måned). Dette gir nøyaktig N datapunkter
  // og er langt raskere enn ett kall per dag.
  // ---------------------------------------------------------------
  app.post("/api/admin/analytics/mrr/backfill", requireAdmin, asyncHandler(async (req, res) => {
    const months = clampMonths(req.query.months ?? 12, 12);

    // Bygg liste over datoer: siste dag i hver av de siste N-1 månedene + i dag.
    const dates: string[] = [];
    const now = new Date();

    for (let i = months - 1; i >= 1; i--) {
      // Siste dag i måneden `i` måneder tilbake.
      const d = new Date(now.getFullYear(), now.getMonth() - i + 1, 0); // dag 0 = siste dag forrige måned
      dates.push(d.toISOString().split("T")[0]);
    }
    // I dag som siste datapunkt.
    dates.push(now.toISOString().split("T")[0]);

    const total = dates.length;
    const results: Array<{ date: string; planCount: number }> = [];
    const errors: Array<{ date: string; error: string }> = [];

    // Stream fremgang via Server-Sent Events.
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    for (let idx = 0; idx < dates.length; idx++) {
      const date = dates[idx];
      try {
        const snap = await processSubscriptionMrrSnapshot(new Date(date + "T12:00:00Z"));
        results.push({ date: snap.date, planCount: snap.planCount });
      } catch (err) {
        errors.push({ date, error: err instanceof Error ? err.message : String(err) });
      }
      const done = idx + 1;
      res.write(`data: ${JSON.stringify({ type: "progress", done, total })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({
      type: "done",
      months,
      snapshotsWritten: results.length,
      snapshotsFailed: errors.length,
      results,
      errors,
    })}\n\n`);
    res.end();
  }));
}
