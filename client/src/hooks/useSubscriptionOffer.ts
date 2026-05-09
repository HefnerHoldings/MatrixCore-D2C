// Frontend hook for resolving the subscription campaign that should be
// shown on the current landing page (task #194).
//
// The hook is a thin wrapper around `GET /api/subscription-offer`. Pass an
// explicit `slug` when the page knows which campaign it is rendering;
// otherwise the resolver falls back to matching by landing path or UTM.
// When no campaign matches, `data.offer` is `null` and the caller should
// keep its hardcoded fallback copy.

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

export interface SubscriptionOfferDTO {
  campaign: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    status: string;
    heroTitle: string | null;
    heroSubtitle: string | null;
    utmCampaign: string | null;
  };
  plan: {
    id: string;
    slug: string;
    name: string;
    productName: string;
    productSlug: string | null;
    /** Task #1866 — pris i ØRE (eks. 17900 = 179 kr). Del på 100 for visning. */
    basePriceOre: number;
    cycleFrequencyUnit: string;
    cycleFrequencyValue: number;
    quantityPerDelivery: number;
  };
  startPhase: {
    id: string;
    sequence: number;
    kind: string;
    cycles: number | null;
    priceMode: string;
    value: number;
    label: string | null;
  } | null;
  display: {
    heroTitle: string | null;
    heroSubtitle: string | null;
    priceText: string;
    cycleText: string;
    termsText: string;
    ctaLabel: string;
  };
}

export interface SubscriptionOfferQuery {
  /** Explicit campaign slug (preferred). */
  slug?: string | null;
  /** Defaults to the current `window.location.pathname` when omitted. */
  landingPage?: string | null;
  /** Defaults to the `utm_campaign` query parameter when omitted. */
  utmCampaign?: string | null;
  /** Disable the network call entirely. */
  enabled?: boolean;
}

function resolveDefaults(input: SubscriptionOfferQuery): { slug: string | null; landingPage: string | null; utmCampaign: string | null } {
  if (typeof window === "undefined") {
    return { slug: input.slug ?? null, landingPage: input.landingPage ?? null, utmCampaign: input.utmCampaign ?? null };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    slug: input.slug ?? null,
    landingPage: input.landingPage ?? window.location.pathname ?? null,
    utmCampaign: input.utmCampaign ?? params.get("utm_campaign") ?? null,
  };
}

export function useSubscriptionOffer(input: SubscriptionOfferQuery = {}) {
  const params = useMemo(() => resolveDefaults(input), [input.slug, input.landingPage, input.utmCampaign]);
  const enabled = input.enabled !== false && Boolean(params.slug || params.landingPage || params.utmCampaign);

  return useQuery<{ offer: SubscriptionOfferDTO | null }>({
    queryKey: ["subscription-offer", params.slug, params.landingPage, params.utmCampaign],
    queryFn: async () => {
      const search = new URLSearchParams();
      if (params.slug) search.set("slug", params.slug);
      if (params.landingPage) search.set("landingPage", params.landingPage);
      if (params.utmCampaign) search.set("utmCampaign", params.utmCampaign);
      const res = await fetch(`/api/subscription-offer?${search.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(`Failed to resolve subscription offer (HTTP ${res.status})`);
      return res.json();
    },
    enabled,
    staleTime: 60_000,
  });
}
