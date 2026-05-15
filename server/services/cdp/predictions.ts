// Task #2305 / #2326 — Predictive scoring for CDP V2.
//
// Modeller (ML der vi har trent et artefakt — ellers statistisk fallback):
//   - churn         : sannsynlighet for å forsvinne neste 30 dager.
//   - clv           : forventet livstidsverdi neste 12 mnd, øre.
//   - next_purchase : sannsynlighet for kjøp innen 30 dager.
//   - best_channel  : "email" | "sms" | "push" basert på respons-rate.
//   - best_send_time: time-of-day (0-23) basert på open-events.
//
// Hver scorer prøver først å laste en aktiv artefakt fra
// cdp_model_artifacts (logreg/linreg/softmax/kmeans). Når artefakten
// finnes, brukes den og `model_version` settes til artefaktens versjon
// ("ml-v1"). Når den mangler eller feature-vektoren er for tynn, faller
// scoringen tilbake på den gamle statistiske heuristikken og lagrer
// `stats-v1` slik at admin-UI kan vise hvilken modell-type hver
// prediksjon kommer fra.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import {
  cdpPredictions,
  cdpModelRuns,
  type CdpPredictionModel,
} from "@shared/schema";
import { logger } from "../../logger";
import {
  ML_MODEL_VERSION,
  STATS_MODEL_VERSION,
  loadActiveArtifact,
  predictLogreg,
  predictLinreg,
  predictSoftmax,
  predictKmeans,
  type LoadedArtifact,
  type LogregWeights,
  type LinregWeights,
  type SoftmaxWeights,
  type KmeansWeights,
} from "./ml-models";

const TAG = "CDP/Predict";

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

interface ScoringRow extends Record<string, unknown> {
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
// Statistiske scorere (fallback når artefakt mangler).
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
  version: string;
}

function statsChurn(input: ScoringInput): ModelOutput {
  const r = input.daysSinceLastOrder ?? input.rfmRecency ?? 90;
  const f = input.totalOrders ?? 0;
  const engagement = input.emailEvents30d + input.smsEvents30d + input.pushEvents30d;
  const z = (r / 90) - 0.4 * Math.log(1 + f) - 0.3 * Math.log(1 + engagement);
  const probability = clamp01(sigmoid(z));
  return {
    score: Math.round(probability * SCORE_SCALE),
    outcome: { probability, willChurn: probability > 0.5, confidence: probability > 0.7 || probability < 0.3 ? "high" : "medium", source: "stats" },
    features: { daysSinceLastOrder: r, totalOrders: f, engagement30d: engagement },
    version: STATS_MODEL_VERSION,
  };
}

function statsClv(input: ScoringInput): ModelOutput {
  const aov = input.totalOrders > 0 ? input.totalRevenueOre / input.totalOrders : 0;
  const purchasesPerYear = input.daysSinceFirstOrder && input.daysSinceFirstOrder > 0
    ? (input.totalOrders / input.daysSinceFirstOrder) * 365
    : input.totalOrders;
  const churnAdj = 1 - clamp01(sigmoid(((input.daysSinceLastOrder ?? 90) / 90) - 0.5));
  const expected = Math.max(0, Math.round(aov * purchasesPerYear * churnAdj));
  return {
    score: expected,
    outcome: { expectedClvOre: expected, aovOre: Math.round(aov), purchasesPerYear: Math.round(purchasesPerYear * 10) / 10, source: "stats" },
    features: { aov, purchasesPerYear, churnAdj },
    version: STATS_MODEL_VERSION,
  };
}

function statsNextPurchase(input: ScoringInput): ModelOutput {
  const f = input.totalOrders ?? 0;
  const r = input.daysSinceLastOrder ?? 999;
  const z = Math.log(1 + f) * 0.6 - r / 60 + 0.3;
  const probability = clamp01(sigmoid(z));
  const avgIntervalDays = input.daysSinceFirstOrder && input.totalOrders > 1
    ? Math.round(input.daysSinceFirstOrder / input.totalOrders)
    : null;
  const predictedAt = avgIntervalDays
    ? new Date(Date.now() + Math.max(1, avgIntervalDays - (input.daysSinceLastOrder ?? 0)) * 24 * 3600 * 1000).toISOString()
    : null;
  return {
    score: Math.round(probability * SCORE_SCALE),
    outcome: { probability, predictedAt, avgIntervalDays, source: "stats" },
    features: { totalOrders: f, daysSinceLastOrder: r },
    version: STATS_MODEL_VERSION,
  };
}

function statsBestChannel(input: ScoringInput): ModelOutput {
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
      source: "stats",
    },
    features: { ...buckets.reduce((acc, b) => ({ ...acc, [b.channel]: b.events }), {}) },
    version: STATS_MODEL_VERSION,
  };
}

function statsBestSendTime(input: ScoringInput): ModelOutput {
  const hour = input.topHourOfDay ?? 9;
  const totalSignal = input.emailEvents30d + input.smsEvents30d + input.pushEvents30d;
  const confidence = totalSignal >= 5 ? "high" : totalSignal >= 2 ? "medium" : "low";
  return {
    score: hour,
    outcome: { hourLocal: hour, timezone: "Europe/Oslo", confidence, source: "stats" },
    features: { signalEvents30d: totalSignal },
    version: STATS_MODEL_VERSION,
  };
}

// ---------------------------------------------------------------------
// ML-scorere — bruker artefakt-vekter fra cdp_model_artifacts.
// Feature-vektorene MÅ matche rekkefølgen i training.ts.
// ---------------------------------------------------------------------
function churnFeatures(input: ScoringInput): number[] {
  return [
    input.daysSinceLastOrder ?? input.rfmRecency ?? 90,
    input.totalOrders,
    input.emailEvents30d + input.smsEvents30d + input.pushEvents30d,
    Math.log(1 + input.totalRevenueOre),
  ];
}
function clvFeaturesIn(input: ScoringInput): number[] {
  const aov = input.totalOrders > 0 ? input.totalRevenueOre / input.totalOrders : 0;
  const ppy = input.daysSinceFirstOrder && input.daysSinceFirstOrder > 0
    ? (input.totalOrders / input.daysSinceFirstOrder) * 365
    : input.totalOrders;
  return [
    aov, ppy,
    input.daysSinceLastOrder ?? 90,
    input.emailEvents30d + input.smsEvents30d + input.pushEvents30d,
  ];
}
function channelFeaturesIn(input: ScoringInput): number[] {
  return [input.emailEvents30d, input.smsEvents30d, input.pushEvents30d, input.totalOrders];
}
function sendTimeFeaturesIn(input: ScoringInput): number[] {
  const total = input.emailEvents30d + input.smsEvents30d + input.pushEvents30d;
  const denom = total || 1;
  return [
    total,
    input.emailEvents30d / denom,
    input.smsEvents30d / denom,
    input.pushEvents30d / denom,
  ];
}

function mlChurn(input: ScoringInput, art: LoadedArtifact): ModelOutput {
  const w = art.weights as unknown as LogregWeights;
  const x = churnFeatures(input);
  const probability = predictLogreg(w, x);
  return {
    score: Math.round(probability * SCORE_SCALE),
    outcome: { probability, willChurn: probability > 0.5, confidence: probability > 0.7 || probability < 0.3 ? "high" : "medium", source: "ml", artifactId: art.id },
    features: { x, names: w.featureNames },
    version: art.version,
  };
}

function mlNextPurchase(input: ScoringInput, art: LoadedArtifact): ModelOutput {
  const w = art.weights as unknown as LogregWeights;
  const x = churnFeatures(input);
  const probability = predictLogreg(w, x);
  const avgIntervalDays = input.daysSinceFirstOrder && input.totalOrders > 1
    ? Math.round(input.daysSinceFirstOrder / input.totalOrders)
    : null;
  const predictedAt = avgIntervalDays
    ? new Date(Date.now() + Math.max(1, avgIntervalDays - (input.daysSinceLastOrder ?? 0)) * 24 * 3600 * 1000).toISOString()
    : null;
  return {
    score: Math.round(probability * SCORE_SCALE),
    outcome: { probability, predictedAt, avgIntervalDays, source: "ml", artifactId: art.id },
    features: { x, names: w.featureNames },
    version: art.version,
  };
}

function mlClv(input: ScoringInput, art: LoadedArtifact): ModelOutput {
  const w = art.weights as unknown as LinregWeights;
  const x = clvFeaturesIn(input);
  const expected = Math.round(predictLinreg(w, x));
  return {
    score: expected,
    outcome: { expectedClvOre: expected, source: "ml", artifactId: art.id },
    features: { x, names: w.featureNames },
    version: art.version,
  };
}

function mlBestChannel(input: ScoringInput, art: LoadedArtifact): ModelOutput {
  const w = art.weights as unknown as SoftmaxWeights;
  const x = channelFeaturesIn(input);
  const { label, probs } = predictSoftmax(w, x);
  const sorted = Object.entries(probs).sort(([, a], [, b]) => b - a);
  const top = sorted[0]?.[1] ?? 0;
  return {
    score: Math.round(top * SCORE_SCALE),
    outcome: {
      channel: label,
      probabilities: probs,
      alternatives: sorted.map(([channel, p]) => ({ channel, probability: p })),
      confidence: top >= 0.6 ? "high" : top >= 0.3 ? "medium" : "low",
      source: "ml",
      artifactId: art.id,
    },
    features: { x, names: w.featureNames },
    version: art.version,
  };
}

function mlBestSendTime(input: ScoringInput, art: LoadedArtifact): ModelOutput {
  const w = art.weights as unknown as KmeansWeights;
  const x = sendTimeFeaturesIn(input);
  const hour = predictKmeans(w, x);
  const totalSignal = input.emailEvents30d + input.smsEvents30d + input.pushEvents30d;
  return {
    score: hour,
    outcome: {
      hourLocal: hour,
      timezone: "Europe/Oslo",
      confidence: totalSignal >= 5 ? "high" : totalSignal >= 2 ? "medium" : "low",
      source: "ml",
      artifactId: art.id,
    },
    features: { x, names: w.featureNames },
    version: art.version,
  };
}

// "Tynn signal-test": når feature-vektoren har null variasjon (ny profil
// uten ordrer/events) faller vi tilbake på statistikken — ML-modellen
// vil ellers score alle slike profiler likt.
function isThinSignal(input: ScoringInput): boolean {
  return input.totalOrders === 0
    && input.emailEvents30d === 0
    && input.smsEvents30d === 0
    && input.pushEvents30d === 0;
}

interface ScorerPair {
  ml: (input: ScoringInput, art: LoadedArtifact) => ModelOutput;
  stats: (input: ScoringInput) => ModelOutput;
}

const SCORERS: Record<CdpPredictionModel, ScorerPair> = {
  churn:          { ml: mlChurn,         stats: statsChurn },
  clv:            { ml: mlClv,           stats: statsClv },
  next_purchase:  { ml: mlNextPurchase,  stats: statsNextPurchase },
  best_channel:   { ml: mlBestChannel,   stats: statsBestChannel },
  best_send_time: { ml: mlBestSendTime,  stats: statsBestSendTime },
};

function scoreOne(model: CdpPredictionModel, input: ScoringInput, artifact: LoadedArtifact | null): ModelOutput {
  const pair = SCORERS[model];
  if (artifact && !isThinSignal(input)) {
    try {
      return pair.ml(input, artifact);
    } catch (err) {
      logger.warn(TAG, "ml scorer failed, falling back to stats", { model, error: String(err) });
    }
  }
  return pair.stats(input);
}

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
      ${JSON.stringify(output.features)}::jsonb, ${output.version}, now()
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
  modelVersion: string;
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

  const artifact = await loadActiveArtifact(model, tenantId)
    .catch((err) => { logger.warn(TAG, "loadArtifact failed", { model, error: String(err) }); return null; });
  const usedVersion = artifact?.version ?? STATS_MODEL_VERSION;

  const runInsert = await db.insert(cdpModelRuns).values({
    tenantId, model, modelVersion: usedVersion,
  }).returning({ id: cdpModelRuns.id });
  const runId = runInsert[0]!.id;

  const prevScores = await previousScoreDistribution(model, tenantId);
  const inputs = await loadScoringInputs({ tenantId, profileIds: opts.profileIds, limit: opts.limit });
  const newScores: number[] = [];
  let scored = 0;
  let mlCount = 0;
  let statsCount = 0;
  for (const input of inputs) {
    try {
      const output = scoreOne(model, input, artifact);
      await upsertPrediction(model, input, output);
      newScores.push(output.score);
      if (output.version === STATS_MODEL_VERSION) statsCount++; else mlCount++;
      scored++;
    } catch (err) {
      logger.warn(TAG, "score upsert failed", { model, profileId: input.profileId, error: String(err) });
    }
  }

  const durationMs = Date.now() - startedAt;
  const drift = psi(prevScores, newScores);
  const driftBp = drift != null ? Math.round(drift * 10_000) : null;
  const notes = artifact
    ? `ml=${mlCount} stats=${statsCount} (artifact ${artifact.id})`
    : `stats=${statsCount} (no ml artifact)`;

  await db.execute(sql`
    UPDATE cdp_model_runs
    SET scored_count = ${scored},
        drift_bp = ${driftBp},
        duration_ms = ${durationMs},
        finished_at = now(),
        notes = ${notes}
    WHERE id = ${runId}
  `);

  return { model, scored, durationMs, driftBp, modelVersion: usedVersion };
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
    const artifact = await loadActiveArtifact(m, input.tenantId).catch(() => null);
    const output = scoreOne(m, input, artifact);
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

// Bakoverkompatibel default-version for kall-sites som forventer den.
export const MODEL_VERSION = ML_MODEL_VERSION;
export { ML_MODEL_VERSION, STATS_MODEL_VERSION };
