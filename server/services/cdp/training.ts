// Task #2326 — Nattlig trening av CDP-prediksjonsmodeller.
//
// Henter historiske ordrer + cdp_events fra siste 90 d, bygger
// trenings-features med utfall (label fra et tidsvindu som allerede har
// passert) og lagrer trente artefakter i cdp_model_artifacts.
//
// Designet for å være idempotent (sist-skrevne-vinner) og raskt nok til
// å kjøre i den daglige scheduleren. Ved få trenings-rader (< terskel)
// hopper trainerne over og scoring faller tilbake på statistikk.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import type { CdpPredictionModel } from "@shared/schema";
import {
  ML_MODEL_VERSION,
  trainLogreg,
  trainLinreg,
  trainSoftmax,
  trainKmeans,
  brierScore,
  mape,
  softmaxAccuracy,
  saveArtifact,
} from "./ml-models";

const TAG = "CDP/Train";

// Vinduer.
const TRAINING_LOOKBACK_DAYS = 90;
// Snapshot-cutoff = nå - 30d. Features beregnes på data frem til
// cutoff, label = "kjøpte mellom cutoff og nå?". Dermed har vi en
// realisert outcome å lære fra.
const LABEL_HORIZON_DAYS = 30;

// ---------------------------------------------------------------------
// Trenings-rad bygget pr. profil. Brukes av flere modeller.
// ---------------------------------------------------------------------
interface TrainingRow {
  profileId: string;
  tenantId: string | null;
  // Pre-cutoff features
  totalOrdersPre: number;
  totalRevenueOrePre: number;
  daysSinceLastOrderAtCutoff: number;
  daysSinceFirstOrderAtCutoff: number;
  emailEvents30dPre: number;
  smsEvents30dPre: number;
  pushEvents30dPre: number;
  // Labels (post-cutoff window)
  ordersPost: number;
  revenueOrePost: number;
  // For best-channel: kanal med flest engasjement-events post-cutoff.
  bestChannelPost: string | null;
  // For best-send-time: dominerende time post-cutoff (NULL hvis ingen events).
  bestHourPost: number | null;
  bestDowPost: number | null;
}

interface TrainingRowDb extends Record<string, unknown> {
  profile_id: string;
  tenant_id: string | null;
  total_orders_pre: number | null;
  total_revenue_pre: number | null;
  days_since_last_order_at_cutoff: number | null;
  days_since_first_order_at_cutoff: number | null;
  email_events_30d_pre: number | null;
  sms_events_30d_pre: number | null;
  push_events_30d_pre: number | null;
  orders_post: number | null;
  revenue_post: number | null;
  best_channel_post: string | null;
  best_hour_post: number | null;
  best_dow_post: number | null;
}

async function loadTrainingRows(tenantId: string | null, limit = 20_000): Promise<TrainingRow[]> {
  const tenantClause = tenantId ? sql`AND up.tenant_id = ${tenantId}` : sql``;
  const r = await db.execute<TrainingRowDb>(sql`
    WITH cutoff AS (
      SELECT (now() - interval '${sql.raw(String(LABEL_HORIZON_DAYS))} days') AS ts
    )
    SELECT
      up.id AS profile_id,
      up.tenant_id,
      COALESCE((SELECT COUNT(*) FROM orders o
        WHERE o.customer_id = up.customer_id AND o.created_at < (SELECT ts FROM cutoff)), 0)::int AS total_orders_pre,
      COALESCE((SELECT SUM(o.order_value) FROM orders o
        WHERE o.customer_id = up.customer_id AND o.created_at < (SELECT ts FROM cutoff)), 0)::bigint AS total_revenue_pre,
      (SELECT EXTRACT(DAY FROM ((SELECT ts FROM cutoff) - MAX(o.created_at)))::int FROM orders o
        WHERE o.customer_id = up.customer_id AND o.created_at < (SELECT ts FROM cutoff)) AS days_since_last_order_at_cutoff,
      (SELECT EXTRACT(DAY FROM ((SELECT ts FROM cutoff) - MIN(o.created_at)))::int FROM orders o
        WHERE o.customer_id = up.customer_id AND o.created_at < (SELECT ts FROM cutoff)) AS days_since_first_order_at_cutoff,
      COALESCE((SELECT COUNT(*) FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('email_opened','email_clicked')
          AND e.occurred_at < (SELECT ts FROM cutoff)
          AND e.occurred_at >= (SELECT ts FROM cutoff) - interval '30 days'), 0)::int AS email_events_30d_pre,
      COALESCE((SELECT COUNT(*) FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('sms_clicked','sms_delivered')
          AND e.occurred_at < (SELECT ts FROM cutoff)
          AND e.occurred_at >= (SELECT ts FROM cutoff) - interval '30 days'), 0)::int AS sms_events_30d_pre,
      COALESCE((SELECT COUNT(*) FROM cdp_events e
        WHERE e.profile_id = up.id AND e.event_name IN ('push_opened','push_clicked')
          AND e.occurred_at < (SELECT ts FROM cutoff)
          AND e.occurred_at >= (SELECT ts FROM cutoff) - interval '30 days'), 0)::int AS push_events_30d_pre,
      COALESCE((SELECT COUNT(*) FROM orders o
        WHERE o.customer_id = up.customer_id AND o.created_at >= (SELECT ts FROM cutoff)), 0)::int AS orders_post,
      COALESCE((SELECT SUM(o.order_value) FROM orders o
        WHERE o.customer_id = up.customer_id AND o.created_at >= (SELECT ts FROM cutoff)), 0)::bigint AS revenue_post,
      (
        SELECT channel FROM (
          SELECT 'email' AS channel, COUNT(*) AS c FROM cdp_events e
            WHERE e.profile_id = up.id AND e.event_name IN ('email_opened','email_clicked')
              AND e.occurred_at >= (SELECT ts FROM cutoff)
          UNION ALL
          SELECT 'sms', COUNT(*) FROM cdp_events e
            WHERE e.profile_id = up.id AND e.event_name IN ('sms_clicked','sms_delivered')
              AND e.occurred_at >= (SELECT ts FROM cutoff)
          UNION ALL
          SELECT 'push', COUNT(*) FROM cdp_events e
            WHERE e.profile_id = up.id AND e.event_name IN ('push_opened','push_clicked')
              AND e.occurred_at >= (SELECT ts FROM cutoff)
        ) sub WHERE c > 0 ORDER BY c DESC LIMIT 1
      ) AS best_channel_post,
      (SELECT EXTRACT(HOUR FROM occurred_at)::int FROM cdp_events e
        WHERE e.profile_id = up.id
          AND e.event_name IN ('email_opened','email_clicked','sms_clicked','push_opened','push_clicked')
          AND e.occurred_at >= (SELECT ts FROM cutoff)
        GROUP BY EXTRACT(HOUR FROM occurred_at)
        ORDER BY COUNT(*) DESC LIMIT 1) AS best_hour_post,
      (SELECT EXTRACT(DOW FROM occurred_at)::int FROM cdp_events e
        WHERE e.profile_id = up.id
          AND e.event_name IN ('email_opened','email_clicked','sms_clicked','push_opened','push_clicked')
          AND e.occurred_at >= (SELECT ts FROM cutoff)
        GROUP BY EXTRACT(DOW FROM occurred_at)
        ORDER BY COUNT(*) DESC LIMIT 1) AS best_dow_post
    FROM unified_profiles up
    WHERE up.merged_into_id IS NULL
      AND up.customer_id IS NOT NULL
      ${tenantClause}
    LIMIT ${limit}
  `);
  const rows = (r as unknown as { rows: TrainingRowDb[] }).rows ?? [];
  return rows.map((row) => ({
    profileId: row.profile_id,
    tenantId: row.tenant_id,
    totalOrdersPre: Number(row.total_orders_pre ?? 0),
    totalRevenueOrePre: Number(row.total_revenue_pre ?? 0),
    daysSinceLastOrderAtCutoff: Number(row.days_since_last_order_at_cutoff ?? 999),
    daysSinceFirstOrderAtCutoff: Number(row.days_since_first_order_at_cutoff ?? 0),
    emailEvents30dPre: Number(row.email_events_30d_pre ?? 0),
    smsEvents30dPre: Number(row.sms_events_30d_pre ?? 0),
    pushEvents30dPre: Number(row.push_events_30d_pre ?? 0),
    ordersPost: Number(row.orders_post ?? 0),
    revenueOrePost: Number(row.revenue_post ?? 0),
    bestChannelPost: row.best_channel_post,
    bestHourPost: row.best_hour_post != null ? Number(row.best_hour_post) : null,
    bestDowPost: row.best_dow_post != null ? Number(row.best_dow_post) : null,
  }));
}

// Feature-vektorer (rekkefølge må matche scorer-siden i predictions.ts).
export const CHURN_FEATURES = [
  "daysSinceLastOrder", "totalOrders", "engagement30d", "logRevenue",
];
export const NEXT_PURCHASE_FEATURES = CHURN_FEATURES;
export const CLV_FEATURES = [
  "aov", "purchasesPerYear", "daysSinceLastOrder", "engagement30d",
];
export const CHANNEL_FEATURES = [
  "emailEvents30d", "smsEvents30d", "pushEvents30d", "totalOrders",
];
export const SEND_TIME_FEATURES = [
  "totalEvents30d", "emailRatio", "smsRatio", "pushRatio",
];

function churnFeatures(r: TrainingRow): number[] {
  return [
    r.daysSinceLastOrderAtCutoff,
    r.totalOrdersPre,
    r.emailEvents30dPre + r.smsEvents30dPre + r.pushEvents30dPre,
    Math.log(1 + r.totalRevenueOrePre),
  ];
}
function clvFeatures(r: TrainingRow): number[] {
  const aov = r.totalOrdersPre > 0 ? r.totalRevenueOrePre / r.totalOrdersPre : 0;
  const ppy = r.daysSinceFirstOrderAtCutoff > 0
    ? (r.totalOrdersPre / r.daysSinceFirstOrderAtCutoff) * 365
    : r.totalOrdersPre;
  return [
    aov,
    ppy,
    r.daysSinceLastOrderAtCutoff,
    r.emailEvents30dPre + r.smsEvents30dPre + r.pushEvents30dPre,
  ];
}
function channelFeatures(r: TrainingRow): number[] {
  return [r.emailEvents30dPre, r.smsEvents30dPre, r.pushEvents30dPre, r.totalOrdersPre];
}
function sendTimeFeatures(r: TrainingRow): number[] {
  const total = r.emailEvents30dPre + r.smsEvents30dPre + r.pushEvents30dPre;
  const denom = total || 1;
  return [
    total,
    r.emailEvents30dPre / denom,
    r.smsEvents30dPre / denom,
    r.pushEvents30dPre / denom,
  ];
}

// ---------------------------------------------------------------------
// Hovedfunksjon — kjøres av scheduleren.
// ---------------------------------------------------------------------
export interface TrainResult {
  model: CdpPredictionModel;
  tenantId: string | null;
  status: "trained" | "skipped";
  trainedOn?: number;
  metricBp?: number | null;
  reason?: string;
}

export async function trainAllCdpModels(tenantId: string | null = null): Promise<TrainResult[]> {
  const startedAt = Date.now();
  const rows = await loadTrainingRows(tenantId);
  logger.info(TAG, "loaded training rows", { tenantId, count: rows.length });

  const results: TrainResult[] = [];

  // Holdout split (siste 20% av rader til validering).
  const shuffled = [...rows].sort(() => 0.5 - Math.random());
  const splitIdx = Math.max(0, Math.floor(shuffled.length * 0.8));
  const trainSet = shuffled.slice(0, splitIdx);
  const valSet = shuffled.slice(splitIdx);

  // ---------- Churn (binary: 0 = kjøpte i window, 1 = ingen kjøp = churn) ----------
  try {
    const X = trainSet.map(churnFeatures);
    const y = trainSet.map((r) => (r.ordersPost === 0 ? 1 : 0));
    const w = trainLogreg(X, y, CHURN_FEATURES, { epochs: 250 });
    if (w) {
      const valX = valSet.map(churnFeatures);
      const valY = valSet.map((r) => (r.ordersPost === 0 ? 1 : 0));
      const brier = valX.length ? brierScore(w, valX, valY) : 0;
      await saveArtifact({
        model: "churn", tenantId, algorithm: "logreg", version: ML_MODEL_VERSION,
        weights: w as unknown as Record<string, unknown>, trainedOn: trainSet.length,
        metricBp: Math.round(brier * 10_000),
      });
      results.push({ model: "churn", tenantId, status: "trained", trainedOn: trainSet.length, metricBp: Math.round(brier * 10_000) });
    } else {
      results.push({ model: "churn", tenantId, status: "skipped", reason: "insufficient_rows" });
    }
  } catch (err) {
    logger.warn(TAG, "churn train failed", { error: String(err) });
    results.push({ model: "churn", tenantId, status: "skipped", reason: String(err) });
  }

  // ---------- Next purchase (binary: 1 = kjøpte i window) ----------
  try {
    const X = trainSet.map(churnFeatures);
    const y = trainSet.map((r) => (r.ordersPost > 0 ? 1 : 0));
    const w = trainLogreg(X, y, NEXT_PURCHASE_FEATURES, { epochs: 250 });
    if (w) {
      const valX = valSet.map(churnFeatures);
      const valY = valSet.map((r) => (r.ordersPost > 0 ? 1 : 0));
      const brier = valX.length ? brierScore(w, valX, valY) : 0;
      await saveArtifact({
        model: "next_purchase", tenantId, algorithm: "logreg", version: ML_MODEL_VERSION,
        weights: w as unknown as Record<string, unknown>, trainedOn: trainSet.length,
        metricBp: Math.round(brier * 10_000),
      });
      results.push({ model: "next_purchase", tenantId, status: "trained", trainedOn: trainSet.length, metricBp: Math.round(brier * 10_000) });
    } else {
      results.push({ model: "next_purchase", tenantId, status: "skipped", reason: "insufficient_rows" });
    }
  } catch (err) {
    logger.warn(TAG, "next_purchase train failed", { error: String(err) });
    results.push({ model: "next_purchase", tenantId, status: "skipped", reason: String(err) });
  }

  // ---------- CLV (linreg, target = revenuePost annualisert) ----------
  try {
    // Filtrer til profiler med minst noe historikk for stabilt regresjon.
    const ts = trainSet.filter((r) => r.totalOrdersPre > 0 || r.ordersPost > 0);
    const X = ts.map(clvFeatures);
    const y = ts.map((r) => (r.revenueOrePost * 365) / LABEL_HORIZON_DAYS);
    const w = trainLinreg(X, y, CLV_FEATURES, { epochs: 250 });
    if (w) {
      const vs = valSet.filter((r) => r.totalOrdersPre > 0 || r.ordersPost > 0);
      const valX = vs.map(clvFeatures);
      const valY = vs.map((r) => (r.revenueOrePost * 365) / LABEL_HORIZON_DAYS);
      const m = valX.length ? mape(w, valX, valY) : 0;
      await saveArtifact({
        model: "clv", tenantId, algorithm: "linreg", version: ML_MODEL_VERSION,
        weights: w as unknown as Record<string, unknown>, trainedOn: ts.length,
        metricBp: Math.round(m * 10_000),
      });
      results.push({ model: "clv", tenantId, status: "trained", trainedOn: ts.length, metricBp: Math.round(m * 10_000) });
    } else {
      results.push({ model: "clv", tenantId, status: "skipped", reason: "insufficient_rows" });
    }
  } catch (err) {
    logger.warn(TAG, "clv train failed", { error: String(err) });
    results.push({ model: "clv", tenantId, status: "skipped", reason: String(err) });
  }

  // ---------- Best channel (softmax over email/sms/push) ----------
  try {
    const ts = trainSet.filter((r) => r.bestChannelPost != null);
    const X = ts.map(channelFeatures);
    const y = ts.map((r) => r.bestChannelPost as string);
    const classes = ["email", "sms", "push"];
    const w = trainSoftmax(X, y, classes, CHANNEL_FEATURES, { epochs: 250 });
    if (w) {
      const vs = valSet.filter((r) => r.bestChannelPost != null);
      const valX = vs.map(channelFeatures);
      const valY = vs.map((r) => r.bestChannelPost as string);
      const acc = valX.length ? softmaxAccuracy(w, valX, valY) : 0;
      await saveArtifact({
        model: "best_channel", tenantId, algorithm: "softmax", version: ML_MODEL_VERSION,
        weights: w as unknown as Record<string, unknown>, trainedOn: ts.length,
        metricBp: Math.round(acc * 10_000),
      });
      results.push({ model: "best_channel", tenantId, status: "trained", trainedOn: ts.length, metricBp: Math.round(acc * 10_000) });
    } else {
      results.push({ model: "best_channel", tenantId, status: "skipped", reason: "insufficient_rows" });
    }
  } catch (err) {
    logger.warn(TAG, "best_channel train failed", { error: String(err) });
    results.push({ model: "best_channel", tenantId, status: "skipped", reason: String(err) });
  }

  // ---------- Best send time (k-means klynger på engasjements-mønster) ----------
  try {
    const ts = trainSet.filter((r) => r.bestHourPost != null);
    const X = ts.map(sendTimeFeatures);
    const hours = ts.map((r) => r.bestHourPost as number);
    const w = await trainKmeans(X, hours, SEND_TIME_FEATURES, 4);
    if (w) {
      // Self-reported "klynge-renhet" som metrikk: andel rader hvor
      // klyngens dominerende time matcher den faktiske topp-timen.
      const vs = valSet.filter((r) => r.bestHourPost != null);
      let hits = 0;
      for (const v of vs) {
        const x = sendTimeFeatures(v);
        // Reuse predictKmeans inline for å unngå sirkulær import.
        const xn = x.map((val, i) => (val - w.norm.mean[i]) / (w.norm.std[i] || 1));
        let bestIdx = 0; let bestDist = Infinity;
        for (let c = 0; c < w.centroids.length; c++) {
          let d = 0;
          for (let j = 0; j < xn.length; j++) d += (xn[j] - w.centroids[c][j]) ** 2;
          if (d < bestDist) { bestDist = d; bestIdx = c; }
        }
        if (Math.abs(w.clusterHours[bestIdx] - (v.bestHourPost ?? -1)) <= 1) hits++;
      }
      const purity = vs.length ? hits / vs.length : 0;
      await saveArtifact({
        model: "best_send_time", tenantId, algorithm: "kmeans", version: ML_MODEL_VERSION,
        weights: w as unknown as Record<string, unknown>, trainedOn: ts.length,
        metricBp: Math.round(purity * 10_000),
      });
      results.push({ model: "best_send_time", tenantId, status: "trained", trainedOn: ts.length, metricBp: Math.round(purity * 10_000) });
    } else {
      results.push({ model: "best_send_time", tenantId, status: "skipped", reason: "insufficient_rows" });
    }
  } catch (err) {
    logger.warn(TAG, "best_send_time train failed", { error: String(err) });
    results.push({ model: "best_send_time", tenantId, status: "skipped", reason: String(err) });
  }

  logger.info(TAG, "training finished", { tenantId, durationMs: Date.now() - startedAt, results });
  return results;
}

// ---------------------------------------------------------------------
// Drift-overvåkning: sammenlign tidligere ML-prediksjoner mot faktiske
// utfall i samme 30d-vinduet (predictions hvor computed_at + 30d <= now).
// Returnerer accuracy-metrikk × 10_000 pr. modell.
// ---------------------------------------------------------------------
export interface AccuracySample {
  model: CdpPredictionModel;
  tenantId: string | null;
  metricBp: number | null;
  sampleSize: number;
}

export async function evaluateMlAccuracy(tenantId: string | null = null): Promise<AccuracySample[]> {
  const tenantClause = tenantId ? sql`AND p.tenant_id = ${tenantId}` : sql``;
  const out: AccuracySample[] = [];

  // Helper: hent prediksjoner som er minst 30 d gamle og evaluer.
  const fetchSamples = async (model: CdpPredictionModel) => {
    const r = await db.execute<{
      profile_id: string;
      score: number;
      predicted_channel: string | null;
      predicted_hour: number | null;
      orders_post: number;
      revenue_post: number;
      best_channel_post: string | null;
      best_hour_post: number | null;
    }>(sql`
      SELECT
        p.profile_id,
        p.score,
        p.outcome->>'channel' AS predicted_channel,
        NULLIF(p.outcome->>'hourLocal','')::int AS predicted_hour,
        COALESCE((SELECT COUNT(*) FROM orders o
          JOIN unified_profiles up2 ON up2.customer_id = o.customer_id
          WHERE up2.id = p.profile_id
            AND o.created_at >= p.computed_at
            AND o.created_at < p.computed_at + interval '30 days'), 0)::int AS orders_post,
        COALESCE((SELECT SUM(o.order_value) FROM orders o
          JOIN unified_profiles up2 ON up2.customer_id = o.customer_id
          WHERE up2.id = p.profile_id
            AND o.created_at >= p.computed_at
            AND o.created_at < p.computed_at + interval '30 days'), 0)::bigint AS revenue_post,
        (SELECT channel FROM (
          SELECT 'email' AS channel, COUNT(*) AS c FROM cdp_events e
            WHERE e.profile_id = p.profile_id AND e.event_name IN ('email_opened','email_clicked')
              AND e.occurred_at >= p.computed_at AND e.occurred_at < p.computed_at + interval '30 days'
          UNION ALL
          SELECT 'sms', COUNT(*) FROM cdp_events e
            WHERE e.profile_id = p.profile_id AND e.event_name IN ('sms_clicked','sms_delivered')
              AND e.occurred_at >= p.computed_at AND e.occurred_at < p.computed_at + interval '30 days'
          UNION ALL
          SELECT 'push', COUNT(*) FROM cdp_events e
            WHERE e.profile_id = p.profile_id AND e.event_name IN ('push_opened','push_clicked')
              AND e.occurred_at >= p.computed_at AND e.occurred_at < p.computed_at + interval '30 days'
        ) sub WHERE c > 0 ORDER BY c DESC LIMIT 1) AS best_channel_post,
        (SELECT EXTRACT(HOUR FROM e.occurred_at)::int FROM cdp_events e
          WHERE e.profile_id = p.profile_id
            AND e.event_name IN ('email_opened','email_clicked','sms_clicked','push_opened','push_clicked')
            AND e.occurred_at >= p.computed_at AND e.occurred_at < p.computed_at + interval '30 days'
          GROUP BY EXTRACT(HOUR FROM e.occurred_at)
          ORDER BY COUNT(*) DESC LIMIT 1) AS best_hour_post
      FROM cdp_predictions p
      WHERE p.model = ${model}
        AND p.model_version LIKE 'ml-%'
        AND p.computed_at < now() - interval '30 days'
        AND p.computed_at > now() - interval '120 days'
        ${tenantClause}
      LIMIT 5000
    `);
    return (r as unknown as { rows: Array<{
      profile_id: string; score: number;
      predicted_channel: string | null; predicted_hour: number | null;
      orders_post: number; revenue_post: number;
      best_channel_post: string | null; best_hour_post: number | null;
    }> }).rows ?? [];
  };

  for (const model of ["churn", "next_purchase", "clv", "best_channel", "best_send_time"] as CdpPredictionModel[]) {
    try {
      const samples = await fetchSamples(model);
      if (samples.length === 0) {
        out.push({ model, tenantId, metricBp: null, sampleSize: 0 });
        continue;
      }
      let metric: number | null = null;
      if (model === "churn") {
        let s = 0;
        for (const row of samples) {
          const p = Number(row.score) / 10_000;
          const actual = row.orders_post === 0 ? 1 : 0;
          s += (p - actual) ** 2;
        }
        metric = s / samples.length;
      } else if (model === "next_purchase") {
        let s = 0;
        for (const row of samples) {
          const p = Number(row.score) / 10_000;
          const actual = row.orders_post > 0 ? 1 : 0;
          s += (p - actual) ** 2;
        }
        metric = s / samples.length;
      } else if (model === "clv") {
        // CLV: score = forventet 12mnd-øre. Faktisk = revenue_post * 12.
        let s = 0; let n = 0;
        for (const row of samples) {
          const actual = Number(row.revenue_post) * 12;
          if (actual <= 0) continue;
          s += Math.abs(Number(row.score) - actual) / Math.max(1, actual);
          n++;
        }
        metric = n === 0 ? null : s / n;
      } else if (model === "best_channel") {
        // Hit-rate: anbefalt kanal (outcome.channel) === kanal kunden
        // faktisk åpnet/klikket mest på i 30d-vinduet etter prediksjon.
        let hits = 0; let n = 0;
        for (const row of samples) {
          if (!row.best_channel_post || !row.predicted_channel) continue;
          if (row.predicted_channel === row.best_channel_post) hits++;
          n++;
        }
        metric = n === 0 ? null : hits / n;
      } else if (model === "best_send_time") {
        // Predicted hour: foretrekk outcome.hourLocal (ML lagrer hour
        // både i score og outcome), fall tilbake på score for bakover-
        // kompatibilitet. Faktisk = best_hour_post (±1 t toleranse).
        let hits = 0; let n = 0;
        for (const row of samples) {
          if (row.best_hour_post == null) continue;
          const predicted = row.predicted_hour != null ? row.predicted_hour : Number(row.score);
          if (Math.abs(predicted - row.best_hour_post) <= 1) hits++;
          n++;
        }
        metric = n === 0 ? null : hits / n;
      }
      out.push({
        model,
        tenantId,
        metricBp: metric != null ? Math.round(metric * 10_000) : null,
        sampleSize: samples.length,
      });
    } catch (err) {
      logger.warn(TAG, "accuracy eval failed", { model, error: String(err) });
      out.push({ model, tenantId, metricBp: null, sampleSize: 0 });
    }
  }
  return out;
}

export { TRAINING_LOOKBACK_DAYS, LABEL_HORIZON_DAYS };
