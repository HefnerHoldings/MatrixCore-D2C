// Hook for å hente 12-måneders forbruks-historikk per metric for en front.
// Kalleren får tilbake en sortert liste { period, value } per metric, samt
// label-mapping fra serveren slik at UI alltid speiler kontrakt-kodene.
import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import type { TenantUsageMetric } from "@shared/schema";

export interface UsageHistoryPoint {
  period: string;
  value: number;
}

export interface UsageHistoryResponse {
  frontId: string;
  months: number;
  history: Record<TenantUsageMetric, UsageHistoryPoint[]>;
  labels: Record<TenantUsageMetric, string>;
}

export function useFrontUsageHistory(frontId: string | null | undefined, months = 12) {
  return useQuery<UsageHistoryResponse>({
    queryKey: ["/api/admin/tenant-billing/fronts", frontId, "usage-history", months],
    queryFn: () =>
      fetchJson<UsageHistoryResponse>(
        `/api/admin/tenant-billing/fronts/${frontId}/usage-history?months=${months}`,
      ),
    enabled: !!frontId,
    staleTime: 60_000,
  });
}

export interface FrontUsageQuotas {
  frontId: string;
  usage: Record<TenantUsageMetric, { used: number; quota: number; pct: number }>;
  planCode: string;
  planName: string;
}

// Brukes til å vise kvote-linje i grafen og markere måneder over kvote.
// Kvoten er nåværende plan-grense — historikken kan ha vært på en annen
// plan, men dette er beste tilgjengelige tilnærming uten å lagre snapshot.
export function useFrontSubscription(frontId: string | null | undefined) {
  return useQuery<FrontUsageQuotas>({
    queryKey: ["/api/admin/tenant-billing/fronts", frontId, "subscription"],
    queryFn: () =>
      fetchJson<FrontUsageQuotas>(
        `/api/admin/tenant-billing/fronts/${frontId}/subscription`,
      ),
    enabled: !!frontId,
    staleTime: 60_000,
  });
}
