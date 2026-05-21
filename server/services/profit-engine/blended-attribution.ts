// Task #3015 — Blended attribution-resolver.
//
// Tar et sett av ordrer (samme dag, samme tenant) og fordeler ad-spend-
// kreditt over kanaler etter valgt modell:
//   - last_touch: 100 % på orderens utm_source.
//   - time_decay: vekter per kundens distinct UTM-eksponering siste 30 d
//                 etter eksponentiell halvering pr. 7 dager.
//   - position_based: 40/20/40 first/mid/last på samme historikk.
//
// Konsumerer `ad_spend` (per platform, per dag) som ad-koblings-input.
// Returnerer per-(orderId, channel) attribution-vekter. Caller bruker disse
// til å distribuere `attributedAdSpendOre` på profit_facts-radene.
//
// Touchpoints-tabellen har ikke UTM-info, så historikk-grunnlaget er
// kundens egne utm_source-stempler over prior ordrer/sessions. Dokumentert
// i `docs/architecture/26-profit-dashboard.md`.
import type { AttributionModel } from "@shared/schema/profit-engine";

export const AD_PLATFORM_KEYS = ["meta", "google", "tiktok", "email", "organic", "direct", "referral", "other"] as const;
export type AdPlatformKey = (typeof AD_PLATFORM_KEYS)[number];

export function normalizeUtmSourceToChannel(
  utmSource: string | null | undefined,
  utmMedium?: string | null,
  referrer?: string | null,
): AdPlatformKey {
  const s = (utmSource ?? "").trim().toLowerCase();
  const m = (utmMedium ?? "").trim().toLowerCase();
  if (s.includes("facebook") || s.includes("meta") || s.includes("instagram") || s === "fb" || s === "ig") return "meta";
  if (s.includes("google") || s.includes("adwords") || s === "gads") return "google";
  if (s.includes("tiktok") || s === "tt") return "tiktok";
  if (s === "email" || m === "email" || m === "newsletter") return "email";
  if (s === "direct" || (!s && !referrer)) return "direct";
  if (m === "organic" || s === "organic" || s.includes("seo")) return "organic";
  if (referrer && !s) return "referral";
  if (!s) return "direct";
  return "other";
}

export interface AttributionOrderInput {
  orderId: string;
  customerId: string | null;
  visitorId: string | null;
  createdAt: Date;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrer: string | null;
  /** Distinct prior (channel, daysAgo) eksponeringer for samme kunde. */
  priorExposures?: Array<{ channel: AdPlatformKey; daysAgo: number; campaign?: string | null }>;
}

export interface AttributionWeight {
  channel: AdPlatformKey;
  campaign: string | null;
  weight: number;
}

/**
 * Returnerer per-ordre fordeling (sum = 1.0) over kanaler/kampanjer.
 */
export function attributeOrder(
  order: AttributionOrderInput,
  model: AttributionModel,
): AttributionWeight[] {
  const lastChannel = normalizeUtmSourceToChannel(order.utmSource, order.utmMedium, order.referrer);
  const lastCampaign = order.utmCampaign ?? null;

  if (model === "last_touch" || !order.priorExposures || order.priorExposures.length === 0) {
    return [{ channel: lastChannel, campaign: lastCampaign, weight: 1 }];
  }

  // Bygg en samlet liste — inkluder last touch som dagens eksponering.
  const exposures = [
    ...order.priorExposures,
    { channel: lastChannel, daysAgo: 0, campaign: lastCampaign },
  ];

  if (model === "time_decay") {
    // Halv-liv 7 dager: weight = 0.5 ^ (daysAgo/7)
    const weights = exposures.map((e) => ({
      channel: e.channel,
      campaign: e.campaign ?? null,
      raw: Math.pow(0.5, e.daysAgo / 7),
    }));
    return normalizeAndCollapse(weights);
  }

  // position_based: 40/20/40 — first / middle / last
  if (exposures.length === 1) {
    return [{ channel: exposures[0].channel, campaign: exposures[0].campaign ?? null, weight: 1 }];
  }
  const sorted = [...exposures].sort((a, b) => b.daysAgo - a.daysAgo);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const middles = sorted.slice(1, -1);
  const weights = [
    { channel: first.channel, campaign: first.campaign ?? null, raw: 0.4 },
    { channel: last.channel, campaign: last.campaign ?? null, raw: 0.4 },
    ...middles.map((e) => ({
      channel: e.channel,
      campaign: e.campaign ?? null,
      raw: 0.2 / Math.max(1, middles.length),
    })),
  ];
  return normalizeAndCollapse(weights);
}

function normalizeAndCollapse(
  weights: Array<{ channel: AdPlatformKey; campaign: string | null; raw: number }>,
): AttributionWeight[] {
  const sum = weights.reduce((s, w) => s + w.raw, 0) || 1;
  const collapsed = new Map<string, AttributionWeight>();
  for (const w of weights) {
    const key = `${w.channel}::${w.campaign ?? ""}`;
    const cur = collapsed.get(key);
    const norm = w.raw / sum;
    if (cur) cur.weight += norm;
    else collapsed.set(key, { channel: w.channel, campaign: w.campaign, weight: norm });
  }
  return Array.from(collapsed.values());
}
