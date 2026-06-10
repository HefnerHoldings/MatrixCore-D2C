// Task #1758 — Sentral kilde til fraud-terskler og admin-styrte regel-toggles.
//
// Tidligere var FINAL_BLOCK_SCORE (91) og REVIEW_BAND_MIN (61) hardkodede tall i
// checkout-pipeline.ts og tracking-dispatcher.ts. Det betød at admin ikke kunne
// justere uten kode-deploy, og at justeringer i en fil glemte den andre. Denne
// modulen er den ENESTE som leser/skriver disse verdiene fra
// `system_settings.fraud_thresholds`. Pipeline + dispatcher henter en snapshot
// per kjøring så samme score-bånd brukes konsekvent.
import { db } from "../db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { systemSettings, SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { gateStatusForScore, type ResolvedThresholds } from "./tracking-dispatcher";
import { logger } from "../logger";

export const fraudThresholdsSchema = z.object({
  reviewBandMin: z.number().int().min(1).max(99).default(61),
  finalBlockScore: z.number().int().min(2).max(100).default(91),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
}).refine((v) => v.finalBlockScore > v.reviewBandMin, {
  message: "finalBlockScore må være større enn reviewBandMin",
});
export type FraudThresholds = z.infer<typeof fraudThresholdsSchema>;

const DEFAULTS: FraudThresholds = {
  reviewBandMin: 61,
  finalBlockScore: 91,
};

interface CacheEntry {
  value: FraudThresholds;
  loadedAt: number;
}
const CACHE_TTL_MS = 60_000;
let cache: CacheEntry | null = null;

export async function getFraudThresholds(): Promise<FraudThresholds> {
  const now = Date.now();
  if (cache && now - cache.loadedAt < CACHE_TTL_MS) return cache.value;
  try {
    const rows = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.FRAUD_THRESHOLDS))
      .limit(1);
    const raw = rows[0]?.value as Record<string, unknown> | undefined;
    const parsed = raw ? fraudThresholdsSchema.safeParse(raw) : null;
    const value = parsed?.success ? parsed.data : DEFAULTS;
    cache = { value, loadedAt: now };
    return value;
  } catch (err) {
    logger.warn("FraudPolicy", "getFraudThresholds failed, using defaults", {
      error: err instanceof Error ? err.message : String(err),
    });
    return DEFAULTS;
  }
}

export async function setFraudThresholds(
  value: { reviewBandMin: number; finalBlockScore: number },
  updatedBy: string,
): Promise<FraudThresholds> {
  const parsed = fraudThresholdsSchema.parse({
    ...value,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  await db
    .insert(systemSettings)
    .values({ key: SYSTEM_SETTING_KEYS.FRAUD_THRESHOLDS, value: parsed })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: parsed, updatedAt: new Date() },
    });
  cache = { value: parsed, loadedAt: Date.now() };
  return parsed;
}

/** Synkron variant for kode som allerede har snapshot-en (pipeline). */
export function gateStatusForScoreWithThresholds(
  score: number,
  thresholds: ResolvedThresholds,
) {
  return gateStatusForScore(score, thresholds);
}

// ---------------------------------------------------------------------------
// Fraud-rules — admin-toggle-tilstand for Svindel-senter. Lagring her er
// kun for å overleve deploys; faktisk håndhevelse skjer i payment-adapters
// og i checkout-pipeline-regler. Hvis nøkkelen mangler returneres et
// curated default-sett som matcher det opprinnelige UI-mockupet.
// ---------------------------------------------------------------------------
export const fraudRuleSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  sub: z.string().default(""),
  enabled: z.boolean(),
  category: z.enum(["core", "vipps", "klarna"]).default("core"),
});
export const fraudRulesSchema = z.object({
  rules: z.array(fraudRuleSchema),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type FraudRule = z.infer<typeof fraudRuleSchema>;
export type FraudRulesConfig = z.infer<typeof fraudRulesSchema>;

const DEFAULT_RULES: FraudRule[] = [
  { id: "block_high_risk_country", label: "Blokker IP fra høy-risiko-land", sub: "12 land i listen — auto-oppdatert ukentlig", enabled: true, category: "core" },
  { id: "require_3ds_above_3000", label: "Krev 3DS over kr 3 000", sub: "Sterk autentisering for store beløp", enabled: true, category: "core" },
  { id: "match_card_address", label: "Match kort-adresse mot leverings-adresse", sub: "Toleranse: by + postnr må matche", enabled: true, category: "core" },
  { id: "max_3_attempts_per_card", label: "Maks 3 forsøk per kort/15 min", sub: "Brute-force-vern på betaling", enabled: true, category: "core" },
  { id: "flag_new_email_address", label: "Flagg ny e-post + ny adresse", sub: "Send til manuell sjekk-kø", enabled: false, category: "core" },
  { id: "ai_score_75_manual", label: "AI risiko-score over 75 = manuell sjekk", sub: "Terskel kan justeres per produkt-kategori", enabled: true, category: "core" },
  { id: "vipps_strong_auth", label: "Sterk autentisering", sub: "BankID via Vipps for nye kunder", enabled: true, category: "vipps" },
  { id: "vipps_3ds", label: "3DS", sub: "Aktivert for alle kort-transaksjoner", enabled: true, category: "vipps" },
  { id: "vipps_risk_api", label: "Risiko-API", sub: "Sanntids risiko-score fra Vipps", enabled: true, category: "vipps" },
  { id: "vipps_refund_flag", label: "Refusjon-flagg", sub: "Auto-flagg ordre fra refusjon-historikk", enabled: false, category: "vipps" },
  { id: "klarna_risk_suite", label: "Klarna Risk Suite", sub: "ML-basert svindel-deteksjon", enabled: true, category: "klarna" },
  { id: "klarna_auto_decline", label: "Auto-decline-regler", sub: "12 aktive regler · 6 fra Ditt Produkt", enabled: true, category: "klarna" },
  { id: "klarna_manual_review", label: "Manual review-kø", sub: "Ordre med score 60-80 til manuell sjekk", enabled: true, category: "klarna" },
  { id: "klarna_invoice_fraud", label: "Faktura-svindel-deteksjon", sub: "Identitets-verifisering for faktura", enabled: false, category: "klarna" },
];

export async function getFraudRules(): Promise<FraudRulesConfig> {
  try {
    const rows = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.FRAUD_RULES))
      .limit(1);
    const raw = rows[0]?.value as Record<string, unknown> | undefined;
    if (!raw) return { rules: DEFAULT_RULES };
    const parsed = fraudRulesSchema.safeParse(raw);
    return parsed.success ? parsed.data : { rules: DEFAULT_RULES };
  } catch {
    return { rules: DEFAULT_RULES };
  }
}

export async function setFraudRule(ruleId: string, enabled: boolean, updatedBy: string): Promise<FraudRulesConfig> {
  const current = await getFraudRules();
  const idx = current.rules.findIndex((r) => r.id === ruleId);
  if (idx < 0) {
    throw new Error(`Ukjent regel-id: ${ruleId}`);
  }
  const next: FraudRulesConfig = {
    rules: current.rules.map((r, i) => (i === idx ? { ...r, enabled } : r)),
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await db
    .insert(systemSettings)
    .values({ key: SYSTEM_SETTING_KEYS.FRAUD_RULES, value: next })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: next, updatedAt: new Date() },
    });
  return next;
}

export async function upsertFraudRule(rule: FraudRule, updatedBy: string): Promise<FraudRulesConfig> {
  const current = await getFraudRules();
  const exists = current.rules.findIndex((r) => r.id === rule.id);
  const rules = exists >= 0
    ? current.rules.map((r, i) => (i === exists ? rule : r))
    : [...current.rules, rule];
  const next: FraudRulesConfig = {
    rules,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  await db
    .insert(systemSettings)
    .values({ key: SYSTEM_SETTING_KEYS.FRAUD_RULES, value: next })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: next, updatedAt: new Date() },
    });
  return next;
}

// ---------------------------------------------------------------------------
// Tracking-firewall channels — hvilke kanaler som er underlagt firewall.
// Default: alle. Auto-discard: 14 dager.
// ---------------------------------------------------------------------------
export const trackingFirewallChannelsSchema = z.object({
  channels: z.object({
    meta: z.boolean().default(true),
    google: z.boolean().default(true),
    tiktok: z.boolean().default(true),
    ga4: z.boolean().default(true),
  }),
  autoDiscardAfterDays: z.number().int().min(1).max(90).default(14),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type TrackingFirewallChannels = z.infer<typeof trackingFirewallChannelsSchema>;

const DEFAULT_CHANNELS: TrackingFirewallChannels = {
  channels: { meta: true, google: true, tiktok: true, ga4: true },
  autoDiscardAfterDays: 14,
};

export async function getTrackingFirewallChannels(): Promise<TrackingFirewallChannels> {
  try {
    const rows = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.TRACKING_FIREWALL_CHANNELS))
      .limit(1);
    const raw = rows[0]?.value as Record<string, unknown> | undefined;
    if (!raw) return DEFAULT_CHANNELS;
    const parsed = trackingFirewallChannelsSchema.safeParse(raw);
    return parsed.success ? parsed.data : DEFAULT_CHANNELS;
  } catch {
    return DEFAULT_CHANNELS;
  }
}

export async function setTrackingFirewallChannels(
  value: { channels: TrackingFirewallChannels["channels"]; autoDiscardAfterDays: number },
  updatedBy: string,
): Promise<TrackingFirewallChannels> {
  const parsed = trackingFirewallChannelsSchema.parse({
    ...value,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  await db
    .insert(systemSettings)
    .values({ key: SYSTEM_SETTING_KEYS.TRACKING_FIREWALL_CHANNELS, value: parsed })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: parsed, updatedAt: new Date() },
    });
  return parsed;
}

/** Cache-buster — kun for tester. */
export function _resetFraudPolicyCache(): void {
  cache = null;
}
