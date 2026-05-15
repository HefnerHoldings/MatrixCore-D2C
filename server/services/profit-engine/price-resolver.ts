// Task #2375 — Lønnsomhetsmotor Fase 4: Felles pris-resolver.
//
// `resolveUnifiedPrice` er den ENE inngangen for å spørre "hva koster
// dette produktet for denne kunden i denne kanalen?". Brukes av:
//   - manuell ordre / sales-offer (admin)
//   - B2B-quote / B2B-checkout
//   - abo-fornyelse (subscription scheduler)
//   - kampanje-publisering (validering før publisering)
//   - storefront (B2C / cross-org wholesale)
//
// Algoritme (i prioritert rekkefølge):
//   1. Kontrakts-pris (`contract_pricing_agreements`) hvis
//      businessAccountId er gitt og tier matcher qty.
//   2. Aktive `unified_price_list_assignments` ⋈ `unified_price_lists`
//      filtrert på (currency, channel, effectiveFrom/To, tenantId/orgId/
//      brandId-scope, fulfillmentMethod, cycleIndex). Sortert på
//      (assignment.priority ASC, list.priority ASC).
//   3. For hver eligible liste: beste linje (variant-eksakt > generisk,
//      høyeste matchende minQuantity). Hvis ingen linje matcher, bruk
//      listens `default_discount_pct` på `productBasePriceOre`.
//   4. Hvis fortsatt ingenting: returnér null (kaller faller tilbake på
//      produktets basis-pris).
//
// Pricing-rules-evaluering (Task #2374) hektes på resultatet så UI kan
// gate publisering / lagring.
//
// Pris-felter er ØRE.

import { and, eq, or, inArray, type SQL } from "drizzle-orm";
import { db } from "../../db";
import {
  unifiedPriceLists,
  unifiedPriceListItems,
  unifiedPriceListAssignments,
  contractPricingAgreements,
  type ContractTier,
  type UnifiedPriceList,
  type UnifiedPriceListItem,
  type ProfitChannel,
  type FulfillmentMethod,
} from "@shared/schema";
import { evaluatePricingRules, summarizePricingRules } from "./index";

export type UnifiedResolveSource =
  | "contract"
  | "unified_list_item"
  | "unified_list_default_discount"
  | "no_match";

export interface UnifiedResolvedPrice {
  priceOre: number;
  currency: string;
  source: UnifiedResolveSource;
  priceListId?: string;
  contractId?: string;
  itemId?: string;
  minQuantity?: number;
  defaultDiscountPct?: number;
  pricingRules?: {
    mustBlock: boolean;
    hasWarn: boolean;
    blockReasons: string[];
    warnReasons: string[];
  };
}

export interface UnifiedResolveInput {
  tenantId: string;
  organizationId?: string | null;
  brandId?: string | null;
  productId: string;
  variantId?: string | null;
  productSlug?: string | null;
  sku?: string | null;
  quantity: number;
  currency?: string;
  // Bruker samme enum som ProfitEngine for å unngå tapt mapping ved
  // pricing-rules-evaluering. wholesale_cross_org bevares end-to-end.
  channel: Exclude<ProfitChannel, "all">;
  // Bruker canonical FulfillmentMethod-enum (own_warehouse, threepl,
  // dropship_production, dropship_supplier, cross_dock, all). Defaulter
  // til "all" når kalleren ikke vet.
  fulfillmentMethod?: FulfillmentMethod;
  cycleIndex?: number;
  customerId?: string | null;
  businessAccountId?: string | null;
  orgNumber?: string | null;
  segmentKeys?: string[];
  // Brukes som basis for `default_discount_pct`-fallback.
  productBasePriceOre?: number | null;
  // Skip pricing-rules evaluering (callers som allerede gjør det selv).
  skipPricingRules?: boolean;
}

function pickContractTier(tiers: ContractTier[], qty: number): ContractTier | null {
  const eligible = tiers.filter((t) => t.minVolume <= qty).sort((a, b) => b.minVolume - a.minVolume);
  return eligible[0] ?? null;
}

function isWithinCycle(item: UnifiedPriceListItem, cycleIndex: number | undefined): boolean {
  const cycle = cycleIndex ?? null;
  if (item.cycleIndexMin != null && (cycle == null || cycle < item.cycleIndexMin)) return false;
  if (item.cycleIndexMax != null && (cycle == null || cycle > item.cycleIndexMax)) return false;
  return true;
}

function isItemActive(item: UnifiedPriceListItem, now: Date): boolean {
  if (item.effectiveFrom && item.effectiveFrom > now) return false;
  if (item.effectiveTo && item.effectiveTo < now) return false;
  return true;
}

function isListEligible(
  list: UnifiedPriceList,
  input: UnifiedResolveInput,
  currency: string,
  now: Date,
): boolean {
  if (!list.active) return false;
  if (list.currency.toUpperCase() !== currency) return false;
  if (list.tenantId && list.tenantId !== input.tenantId) return false;
  // Org-scope (FAIL-CLOSED): hvis listen er org-scopet, MÅ kallet ha
  // organizationId satt og det MÅ matche eksakt. Ellers ville en
  // org-scopet liste utilsiktet kunne brukes på tvers av organisasjoner
  // når kalleren glemte å sette scope-feltet.
  if (list.organizationId) {
    if (!input.organizationId || list.organizationId !== input.organizationId) return false;
  }
  // Brand-scope (FAIL-CLOSED): samme prinsipp som org-scope.
  if (list.brandId) {
    if (!input.brandId || list.brandId !== input.brandId) return false;
  }
  // Channel: 'all' matcher alt, ellers eksakt.
  if (list.channel !== "all" && list.channel !== input.channel) return false;
  if (list.effectiveFrom && list.effectiveFrom > now) return false;
  if (list.effectiveTo && list.effectiveTo < now) return false;
  return true;
}

function matchesProduct(item: UnifiedPriceListItem, input: UnifiedResolveInput): boolean {
  if (item.productId && item.productId === input.productId) return true;
  if (input.sku && item.sku && item.sku === input.sku) return true;
  if (input.productSlug && item.productSlug && item.productSlug === input.productSlug) return true;
  return false;
}

function matchesVariant(item: UnifiedPriceListItem, variantId: string | null | undefined): boolean {
  if (variantId) return !item.variantId || item.variantId === variantId;
  return !item.variantId;
}

function matchesFulfillment(item: UnifiedPriceListItem, fulfillment: FulfillmentMethod | undefined): boolean {
  if (item.fulfillmentMethod === "all") return true;
  if (!fulfillment || fulfillment === "all") return false;
  return item.fulfillmentMethod === fulfillment;
}

// Spesifisitets-score for utvelgelse mellom flere kandidat-linjer som
// alle matcher input. Høyere = mer spesifikk. Brukt FØR minQuantity-
// tiebreak slik at en linje med eksakt fulfillment/cycle/variant alltid
// vinner over en mer generisk linje uavhengig av DB-rekkefølge.
function specificityScore(item: UnifiedPriceListItem, input: UnifiedResolveInput): number {
  let score = 0;
  // Variant: eksakt match veier mest.
  if (input.variantId && item.variantId === input.variantId) score += 1000;
  // Fulfillment: eksakt match (ikke 'all').
  if (input.fulfillmentMethod && input.fulfillmentMethod !== "all"
      && item.fulfillmentMethod === input.fulfillmentMethod) score += 100;
  // Cycle: en linje med eksplisitt cycle-vindu er mer spesifikk enn en
  // som ikke filtrerer på cycle i det hele tatt.
  if (item.cycleIndexMin != null || item.cycleIndexMax != null) score += 10;
  return score;
}

async function attachRules(
  resolved: UnifiedResolvedPrice,
  input: UnifiedResolveInput,
): Promise<UnifiedResolvedPrice> {
  if (input.skipPricingRules) return resolved;
  try {
    // Channel + fulfillment sendes gjennom uendret — begge enums er
    // canonical (PROFIT_CHANNELS / FULFILLMENT_METHODS), så channel-
    // og dimensjons-spesifikke pricing-rules treffer korrekt. Tidligere
    // remapping av "wholesale_cross_org" → "b2b" og "threepl" →"3pl"
    // ble fjernet (Task #2375 fix).
    const evaluations = await evaluatePricingRules(
      input.productId,
      {
        channel: input.channel,
        fulfillmentMethod: input.fulfillmentMethod ?? "all",
        cycleIndex: input.cycleIndex,
      },
      resolved.priceOre,
    );
    return { ...resolved, pricingRules: summarizePricingRules(evaluations) };
  } catch {
    return resolved;
  }
}

export async function resolveUnifiedPrice(input: UnifiedResolveInput): Promise<UnifiedResolvedPrice | null> {
  const currency = (input.currency ?? "NOK").toUpperCase();
  const now = new Date();

  // 1. Kontrakts-pris vinner alltid (B2B-bruk).
  if (input.businessAccountId) {
    const contracts = await db
      .select()
      .from(contractPricingAgreements)
      .where(and(
        eq(contractPricingAgreements.tenantId, input.tenantId),
        eq(contractPricingAgreements.businessAccountId, input.businessAccountId),
        eq(contractPricingAgreements.productId, input.productId),
        eq(contractPricingAgreements.status, "active"),
      ));
    for (const c of contracts) {
      if (input.variantId) {
        if (c.variantId && c.variantId !== input.variantId) continue;
      } else if (c.variantId) continue;
      if (c.validFrom && c.validFrom > now) continue;
      if (c.validTo && c.validTo < now) continue;
      const tier = pickContractTier((c.tiers as ContractTier[]) ?? [], input.quantity);
      if (tier) {
        return await attachRules({
          priceOre: tier.priceOre,
          currency,
          source: "contract",
          contractId: c.id,
          minQuantity: tier.minVolume,
        }, input);
      }
    }
  }

  // 2. Hent assignments som kan matche input.
  const orClauses: SQL[] = [];
  if (input.customerId) orClauses.push(eq(unifiedPriceListAssignments.customerId, input.customerId));
  if (input.businessAccountId) orClauses.push(eq(unifiedPriceListAssignments.businessAccountId, input.businessAccountId));
  if (input.orgNumber) orClauses.push(eq(unifiedPriceListAssignments.orgNumber, input.orgNumber));
  if (input.segmentKeys && input.segmentKeys.length > 0) {
    orClauses.push(inArray(unifiedPriceListAssignments.segmentKey, input.segmentKeys));
  }
  if (orClauses.length === 0) return null;

  const whereOr = or(...orClauses);
  if (!whereOr) return null;
  const rows = await db
    .select({
      assignment: unifiedPriceListAssignments,
      list: unifiedPriceLists,
    })
    .from(unifiedPriceListAssignments)
    .innerJoin(unifiedPriceLists, eq(unifiedPriceLists.id, unifiedPriceListAssignments.priceListId))
    .where(whereOr);

  const eligible = rows.filter(({ assignment, list }) => {
    if (!isListEligible(list, input, currency, now)) return false;
    if (assignment.effectiveFrom && assignment.effectiveFrom > now) return false;
    if (assignment.effectiveTo && assignment.effectiveTo < now) return false;
    return true;
  }).sort((a, b) => {
    if (a.assignment.priority !== b.assignment.priority) return a.assignment.priority - b.assignment.priority;
    return a.list.priority - b.list.priority;
  });

  if (eligible.length === 0) return null;

  const listIds = Array.from(new Set(eligible.map((e) => e.list.id)));
  const items = await db
    .select()
    .from(unifiedPriceListItems)
    .where(inArray(unifiedPriceListItems.priceListId, listIds));

  for (const { list } of eligible) {
    const candidates = items
      .filter((i) => i.priceListId === list.id)
      .filter((i) => matchesProduct(i, input))
      .filter((i) => matchesVariant(i, input.variantId))
      .filter((i) => matchesFulfillment(i, input.fulfillmentMethod))
      .filter((i) => isWithinCycle(i, input.cycleIndex))
      .filter((i) => isItemActive(i, now))
      .filter((i) => i.minQuantity <= input.quantity)
      .sort((x, y) => {
        // Dimensjon-spesifisitet (variant > fulfillment-eksakt > cycle-
        // eksplisitt > generisk) vinner alltid over qty-tiebreak.
        const sx = specificityScore(x, input);
        const sy = specificityScore(y, input);
        if (sx !== sy) return sy - sx;
        // Innenfor samme spesifisitet: høyeste matchende minQuantity
        // (volum-trapp).
        return y.minQuantity - x.minQuantity;
      });
    const best = candidates[0];
    if (best) {
      return await attachRules({
        priceOre: best.priceOre,
        currency,
        source: "unified_list_item",
        priceListId: list.id,
        itemId: best.id,
        minQuantity: best.minQuantity,
      }, input);
    }
    // Default-rabatt-fallback: listen matchet, men ingen eksplisitt linje.
    if (list.defaultDiscountPct > 0 && input.productBasePriceOre && input.productBasePriceOre > 0) {
      const discounted = Math.round(input.productBasePriceOre * (1 - list.defaultDiscountPct / 100));
      return await attachRules({
        priceOre: Math.max(0, discounted),
        currency,
        source: "unified_list_default_discount",
        priceListId: list.id,
        defaultDiscountPct: list.defaultDiscountPct,
      }, input);
    }
  }

  return null;
}

// Eksportert helper for callers som vil sjekke om feature-flag er på uten
// å duplisere env-lesing. Default OFF — må eksplisitt skrus på pr. miljø.
export function isUnifiedPricingEnabled(): boolean {
  const v = process.env.UNIFIED_PRICING_ENABLED;
  return v === "1" || v === "true" || v === "TRUE";
}
