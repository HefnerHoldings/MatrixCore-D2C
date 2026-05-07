import React, { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  ShieldAlert,
  AlertTriangle,
  Ban,
  Activity,
  Eye,
  Phone,
  Sparkles,
  Wifi,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  ShoppingCart,
  Shield,
  Globe,
  XCircle,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { AiMarkdown } from "./AiMarkdown";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import {
  type HighRiskOrder,
  type FraudProfile,
  type FraudAssessment,
  type FraudTabProps,
  statusFlow,
} from "./FraudTab-types";
import {
  getFraudScoreColor,
  parseFraudFlags,
  hasBlockedFlag,
  formatDate,
} from "./FraudTab-utils";
import { CustomerIntelligencePanel } from "./FraudTab-intelligence";
import { OrderExpandedDetail } from "./FraudTab-detail";

import { useTranslation } from "react-i18next";
export function FraudTab({ onNavigate, onBack, initialExpandOrder }: FraudTabProps) {
  const { t } = useTranslation();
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
    return <p className="text-sm text-stone-500 text-center py-4">Kunne ikke laste data</p>;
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
          title={"Svindelovervåking"}
          icon={<ShieldAlert size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-stone-900">{"Svindelovervåking & Godkjenningskø"}</h2>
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
          <p className={`text-xl font-bold mt-0.5 ${heldOrders.length > 0 ? "text-stone-500" : "text-stone-900"}`}>{heldOrders.length}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <ShoppingCart size={10} /> Holdt verdi <InfoTooltip text={"Samlet ordreverdi for ordrer som er holdt tilbake for svindelsjekk."} size={10} />
          </div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{formatKr(totalHeldValue)}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <AlertTriangle size={10} /> Kritisk (≥31) <InfoTooltip text="Ordrer med svindelscore 31 eller høyere." size={10} />
          </div>
          <p className={`text-xl font-bold mt-0.5 ${criticalOrders.length > 0 ? "text-stone-500" : "text-stone-900"}`}>{criticalOrders.length}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <Activity size={10} /> Gj.snitt score <InfoTooltip text="Gjennomsnittlig svindelscore for alle høyrisiko-ordrer." size={10} />
          </div>
          <p className={`text-xl font-bold mt-0.5 ${getFraudScoreColor(avgScore).text}`}>{avgScore}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <ShieldAlert size={10} /> Aktive profiler <InfoTooltip text={"Antall aktive svindelprofiler som blokkerer fremtidige ordrer."} size={10} />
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
        <div className="border border-stone-200 bg-stone-50/50 mb-6 print:hidden" data-testid="panel-ai-fraud-insights">
          <div className="flex items-center justify-between px-5 py-3 border-b border-stone-200">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-stone-500" />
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
            <AlertTriangle size={15} className="text-stone-500" />
            {t("fraudTab:hoeyRisikoOrdrer")} ({filteredOrders.length})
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
                  <div className={`w-1.5 h-12 shrink-0 ${order.fraudScore >= 31 ? "bg-stone-500" : order.fraudScore >= 16 ? "bg-stone-400" : "bg-[#D4AF37]"}`} />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-stone-900">#{order.wooOrderId || order.id.slice(0, 8)}</span>
                      <span className="text-sm text-stone-600">{order.firstName} {order.lastName}</span>
                      {order.orderValue && (
                        <span className="text-xs font-semibold text-stone-800 bg-stone-100 px-1.5 py-0.5">
                          {formatKr(order.orderValue)}
                        </span>
                      )}
                      {!order.fraudReviewed ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-stone-100 text-stone-600">VENTER</span>
                      ) : order.status === "cancelled" ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-stone-100 text-stone-600">AVVIST</span>
                      ) : (
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-stone-100 text-stone-700">GODKJENT</span>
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
                            <span className="flex items-center gap-1 text-stone-500" data-testid={`order-history-${order.id}`}>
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
                      <span className="text-[10px] font-semibold px-2 py-0.5 bg-stone-100 text-stone-700 flex items-center gap-1">
                        <Wifi size={10} /> VPN
                      </span>
                    )}
                    <button
                      onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                      className="text-stone-400 hover:text-stone-600 transition-colors"
                      data-testid={`button-expand-${order.id}`}
                    >
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <OrderExpandedDetail
                    order={order}
                    customerOrders={customerOrders}
                    isLoadingHistory={isLoadingHistory}
                    assessment={assessment}
                    isAssessing={isAssessing}
                    scoreColors={scoreColors}
                    flags={flags}
                    onReview={(params) => reviewMutation.mutate(params)}
                    reviewPending={reviewMutation.isPending}
                    onNavigate={onNavigate}
                    onRequestAiAssessment={requestAiAssessment}
                  />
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
            Importer svindelprofiler (CSV)
          </h3>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-stone-500 mb-3">
            {"Last opp en CSV-fil med telefonnumre og/eller e-postadresser for å blokkere kjente svindlere."}
            Format: én verdi per linje (telefon eller e-post), eller kommaseparert.
          </p>
          <div className="flex items-center gap-3">
            <input
              ref={csvFileRef}
              type="file"
              accept=".csv,.txt"
              className="text-xs text-stone-600 file:mr-3 file:py-1.5 file:px-3 file:border file:border-stone-200 file:text-xs file:font-medium file:bg-white file:text-stone-700 hover:file:bg-stone-50 file:cursor-pointer file:rounded-none"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) csvImportMutation.mutate(file);
              }}
              data-testid="input-csv-import"
            />
            {csvImportMutation.isPending && (
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-stone-300 border-t-stone-600 rounded-full animate-spin" />
                <span className="text-xs text-stone-500">Importerer...</span>
              </div>
            )}
          </div>
          {csvImportResult && (
            <div className="mt-3 p-3 bg-stone-50 border border-stone-200 text-xs text-stone-700" data-testid="csv-import-result">
              <p className="font-semibold mb-1">{"Import fullført"}</p>
              <p>Lagt til: {csvImportResult.added} profiler ({csvImportResult.phones} telefon, {csvImportResult.emails} e-post)</p>
              {csvImportResult.duplicates > 0 && <p>Duplikater ignorert: {csvImportResult.duplicates}</p>}
              {csvImportResult.invalidLines > 0 && <p>Ugyldige linjer: {csvImportResult.invalidLines}</p>}
            </div>
          )}
          {csvImportError && (
            <div className="mt-3 p-3 bg-stone-50 border border-stone-200 text-xs text-stone-600" data-testid="csv-import-error">
              {csvImportError}
            </div>
          )}
        </div>
      </div>

      {fraudProfiles.length > 0 && (
        <div className="border border-stone-200 bg-white mt-6" data-testid="panel-fraud-profiles">
          <div className="px-5 py-3 border-b border-stone-200">
            <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
              <ShieldAlert size={15} className="text-stone-500" />
              Aktive svindelprofiler ({fraudProfiles.length})
            </h3>
          </div>
          <div className="divide-y divide-stone-100">
            {fraudProfiles.slice((profilesPage - 1) * PAGE_SIZE, profilesPage * PAGE_SIZE).map(profile => (
              <div key={profile.id} className="px-5 py-3 flex items-center gap-4" data-testid={`row-profile-${profile.id}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    {profile.phone && <span className="text-sm text-stone-700 flex items-center gap-1"><Phone size={12} /> {profile.phone}</span>}
                    {profile.email && <span className="text-sm text-stone-700">{profile.email}</span>}
                    {profile.ipAddress && <span className="text-xs text-stone-500 flex items-center gap-1"><Globe size={10} /> {profile.ipAddress}</span>}
                    {profile.severity && (
                      <span className={`text-[10px] font-semibold px-2 py-0.5 ${(({ low: "bg-stone-50 text-stone-700", medium: "bg-stone-50 text-stone-600", high: "bg-stone-50 text-stone-600", critical: "bg-stone-50 text-stone-600" } as Record<string, string>)[profile.severity] || "bg-stone-50 text-stone-700")}`}>
                        {profile.severity}
                      </span>
                    )}
                    {profile.source && <span className="text-[10px] text-stone-400">{profile.source}</span>}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    {profile.details && <span className="mr-3">{profile.details}</span>}
                    <span>{t("fraudTab:opprettet")}: {formatDate(profile.createdAt)}</span>
                    {profile.expiresAt && <span className="ml-3">{t("fraudTab:utloeper")}: {formatDate(profile.expiresAt)}</span>}
                  </div>
                </div>
                <Button
                  size="sm" variant="outline"
                  className="rounded-none h-7 text-xs px-3 border-stone-200 shrink-0"
                  onClick={() => deactivateMutation.mutate(profile.id)}
                  disabled={deactivateMutation.isPending}
                  data-testid={`button-deactivate-${profile.id}`}
                >
                  Deaktiver
                </Button>
              </div>
            ))}
          </div>
          <div className="border-t border-stone-200 px-5 py-2">
            <PaginationControls currentPage={profilesPage} totalItems={fraudProfiles.length} pageSize={PAGE_SIZE} onPageChange={setProfilesPage} />
          </div>
        </div>
      )}
    </div>
  );
}
