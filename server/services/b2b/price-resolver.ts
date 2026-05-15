// Task #2412 — Pris-resolver pr (kunde, produkt, qty, valuta).
//
// Tidligere holdt denne fila en parallell legacy-implementasjon over
// `b2b_price_lists` med en feature-flag (`UNIFIED_PRICING_ENABLED`) som
// rutet til unified-resolveren. Etter at de gamle pris-tabellene er
// fjernet (Task #2412) er denne fila bare en tynn shim som alltid
// kaller `resolveUnifiedPrice` og normaliserer resultatet til den
// gamle `ResolvedPrice`-formen som admin-/B2B-routes forventer.

import { resolveUnifiedPrice } from "../profit-engine/price-resolver";

export interface ResolvedPrice {
  priceOre: number;
  currency: string;
  source: "contract" | "price_list" | "list_price";
  priceListId?: string;
  contractId?: string;
  minQuantity?: number;
  // Task #2374 — Fase 3: pricing-rules-evaluering på resolvert pris.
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

export async function resolvePrice(input: ResolvePriceInput): Promise<ResolvedPrice | null> {
  const currency = (input.currency ?? "NOK").toUpperCase();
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
  if (!u) return null;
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
