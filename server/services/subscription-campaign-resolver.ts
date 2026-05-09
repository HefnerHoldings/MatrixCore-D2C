// Resolver for subscription campaigns (task #194).
//
// Given a request context (slug / landing path / utm_campaign), find the
// best subscription campaign and return everything the landing page +
// checkout need to render the offer:
//   - the campaign row itself
//   - the underlying subscription plan
//   - the chosen starting phase (explicit on the campaign, or phase 1)
//   - display copy with sane plan-based fallbacks
//
// The same shape is consumed by the public landing pages (via
// `GET /api/subscription-offer`) and by `POST /api/order/create` so both
// sides see exactly the same offer.

import * as campaigns from "../storage/subscription-campaigns";
import * as subStorage from "../storage/subscriptions";
import {
  type SubscriptionCampaign,
  type SubscriptionPlan,
  type SubscriptionPlanPhase,
} from "@shared/schema";

export interface ResolvedOffer {
  campaign: SubscriptionCampaign;
  plan: SubscriptionPlan;
  startPhase: SubscriptionPlanPhase | null;
  displayPriceText: string;
  displayCycleText: string;
  termsText: string;
  ctaLabel: string;
  heroTitle: string | null;
  heroSubtitle: string | null;
}

export interface ResolveOfferRequest {
  slug?: string | null;
  landingPage?: string | null;
  utmCampaign?: string | null;
  // Task #1869 — Stabil identifikator (anonId / customerId / visitor-cookie)
  // brukes som seed for vektet A/B-valg når flere kampanjer deler samme
  // høyeste `priority`. Når null faller vi tilbake på Math.random.
  visitorKey?: string | null;
}

// Task #1869: Deterministisk hash → 0..1 brukes som seed for vektet
// A/B-valg. Bruker FNV-1a 32-bit varianten — rask, ingen avhengigheter,
// god nok spredning for trafikk-splitting.
export function hashToUnit(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Konverter til positivt 32-bit tall og normaliser til [0,1).
  return ((h >>> 0) / 0x1_0000_0000);
}

/** Vektet utvalg — `seed` skal være 0..1 (deterministisk per visitor). */
export function pickWeighted<T>(items: T[], weight: (item: T) => number, seed: number): T | null {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0];
  const weights = items.map((it) => Math.max(0, weight(it) | 0));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[0];
  const target = Math.min(1, Math.max(0, seed)) * total;
  let acc = 0;
  for (let i = 0; i < items.length; i++) {
    acc += weights[i];
    if (target < acc) return items[i];
  }
  return items[items.length - 1];
}

/**
 * Plukker beste kampanje fra en kandidat-liste etter `priority` DESC og
 * deretter vektet A/B på `weight`. `bucketKey` er en stabil streng som
 * binder splittet til selve nøkkelen (path/utm), slik at en bruker
 * kan se ulike varianter på ulike landinger uten at vi mister
 * deterministisk valg innenfor samme landing.
 */
export function pickByPriorityAndWeight(
  candidates: SubscriptionCampaign[],
  visitorKey: string | null,
  bucketKey: string,
): SubscriptionCampaign | null {
  if (candidates.length === 0) return null;
  const topPriority = candidates[0].priority;
  const tied = candidates.filter((c) => c.priority === topPriority);
  if (tied.length === 1) return tied[0];
  const seed = visitorKey ? hashToUnit(`${bucketKey}|${visitorKey}`) : Math.random();
  return pickWeighted(tied, (c) => c.weight, seed) ?? tied[0];
}

/** Format the cycle in Norwegian based on the plan's cadence. */
function defaultCycleText(plan: SubscriptionPlan): string {
  const v = plan.cycleFrequencyValue;
  switch (plan.cycleFrequencyUnit) {
    case "day": return v === 1 ? "hver dag" : `hver ${v}. dag`;
    case "week": return v === 1 ? "hver uke" : `hver ${v}. uke`;
    case "month": return v === 1 ? "hver måned" : `hver ${v}. måned`;
    case "year": return v === 1 ? "hvert år" : `hvert ${v}. år`;
    default: return v === 1 ? "hver måned" : `hver ${v}. måned`;
  }
}

// Prices are stored as whole-NOK integers across the codebase (e.g.
// `subscriptionPlans.basePrice = 179` means 179 kr). The pricing engine in
// `server/services/subscription-pricing.ts` and the historical
// `orders.orderValue` field both use this convention, so the resolver
// formats the same integer directly without unit conversion.
function formatNok(amountKr: number): string {
  if (Number.isInteger(amountKr)) return `${amountKr.toLocaleString("nb-NO")} kr`;
  return `${amountKr.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr`;
}

function priceFromPhase(phase: SubscriptionPlanPhase | null, plan: SubscriptionPlan): number {
  if (!phase) return plan.basePrice;
  switch (phase.priceMode) {
    case "fixed": return phase.value;
    case "percent_off": return Math.max(0, Math.round(plan.basePrice * (1 - phase.value / 100)));
    case "amount_off": return Math.max(0, plan.basePrice - phase.value);
    case "free": return 0;
    default: return plan.basePrice;
  }
}

/** Return true when the campaign is currently within its valid window. */
function isWithinWindow(campaign: SubscriptionCampaign, now: Date): boolean {
  if (campaign.validFrom && campaign.validFrom.getTime() > now.getTime()) return false;
  if (campaign.validUntil && campaign.validUntil.getTime() < now.getTime()) return false;
  return true;
}

/**
 * Resolve an offer using the strongest match available:
 *   1. explicit slug
 *   2. landing page (e.g. window.location.pathname)
 *   3. utm_campaign
 * Returns null when no active campaign matches — callers fall back to their
 * existing hardcoded copy.
 */
export async function resolveOfferForRequest(req: ResolveOfferRequest): Promise<ResolvedOffer | null> {
  const now = new Date();
  let campaign: SubscriptionCampaign | undefined;

  // Eksplisitt slug pinner alltid kampanje 1:1 (ingen A/B-split).
  if (req.slug) {
    campaign = await campaigns.getSubscriptionCampaignBySlug(req.slug);
  }
  // Path og utm støtter flere aktive kampanjer på samme nøkkel — i så fall
  // velger vi høyeste `priority` og A/B-splitter etter `weight`.
  if (!campaign && req.landingPage) {
    const matches = await campaigns.findActiveCampaignsByPath(req.landingPage);
    campaign = pickByPriorityAndWeight(matches, req.visitorKey ?? null, `path:${req.landingPage}`) ?? undefined;
  }
  if (!campaign && req.utmCampaign) {
    const matches = await campaigns.findActiveCampaignsByUtm(req.utmCampaign);
    campaign = pickByPriorityAndWeight(matches, req.visitorKey ?? null, `utm:${req.utmCampaign}`) ?? undefined;
  }

  if (!campaign) return null;
  if (campaign.status !== "active") return null;
  if (!isWithinWindow(campaign, now)) return null;

  const plan = await subStorage.getSubscriptionPlan(campaign.planId);
  if (!plan || plan.status !== "active") return null;

  const phases = await subStorage.listPlanPhases(plan.id);
  let startPhase: SubscriptionPlanPhase | null = null;
  if (campaign.startPhaseId) {
    startPhase = phases.find(p => p.id === campaign.startPhaseId) ?? null;
  } else if (phases.length > 0) {
    // Default to the lowest sequence (phase 1) when no explicit phase set.
    startPhase = phases.slice().sort((a, b) => a.sequence - b.sequence)[0];
  }

  const startPriceKr = priceFromPhase(startPhase, plan);
  const displayPriceText = campaign.displayPriceText && campaign.displayPriceText.trim()
    ? campaign.displayPriceText
    : formatNok(startPriceKr);
  const displayCycleText = campaign.displayCycleText && campaign.displayCycleText.trim()
    ? campaign.displayCycleText
    : defaultCycleText(plan);
  const termsText = campaign.termsText && campaign.termsText.trim()
    ? campaign.termsText
    : `Abonnement fornyes automatisk ${defaultCycleText(plan).toLowerCase()}. Du kan pause eller si opp når som helst fra Min side.`;
  const ctaLabel = campaign.ctaLabel && campaign.ctaLabel.trim() ? campaign.ctaLabel : "Bestill nå";

  return {
    campaign,
    plan,
    startPhase,
    displayPriceText,
    displayCycleText,
    termsText,
    ctaLabel,
    heroTitle: campaign.heroTitle ?? null,
    heroSubtitle: campaign.heroSubtitle ?? null,
  };
}

/** Same as `resolveOfferForRequest` but returns a JSON-safe summary. */
export function serializeOffer(offer: ResolvedOffer) {
  return {
    campaign: {
      id: offer.campaign.id,
      slug: offer.campaign.slug,
      name: offer.campaign.name,
      description: offer.campaign.description,
      status: offer.campaign.status,
      heroTitle: offer.campaign.heroTitle,
      heroSubtitle: offer.campaign.heroSubtitle,
      utmCampaign: offer.campaign.utmCampaign,
    },
    plan: {
      id: offer.plan.id,
      slug: offer.plan.slug,
      name: offer.plan.name,
      productName: offer.plan.productName,
      productSlug: offer.plan.productSlug,
      basePrice: offer.plan.basePrice,
      cycleFrequencyUnit: offer.plan.cycleFrequencyUnit,
      cycleFrequencyValue: offer.plan.cycleFrequencyValue,
      quantityPerDelivery: offer.plan.quantityPerDelivery,
    },
    startPhase: offer.startPhase
      ? {
          id: offer.startPhase.id,
          sequence: offer.startPhase.sequence,
          kind: offer.startPhase.kind,
          cycles: offer.startPhase.cycles,
          priceMode: offer.startPhase.priceMode,
          value: offer.startPhase.value,
          label: offer.startPhase.label,
        }
      : null,
    display: {
      heroTitle: offer.heroTitle,
      heroSubtitle: offer.heroSubtitle,
      priceText: offer.displayPriceText,
      cycleText: offer.displayCycleText,
      termsText: offer.termsText,
      ctaLabel: offer.ctaLabel,
    },
  };
}
