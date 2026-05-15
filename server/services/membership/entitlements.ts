// Entitlement-resolver — Task #2299.
// Svarer pr (tenant, customer): hvilken tier har de NÅ, hvilke features
// inkluderer den, og når utløper trial / nåværende periode. Brukes av
// storefront SDK, gating, community-bridge.

import * as membershipStore from "../../storage/membership";
import type { CustomerEntitlements } from "@shared/schema";

const NULL_ENTITLEMENTS = (tenantId: string, customerId: string): CustomerEntitlements => ({
  customerId,
  tenantId,
  membershipId: null,
  tierId: null,
  tierSlug: null,
  tierName: null,
  status: "none",
  features: {},
  trialEndsAt: null,
  currentPeriodEnd: null,
});

export async function resolveEntitlements(tenantId: string, customerId: string): Promise<CustomerEntitlements> {
  const membership = await membershipStore.getActiveMembershipForCustomer(tenantId, customerId);
  if (!membership) return NULL_ENTITLEMENTS(tenantId, customerId);

  const tier = await membershipStore.getTier(tenantId, membership.tierId);
  if (!tier) return NULL_ENTITLEMENTS(tenantId, customerId);

  // Trial utløpt + status fortsatt 'trialing' = ingen tilgang før betaling.
  // Vi rapporterer fortsatt tieren slik at UI kan vise "trial utløpt".
  const features = await membershipStore.listTierFeatures(tenantId, tier.id);
  const featureMap: Record<string, string> = {};
  for (const f of features) featureMap[f.featureKey] = f.value;

  return {
    customerId,
    tenantId,
    membershipId: membership.id,
    tierId: tier.id,
    tierSlug: tier.slug,
    tierName: tier.name,
    status: membership.status,
    features: featureMap,
    trialEndsAt: membership.trialEndsAt ? membership.trialEndsAt.toISOString() : null,
    currentPeriodEnd: membership.currentPeriodEnd ? membership.currentPeriodEnd.toISOString() : null,
  };
}

// Hvor høyt rangerer tier X vs Y? Brukes av gating for "min tier"-sjekk.
// Sortering brukes (lavere sortOrder = lavere tilgang). Hvis tier ikke
// finnes (eller tilhører annen tenant) returnerer vi -1.
export async function getTierRank(tenantId: string, tierId: string | null): Promise<number> {
  if (!tierId) return -1;
  const tier = await membershipStore.getTier(tenantId, tierId);
  return tier?.sortOrder ?? -1;
}

// Sjekk om en kunde-entitlement holder for et minimum-tier-krav.
// Status MÅ være en av tilgangs-statuses (trialing/active/past_due eller paused
// avhengig av policy — vi tillater past_due i grace-window og blokkerer paused).
export async function hasTierAccess(
  entitlements: CustomerEntitlements,
  requiredTierId: string | null,
): Promise<boolean> {
  if (!requiredTierId) return true; // åpent
  if (!entitlements.tierId) return false;
  if (!["trialing", "active", "past_due"].includes(entitlements.status)) return false;
  const have = await getTierRank(entitlements.tenantId, entitlements.tierId);
  const need = await getTierRank(entitlements.tenantId, requiredTierId);
  if (have < 0 || need < 0) return false;
  return have >= need;
}
