import React, { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Ban,
  Activity,
  Eye,
  Phone,
  Sparkles,
  Wifi,
  ChevronDown,
  ChevronUp,
  Clock,
  ArrowRight,
  ShoppingCart,
  Send,
  Shield,
  User,
  MapPin,
  Globe,
  ExternalLink,
  Printer,
  Brain,
  History,
  FileText,
  Mail,
  Timer,
  RefreshCw,
  TrendingUp,
  Database,
  BarChart3,
  Users,
  Calendar,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { AiMarkdown } from "./AiMarkdown";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

interface HighRiskOrder {
  id: string;
  wooOrderId: string | null;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  fraudScore: number;
  fraudFlags: string | null;
  fraudReviewed: boolean;
  status: string | null;
  orderValue: number | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface FraudProfile {
  id: string;
  phone: string | null;
  email: string | null;
  ipAddress: string | null;
  addressHash: string | null;
  source: string | null;
  wooOrderId: string | null;
  riskType: string | null;
  severity: string | null;
  details: string | null;
  isActive: boolean;
  createdAt: string;
  expiresAt: string | null;
}

interface FraudAssessment {
  riskLevel: string;
  summary: string;
  concerns: string[];
  recommendation: string;
  reasoning: string;
}

const severityConfig: Record<string, { label: string; color: string; bg: string }> = {
  low: { label: "Lav", color: "text-green-700", bg: "bg-green-50" },
  medium: { label: "Medium", color: "text-amber-700", bg: "bg-amber-50" },
  high: { label: "Høy", color: "text-orange-700", bg: "bg-orange-50" },
  critical: { label: "Kritisk", color: "text-red-700", bg: "bg-red-50" },
};

const _rlLow = { label: "Lav risiko", color: "text-green-700", bg: "bg-green-50", border: "border-green-200" };
const _rlMed = { label: "Medium risiko", color: "text-amber-700", bg: "bg-amber-50", border: "border-amber-200" };
const _rlHigh = { label: "Høy risiko", color: "text-orange-700", bg: "bg-orange-50", border: "border-orange-200" };
const _rlCrit = { label: "Kritisk risiko", color: "text-red-700", bg: "bg-red-50", border: "border-red-200" };
const riskLevelConfig: Record<string, { label: string; color: string; bg: string; border: string }> = {
  lav: _rlLow, low: _rlLow,
  medium: _rlMed,
  "høy": _rlHigh, high: _rlHigh,
  kritisk: _rlCrit, critical: _rlCrit,
};

const _rcApprove = { label: "Anbefaler: Godkjenn", color: "text-green-700", bg: "bg-green-50" };
const _rcReject = { label: "Anbefaler: Avvis", color: "text-red-700", bg: "bg-red-50" };
const _rcReview = { label: "Anbefaler: Undersøk nærmere", color: "text-amber-700", bg: "bg-amber-50" };
const recConfig: Record<string, { label: string; color: string; bg: string }> = {
  godkjenn: _rcApprove, approve: _rcApprove,
  avvis: _rcReject, reject: _rcReject,
  "undersøk nærmere": _rcReview, review: _rcReview,
};

const statusFlow = [
  { key: "fraud_held", label: "Holdt", color: "bg-red-500" },
  { key: "approved", label: "Godkjent", color: "bg-green-500" },
  { key: "woo_created", label: "WooCommerce", color: "bg-blue-500" },
  { key: "fb_purchase", label: "FB Purchase", color: "bg-purple-500" },
];

function getFraudScoreColor(score: number) {
  if (score >= 31) return { bar: "bg-red-500", text: "text-red-600", bg: "bg-red-50" };
  if (score >= 16) return { bar: "bg-amber-500", text: "text-amber-600", bg: "bg-amber-50" };
  return { bar: "bg-green-500", text: "text-green-600", bg: "bg-green-50" };
}

function parseFraudFlagBreakdown(flags: string | null): { rule: string; points: number | null }[] {
  if (!flags) return [];
  try {
    const parsed = JSON.parse(flags);
    if (Array.isArray(parsed)) {
      return parsed.map((f: string) => {
        const match = f.match(/\((\d+)\s*p\)/i) || f.match(/:\s*(\d+)\s*$/);
        return { rule: f, points: match ? parseInt(match[1], 10) : null };
      });
    }
    return [];
  } catch {
    return flags.split(",").map(f => f.trim()).filter(Boolean).map(f => {
      const match = f.match(/\((\d+)\s*p\)/i) || f.match(/:\s*(\d+)\s*$/);
      return { rule: f, points: match ? parseInt(match[1], 10) : null };
    });
  }
}

function hasBlockedFlag(flags: string | null): boolean {
  if (!flags) return false;
  return flags.toLowerCase().includes("blokkert");
}

function parseFraudFlags(flags: string | null): string[] {
  if (!flags) return [];
  try {
    const parsed = JSON.parse(flags);
    if (Array.isArray(parsed)) return parsed;
    return [];
  } catch {
    return flags.split(",").map((f) => f.trim()).filter(Boolean);
  }
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function formatShortDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric",
  });
}

function getTimeBetween(dateA: string, dateB: string): { hours: number; label: string; isShort: boolean } {
  const diff = Math.abs(new Date(dateB).getTime() - new Date(dateA).getTime());
  const hours = diff / (1000 * 60 * 60);
  const isShort = hours < 48;
  if (hours < 1) return { hours, label: `${Math.round(hours * 60)}min`, isShort };
  if (hours < 24) return { hours, label: `${Math.round(hours)}t`, isShort };
  const days = Math.round(hours / 24);
  return { hours, label: `${days}d`, isShort };
}

function getStatusLabel(status: string | null) {
  const map: Record<string, { label: string; color: string; bg: string }> = {
    completed: { label: "Fullført", color: "text-green-700", bg: "bg-green-50" },
    woo_created: { label: "WooCommerce", color: "text-blue-700", bg: "bg-blue-50" },
    fraud_held: { label: "Holdt", color: "text-red-700", bg: "bg-red-50" },
    cancelled: { label: "Avvist", color: "text-red-700", bg: "bg-red-50" },
    pending: { label: "Venter", color: "text-amber-700", bg: "bg-amber-50" },
    processing: { label: "Behandles", color: "text-blue-700", bg: "bg-blue-50" },
  };
  return map[status || "pending"] || { label: status || "Ukjent", color: "text-stone-600", bg: "bg-stone-50" };
}

function DiffCell({ value, allValues, type = "text" }: { value: string | null; allValues: (string | null)[]; type?: "text" | "ip" }) {
  const v = value || "—";
  const normalized = type === "ip"
    ? new Set(allValues.filter(Boolean))
    : new Set(allValues.filter(Boolean).map(s => s!.toLowerCase()));
  if (normalized.size <= 1) return <span className="text-stone-700">{v}</span>;
  const color = type === "ip" ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-red-50 text-red-800 border-red-200";
  return <span className={`px-1.5 py-0.5 border text-xs font-medium ${color}`}>{v}</span>;
}

interface CustomerHistoryData {
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalWooOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  refundedOrders: number;
  failedOrders: number;
  totalSpent: number;
  cancellationRate: number;
  firstOrderDate: string | null;
  lastOrderDate: string | null;
  subscriptionStatus: string | null;
  subscriptionCancelCount: number;
  subscriptionRestartCount: number;
  shortestSubscriptionDays: number | null;
  riskLevel: string;
  riskScore: number;
  riskFlags: string[];
  lastSyncedAt: string | null;
}

interface CIStats {
  totalCustomers: number;
  lowRisk: number;
  mediumRisk: number;
  highRisk: number;
  criticalRisk: number;
  avgCancellationRate: number;
  lastSyncedAt: string | null;
}

function WooCustomerHistoryCard({ phone, orderId }: { phone: string; orderId: string }) {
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
          <p className="text-[10px] text-stone-400 uppercase">Fullførte</p>
          <p className="text-sm font-medium text-green-700">{history.completedOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Kansellerte</p>
          <p className={`text-sm font-medium ${history.cancelledOrders > 0 ? "text-red-600" : "text-stone-800"}`}>{history.cancelledOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Kanselleringsrate</p>
          <p className={`text-sm font-medium ${history.cancellationRate >= 50 ? "text-red-600" : history.cancellationRate >= 25 ? "text-amber-600" : "text-stone-800"}`}>{history.cancellationRate}%</p>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-2">
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Refundert</p>
          <p className={`text-sm font-medium ${history.refundedOrders > 0 ? "text-amber-600" : "text-stone-800"}`}>{history.refundedOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Mislykket</p>
          <p className={`text-sm font-medium ${history.failedOrders > 0 ? "text-red-600" : "text-stone-800"}`}>{history.failedOrders}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Abonnement</p>
          <p className="text-sm font-medium text-stone-800">{history.subscriptionStatus || "—"}</p>
        </div>
        <div>
          <p className="text-[10px] text-stone-400 uppercase">Abb. kanselleringer</p>
          <p className={`text-sm font-medium ${history.subscriptionCancelCount > 0 ? "text-red-600" : "text-stone-800"}`}>{history.subscriptionCancelCount}</p>
        </div>
      </div>
      {history.riskFlags.length > 0 && (
        <div className="space-y-1 mt-2" data-testid={`woo-risk-flags-${orderId}`}>
          {history.riskFlags.map((flag, i) => (
            <div key={i} className="flex items-center gap-1.5 text-xs">
              <AlertTriangle size={10} className="text-amber-500 shrink-0" />
              <span className="text-stone-600">{flag}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CustomerIntelligencePanel() {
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
    { label: "Lav", count: stats.lowRisk, pct: totalSynced > 0 ? Math.round((stats.lowRisk / totalSynced) * 100) : 0, color: "bg-green-500" },
    { label: "Medium", count: stats.mediumRisk, pct: totalSynced > 0 ? Math.round((stats.mediumRisk / totalSynced) * 100) : 0, color: "bg-amber-500" },
    { label: "Høy", count: stats.highRisk, pct: totalSynced > 0 ? Math.round((stats.highRisk / totalSynced) * 100) : 0, color: "bg-orange-500" },
    { label: "Kritisk", count: stats.criticalRisk, pct: totalSynced > 0 ? Math.round((stats.criticalRisk / totalSynced) * 100) : 0, color: "bg-red-500" },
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
        <div className="px-5 py-2 bg-green-50 border-b border-green-200 text-xs text-green-700" data-testid="sync-success-message">
          {(syncMutation.data as any)?.message || "Synkronisering fullført"}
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
            <AlertTriangle size={10} /> Høyrisiko
          </div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.highRisk || 0) > 0 ? "text-orange-600" : "text-stone-900"}`}>{stats?.highRisk || 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <ShieldAlert size={10} /> Kritisk
          </div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.criticalRisk || 0) > 0 ? "text-red-600" : "text-stone-900"}`}>{stats?.criticalRisk || 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <TrendingUp size={10} /> Gj.snitt kansellering
          </div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.avgCancellationRate || 0) >= 30 ? "text-amber-600" : "text-stone-900"}`}>{stats?.avgCancellationRate || 0}%</p>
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
            {f === "all" ? "Alle" : f === "critical" ? "Kritisk" : f === "high" ? "Høy" : f === "medium" ? "Medium" : "Lav"}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="table-customer-intelligence">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50">
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kunde</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Ordrer</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Fullført</th>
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
                    <td className="py-2.5 px-4 text-center text-green-700 font-medium">{c.completedOrders}</td>
                    <td className={`py-2.5 px-4 text-center font-medium ${c.cancelledOrders > 0 ? "text-red-600" : "text-stone-800"}`}>{c.cancelledOrders}</td>
                    <td className={`py-2.5 px-4 text-center font-medium ${c.cancellationRate >= 50 ? "text-red-600" : c.cancellationRate >= 25 ? "text-amber-600" : "text-stone-800"}`}>{c.cancellationRate}%</td>
                    <td className={`py-2.5 px-4 text-center font-medium ${c.refundedOrders > 0 ? "text-amber-600" : "text-stone-800"}`}>{c.refundedOrders || 0}</td>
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
                              <p className="text-xs font-medium text-stone-800">{formatCurrency(c.totalSpent)}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Første ordre</p>
                              <p className="text-xs text-stone-700 flex items-center gap-1"><Calendar size={10} /> {c.firstOrderDate ? formatShortDate(c.firstOrderDate) : "—"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Siste ordre</p>
                              <p className="text-xs text-stone-700 flex items-center gap-1"><Calendar size={10} /> {c.lastOrderDate ? formatShortDate(c.lastOrderDate) : "—"}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Abonnement</p>
                              <p className={`text-xs font-medium ${c.subscriptionStatus === "active" ? "text-green-700" : c.subscriptionStatus === "cancelled" ? "text-red-600" : "text-stone-700"}`}>
                                {c.subscriptionStatus || "—"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Feilede ordrer</p>
                              <p className={`text-xs font-medium ${c.failedOrders > 0 ? "text-red-600" : "text-stone-800"}`}>{c.failedOrders}</p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Abb. kanselleringer</p>
                              <p className={`text-xs font-medium ${c.subscriptionCancelCount > 0 ? "text-red-600" : "text-stone-800"}`}>{c.subscriptionCancelCount}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Abb. omstart</p>
                              <p className={`text-xs font-medium ${c.subscriptionRestartCount > 0 ? "text-amber-600" : "text-stone-800"}`}>{c.subscriptionRestartCount}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-0.5">Korteste abb. (dager)</p>
                              <p className={`text-xs font-medium ${c.shortestSubscriptionDays !== null && c.shortestSubscriptionDays < 14 ? "text-red-600" : "text-stone-800"}`}>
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
                                    <AlertTriangle size={9} className="text-amber-500" /> {flag}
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
                                className={`h-full transition-all ${c.riskScore >= 60 ? "bg-red-500" : c.riskScore >= 30 ? "bg-orange-500" : c.riskScore >= 15 ? "bg-amber-500" : "bg-green-500"}`}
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
                  <p>Ingen kundedata synkronisert ennå</p>
                  <p className="text-xs mt-1">Klikk «Full synk» for å hente historikk fra royaltan.no</p>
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

interface FraudTabProps {
  onNavigate?: (tab: string, filter?: { search: string }) => void;
  onBack?: () => void;
  initialExpandOrder?: string | null;
}

export function FraudTab({ onNavigate, onBack, initialExpandOrder }: FraudTabProps) {
  const queryClient = useQueryClient();
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(initialExpandOrder || null);
  const [highRiskPage, setHighRiskPage] = useState(1);
  const [profilesPage, setProfilesPage] = useState(1);
  const [filterView, setFilterView] = useState<"all" | "pending" | "reviewed">(initialExpandOrder ? "pending" : "all");
  const [csvImportResult, setCsvImportResult] = useState<{ added: number; duplicates: number; invalidLines: number; emails: number; phones: number } | null>(null);
  const [csvImportError, setCsvImportError] = useState<string | null>(null);
  const csvFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialExpandOrder) {
      setExpandedOrder(initialExpandOrder);
      setFilterView("pending");
    }
  }, [initialExpandOrder]);
  const [orderAssessments, setOrderAssessments] = useState<Record<string, FraudAssessment>>({});
  const [assessmentLoading, setAssessmentLoading] = useState<Record<string, boolean>>({});
  const PAGE_SIZE = 20;

  const aiMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ analysis: string }>("/api/admin/ai/fraud-insights", { method: "POST" }),
    onSuccess: (data) => setAiAnalysis(data.analysis),
  });

  const { data: highRiskOrders = [], error } = useQuery<HighRiskOrder[]>({
    queryKey: ["admin-fraud-high-risk"],
    queryFn: () => apiRequest<HighRiskOrder[]>("/api/admin/fraud/high-risk-orders?minScore=31"),
  });

  const { data: fraudProfiles = [] } = useQuery<FraudProfile[]>({
    queryKey: ["admin-fraud-profiles"],
    queryFn: () => apiRequest<FraudProfile[]>("/api/admin/fraud/profiles?isActive=true&limit=100"),
  });

  const expandedPhone = expandedOrder ? highRiskOrders.find(o => o.id === expandedOrder)?.phone : null;
  const { data: customerOrders = [], isLoading: isLoadingHistory } = useQuery<HighRiskOrder[]>({
    queryKey: ["admin-orders-by-phone", expandedPhone],
    queryFn: () => apiRequest<HighRiskOrder[]>(`/api/admin/orders/by-phone/${encodeURIComponent(expandedPhone!)}`),
    enabled: !!expandedPhone,
  });

  const reviewMutation = useMutation({
    mutationFn: ({ orderId, action }: { orderId: string; action: "approve" | "reject" }) =>
      apiRequest(`/api/admin/fraud/review/${orderId}`, { method: "POST", body: JSON.stringify({ action }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-fraud-high-risk"] });
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/fraud/deactivate/${id}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-fraud-profiles"] });
    },
  });

  const csvImportMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/fraud/import-csv", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Import feilet");
      }
      return res.json();
    },
    onSuccess: (data) => {
      setCsvImportResult(data);
      setCsvImportError(null);
      queryClient.invalidateQueries({ queryKey: ["admin-fraud-profiles"] });
      if (csvFileRef.current) csvFileRef.current.value = "";
    },
    onError: (err: Error) => {
      setCsvImportError(err.message);
      setCsvImportResult(null);
    },
  });

  const requestAiAssessment = async (order: HighRiskOrder) => {
    setAssessmentLoading(prev => ({ ...prev, [order.id]: true }));
    try {
      const result = await apiRequest<FraudAssessment>("/api/admin/ai/fraud-assessment", {
        method: "POST",
        body: JSON.stringify({ order, customerOrders }),
      });
      setOrderAssessments(prev => ({ ...prev, [order.id]: result }));
    } catch (err) {
      console.error("AI assessment error:", err);
    } finally {
      setAssessmentLoading(prev => ({ ...prev, [order.id]: false }));
    }
  };

  if (error) {
    return <p className="text-sm text-red-500 text-center py-4">Kunne ikke laste data</p>;
  }

  const filteredOrders = useMemo(() => {
    if (filterView === "pending") return highRiskOrders.filter(o => !o.fraudReviewed);
    if (filterView === "reviewed") return highRiskOrders.filter(o => o.fraudReviewed);
    return highRiskOrders;
  }, [highRiskOrders, filterView]);

  const heldOrders = highRiskOrders.filter(o => !o.fraudReviewed);
  const totalHeldValue = heldOrders.reduce((sum, o) => sum + (o.orderValue || 0), 0);
  const criticalOrders = highRiskOrders.filter(o => o.fraudScore >= 31);
  const activeProfiles = fraudProfiles.filter(p => p.isActive).length;
  const avgScore = highRiskOrders.length > 0
    ? Math.round(highRiskOrders.reduce((s, o) => s + o.fraudScore, 0) / highRiskOrders.length) : 0;

  return (
    <div data-testid="panel-fraud-tab" data-print-date={new Date().toLocaleString('nb-NO')}>
      {onBack && (
        <FullScreenHeader
          title="Svindelovervåking"
          icon={<ShieldAlert size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-stone-900">Svindelovervåking & Godkjenningskø</h2>
          <p className="text-stone-500 text-sm mt-1">Ordrer med svindelscore &gt;31 holdes automatisk for manuell gjennomgang</p>
        </div>
        <Button
          onClick={() => aiMutation.mutateAsync()}
          disabled={aiMutation.isPending}
          className="bg-stone-900 hover:bg-stone-800 text-white rounded-none"
          data-testid="button-generate-fraud-insights"
        >
          <Sparkles size={16} className="mr-2" />
          {aiMutation.isPending ? "Analyserer..." : "AI Svindelanalyse"}
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-0 border border-stone-200 divide-x divide-stone-200 bg-white mb-6" data-testid="fraud-kpis">
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <Eye size={10} /> Venter godkjenning <InfoTooltip text="Ordrer med svindelscore over terskelen som venter på manuell godkjenning." size={10} />
          </div>
          <p className={`text-xl font-bold mt-0.5 ${heldOrders.length > 0 ? "text-red-600" : "text-stone-900"}`}>{heldOrders.length}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <ShoppingCart size={10} /> Holdt verdi <InfoTooltip text="Samlet ordreverdi for ordrer som er holdt tilbake for svindelsjekk." size={10} />
          </div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{formatCurrency(totalHeldValue)}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <AlertTriangle size={10} /> Kritisk (≥31) <InfoTooltip text="Ordrer med svindelscore 31 eller høyere." size={10} />
          </div>
          <p className={`text-xl font-bold mt-0.5 ${criticalOrders.length > 0 ? "text-red-600" : "text-stone-900"}`}>{criticalOrders.length}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <Activity size={10} /> Gj.snitt score <InfoTooltip text="Gjennomsnittlig svindelscore for alle høyrisiko-ordrer." size={10} />
          </div>
          <p className={`text-xl font-bold mt-0.5 ${getFraudScoreColor(avgScore).text}`}>{avgScore}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <ShieldAlert size={10} /> Aktive profiler <InfoTooltip text="Antall aktive svindelprofiler som blokkerer fremtidige ordrer." size={10} />
          </div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{activeProfiles}</p>
        </div>
      </div>

      <div className="border border-stone-200 bg-stone-50 p-3 mb-6 print:hidden">
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Godkjenningsflyt</p>
        <div className="flex items-center gap-0">
          {statusFlow.map((step, i) => (
            <div key={step.key} className="flex items-center">
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-stone-200">
                <div className={`w-2 h-2 rounded-full ${step.color}`} />
                <span className="text-xs font-medium text-stone-700">{step.label}</span>
              </div>
              {i < statusFlow.length - 1 && <ArrowRight size={12} className="text-stone-500 mx-1" />}
            </div>
          ))}
          <div className="ml-3 text-[10px] text-stone-500 leading-tight">
            Ordre holdes → Admin godkjenner → WooCommerce opprettet → FB Purchase fires ved WooCommerce-godkjenning
          </div>
        </div>
      </div>

      {aiAnalysis && (
        <div className="border border-amber-200 bg-amber-50/50 mb-6 print:hidden" data-testid="panel-ai-fraud-insights">
          <div className="flex items-center justify-between px-5 py-3 border-b border-amber-200">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-amber-600" />
              <h3 className="text-sm font-medium text-stone-800">AI Svindelanalyse</h3>
            </div>
            <button onClick={() => setAiAnalysis(null)} className="text-stone-500 hover:text-stone-600" data-testid="button-close-ai-fraud">
              <XCircle size={14} />
            </button>
          </div>
          <div className="px-5 py-4 max-h-[500px] overflow-y-auto">
            <AiMarkdown content={aiAnalysis} />
          </div>
        </div>
      )}

      <div className="border border-stone-200 bg-white mb-8" data-testid="panel-high-risk-orders">
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-200">
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <AlertTriangle size={15} className="text-red-500" />
            Høyrisiko-ordrer ({filteredOrders.length})
          </h3>
          <div className="flex border border-stone-200 divide-x divide-stone-200 print:hidden">
            {([
              { key: "all" as const, label: "Alle" },
              { key: "pending" as const, label: `Venter (${heldOrders.length})` },
              { key: "reviewed" as const, label: "Gjennomgått" },
            ]).map(f => (
              <button
                key={f.key}
                onClick={() => setFilterView(f.key)}
                className={`px-3 py-1 text-xs font-medium transition-colors ${filterView === f.key ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"}`}
                data-testid={`button-filter-fraud-${f.key}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-stone-100">
          {filteredOrders.slice((highRiskPage - 1) * PAGE_SIZE, highRiskPage * PAGE_SIZE).map(order => {
            const scoreColors = getFraudScoreColor(order.fraudScore);
            const flags = parseFraudFlags(order.fraudFlags);
            const isExpanded = expandedOrder === order.id;
            const assessment = orderAssessments[order.id];
            const isAssessing = assessmentLoading[order.id];

            return (
              <div key={order.id} className={`transition-colors ${isExpanded ? "bg-stone-50" : ""}`} data-testid={`row-high-risk-${order.id}`}>
                <div className="px-5 py-3 flex items-center gap-4">
                  <div className={`w-1.5 h-12 shrink-0 ${order.fraudScore >= 31 ? "bg-red-500" : order.fraudScore >= 16 ? "bg-amber-500" : "bg-green-500"}`} />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-stone-900">#{order.wooOrderId || order.id.slice(0, 8)}</span>
                      <span className="text-sm text-stone-600">{order.firstName} {order.lastName}</span>
                      {order.orderValue && (
                        <span className="text-xs font-semibold text-stone-800 bg-stone-100 px-1.5 py-0.5">
                          {formatCurrency(order.orderValue)}
                        </span>
                      )}
                      {!order.fraudReviewed ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-yellow-100 text-yellow-700">VENTER</span>
                      ) : order.status === "cancelled" ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-red-100 text-red-700">AVVIST</span>
                      ) : (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-green-100 text-green-700">GODKJENT</span>
                      )}
                      {hasBlockedFlag(order.fraudFlags) && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-stone-900 text-white flex items-center gap-1" data-testid={`badge-blocked-${order.id}`}>
                          <Ban size={10} /> BLOKKERT
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-stone-500">
                      <span className="flex items-center gap-1"><Phone size={10} />{order.phone}</span>
                      <span>{formatDate(order.createdAt)}</span>
                      {(() => {
                        const samePhoneOrders = highRiskOrders.filter(o => o.phone === order.phone);
                        if (samePhoneOrders.length > 1) {
                          return (
                            <span className="flex items-center gap-1 text-amber-600" data-testid={`order-history-${order.id}`}>
                              <ShoppingCart size={10} /> {samePhoneOrders.length} ordrer fra dette nummeret
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-1 shrink-0 w-14">
                    <span className={`text-lg font-bold tabular-nums ${scoreColors.text}`}>{order.fraudScore}</span>
                    <div className="w-full h-1.5 bg-stone-100 overflow-hidden">
                      <div className={`h-full ${scoreColors.bar}`} style={{ width: `${Math.min(order.fraudScore, 100)}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {flags.some(f => f.toLowerCase().includes("vpn")) && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-700" data-testid={`badge-vpn-${order.id}`}>
                        <Wifi size={10} /> VPN
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                    {!order.fraudReviewed && (
                      <>
                        <Button
                          size="sm" variant="outline"
                          className="text-green-600 border-green-200 hover:bg-green-50 h-8 px-3 rounded-none text-xs"
                          onClick={() => reviewMutation.mutate({ orderId: order.id, action: "approve" })}
                          disabled={reviewMutation.isPending}
                          data-testid={`approve-order-${order.id}`}
                        >
                          <CheckCircle size={13} className="mr-1" /> Godkjenn
                        </Button>
                        <Button
                          size="sm" variant="outline"
                          className="text-red-600 border-red-200 hover:bg-red-50 h-8 px-3 rounded-none text-xs"
                          onClick={() => reviewMutation.mutate({ orderId: order.id, action: "reject" })}
                          disabled={reviewMutation.isPending}
                          data-testid={`reject-order-${order.id}`}
                        >
                          <XCircle size={13} className="mr-1" /> Avvis
                        </Button>
                      </>
                    )}
                    <button
                      onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                      className="p-1.5 text-stone-500 hover:text-stone-700"
                    >
                      {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-5 pb-4 pl-9 border-t border-stone-100" data-testid={`detail-fraud-${order.id}`}>
                    <div className="flex items-center justify-between py-3">
                      <div className="flex items-center gap-3">
                        {onNavigate && (
                          <>
                            <button
                              onClick={() => onNavigate("customers", { search: order.phone })}
                              className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 transition-colors"
                              data-testid={`link-customer-${order.id}`}
                            >
                              <User size={11} /> Vis kundedetaljer
                            </button>
                            <button
                              onClick={() => onNavigate("orders", { search: `${order.firstName} ${order.lastName}` })}
                              className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 transition-colors"
                              data-testid={`link-orders-${order.id}`}
                            >
                              <ShoppingCart size={11} /> Vis alle ordrer
                            </button>
                            <button
                              onClick={() => onNavigate("visitors", { search: order.ipAddress || order.phone })}
                              className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 transition-colors"
                              data-testid={`link-visitors-${order.id}`}
                            >
                              <Globe size={11} /> Vis besøkerprofil
                            </button>
                          </>
                        )}
                      </div>
                      <button
                        onClick={() => window.print()}
                        className="text-xs text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors print:hidden"
                        data-testid={`button-print-${order.id}`}
                      >
                        <Printer size={11} /> Skriv ut rapport
                      </button>
                    </div>

                    <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3 mt-2">1. Ordresammendrag</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3">
                      <div>
                        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kontaktinfo</p>
                        <div className="mt-1 space-y-1">
                          <p className="text-sm text-stone-700 flex items-center gap-1"><User size={11} /> {order.firstName} {order.lastName}</p>
                          <p className="text-sm text-stone-700 flex items-center gap-1"><Phone size={11} /> {order.phone}</p>
                          {order.email && <p className="text-sm text-stone-700 truncate">{order.email}</p>}
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Adresse</p>
                        <div className="mt-1 space-y-0.5">
                          {order.address && <p className="text-sm text-stone-700 flex items-center gap-1"><MapPin size={11} /> {order.address}</p>}
                          {order.zipCode && order.city && <p className="text-sm text-stone-700 ml-4">{order.zipCode} {order.city}</p>}
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Teknisk</p>
                        <div className="mt-1 space-y-0.5">
                          {order.ipAddress && <p className="text-xs text-stone-500 flex items-center gap-1"><Globe size={10} /> {order.ipAddress}</p>}
                          {order.userAgent && <p className="text-xs text-stone-500 truncate max-w-xs" title={order.userAgent}>{order.userAgent.slice(0, 60)}...</p>}
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Ordre</p>
                        <div className="mt-1 space-y-0.5">
                          <p className="text-sm font-medium text-stone-800">{order.orderValue ? formatCurrency(order.orderValue) : "—"}</p>
                          <p className="text-xs text-stone-500">Status: {order.status || "pending"}</p>
                          {order.wooOrderId && <p className="text-xs text-stone-500">WooCommerce #{order.wooOrderId}</p>}
                        </div>
                      </div>
                    </div>

                    <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3 mt-4">2. Kundehistorikk</h3>
                    <div className="py-3 border-t border-stone-100">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
                            <History size={11} /> Kundehistorikk — {isLoadingHistory ? "laster..." : `${customerOrders.length} ordrer fra ${order.phone}`}
                          </p>
                        </div>
                        {isLoadingHistory ? (
                          <div className="space-y-2" data-testid={`skeleton-history-${order.id}`}>
                            {[1, 2, 3].map(i => (
                              <div key={i} className="flex gap-3 animate-pulse">
                                <div className="h-4 bg-stone-200 w-20" />
                                <div className="h-4 bg-stone-200 w-28" />
                                <div className="h-4 bg-stone-200 w-32" />
                                <div className="h-4 bg-stone-200 w-24" />
                                <div className="h-4 bg-stone-200 w-16" />
                                <div className="h-4 bg-stone-200 w-12" />
                                <div className="h-4 bg-stone-200 w-16" />
                                <div className="h-4 bg-stone-200 w-14" />
                              </div>
                            ))}
                          </div>
                        ) : (
                        <>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs" data-testid={`table-customer-history-${order.id}`}>
                            <thead>
                              <tr className="border-b border-stone-200 bg-stone-50">
                                <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Dato</th>
                                <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Δ Tid</th>
                                <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Navn</th>
                                <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">E-post</th>
                                <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Adresse</th>
                                <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">IP</th>
                                <th className="text-center py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Score</th>
                                <th className="text-center py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                                <th className="text-right py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Verdi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                              {customerOrders.map((co: any, idx: number) => {
                                const allNames = customerOrders.map((o: any) => `${o.firstName} ${o.lastName}`);
                                const allEmails = customerOrders.map((o: any) => o.email);
                                const allAddrs = customerOrders.map((o: any) => `${o.address || ""} ${o.zipCode || ""} ${o.city || ""}`);
                                const allIps = customerOrders.map((o: any) => o.ipAddress);
                                const coScore = getFraudScoreColor(co.fraudScore || 0);
                                const coStatus = getStatusLabel(co.status);
                                const isCurrent = co.id === order.id;
                                const prevOrder = idx > 0 ? customerOrders[idx - 1] : null;
                                const timeDiff = prevOrder ? getTimeBetween(prevOrder.createdAt, co.createdAt) : null;
                                return (
                                  <tr key={co.id} className={isCurrent ? "bg-amber-50/50" : "hover:bg-stone-50"} data-testid={`row-history-${co.id}`}>
                                    <td className="py-2 px-2 text-stone-600">{formatShortDate(co.createdAt)}</td>
                                    <td className="py-2 px-2">
                                      {timeDiff ? (
                                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold ${timeDiff.isShort ? "bg-red-50 text-red-700 border border-red-200" : "text-stone-500"}`} data-testid={`time-diff-${co.id}`}>
                                          <Timer size={9} /> {timeDiff.label}
                                        </span>
                                      ) : (
                                        <span className="text-stone-400">—</span>
                                      )}
                                    </td>
                                    <td className="py-2 px-2">
                                      <DiffCell value={`${co.firstName} ${co.lastName}`} allValues={allNames} />
                                    </td>
                                    <td className="py-2 px-2">
                                      <DiffCell value={co.email} allValues={allEmails} />
                                    </td>
                                    <td className="py-2 px-2">
                                      <DiffCell value={`${co.address || "—"}, ${co.zipCode || ""} ${co.city || ""}`} allValues={allAddrs} />
                                    </td>
                                    <td className="py-2 px-2">
                                      <DiffCell value={co.ipAddress} allValues={allIps} type="ip" />
                                    </td>
                                    <td className="py-2 px-2 text-center">
                                      <span className={`font-bold tabular-nums ${coScore.text}`}>{co.fraudScore || 0}</span>
                                    </td>
                                    <td className="py-2 px-2 text-center">
                                      <span className={`px-1.5 py-0.5 text-[10px] font-semibold ${coStatus.bg} ${coStatus.color}`}>{coStatus.label}</span>
                                    </td>
                                    <td className="py-2 px-2 text-right font-medium text-stone-800">{co.orderValue ? formatCurrency(co.orderValue) : "—"}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {(() => {
                          const allNames = customerOrders.map((o: any) => `${o.firstName} ${o.lastName}`);
                          const allEmails = customerOrders.map((o: any) => o.email).filter(Boolean);
                          const allAddrs = customerOrders.map((o: any) => `${o.address || ""} ${o.zipCode || ""} ${o.city || ""}`);
                          const allIps = customerOrders.map((o: any) => o.ipAddress).filter(Boolean);
                          const nameMismatch = new Set(allNames.map((n: string) => n.toLowerCase())).size > 1;
                          const emailMismatch = new Set(allEmails).size > 1;
                          const addrMismatch = new Set(allAddrs).size > 1;
                          const ipMismatch = new Set(allIps).size > 1;
                          const sortedOrders = [...customerOrders].sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
                          const hasShortInterval = sortedOrders.some((o: any, i: number) => {
                            if (i === 0) return false;
                            return getTimeBetween(sortedOrders[i - 1].createdAt, o.createdAt).isShort;
                          });
                          if (!nameMismatch && !emailMismatch && !addrMismatch && !ipMismatch && !hasShortInterval) return null;
                          return (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {nameMismatch && (
                                <span className="text-[10px] font-semibold px-2 py-1 bg-red-50 text-red-700 border border-red-200 flex items-center gap-1">
                                  <AlertTriangle size={10} /> Ulike navn brukt
                                </span>
                              )}
                              {emailMismatch && (
                                <span className="text-[10px] font-semibold px-2 py-1 bg-red-50 text-red-700 border border-red-200 flex items-center gap-1" data-testid="badge-email-mismatch">
                                  <Mail size={10} /> Ulike e-poster
                                </span>
                              )}
                              {addrMismatch && (
                                <span className="text-[10px] font-semibold px-2 py-1 bg-red-50 text-red-700 border border-red-200 flex items-center gap-1">
                                  <MapPin size={10} /> Ulike adresser
                                </span>
                              )}
                              {ipMismatch && (
                                <span className="text-[10px] font-semibold px-2 py-1 bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                                  <Globe size={10} /> Ulike IP-adresser
                                </span>
                              )}
                              {hasShortInterval && (
                                <span className="text-[10px] font-semibold px-2 py-1 bg-red-50 text-red-700 border border-red-200 flex items-center gap-1" data-testid="badge-short-interval">
                                  <Timer size={10} /> Kort tid mellom ordrer (&lt;48t)
                                </span>
                              )}
                            </div>
                          );
                        })()}
                        </>
                        )}
                      </div>

                    <WooCustomerHistoryCard phone={order.phone} orderId={order.id} />

                    {flags.length > 0 && (
                      <div className="py-3 border-t border-stone-100">
                        <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3">3. Svindelflagg</h3>
                        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Svindelflagg – poengfordeling ({flags.length} regler)</p>
                        <div className="space-y-1.5">
                          {parseFraudFlagBreakdown(order.fraudFlags).map((item, i) => {
                            const r = item.rule.toLowerCase();
                            const isIp = r.includes('ip') || r.includes('vpn') || r.includes('proxy');
                            const isAddr = r.includes('adresse') || r.includes('address');
                            const isWoo = r.includes('royaltan') || r.includes('kundehistorikk') || r.includes('abonnementssvindel') || r.includes('kanselleringsrate') || r.includes('refund');
                            const isIdentity = r.includes('alias') || r.includes('e-post') || r.includes('telefon');

                            const cat = isIp ? { icon: <Globe size={10} className="shrink-0" />, bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-100" }
                              : isAddr ? { icon: <MapPin size={10} className="shrink-0" />, bg: "bg-orange-50", text: "text-orange-700", border: "border-orange-100" }
                              : isWoo ? { icon: <Database size={10} className="shrink-0" />, bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-100" }
                              : isIdentity ? { icon: <User size={10} className="shrink-0" />, bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-100" }
                              : { icon: null, bg: "bg-red-50", text: "text-red-700", border: "border-red-100" };

                            return (
                              <div key={i} className="flex items-center gap-2" data-testid={`tag-flag-${order.id}-${i}`}>
                                <span className={`px-2 py-1 ${cat.bg} ${cat.text} text-xs border ${cat.border} flex-1 flex items-center gap-1.5`}>
                                  {cat.icon} {item.rule}
                                </span>
                                {item.points !== null && (
                                  <span className={`text-xs font-bold ${cat.text} tabular-nums shrink-0 w-10 text-right`}>+{item.points}p</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-2 pt-2 border-t border-stone-100 flex items-center justify-between">
                          <span className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold">Total svindelscore</span>
                          <span className={`text-sm font-bold ${scoreColors.text}`}>{order.fraudScore}p</span>
                        </div>
                      </div>
                    )}

                    <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3 mt-4">4. AI Risikovurdering</h3>
                    <div className="py-3 border-t border-stone-100">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
                          <Brain size={11} /> AI Risikovurdering
                        </p>
                        {!assessment && (
                          <Button
                            size="sm" variant="outline"
                            className="rounded-none h-7 text-xs px-3 border-stone-200 print:hidden"
                            onClick={() => requestAiAssessment(order)}
                            disabled={isAssessing || isLoadingHistory}
                            data-testid={`button-ai-assess-${order.id}`}
                          >
                            <Sparkles size={11} className="mr-1" />
                            {isAssessing ? "Analyserer..." : isLoadingHistory ? "Laster historikk..." : "Hent AI-vurdering"}
                          </Button>
                        )}
                      </div>
                      {assessment ? (
                        <div className={`border p-4 ${(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).border} ${(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).bg}`} data-testid={`panel-ai-assessment-${order.id}`}>
                          <div className="flex items-center justify-between mb-3">
                            <span className={`text-sm font-bold ${(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).color}`}>
                              {(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).label}
                            </span>
                            <span className={`text-xs font-semibold px-2 py-0.5 ${(recConfig[assessment.recommendation] || recConfig["undersøk nærmere"]).bg} ${(recConfig[assessment.recommendation] || recConfig["undersøk nærmere"]).color}`}>
                              {(recConfig[assessment.recommendation] || recConfig["undersøk nærmere"]).label}
                            </span>
                          </div>
                          <p className="text-sm text-stone-700 mb-3">{assessment.summary}</p>
                          {assessment.concerns.length > 0 && (
                            <div className="mb-3">
                              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1">Bekymringer</p>
                              <ul className="space-y-1">
                                {assessment.concerns.map((c, i) => (
                                  <li key={i} className="text-xs text-stone-600 flex items-start gap-1.5">
                                    <AlertTriangle size={10} className="text-amber-500 mt-0.5 shrink-0" /> {c}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div className="pt-2 border-t border-stone-200/50">
                            <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1">Begrunnelse</p>
                            <p className="text-xs text-stone-600 leading-relaxed">{assessment.reasoning}</p>
                          </div>
                        </div>
                      ) : !isAssessing ? (
                        <p className="text-xs text-stone-400 italic">Klikk «Hent AI-vurdering» for en detaljert analyse av denne ordren</p>
                      ) : (
                        <div className="flex items-center gap-2 py-4">
                          <div className="w-4 h-4 border-2 border-stone-300 border-t-stone-600 rounded-full animate-spin" />
                          <span className="text-xs text-stone-500">Analyserer ordren med AI...</span>
                        </div>
                      )}
                    </div>

                    <div className="py-3 border-t border-stone-100 print:hidden">
                      <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Hva skjer ved godkjenning/avvisning</p>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="border border-green-200 bg-green-50/50 p-3">
                          <p className="text-xs font-semibold text-green-800 flex items-center gap-1 mb-1.5"><CheckCircle size={12} /> Ved godkjenning</p>
                          <ul className="space-y-1 text-xs text-stone-600">
                            <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-green-500 shrink-0" /> Ordre sendes til WooCommerce</li>
                            <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-green-500 shrink-0" /> Ventende FB-konvertering opprettes</li>
                            <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-green-500 shrink-0" /> FB Purchase fires når WooCommerce godkjenner</li>
                          </ul>
                        </div>
                        <div className="border border-red-200 bg-red-50/50 p-3">
                          <p className="text-xs font-semibold text-red-800 flex items-center gap-1 mb-1.5"><XCircle size={12} /> Ved avvisning</p>
                          <ul className="space-y-1 text-xs text-stone-600">
                            <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-red-500 shrink-0" /> Ordre kanselleres</li>
                            <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-red-500 shrink-0" /> Svindelprofil opprettes</li>
                            <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-red-500 shrink-0" /> Ingen FB/WooCommerce-aktivitet</li>
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filteredOrders.slice((highRiskPage - 1) * PAGE_SIZE, highRiskPage * PAGE_SIZE).length === 0 && (
            <div className="py-16 text-center text-stone-500">
              <Shield size={32} className="mx-auto text-stone-500 mb-2" />
              <p>Ingen ordrer i denne visningen</p>
            </div>
          )}
        </div>
        <div className="border-t border-stone-200 px-5 py-2 print:hidden">
          <PaginationControls currentPage={highRiskPage} totalItems={filteredOrders.length} pageSize={PAGE_SIZE} onPageChange={setHighRiskPage} />
        </div>
      </div>

      <CustomerIntelligencePanel />

      <div className="border border-stone-200 bg-white" data-testid="panel-fraud-csv-import">
        <div className="px-5 py-3 border-b border-stone-200">
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <Upload size={15} className="text-stone-500" />
            Bulk-importer svarteliste (CSV)
          </h3>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-stone-500 mb-3">
            Last opp en CSV-fil med e-postadresser eller telefonnumre (én per rad, eller separert med komma/semikolon). Alle oppføringer settes til «manuell blokkering» med høy alvorlighetsgrad.
          </p>
          <div className="flex items-center gap-3">
            <input
              ref={csvFileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              data-testid="input-fraud-csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setCsvImportResult(null);
                  setCsvImportError(null);
                  csvImportMutation.mutate(file);
                }
              }}
            />
            <Button
              size="sm"
              variant="outline"
              className="rounded-none h-8 text-xs px-4 border-stone-300"
              onClick={() => csvFileRef.current?.click()}
              disabled={csvImportMutation.isPending}
              data-testid="button-fraud-csv-upload"
            >
              <Upload size={12} className="mr-1.5" />
              {csvImportMutation.isPending ? "Importerer..." : "Velg CSV-fil"}
            </Button>
            {csvImportMutation.isPending && (
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <div className="w-3 h-3 border-2 border-stone-300 border-t-stone-600 rounded-full animate-spin" />
                Behandler fil...
              </div>
            )}
          </div>

          {csvImportResult && (
            <div className="mt-3 p-3 border border-green-200 bg-green-50 text-xs text-green-800" data-testid="panel-csv-import-result">
              <p className="font-semibold mb-1 flex items-center gap-1"><CheckCircle size={12} /> Import fullført</p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 text-green-700">
                <span>Lagt til: <strong>{csvImportResult.added}</strong></span>
                <span>Duplikater: <strong>{csvImportResult.duplicates}</strong></span>
                <span>E-poster: <strong>{csvImportResult.emails}</strong></span>
                <span>Telefonnumre: <strong>{csvImportResult.phones}</strong></span>
                {csvImportResult.invalidLines > 0 && (
                  <span className="col-span-2 text-amber-700">Ugyldige linjer: <strong>{csvImportResult.invalidLines}</strong></span>
                )}
              </div>
            </div>
          )}

          {csvImportError && (
            <div className="mt-3 p-3 border border-red-200 bg-red-50 text-xs text-red-800" data-testid="panel-csv-import-error">
              <p className="font-semibold flex items-center gap-1"><XCircle size={12} /> {csvImportError}</p>
            </div>
          )}
        </div>
      </div>

      <div className="border border-stone-200 bg-white" data-testid="panel-fraud-profiles">
        <div className="px-5 py-3 border-b border-stone-200">
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <ShieldAlert size={15} className="text-stone-500" />
            Aktive svindelprofiler ({activeProfiles})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Type</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Identifikator</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kilde</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Alvorlighet</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Detaljer</th>
                <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Handling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {fraudProfiles.slice((profilesPage - 1) * PAGE_SIZE, profilesPage * PAGE_SIZE).map((profile) => {
                const sev = severityConfig[profile.severity || "medium"] || severityConfig.medium;
                const identifier = profile.phone || profile.email || profile.ipAddress || profile.addressHash?.slice(0, 12) || "—";
                return (
                  <tr key={profile.id} className="hover:bg-stone-50 transition-colors" data-testid={`row-profile-${profile.id}`}>
                    <td className="py-2.5 px-4 font-medium text-stone-800">{profile.riskType || "—"}</td>
                    <td className="py-2.5 px-4 text-stone-600 font-mono text-xs">{identifier}</td>
                    <td className="py-2.5 px-4 text-stone-600">{profile.source || "—"}</td>
                    <td className="py-2.5 px-4 text-center">
                      <span className={`px-2 py-0.5 text-[10px] font-semibold ${sev.bg} ${sev.color}`}>{sev.label}</span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-stone-500 max-w-xs truncate">{profile.details || "—"}</td>
                    <td className="py-2.5 px-4 text-right">
                      {profile.isActive && (
                        <Button
                          size="sm" variant="outline"
                          className="text-stone-600 h-7 px-2 rounded-none border-stone-200 text-xs print:hidden"
                          onClick={() => deactivateMutation.mutate(profile.id)}
                          disabled={deactivateMutation.isPending}
                          data-testid={`deactivate-profile-${profile.id}`}
                        >
                          <Ban size={12} className="mr-1" /> Deaktiver
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {fraudProfiles.slice((profilesPage - 1) * PAGE_SIZE, profilesPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-stone-500">Ingen aktive svindelprofiler</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-stone-200 px-5 py-2 print:hidden">
          <PaginationControls currentPage={profilesPage} totalItems={fraudProfiles.length} pageSize={PAGE_SIZE} onPageChange={setProfilesPage} />
        </div>
      </div>
    </div>
  );
}
