// Task #2410 — Felles inngangs-shim for de andre stedene som skal
// konsultere unified-prisresolveren bak `UNIFIED_PRICING_ENABLED`-flagget:
//   - manuell ordre / sales-offer (server/routes/sales-engine.ts)
//   - abo-fornyelse (server/scheduler/subscription-renewals.ts)
//   - storefront B2C / cross-org wholesale (server/routes/storefront-v1.ts)
//   - kampanje-publisering / annonse-creatives (pricing-rules.ts)
//
// Hver integrasjon må gracefully falle tilbake til legacy-flyten ved
// null/feil. Helperen er bygd for å aldri kaste — feil logges via console
// og returnerer `null` så kallere kan stole på at de kan kjede `?? legacy`.

import { eq, or } from "drizzle-orm";
import { db } from "../../db";
import { products } from "@shared/schema";
import {
  resolveUnifiedPrice,
  isUnifiedPricingEnabled,
  type UnifiedResolvedPrice,
  type UnifiedResolveInput,
} from "./price-resolver";
import type { ProfitChannel, FulfillmentMethod } from "@shared/schema";

export interface ProductScope {
  productId: string;
  tenantId: string;
  organizationId: string | null;
  brandId: string | null;
  basePriceOre: number | null;
}

// In-memory micro-cache for product-scope-oppslag — ett oppslag per slug/sku
// kan kalles flere ganger pr. request (storefront list + bundle-kalkulasjon).
// 30 s TTL, holder oss ute av N+1-trøbbel uten å lekke for gammel data.
const SCOPE_CACHE_TTL_MS = 30_000;
const scopeCache = new Map<string, { scope: ProductScope | null; expiresAt: number }>();

function cacheKey(input: { productId?: string | null; productSlug?: string | null; sku?: string | null }): string | null {
  if (input.productId) return `id:${input.productId}`;
  if (input.productSlug) return `slug:${input.productSlug.toLowerCase()}`;
  if (input.sku) return `sku:${input.sku.toLowerCase()}`;
  return null;
}

export function _resetUnifiedPricingShimCacheForTests(): void {
  scopeCache.clear();
}

/** Slå opp et produkts tenant/org/brand-scope + base-pris. Returnerer null
 *  når produktet ikke finnes. Kjører bare DB-spørringen når nødvendig — caches
 *  kort for å unngå dobbel-oppslag i samme request. */
export async function lookupProductScope(input: {
  productId?: string | null;
  productSlug?: string | null;
  sku?: string | null;
}): Promise<ProductScope | null> {
  const key = cacheKey(input);
  if (!key) return null;
  const now = Date.now();
  const cached = scopeCache.get(key);
  if (cached && cached.expiresAt > now) return cached.scope;

  try {
    const orParts = [];
    if (input.productId) orParts.push(eq(products.id, input.productId));
    if (input.productSlug) orParts.push(eq(products.slug, input.productSlug));
    if (input.sku) orParts.push(eq(products.sku, input.sku));
    if (orParts.length === 0) {
      scopeCache.set(key, { scope: null, expiresAt: now + SCOPE_CACHE_TTL_MS });
      return null;
    }
    const [row] = await db
      .select({
        id: products.id,
        tenantId: products.tenantId,
        organizationId: products.organizationId,
        brandId: products.brandId,
        basePriceOre: products.basePriceOre,
      })
      .from(products)
      .where(or(...orParts)!)
      .limit(1);
    if (!row || !row.tenantId) {
      scopeCache.set(key, { scope: null, expiresAt: now + SCOPE_CACHE_TTL_MS });
      return null;
    }
    const scope: ProductScope = {
      productId: row.id,
      tenantId: row.tenantId,
      organizationId: row.organizationId ?? null,
      brandId: row.brandId ?? null,
      basePriceOre: row.basePriceOre ?? null,
    };
    scopeCache.set(key, { scope, expiresAt: now + SCOPE_CACHE_TTL_MS });
    return scope;
  } catch (err) {
    console.warn("[unified-pricing-shim] lookupProductScope failed:", err);
    scopeCache.set(key, { scope: null, expiresAt: now + SCOPE_CACHE_TTL_MS });
    return null;
  }
}

export interface UnifiedShimInput {
  scope: ProductScope;
  channel: Exclude<ProfitChannel, "all">;
  quantity: number;
  currency?: string;
  variantId?: string | null;
  productSlug?: string | null;
  sku?: string | null;
  fulfillmentMethod?: FulfillmentMethod;
  cycleIndex?: number;
  customerId?: string | null;
  businessAccountId?: string | null;
  orgNumber?: string | null;
  segmentKeys?: string[];
  productBasePriceOre?: number | null;
  skipPricingRules?: boolean;
}

/** Forsøk å resolve pris via unified-resolveren. Returnerer null når
 *  flagget er av, ingen assignment matcher eller ved feil. Kalleren skal
 *  alltid `?? legacy`-falle videre. */
export async function tryResolveUnifiedPrice(
  input: UnifiedShimInput,
): Promise<UnifiedResolvedPrice | null> {
  if (!isUnifiedPricingEnabled()) return null;
  try {
    const resolveInput: UnifiedResolveInput = {
      tenantId: input.scope.tenantId,
      organizationId: input.scope.organizationId,
      brandId: input.scope.brandId,
      productId: input.scope.productId,
      variantId: input.variantId ?? null,
      productSlug: input.productSlug ?? null,
      sku: input.sku ?? null,
      quantity: input.quantity,
      currency: input.currency,
      channel: input.channel,
      fulfillmentMethod: input.fulfillmentMethod,
      cycleIndex: input.cycleIndex,
      customerId: input.customerId ?? null,
      businessAccountId: input.businessAccountId ?? null,
      orgNumber: input.orgNumber ?? null,
      segmentKeys: input.segmentKeys,
      productBasePriceOre: input.productBasePriceOre ?? input.scope.basePriceOre ?? null,
      skipPricingRules: input.skipPricingRules,
    };
    return await resolveUnifiedPrice(resolveInput);
  } catch (err) {
    console.warn("[unified-pricing-shim] tryResolveUnifiedPrice failed, falling back to legacy:", err);
    return null;
  }
}

/** Convenience-wrapper: slår opp scope og resolver i ett kall. Returnerer
 *  null hvis flagget er av, scope ikke finnes, eller resolver gir null. */
export async function tryResolveUnifiedPriceForProduct(input: {
  productId?: string | null;
  productSlug?: string | null;
  sku?: string | null;
  channel: Exclude<ProfitChannel, "all">;
  quantity: number;
  currency?: string;
  variantId?: string | null;
  fulfillmentMethod?: FulfillmentMethod;
  cycleIndex?: number;
  customerId?: string | null;
  businessAccountId?: string | null;
  orgNumber?: string | null;
  segmentKeys?: string[];
  productBasePriceOre?: number | null;
  skipPricingRules?: boolean;
}): Promise<UnifiedResolvedPrice | null> {
  if (!isUnifiedPricingEnabled()) return null;
  const scope = await lookupProductScope({
    productId: input.productId ?? null,
    productSlug: input.productSlug ?? null,
    sku: input.sku ?? null,
  });
  if (!scope) return null;
  return tryResolveUnifiedPrice({
    scope,
    channel: input.channel,
    quantity: input.quantity,
    currency: input.currency,
    variantId: input.variantId ?? null,
    productSlug: input.productSlug ?? null,
    sku: input.sku ?? null,
    fulfillmentMethod: input.fulfillmentMethod,
    cycleIndex: input.cycleIndex,
    customerId: input.customerId ?? null,
    businessAccountId: input.businessAccountId ?? null,
    orgNumber: input.orgNumber ?? null,
    segmentKeys: input.segmentKeys,
    productBasePriceOre: input.productBasePriceOre ?? null,
    skipPricingRules: input.skipPricingRules,
  });
}
