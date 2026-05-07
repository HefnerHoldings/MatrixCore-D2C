// Hook for å hente 12-måneders forbruks-historikk per metric for en front.
// Kalleren får tilbake en sortert liste { period, value } per metric, samt
// label-mapping fra serveren slik at UI alltid speiler kontrakt-kodene.
import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import type { TenantUsageMetric } from "@shared/schema";

export interface UsageHistoryPoint {
  period: string;
  value: number;
  /** Kvote som gjaldt i denne perioden (-1 = ubegrenset, 0 = ukjent).
   * Lagres pr faktura som plan-snapshot (Task #964); for måneder uten
   * faktura faller serveren tilbake til nåværende plan-grense. */
  quota: number;
  /** Plan-kode som gjaldt i denne perioden (Task #1643). `null` hvis
   * verken faktura-snapshot eller fallback-plan finnes. */
  planCode: string | null;
  /** Menneskelig planNavn for denne perioden (Task #1643). */
  planName: string | null;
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
// Per-måneds historisk kvote leveres via `usage-history` (plan-snapshot pr
// faktura, Task #964). Denne hook-en gir kun frontens *nåværende* plan-grense
// — brukes som referanse-linje og fallback for måneder uten snapshot.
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
