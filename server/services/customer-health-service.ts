// Task #1983 — Kunder K-1: Health-score, churn-prob, predicted next order,
// predicted 12m CLV. Vekter hentes fra system_settings.customer_health_weights
// (default 0.40 RFM / 0.30 churn / 0.20 NPS / 0.10 support) og re-normaliseres
// før beregning slik at admin trygt kan justere uten å summere til 1.0.
//
// Komponentene er bevisst defensive: når data mangler returnerer vi 50
// (nøytral) og lar lengre tidsserier overstyre fallback-en. Dette unngår at
// en kunde uten NPS-svar eller churn-prediksjon havner kunstig lavt eller
// høyt og sparker i gang feil-flagging.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { getSystemSetting } from "../storage/fronts";
import {
  SYSTEM_SETTING_KEYS,
} from "@shared/schema";
import {
  customerHealthWeightsSchema,
  DEFAULT_CUSTOMER_HEALTH_WEIGHTS,
  type CustomerHealthWeights,
} from "@shared/schema/customer-extras";

export interface HealthComponents {
  rfm: number;       // 0..100
  churn: number;     // 0..100 (= 100*(1 - churn_prob))
  nps: number;       // 0..100 (NPS-svar 0..10 mappet til 0..100)
  support: number;   // 0..100 (færre åpne saker → høyere score)
  weights: CustomerHealthWeights;
}

export interface HealthSnapshot {
  customerId: string;
  healthScore: number;             // 0..100, avrundet
  components: HealthComponents;
  predictedNextOrderAt: Date | null;
  predictedClv12mOre: number | null;
  lastNpsScore: number | null;
  lastNpsAt: Date | null;
}

interface CustomerRow {
  id: string;
  rfm_recency: number | null;
  rfm_frequency: number | null;
  rfm_monetary: number | null;
  total_orders: number | null;
  total_revenue: number | null; // øre
  first_order_at: Date | null;
  last_order_at: Date | null;
}

/**
 * Henter (eller lazy-initialiserer) admin-justerbare vekter fra
 * `system_settings.customer_health_weights`. Re-normaliserer alltid til
 * sum=1.0 før beregning slik at "60/30/20/10" ikke ender opp som 120 %.
 */
export async function loadHealthWeights(): Promise<CustomerHealthWeights> {
  try {
    const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.CUSTOMER_HEALTH_WEIGHTS);
    if (!raw) return DEFAULT_CUSTOMER_HEALTH_WEIGHTS;
    const parsed = customerHealthWeightsSchema.safeParse(raw);
    if (!parsed.success) return DEFAULT_CUSTOMER_HEALTH_WEIGHTS;
    return parsed.data;
  } catch {
    return DEFAULT_CUSTOMER_HEALTH_WEIGHTS;
  }
}

function normalizeWeights(w: CustomerHealthWeights): CustomerHealthWeights {
  const sum = w.rfm + w.churn + w.nps + w.support;
  if (sum <= 0) return DEFAULT_CUSTOMER_HEALTH_WEIGHTS;
  return {
    ...w,
    rfm: w.rfm / sum,
    churn: w.churn / sum,
    nps: w.nps / sum,
    support: w.support / sum,
  };
}

function clamp(value: number, min = 0, max = 100): number {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * RFM-komponent: gjennomsnitt av (R, F, M) hver på 1..5-skalaen,
 * skalert til 0..100. 50 hvis kunden ikke har RFM-score ennå.
 */
function computeRfmComponent(c: CustomerRow): number {
  const parts = [c.rfm_recency, c.rfm_frequency, c.rfm_monetary].filter(
    (x): x is number => typeof x === "number" && x > 0,
  );
  if (parts.length === 0) return 50;
  const avg = parts.reduce((a, b) => a + b, 0) / parts.length;
  return clamp(((avg - 1) / 4) * 100);
}

/**
 * Churn-komponent: (1 - churn_prob) * 100. Vi henter siste
 * `dropout_profiles.conversion_probability` for visitor-IDer som matcher
 * en av kundens ordrer. Hvis ingen treff, fallback 70 (litt optimistisk —
 * kunden har faktisk konvertert minst én gang).
 */
async function computeChurnComponent(customerId: string): Promise<number> {
  try {
    const rows = (await db.execute(sql`
      SELECT dp.conversion_probability
      FROM dropout_profiles dp
      WHERE dp.visitor_id IN (
        SELECT DISTINCT o.visitor_id
        FROM orders o
        WHERE o.customer_id = ${customerId} AND o.visitor_id IS NOT NULL
      )
      ORDER BY dp.analyzed_at DESC NULLS LAST
      LIMIT 1
    `)).rows as Array<{ conversion_probability: number | null }>;
    const prob = rows[0]?.conversion_probability;
    if (prob == null) return 70;
    // dropout_profiles.conversion_probability er sannsynlighet for konvertering
    // (0..1). "1 - churn" er ekvivalent her — vi bruker den direkte.
    return clamp(prob * 100);
  } catch {
    return 70;
  }
}

/**
 * NPS-komponent: siste NPS-svar mappet 0..10 → 0..100. 50 hvis ingen svar.
 * Henter via survey_invitations.customer_id → survey_responses.invitation_id
 * og slår opp `starScores`-JSONB med question-ID fra graf-en der
 * questionType='nps'. For ytelse leter vi i de nyeste 5 svarene per kunde.
 */
export async function getLatestNpsForCustomer(customerId: string): Promise<{
  score: number | null;
  at: Date | null;
}> {
  try {
    const rows = (await db.execute(sql`
      SELECT sr.star_scores, sr.completed_at, sv.graph_json
      FROM survey_invitations si
      JOIN survey_responses sr ON sr.invitation_id = si.id
      JOIN survey_versions sv ON sv.id = sr.version_id
      WHERE si.customer_id = ${customerId}
      ORDER BY sr.completed_at DESC
      LIMIT 5
    `)).rows as Array<{
      star_scores: Record<string, unknown> | null;
      completed_at: Date | string | null;
      graph_json: { nodes?: Array<{ id: string; kind?: string; questionType?: string }> } | null;
    }>;
    for (const r of rows) {
      const npsQuestionIds = new Set<string>();
      const nodes = r.graph_json?.nodes ?? [];
      for (const n of nodes) {
        if (n.kind === "question" && n.questionType === "nps") {
          npsQuestionIds.add(n.id);
        }
      }
      if (npsQuestionIds.size === 0) continue;
      const stars = r.star_scores ?? {};
      for (const [qid, raw] of Object.entries(stars)) {
        if (!npsQuestionIds.has(qid)) continue;
        const v = typeof raw === "number" ? raw : Number(raw);
        if (!Number.isFinite(v)) continue;
        const score = Math.max(0, Math.min(10, Math.round(v)));
        const at = r.completed_at instanceof Date
          ? r.completed_at
          : r.completed_at
            ? new Date(r.completed_at)
            : null;
        return { score, at };
      }
    }
    return { score: null, at: null };
  } catch {
    return { score: null, at: null };
  }
}

function npsToComponent(score: number | null): number {
  if (score == null) return 50;
  return clamp(score * 10);
}

/**
 * Support-friction-komponent: trekk for åpne tråder + SLA-brudd siste 30
 * dager. Maks-trekk 100. Returnerer 100 hvis ingen friksjon.
 */
async function computeSupportComponent(customerId: string): Promise<number> {
  try {
    const rows = (await db.execute(sql`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('open','pending'))::int AS open_count,
        COUNT(*) FILTER (
          WHERE created_at > NOW() - INTERVAL '30 days'
            AND first_response_at IS NULL
            AND status IN ('open','pending')
        )::int AS sla_breaches
      FROM support_threads
      WHERE customer_id = ${customerId}
    `)).rows as Array<{ open_count: number; sla_breaches: number }>;
    const r = rows[0];
    if (!r) return 100;
    const penalty = (r.open_count ?? 0) * 20 + (r.sla_breaches ?? 0) * 30;
    return clamp(100 - penalty);
  } catch {
    return 100;
  }
}

/**
 * Heuristisk neste-bestillings-prediksjon basert på snittavstand mellom
 * første og siste ordre. Bruker `next_payment_date` som sterkere signal
 * når kunden har et aktivt abonnement.
 */
function predictNextOrder(c: CustomerRow, nextPaymentDate: Date | null): Date | null {
  if (nextPaymentDate) return nextPaymentDate;
  const totalOrders = c.total_orders ?? 0;
  if (!c.last_order_at || totalOrders < 2 || !c.first_order_at) return null;
  const span = c.last_order_at.getTime() - c.first_order_at.getTime();
  if (span <= 0) return null;
  const avgGapMs = span / (totalOrders - 1);
  const next = c.last_order_at.getTime() + avgGapMs;
  // Cap 18 måneder fram i tid for å unngå urealistiske spådommer
  // for en-ordre-kunder med tilfeldig stor gap.
  const eighteenMonths = 18 * 30 * 24 * 60 * 60 * 1000;
  const ceiling = Date.now() + eighteenMonths;
  return new Date(Math.min(next, ceiling));
}

/**
 * Predicted 12m CLV i øre: AOV × estimert årsfrekvens, der frekvensen er
 * 365 / snittgap (dager). Cappes på 12 ordrer/år for å unngå outlier-blow-up.
 */
function predictClv12mOre(c: CustomerRow): number | null {
  const totalOrders = c.total_orders ?? 0;
  const totalRevenue = c.total_revenue ?? 0;
  if (totalOrders <= 0 || totalRevenue <= 0) return null;
  const aov = totalRevenue / totalOrders;
  let annualFrequency = 1; // konservativ default
  if (totalOrders >= 2 && c.first_order_at && c.last_order_at) {
    const spanDays = (c.last_order_at.getTime() - c.first_order_at.getTime()) / (1000 * 60 * 60 * 24);
    if (spanDays > 0) {
      const avgGapDays = spanDays / (totalOrders - 1);
      annualFrequency = Math.min(12, 365 / Math.max(7, avgGapDays));
    }
  }
  return Math.round(aov * annualFrequency);
}

/**
 * Beregner en snapshot for én kunde — pure med tanke på vekter, men leser
 * referansedata (NPS, churn, support) live fra DB. Kalleren håndterer
 * lagring til `customers`-feltene + `customer_health_history`.
 */
export async function computeHealthForCustomer(
  customerId: string,
  weights: CustomerHealthWeights,
): Promise<HealthSnapshot | null> {
  const rows = (await db.execute(sql`
    SELECT id, rfm_recency, rfm_frequency, rfm_monetary,
           total_orders, total_revenue, first_order_at, last_order_at,
           next_payment_date
    FROM customers
    WHERE id = ${customerId}
  `)).rows as Array<CustomerRow & { next_payment_date: Date | null }>;
  const customer = rows[0];
  if (!customer) return null;

  const w = normalizeWeights(weights);
  const [churn, support, nps] = await Promise.all([
    computeChurnComponent(customerId),
    computeSupportComponent(customerId),
    getLatestNpsForCustomer(customerId),
  ]);
  const rfmComp = computeRfmComponent(customer);
  const npsComp = npsToComponent(nps.score);

  const score = Math.round(
    rfmComp * w.rfm + churn * w.churn + npsComp * w.nps + support * w.support,
  );

  return {
    customerId,
    healthScore: clamp(score),
    components: {
      rfm: Math.round(rfmComp),
      churn: Math.round(churn),
      nps: Math.round(npsComp),
      support: Math.round(support),
      weights: w,
    },
    predictedNextOrderAt: predictNextOrder(customer, customer.next_payment_date),
    predictedClv12mOre: predictClv12mOre(customer),
    lastNpsScore: nps.score,
    lastNpsAt: nps.at,
  };
}

/**
 * Persisterer snapshot til `customers`-radens denormaliserte felt og en
 * idempotent rad i `customer_health_history` (UPSERT på (customer_id,
 * snapshot_date)). `snapshotDate` defaulter til UTC-i-dag.
 */
export async function persistHealthSnapshot(
  snap: HealthSnapshot,
  snapshotDate?: Date,
): Promise<void> {
  const date = (snapshotDate ?? new Date()).toISOString().split("T")[0];
  await db.execute(sql`
    UPDATE customers
    SET health_score = ${snap.healthScore},
        health_score_updated_at = NOW(),
        predicted_next_order_at = ${snap.predictedNextOrderAt},
        predicted_clv_12m_ore = ${snap.predictedClv12mOre},
        last_nps_score = ${snap.lastNpsScore},
        last_nps_at = ${snap.lastNpsAt},
        updated_at = NOW()
    WHERE id = ${snap.customerId}
  `);
  await db.execute(sql`
    INSERT INTO customer_health_history
      (customer_id, snapshot_date, health_score, components)
    VALUES (${snap.customerId}, ${date}, ${snap.healthScore},
            ${JSON.stringify(snap.components)}::jsonb)
    ON CONFLICT (customer_id, snapshot_date)
    DO UPDATE SET health_score = EXCLUDED.health_score,
                  components = EXCLUDED.components
  `);
}

/**
 * Batch-helper: itererer alle kunder (eller en filtrert delmengde) og
 * lagrer snapshot pr. kunde. `limit`/`offset` lar oss sharde kjøringen
 * fra scheduler eller backfill-script uten å holde alle radene i minnet.
 */
export async function runHealthScoreBatch(opts: {
  weights?: CustomerHealthWeights;
  snapshotDate?: Date;
  limit?: number;
  offset?: number;
} = {}): Promise<{ processed: number; failed: number }> {
  const weights = opts.weights ?? (await loadHealthWeights());
  const limit = Math.max(1, opts.limit ?? 5000);
  const offset = Math.max(0, opts.offset ?? 0);
  const idRows = (await db.execute(sql`
    SELECT id FROM customers
    ORDER BY created_at ASC
    LIMIT ${limit} OFFSET ${offset}
  `)).rows as Array<{ id: string }>;

  let processed = 0;
  let failed = 0;
  for (const { id } of idRows) {
    try {
      const snap = await computeHealthForCustomer(id, weights);
      if (!snap) continue;
      await persistHealthSnapshot(snap, opts.snapshotDate);
      processed += 1;
    } catch {
      failed += 1;
    }
  }
  return { processed, failed };
}
