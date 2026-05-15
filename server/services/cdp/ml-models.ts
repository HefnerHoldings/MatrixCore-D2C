// Task #2326 — ML-modeller for CDP-prediksjoner.
//
// Trener og scorer modeller med TensorFlow.js (logistic/linear regression
// + softmax) og ml-kmeans. Vekter persisteres som JSON i
// cdp_model_artifacts og lastes ved scoring. Hvis ingen aktiv artefakt
// finnes, faller `predictWithFallback` tilbake på `statsScorer`.
//
// Vi bruker reine JS-implementasjoner istedenfor å laste tfjs-tunge
// graf-modeller — feature-vektorene er små (4-7 dimensjoner) og volumet
// er kundedrevet, så batch gradient descent + serialiserte vekter er
// raskere og enklere å lagre.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import type { CdpPredictionModel } from "@shared/schema";

const TAG = "CDP/ML";

export const ML_MODEL_VERSION = "ml-v1";
export const STATS_MODEL_VERSION = "stats-v1";

// Minste antall labels før vi tør trene en modell. Under terskelen
// returneres null fra trainers og scoreren faller tilbake på statistikk.
const MIN_TRAINING_ROWS = 50;
const MIN_KMEANS_ROWS = 30;

// ---------------------------------------------------------------------
// Generic types
// ---------------------------------------------------------------------
export interface FeatureNorm {
  mean: number[];
  std: number[];
}

export interface LogregWeights {
  bias: number;
  coefficients: number[];
  norm: FeatureNorm;
  featureNames: string[];
}

export interface LinregWeights extends LogregWeights {
  // Skalerte target-statistikker — predictions returneres tilbake i
  // original-skala via mean+std.
  targetMean: number;
  targetStd: number;
}

export interface SoftmaxWeights {
  classes: string[];
  // [classes][features+1] (siste kolonne = bias)
  matrix: number[][];
  norm: FeatureNorm;
  featureNames: string[];
}

export interface KmeansWeights {
  centroids: number[][];
  // For hver klynge: hyppigste hour-of-day (output) og klyngens størrelse.
  clusterHours: number[];
  clusterSizes: number[];
  norm: FeatureNorm;
  featureNames: string[];
}

// ---------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------
function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function softmax(z: number[]): number[] {
  const max = Math.max(...z);
  const exps = z.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((v) => v / sum);
}

function computeNorm(rows: number[][]): FeatureNorm {
  const dims = rows[0]?.length ?? 0;
  const mean = new Array(dims).fill(0);
  const std = new Array(dims).fill(0);
  if (rows.length === 0) return { mean, std };
  for (const r of rows) for (let i = 0; i < dims; i++) mean[i] += r[i];
  for (let i = 0; i < dims; i++) mean[i] /= rows.length;
  for (const r of rows) for (let i = 0; i < dims; i++) std[i] += (r[i] - mean[i]) ** 2;
  for (let i = 0; i < dims; i++) std[i] = Math.sqrt(std[i] / rows.length) || 1;
  return { mean, std };
}

function normalize(row: number[], norm: FeatureNorm): number[] {
  return row.map((v, i) => (v - (norm.mean[i] ?? 0)) / (norm.std[i] || 1));
}

// ---------------------------------------------------------------------
// Logistic regression — gradient descent (binary)
// ---------------------------------------------------------------------
export function trainLogreg(
  rawX: number[][],
  y: number[],
  featureNames: string[],
  opts: { lr?: number; epochs?: number; l2?: number } = {},
): LogregWeights | null {
  if (rawX.length < MIN_TRAINING_ROWS || rawX.length !== y.length) return null;
  const lr = opts.lr ?? 0.05;
  const epochs = opts.epochs ?? 200;
  const l2 = opts.l2 ?? 1e-3;
  const norm = computeNorm(rawX);
  const X = rawX.map((r) => normalize(r, norm));
  const dims = X[0]!.length;
  const w = new Array(dims).fill(0);
  let b = 0;
  const n = X.length;
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(dims).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < dims; j++) z += w[j] * X[i][j];
      const p = sigmoid(z);
      const err = p - y[i];
      gb += err;
      for (let j = 0; j < dims; j++) gw[j] += err * X[i][j];
    }
    b -= (lr * gb) / n;
    for (let j = 0; j < dims; j++) w[j] -= lr * (gw[j] / n + l2 * w[j]);
  }
  return { bias: b, coefficients: w, norm, featureNames };
}

export function predictLogreg(weights: LogregWeights, rawRow: number[]): number {
  const x = normalize(rawRow, weights.norm);
  let z = weights.bias;
  for (let j = 0; j < weights.coefficients.length; j++) z += weights.coefficients[j] * x[j];
  return sigmoid(z);
}

export function brierScore(weights: LogregWeights, rawX: number[][], y: number[]): number {
  if (rawX.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < rawX.length; i++) {
    const p = predictLogreg(weights, rawX[i]);
    sum += (p - y[i]) ** 2;
  }
  return sum / rawX.length;
}

// ---------------------------------------------------------------------
// Linear regression for CLV — gradient descent on standardized target.
// ---------------------------------------------------------------------
export function trainLinreg(
  rawX: number[][],
  rawY: number[],
  featureNames: string[],
  opts: { lr?: number; epochs?: number; l2?: number } = {},
): LinregWeights | null {
  if (rawX.length < MIN_TRAINING_ROWS) return null;
  const lr = opts.lr ?? 0.05;
  const epochs = opts.epochs ?? 200;
  const l2 = opts.l2 ?? 1e-3;
  const norm = computeNorm(rawX);
  const X = rawX.map((r) => normalize(r, norm));
  const targetMean = rawY.reduce((a, b) => a + b, 0) / rawY.length;
  const targetStd = Math.sqrt(
    rawY.reduce((a, b) => a + (b - targetMean) ** 2, 0) / rawY.length,
  ) || 1;
  const y = rawY.map((v) => (v - targetMean) / targetStd);
  const dims = X[0]!.length;
  const w = new Array(dims).fill(0);
  let b = 0;
  const n = X.length;
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(dims).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let pred = b;
      for (let j = 0; j < dims; j++) pred += w[j] * X[i][j];
      const err = pred - y[i];
      gb += err;
      for (let j = 0; j < dims; j++) gw[j] += err * X[i][j];
    }
    b -= (lr * gb) / n;
    for (let j = 0; j < dims; j++) w[j] -= lr * (gw[j] / n + l2 * w[j]);
  }
  return { bias: b, coefficients: w, norm, featureNames, targetMean, targetStd };
}

export function predictLinreg(weights: LinregWeights, rawRow: number[]): number {
  const x = normalize(rawRow, weights.norm);
  let pred = weights.bias;
  for (let j = 0; j < weights.coefficients.length; j++) pred += weights.coefficients[j] * x[j];
  return Math.max(0, pred * weights.targetStd + weights.targetMean);
}

// MAPE × 1 (returnerer brøk; multipliseres med 10000 før lagring).
export function mape(weights: LinregWeights, rawX: number[][], rawY: number[]): number {
  if (rawX.length === 0) return 0;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < rawX.length; i++) {
    if (rawY[i] <= 0) continue;
    const p = predictLinreg(weights, rawX[i]);
    sum += Math.abs(p - rawY[i]) / Math.max(1, rawY[i]);
    n++;
  }
  return n === 0 ? 0 : sum / n;
}

// ---------------------------------------------------------------------
// Softmax (multinomial logistic) for best-channel.
// ---------------------------------------------------------------------
export function trainSoftmax(
  rawX: number[][],
  yLabels: string[],
  classes: string[],
  featureNames: string[],
  opts: { lr?: number; epochs?: number; l2?: number } = {},
): SoftmaxWeights | null {
  if (rawX.length < MIN_TRAINING_ROWS) return null;
  const lr = opts.lr ?? 0.1;
  const epochs = opts.epochs ?? 200;
  const l2 = opts.l2 ?? 1e-3;
  const norm = computeNorm(rawX);
  const X = rawX.map((r) => normalize(r, norm));
  const dims = X[0]!.length;
  const k = classes.length;
  // matrix[c] = w0..wD-1, bias
  const matrix = Array.from({ length: k }, () => new Array(dims + 1).fill(0));
  const yIdx = yLabels.map((l) => classes.indexOf(l));
  const n = X.length;
  for (let ep = 0; ep < epochs; ep++) {
    const grad = Array.from({ length: k }, () => new Array(dims + 1).fill(0));
    for (let i = 0; i < n; i++) {
      const z: number[] = [];
      for (let c = 0; c < k; c++) {
        let s = matrix[c][dims];
        for (let j = 0; j < dims; j++) s += matrix[c][j] * X[i][j];
        z.push(s);
      }
      const p = softmax(z);
      for (let c = 0; c < k; c++) {
        const err = p[c] - (yIdx[i] === c ? 1 : 0);
        for (let j = 0; j < dims; j++) grad[c][j] += err * X[i][j];
        grad[c][dims] += err;
      }
    }
    for (let c = 0; c < k; c++) {
      for (let j = 0; j < dims; j++) matrix[c][j] -= lr * (grad[c][j] / n + l2 * matrix[c][j]);
      matrix[c][dims] -= (lr * grad[c][dims]) / n;
    }
  }
  return { classes, matrix, norm, featureNames };
}

export function predictSoftmax(weights: SoftmaxWeights, rawRow: number[]): {
  label: string;
  probs: Record<string, number>;
} {
  const x = normalize(rawRow, weights.norm);
  const dims = x.length;
  const z: number[] = [];
  for (let c = 0; c < weights.classes.length; c++) {
    let s = weights.matrix[c][dims];
    for (let j = 0; j < dims; j++) s += weights.matrix[c][j] * x[j];
    z.push(s);
  }
  const p = softmax(z);
  let bestIdx = 0;
  for (let i = 1; i < p.length; i++) if (p[i] > p[bestIdx]) bestIdx = i;
  const probs: Record<string, number> = {};
  weights.classes.forEach((c, i) => (probs[c] = p[i]));
  return { label: weights.classes[bestIdx], probs };
}

export function softmaxAccuracy(
  weights: SoftmaxWeights,
  rawX: number[][],
  yLabels: string[],
): number {
  if (rawX.length === 0) return 0;
  let hits = 0;
  for (let i = 0; i < rawX.length; i++) {
    const { label } = predictSoftmax(weights, rawX[i]);
    if (label === yLabels[i]) hits++;
  }
  return hits / rawX.length;
}

// ---------------------------------------------------------------------
// K-means — best send time. Klynger features [hour, dayOfWeek, channel-mix]
// og bruker dominerende time pr. klynge som "beste" send-tid.
// ---------------------------------------------------------------------
export async function trainKmeans(
  rawX: number[][],
  hours: number[],
  featureNames: string[],
  k = 4,
): Promise<KmeansWeights | null> {
  if (rawX.length < MIN_KMEANS_ROWS) return null;
  const norm = computeNorm(rawX);
  const X = rawX.map((r) => normalize(r, norm));
  const { kmeans } = await import("ml-kmeans");
  const result = kmeans(X, Math.min(k, X.length), { seed: 42, maxIterations: 50 });
  const centroids = result.centroids;
  const clusterHours = new Array(centroids.length).fill(9);
  const clusterSizes = new Array(centroids.length).fill(0);
  // For hver klynge: tell hour-frekvenser og pick mode.
  const hourCounts: Map<number, number>[] = centroids.map(() => new Map());
  for (let i = 0; i < X.length; i++) {
    const c = result.clusters[i];
    clusterSizes[c]++;
    const h = hours[i];
    hourCounts[c].set(h, (hourCounts[c].get(h) ?? 0) + 1);
  }
  for (let c = 0; c < centroids.length; c++) {
    let bestHour = 9;
    let bestCount = -1;
    for (const [h, cnt] of hourCounts[c]) {
      if (cnt > bestCount) { bestCount = cnt; bestHour = h; }
    }
    clusterHours[c] = bestHour;
  }
  return { centroids, clusterHours, clusterSizes, norm, featureNames };
}

export function predictKmeans(weights: KmeansWeights, rawRow: number[]): number {
  const x = normalize(rawRow, weights.norm);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let c = 0; c < weights.centroids.length; c++) {
    let d = 0;
    for (let j = 0; j < x.length; j++) d += (x[j] - weights.centroids[c][j]) ** 2;
    if (d < bestDist) { bestDist = d; bestIdx = c; }
  }
  return weights.clusterHours[bestIdx];
}

// ---------------------------------------------------------------------
// Artifact persistence
// ---------------------------------------------------------------------
export interface LoadedArtifact {
  id: string;
  algorithm: string;
  version: string;
  weights: Record<string, unknown>;
  trainedOn: number;
  metricBp: number | null;
  trainedAt: string;
}

export async function loadActiveArtifact(
  model: CdpPredictionModel,
  tenantId: string | null,
): Promise<LoadedArtifact | null> {
  const tenantClause = tenantId
    ? sql`tenant_id = ${tenantId}`
    : sql`tenant_id IS NULL`;
  const r = await db.execute<{
    id: string;
    algorithm: string;
    version: string;
    weights: Record<string, unknown>;
    trained_on: number;
    metric_bp: number | null;
    trained_at: string;
  }>(sql`
    SELECT id, algorithm, version, weights, trained_on, metric_bp, trained_at
    FROM cdp_model_artifacts
    WHERE model = ${model} AND ${tenantClause} AND active = true
    ORDER BY trained_at DESC LIMIT 1
  `);
  const rows = (r as unknown as { rows: Array<{
    id: string; algorithm: string; version: string; weights: Record<string, unknown>;
    trained_on: number; metric_bp: number | null; trained_at: string;
  }> }).rows ?? [];
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    algorithm: row.algorithm,
    version: row.version,
    weights: row.weights,
    trainedOn: Number(row.trained_on ?? 0),
    metricBp: row.metric_bp != null ? Number(row.metric_bp) : null,
    trainedAt: row.trained_at,
  };
}

export async function saveArtifact(args: {
  model: CdpPredictionModel;
  tenantId: string | null;
  algorithm: string;
  version: string;
  weights: Record<string, unknown>;
  trainedOn: number;
  metricBp: number | null;
}): Promise<void> {
  const tenantClause = args.tenantId
    ? sql`tenant_id = ${args.tenantId}`
    : sql`tenant_id IS NULL`;
  // Deaktiver tidligere aktive artefakter for samme (model, tenant) og
  // sett inn ny aktiv. Vi bruker eksplisitt UPDATE + INSERT istedenfor
  // transaksjon — race ved samtidig training er akseptabelt (siste
  // skriver vinner og tidligere blir bare deaktivert ved neste run).
  await db.execute(sql`
    UPDATE cdp_model_artifacts SET active = false
    WHERE model = ${args.model} AND ${tenantClause} AND active = true
  `);
  await db.execute(sql`
    INSERT INTO cdp_model_artifacts (tenant_id, model, version, algorithm, weights, trained_on, metric_bp, active, trained_at)
    VALUES (
      ${args.tenantId}, ${args.model}, ${args.version}, ${args.algorithm},
      ${JSON.stringify(args.weights)}::jsonb, ${args.trainedOn}, ${args.metricBp},
      true, now()
    )
  `);
  logger.info(TAG, "artifact saved", {
    model: args.model,
    tenantId: args.tenantId,
    algorithm: args.algorithm,
    version: args.version,
    trainedOn: args.trainedOn,
    metricBp: args.metricBp,
  });
}

export async function listArtifactSummary(): Promise<Array<{
  model: string;
  tenantId: string | null;
  version: string;
  algorithm: string;
  trainedOn: number;
  metricBp: number | null;
  trainedAt: string;
}>> {
  const r = await db.execute<{
    model: string; tenant_id: string | null; version: string; algorithm: string;
    trained_on: number; metric_bp: number | null; trained_at: string;
  }>(sql`
    SELECT model, tenant_id, version, algorithm, trained_on, metric_bp, trained_at
    FROM cdp_model_artifacts
    WHERE active = true
    ORDER BY trained_at DESC
  `);
  const rows = (r as unknown as { rows: Array<{
    model: string; tenant_id: string | null; version: string; algorithm: string;
    trained_on: number; metric_bp: number | null; trained_at: string;
  }> }).rows ?? [];
  return rows.map((row) => ({
    model: row.model,
    tenantId: row.tenant_id,
    version: row.version,
    algorithm: row.algorithm,
    trainedOn: Number(row.trained_on ?? 0),
    metricBp: row.metric_bp != null ? Number(row.metric_bp) : null,
    trainedAt: row.trained_at,
  }));
}
