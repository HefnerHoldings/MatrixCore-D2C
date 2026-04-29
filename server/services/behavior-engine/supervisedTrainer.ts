// Task #309 — Supervisert lag av composite-scoringen.
//
// Når analytikere har bekreftet ≥ 50 profiler som fraud/safe via admin-UI,
// trener denne modulen en enkel logistisk regresjon på adferds-features og
// lagrer modellen til disk. Composite-scoringen i `index.ts` henter modell-
// prediksjon i stedet for stub-verdien 0 — det gir oss et reelt 4-lags-
// score der "supervisert" faktisk reflekterer historiske beslutninger.
//
// Designet er bevisst dependency-fritt: ingen TF/sklearn — bare gradient-
// nedstigning på en logistisk regresjon (sigmoid + L2). Det holder lett for
// 50–10 000 etiketter, kjører på millisekunder, og artefaktet er en JSON-fil
// som er trivielt å versjonere via `model_runs`-tabellen.
import fs from "node:fs";
import path from "node:path";
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------
// Feature-uttrekk
// ---------------------------------------------------------------------------
//
// Stabil rekkefølge på features er KRITISK — modell-vektene er indeksert per
// posisjon. Endrer du listen må modellen re-trenes (gjøres automatisk neste
// gang `processSupervisedTraining` kjører).
export const FEATURE_NAMES = [
  "median_dwell_ms",
  "median_flight_ms",
  "paste_ratio",
  "correction_ratio",
  "mouse_linearity_median",
  "session_count_log",
  "order_count_log",
  "honeypot_filled",
  "webdriver_detected",
  "submit_time_ms",
  "paste_event_count",
  "field_correction_count",
  "session_mouse_linearity",
  "avg_dwell_time_ms",
  "avg_flight_time_ms",
] as const;

export type FeatureName = typeof FEATURE_NAMES[number];

export interface RawFeatureInput {
  median_dwell_ms?: number | null;
  median_flight_ms?: number | null;
  paste_ratio?: number | null;
  correction_ratio?: number | null;
  mouse_linearity_median?: number | null;
  session_count?: number | null;
  order_count?: number | null;
  honeypot_filled?: boolean | null;
  webdriver_detected?: boolean | null;
  submit_time_ms?: number | null;
  paste_event_count?: number | null;
  field_correction_count?: number | null;
  session_mouse_linearity?: number | null;
  avg_dwell_time_ms?: number | null;
  avg_flight_time_ms?: number | null;
}

// Normaliserer alle features til ca 0–1 så gradienten er stabil uten en
// separat standardiseringspipeline. Klipper ekstremverdier.
export function buildFeatureVector(input: RawFeatureInput): number[] {
  const clip01 = (n: number) => Math.max(0, Math.min(1, n));
  const dwell = (input.median_dwell_ms ?? input.avg_dwell_time_ms ?? 0) / 2000;
  const flight = (input.median_flight_ms ?? input.avg_flight_time_ms ?? 0) / 2000;
  const paste = (input.paste_ratio ?? 0) / 100;
  const correction = (input.correction_ratio ?? 0) / 100;
  const linearity = (input.mouse_linearity_median ?? 0) / 100;
  const sessLog = Math.log1p(Math.max(0, input.session_count ?? 0)) / Math.log(100);
  const orderLog = Math.log1p(Math.max(0, input.order_count ?? 0)) / Math.log(20);
  const honeypot = input.honeypot_filled ? 1 : 0;
  const webdriver = input.webdriver_detected ? 1 : 0;
  const submit = (input.submit_time_ms ?? 0) > 0 ? clip01((input.submit_time_ms ?? 0) / 10000) : 0.5;
  const pasteCnt = clip01((input.paste_event_count ?? 0) / 10);
  const correctionCnt = clip01((input.field_correction_count ?? 0) / 10);
  const sessLin = (input.session_mouse_linearity ?? input.mouse_linearity_median ?? 0) / 100;
  const avgDwell = (input.avg_dwell_time_ms ?? 0) / 2000;
  const avgFlight = (input.avg_flight_time_ms ?? 0) / 2000;
  return [
    clip01(dwell), clip01(flight), clip01(paste), clip01(correction), clip01(linearity),
    clip01(sessLog), clip01(orderLog), honeypot, webdriver, submit,
    pasteCnt, correctionCnt, clip01(sessLin), clip01(avgDwell), clip01(avgFlight),
  ];
}

// ---------------------------------------------------------------------------
// Modell-format og disk-IO
// ---------------------------------------------------------------------------
export interface SupervisedModel {
  tenantId: string;
  modelKind: "logistic_regression";
  version: number;
  trainedAt: string;
  rowCount: number;
  positiveCount: number;
  negativeCount: number;
  featureNames: string[];
  weights: number[];
  bias: number;
  metrics: {
    precision: number;
    recall: number;
    f1: number;
    accuracy: number;
    holdoutSize: number;
  };
}

const MIN_LABELS_TO_TRAIN = 50;
const MODEL_DIR = path.join(process.cwd(), "data", "behavioral-models");

function modelPath(tenantId: string, version: number): string {
  return path.join(MODEL_DIR, `${tenantId}-supervised-v${version}.json`);
}

function ensureDir(): void {
  if (!fs.existsSync(MODEL_DIR)) {
    fs.mkdirSync(MODEL_DIR, { recursive: true });
  }
}

// Cache per tenant — lazy-loaded ved første scoring og invalidatert når en
// ny modell promoteres.
const modelCache = new Map<string, SupervisedModel | null>();

export function invalidateModelCache(tenantId: string): void {
  modelCache.delete(tenantId);
}

export async function loadActiveModel(tenantId: string): Promise<SupervisedModel | null> {
  if (modelCache.has(tenantId)) return modelCache.get(tenantId) ?? null;
  try {
    const rows = await db.execute<{ artifact_path: string | null; version: number }>(sql`
      SELECT artifact_path, version FROM model_runs
        WHERE tenant_id = ${tenantId}
          AND model_kind = 'supervised'
          AND status = 'active'
        ORDER BY version DESC
        LIMIT 1
    `);
    const r = rows.rows[0];
    if (!r || !r.artifact_path || !fs.existsSync(r.artifact_path)) {
      modelCache.set(tenantId, null);
      return null;
    }
    const raw = fs.readFileSync(r.artifact_path, "utf8");
    const model = JSON.parse(raw) as SupervisedModel;
    modelCache.set(tenantId, model);
    return model;
  } catch (err) {
    logger.warn("SupervisedTrainer", `loadActiveModel: ${errMsg(err)}`);
    modelCache.set(tenantId, null);
    return null;
  }
}

// Returnerer 0–100 score. Hvis ingen aktiv modell finnes ennå, returnerer 0
// så composite-scoringen oppfører seg som før (bare regler + signaturer).
export async function predictSupervisedScore(
  tenantId: string,
  features: RawFeatureInput,
): Promise<number> {
  const model = await loadActiveModel(tenantId);
  return predictWithModel(model, features);
}

// Når kalleren allerede har en lastet modell (f.eks. fra loadActiveModel),
// kan denne brukes for å unngå dobbelt-lasting. Returnerer 0 hvis model=null.
export function predictWithModel(
  model: SupervisedModel | null,
  features: RawFeatureInput,
): number {
  if (!model) return 0;
  const x = buildFeatureVector(features);
  return Math.round(scoreWithModel(model, x) * 100);
}

function scoreWithModel(model: SupervisedModel, x: number[]): number {
  let z = model.bias;
  const n = Math.min(model.weights.length, x.length);
  for (let i = 0; i < n; i += 1) z += model.weights[i] * x[i];
  return sigmoid(z);
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

// ---------------------------------------------------------------------------
// Trening
// ---------------------------------------------------------------------------
interface TrainingRow {
  label: number; // 1 = confirmed_fraud, 0 = confirmed_safe
  features: number[];
}

interface TrainResult {
  trained: boolean;
  reason?: string;
  model?: SupervisedModel;
}

export interface TrainOptions {
  tenantId: string;
  /**
   * Hvis sann hopper vi over "ingenting nytt siden forrige trening"-sjekken.
   * Brukes av admin-API når en analytiker eksplisitt klikker "Tren nå".
   */
  force?: boolean;
}

export async function trainSupervisedModel(opts: TrainOptions): Promise<TrainResult> {
  const tenantId = opts.tenantId;
  await ensureModelRunsTable();

  // Sjekk om vi har nye etiketter siden forrige trening (med mindre force)
  if (!opts.force) {
    const stale = await db.execute<{ has_new: boolean }>(sql`
      WITH last_train AS (
        SELECT MAX(created_at) AS at FROM model_runs
          WHERE tenant_id = ${tenantId} AND model_kind = 'supervised' AND status = 'active'
      )
      SELECT EXISTS (
        SELECT 1 FROM analyst_labels
          WHERE tenant_id = ${tenantId}
            AND reference_kind = 'profile'
            AND label IN ('confirmed_fraud', 'confirmed_safe')
            AND (
              (SELECT at FROM last_train) IS NULL
              OR labeled_at > (SELECT at FROM last_train)
            )
      ) AS has_new
    `);
    if (!stale.rows[0]?.has_new) {
      return { trained: false, reason: "no_new_labels" };
    }
  }

  const rows = await loadTrainingData(tenantId);
  if (rows.length < MIN_LABELS_TO_TRAIN) {
    return { trained: false, reason: `not_enough_labels (${rows.length}/${MIN_LABELS_TO_TRAIN})` };
  }

  const positive = rows.filter((r) => r.label === 1).length;
  const negative = rows.length - positive;
  if (positive === 0 || negative === 0) {
    return { trained: false, reason: "single_class" };
  }

  // 80/20 holdout for ærlig presisjon
  const shuffled = shuffle(rows.slice(), tenantId);
  const splitAt = Math.max(1, Math.floor(shuffled.length * 0.8));
  const train = shuffled.slice(0, splitAt);
  const holdout = shuffled.slice(splitAt);

  const { weights, bias } = fitLogistic(train);
  const metrics = evaluate({ weights, bias }, holdout.length > 0 ? holdout : train);

  // Versjon = (forrige aktive) + 1
  const versionRow = await db.execute<{ next_version: number }>(sql`
    SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM model_runs
      WHERE tenant_id = ${tenantId} AND model_kind = 'supervised'
  `);
  const version = Number(versionRow.rows[0]?.next_version ?? 1);

  const model: SupervisedModel = {
    tenantId,
    modelKind: "logistic_regression",
    version,
    trainedAt: new Date().toISOString(),
    rowCount: rows.length,
    positiveCount: positive,
    negativeCount: negative,
    featureNames: [...FEATURE_NAMES],
    weights,
    bias,
    metrics,
  };

  ensureDir();
  const artifact = modelPath(tenantId, version);
  fs.writeFileSync(artifact, JSON.stringify(model, null, 2));

  // Marker tidligere aktive som rolled_back, sett denne som active
  await db.execute(sql`
    UPDATE model_runs
      SET status = 'rolled_back'
      WHERE tenant_id = ${tenantId} AND model_kind = 'supervised' AND status = 'active'
  `);
  await db.execute(sql`
    INSERT INTO model_runs (
      tenant_id, model_kind, version, trained_on_from, trained_on_to,
      row_count, positive_count, metrics, artifact_path, status, promoted_at
    ) VALUES (
      ${tenantId}, 'supervised', ${version}, NULL, NOW(),
      ${rows.length}, ${positive}, ${JSON.stringify(metrics)}::jsonb,
      ${artifact}, 'active', NOW()
    )
  `);

  invalidateModelCache(tenantId);
  logger.info(
    "SupervisedTrainer",
    `Trente v${version} for ${tenantId}: ${rows.length} rader (${positive}+/${negative}-) precision=${metrics.precision.toFixed(2)} f1=${metrics.f1.toFixed(2)}`,
  );

  return { trained: true, model };
}

interface TrainingDataRow extends Record<string, unknown> {
  label: string;
  median_dwell_ms: number | null;
  median_flight_ms: number | null;
  paste_ratio: number | null;
  correction_ratio: number | null;
  mouse_linearity_median: number | null;
  session_count: number | null;
  order_count: number | null;
  honeypot_filled: boolean | null;
  webdriver_detected: boolean | null;
  submit_time_ms: number | null;
  paste_event_count: number | null;
  field_correction_count: number | null;
  session_mouse_linearity: number | null;
  avg_dwell_time_ms: number | null;
  avg_flight_time_ms: number | null;
}

async function loadTrainingData(tenantId: string): Promise<TrainingRow[]> {
  // Bruker kun kind='profile' (peker direkte på behavioral_profiles.id) og
  // tar siste etikett per profil (DISTINCT ON). Joiner med ferskeste sesjons-
  // metrikk for samme visitor.
  const result = await db.execute<TrainingDataRow>(sql`
    WITH latest_label AS (
      SELECT DISTINCT ON (al.reference_id)
        al.reference_id, al.label, al.labeled_at
      FROM analyst_labels al
      WHERE al.tenant_id = ${tenantId}
        AND al.reference_kind = 'profile'
        AND al.label IN ('confirmed_fraud', 'confirmed_safe')
      ORDER BY al.reference_id, al.labeled_at DESC
    )
    SELECT
      ll.label,
      bp.median_dwell_ms, bp.median_flight_ms, bp.paste_ratio,
      bp.correction_ratio, bp.mouse_linearity_median,
      bp.session_count, bp.order_count,
      bsm.honeypot_filled, bsm.webdriver_detected, bsm.submit_time_ms,
      bsm.paste_event_count, bsm.field_correction_count,
      bsm.mouse_linearity_score AS session_mouse_linearity,
      bsm.avg_dwell_time_ms, bsm.avg_flight_time_ms
    FROM latest_label ll
    JOIN behavioral_profiles bp ON bp.id = ll.reference_id
    LEFT JOIN LATERAL (
      SELECT honeypot_filled, webdriver_detected, submit_time_ms,
             paste_event_count, field_correction_count, mouse_linearity_score,
             avg_dwell_time_ms, avg_flight_time_ms
      FROM behavioral_session_metrics m
      WHERE m.tenant_id = bp.tenant_id AND m.visitor_id = bp.visitor_id
      ORDER BY m.updated_at DESC
      LIMIT 1
    ) bsm ON TRUE
    WHERE bp.tenant_id = ${tenantId}
  `);

  return result.rows.map((r) => ({
    label: r.label === "confirmed_fraud" ? 1 : 0,
    features: buildFeatureVector(r),
  }));
}

// ---------------------------------------------------------------------------
// Logistisk regresjon — gradient descent med L2.
// ---------------------------------------------------------------------------
function fitLogistic(rows: TrainingRow[]): { weights: number[]; bias: number } {
  const dim = rows[0].features.length;
  const weights = new Array<number>(dim).fill(0);
  let bias = 0;
  const lr = 0.1;
  const epochs = 400;
  const l2 = 0.01;
  const n = rows.length;

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const gradW = new Array<number>(dim).fill(0);
    let gradB = 0;
    for (const row of rows) {
      let z = bias;
      for (let i = 0; i < dim; i += 1) z += weights[i] * row.features[i];
      const p = sigmoid(z);
      const err = p - row.label;
      gradB += err;
      for (let i = 0; i < dim; i += 1) gradW[i] += err * row.features[i];
    }
    bias -= (lr * gradB) / n;
    for (let i = 0; i < dim; i += 1) {
      weights[i] -= (lr * (gradW[i] / n + l2 * weights[i]));
    }
  }
  return { weights, bias };
}

function evaluate(
  m: { weights: number[]; bias: number },
  rows: TrainingRow[],
): SupervisedModel["metrics"] {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const row of rows) {
    let z = m.bias;
    for (let i = 0; i < row.features.length; i += 1) z += m.weights[i] * row.features[i];
    const pred = sigmoid(z) >= 0.5 ? 1 : 0;
    if (pred === 1 && row.label === 1) tp += 1;
    else if (pred === 1 && row.label === 0) fp += 1;
    else if (pred === 0 && row.label === 0) tn += 1;
    else fn += 1;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = rows.length > 0 ? (tp + tn) / rows.length : 0;
  return { precision, recall, f1, accuracy, holdoutSize: rows.length };
}

// Deterministisk shuffle (seed-basert) så holdout-splittingen ikke flakser.
function shuffle<T>(arr: T[], seedKey: string): T[] {
  let seed = 0;
  for (let i = 0; i < seedKey.length; i += 1) seed = (seed * 31 + seedKey.charCodeAt(i)) >>> 0;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------------------------------------------------------------------------
// model_runs DDL — speilet i ensure-tables.ts, men trygt å kjøre her også.
// ---------------------------------------------------------------------------
let modelRunsEnsured = false;
async function ensureModelRunsTable(): Promise<void> {
  if (modelRunsEnsured) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS model_runs (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id VARCHAR NOT NULL,
      model_kind TEXT NOT NULL,
      version INTEGER NOT NULL,
      trained_on_from TIMESTAMP,
      trained_on_to TIMESTAMP,
      row_count INTEGER,
      positive_count INTEGER,
      metrics JSONB DEFAULT '{}'::jsonb,
      artifact_path TEXT,
      status TEXT NOT NULL DEFAULT 'training',
      promoted_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS model_runs_tenant_kind_version_uq ON model_runs(tenant_id, model_kind, version)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS model_runs_status_idx ON model_runs(status)`);
  modelRunsEnsured = true;
}

// ---------------------------------------------------------------------------
// Status — leses av admin-API.
// ---------------------------------------------------------------------------
export interface ModelStatus {
  hasModel: boolean;
  version: number | null;
  trainedAt: string | null;
  rowCount: number | null;
  positiveCount: number | null;
  metrics: SupervisedModel["metrics"] | null;
  labelCount: { fraud: number; safe: number; total: number };
  minLabelsRequired: number;
  pendingNewLabels: boolean;
}

export async function getModelStatus(tenantId: string): Promise<ModelStatus> {
  await ensureModelRunsTable();
  const labelCounts = await db.execute<{ fraud: number; safe: number }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE label = 'confirmed_fraud')::int AS fraud,
      COUNT(*) FILTER (WHERE label = 'confirmed_safe')::int AS safe
    FROM (
      SELECT DISTINCT ON (reference_id) reference_id, label
        FROM analyst_labels
        WHERE tenant_id = ${tenantId}
          AND reference_kind = 'profile'
          AND label IN ('confirmed_fraud', 'confirmed_safe')
        ORDER BY reference_id, labeled_at DESC
    ) t
  `);
  const fraud = Number(labelCounts.rows[0]?.fraud ?? 0);
  const safe = Number(labelCounts.rows[0]?.safe ?? 0);

  const active = await db.execute<{
    version: number;
    created_at: string;
    row_count: number | null;
    positive_count: number | null;
    metrics: SupervisedModel["metrics"] | null;
  }>(sql`
    SELECT version, created_at, row_count, positive_count, metrics
      FROM model_runs
      WHERE tenant_id = ${tenantId} AND model_kind = 'supervised' AND status = 'active'
      ORDER BY version DESC
      LIMIT 1
  `);
  const r = active.rows[0];

  let pendingNewLabels = false;
  if (r) {
    const stale = await db.execute<{ has_new: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1 FROM analyst_labels
          WHERE tenant_id = ${tenantId}
            AND reference_kind = 'profile'
            AND label IN ('confirmed_fraud', 'confirmed_safe')
            AND labeled_at > ${r.created_at}::timestamp
      ) AS has_new
    `);
    pendingNewLabels = Boolean(stale.rows[0]?.has_new);
  }

  return {
    hasModel: Boolean(r),
    version: r ? Number(r.version) : null,
    trainedAt: r ? new Date(r.created_at).toISOString() : null,
    rowCount: r?.row_count ?? null,
    positiveCount: r?.positive_count ?? null,
    metrics: r?.metrics ?? null,
    labelCount: { fraud, safe, total: fraud + safe },
    minLabelsRequired: MIN_LABELS_TO_TRAIN,
    pendingNewLabels,
  };
}
