// Task #225 — checkout-policy-resolver.
//
// Bestemmer hvilken checkout-type, hvilke betalingsmetoder, valuta, MVA
// og forfallsdager som gjelder for en gitt (productId, marketCode, frontId)-
// kombinasjon. Mest spesifikk vinner.
//
//   product_checkout_overrides[productId, marketCode]
//     → product_checkout_overrides[productId, null]
//       → market_policies[marketCode]
//         → fronts[frontId].defaultCheckoutType / allowedPaymentMethods
//           → system-default ('form_invoice')
import { db } from "../db";
import { eq, and, isNull, or } from "drizzle-orm";
import {
  marketPolicies,
  productCheckoutOverrides,
  type CheckoutType,
} from "@shared/schema/checkout";
import { fronts } from "@shared/schema/fronts";
import { evaluateBnplForCheckout, type BnplOption } from "../services/bnpl-config";
import { isFrontFeatureEnabled } from "../services/front-features";

export interface CheckoutPolicyInput {
  productId?: string | null;
  marketCode?: string | null;
  frontId?: string | null;
  /** Task #822 — totalbeløp i øre, brukes for å filtrere BNPL-metoder. */
  orderTotalMinor?: number | null;
  /** Antall ordrelinjer (for `minOrderLines`-filter). */
  orderLines?: number | null;
  /** Segmenter besøkende tilhører (for BNPL `allowedSegments`-filter). */
  segments?: ReadonlyArray<string> | null;
}

export interface ResolvedCheckoutPolicy {
  checkoutType: CheckoutType;
  allowedPaymentMethods: string[];
  defaultPaymentMethod: string | null;
  currency: string;
  vatRate: number;          // basispoeng
  invoiceDueDays: number;
  allowInvoiceFallback: boolean;
  fallbackProviders: string[];
  /** Task #822 — BNPL-metoder kunden kvalifiserer for, gitt orderTotalMinor. */
  bnplMethods: BnplOption[];
  marketCode: string | null;
  source: {
    checkoutType: "product_market" | "product_global" | "market" | "front" | "system";
    payments: "product_market" | "product_global" | "market" | "front" | "system";
  };
}

const SYSTEM_DEFAULT: ResolvedCheckoutPolicy = {
  checkoutType: "form_invoice",
  allowedPaymentMethods: ["invoice", "vipps", "card"],
  defaultPaymentMethod: "invoice",
  currency: "NOK",
  vatRate: 2500,
  invoiceDueDays: 14,
  allowInvoiceFallback: true,
  fallbackProviders: ["stripe", "vipps"],
  bnplMethods: [],
  marketCode: null,
  source: { checkoutType: "system", payments: "system" },
};

function nonEmpty<T>(arr: T[] | null | undefined): arr is T[] {
  return Array.isArray(arr) && arr.length > 0;
}

export async function resolveCheckoutPolicy(input: CheckoutPolicyInput): Promise<ResolvedCheckoutPolicy> {
  const { productId, marketCode, frontId } = input;

  // 1) product_checkout_overrides — hent både per-marked og generell.
  let productMarket: typeof productCheckoutOverrides.$inferSelect | null = null;
  let productGlobal: typeof productCheckoutOverrides.$inferSelect | null = null;
  if (productId) {
    const rows = await db
      .select()
      .from(productCheckoutOverrides)
      .where(
        and(
          eq(productCheckoutOverrides.productId, productId),
          eq(productCheckoutOverrides.isActive, true),
          marketCode
            ? or(eq(productCheckoutOverrides.marketCode, marketCode), isNull(productCheckoutOverrides.marketCode))
            : isNull(productCheckoutOverrides.marketCode),
        ),
      );
    productMarket = marketCode ? rows.find((r) => r.marketCode === marketCode) ?? null : null;
    productGlobal = rows.find((r) => r.marketCode === null) ?? null;
  }

  // 2) market_policies
  let market: typeof marketPolicies.$inferSelect | null = null;
  if (marketCode) {
    const rows = await db
      .select()
      .from(marketPolicies)
      .where(and(eq(marketPolicies.marketCode, marketCode), eq(marketPolicies.isActive, true)))
      .limit(1);
    market = rows[0] ?? null;
  }

  // 3) front
  let front: typeof fronts.$inferSelect | null = null;
  if (frontId) {
    const rows = await db.select().from(fronts).where(eq(fronts.id, frontId)).limit(1);
    front = rows[0] ?? null;
  }

  // Resolve checkoutType
  let checkoutType: CheckoutType = SYSTEM_DEFAULT.checkoutType;
  let typeSource: ResolvedCheckoutPolicy["source"]["checkoutType"] = "system";
  if (productMarket?.checkoutType) {
    checkoutType = productMarket.checkoutType as CheckoutType;
    typeSource = "product_market";
  } else if (productGlobal?.checkoutType) {
    checkoutType = productGlobal.checkoutType as CheckoutType;
    typeSource = "product_global";
  } else if (market?.defaultCheckoutType) {
    checkoutType = market.defaultCheckoutType as CheckoutType;
    typeSource = "market";
  } else if (front?.defaultCheckoutType && (front.defaultCheckoutType === "form_invoice" || front.defaultCheckoutType === "form_payment" || front.defaultCheckoutType === "cart")) {
    checkoutType = front.defaultCheckoutType as CheckoutType;
    typeSource = "front";
  }

  // Resolve allowedPaymentMethods
  let allowed: string[] = SYSTEM_DEFAULT.allowedPaymentMethods;
  let paySource: ResolvedCheckoutPolicy["source"]["payments"] = "system";
  if (productMarket?.forceInvoiceOnly) {
    allowed = ["invoice"];
    paySource = "product_market";
  } else if (productGlobal?.forceInvoiceOnly) {
    allowed = ["invoice"];
    paySource = "product_global";
  } else if (nonEmpty(productMarket?.allowedPaymentMethods)) {
    allowed = productMarket!.allowedPaymentMethods!;
    paySource = "product_market";
  } else if (nonEmpty(productGlobal?.allowedPaymentMethods)) {
    allowed = productGlobal!.allowedPaymentMethods!;
    paySource = "product_global";
  } else if (nonEmpty(market?.allowedPaymentMethods)) {
    allowed = market!.allowedPaymentMethods!;
    paySource = "market";
  } else if (nonEmpty(front?.allowedPaymentMethods)) {
    allowed = front!.allowedPaymentMethods!;
    paySource = "front";
  }

  // Task #822 — BNPL-metoder per front, filtrert på beløp/linjer/segmenter.
  // Gates på `bnpl_methods`-feature-flagget per front: hvis admin har slått
  // av BNPL helt for fronten, skipper vi evaluering uansett konfig.
  let bnplMethods: BnplOption[] = [];
  if (frontId && (input.orderTotalMinor ?? 0) > 0) {
    let featureOn = true;
    try { featureOn = await isFrontFeatureEnabled(frontId, "bnpl_methods"); } catch { featureOn = true; }
    if (featureOn) {
      bnplMethods = await evaluateBnplForCheckout({
        frontId,
        orderTotalMinor: input.orderTotalMinor ?? 0,
        orderLines: input.orderLines ?? 0,
        segments: input.segments ?? [],
      });
    }
  }

  return {
    checkoutType,
    allowedPaymentMethods: allowed,
    defaultPaymentMethod: market?.defaultPaymentMethod ?? allowed[0] ?? null,
    currency: market?.currency ?? SYSTEM_DEFAULT.currency,
    vatRate: market?.vatRate ?? SYSTEM_DEFAULT.vatRate,
    invoiceDueDays: market?.invoiceDueDays ?? SYSTEM_DEFAULT.invoiceDueDays,
    allowInvoiceFallback: market?.allowInvoiceFallback ?? SYSTEM_DEFAULT.allowInvoiceFallback,
    fallbackProviders: nonEmpty(market?.fallbackProviders) ? market!.fallbackProviders! : SYSTEM_DEFAULT.fallbackProviders,
    bnplMethods,
    marketCode: market?.marketCode ?? marketCode ?? null,
    source: { checkoutType: typeSource, payments: paySource },
  };
}
