// Innholds-gating + paywall-decision — Task #2299.
// Server-side sannhets-kilde for "har denne kunden tilgang til dette innholdet".
// Storefront SDK SKAL spørre denne; klient-side gating er kun for UX (lås-ikon),
// aldri for sikkerhet.

import * as membershipStore from "../../storage/membership";
import { resolveEntitlements, hasTierAccess } from "./entitlements";
import type { PaywallDecision, MembershipContentItem } from "@shared/schema";

export type GatingContext = {
  tenantId: string;
  customerId: string | null; // null = anonym besøkende
  countryCode?: string | null; // ISO-2 fra geoip eller request
};

function geoCheck(item: MembershipContentItem, country: string | null | undefined): "allow" | "geo_blocked" {
  const code = (country ?? "").toUpperCase();
  const block = (item.geoBlockList ?? []) as string[];
  if (code && block.map((c) => c.toUpperCase()).includes(code)) return "geo_blocked";
  const allow = (item.geoAllowList ?? []) as string[];
  if (allow.length > 0) {
    if (!code) return "geo_blocked"; // listen krever match — ukjent land = nei
    if (!allow.map((c) => c.toUpperCase()).includes(code)) return "geo_blocked";
  }
  return "allow";
}

export async function decideAccess(item: MembershipContentItem, ctx: GatingContext): Promise<PaywallDecision> {
  const base = {
    contentId: item.id,
    slug: item.slug,
    requiredTierId: item.minTierId,
    requiredTierName: null as string | null,
  };
  if (item.status !== "published" || !item.publishedAt || item.publishedAt > new Date()) {
    return { ...base, decision: "not_published", visiblePct: 0, reason: "not_published" };
  }
  if (geoCheck(item, ctx.countryCode) === "geo_blocked") {
    return { ...base, decision: "geo_blocked", visiblePct: 0, reason: "geo_restricted" };
  }
  // Ingen min-tier ⇒ åpent for alle.
  if (!item.minTierId) {
    return { ...base, decision: "allow", visiblePct: 100, reason: "no_tier_required" };
  }
  const requiredTier = await membershipStore.getTier(ctx.tenantId, item.minTierId);
  base.requiredTierName = requiredTier?.name ?? null;

  if (!ctx.customerId) {
    return { ...base, decision: "paywall", visiblePct: item.smoothPaywallPct, reason: "anonymous" };
  }
  const ent = await resolveEntitlements(ctx.tenantId, ctx.customerId);
  const ok = await hasTierAccess(ent, item.minTierId);
  if (ok) {
    return { ...base, decision: "allow", visiblePct: 100, reason: "tier_match" };
  }
  return { ...base, decision: "paywall", visiblePct: item.smoothPaywallPct, reason: "tier_insufficient" };
}
