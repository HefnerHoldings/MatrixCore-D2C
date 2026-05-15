// Task #2305 — Predictive scoring for CDP V2.
//
// Modeller (alle på Postgres-aggregater + lette statistiske formler):
//   - churn         : sannsynlighet for å forsvinne neste 30 dager.
//   - clv           : forventet livstidsverdi neste 12 mnd, øre.
//   - next_purchase : sannsynlighet for kjøp innen 30 dager.
//   - best_channel  : "email" | "sms" | "push" basert på respons-rate.
//   - best_send_time: time-of-day (0-23) basert på open-events.
//
// Formelene er bevisst enkle (logistic-aktig + RFM-vekting) — målet i
// V2 er å levere et stabilt API + scoring-pipeline med modell-overvåking
// (accuracy + drift). Tunge ML-modeller er V3.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import {
  cdpPredictions,
  cdpModelRuns,
  type CdpPredictionModel,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "CDP/Predict";
const MODEL_VERSION = "v1";

// Score lagres som integer. For sannsynligheter: 0..10000 = 0..1.
// For CLV: faktisk øre. For best_channel/best_send_time: 0 (utfall i `outcome`).
const SCORE_SCALE = 10_000;

interface ScoringInput {
  profileId: string;
  customerId: string | null;
  tenantId: string | null;
  totalOrders: number;
  totalRevenueOre: number;
  daysSinceLastOrder: number | null;
  daysSinceFirstOrder: number | null;
  rfmRecency: number | null;
  rfmFrequency: number | null;
  rfmMonetary: number | null;
  emailEvents30d: number;
  smsEvents30d: number;
  pushEvents30d: number;
  topHourOfDay: number | null;
}

interface ScoringRow {
  profile_id: string;
  customer_id: string | null;
  tenant_id: string | null;
  total_orders: number | null;
  total_revenue: number | null;
  days_since_last_order: number | null;
  days_since_first_order: number | null;
  rfm_recency: number | null;
  rfm_frequency: number | null;
  rfm_monetary: number | null;
  email_events_30d: number | null;
  sms_events_30d: number | null;
  push_events_30d: number | null;
  top_hour: number | null;
}

async function loadScoringInputs(opts: { tenantId?: string | null; profileIds?: string[]; limit?: number }): Promise<ScoringInput[]> {
  const limit = opts.limit ?? 5000;
  const tenantClause = opts.tenantId
    ? sql`AND up.tenant_id = ${opts.tenantId}`
    : sql``;
  const profileClause = opts.profileIds && opts.profileIds.length > 0
    ? sql`AND up.id = ANY(${opts.profileIds}::text[])`
    : sql``;

  const result = await db.execute<ScoringRow>(sql`
    SELECT
      up.id AS profile_id,
      up.customer_id,
      up.tenant_id,
      c.total_orders,
      c.total_revenue,
      CASE WHEN c.last_order_at IS NULL THEN NULL
           ELSE EXTRACT(DAY FROM (now() - c.last_order_at))::int END AS days_since_last_order,
      CASE WHEN c.first_order_at IS NULL THEN NULL
           ELSE EXTRACT(DAY FROM (now() - c.first_order_at))::int END AS days_since_first_order,
      c.rfm_recency, c.rfm_frequency, c.rfm_monetary,
      COALESCE((SELECT COUNT(*) FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('email_opened','email_clicked')
          AND e.occurred_at >= now() - interval '30 days'), 0)::int AS email_events_30d,
      COALESCE((SELECT COUNT(*) FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('sms_clicked','sms_delivered')
          AND e.occurred_at >= now() - interval '30 days'), 0)::int AS sms_events_30d,
      COALESCE((SELECT COUNT(*) FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('push_opened','push_clicked')
          AND e.occurred_at >= now() - interval '30 days'), 0)::int AS push_events_30d,
      (SELECT EXTRACT(HOUR FROM occurred_at)::int FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('email_opened','email_clicked','sms_clicked','push_opened','push_clicked')
        GROUP BY EXTRACT(HOUR FROM occurred_at)
        ORDER BY COUNT(*) DESC LIMIT 1) AS top_hour
    FROM unified_profiles up
    LEFT JOIN customers c ON c.id = up.customer_id
    WHERE up.merged_into_id IS NULL
      ${tenantClause}
      ${profileClause}
    LIMIT ${limit}
  `);
  const rows = (result as unknown as { rows: ScoringRow[] }).rows ?? (result as unknown as ScoringRow[]);
  return (rows as ScoringRow[]).map((r) => ({
    profileId: r.profile_id,
    customerId: r.customer_id,
    tenantId: r.tenant_id,
    totalOrders: Number(r.total_orders ?? 0),
    totalRevenueOre: Number(r.total_revenue ?? 0),
    daysSinceLastOrder: r.days_since_last_order != null ? Number(r.days_since_last_order) : null,
    daysSinceFirstOrder: r.days_since_first_order != null ? Number(r.days_since_first_order) : null,
    rfmRecency: r.rfm_recency != null ? Number(r.rfm_recency) : null,
    rfmFrequency: r.rfm_frequency != null ? Number(r.rfm_frequency) : null,
    rfmMonetary: r.rfm_monetary != null ? Number(r.rfm_monetary) : null,
    emailEvents30d: Number(r.email_events_30d ?? 0),
    smsEvents30d: Number(r.sms_events_30d ?? 0),
    pushEvents30d: Number(r.push_events_30d ?? 0),
    topHourOfDay: r.top_hour != null ? Number(r.top_hour) : null,
  }));
}

// ---------------------------------------------------------------------
// Modell-formler. Alle returnerer { score, outcome, features }.
// ---------------------------------------------------------------------
function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

interface ModelOutput {
  score: number;
  outcome: Record<string, unknown>;
  features: Record<string, unknown>;
}

function scoreChurn(input: ScoringInput): ModelOutput {
  // Logistic-aktig kombinasjon: høy recency + lav frequency = høyere churn.
  const r = input.daysSinceLastOrder ?? input.rfmRecency ?? 90;
  const f = input.totalOrders ?? 0;
  const engagement = input.emailEvents30d + input.smsEvents30d + input.pushEvents30d;
  const z = (r / 90) - 0.4 * Math.log(1 + f) - 0.3 * Math.log(1 + engagement);
  const probability = clamp01(sigmoid(z));
  return {
    score: Math.round(probability * SCORE_SCALE),
    outcome: { probability, willChurn: probability > 0.5, confidence: probability > 0.7 || probability < 0.3 ? "high" : "medium" },
    features: { daysSinceLastOrder: r, totalOrders: f, engagement30d: engagement },
  };
}

function scoreClv(input: ScoringInput): ModelOutput {
  // Forenklet "gamma-gamma"-tilnærming: AOV × forventet kjøp neste 12 mnd.
  const aov = input.totalOrders > 0 ? input.totalRevenueOre / input.totalOrders : 0;
  const purchasesPerYear = input.daysSinceFirstOrder && input.daysSinceFirstOrder > 0
    ? (input.totalOrders / input.daysSinceFirstOrder) * 365
    : input.totalOrders;
  // Diskonter med churn-sannsynligheten.
  const churnAdj = 1 - clamp01(sigmoid(((input.daysSinceLastOrder ?? 90) / 90) - 0.5));
  const expected = Math.max(0, Math.round(aov * purchasesPerYear * churnAdj));
  return {
    score: expected,
    outcome: { expectedClvOre: expected, aovOre: Math.round(aov), purchasesPerYear: Math.round(purchasesPerYear * 10) / 10 },
    features: { aov, purchasesPerYear, churnAdj },
  };
}

function scoreNextPurchase(input: ScoringInput): ModelOutput {
  // Sannsynlighet for kjøp neste 30 d basert på frequency + recency.
  const f = input.totalOrders ?? 0;
  const r = input.daysSinceLastOrder ?? 999;
  const z = Math.log(1 + f) * 0.6 - r / 60 + 0.3;
  const probability = clamp01(sigmoid(z));
  // Dager til neste kjøp = gjennomsnittlig intervall mellom kjøp.
  const avgIntervalDays = input.daysSinceFirstOrder && input.totalOrders > 1
    ? Math.round(input.daysSinceFirstOrder / input.totalOrders)
    : null;
  const predictedAt = avgIntervalDays
    ? new Date(Date.now() + Math.max(1, avgIntervalDays - (input.daysSinceLastOrder ?? 0)) * 24 * 3600 * 1000).toISOString()
    : null;
  return {
    score: Math.round(probability * SCORE_SCALE),
    outcome: { probability, predictedAt, avgIntervalDays },
    features: { totalOrders: f, daysSinceLastOrder: r },
  };
}

function scoreBestChannel(input: ScoringInput): ModelOutput {
  // Multi-armed bandit-aktig: høyeste 30-dagers respons-tellerverdi vinner.
  // Default email hvis alle er null.
  const buckets: Array<{ channel: string; events: number }> = [
    { channel: "email", events: input.emailEvents30d },
    { channel: "sms", events: input.smsEvents30d },
    { channel: "push", events: input.pushEvents30d },
  ];
  buckets.sort((a, b) => b.events - a.events);
  const winner = buckets[0]!.events > 0 ? buckets[0]!.channel : "email";
  const total = buckets.reduce((s, b) => s + b.events, 0);
  const confidence = total > 0 ? buckets[0]!.events / total : 0;
  return {
    score: Math.round(confidence * SCORE_SCALE),
    outcome: {
      channel: winner,
      alternatives: buckets,
      confidence: confidence >= 0.6 ? "high" : confidence >= 0.3 ? "medium" : "low",
    },
    features: { ...buckets.reduce((acc, b) => ({ ...acc, [b.channel]: b.events }), {}) },
  };
}

function scoreBestSendTime(input: ScoringInput): ModelOutput {
  // Topp-time fra event-historikken. Default 09 (lokal arbeidstid) hvis vi
  // ikke har signal.
  const hour = input.topHourOfDay ?? 9;
  const totalSignal = input.emailEvents30d + input.smsEvents30d + input.pushEvents30d;
  const confidence = totalSignal >= 5 ? "high" : totalSignal >= 2 ? "medium" : "low";
  return {
    score: hour,
    outcome: {
      hourLocal: hour,
      timezone: "Europe/Oslo",
      confidence,
    },
    features: { signalEvents30d: totalSignal },
  };
}

const SCORERS: Record<CdpPredictionModel, (i: ScoringInput) => ModelOutput> = {
  churn: scoreChurn,
  clv: scoreClv,
  next_purchase: scoreNextPurchase,
  best_channel: scoreBestChannel,
  best_send_time: scoreBestSendTime,
};

// ---------------------------------------------------------------------
// Persistens + aggregat-metrics.
// ---------------------------------------------------------------------
async function upsertPrediction(
  model: CdpPredictionModel,
  input: ScoringInput,
  output: ModelOutput,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO cdp_predictions (tenant_id, profile_id, customer_id, model, score, outcome, feature_snapshot, model_version, computed_at)
    VALUES (
      ${input.tenantId}, ${input.profileId}, ${input.customerId}, ${model},
      ${output.score}, ${JSON.stringify(output.outcome)}::jsonb,
      ${JSON.stringify(output.features)}::jsonb, ${MODEL_VERSION}, now()
    )
    ON CONFLICT (profile_id, model) DO UPDATE
    SET score = EXCLUDED.score,
        outcome = EXCLUDED.outcome,
        feature_snapshot = EXCLUDED.feature_snapshot,
        model_version = EXCLUDED.model_version,
        computed_at = now(),
        tenant_id = COALESCE(cdp_predictions.tenant_id, EXCLUDED.tenant_id),
        customer_id = COALESCE(cdp_predictions.customer_id, EXCLUDED.customer_id)
  `);
}

export interface ScoreModelResult {
  model: CdpPredictionModel;
  scored: number;
  durationMs: number;
  driftBp: number | null;
}

async function previousScoreDistribution(model: CdpPredictionModel, tenantId: string | null): Promise<number[]> {
  const tenantClause = tenantId ? sql`AND tenant_id = ${tenantId}` : sql``;
  const r = await db.execute<{ score: number }>(sql`
    SELECT score FROM cdp_predictions WHERE model = ${model} ${tenantClause}
  `);
  const rows = (r as unknown as { rows: Array<{ score: number }> }).rows ?? [];
  return rows.map((row) => Number(row.score));
}

function psi(prevScores: number[], currentScores: number[]): number | null {
  if (prevScores.length < 50 || currentScores.length < 50) return null;
  const buckets = 10;
  const min = Math.min(...prevScores, ...currentScores);
  const max = Math.max(...prevScores, ...currentScores);
  if (max === min) return 0;
  const width = (max - min) / buckets;
  const distribute = (arr: number[]): number[] => {
    const c = new Array(buckets).fill(0);
    for (const v of arr) {
      const i = Math.min(buckets - 1, Math.floor((v - min) / width));
      c[i]++;
    }
    return c.map((x) => Math.max(x / arr.length, 1e-6));
  };
  const a = distribute(prevScores);
  const b = distribute(currentScores);
  let s = 0;
  for (let i = 0; i < buckets; i++) {
    s += (b[i] - a[i]) * Math.log(b[i] / a[i]);
  }
  return s;
}

export async function scoreModelForTenant(
  model: CdpPredictionModel,
  tenantId: string | null = null,
  opts: { profileIds?: string[]; limit?: number } = {},
): Promise<ScoreModelResult> {
  const startedAt = Date.now();
  const runInsert = await db.insert(cdpModelRuns).values({
    tenantId, model, modelVersion: MODEL_VERSION,
  }).returning({ id: cdpModelRuns.id });
  const runId = runInsert[0]!.id;

  const prevScores = await previousScoreDistribution(model, tenantId);
  const inputs = await loadScoringInputs({ tenantId, profileIds: opts.profileIds, limit: opts.limit });
  const scorer = SCORERS[model];
  const newScores: number[] = [];
  let scored = 0;
  for (const input of inputs) {
    try {
      const output = scorer(input);
      await upsertPrediction(model, input, output);
      newScores.push(output.score);
      scored++;
    } catch (err) {
      logger.warn(TAG, "score upsert failed", { model, profileId: input.profileId, error: String(err) });
    }
  }

  const durationMs = Date.now() - startedAt;
  const drift = psi(prevScores, newScores);
  const driftBp = drift != null ? Math.round(drift * 10_000) : null;

  await db.execute(sql`
    UPDATE cdp_model_runs
    SET scored_count = ${scored},
        drift_bp = ${driftBp},
        duration_ms = ${durationMs},
        finished_at = now()
    WHERE id = ${runId}
  `);

  return { model, scored, durationMs, driftBp };
}

export async function scoreAllModels(tenantId: string | null = null, opts: { limit?: number } = {}): Promise<ScoreModelResult[]> {
  const models: CdpPredictionModel[] = ["churn", "clv", "next_purchase", "best_channel", "best_send_time"];
  const results: ScoreModelResult[] = [];
  for (const m of models) {
    try {
      results.push(await scoreModelForTenant(m, tenantId, opts));
    } catch (err) {
      logger.error(TAG, "scoreAll model failed", { model: m, error: String(err) });
    }
  }
  return results;
}

export async function scoreSingleProfile(profileId: string): Promise<Record<string, ModelOutput>> {
  const inputs = await loadScoringInputs({ profileIds: [profileId], limit: 1 });
  const input = inputs[0];
  if (!input) return {};
  const out: Record<string, ModelOutput> = {};
  for (const m of Object.keys(SCORERS) as CdpPredictionModel[]) {
    const output = SCORERS[m](input);
    await upsertPrediction(m, input, output);
    out[m] = output;
  }
  return out;
}

export async function getPredictionsForProfile(profileId: string): Promise<unknown[]> {
  const rows = await db.select().from(cdpPredictions).where(sql`${cdpPredictions.profileId} = ${profileId}`);
  return rows;
}

export async function getModelRuns(model: string | null = null, tenantId: string | null = null, limit = 50): Promise<unknown[]> {
  const modelClause = model ? sql`AND model = ${model}` : sql``;
  const tenantClause = tenantId ? sql`AND tenant_id = ${tenantId}` : sql``;
  const r = await db.execute(sql`
    SELECT * FROM cdp_model_runs WHERE 1=1 ${modelClause} ${tenantClause}
    ORDER BY started_at DESC LIMIT ${Math.min(limit, 500)}
  `);
  const rows = (r as unknown as { rows: unknown[] }).rows ?? (r as unknown as unknown[]);
  return rows as unknown[];
}

export { MODEL_VERSION };
