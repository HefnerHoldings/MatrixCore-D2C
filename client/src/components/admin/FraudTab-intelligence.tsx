import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  AlertTriangle,
  ShieldAlert,
  Phone,
  ChevronDown,
  Clock,
  Database,
  BarChart3,
  Users,
  Mail,
  Calendar,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { riskLevelConfig, type CustomerHistoryData, type CIStats } from "./FraudTab-types";
import { formatDate, formatShortDate } from "./FraudTab-utils";

import { useTranslation } from "react-i18next";
export function DiffCell({ value, allValues, type = "text" }: { value: string | null; allValues: (string | null)[]; type?: "text" | "ip" }) {
  const v = value || "—";
  const normalized = type === "ip"
    ? new Set(allValues.filter(Boolean))
    : new Set(allValues.filter(Boolean).map(s => s!.toLowerCase()));
  if (normalized.size <= 1) return <span className="text-stone-700">{v}</span>;
  const color = type === "ip" ? "bg-stone-50 text-stone-700 border-stone-200" : "bg-stone-50 text-stone-700 border-stone-200";
  return <span className={`px-1.5 py-0.5 border text-xs font-medium ${color}`}>{v}</span>;
}

export function WooCustomerHistoryCard({ phone, orderId }: { phone: string; orderId: string }) {
  const { data: history, isLoading } = useQuery<CustomerHistoryData | null>({
    queryKey: ["customer-intelligence-lookup", phone],
    queryFn: () => apiRequest<CustomerHistoryData | null>(`/api/admin/customer-intelligence/lookup/${encodeURIComponent(phone)}`),
    enabled: !!phone,
  });

  if (isLoading) {
    return (
      <div className="py-3 border-t border-stone-100">
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1 mb-2">
          <Database size={11} /> Kundehistorikk fra royaltan.no
        </p>
        <div className="animate-pulse space-y-2">
          <div className="h-4 bg-stone-200 w-48" />
          <div className="h-4 bg-stone-200 w-36" />
        </div>
      </div>
    );
  }

  if (!history) {
    return (
      <div className="py-3 border-t border-stone-100">
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1 mb-2">
          <Database size={11} /> Kundehistorikk fra royaltan.no
        </p>
        <p className="text-xs text-stone-400 italic" data-testid={`woo-history-empty-${orderId}`}>Ingen historikk funnet for dette telefonnummeret</p>
      </div>
    );
  }

  const rl = riskLevelConfig[history.riskLevel] || riskLevelConfig.medium;

  return (
    <div className="py-3 border-t border-stone-100" data-testid={`woo-history-card-${orderId}`}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
          <Database size={11} /> Kundehistorikk fra royaltan.no
        </p>
        <span className={`px-2 py-0.5 text-[10px] font-semibold ${rl.bg} ${rl.color}`} data-testid={`woo-risk-badge-${orderId}`}>
          {rl.label} ({history.riskScore}p)
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-2">
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Totalt ordrer</p>
          <p className="text-sm font-medium text-stone-800">{history.totalWooOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">{t("fraudTabIntelligence:fullfoerte")}</p>
          <p className="text-sm font-medium text-stone-700">{history.completedOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Kansellerte</p>
          <p className={`text-sm font-medium ${history.cancelledOrders > 0 ? "text-stone-500" : "text-stone-800"}`}>{history.cancelledOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Kanselleringsrate</p>
          <p className={`text-sm font-medium ${history.cancellationRate >= 50 ? "text-stone-500" : history.cancellationRate >= 25 ? "text-stone-500" : "text-stone-800"}`}>{history.cancellationRate}%</p>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-2">
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Refundert</p>
          <p className={`text-sm font-medium ${history.refundedOrders > 0 ? "text-stone-500" : "text-stone-800"}`}>{history.refundedOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Mislykket</p>
          <p className={`text-sm font-medium ${history.failedOrders > 0 ? "text-stone-500" : "text-stone-800"}`}>{history.failedOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Abonnement</p>
          <p className="text-sm font-medium text-stone-800">{history.subscriptionStatus || "—"}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Abb. kanselleringer</p>
          <p className={`text-sm font-medium ${history.subscriptionCancelCount > 0 ? "text-stone-500" : "text-stone-800"}`}>{history.subscriptionCancelCount}</p>
        </div>
      </div>
      {history.riskFlags.length > 0 && (
        <div className="space-y-1 mt-2" data-testid={`woo-risk-flags-${orderId}`}>
          {history.riskFlags.map((flag, i) => (
            <div key={i} className="flex items-center gap-1.5 text-xs">
              <AlertTriangle size={10} className="text-stone-400 shrink-0" />
              <span className="text-stone-600">{flag}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CustomerIntelligencePanel() {
  const queryClient = useQueryClient();
  const [ciPage, setCiPage] = useState(1);
  const [riskFilter, setRiskFilter] = useState<string>("all");
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);
  const CI_PAGE_SIZE = 20;

  const { data: stats } = useQuery<CIStats>({
    queryKey: ["customer-intelligence-stats"],
    queryFn: () => apiRequest<CIStats>("/api/admin/customer-intelligence/stats"),
  });

  const { data: customerData } = useQuery<{ customers: CustomerHistoryData[]; total: number }>({
    queryKey: ["customer-intelligence-all", riskFilter, ciPage],
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(CI_PAGE_SIZE), offset: String((ciPage - 1) * CI_PAGE_SIZE) });
      if (riskFilter !== "all") params.set("risk", riskFilter);
      return apiRequest<{ customers: CustomerHistoryData[]; total: number }>(`/api/admin/customer-intelligence/all?${params}`);
    },
  });

  const syncMutation = useMutation({
    mutationFn: (incremental: boolean) =>
      apiRequest<{ message: string }>("/api/admin/customer-intelligence/sync", {
        method: "POST",
        body: JSON.stringify({ incremental }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-intelligence-stats"] });
      queryClient.invalidateQueries({ queryKey: ["customer-intelligence-all"] });
    },
  });

  const customers = customerData?.customers || [];
  const totalCustomers = customerData?.total || 0;

  const totalSynced = stats?.totalCustomers || 0;
  const riskDistribution = stats ? [
    { label: "Lav", count: stats.lowRisk, pct: totalSynced > 0 ? Math.round((stats.lowRisk / totalSynced) * 100) : 0, color: "bg-[#D4AF37]" },
    { label: "Medium", count: stats.mediumRisk, pct: totalSynced > 0 ? Math.round((stats.mediumRisk / totalSynced) * 100) : 0, color: "bg-stone-400" },
    { label: t("fraudTabIntelligence:hoey"), count: stats.highRisk, pct: totalSynced > 0 ? Math.round((stats.highRisk / totalSynced) * 100) : 0, color: "bg-stone-500" },
    { label: "Kritisk", count: stats.criticalRisk, pct: totalSynced > 0 ? Math.round((stats.criticalRisk / totalSynced) * 100) : 0, color: "bg-stone-500" },
  ] : [];

  return (
    <div className="border border-stone-200 bg-white" data-testid="panel-customer-intelligence">
      <div className="flex items-center justify-between px-5 py-3 border-b border-stone-200">
        <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
          <Database size={15} className="text-stone-500" />
          Kundehistorikk fra royaltan.no
        </h3>
        <div className="flex items-center gap-2">
          <Button
            size="sm" variant="outline"
            className="rounded-none h-7 text-xs px-3 border-stone-200"
            onClick={() => syncMutation.mutate(true)}
            disabled={syncMutation.isPending}
            data-testid="button-sync-incremental"
          >
            <RefreshCw size={11} className={`mr-1 ${syncMutation.isPending ? "animate-spin" : ""}`} />
            Rask synk
          </Button>
          <Button
            size="sm" variant="outline"
            className="rounded-none h-7 text-xs px-3 border-stone-200"
            onClick={() => syncMutation.mutate(false)}
            disabled={syncMutation.isPending}
            data-testid="button-sync-full"
          >
            <Database size={11} className="mr-1" />
            Full synk
          </Button>
        </div>
      </div>

      {syncMutation.isSuccess && (
        <div className="px-5 py-2 bg-stone-50 border-b border-stone-200 text-xs text-stone-700" data-testid="sync-success-message">
          {(syncMutation.data as { message?: string } | undefined)?.message || t("fraudTabIntelligence:synkroniseringFullfoert")}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-0 divide-x divide-stone-200 border-b border-stone-200" data-testid="ci-kpis">
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <Users size={10} /> Kunder synkronisert
          </div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{totalSynced}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <AlertTriangle size={10} /> {t("fraudTabIntelligence:hoeyrisiko")}
          </div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.highRisk || 0) > 0 ? "text-stone-500" : "text-stone-900"}`}>{stats?.highRisk || 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <ShieldAlert size={10} /> Kritisk
          </div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.criticalRisk || 0) > 0 ? "text-stone-500" : "text-stone-900"}`}>{stats?.criticalRisk || 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <TrendingUp size={10} /> Gj.snitt kansellering
          </div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.avgCancellationRate || 0) >= 30 ? "text-stone-500" : "text-stone-900"}`}>{stats?.avgCancellationRate || 0}%</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <Clock size={10} /> Sist synkronisert
          </div>
          <p className="text-sm font-medium text-stone-700 mt-0.5">{stats?.lastSyncedAt ? formatDate(stats.lastSyncedAt) : "Aldri"}</p>
        </div>
      </div>

      {riskDistribution.length > 0 && totalSynced > 0 && (
        <div className="px-5 py-3 border-b border-stone-200">
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1">
            <BarChart3 size={10} /> Risikofordeling
          </p>
          <div className="flex h-4 overflow-hidden border border-stone-200">
            {riskDistribution.map(d => d.pct > 0 ? (
              <div key={d.label} className={`${d.color} flex items-center justify-center`} style={{ width: `${d.pct}%` }} title={`${d.label}: ${d.count} (${d.pct}%)`}>
                {d.pct >= 10 && <span className="text-[9px] font-bold text-white">{d.pct}%</span>}
              </div>
            ) : null)}
          </div>
          <div className="flex gap-4 mt-1.5">
            {riskDistribution.map(d => (
              <span key={d.label} className="text-[10px] text-stone-500 flex items-center gap-1">
                <span className={`w-2 h-2 ${d.color}`} /> {d.label}: {d.count}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="px-5 py-2 border-b border-stone-200 flex items-center gap-2">
        <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mr-2">Filter:</span>
        {["all", "critical", "high", "medium", "low"].map(f => (
          <button
            key={f}
            onClick={() => { setRiskFilter(f); setCiPage(1); }}
            className={`px-2 py-0.5 text-xs font-medium transition-colors ${riskFilter === f ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50 border border-stone-200"}`}
            data-testid={`ci-filter-${f}`}
          >
            {f === "all" ? "Alle" : f === "critical" ? "Kritisk" : f === "high" ? t("fraudTabIntelligence:hoey") : f === "medium" ? "Medium" : "Lav"}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="table-customer-intelligence">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50">
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kunde</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Ordrer</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("fraudTabIntelligence:fullfoert")}</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kansellert</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Rate</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Refundert</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Risiko</th>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Flagg</th>
              <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Siste ordre</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {customers.map(c => {
              const rl = riskLevelConfig[c.riskLevel] || riskLevelConfig.low;
              const isExpanded = expandedCustomer === c.phone;
              return (
                <React.Fragment key={c.phone}>
                  <tr
                    className={`cursor-pointer transition-colors ${isExpanded ? "bg-stone-50" : "hover:bg-stone-50"}`}
                    onClick={() => setExpandedCustomer(isExpanded ? null : c.phone)}
                    data-testid={`row-ci-${c.phone}`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <ChevronDown size={12} className={`text-stone-400 transition-transform shrink-0 ${isExpanded ? "rotate-180" : ""}`} />
                        <div>
                          <div className="text-sm font-medium text-stone-800">{c.firstName} {c.lastName}</div>
                          <div className="text-xs text-stone-500 flex items-center gap-1"><Phone size={10} /> {c.phone}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-center font-medium text-stone-800">{c.totalWooOrders}</td>
                    <td className="py-2.5 px-4 text-center text-stone-700 font-medium">{c.completedOrders}</td>
                    <td className={`py-2.5 px-4 text-center font-medium ${c.cancelledOrders > 0 ? "text-stone-500" : "text-stone-800"}`}>{c.cancelledOrders}</td>
                    <td className={`py-2.5 px-4 text-center font-medium ${c.cancellationRate >= 50 ? "text-stone-500" : c.cancellationRate >= 25 ? "text-stone-500" : "text-stone-800"}`}>{c.cancellationRate}%</td>
                    <td className={`py-2.5 px-4 text-center font-medium ${c.refundedOrders > 0 ? "text-stone-500" : "text-stone-800"}`}>{c.refundedOrders || 0}</td>
                    <td className="py-2.5 px-4 text-center">
                      <span className={`px-2 py-0.5 text-[10px] font-semibold ${rl.bg} ${rl.color}`} data-testid={`ci-risk-${c.phone}`}>
                        {rl.label} ({c.riskScore}p)
                      </span>
                    </td>
                    <td className="py-2.5 px-4 max-w-xs">
                      <div className="flex flex-wrap gap-1">
                        {(c.riskFlags || []).slice(0, 2).map((flag, i) => (
                          <span key={i} className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600">{flag}</span>
                        ))}
                        {(c.riskFlags || []).length > 2 && (
                          <span className="text-[10px] text-stone-400">+{c.riskFlags.length - 2}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right text-xs text-stone-500">{c.lastOrderDate ? formatShortDate(c.lastOrderDate) : "—"}</td>
                  </tr>
                  {isExpanded && (
                    <tr data-testid={`detail-ci-${c.phone}`}>
                      <td colSpan={9} className="px-0 py-0">
                        <div className="bg-stone-50 border-t border-stone-200 px-6 py-4">
                          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 mb-4">
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">E-post</p>
                              <p className="text-xs text-stone-700 flex items-center gap-1"><Mail size={10} /> {c.email || "—"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Total brukt</p>
                              <p className="text-xs font-medium text-stone-800">{formatKr(c.totalSpent)}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">{t("fraudTabIntelligence:foersteOrdre")}</p>
                              <p className="text-xs text-stone-700 flex items-center gap-1"><Calendar size={10} /> {c.firstOrderDate ? formatShortDate(c.firstOrderDate) : "—"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Siste ordre</p>
                              <p className="text-xs text-stone-700 flex items-center gap-1"><Calendar size={10} /> {c.lastOrderDate ? formatShortDate(c.lastOrderDate) : "—"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Abonnement</p>
                              <p className={`text-xs font-medium ${c.subscriptionStatus === "active" ? "text-stone-700" : c.subscriptionStatus === "cancelled" ? "text-stone-500" : "text-stone-700"}`}>
                                {c.subscriptionStatus || "—"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Feilede ordrer</p>
                              <p className={`text-xs font-medium ${c.failedOrders > 0 ? "text-stone-500" : "text-stone-800"}`}>{c.failedOrders}</p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Abb. kanselleringer</p>
                              <p className={`text-xs font-medium ${c.subscriptionCancelCount > 0 ? "text-stone-500" : "text-stone-800"}`}>{c.subscriptionCancelCount}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Abb. omstart</p>
                              <p className={`text-xs font-medium ${c.subscriptionRestartCount > 0 ? "text-stone-500" : "text-stone-800"}`}>{c.subscriptionRestartCount}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Korteste abb. (dager)</p>
                              <p className={`text-xs font-medium ${c.shortestSubscriptionDays !== null && c.shortestSubscriptionDays < 14 ? "text-stone-500" : "text-stone-800"}`}>
                                {c.shortestSubscriptionDays !== null ? c.shortestSubscriptionDays : "—"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Sist synkronisert</p>
                              <p className="text-xs text-stone-500">{c.lastSyncedAt ? formatDate(c.lastSyncedAt) : "—"}</p>
                            </div>
                          </div>

                          {(c.riskFlags || []).length > 0 && (
                            <div data-testid={`ci-detail-flags-${c.phone}`}>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Alle risikoflagg</p>
                              <div className="flex flex-wrap gap-1.5">
                                {c.riskFlags.map((flag, i) => (
                                  <span key={i} className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600 border border-stone-200">
                                    <AlertTriangle size={9} className="text-stone-400" /> {flag}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center gap-3 mt-4 pt-3 border-t border-stone-200">
                            <div className={`px-3 py-1.5 text-xs font-semibold ${rl.bg} ${rl.color}`}>
                              Risikonivå: {rl.label} — {c.riskScore} poeng
                            </div>
                            <div className="flex-1 h-2 bg-stone-200 overflow-hidden">
                              <div
                                className={`h-full transition-all ${c.riskScore >= 60 ? "bg-stone-500" : c.riskScore >= 30 ? "bg-stone-500" : c.riskScore >= 15 ? "bg-stone-400" : "bg-[#D4AF37]"}`}
                                style={{ width: `${Math.min(c.riskScore, 100)}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {customers.length === 0 && (
              <tr>
                <td colSpan={9} className="py-12 text-center text-stone-500">
                  <Database size={32} className="mx-auto text-stone-300 mb-2" />
                  <p>{t("fraudTabIntelligence:ingenKundedataSynkronisertEnnaa")}</p>
                  <p className="text-xs mt-1">{t("fraudTabIntelligence:klikkFullSynkForAa")}</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="border-t border-stone-200 px-5 py-2">
        <PaginationControls currentPage={ciPage} totalItems={totalCustomers} pageSize={CI_PAGE_SIZE} onPageChange={setCiPage} />
      </div>
    </div>
  );
}
