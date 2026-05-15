// Task #2297 — Pris-resolver pr (kunde, produkt, qty, valuta).
//
// Algoritme:
//   1. Hent alle assignments som matcher (customerId, businessAccountId,
//      eller segment).
//   2. Filtrer pris-listene på currency + valid_from/valid_to + isActive.
//   3. Sorter på (assignment.priority ASC, priceList.priority ASC).
//   4. For hver liste, finn beste linje for produktet hvor minQuantity <= qty.
//      Velg HØYESTE matchende minQuantity (volum-trapp).
//   5. Velg første treff (overstyr i prioritets-rekkefølge).
//   6. Hvis ingenting funnet: returnér null (kaller faller tilbake på
//      produktets list-pris).
//
// Kontrakts-priser (contract_pricing_agreements) overstyrer pris-lister
// for spesifikt (account, produkt) og evalueres FØRST.

import { and, eq, or, isNull, desc, gte, lte, inArray } from "drizzle-orm";
import { db } from "../../db";
import {
  b2bPriceLists,
  b2bPriceListItems,
  customerPriceListAssignments,
  contractPricingAgreements,
  type ContractTier,
} from "@shared/schema";

export interface ResolvedPrice {
  priceOre: number;
  currency: string;
  source: "contract" | "price_list" | "list_price";
  priceListId?: string;
  contractId?: string;
  minQuantity?: number;
  // Task #2374 — Fase 3: pricing-rules-evaluering på resolvert pris.
  // `mustBlock=true` ⇒ pris bryter en `severity=block`-regel og bør ikke
  // brukes (UI viser rød ramme + krever override). `warn` populeres av
  // `severity=warn`-regler.
  pricingRules?: {
    mustBlock: boolean;
    hasWarn: boolean;
    blockReasons: string[];
    warnReasons: string[];
  };
}

export interface ResolvePriceInput {
  tenantId: string;
  productId: string;
  variantId?: string | null;
  quantity: number;
  currency?: string;
  customerId?: string | null;
  businessAccountId?: string | null;
  segmentKeys?: string[];
}

function pickContractTier(tiers: ContractTier[], quantity: number): ContractTier | null {
  const eligible = tiers
    .filter((t) => t.minVolume <= quantity)
    .sort((a, b) => b.minVolume - a.minVolume);
  return eligible[0] ?? null;
}

export async function resolvePrice(input: ResolvePriceInput): Promise<ResolvedPrice | null> {
  const currency = (input.currency ?? "NOK").toUpperCase();
  const now = new Date();

  // Task #2375 — Fase 4: konsulter unified-resolveren først bak feature-flag.
  // Default OFF i alle miljøer; sett UNIFIED_PRICING_ENABLED=1 for å skifte
  // primær-flyten over. Faller tilbake til legacy-flyten under hvis unified
  // returnerer null eller kaster.
  if (process.env.UNIFIED_PRICING_ENABLED === "1" || process.env.UNIFIED_PRICING_ENABLED === "true") {
    try {
      const { resolveUnifiedPrice } = await import("../profit-engine/price-resolver");
      const u = await resolveUnifiedPrice({
        tenantId: input.tenantId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        quantity: input.quantity,
        currency,
        channel: "b2b",
        customerId: input.customerId ?? null,
        businessAccountId: input.businessAccountId ?? null,
        segmentKeys: input.segmentKeys,
      });
      if (u) {
        return {
          priceOre: u.priceOre,
          currency: u.currency,
          source: u.source === "contract" ? "contract" : "price_list",
          priceListId: u.priceListId,
          contractId: u.contractId,
          minQuantity: u.minQuantity,
          pricingRules: u.pricingRules,
        };
      }
    } catch (err) {
      // Logg via console — ikke import logger her (sirkulære risikoer).
      // Faller naturlig tilbake til legacy-flyten under.
      console.warn("[unified-pricing] resolveUnifiedPrice failed, falling back to legacy:", err);
    }
  }

  // 1. Kontrakts-pris vinner alltid (hvis aktiv + matcher qty-trapp).
  //    Tenant-filter sikrer at IDer fra annen tenant ikke kan brukes til
  //    å lekke priser på tvers (kalleren oppgir businessAccountId; vi
  //    binder eksplisitt til kallerens tenant).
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
      // Variant-binding må være eksplisitt: når input ikke spesifiserer
      // variant, matcher kun "generiske" kontrakter (variantId IS NULL).
      // Ellers ville en variant-spesifikk avtale tilfeldigvis bli valgt
      // for et generisk produkt-oppslag.
      if (input.variantId) {
        if (c.variantId && c.variantId !== input.variantId) continue;
      } else {
        if (c.variantId) continue;
      }
      if (c.validFrom && c.validFrom > now) continue;
      if (c.validTo && c.validTo < now) continue;
      const tier = pickContractTier((c.tiers as ContractTier[]) ?? [], input.quantity);
      if (tier) {
        return await attachPricingRules({
          priceOre: tier.priceOre,
          currency,
          source: "contract",
          contractId: c.id,
          minQuantity: tier.minVolume,
        }, input.productId);
      }
    }
  }

  // 2. Hent matchende assignments (kunde + bedrift + segment).
  const orClauses = [];
  if (input.customerId) orClauses.push(eq(customerPriceListAssignments.customerId, input.customerId));
  if (input.businessAccountId) orClauses.push(eq(customerPriceListAssignments.businessAccountId, input.businessAccountId));
  if (input.segmentKeys && input.segmentKeys.length > 0) {
    orClauses.push(inArray(customerPriceListAssignments.segmentKey, input.segmentKeys));
  }
  if (orClauses.length === 0) return null;

  const assignments = await db
    .select({
      priceListId: customerPriceListAssignments.priceListId,
      assignmentPriority: customerPriceListAssignments.priority,
      listPriority: b2bPriceLists.priority,
      currency: b2bPriceLists.currency,
      validFrom: b2bPriceLists.validFrom,
      validTo: b2bPriceLists.validTo,
      isActive: b2bPriceLists.isActive,
      tenantId: b2bPriceLists.tenantId,
    })
    .from(customerPriceListAssignments)
    .innerJoin(b2bPriceLists, eq(b2bPriceLists.id, customerPriceListAssignments.priceListId))
    .where(or(...orClauses));

  const eligible = assignments.filter((a) => {
    if (a.tenantId !== input.tenantId) return false;
    if (!a.isActive) return false;
    if (a.currency.toUpperCase() !== currency) return false;
    if (a.validFrom && a.validFrom > now) return false;
    if (a.validTo && a.validTo < now) return false;
    return true;
  }).sort((a, b) => (a.assignmentPriority - b.assignmentPriority) || (a.listPriority - b.listPriority));

  if (eligible.length === 0) return null;

  const listIds = Array.from(new Set(eligible.map((e) => e.priceListId)));
  const items = await db
    .select()
    .from(b2bPriceListItems)
    .where(and(
      inArray(b2bPriceListItems.priceListId, listIds),
      eq(b2bPriceListItems.productId, input.productId),
    ));

  for (const a of eligible) {
    const candidates = items
      .filter((i) => i.priceListId === a.priceListId)
      // Variant-matching: når kallet ikke har variant, kun generiske
      // linjer (variantId IS NULL) er kandidater. Med variant er både
      // eksakt match og generisk fallback gyldig.
      .filter((i) => input.variantId ? (!i.variantId || i.variantId === input.variantId) : !i.variantId)
      .filter((i) => i.minQuantity <= input.quantity)
      // Eksakt variant-match foran generisk fallback, deretter høyeste
      // minQuantity (volum-trapp).
      .sort((x, y) => {
        const xExact = input.variantId && x.variantId === input.variantId ? 1 : 0;
        const yExact = input.variantId && y.variantId === input.variantId ? 1 : 0;
        if (xExact !== yExact) return yExact - xExact;
        return y.minQuantity - x.minQuantity;
      });
    const best = candidates[0];
    if (best) {
      const resolved: ResolvedPrice = {
        priceOre: best.priceOre,
        currency,
        source: "price_list",
        priceListId: a.priceListId,
        minQuantity: best.minQuantity,
      };
      return await attachPricingRules(resolved, input.productId);
    }
  }
  return null;
}

// Task #2374 — Hekt pricing-rules-evaluering på en resolvert pris så
// admin-UI kan vise rød/gul ramme i tilbud-bygger uten å måtte gjøre
// ekstra API-kall. Importeres dynamisk for å unngå sirkulære imports.
async function attachPricingRules(resolved: ResolvedPrice, productId: string): Promise<ResolvedPrice> {
  try {
    const mod = await import("../profit-engine");
    const evaluations = await mod.evaluatePricingRules(productId, { channel: "b2b", fulfillmentMethod: "all" }, resolved.priceOre);
    const summary = mod.summarizePricingRules(evaluations);
    return { ...resolved, pricingRules: summary };
  } catch {
    return resolved;
  }
}
