// Task #823 — Inntekts-prognose 30/60/90 dager.
//
// Bygger nattlige snapshots av forventet omsetning per front, splittet i
// engangs-salg (orders) og abonnement-MRR (subscriptions). Modellen er en
// sesongjustert lineær regresjon (last 90 dager + ukedags-faktor) med
// bootstrap-konfidens-bånd (P10/P50/P90). AI-tolkningen ber Anthropic
// (med OpenAI-fallback) om en JSON-blokk med 3–5 risiko-punkter.
//
// All sumtall lagres som heltall (NOK, ikke øre) for kompatibilitet med
// orders.orderValue / subscriptions.recurringAmount som er INTEGER.

import { db } from "../db";
import { sql, and, eq, gte, lte, inArray } from "drizzle-orm";
import {
  orders,
  subscriptions,
  fronts,
  incomeForecastSnapshots,
  type IncomeForecastSnapshot,
} from "@shared/schema";
import { callAI } from "../ai-provider";
import { logger } from "../logger";

export const HORIZONS = [30, 60, 90] as const;
export type Horizon = (typeof HORIZONS)[number];
export const MODEL_REGRESSION = "regression-v1";
export const MODEL_HOLT_WINTERS = "holt-winters-v1";
export type ModelVersion = typeof MODEL_REGRESSION | typeof MODEL_HOLT_WINTERS;
// Beholdt for bakoverkompatibilitet — peker på default-modellen (regression).
export const MODEL_VERSION = MODEL_REGRESSION;
const HISTORY_DAYS = 90;
const BOOTSTRAP_ITERATIONS = 200;
// Backtest-vindu for å velge beste modell per front (siste 30 dagers MAPE).
const BACKTEST_WINDOW = 30;

// =====================================================================
// Tabell-bootstrap (idempotent ALTER for fresh DB).
// =====================================================================
let ensurePromise: Promise<void> | null = null;
export function ensureIncomeForecastTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS income_forecast_snapshots (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          horizon INTEGER NOT NULL,
          generated_at TIMESTAMP NOT NULL DEFAULT NOW(),
          model_version TEXT NOT NULL DEFAULT 'regression-v1',
          history_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
          history_one_time JSONB NOT NULL DEFAULT '[]'::jsonb,
          history_subscription JSONB NOT NULL DEFAULT '[]'::jsonb,
          history_ad_driven JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_p10 JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_p50 JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_p90 JSONB NOT NULL DEFAULT '[]'::jsonb,
          forecast_subscription JSONB NOT NULL DEFAULT '[]'::jsonb,
          total_30_p50 INTEGER NOT NULL DEFAULT 0,
          total_60_p50 INTEGER NOT NULL DEFAULT 0,
          total_90_p50 INTEGER NOT NULL DEFAULT 0,
          total_30_p10 INTEGER NOT NULL DEFAULT 0,
          total_30_p90 INTEGER NOT NULL DEFAULT 0,
          total_60_p10 INTEGER NOT NULL DEFAULT 0,
          total_60_p90 INTEGER NOT NULL DEFAULT 0,
          total_90_p10 INTEGER NOT NULL DEFAULT 0,
          total_90_p90 INTEGER NOT NULL DEFAULT 0,
          confidence_percent REAL NOT NULL DEFAULT 0,
          ai_summary JSONB,
          ai_provider TEXT,
          totals_split JSONB NOT NULL DEFAULT '{}'::jsonb
        )
      `);
      // Idempotent ALTER for fronter med eksisterende tabell uten splitt-kolonnen.
      await db.execute(sql`
        ALTER TABLE income_forecast_snapshots
        ADD COLUMN IF NOT EXISTS history_ad_driven JSONB NOT NULL DEFAULT '[]'::jsonb
      `);
      await db.execute(sql`
        ALTER TABLE income_forecast_snapshots
        ADD COLUMN IF NOT EXISTS totals_split JSONB NOT NULL DEFAULT '{}'::jsonb
      `);
      // Task #831 — A/B-sammenligning kolonne (nullable JSONB).
      await db.execute(sql`
        ALTER TABLE income_forecast_snapshots
        ADD COLUMN IF NOT EXISTS model_comparison JSONB
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS income_forecast_front_idx
          ON income_forecast_snapshots(front_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS income_forecast_horizon_idx
          ON income_forecast_snapshots(front_id, horizon, generated_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS income_forecast_generated_idx
          ON income_forecast_snapshots(generated_at)
      `);
    } catch (err) {
      logger.warn("IncomeForecast", "ensureTables skipped", { error: String(err) });
      ensurePromise = null;
    }
  })();
  return ensurePromise;
}

// =====================================================================
// Date helpers (Europe/Oslo).
// =====================================================================
const TZ = "Europe/Oslo";
function osloDateKey(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function dayOfWeekOslo(d: Date): number {
  const wd = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, weekday: "short",
  }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
}
function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

// =====================================================================
// Pure model — testbar uten DB.
// =====================================================================

/**
 * Sesongjustert lineær regresjon. Returnerer baseline-trend (slope/intercept)
 * og syv ukedags-multiplikatorer (Sun..Sat) som dividert av baseline.
 */
export interface RegressionModel {
  slope: number;
  intercept: number;
  dowFactors: number[]; // 7 entries; default 1.0
  residuals: number[];
  baseline: number;
}

/**
 * Weighted OLS — siste 90 dager vektet eksponentielt slik at nyere observasjoner
 * dominerer baseline. `decay` styrer hvor raskt eldre verdier mister vekt
 * (1.0 = uvektet, 0.97 ≈ siste 30 dager teller mest). Default 1.0 bevarer
 * bakoverkompatibel oppførsel for eksisterende kallere.
 */
export function fitRegression(history: number[], dows: number[], decay: number = 1.0): RegressionModel {
  const n = history.length;
  if (n === 0) {
    return { slope: 0, intercept: 0, dowFactors: Array(7).fill(1), residuals: [], baseline: 0 };
  }

  // Vekter: w[i] = decay^(n-1-i). Nyeste observasjon (i=n-1) får vekt 1.
  const weights: number[] = new Array(n);
  for (let i = 0; i < n; i++) weights[i] = Math.pow(decay, n - 1 - i);

  // Vektet OLS på (i, y[i]).
  let sumW = 0, sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i];
    sumW += w;
    sumX += w * i;
    sumY += w * history[i];
    sumXY += w * i * history[i];
    sumXX += w * i * i;
  }
  const meanX = sumX / sumW;
  const meanY = sumY / sumW;
  const denom = sumXX - sumW * meanX * meanX;
  const slope = denom === 0 ? 0 : (sumXY - sumW * meanX * meanY) / denom;
  const intercept = meanY - slope * meanX;
  const baseline = meanY;

  // Vektede ukedags-faktorer.
  const dowSums = Array(7).fill(0);
  const dowWeights = Array(7).fill(0);
  for (let i = 0; i < n; i++) {
    const trend = intercept + slope * i;
    if (trend > 0) {
      dowSums[dows[i]] += weights[i] * (history[i] / trend);
      dowWeights[dows[i]] += weights[i];
    }
  }
  const dowFactors = dowSums.map((s, i) => (dowWeights[i] > 0 ? s / dowWeights[i] : 1));

  // Residualer (uvektet — bootstrap trekker uniformt).
  const residuals: number[] = [];
  for (let i = 0; i < n; i++) {
    const pred = (intercept + slope * i) * dowFactors[dows[i]];
    residuals.push(history[i] - pred);
  }

  return { slope, intercept, dowFactors, residuals, baseline };
}

export function predictDay(model: RegressionModel, dayIndex: number, dow: number): number {
  const trend = model.intercept + model.slope * dayIndex;
  const seasonal = model.dowFactors[dow] ?? 1;
  return Math.max(0, trend * seasonal);
}

/**
 * Bootstrap-konfidens-bånd. Trekker (med tilbakelegging) residualer fra
 * historie og adderer til prediksjonen for hver dag i framtid. Returnerer
 * P10/P50/P90 per dag i framtidsvinduet.
 */
export interface BootstrapBands {
  p10: number[];
  p50: number[];
  p90: number[];
}

export function bootstrapBands(
  model: RegressionModel,
  forecastStartIndex: number,
  forecastDows: number[],
  iterations: number = BOOTSTRAP_ITERATIONS,
  rng: () => number = Math.random,
): BootstrapBands {
  const horizon = forecastDows.length;
  if (horizon === 0) return { p10: [], p50: [], p90: [] };

  const samples: number[][] = Array.from({ length: horizon }, () => []);
  const residuals = model.residuals.length > 0 ? model.residuals : [0];

  for (let iter = 0; iter < iterations; iter++) {
    for (let h = 0; h < horizon; h++) {
      const base = predictDay(model, forecastStartIndex + h, forecastDows[h]);
      const noise = residuals[Math.floor(rng() * residuals.length)];
      samples[h].push(Math.max(0, base + noise));
    }
  }

  const p10: number[] = [];
  const p50: number[] = [];
  const p90: number[] = [];
  for (const dayList of samples) {
    dayList.sort((a, b) => a - b);
    const pick = (q: number) => dayList[Math.min(dayList.length - 1, Math.floor(q * dayList.length))];
    p10.push(pick(0.1));
    p50.push(pick(0.5));
    p90.push(pick(0.9));
  }
  return { p10, p50, p90 };
}

// =====================================================================
// Holt-Winters (eksponentiell utjevning med trend + ukentlig sesong).
// =====================================================================
//
// Multiplikativ sesong-modell:
//   L_t = α * (y_t / S[dow_t]) + (1-α) * (L_{t-1} + T_{t-1})
//   T_t = β * (L_t - L_{t-1}) + (1-β) * T_{t-1}
//   S[dow_t] = γ * (y_t / L_t) + (1-γ) * S[dow_t]
//   ŷ_{t+h} = (L_t + h*T_t) * S[dow_{t+h}]
//
// Sesong-faktorer indekseres på dag-i-uken (0..6) slik at framtidige
// prediksjoner kan slå opp riktig multiplikator basert på faktisk dato.

export interface HoltWintersModel {
  level: number;
  trend: number;
  seasonals: number[];      // 7 entries indexed by dow (0=Sun..6=Sat)
  fitted: number[];          // in-sample fits
  residuals: number[];       // y - ŷ in-sample
  alpha: number;
  beta: number;
  gamma: number;
}

export function fitHoltWinters(
  history: number[],
  dows: number[],
  alpha: number = 0.3,
  beta: number = 0.1,
  gamma: number = 0.3,
): HoltWintersModel {
  const n = history.length;
  if (n === 0) {
    return { level: 0, trend: 0, seasonals: Array(7).fill(1), fitted: [], residuals: [], alpha, beta, gamma };
  }

  // Initialisering: gjennomsnittlig nivå, lineær trend over første halvdel,
  // og dow-multiplikatorer fra forholdet y/baseline per dow.
  const baseline = history.reduce((s, v) => s + v, 0) / n || 1;
  let level = baseline;
  // Trend: sammenlign snitt av siste og første tredjedel.
  let trend = 0;
  if (n >= 6) {
    const third = Math.floor(n / 3);
    const firstAvg = history.slice(0, third).reduce((s, v) => s + v, 0) / Math.max(third, 1);
    const lastAvg = history.slice(n - third).reduce((s, v) => s + v, 0) / Math.max(third, 1);
    trend = (lastAvg - firstAvg) / Math.max(n - third, 1);
  }
  // Sesong-init: gjennomsnitt av y[i]/baseline per dow.
  const dowSums = Array(7).fill(0);
  const dowCounts = Array(7).fill(0);
  for (let i = 0; i < n; i++) {
    if (baseline > 0) {
      dowSums[dows[i]] += history[i] / baseline;
      dowCounts[dows[i]] += 1;
    }
  }
  const seasonals = dowSums.map((s, i) => (dowCounts[i] > 0 ? s / dowCounts[i] : 1));
  // Forhindre 0-multiplikatorer som ville frosset oppdateringen.
  for (let i = 0; i < 7; i++) if (seasonals[i] <= 0) seasonals[i] = 1;

  const fitted: number[] = [];
  const residuals: number[] = [];
  let prevLevel = level;
  let prevTrend = trend;
  for (let i = 0; i < n; i++) {
    const dow = dows[i];
    const s = seasonals[dow];
    // 1-stegs prediksjon før observasjon (in-sample fit).
    const yhat = Math.max(0, (prevLevel + prevTrend) * s);
    fitted.push(yhat);
    residuals.push(history[i] - yhat);

    // Oppdater nivå/trend/sesong med faktisk observasjon.
    const newLevel = alpha * (history[i] / s) + (1 - alpha) * (prevLevel + prevTrend);
    const newTrend = beta * (newLevel - prevLevel) + (1 - beta) * prevTrend;
    const newSeasonal = newLevel > 0
      ? gamma * (history[i] / newLevel) + (1 - gamma) * s
      : s;
    seasonals[dow] = Math.max(0.01, newSeasonal);
    prevLevel = newLevel;
    prevTrend = newTrend;
  }
  return { level: prevLevel, trend: prevTrend, seasonals, fitted, residuals, alpha, beta, gamma };
}

export function predictHoltWintersDay(model: HoltWintersModel, stepsAhead: number, dow: number): number {
  const s = model.seasonals[dow] ?? 1;
  return Math.max(0, (model.level + stepsAhead * model.trend) * s);
}

export function bootstrapBandsHoltWinters(
  model: HoltWintersModel,
  forecastDows: number[],
  iterations: number = BOOTSTRAP_ITERATIONS,
  rng: () => number = Math.random,
): BootstrapBands {
  const horizon = forecastDows.length;
  if (horizon === 0) return { p10: [], p50: [], p90: [] };
  const samples: number[][] = Array.from({ length: horizon }, () => []);
  const residuals = model.residuals.length > 0 ? model.residuals : [0];

  for (let iter = 0; iter < iterations; iter++) {
    for (let h = 0; h < horizon; h++) {
      const base = predictHoltWintersDay(model, h + 1, forecastDows[h]);
      const noise = residuals[Math.floor(rng() * residuals.length)];
      samples[h].push(Math.max(0, base + noise));
    }
  }
  const p10: number[] = [];
  const p50: number[] = [];
  const p90: number[] = [];
  for (const dayList of samples) {
    dayList.sort((a, b) => a - b);
    const pick = (q: number) => dayList[Math.min(dayList.length - 1, Math.floor(q * dayList.length))];
    p10.push(pick(0.1));
    p50.push(pick(0.5));
    p90.push(pick(0.9));
  }
  return { p10, p50, p90 };
}

/**
 * MAPE (Mean Absolute Percentage Error) for prediksjon vs faktisk. Hopper
 * over dager med actual=0 (utdefinert prosent). Returnerer 100 hvis ingen
 * gyldige dager (worst possible).
 */
export function meanAbsolutePercentageError(actual: number[], predicted: number[]): number {
  let sum = 0;
  let count = 0;
  const n = Math.min(actual.length, predicted.length);
  for (let i = 0; i < n; i++) {
    const a = actual[i];
    if (a <= 0) continue;
    sum += Math.abs(a - predicted[i]) / a;
    count++;
  }
  if (count === 0) return 100;
  return (sum / count) * 100;
}

/**
 * In-sample backtest: tren begge modeller på `history[0..n-window]` og
 * forecast `window` dager fram. Sammenlign mot faktisk siste-`window`-dager
 * og returner MAPE per modell. Brukes til å velge best modell per front.
 */
export interface BacktestResult {
  regressionMape: number;
  holtWintersMape: number;
  selected: ModelVersion;
  window: number;
}

export function backtestModels(
  history: number[],
  dows: number[],
  window: number = BACKTEST_WINDOW,
): BacktestResult {
  const n = history.length;
  // Trenger minst 2x vinduet for meningsfull split. Faller tilbake til
  // regression hvis vi ikke har nok data.
  if (n < window * 2) {
    return {
      regressionMape: 100,
      holtWintersMape: 100,
      selected: MODEL_REGRESSION,
      window,
    };
  }
  const trainEnd = n - window;
  const trainHist = history.slice(0, trainEnd);
  const trainDows = dows.slice(0, trainEnd);
  const testActual = history.slice(trainEnd);
  const testDows = dows.slice(trainEnd);

  // Regression: predict each day individually using trend + dow factor.
  const regModel = fitRegression(trainHist, trainDows, 0.97);
  const regPred = testDows.map((dow, i) => predictDay(regModel, trainEnd + i, dow));
  const regMape = meanAbsolutePercentageError(testActual, regPred);

  // Holt-Winters: forecast window-steps ahead.
  const hwModel = fitHoltWinters(trainHist, trainDows);
  const hwPred = testDows.map((dow, i) => predictHoltWintersDay(hwModel, i + 1, dow));
  const hwMape = meanAbsolutePercentageError(testActual, hwPred);

  // Velg lavest MAPE (lavere = bedre). Ved tie velger vi HW siden den
  // typisk fanger mer struktur.
  const selected: ModelVersion = hwMape <= regMape ? MODEL_HOLT_WINTERS : MODEL_REGRESSION;
  return { regressionMape: regMape, holtWintersMape: hwMape, selected, window };
}

/**
 * Naive-MRR-projeksjon: for hver dag i framtidsvinduet, sum av abonnement
 * som faktisk fornyes den dagen (basert på nextPaymentDate + recurringAmount
 * og billingPeriod/billingInterval-rytme). Aktive subs uten neste-dato
 * antas å fornyes etter `billingInterval` i `billingPeriod`-enheter.
 */
export interface SubscriptionLike {
  status: string | null;
  nextPaymentDate: Date | null;
  recurringAmount: number | null;
  billingPeriod: string | null;
  billingInterval: number | null;
}
export function projectSubscriptionMrr(
  subs: SubscriptionLike[],
  forecastDates: string[],
): number[] {
  const result = Array(forecastDates.length).fill(0);
  if (subs.length === 0 || forecastDates.length === 0) return result;
  const dateIndex = new Map(forecastDates.map((d, i) => [d, i]));

  for (const sub of subs) {
    const status = (sub.status ?? "").toLowerCase();
    if (!["active", "processing", "on-hold", "pending-cancel"].includes(status)) continue;
    if (!sub.nextPaymentDate) continue;
    const amount = sub.recurringAmount ?? 0;
    if (amount <= 0) continue;

    const intervalDays = billingPeriodToDays(sub.billingPeriod, sub.billingInterval);
    let cursor = osloDateKey(sub.nextPaymentDate);
    for (let safety = 0; safety < 12; safety++) {
      const idx = dateIndex.get(cursor);
      if (idx !== undefined) result[idx] += amount;
      // Move to next cycle.
      const next = addDays(parseDateKey(cursor), intervalDays);
      cursor = osloDateKey(next);
      if (parseDateKey(cursor) > parseDateKey(forecastDates[forecastDates.length - 1])) break;
    }
  }
  return result;
}

function billingPeriodToDays(period: string | null, interval: number | null): number {
  const i = Math.max(1, interval ?? 1);
  switch ((period ?? "month").toLowerCase()) {
    case "day": return 1 * i;
    case "week": return 7 * i;
    case "month": return 30 * i;
    case "year": return 365 * i;
    default: return 30 * i;
  }
}
function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

// =====================================================================
// Datafetching (DB).
// =====================================================================

export interface HistoryWindow {
  dates: string[];
  oneTime: number[];      // engangs-salg, ekskl. ad-driven (organisk)
  subscription: number[]; // renewal-orders / MRR-realisert
  adDriven: number[];     // engangs-salg som er paid/ad-attribuert
  dows: number[];
}

/** Klassifiserer en ordre som annonse-drevet basert på UTM/click-id-felter. */
export function isAdDrivenOrder(o: {
  utmMedium: string | null;
  utmSource: string | null;
  gclid: string | null;
  fbclid: string | null;
}): boolean {
  if (o.gclid || o.fbclid) return true;
  const m = (o.utmMedium ?? "").toLowerCase();
  if (["cpc", "paid", "paid_social", "ppc", "display"].includes(m)) return true;
  const s = (o.utmSource ?? "").toLowerCase();
  if (["facebook_ads", "google_ads", "meta_ads", "tiktok_ads"].includes(s)) return true;
  return false;
}

async function fetchHistory(frontId: string | null, days: number = HISTORY_DAYS): Promise<HistoryWindow> {
  const today = new Date();
  const dates: string[] = [];
  const dows: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    dates.push(osloDateKey(d));
    dows.push(dayOfWeekOslo(d));
  }
  const oneTime = Array(days).fill(0);
  const subscription = Array(days).fill(0);
  const adDriven = Array(days).fill(0);

  const start = parseDateKey(dates[0]);
  const end = addDays(parseDateKey(dates[dates.length - 1]), 1);

  const baseConds = [
    gte(orders.createdAt, start),
    lte(orders.createdAt, end),
    sql`${orders.status} NOT IN ('cancelled', 'failed')`,
  ];
  if (frontId) baseConds.push(eq(orders.frontId, frontId));

  let rows: Array<{
    createdAt: Date;
    orderValue: number | null;
    isRenewal: boolean | null;
    utmMedium: string | null;
    utmSource: string | null;
    gclid: string | null;
    fbclid: string | null;
  }> = [];
  try {
    rows = await db
      .select({
        createdAt: orders.createdAt,
        orderValue: orders.orderValue,
        isRenewal: orders.isRenewal,
        utmMedium: orders.utmMedium,
        utmSource: orders.utmSource,
        gclid: orders.gclid,
        fbclid: orders.fbclid,
      })
      .from(orders)
      .where(and(...baseConds));
  } catch (err) {
    logger.warn("IncomeForecast", "order history fetch failed", { error: String(err) });
  }

  const idx = new Map(dates.map((d, i) => [d, i]));
  for (const r of rows) {
    const i = idx.get(osloDateKey(r.createdAt));
    if (i === undefined) continue;
    const v = r.orderValue ?? 0;
    if (r.isRenewal) {
      subscription[i] += v;
    } else if (isAdDrivenOrder(r)) {
      adDriven[i] += v;
    } else {
      oneTime[i] += v;
    }
  }
  return { dates, oneTime, subscription, adDriven, dows };
}

async function fetchActiveSubscriptions(frontId: string | null): Promise<SubscriptionLike[]> {
  try {
    const rows = await db
      .select({
        status: subscriptions.status,
        nextPaymentDate: subscriptions.nextPaymentDate,
        recurringAmount: subscriptions.recurringAmount,
        billingPeriod: subscriptions.billingPeriod,
        billingInterval: subscriptions.billingInterval,
      })
      .from(subscriptions)
      .where(frontId ? eq(subscriptions.frontId, frontId) : sql`1=1`);
    return rows;
  } catch (err) {
    logger.warn("IncomeForecast", "subscription fetch failed", { error: String(err) });
    return [];
  }
}

// =====================================================================
// Composer — builds a snapshot blob.
// =====================================================================

export interface ForecastSnapshotData {
  frontId: string | null;
  horizon: Horizon;
  modelVersion: string;
  historyDates: string[];
  historyOneTime: number[];     // organisk engangs
  historySubscription: number[];// realisert MRR
  historyAdDriven: number[];    // annonse-drevet engangs
  forecastDates: string[];
  // P10/P50/P90 dekker engangs-salg (oneTime + adDriven) samlet — modellen
  // regresseres på den ikke-renewal-summen. Ingen dobbeltelling: subscription
  // legges PÅ TOPPEN deterministisk fra naive MRR-projeksjon.
  forecastP10: number[];
  forecastP50: number[];
  forecastP90: number[];
  forecastSubscription: number[];
  totals: Record<Horizon, { p10: number; p50: number; p90: number; oneTime: number; subscription: number; adDriven: number }>;
  confidencePercent: number;
  modelComparison: ModelComparison;
}

// Task #831 — A/B-data lagret per snapshot. Begge modeller forecaster på
// engangs-salg (oneTime + adDriven). Per-dag `p50` er rent engangs-bånd
// uten abonnement, mens `totals` summerer engangs + naive sub-MRR per
// horisont slik at sammenligningen mot "Faktisk siste 30 dager" i UI er
// epler-mot-epler (totalt omsetnings-P50 inkludert MRR).
export interface ModelComparisonEntry {
  version: ModelVersion;
  p50: number[];                                                                  // P50 engangs per dag
  totals: Record<Horizon, { p50: number }>;                                       // P50 inkl. abonnement-MRR per horisont
  mape: number;                                                                   // siste 30 dagers backtest-MAPE (%)
}
export interface ModelComparison {
  selected: ModelVersion;
  window: number;
  models: ModelComparisonEntry[];
}

const DECAY = 0.97; // ~30-dagers halverings-effekt for vektet regresjon

export async function buildForecast(
  frontId: string | null,
  horizon: Horizon = 90,
): Promise<ForecastSnapshotData> {
  const history = await fetchHistory(frontId);
  const subs = await fetchActiveSubscriptions(frontId);

  // Modellen regresseres på engangs-salg samlet (oneTime + adDriven) — IKKE
  // subscription. Det forhindrer dobbelttelling siden subscription-MRR
  // legges på toppen separat fra projectSubscriptionMrr.
  const oneTimeCombined = history.oneTime.map((v, i) => v + (history.adDriven[i] ?? 0));

  // Forecast-vindu: alltid `horizon` dager (slicing per horisont skjer i route/page).
  const today = new Date();
  const forecastDates: string[] = [];
  const forecastDows: number[] = [];
  for (let i = 1; i <= horizon; i++) {
    const d = addDays(today, i);
    forecastDates.push(osloDateKey(d));
    forecastDows.push(dayOfWeekOslo(d));
  }

  // Task #831 — A/B-velg modell basert på siste 30 dagers MAPE.
  // Task #1624 — kaller via __testHooks.selectModel slik at tester kan låse
  // ønsket modell uten å måtte konstruere et datasett som tilfeldigvis vinner
  // backtesten. Default-implementasjonen er den ekte `backtestModels`.
  const backtest = __testHooks.selectModel(oneTimeCombined, history.dows, BACKTEST_WINDOW);

  // Tren begge modeller på full historikk for å lage A/B-prognoser per dag.
  const regModel = fitRegression(oneTimeCombined, history.dows, DECAY);
  const hwModel = fitHoltWinters(oneTimeCombined, history.dows);
  const regBands = bootstrapBands(regModel, history.dates.length, forecastDows);
  const hwBands = bootstrapBandsHoltWinters(hwModel, forecastDows);

  // Velg vinner-modellen som driver hovedprognosen (P10/P50/P90 + konfidens).
  const selected = backtest.selected;
  const bands = selected === MODEL_HOLT_WINTERS ? hwBands : regBands;
  const subProjection = projectSubscriptionMrr(subs, forecastDates);

  // Bygg A/B-sammenligning. Per-horisont sumer beregnes nedenfor (etter at vi
  // har båndene); vi fyller P50-tallene først og oppdaterer totals senere.
  const modelComparison: ModelComparison = {
    selected,
    window: backtest.window,
    models: [
      { version: MODEL_REGRESSION, p50: regBands.p50.slice(), totals: { 30: { p50: 0 }, 60: { p50: 0 }, 90: { p50: 0 } }, mape: backtest.regressionMape },
      { version: MODEL_HOLT_WINTERS, p50: hwBands.p50.slice(), totals: { 30: { p50: 0 }, 60: { p50: 0 }, 90: { p50: 0 } }, mape: backtest.holtWintersMape },
    ],
  };
  for (const entry of modelComparison.models) {
    for (let i = 0; i < entry.p50.length; i++) {
      const sub = subProjection[i] ?? 0;
      for (const h of HORIZONS) {
        if (i < h) entry.totals[h].p50 += entry.p50[i] + sub;
      }
    }
    for (const h of HORIZONS) entry.totals[h].p50 = Math.round(entry.totals[h].p50);
  }

  // Historisk fordeling (siste 90 dager) brukes til "splitt"-tall i totals.
  const histOneTimeShare = history.oneTime.reduce((s, v) => s + v, 0);
  const histAdDrivenShare = history.adDriven.reduce((s, v) => s + v, 0);
  const histEngangs = histOneTimeShare + histAdDrivenShare;
  const adDrivenRatio = histEngangs > 0 ? histAdDrivenShare / histEngangs : 0;

  const totals: ForecastSnapshotData["totals"] = {
    30: { p10: 0, p50: 0, p90: 0, oneTime: 0, subscription: 0, adDriven: 0 },
    60: { p10: 0, p50: 0, p90: 0, oneTime: 0, subscription: 0, adDriven: 0 },
    90: { p10: 0, p50: 0, p90: 0, oneTime: 0, subscription: 0, adDriven: 0 },
  };
  for (let i = 0; i < forecastDates.length; i++) {
    const sub = subProjection[i] ?? 0;
    const dailyP50 = bands.p50[i];
    const dailyAd = dailyP50 * adDrivenRatio;
    const dailyOneTime = dailyP50 - dailyAd;
    for (const h of HORIZONS) {
      if (i < h) {
        totals[h].p10 += bands.p10[i] + sub;
        totals[h].p50 += bands.p50[i] + sub;
        totals[h].p90 += bands.p90[i] + sub;
        totals[h].oneTime += dailyOneTime;
        totals[h].adDriven += dailyAd;
        totals[h].subscription += sub;
      }
    }
  }

  // Konfidens: %-andel av P50 som ligger innenfor båndet (30d-horisont).
  const span = totals[30].p90 - totals[30].p10;
  const confidencePercent = totals[30].p50 > 0
    ? Math.max(0, 100 - Math.round((span / totals[30].p50) * 100))
    : 0;

  const round = (n: number) => Math.round(n);
  return {
    frontId,
    horizon,
    modelVersion: selected,
    modelComparison,
    historyDates: history.dates,
    historyOneTime: history.oneTime,
    historySubscription: history.subscription,
    historyAdDriven: history.adDriven,
    forecastDates,
    forecastP10: bands.p10.map(round),
    forecastP50: bands.p50.map(round),
    forecastP90: bands.p90.map(round),
    forecastSubscription: subProjection.map(round),
    totals: {
      30: { p10: round(totals[30].p10), p50: round(totals[30].p50), p90: round(totals[30].p90), oneTime: round(totals[30].oneTime), subscription: round(totals[30].subscription), adDriven: round(totals[30].adDriven) },
      60: { p10: round(totals[60].p10), p50: round(totals[60].p50), p90: round(totals[60].p90), oneTime: round(totals[60].oneTime), subscription: round(totals[60].subscription), adDriven: round(totals[60].adDriven) },
      90: { p10: round(totals[90].p10), p50: round(totals[90].p50), p90: round(totals[90].p90), oneTime: round(totals[90].oneTime), subscription: round(totals[90].subscription), adDriven: round(totals[90].adDriven) },
    },
    confidencePercent,
  };
}

// =====================================================================
// AI-tolkning. Strict JSON parsing med fail-soft fallback.
// =====================================================================

export interface AiRiskItem {
  level: "info" | "warn" | "crit";
  title: string;
  detail: string;
  source: string | null;
}
export interface AiSummary {
  headline: string;
  risks: AiRiskItem[];
  fallback: boolean;
}

const AI_PROMPT_SYSTEM = `Du er en daglig leders økonomi-assistent. Svar ALLTID med ren JSON som matcher denne formen — ingen markdown, ingen prefix:
{"headline": string, "risks": [{"level": "info"|"warn"|"crit", "title": string, "detail": string, "source": string|null}]}
Fokuser på 3–5 konkrete risiko-punkter knyttet til omsetnings-prognosen. Bruk norsk språk.`;

function buildAiUserPrompt(snapshot: ForecastSnapshotData): string {
  const last30 = snapshot.historyOneTime.slice(-30).reduce((s, v) => s + v, 0)
    + snapshot.historySubscription.slice(-30).reduce((s, v) => s + v, 0);
  const prev30 = snapshot.historyOneTime.slice(-60, -30).reduce((s, v) => s + v, 0)
    + snapshot.historySubscription.slice(-60, -30).reduce((s, v) => s + v, 0);
  const diffPct = prev30 > 0 ? Math.round(((last30 - prev30) / prev30) * 100) : 0;
  return [
    `Front: ${snapshot.frontId ?? "system"} — modell: ${snapshot.modelVersion}.`,
    `Siste 30 dager omsetning: ${last30} NOK (forrige 30 dager: ${prev30} NOK, endring ${diffPct}%).`,
    `Forventet 30 dager: P50=${snapshot.totals[30].p50} NOK (P10=${snapshot.totals[30].p10}, P90=${snapshot.totals[30].p90}).`,
    `Forventet 60 dager: P50=${snapshot.totals[60].p50} NOK.`,
    `Forventet 90 dager: P50=${snapshot.totals[90].p50} NOK.`,
    `Konfidens: ${snapshot.confidencePercent}%.`,
    `Abonnement-MRR neste 30 dager: ${snapshot.forecastSubscription.slice(0, 30).reduce((s, v) => s + v, 0)} NOK.`,
    `Returner JSON med 'headline' og 'risks'-array.`,
  ].join("\n");
}

// Test-hook: tester kan overstyre `callAI` for å simulere AI-feil uten å
// gå via Anthropic/OpenAI. Default peker på den ekte providern. Eksportert
// kun for test-bruk; produksjonskode skal bruke `callAI` direkte.
//
// Task #1624 — `selectModel` lar tester injisere en deterministisk modell-velger
// slik at integrasjonstesten kan låse `regression-v1` eller `holt-winters-v1`
// for et gitt datasett, og dermed dekke begge greiner uten å aksepterer
// "enten/eller" på modell-versjonen i assertions. Default kaller den ekte
// `backtestModels`-implementasjonen.
export const __testHooks: {
  callAI: typeof callAI;
  selectModel: typeof backtestModels;
} = { callAI, selectModel: backtestModels };

export async function generateAiSummary(snapshot: ForecastSnapshotData): Promise<{
  summary: AiSummary;
  provider: string | null;
}> {
  try {
    const result = await __testHooks.callAI({
      maxTokens: 600,
      system: AI_PROMPT_SYSTEM,
      messages: [{ role: "user", content: buildAiUserPrompt(snapshot) }],
      frontId: snapshot.frontId,
    });
    const parsed = parseAiResponse(result.text);
    if (parsed) return { summary: { ...parsed, fallback: false }, provider: result.provider };
  } catch (err) {
    logger.warn("IncomeForecast", "AI summary failed", { error: String(err) });
  }
  return { summary: aiFallback(snapshot), provider: null };
}

/**
 * Defensiv server-side sanitering av AI-foreslåtte kilde-URLer.
 * Klienten gjør samme sjekk, men vi nuller ut farlige URLer her også slik at
 * de ikke når DB / CSV / e-post. Tillat kun https:// eller interne /api-/admin-
 * stier; alt annet (javascript:, http:, data:, fragment, ...) → null.
 */
export function sanitizeAiSourceUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/api/admin/") || trimmed.startsWith("/admin/")) return trimmed;
  if (/^https:\/\/[^\s/?#]+/i.test(trimmed)) return trimmed;
  return null;
}

export function parseAiResponse(text: string): { headline: string; risks: AiRiskItem[] } | null {
  if (!text) return null;
  // Tolerere AI som omkranser JSON med tekst.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  const slice = text.slice(start, end + 1);
  try {
    const obj = JSON.parse(slice);
    if (typeof obj !== "object" || obj === null) return null;
    const headline = typeof obj.headline === "string" ? obj.headline : "";
    const rawRisks = Array.isArray(obj.risks) ? obj.risks : [];
    const risks: AiRiskItem[] = rawRisks
      .filter((r: unknown): r is Record<string, unknown> => typeof r === "object" && r !== null)
      .slice(0, 5)
      .map((r) => ({
        level: r.level === "crit" || r.level === "warn" ? r.level : "info",
        title: typeof r.title === "string" ? r.title : "",
        detail: typeof r.detail === "string" ? r.detail : "",
        source: sanitizeAiSourceUrl(r.source),
      }))
      .filter((r) => r.title.length > 0);
    if (!headline && risks.length === 0) return null;
    return { headline, risks };
  } catch {
    return null;
  }
}

export function aiFallback(snapshot: ForecastSnapshotData): AiSummary {
  return {
    headline: "AI-tolkning utilgjengelig. Viser regelmotorens nøkkeltall.",
    risks: [
      {
        level: "info",
        title: "AI-tjenesten svarte ikke",
        detail: `Forventet omsetning neste 30 dager er ${snapshot.totals[30].p50} NOK (P10–P90: ${snapshot.totals[30].p10}–${snapshot.totals[30].p90}).`,
        source: null,
      },
    ],
    fallback: true,
  };
}

// =====================================================================
// Persistence — snapshot CRUD.
// =====================================================================

export async function saveSnapshot(
  data: ForecastSnapshotData,
  ai: { summary: AiSummary; provider: string | null },
): Promise<IncomeForecastSnapshot> {
  await ensureIncomeForecastTables();
  const [row] = await db.insert(incomeForecastSnapshots).values({
    frontId: data.frontId,
    horizon: data.horizon,
    modelVersion: data.modelVersion,
    historyDates: data.historyDates,
    historyOneTime: data.historyOneTime,
    historySubscription: data.historySubscription,
    historyAdDriven: data.historyAdDriven,
    forecastDates: data.forecastDates,
    forecastP10: data.forecastP10,
    forecastP50: data.forecastP50,
    forecastP90: data.forecastP90,
    forecastSubscription: data.forecastSubscription,
    totalsSplit: {
      30: { oneTime: data.totals[30].oneTime, subscription: data.totals[30].subscription, adDriven: data.totals[30].adDriven },
      60: { oneTime: data.totals[60].oneTime, subscription: data.totals[60].subscription, adDriven: data.totals[60].adDriven },
      90: { oneTime: data.totals[90].oneTime, subscription: data.totals[90].subscription, adDriven: data.totals[90].adDriven },
    },
    total30P50: data.totals[30].p50,
    total60P50: data.totals[60].p50,
    total90P50: data.totals[90].p50,
    total30P10: data.totals[30].p10,
    total30P90: data.totals[30].p90,
    total60P10: data.totals[60].p10,
    total60P90: data.totals[60].p90,
    total90P10: data.totals[90].p10,
    total90P90: data.totals[90].p90,
    confidencePercent: data.confidencePercent,
    aiSummary: ai.summary as unknown as object,
    aiProvider: ai.provider,
    modelComparison: data.modelComparison as unknown as object,
  }).returning();
  return row;
}

export async function getLatestSnapshot(
  frontId: string | null,
  horizon: Horizon,
): Promise<IncomeForecastSnapshot | null> {
  await ensureIncomeForecastTables();
  try {
    const conds = [eq(incomeForecastSnapshots.horizon, horizon)];
    conds.push(frontId
      ? eq(incomeForecastSnapshots.frontId, frontId)
      : sql`${incomeForecastSnapshots.frontId} IS NULL`,
    );
    const [row] = await db
      .select()
      .from(incomeForecastSnapshots)
      .where(and(...conds))
      .orderBy(sql`${incomeForecastSnapshots.generatedAt} DESC`)
      .limit(1);
    return row ?? null;
  } catch (err) {
    logger.warn("IncomeForecast", "getLatest failed", { error: String(err) });
    return null;
  }
}

// =====================================================================
// Task #830 — Treffsikkerhet: faktisk vs P10/P50/P90.
// =====================================================================

export type AccuracyStatus = "inside" | "below" | "above" | "no_forecast";
export interface AccuracyDay {
  date: string;            // YYYY-MM-DD (Oslo)
  actual: number;          // faktisk total omsetning den dagen
  p10: number | null;      // bånd-grenser fra det relevante snapshot (inkl. sub-MRR-projeksjon)
  p50: number | null;
  p90: number | null;
  status: AccuracyStatus;
  snapshotId: string | null;
  snapshotGeneratedAt: string | null;
}

/** Henter faktisk omsetning per dag (oneTime + ad-driven + renewal) for et vindu. */
async function fetchActualByDay(
  frontId: string | null,
  startKey: string,
  endKey: string,
): Promise<Map<string, number>> {
  const start = parseDateKey(startKey);
  const end = addDays(parseDateKey(endKey), 1);
  const result = new Map<string, number>();
  try {
    const baseConds = [
      gte(orders.createdAt, start),
      lte(orders.createdAt, end),
      sql`${orders.status} NOT IN ('cancelled', 'failed')`,
    ];
    if (frontId) baseConds.push(eq(orders.frontId, frontId));
    const rows = await db
      .select({ createdAt: orders.createdAt, orderValue: orders.orderValue })
      .from(orders)
      .where(and(...baseConds));
    for (const r of rows) {
      const k = osloDateKey(r.createdAt);
      result.set(k, (result.get(k) ?? 0) + (r.orderValue ?? 0));
    }
  } catch (err) {
    logger.warn("IncomeForecast", "fetchActualByDay failed", { error: String(err) });
  }
  return result;
}

/**
 * Beregner treffsikkerhet for de siste `days` dagene.
 *
 * For hver dag D finner vi det nyeste snapshotet generert FØR D og ser om D
 * ligger i snapshot.forecastDates. Vi henter da P10/P50/P90 + sub-MRR for den
 * dagen og sammenligner med faktisk omsetning. status:
 *   - "inside"  → P10 ≤ actual ≤ P90
 *   - "below"   → actual < P10
 *   - "above"   → actual > P90
 *   - "no_forecast" → ingen historisk snapshot dekket dagen
 */
export async function computeForecastAccuracy(
  frontId: string | null,
  days: number = 14,
): Promise<AccuracyDay[]> {
  await ensureIncomeForecastTables();
  const safeDays = Math.max(1, Math.min(days, 90));

  // Bygger liste over dagene vi vil rapportere på (ekskluderer "i dag" siden
  // dagen ikke er ferdig — siste komplette dag er i går).
  const today = new Date();
  const targetDates: string[] = [];
  for (let i = safeDays; i >= 1; i--) targetDates.push(osloDateKey(addDays(today, -i)));

  const startKey = targetDates[0];
  const endKey = targetDates[targetDates.length - 1];
  const actuals = await fetchActualByDay(frontId, startKey, endKey);

  // Hent alle snapshots (samme front) generert tidligst (oldest target - lookahead)
  // og senest (newest target). Vi trenger bare horisont 30 — den dekker alle
  // dagene vi måler mot. Sortert ASC slik at vi enkelt kan finne nyeste FØR D.
  let snapshots: IncomeForecastSnapshot[] = [];
  try {
    const conds = [eq(incomeForecastSnapshots.horizon, 30)];
    conds.push(frontId
      ? eq(incomeForecastSnapshots.frontId, frontId)
      : sql`${incomeForecastSnapshots.frontId} IS NULL`,
    );
    // Hent snapshots fra (eldste mål - 90 dager) til siste mål — gir oss alle
    // snapshots som potensielt forecastet noen av målene.
    const lower = addDays(parseDateKey(startKey), -90);
    const upper = addDays(parseDateKey(endKey), 1);
    conds.push(gte(incomeForecastSnapshots.generatedAt, lower));
    conds.push(lte(incomeForecastSnapshots.generatedAt, upper));
    snapshots = await db
      .select()
      .from(incomeForecastSnapshots)
      .where(and(...conds))
      .orderBy(sql`${incomeForecastSnapshots.generatedAt} ASC`);
  } catch (err) {
    logger.warn("IncomeForecast", "computeForecastAccuracy snapshot fetch failed", { error: String(err) });
  }

  const out: AccuracyDay[] = [];
  for (const date of targetDates) {
    const dateMs = parseDateKey(date).getTime();
    // Nyeste snapshot generert FØR dagens dato (Oslo-midnatt) som har D i forecastDates.
    let chosen: IncomeForecastSnapshot | null = null;
    let chosenIdx = -1;
    for (let i = snapshots.length - 1; i >= 0; i--) {
      const s = snapshots[i];
      const genMs = s.generatedAt instanceof Date ? s.generatedAt.getTime() : new Date(s.generatedAt as unknown as string).getTime();
      if (genMs >= dateMs) continue; // generert samme dag eller senere → kjente fakta, hopp over
      const fcDates = (s.forecastDates as string[]) ?? [];
      const idx = fcDates.indexOf(date);
      if (idx === -1) continue;
      chosen = s;
      chosenIdx = idx;
      break;
    }

    const actual = Math.round(actuals.get(date) ?? 0);
    if (!chosen || chosenIdx === -1) {
      out.push({ date, actual, p10: null, p50: null, p90: null, status: "no_forecast", snapshotId: null, snapshotGeneratedAt: null });
      continue;
    }

    const subArr = (chosen.forecastSubscription as number[]) ?? [];
    const sub = subArr[chosenIdx] ?? 0;
    const p10 = Math.round(((chosen.forecastP10 as number[])[chosenIdx] ?? 0) + sub);
    const p50 = Math.round(((chosen.forecastP50 as number[])[chosenIdx] ?? 0) + sub);
    const p90 = Math.round(((chosen.forecastP90 as number[])[chosenIdx] ?? 0) + sub);
    let status: AccuracyStatus;
    if (actual < p10) status = "below";
    else if (actual > p90) status = "above";
    else status = "inside";
    const genIso = chosen.generatedAt instanceof Date
      ? chosen.generatedAt.toISOString()
      : new Date(chosen.generatedAt as unknown as string).toISOString();
    out.push({ date, actual, p10, p50, p90, status, snapshotId: chosen.id, snapshotGeneratedAt: genIso });
  }
  return out;
}

/**
 * Sjekker treffsikkerheten og sender driftskø-varsel hvis tre dager på rad
 * (slutter med siste komplette dag) ligger utenfor P10–P90-båndet. Returnerer
 * et debug-objekt med utfallet.
 */
export async function checkForecastBandBreachAndAlert(frontId: string | null): Promise<{
  breachStreak: number;
  triggered: boolean;
  status?: string;
  channels?: string[];
}> {
  // Hent siste 5 dager. Streak må være sammenhengende KALENDER-dager —
  // både "inside" og "no_forecast" bryter streaken (vi skal ikke alarmere
  // basert på huller i prognose-historikken).
  const recent = await computeForecastAccuracy(frontId, 5);
  let streak = 0;
  for (let i = recent.length - 1; i >= 0; i--) {
    const s = recent[i].status;
    if (s === "below" || s === "above") streak++;
    else break;
  }
  if (streak < 3) return { breachStreak: streak, triggered: false };

  const lastThree = recent.slice(-3);
  const dir = lastThree.every((d) => d.status === "below") ? "under" : lastThree.every((d) => d.status === "above") ? "over" : "blandet";
  const lines = lastThree.map((d) => `  • ${d.date}: faktisk ${d.actual} NOK (bånd ${d.p10}–${d.p90}, status ${d.status})`).join("\n");
  const entityKey = `${frontId ?? "system"}|${lastThree[lastThree.length - 1].date}`;
  const title = `Inntekts-prognose bommer 3 dager på rad (${dir})`;
  const message = `Faktisk omsetning har ligget utenfor P10–P90-båndet de tre siste komplette dagene${frontId ? ` for front ${frontId}` : ""}.\n${lines}\n\nVurder å gjenoppbygge prognosen eller å undersøke trafikk-/kampanje-endringer.`;

  try {
    const { dispatchAdHocAlert } = await import("./notifications/driftsko-alerts");
    const result = await dispatchAdHocAlert({
      kind: "forecast_band_breach",
      entityKey,
      title,
      message,
      link: "/admin/_shell/inntekts-prognose",
    });
    return { breachStreak: streak, triggered: true, status: result.status, channels: result.channels };
  } catch (err) {
    logger.warn("IncomeForecast", "alert dispatch failed", { error: String(err) });
    return { breachStreak: streak, triggered: true, status: "failed" };
  }
}

/** Liste-visning over historiske snapshots (siste N dager) for /history-endepunktet. */
export interface SnapshotHistoryRow {
  id: string;
  frontId: string | null;
  horizon: number;
  generatedAt: string;
  modelVersion: string;
  total30P10: number;
  total30P50: number;
  total30P90: number;
  confidencePercent: number;
}
export async function listSnapshotHistory(
  frontId: string | null,
  days: number,
  horizon: Horizon | null = null,
): Promise<SnapshotHistoryRow[]> {
  await ensureIncomeForecastTables();
  const safeDays = Math.max(1, Math.min(days, 365));
  const since = addDays(new Date(), -safeDays);
  try {
    const conds = [gte(incomeForecastSnapshots.generatedAt, since)];
    conds.push(frontId
      ? eq(incomeForecastSnapshots.frontId, frontId)
      : sql`${incomeForecastSnapshots.frontId} IS NULL`,
    );
    if (horizon !== null) conds.push(eq(incomeForecastSnapshots.horizon, horizon));
    const rows = await db
      .select({
        id: incomeForecastSnapshots.id,
        frontId: incomeForecastSnapshots.frontId,
        horizon: incomeForecastSnapshots.horizon,
        generatedAt: incomeForecastSnapshots.generatedAt,
        modelVersion: incomeForecastSnapshots.modelVersion,
        total30P10: incomeForecastSnapshots.total30P10,
        total30P50: incomeForecastSnapshots.total30P50,
        total30P90: incomeForecastSnapshots.total30P90,
        confidencePercent: incomeForecastSnapshots.confidencePercent,
      })
      .from(incomeForecastSnapshots)
      .where(and(...conds))
      .orderBy(sql`${incomeForecastSnapshots.generatedAt} DESC`)
      .limit(500);
    return rows.map((r) => ({
      id: r.id,
      frontId: r.frontId,
      horizon: r.horizon,
      generatedAt: r.generatedAt instanceof Date ? r.generatedAt.toISOString() : new Date(r.generatedAt as unknown as string).toISOString(),
      modelVersion: r.modelVersion,
      total30P10: r.total30P10,
      total30P50: r.total30P50,
      total30P90: r.total30P90,
      confidencePercent: r.confidencePercent,
    }));
  } catch (err) {
    logger.warn("IncomeForecast", "listSnapshotHistory failed", { error: String(err) });
    return [];
  }
}

// =====================================================================
// Scheduler tick — én snapshot per (front, horisont) per nattlig kjøring.
// =====================================================================

export async function processIncomeForecastTick(): Promise<{
  fronts: number; snapshots: number; failed: number;
}> {
  await ensureIncomeForecastTables();
  let frontIds: Array<string | null> = [];
  try {
    const rows = await db
      .select({ id: fronts.id })
      .from(fronts)
      .where(eq(fronts.isActive, true));
    frontIds = rows.map((r) => r.id);
  } catch (err) {
    logger.warn("IncomeForecast", "active fronts fetch failed", { error: String(err) });
  }
  if (frontIds.length === 0) frontIds = [null];

  let snapshots = 0;
  let failed = 0;
  for (const fid of frontIds) {
    try {
      const data = await buildForecast(fid, 90);
      const ai = await generateAiSummary(data);
      // Lagre én rad per horisont; del data slik at hver rad er selvbestaaende.
      for (const h of HORIZONS) {
        const horizonData: ForecastSnapshotData = {
          ...data,
          horizon: h,
          forecastDates: data.forecastDates.slice(0, h),
          forecastP10: data.forecastP10.slice(0, h),
          forecastP50: data.forecastP50.slice(0, h),
          forecastP90: data.forecastP90.slice(0, h),
          forecastSubscription: data.forecastSubscription.slice(0, h),
        };
        await saveSnapshot(horizonData, ai);
        snapshots++;
      }
    } catch (err) {
      failed++;
      logger.error("IncomeForecast", "snapshot failed", { frontId: fid, error: String(err) });
    }
    // Task #830 — etter at nytt snapshot er lagret, sjekk treffsikkerhet og
    // varsle hvis tre dager på rad har bommet på P10–P90-båndet.
    try {
      await checkForecastBandBreachAndAlert(fid);
    } catch (err) {
      logger.warn("IncomeForecast", "band-breach check failed", { frontId: fid, error: String(err) });
    }
  }
  return { fronts: frontIds.length, snapshots, failed };
}

// =====================================================================
// CSV export.
// =====================================================================

export function snapshotToCsv(snapshot: IncomeForecastSnapshot): string {
  const dates = (snapshot.forecastDates as string[]) ?? [];
  const p10 = (snapshot.forecastP10 as number[]) ?? [];
  const p50 = (snapshot.forecastP50 as number[]) ?? [];
  const p90 = (snapshot.forecastP90 as number[]) ?? [];
  const sub = (snapshot.forecastSubscription as number[]) ?? [];
  const split = (snapshot.totalsSplit ?? {}) as Record<string, { oneTime?: number; subscription?: number; adDriven?: number }>;
  const lines = ["dato,p10,p50,p90,abonnement_mrr"];
  for (let i = 0; i < dates.length; i++) {
    lines.push([dates[i], p10[i] ?? 0, p50[i] ?? 0, p90[i] ?? 0, sub[i] ?? 0].join(","));
  }
  // Splitt per horisont som egen seksjon — gjør det enkelt å eksportere til regneark.
  lines.push("");
  lines.push("horisont,engangs,abonnement,ad_drevet");
  for (const h of [30, 60, 90]) {
    const s = split[String(h)] ?? {};
    lines.push([h, Math.round(s.oneTime ?? 0), Math.round(s.subscription ?? 0), Math.round(s.adDriven ?? 0)].join(","));
  }
  return lines.join("\n") + "\n";
}

// Brukes av e-post-routen og kan gjenbrukes andre steder. Fjerner script-aktig
// HTML fra AI-genererte felter før de interpoleres inn i e-post-HTML.
export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
