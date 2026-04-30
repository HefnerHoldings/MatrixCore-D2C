// Task #454 — Feature flags med gradvis utrulling per front og segment.
//
// `isEnabled(key, ctx)` velger den mest spesifikke regelen som matcher:
//   1) (key, frontId, segment)
//   2) (key, frontId, null)
//   3) (key, null, segment)
//   4) (key, null, null) — global
// Når en regel er funnet og `enabled === true`, sammenligner vi
// `rolloutPercent` mot en deterministisk hash av `ctx.subjectId`. Det gir
// stabilt svar for samme bruker så lenge prosenten ikke endres.
import { db } from "../db";
import { eq, and, isNull, or, inArray } from "drizzle-orm";
import { featureFlags, type FeatureFlag } from "@shared/schema";
import { logger } from "../logger";

export interface FeatureFlagContext {
  /**
   * Stabilt subjekt-ID (kunde-id, sesjon-id eller IP). Brukes for
   * deterministisk percentage-rollout. Mangler den slår vi enten 100 % på
   * eller av basert på `enabled`.
   */
  subjectId?: string | null;
  frontId?: string | null;
  segment?: string | null;
}

// Liten in-memory cache så hot path (eks. /api/health) ikke treffer DB
// for hver request. TTL er kort så toggles slår inn raskt fra UI.
const CACHE_TTL_MS = 30_000;
let cachedAt = 0;
let cachedFlags: FeatureFlag[] = [];

async function loadFlags(): Promise<FeatureFlag[]> {
  const now = Date.now();
  if (now - cachedAt < CACHE_TTL_MS && cachedFlags.length >= 0) {
    return cachedFlags;
  }
  try {
    cachedFlags = await db.select().from(featureFlags);
    cachedAt = now;
  } catch (err) {
    logger.warn("FeatureFlags", "load feilet, bruker forrige cache", { error: String(err) });
  }
  return cachedFlags;
}

export function invalidateFeatureFlagCache(): void {
  cachedAt = 0;
  cachedFlags = [];
}

/**
 * Deterministisk 0..99-bucket basert på (key, subjectId). Bruker en enkel
 * 32-bit FNV-variant — ingen krypto, men jevnt fordelt nok for rollout.
 */
function bucket(key: string, subjectId: string): number {
  let h = 2166136261 >>> 0;
  const s = `${key}::${subjectId}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 100;
}

function pickRule(rules: FeatureFlag[], ctx: FeatureFlagContext): FeatureFlag | null {
  // Mest spesifikk først.
  const fid = ctx.frontId ?? null;
  const seg = ctx.segment ?? null;
  return (
    rules.find((r) => r.frontId === fid && r.segment === seg) ??
    rules.find((r) => r.frontId === fid && r.segment === null) ??
    rules.find((r) => r.frontId === null && r.segment === seg) ??
    rules.find((r) => r.frontId === null && r.segment === null) ??
    null
  );
}

export async function isEnabled(key: string, ctx: FeatureFlagContext = {}): Promise<boolean> {
  const all = await loadFlags();
  const candidates = all.filter((r) => r.key === key);
  if (candidates.length === 0) return false;
  const rule = pickRule(candidates, ctx);
  if (!rule || !rule.enabled) return false;
  if (rule.rolloutPercent >= 100) return true;
  if (rule.rolloutPercent <= 0) return false;
  // Uten subjekt: fall tilbake på rolloutPercent som "tilfeldig" gate per
  // request. Det betyr at den samme bruker kan svinge mellom on/off, men
  // det er den sikre defaulten når vi ikke har et stabilt id.
  const subject = ctx.subjectId ?? `${ctx.frontId ?? "g"}:${Math.random()}`;
  return bucket(key, subject) < rule.rolloutPercent;
}

/**
 * Bulk-variant for når et UI/endepunkt trenger flere flags i én sjekk.
 * Returnerer et map nøkkel → bool.
 */
export async function bulkEnabled(keys: string[], ctx: FeatureFlagContext = {}): Promise<Record<string, boolean>> {
  if (keys.length === 0) return {};
  const all = await loadFlags();
  const out: Record<string, boolean> = {};
  for (const key of keys) {
    const candidates = all.filter((r) => r.key === key);
    if (candidates.length === 0) {
      out[key] = false;
      continue;
    }
    const rule = pickRule(candidates, ctx);
    if (!rule || !rule.enabled) { out[key] = false; continue; }
    if (rule.rolloutPercent >= 100) { out[key] = true; continue; }
    if (rule.rolloutPercent <= 0) { out[key] = false; continue; }
    const subject = ctx.subjectId ?? `${ctx.frontId ?? "g"}:${Math.random()}`;
    out[key] = bucket(key, subject) < rule.rolloutPercent;
  }
  return out;
}

/**
 * Returnerer alle kjente nøkler som drift kan se i UI. Brukes av
 * /api/admin/feature-flags/keys for type-ahead.
 */
export async function listFlagKeys(): Promise<string[]> {
  const all = await loadFlags();
  return Array.from(new Set(all.map((r) => r.key))).sort();
}
