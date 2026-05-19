// Task #2173 — Baseline ranking-weights pr. front.
//
// Når et AB-eksperiment auto-stoppes med `auto_rollout_winner=true`,
// kopierer vi vinner-variantens `weights` hit slik at alle visitors
// (også de utenfor eksperimentet) får den nye atferden uten manuelt
// kopiering. Lagres i `system_settings` med nøkkel
// `search_ranking_baseline:<frontId|__global__>` så ingen ny tabell
// trengs. Cachet i prosess i 30 s — samme TTL som AB-cachen.
import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { systemSettings } from "@shared/schema/fronts";
import { logger } from "../logger";

const TAG = "SearchRankingBaseline";
const CACHE_TTL_MS = 30_000;

export interface SearchRankingBaseline {
  fts: number;
  trigram: number;
  personalized: number;
  /** Eksperiment som rullet ut denne baseline-en (audit-spor). */
  sourceExperimentId?: string;
  /** Variant-key som vant og ble rullet ut. */
  sourceVariantKey?: string;
  /** ISO-tidspunkt for da baseline ble persistert. */
  appliedAt?: string;
}

function settingKey(frontId: string | null): string {
  return `search_ranking_baseline:${frontId ?? "__global__"}`;
}

interface CacheEntry {
  value: SearchRankingBaseline | null;
  expiresAt: number;
}
const cache = new Map<string, CacheEntry>();

export function invalidateSearchRankingBaselineCache(frontId?: string | null): void {
  if (frontId === undefined) {
    cache.clear();
    return;
  }
  cache.delete(settingKey(frontId));
}

export async function getSearchRankingBaseline(
  frontId: string | null,
): Promise<SearchRankingBaseline | null> {
  const key = settingKey(frontId);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
  try {
    const rows = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, key))
      .limit(1);
    const raw = rows[0]?.value as Partial<SearchRankingBaseline> | undefined;
    const parsed: SearchRankingBaseline | null = raw
      ? {
          fts: Number.isFinite(raw.fts) ? Number(raw.fts) : 1,
          trigram: Number.isFinite(raw.trigram) ? Number(raw.trigram) : 1,
          personalized: Number.isFinite(raw.personalized) ? Number(raw.personalized) : 0,
          sourceExperimentId: raw.sourceExperimentId,
          sourceVariantKey: raw.sourceVariantKey,
          appliedAt: raw.appliedAt,
        }
      : null;
    cache.set(key, { value: parsed, expiresAt: now + CACHE_TTL_MS });
    return parsed;
  } catch (err) {
    logger.warn(TAG, "getSearchRankingBaseline feilet", {
      key,
      err: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function setSearchRankingBaseline(
  frontId: string | null,
  baseline: SearchRankingBaseline,
): Promise<void> {
  const key = settingKey(frontId);
  await db
    .insert(systemSettings)
    .values({ key, value: baseline as unknown as Record<string, unknown> })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        value: baseline as unknown as Record<string, unknown>,
        updatedAt: sql`NOW()`,
      },
    });
  invalidateSearchRankingBaselineCache(frontId);
  logger.info(TAG, "baseline rolled out", {
    key,
    sourceExperimentId: baseline.sourceExperimentId,
    sourceVariantKey: baseline.sourceVariantKey,
    personalized: baseline.personalized,
  });
}
