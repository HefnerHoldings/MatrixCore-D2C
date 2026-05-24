// Task #3142 — Daglig MRR-bevegelse-snapshot for abonnements-dashboard.
//
// Korrekt MRR-waterfall per dag:
//
//   Closing MRR = Σ recurring_amount for aktive abonnenter i dag
//   Activation  = Σ recurring_amount for ABO som startet i dag (start_date = today)
//   Churn       = Σ recurring_amount for ABO som sluttet i dag (coalesce(cancelled_date, end_date) = today)
//   Expansion   = Σ positive deltaOre fra subscription_events i dag (plan_changed/swap_plan/price_overridden)
//   Contraction = Σ abs(negative deltaOre) fra subscription_events i dag
//   Existing    = Closing MRR − Activation + Churn − Expansion + Contraction
//               (= Opening MRR = stabil MRR som ikke endret seg i dag)
//
// Idempotent: sletter og re-skriver alle rader for `today` pr. kjøring.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

interface PlanBucket {
  planId: string | null;
  planName: string | null;
  existing: number;
  activation: number;
  expansion: number;
  contraction: number;
  churn: number;
  activeCount: number;
}

interface SnapResult {
  date: string;
  planCount: number;
  totalActivation: number;
  totalExisting: number;
  totalExpansion: number;
  totalContraction: number;
  totalChurn: number;
}

function ensurePlan(
  map: Map<string, PlanBucket>,
  planId: string | null,
  planName: string | null,
): PlanBucket {
  const key = planId ?? "__null__";
  if (!map.has(key)) {
    map.set(key, {
      planId, planName,
      existing: 0, activation: 0, expansion: 0, contraction: 0, churn: 0, activeCount: 0,
    });
  }
  return map.get(key)!;
}

export async function processSubscriptionMrrSnapshot(refDate?: Date): Promise<SnapResult> {
  const today = (refDate ?? new Date()).toISOString().split("T")[0];

  // ─── 1. Aktive abonnenter i dag, aggregert per plan ───────────────────────
  // Korrekt predikat: startet <= today AND (ikke avsluttet ennå ELLER avsluttet ETTER today).
  const activeTodayRows = (await db.execute<{
    plan_id: string | null;
    plan_name: string | null;
    total_mrr: number;
    active_count: number;
  }>(sql`
    SELECT
      s.plan_id,
      sp.name AS plan_name,
      COALESCE(SUM(s.recurring_amount), 0)::bigint AS total_mrr,
      COUNT(*)::int                                 AS active_count
    FROM subscriptions s
    LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
    WHERE s.engine = 'internal'
      AND s.status IN ('active', 'trialing', 'past_due')
      AND s.start_date::date <= ${today}::date
      AND (
        COALESCE(s.cancelled_date, s.end_date) IS NULL
        OR COALESCE(s.cancelled_date, s.end_date)::date > ${today}::date
      )
    GROUP BY s.plan_id, sp.name
  `)).rows;

  // ─── 2. Activation: abonnementer som startet i dag ────────────────────────
  const activationRows = (await db.execute<{
    plan_id: string | null;
    activation_mrr: number;
  }>(sql`
    SELECT
      s.plan_id,
      COALESCE(SUM(s.recurring_amount), 0)::bigint AS activation_mrr
    FROM subscriptions s
    WHERE s.engine = 'internal'
      AND s.start_date::date = ${today}::date
    GROUP BY s.plan_id
  `)).rows;

  // ─── 3. Churn: abonnementer som sluttet i dag ─────────────────────────────
  // COALESCE(cancelled_date, end_date) brukes konsistent med subscription-livssyklus.
  const churnRows = (await db.execute<{
    plan_id: string | null;
    churn_mrr: number;
  }>(sql`
    SELECT
      s.plan_id,
      COALESCE(SUM(s.recurring_amount), 0)::bigint AS churn_mrr
    FROM subscriptions s
    WHERE s.engine = 'internal'
      AND COALESCE(s.cancelled_date, s.end_date)::date = ${today}::date
    GROUP BY s.plan_id
  `)).rows;

  // ─── 4. Expansion / Contraction: subscription_events med deltaOre ─────────
  // Plan-change-events bærer `payload.deltaOre` (positivt = oppgradering,
  // negativt = nedgradering). Samme kilde som eksisterende /mrr-movement.
  const expansionRows = (await db.execute<{
    plan_id: string | null;
    expansion_mrr: number;
    contraction_mrr: number;
  }>(sql`
    SELECT
      s.plan_id,
      COALESCE(SUM(
        CASE WHEN (e.payload->>'deltaOre')::bigint > 0
             THEN (e.payload->>'deltaOre')::bigint ELSE 0 END
      ), 0)::bigint AS expansion_mrr,
      COALESCE(SUM(
        CASE WHEN (e.payload->>'deltaOre')::bigint < 0
             THEN -(e.payload->>'deltaOre')::bigint ELSE 0 END
      ), 0)::bigint AS contraction_mrr
    FROM subscription_events e
    JOIN subscriptions s ON s.id = e.subscription_id
    WHERE s.engine = 'internal'
      AND e.kind IN ('plan_changed', 'swap_plan', 'price_overridden')
      AND e.created_at::date = ${today}::date
      AND e.payload ? 'deltaOre'
    GROUP BY s.plan_id
  `)).rows;

  // ─── 5. Bygg per-plan-buckets ─────────────────────────────────────────────
  const planBuckets = new Map<string, PlanBucket>();

  // Closing MRR per plan (aktive i dag).
  for (const r of activeTodayRows) {
    const b = ensurePlan(planBuckets, r.plan_id, r.plan_name);
    b.activeCount = Number(r.active_count ?? 0);
    // total_mrr = closing MRR; existing beregnes etter alle andre buckets.
    b.existing = Number(r.total_mrr ?? 0);
  }

  // Activation.
  const activationMap = new Map<string, number>();
  for (const r of activationRows) {
    const key = r.plan_id ?? "__null__";
    activationMap.set(key, Number(r.activation_mrr ?? 0));
    const b = ensurePlan(planBuckets, r.plan_id, null);
    b.activation = Number(r.activation_mrr ?? 0);
  }

  // Churn.
  const churnMap = new Map<string, number>();
  for (const r of churnRows) {
    const key = r.plan_id ?? "__null__";
    churnMap.set(key, Number(r.churn_mrr ?? 0));
    const b = ensurePlan(planBuckets, r.plan_id, null);
    b.churn = Number(r.churn_mrr ?? 0);
  }

  // Expansion / Contraction.
  for (const r of expansionRows) {
    const b = ensurePlan(planBuckets, r.plan_id, null);
    b.expansion = Number(r.expansion_mrr ?? 0);
    b.contraction = Number(r.contraction_mrr ?? 0);
  }

  // Korriger existing = closing − activation + churn − expansion + contraction
  // (= stabil MRR = Opening MRR)
  for (const b of planBuckets.values()) {
    const closingMrr = b.existing; // tmp: total MRR
    b.existing = Math.max(0, closingMrr - b.activation + b.churn - b.expansion + b.contraction);
  }

  // ─── 6. Aggregert bucket på tvers av alle planer ─────────────────────────
  const allBucket: PlanBucket = {
    planId: null, planName: null,
    existing: 0, activation: 0, expansion: 0, contraction: 0, churn: 0, activeCount: 0,
  };
  for (const b of planBuckets.values()) {
    allBucket.existing    += b.existing;
    allBucket.activation  += b.activation;
    allBucket.expansion   += b.expansion;
    allBucket.contraction += b.contraction;
    allBucket.churn       += b.churn;
    allBucket.activeCount += b.activeCount;
  }

  // ─── 7. Skriv til databasen (idempotent) ─────────────────────────────────
  await db.execute(sql`
    DELETE FROM subscription_mrr_snapshots WHERE date = ${today}
  `);

  // Aggregert rad (plan_id IS NULL).
  await db.execute(sql`
    INSERT INTO subscription_mrr_snapshots
      (tenant_id, date, plan_id, plan_name,
       existing_mrr_ore, activation_mrr_ore, expansion_mrr_ore,
       contraction_mrr_ore, churn_mrr_ore, active_count)
    VALUES
      ('matrixcore', ${today}, NULL, NULL,
       ${allBucket.existing}, ${allBucket.activation}, ${allBucket.expansion},
       ${allBucket.contraction}, ${allBucket.churn}, ${allBucket.activeCount})
  `);

  // Én rad per plan.
  for (const b of planBuckets.values()) {
    if (!b.planId) continue;
    await db.execute(sql`
      INSERT INTO subscription_mrr_snapshots
        (tenant_id, date, plan_id, plan_name,
         existing_mrr_ore, activation_mrr_ore, expansion_mrr_ore,
         contraction_mrr_ore, churn_mrr_ore, active_count)
      VALUES
        ('matrixcore', ${today}, ${b.planId}, ${b.planName ?? b.planId},
         ${b.existing}, ${b.activation}, ${b.expansion},
         ${b.contraction}, ${b.churn}, ${b.activeCount})
    `);
  }

  logger.info(
    "MrrSnapshot",
    `Snapshot ${today}: ${planBuckets.size} plan(er) — ` +
    `activation=${allBucket.activation} existing=${allBucket.existing} ` +
    `expansion=${allBucket.expansion} contraction=${allBucket.contraction} churn=${allBucket.churn}`,
  );

  return {
    date: today,
    planCount: planBuckets.size,
    totalActivation:  allBucket.activation,
    totalExisting:    allBucket.existing,
    totalExpansion:   allBucket.expansion,
    totalContraction: allBucket.contraction,
    totalChurn:       allBucket.churn,
  };
}
