// Task #2380 — Konfigurerbare terskler i system_settings (single-source).
//
// Tidligere var fraud-shouldHold-terskelen og default frakt-vekt hardkodet
// (31 og 500). Denne modulen leser dem fra system_settings med 30 s cache så
// admin kan justere uten restart. Default-verdier matcher de gamle
// konstantene så atferd ikke endres ved første deploy.
import { db } from "../db";
import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { systemSettings, SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { logger } from "../logger";

const TAG = "AutoTuning";
const CACHE_TTL_MS = 30_000;

export const FRAUD_SCORE_THRESHOLD_DEFAULT = 31;
export const FRAUD_SCORE_THRESHOLD_MIN = 0;
export const FRAUD_SCORE_THRESHOLD_MAX = 100;

export const SHIPPING_DEFAULT_WEIGHT_GRAMS_DEFAULT = 500;
export const SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN = 1;
export const SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX = 50_000;

interface CacheEntry<T> { value: T; loadedAt: number }
let fraudScoreCache: CacheEntry<number> | null = null;
let shippingWeightCache: CacheEntry<number> | null = null;

function fresh<T>(c: CacheEntry<T> | null): c is CacheEntry<T> {
  return c !== null && Date.now() - c.loadedAt < CACHE_TTL_MS;
}

async function readSetting(key: string): Promise<unknown | null> {
  try {
    const rows = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, key))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch (err) {
    logger.warn(TAG, `read ${key} failed`, { error: String(err) });
    return null;
  }
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  await db.execute(sql`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(value)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const f = Math.floor(n);
  if (f < min) return min;
  if (f > max) return max;
  return f;
}

// ---------- Fraud-score-terskel ----------
export async function getFraudScoreThreshold(): Promise<number> {
  if (fresh(fraudScoreCache)) return fraudScoreCache.value;
  const raw = await readSetting(SYSTEM_SETTING_KEYS.FRAUD_SCORE_THRESHOLD);
  let value = FRAUD_SCORE_THRESHOLD_DEFAULT;
  if (raw && typeof raw === "object" && raw !== null && "value" in raw) {
    value = clampInt((raw as { value: unknown }).value, FRAUD_SCORE_THRESHOLD_MIN, FRAUD_SCORE_THRESHOLD_MAX, FRAUD_SCORE_THRESHOLD_DEFAULT);
  } else if (typeof raw === "number") {
    value = clampInt(raw, FRAUD_SCORE_THRESHOLD_MIN, FRAUD_SCORE_THRESHOLD_MAX, FRAUD_SCORE_THRESHOLD_DEFAULT);
  }
  fraudScoreCache = { value, loadedAt: Date.now() };
  return value;
}

export async function setFraudScoreThreshold(input: number, updatedBy?: string): Promise<number> {
  if (!Number.isFinite(input) || input < FRAUD_SCORE_THRESHOLD_MIN || input > FRAUD_SCORE_THRESHOLD_MAX) {
    throw new Error(`fraud_score_threshold må være ${FRAUD_SCORE_THRESHOLD_MIN}–${FRAUD_SCORE_THRESHOLD_MAX}`);
  }
  const value = clampInt(input, FRAUD_SCORE_THRESHOLD_MIN, FRAUD_SCORE_THRESHOLD_MAX, FRAUD_SCORE_THRESHOLD_DEFAULT);
  await writeSetting(SYSTEM_SETTING_KEYS.FRAUD_SCORE_THRESHOLD, {
    value,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy ?? null,
  });
  fraudScoreCache = { value, loadedAt: Date.now() };
  return value;
}

// ---------- Default frakt-vekt ----------
function envWeightGrams(): number | null {
  const raw = Number.parseInt(process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : null;
}

export async function resolveDefaultParcelWeightGrams(): Promise<number> {
  if (fresh(shippingWeightCache)) return shippingWeightCache.value;
  const raw = await readSetting(SYSTEM_SETTING_KEYS.SHIPPING_DEFAULT_WEIGHT_GRAMS);
  let value: number | null = null;
  if (raw && typeof raw === "object" && raw !== null && "value" in raw) {
    const v = clampInt((raw as { value: unknown }).value, SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN, SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX, 0);
    if (v >= SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN) value = v;
  } else if (typeof raw === "number" && raw > 0) {
    value = clampInt(raw, SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN, SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX, 0);
  }
  if (value === null) value = envWeightGrams() ?? SHIPPING_DEFAULT_WEIGHT_GRAMS_DEFAULT;
  shippingWeightCache = { value, loadedAt: Date.now() };
  return value;
}

export async function setDefaultParcelWeightGrams(input: number, updatedBy?: string): Promise<number> {
  if (!Number.isFinite(input) || input < SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN || input > SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX) {
    throw new Error(`shipping_default_weight_grams må være ${SHIPPING_DEFAULT_WEIGHT_GRAMS_MIN}–${SHIPPING_DEFAULT_WEIGHT_GRAMS_MAX}`);
  }
  const value = Math.floor(input);
  await writeSetting(SYSTEM_SETTING_KEYS.SHIPPING_DEFAULT_WEIGHT_GRAMS, {
    value,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy ?? null,
  });
  shippingWeightCache = { value, loadedAt: Date.now() };
  return value;
}

export interface AutoTuningSnapshot {
  fraudScoreThreshold: number;
  shippingDefaultWeightGrams: number;
}

export async function getAutoTuningSnapshot(): Promise<AutoTuningSnapshot> {
  const [fraudScoreThreshold, shippingDefaultWeightGrams] = await Promise.all([
    getFraudScoreThreshold(),
    resolveDefaultParcelWeightGrams(),
  ]);
  return { fraudScoreThreshold, shippingDefaultWeightGrams };
}

/** Test-only — nullstiller cache. */
export function _resetAutoTuningCache(): void {
  fraudScoreCache = null;
  shippingWeightCache = null;
}
