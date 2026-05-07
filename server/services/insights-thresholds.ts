// Task #1280 — Justerbare terskler for AI-pulsen per front.
//
// Tersklene som styrer signal-evaluering i `insights-engine.ts` var
// tidligere hardkodet (≥25 % ROAS-fall, ≥20 % konvertering-fall,
// 100 besøk/uke, 90 % CAPI-suksess, 14d content-gap, MIN_ACTIONABLE_SCORE=30).
// For pilot-fronter med lav trafikk eller andre marginer er disse for
// stramme/slappe. Denne modulen trekker dem ut i en konfig-tabell som
// kan justeres per front (med globale defaults som fallback) uten ny
// utrulling.
//
// Lagring: liten dedikert tabell `ai_pulse_thresholds` med én rad per
// front (frontId NULL = globale defaults). Tabellen opprettes lazily
// ved første tilgang (samme mønster som `feature_toggles`) for å unngå
// å tvinge `db:push` ved deploy av denne featuren.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

// ---------- Typer ---------------------------------------------------------

/**
 * Alle justerbare terskler for AI-pulsen.
 *
 * Verdier er enten ratio (0–1, f.eks. 0.25 = 25 %) eller absolutte
 * tellinger. Beholder samme semantikk som de tidligere hardkodede
 * konstantene slik at default-oppførselen er identisk med før.
 */
export interface InsightThresholds {
  /** Min. effektiv score for at en kandidat regnes som "ekte" anbefaling. */
  minActionableScore: number;
  /** ROAS-signalet trigger først ved minst dette relative fallet (0–1). */
  roasDropMinRatio: number;
  /** Konvertering-signalet trigger først ved minst dette relative fallet (0–1). */
  conversionDropMinRatio: number;
  /** Konvertering-signalet krever minst dette antall besøk/uke for å unngå støy. */
  conversionMinVisitorsPerWeek: number;
  /** Sporings-signalet trigger når suksessrate er strengt under dette (0–1). */
  trackingFailureSuccessRate: number;
  /** Sporings-signalet ignoreres når totalt antall events er under dette. */
  trackingFailureMinEvents: number;
  /** Content-gap-signalet trigger først etter så mange dager uten ny artikkel. */
  contentGapDaysSinceLastPublish: number;
}

export const DEFAULT_INSIGHT_THRESHOLDS: Readonly<InsightThresholds> = Object.freeze({
  minActionableScore: 30,
  roasDropMinRatio: 0.25,
  conversionDropMinRatio: 0.2,
  conversionMinVisitorsPerWeek: 100,
  trackingFailureSuccessRate: 0.9,
  trackingFailureMinEvents: 20,
  contentGapDaysSinceLastPublish: 14,
});

// ---------- Validering ----------------------------------------------------

/**
 * Validerer en partial overstyring og returnerer kun de feltene som er
 * gyldige. Ulovlige verdier kastes med Error så caller kan returnere
 * 400. Brukes både fra route-handler og CLI/script.
 */
export function validateThresholdsPartial(input: Partial<Record<keyof InsightThresholds, unknown>>): Partial<InsightThresholds> {
  const out: Partial<InsightThresholds> = {};
  const num = (key: keyof InsightThresholds, min: number, max: number) => {
    if (input[key] === undefined || input[key] === null) return;
    const v = Number(input[key]);
    if (!Number.isFinite(v) || v < min || v > max) {
      throw new Error(`Ugyldig verdi for ${key}: må være tall mellom ${min} og ${max}`);
    }
    (out as Record<string, number>)[key] = v;
  };
  num("minActionableScore", 0, 100);
  num("roasDropMinRatio", 0, 1);
  num("conversionDropMinRatio", 0, 1);
  num("conversionMinVisitorsPerWeek", 0, 1_000_000);
  num("trackingFailureSuccessRate", 0, 1);
  num("trackingFailureMinEvents", 0, 1_000_000);
  num("contentGapDaysSinceLastPublish", 0, 365);
  return out;
}

// ---------- DB-oppsett ----------------------------------------------------

let ensurePromise: Promise<void> | null = null;

export function ensureInsightThresholdsTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS ai_pulse_thresholds (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          values JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_by VARCHAR,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      // Unik per front (NULL = global). COALESCE-trikset fordi NULL ikke
      // matcher i en vanlig UNIQUE-constraint i Postgres.
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS ai_pulse_thresholds_front_uq
          ON ai_pulse_thresholds(COALESCE(front_id, ''))
      `);
    } catch (err) {
      logger.warn("insights-thresholds", "ensureTable skipped", { error: String(err) });
      ensurePromise = null;
    }
  })();
  return ensurePromise;
}

// Liten in-memory cache for å unngå et DB-treff per signal-evaluator
// per request (insights-engine kjører 7+ evaluators per kall).
const TTL_MS = 30_000;
interface CacheEntry { values: Partial<InsightThresholds>; expiresAt: number }
const cache = new Map<string, CacheEntry>();

export function invalidateInsightThresholdsCache(frontId?: string | null): void {
  if (frontId === undefined) { cache.clear(); return; }
  cache.delete(frontId ?? "_global_");
}

async function loadOverride(frontId: string | null): Promise<Partial<InsightThresholds>> {
  const ck = frontId ?? "_global_";
  const hit = cache.get(ck);
  if (hit && hit.expiresAt > Date.now()) return hit.values;
  await ensureInsightThresholdsTable();
  let values: Partial<InsightThresholds> = {};
  try {
    const result = await db.execute(sql`
      SELECT values FROM ai_pulse_thresholds
      WHERE ${frontId ? sql`front_id = ${frontId}` : sql`front_id IS NULL`}
      LIMIT 1
    `);
    const row = (result.rows as Array<{ values: unknown }>)[0];
    if (row && row.values && typeof row.values === "object") {
      values = validateThresholdsPartial(row.values as Record<string, unknown>);
    }
  } catch (err) {
    logger.warn("insights-thresholds", "load failed, using defaults", { error: String(err), frontId });
  }
  cache.set(ck, { values, expiresAt: Date.now() + TTL_MS });
  return values;
}

// ---------- Public API ----------------------------------------------------

/**
 * Returnerer effektive terskler for fronten. Globale defaults +
 * front-spesifikk overstyring + (hvis frontId er satt) global override
 * som fallback under front-overstyring.
 */
export async function getInsightThresholds(frontId: string | null): Promise<InsightThresholds> {
  const globalOverride = await loadOverride(null);
  const frontOverride = frontId ? await loadOverride(frontId) : {};
  return {
    ...DEFAULT_INSIGHT_THRESHOLDS,
    ...globalOverride,
    ...frontOverride,
  };
}

export interface ResolvedThresholds {
  frontId: string | null;
  values: InsightThresholds;
  defaults: InsightThresholds;
  overrides: Partial<InsightThresholds>;
  globalOverrides: Partial<InsightThresholds>;
  updatedAt: string | null;
  updatedBy: string | null;
}

export async function describeInsightThresholds(frontId: string | null): Promise<ResolvedThresholds> {
  await ensureInsightThresholdsTable();
  const globalOverrides = await loadOverride(null);
  const frontOverrides = frontId ? await loadOverride(frontId) : {};
  let updatedAt: string | null = null;
  let updatedBy: string | null = null;
  try {
    const result = await db.execute(sql`
      SELECT updated_at, updated_by FROM ai_pulse_thresholds
      WHERE ${frontId ? sql`front_id = ${frontId}` : sql`front_id IS NULL`}
      LIMIT 1
    `);
    const row = (result.rows as Array<{ updated_at: string | Date | null; updated_by: string | null }>)[0];
    if (row) {
      updatedAt = row.updated_at ? new Date(row.updated_at).toISOString() : null;
      updatedBy = row.updated_by ?? null;
    }
  } catch { /* ignore */ }
  return {
    frontId,
    values: { ...DEFAULT_INSIGHT_THRESHOLDS, ...globalOverrides, ...frontOverrides },
    defaults: { ...DEFAULT_INSIGHT_THRESHOLDS },
    overrides: frontId ? frontOverrides : globalOverrides,
    globalOverrides,
    updatedAt,
    updatedBy,
  };
}

/**
 * Skriver/oppdaterer en (delvis) terskel-overstyring for fronten.
 *
 * Semantikk:
 *  - Sender du inn ett eller flere felter → de merges over eksisterende
 *    overstyringer; øvrige felter beholdes.
 *  - Sender du inn `{ reset: true }` (eller `null`/`undefined` som
 *    `partial`) → alle overstyringer for fronten slettes og raden
 *    faller tilbake til defaults.
 */
export async function setInsightThresholds(
  frontId: string | null,
  partial: Partial<InsightThresholds> | { reset: true } | null | undefined,
  actorId: string | null = null,
): Promise<InsightThresholds> {
  await ensureInsightThresholdsTable();
  const reset = !partial || (typeof partial === "object" && (partial as { reset?: boolean }).reset === true);
  if (reset) {
    try {
      await db.execute(sql`
        DELETE FROM ai_pulse_thresholds
        WHERE ${frontId ? sql`front_id = ${frontId}` : sql`front_id IS NULL`}
      `);
    } catch (err) {
      logger.error("insights-thresholds", "reset failed", { error: String(err), frontId });
      throw err;
    }
    invalidateInsightThresholdsCache(frontId);
    return getInsightThresholds(frontId);
  }
  const validated = validateThresholdsPartial(partial as Record<string, unknown>);
  const existing = await loadOverride(frontId);
  const merged = { ...existing, ...validated };
  // Drop nøkler som matcher default — holder raden minimal og lar
  // future endringer i defaults slå gjennom.
  const cleaned: Record<string, number> = {};
  for (const [k, v] of Object.entries(merged)) {
    if (v !== undefined && v !== (DEFAULT_INSIGHT_THRESHOLDS as Record<string, number>)[k]) {
      cleaned[k] = v as number;
    }
  }
  try {
    if (Object.keys(cleaned).length === 0) {
      await db.execute(sql`
        DELETE FROM ai_pulse_thresholds
        WHERE ${frontId ? sql`front_id = ${frontId}` : sql`front_id IS NULL`}
      `);
    } else {
      const json = JSON.stringify(cleaned);
      // Upsert via DELETE + INSERT for å unngå COALESCE-konflikt-spec.
      await db.execute(sql`
        DELETE FROM ai_pulse_thresholds
        WHERE ${frontId ? sql`front_id = ${frontId}` : sql`front_id IS NULL`}
      `);
      await db.execute(sql`
        INSERT INTO ai_pulse_thresholds (front_id, values, updated_by, updated_at)
        VALUES (${frontId}, ${json}::jsonb, ${actorId}, NOW())
      `);
    }
  } catch (err) {
    logger.error("insights-thresholds", "setInsightThresholds failed", { error: String(err), frontId });
    throw err;
  }
  invalidateInsightThresholdsCache(frontId);
  return getInsightThresholds(frontId);
}
