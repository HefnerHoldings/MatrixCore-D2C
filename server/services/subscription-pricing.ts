// Pricing engine for the subscription engine v1.
// Pure / testable in isolation — no DB calls.

import type { LoyaltyTier, SubscriptionPlanPhase } from "@shared/schema";
import { combinePromotionsByPriority, LEGACY_OPEN_STACK } from "./promotion-stack-policy";

export type PriceMode = "free" | "percent_off" | "amount_off" | "fixed_price";
export type DiscountMode = "percent_off" | "amount_off";
export type ThresholdKind = "renewals" | "days_active";

export interface PricingSubscription {
  startDate: Date | string | null;
  currentCycleNumber: number | null;
  totalRenewals: number | null;
  nextPriceOverride?: number | null;
  /** Task #194 — campaign-chosen starting phase id. Optional. */
  startPhaseId?: string | null;
    /**
     * Task #M-4 — pause-justert lojalitets-streak (dager). Scheduler beregner
     * dette ved hver fornyelse: dager siden startDate minus alle pause-vinduer
     * som er KORTERE/LIKE template.maxPauseDaysForLoyalty (default 180). Lange
     * pauser regnes som streak-brudd og resetter telleren til 0 fra resume-
     * tidspunktet. Naar feltet er satt, bruker pickActiveTier dette istedenfor
     * raw (now - startDate).
     */
    pauseAdjustedDaysActive?: number | null;
  }

export interface PricingPlanPhase {
  sequence: number;
  kind: string; // welcome | steady
  cycles: number | null;
  priceMode: string;
  value: number;
  label?: string | null;
  /** Optional id used when the subscription has a startPhaseId override. */
  id?: string;
}

export interface PricingLoyaltyTier {
  sequence: number;
  name?: string | null;
  thresholdKind: string;
  threshold: number;
  discountMode: string;
  value: number;
}

export interface DiscountLine {
  // Task #M-5 — added "multi_sub" for kryss-abo-rabatt
  // Task #1965 — added "code"/"auto" for promotion-paraply
  kind: "phase" | "loyalty" | "override" | "multi_sub" | "code" | "auto";
  label: string;
  amountOre?: number;
  pct?: number;
  /** Task #1965 — opaque id (discount_codes.id) for audit/traceability. */
  promotionId?: string;
}

// Task #1965 — Inn-data for ekstra promotions som skal stables på toppen
// av phase/loyalty/multi_sub. Caller (scheduler) henter dem via
// /auto-applicable og sender dem inn her — `computeRenewalPrice` velger
// stack-vinnerne deterministisk via `combinePromotionsByPriority`.
export interface AdditionalPromotion {
  id: string;
  kind: "code" | "auto";
  priority: number;
  stackWith: import("@shared/schema").PromotionStackKind[];
  discountType: "percentage" | "fixed_amount" | "free_shipping";
  /** Verdi i % (0..100) for percentage, ellers ØRE for fixed_amount. */
  discountValue: number;
  label?: string | null;
}

export interface PriceComputation {
  // Task #1866 — alle pris-felter er ØRE. Heltall fra DB-en (`base_price_ore`,
  // `subscription_plan_phases.value` der modus er `fixed`/`amount_off`).
  unitPrice: number;
  basePriceOre: number;
  appliedPhase: PricingPlanPhase | null;
  appliedTier: PricingLoyaltyTier | null;
  discountBreakdown: DiscountLine[];
}

// Pick the active phase based on which cycle we are about to renew. Phases
// are consumed in `sequence` order; the first phase covers cycles 1..cycles,
// the second covers the next chunk, etc. A phase with cycles=null is the
// catch-all (steady state) and matches every cycle past the welcome run.
//
// Task #194: when `startPhaseId` is provided, we drop every phase with a
// lower sequence than the chosen start phase and re-walk from there. That
// lets a campaign sell straight into a discounted/steady phase without
// dragging the plan's default welcome phase along.
export function pickActivePhase(
  phases: PricingPlanPhase[],
  cycleNumber: number,
  options?: { startPhaseId?: string | null; phaseIdLookup?: (phase: PricingPlanPhase) => string | undefined },
): PricingPlanPhase | null {
  if (phases.length === 0) return null;
  let sorted = [...phases].sort((a, b) => a.sequence - b.sequence);
  if (options?.startPhaseId && options.phaseIdLookup) {
    const startId = options.startPhaseId;
    const idx = sorted.findIndex(p => options.phaseIdLookup!(p) === startId);
    if (idx > 0) sorted = sorted.slice(idx);
  }
  let consumed = 0;
  for (const phase of sorted) {
    if (phase.cycles == null) return phase; // steady state catches everything from here on
    const next = consumed + phase.cycles;
    if (cycleNumber <= next) return phase;
    consumed = next;
  }
  // No catch-all phase defined — fall back to last welcome-style phase.
  return sorted[sorted.length - 1] ?? null;
}

// Pick the highest-threshold tier whose threshold has been reached.
export function pickActiveTier(tiers: PricingLoyaltyTier[], subscription: PricingSubscription, now: Date = new Date()): PricingLoyaltyTier | null {
  if (tiers.length === 0) return null;
  const totalRenewals = subscription.totalRenewals || 0;
  const startDate = subscription.startDate ? new Date(subscription.startDate) : null;
  // Task #M-4 — bruk pause-justert streak naar scheduler har beregnet det.
    const daysActive = subscription.pauseAdjustedDaysActive != null
      ? subscription.pauseAdjustedDaysActive
      : (startDate ? Math.floor((now.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) : 0);
  let best: PricingLoyaltyTier | null = null;
  for (const tier of tiers) {
    const reached = tier.thresholdKind === "days_active" ? daysActive >= tier.threshold : totalRenewals >= tier.threshold;
    if (reached) {
      if (!best || tier.threshold > best.threshold) best = tier;
    }
  }
  return best;
}

function applyPhasePrice(basePriceOre: number, phase: PricingPlanPhase | null): { unitPrice: number; line: DiscountLine | null } {
  if (!phase) return { unitPrice: basePriceOre, line: null };
  switch (phase.priceMode) {
    case "free":
      return { unitPrice: 0, line: { kind: "phase", label: phase.label || `${phase.kind} (gratis)`, pct: 100 } };
    case "percent_off": {
      const off = Math.round((basePriceOre * phase.value) / 100);
      const unit = Math.max(0, basePriceOre - off);
      return { unitPrice: unit, line: { kind: "phase", label: phase.label || `${phase.kind} (${phase.value}% rabatt)`, amountOre: off, pct: phase.value } };
    }
    case "amount_off": {
      const unit = Math.max(0, basePriceOre - phase.value);
      return { unitPrice: unit, line: { kind: "phase", label: phase.label || `${phase.kind} (-${phase.value} øre)`, amountOre: phase.value } };
    }
    case "fixed":
    case "fixed_price": {
      const unit = Math.max(0, phase.value);
      const diff = basePriceOre - unit;
      return { unitPrice: unit, line: { kind: "phase", label: phase.label || `${phase.kind} (fast pris ${phase.value} øre)`, amountOre: diff > 0 ? diff : 0 } };
    }
    default:
      return { unitPrice: basePriceOre, line: null };
  }
}

function applyLoyalty(unit: number, tier: PricingLoyaltyTier | null): { unitPrice: number; line: DiscountLine | null } {
  if (!tier) return { unitPrice: unit, line: null };
  if (tier.discountMode === "percent_off") {
    const off = Math.round((unit * tier.value) / 100);
    const next = Math.max(0, unit - off);
    return { unitPrice: next, line: { kind: "loyalty", label: tier.name || `Lojalitet (${tier.value}% rabatt)`, amountOre: off, pct: tier.value } };
  }
  if (tier.discountMode === "amount_off") {
    const next = Math.max(0, unit - tier.value);
    return { unitPrice: next, line: { kind: "loyalty", label: tier.name || `Lojalitet (-${tier.value} kr)`, amountOre: tier.value } };
  }
  return { unitPrice: unit, line: null };
}


  export interface MultiSubDiscount {
    /** Task #M-5 — discountMode: "percent_off" => prosent (0..100); "amount_off" => oere. */
    discountMode: "percent_off" | "amount_off";
    value: number;
    label?: string | null;
    matchedSubsCount?: number;
  }

  export interface ComputeRenewalPriceArgs {
  // Task #1866 — alle pris-argumenter er ØRE.
  basePriceOre: number;
  phases: PricingPlanPhase[];
  loyaltyTiers: PricingLoyaltyTier[];
  subscription: PricingSubscription;
  cycleNumber: number;
  now?: Date;
  // Task #M-5 — kryss-abo-rabatt (kunde har 2+ aktive abo paa samme front).
  multiSubDiscount?: MultiSubDiscount | null;
  // Task #1965 — Promotion-paraply: ekstra auto-/code-promotions som
  // caller har resolved via /auto-applicable. Stack-policy filtrerer
  // og sorterer dem deterministisk før de legges på.
  additionalPromotions?: AdditionalPromotion[];
}

export function computeRenewalPrice(args: ComputeRenewalPriceArgs): PriceComputation {
  const { basePriceOre, phases, loyaltyTiers, subscription, cycleNumber, now } = args;
  const breakdown: DiscountLine[] = [];

  // Override wins over everything else; one-shot.
  if (subscription.nextPriceOverride != null) {
    return {
      unitPrice: Math.max(0, subscription.nextPriceOverride),
      basePriceOre,
      appliedPhase: null,
      appliedTier: null,
      discountBreakdown: [{
        kind: "override",
        label: `Overstyrt pris (${subscription.nextPriceOverride} øre)`,
        amountOre: Math.max(0, basePriceOre - subscription.nextPriceOverride),
      }],
    };
  }

  // Task #194: when the subscription was opened via a campaign with an
  // explicit start phase, every cycle (including the first) must walk phases
  // from that point — otherwise the campaign's promised pricing collapses
  // back to the plan's default phase 1 on the first renewal.
  const phase = pickActivePhase(phases, cycleNumber, {
    startPhaseId: subscription.startPhaseId ?? null,
    phaseIdLookup: (p) => p.id,
  });
  const phased = applyPhasePrice(basePriceOre, phase);
  if (phased.line) breakdown.push(phased.line);

  const tier = pickActiveTier(loyaltyTiers, subscription, now);
  const loyal = applyLoyalty(phased.unitPrice, tier);
  if (loyal.line) breakdown.push(loyal.line);

  
    // Task #M-5 — multi-abo-rabatt stacker ETTER lojalitet.
    let unitAfterMultiSub = loyal.unitPrice;
    if (args.multiSubDiscount) {
      const m = args.multiSubDiscount;
      if (m.discountMode === "percent_off") {
        const off = Math.round((unitAfterMultiSub * m.value) / 100);
        unitAfterMultiSub = Math.max(0, unitAfterMultiSub - off);
        breakdown.push({
          kind: "multi_sub",
          label: m.label || `Kryss-abo-rabatt (${m.value}% ved ${m.matchedSubsCount ?? "≥2"} abo)`,
          amountOre: off,
          pct: m.value,
        });
      } else if (m.discountMode === "amount_off") {
        const off = Math.min(m.value, unitAfterMultiSub);
        unitAfterMultiSub = Math.max(0, unitAfterMultiSub - m.value);
        breakdown.push({
          kind: "multi_sub",
          label: m.label || `Kryss-abo-rabatt (-${m.value} oere ved ${m.matchedSubsCount ?? "≥2"} abo)`,
          amountOre: off,
        });
      }
    }

  // Task #1965 — Promotion-paraply: legg på ekstra auto-/code-promotions
  // etter stack-policy. Eksisterende kinds (phase/loyalty/multi_sub)
  // representeres med åpen stackWith så vi bevarer dagens oppførsel
  // (de stabler fritt med hverandre); de innkommende promotions må
  // selv erklære stackWith som inkluderer kinds-i-breakdown for å bli
  // valgt.
  let unitAfterPromotions = unitAfterMultiSub;
  if (args.additionalPromotions && args.additionalPromotions.length > 0) {
    const presentKinds = breakdown
      .map((b) => (b.kind === "override" ? null : b.kind))
      .filter((k): k is "phase" | "loyalty" | "multi_sub" => k !== null);
    const baseRefs = presentKinds.map((k, i) => ({
      kind: k,
      priority: 1000 + i,
      stackWith: LEGACY_OPEN_STACK,
      id: `__base_${k}_${i}`,
    }));
    const incomingRefs = args.additionalPromotions.map((p) => ({
      kind: p.kind,
      priority: p.priority,
      stackWith: p.stackWith,
      id: p.id,
    }));
    const winners = combinePromotionsByPriority([...baseRefs, ...incomingRefs]);
    const winnerIds = new Set(winners.map((w) => w.id));
    for (const promo of args.additionalPromotions) {
      if (!winnerIds.has(promo.id)) continue;
      if (promo.discountType === "percentage") {
        const off = Math.round((unitAfterPromotions * promo.discountValue) / 100);
        unitAfterPromotions = Math.max(0, unitAfterPromotions - off);
        breakdown.push({
          kind: promo.kind,
          label: promo.label || `Promotion (-${promo.discountValue}%)`,
          amountOre: off,
          pct: promo.discountValue,
          promotionId: promo.id,
        });
      } else if (promo.discountType === "fixed_amount") {
        const off = Math.min(promo.discountValue, unitAfterPromotions);
        unitAfterPromotions = Math.max(0, unitAfterPromotions - promo.discountValue);
        breakdown.push({
          kind: promo.kind,
          label: promo.label || `Promotion (-${Math.floor(promo.discountValue / 100)} kr)`,
          amountOre: off,
          promotionId: promo.id,
        });
      }
    }
  }

  return {
    unitPrice: unitAfterPromotions,
    basePriceOre,
    appliedPhase: phase,
    appliedTier: tier,
    discountBreakdown: breakdown,
  };
}
