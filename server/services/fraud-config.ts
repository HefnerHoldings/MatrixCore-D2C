// Task #1758 — Konfigurerbare fraud-terskler + regler i system_settings.
//
// Erstatter hardkodede konstanter i checkout-pipeline + tracking-dispatcher.
// Cache'er i 30 sekunder for å unngå DB-lookup pr. checkout-submit.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { systemSettings, SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { eq } from "drizzle-orm";
import { logger } from "../logger";

export interface FraudThresholds {
  reviewBandMin: number;     // ordre med score >= dette går til review (orderStatus)
  finalBlockScore: number;   // ordre med score >= dette går til fraud_held
  gateApprovedMax: number;   // tracking-gate: 0..gateApprovedMax = approved
  gatePendingReviewMax: number; // tracking-gate: gateApprovedMax+1..gatePendingReviewMax = pending_review
}

export const DEFAULT_FRAUD_THRESHOLDS: FraudThresholds = {
  reviewBandMin: 61,
  finalBlockScore: 91,
  gateApprovedMax: 60,
  gatePendingReviewMax: 90,
};

// Task #1758 — auto-discard X dager: forkast pending-events som har
// ligget i køen lenger enn dette uten admin-handling.
export interface FraudAutoDiscardConfig {
  enabled: boolean;
  afterDays: number;
}
export const DEFAULT_AUTO_DISCARD: FraudAutoDiscardConfig = { enabled: false, afterDays: 7 };
const AUTO_DISCARD_KEY = "fraud_auto_discard";

export interface FraudRule {
  id: string;
  label: string;
  description: string;
  isActive: boolean;
  order: number;
}

export const DEFAULT_FRAUD_RULES: FraudRule[] = [
  { id: "blokker_hoy_risiko_land", label: "Blokker IP fra høy-risiko-land", description: "12 land i listen — auto-oppdatert ukentlig", isActive: true,  order: 0 },
  { id: "krev_3ds_over_3000",      label: "Krev 3DS over kr 3 000",        description: "Sterk autentisering for store beløp",            isActive: true,  order: 1 },
  { id: "match_kort_adresse",      label: "Match kort-adresse mot leverings-adresse", description: "Toleranse: by + postnr må matche",   isActive: true,  order: 2 },
  { id: "maks_3_forsoek",          label: "Maks 3 forsøk per kort/15 min", description: "Brute-force-vern på betaling",                  isActive: true,  order: 3 },
  { id: "flagg_ny_epost_adresse",  label: "Flagg ny e-post + ny adresse",  description: "Send til manuell sjekk-kø",                     isActive: false, order: 4 },
  { id: "ai_score_75_manuell",     label: "AI risiko-score over 75 = manuell sjekk", description: "Terskel kan justeres per produkt-kategori", isActive: true, order: 5 },
];

// Task #1758 — per-front cache + key-namespacing.
// Konfig kan settes globalt (key) eller per-front (`${key}__${frontId}`).
// Lese-rekkefølge: per-front → global → defaults. Skriving går alltid til
// nøkkelen som matcher kall-konteksten (frontId eller global).
type CacheBucket = { thresholds: FraudThresholds | null; rules: FraudRule[] | null; ts: number };
const cacheByFront = new Map<string, CacheBucket>();
const TTL_MS = 30_000;
function bucketFor(frontId?: string | null): CacheBucket {
  const k = frontId || "__global__";
  let b = cacheByFront.get(k);
  if (!b) { b = { thresholds: null, rules: null, ts: 0 }; cacheByFront.set(k, b); }
  return b;
}
function nsKey(key: string, frontId?: string | null): string {
  return frontId ? `${key}__${frontId}` : key;
}

async function readSetting<T>(key: string, frontId?: string | null): Promise<T | null> {
  try {
    if (frontId) {
      const perFront = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, nsKey(key, frontId))).limit(1);
      if (perFront[0]?.value !== undefined) return perFront[0].value as T;
    }
    const rows = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
    return (rows[0]?.value as T | undefined) ?? null;
  } catch (err) {
    logger.warn("FraudConfig", `read ${key} failed`, { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

async function writeSetting<T>(key: string, value: T): Promise<void> {
  await db.execute(sql`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(value)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `);
}

function fresh(b: CacheBucket): boolean {
  return Date.now() - b.ts < TTL_MS && b.thresholds !== null && b.rules !== null;
}

export async function getFraudThresholds(frontId?: string | null): Promise<FraudThresholds> {
  const b = bucketFor(frontId);
  if (fresh(b) && b.thresholds) return b.thresholds;
  const stored = await readSetting<Partial<FraudThresholds>>(SYSTEM_SETTING_KEYS.FRAUD_THRESHOLDS, frontId);
  const merged: FraudThresholds = { ...DEFAULT_FRAUD_THRESHOLDS, ...(stored ?? {}) };
  b.thresholds = merged;
  b.ts = Date.now();
  return merged;
}

export async function getFraudRules(frontId?: string | null): Promise<FraudRule[]> {
  const b = bucketFor(frontId);
  if (fresh(b) && b.rules) return b.rules;
  const stored = await readSetting<FraudRule[]>(SYSTEM_SETTING_KEYS.FRAUD_RULES, frontId);
  const out = Array.isArray(stored) && stored.length > 0 ? stored : DEFAULT_FRAUD_RULES;
  b.rules = out;
  b.ts = Date.now();
  return out;
}

export async function setFraudThresholds(input: Partial<FraudThresholds>, frontId?: string | null): Promise<FraudThresholds> {
  const next: FraudThresholds = { ...(await getFraudThresholds(frontId)), ...input };
  if (next.reviewBandMin < 1 || next.reviewBandMin > 99) throw new Error("reviewBandMin må være 1–99");
  if (next.finalBlockScore < next.reviewBandMin) throw new Error("finalBlockScore må være ≥ reviewBandMin");
  if (next.gateApprovedMax >= next.gatePendingReviewMax) throw new Error("gateApprovedMax må være < gatePendingReviewMax");
  await writeSetting(nsKey(SYSTEM_SETTING_KEYS.FRAUD_THRESHOLDS, frontId), next);
  cacheByFront.delete(frontId || "__global__");
  return next;
}

export async function setFraudRules(rules: FraudRule[], frontId?: string | null): Promise<FraudRule[]> {
  await writeSetting(nsKey(SYSTEM_SETTING_KEYS.FRAUD_RULES, frontId), rules);
  cacheByFront.delete(frontId || "__global__");
  return rules;
}

export interface TrackingFirewallChannels {
  meta_capi: boolean;
  google_ec: boolean;
  tiktok_capi: boolean;
  ga4: boolean;
}

// Task #1758-fix — semantikken er "kanal under firewall-kontroll":
// true = gate (score-bånd) anvendes på events for kanalen,
// false = bypass firewall, events fyrer umiddelbart uten gate-blokk.
// Default er ALLE kanaler under firewall (inkl. tiktok_capi + ga4),
// slik at ingen kanal omgår scoring uten eksplisitt admin-handling.
export const DEFAULT_FIREWALL_CHANNELS: TrackingFirewallChannels = {
  meta_capi: true, google_ec: true, tiktok_capi: true, ga4: true,
};

export async function getFirewallChannels(frontId?: string | null): Promise<TrackingFirewallChannels> {
  const stored = await readSetting<Partial<TrackingFirewallChannels>>(SYSTEM_SETTING_KEYS.TRACKING_FIREWALL_CHANNELS, frontId);
  return { ...DEFAULT_FIREWALL_CHANNELS, ...(stored ?? {}) };
}

export async function setFirewallChannels(input: Partial<TrackingFirewallChannels>, frontId?: string | null): Promise<TrackingFirewallChannels> {
  const next = { ...(await getFirewallChannels(frontId)), ...input };
  await writeSetting(nsKey(SYSTEM_SETTING_KEYS.TRACKING_FIREWALL_CHANNELS, frontId), next);
  return next;
}

// Task #1758 — auto-discard config (per-front-aware)
export async function getAutoDiscard(frontId?: string | null): Promise<FraudAutoDiscardConfig> {
  const stored = await readSetting<Partial<FraudAutoDiscardConfig>>(AUTO_DISCARD_KEY, frontId);
  return { ...DEFAULT_AUTO_DISCARD, ...(stored ?? {}) };
}
export async function setAutoDiscard(input: Partial<FraudAutoDiscardConfig>, frontId?: string | null): Promise<FraudAutoDiscardConfig> {
  const next = { ...(await getAutoDiscard(frontId)), ...input };
  if (next.afterDays < 1 || next.afterDays > 365) throw new Error("afterDays må være 1–365");
  await writeSetting(nsKey(AUTO_DISCARD_KEY, frontId), next);
  return next;
}

export function _resetFraudConfigCacheForTests() {
  cacheByFront.clear();
}
