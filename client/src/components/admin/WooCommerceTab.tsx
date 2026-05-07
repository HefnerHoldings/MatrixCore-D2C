import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  RefreshCw,
  Clock,
  CheckCircle,
  XCircle,
  ShieldAlert,
  Zap,
  AlertTriangle,
  Database,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Send,
  ShoppingCart,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

import { useTranslation } from "react-i18next";
interface WooSyncLog {
  id: string;
  syncType: string | null;
  status: string | null;
  recordsProcessed: number | null;
  recordsCreated: number | null;
  recordsUpdated: number | null;
  errors: string | null;
  startedAt: string | null;
  completedAt: string | null;
  duration: number | null;
}

interface PendingConversion {
  id: string;
  orderId: string | null;
  wooOrderId: string | null;
  eventId: string | null;
  status: string | null;
  firedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  fraudScore: number | null;
  fraudBlocked: boolean | null;
  createdAt: string;
}

const conversionStatusConfig: Record<string, { label: string; color: string; bg: string }> = {
  pending: { label: "Venter", color: "text-stone-600", bg: "bg-stone-100" },
  fired: { label: "Sendt", color: "text-stone-700", bg: "bg-stone-100" },
  cancelled: { label: "Kansellert", color: "text-stone-600", bg: "bg-stone-100" },
  fraud_blocked: { label: "Fraud-blokkert", color: "text-stone-600", bg: "bg-stone-100" },
  expired: { label: t("wooCommerceTab:utloept"), color: "text-stone-700", bg: "bg-stone-100" },
};

const syncStatusConfig: Record<string, { label: string; color: string; bg: string }> = {
  success: { label: "Vellykket", color: "text-stone-700", bg: "bg-stone-100" },
  completed: { label: t("wooCommerceTab:fullfoert"), color: "text-stone-700", bg: "bg-stone-100" },
  failed: { label: "Feilet", color: "text-stone-600", bg: "bg-stone-100" },
  running: { label: t("wooCommerceTab:kjoerer"), color: "text-stone-700", bg: "bg-stone-100" },
  pending: { label: "Venter", color: "text-stone-600", bg: "bg-stone-100" },
};

function formatDateTime(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function formatDuration(seconds: number | null) {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

interface WooCommerceTabProps {
  onBack?: () => void;
  highlightOrderId?: string;
}

export function WooCommerceTab({ onBack, highlightOrderId }: WooCommerceTabProps = {}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [conversionsPage, setConversionsPage] = useState(1);
  const [syncPage, setSyncPage] = useState(1);
  const [expandedSync, setExpandedSync] = useState<string | null>(null);
  const PAGE_SIZE = 20;

  const { data: syncLogs = [], error } = useQuery<WooSyncLog[]>({
    queryKey: ["admin-woo-sync-log"],
    queryFn: () => apiRequest<WooSyncLog[]>("/api/admin/woo/sync-log?limit=50"),
  });

  const { data: allConversions = [] } = useQuery<PendingConversion[]>({
    queryKey: ["admin-conversions-pending"],
    queryFn: () => apiRequest<PendingConversion[]>("/api/admin/conversions/pending"),
  });

  const filteredConversions = statusFilter === "all"
    ? allConversions
    : allConversions.filter((c) => c.status === statusFilter);

  const conversionStats = useMemo(() => {
    const pending = allConversions.filter(c => c.status === "pending").length;
    const fired = allConversions.filter(c => c.status === "fired").length;
    const cancelled = allConversions.filter(c => c.status === "cancelled").length;
    const fraudBlocked = allConversions.filter(c => c.status === "fraud_blocked").length;
    const expired = allConversions.filter(c => c.status === "expired").length;
    const total = allConversions.length;
    const fireRate = total > 0 ? Math.round((fired / total) * 100) : 0;
    return { pending, fired, cancelled, fraudBlocked, expired, total, fireRate };
  }, [allConversions]);

  const syncStats = useMemo(() => {
    const total = syncLogs.length;
    const successful = syncLogs.filter(l => l.status === "success" || l.status === "completed").length;
    const failed = syncLogs.filter(l => l.status === "failed").length;
    const successRate = total > 0 ? Math.round((successful / total) * 100) : 0;
    const totalProcessed = syncLogs.reduce((s, l) => s + (l.recordsProcessed || 0), 0);
    const totalErrors = syncLogs.reduce((s, l) => {
      if (!l.errors) return s;
      try {
        const parsed = JSON.parse(l.errors);
        return s + (Array.isArray(parsed) ? parsed.length : 1);
      } catch { return s + 1; }
    }, 0);
    return { total, successful, failed, successRate, totalProcessed, totalErrors };
  }, [syncLogs]);

  const queryClient = useQueryClient();
  const reprocessMutation = useMutation({
    mutationFn: () => apiRequest<{ requeued: number; message: string }>("/api/marketing/conversions/reprocess-expired", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-conversions-pending"] });
    },
  });

  const pipelineSteps = [
    { label: "Totalt", count: conversionStats.total, color: "bg-stone-500", icon: ShoppingCart },
    { label: "Ventende", count: conversionStats.pending, color: "bg-stone-500", icon: Clock },
    { label: "FB sendt", count: conversionStats.fired, color: "bg-[#D4AF37]", icon: Zap },
    { label: t("wooCommerceTab:utloept"), count: conversionStats.expired, color: "bg-stone-400", icon: AlertTriangle },
    { label: "Kansellert", count: conversionStats.cancelled, color: "bg-stone-500", icon: XCircle },
    { label: "Fraud-blokkert", count: conversionStats.fraudBlocked, color: "bg-stone-600", icon: ShieldAlert },
  ];

  return (
    <div data-testid="panel-woocommerce-tab">
      {onBack && (
        <FullScreenHeader
          title="WooCommerce & Konverteringer"
          icon={<Database size={16} />}
          onBack={onBack}
        />
      )}
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-stone-900">WooCommerce & Konverteringer</h2>
        <p className="text-stone-500 text-sm mt-1">Synkronisering, ventende konverteringer og FB CAPI-pipeline</p>
      </div>
      {error && <p className="text-sm text-stone-500 text-center py-4">Kunne ikke laste data</p>}

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-0 border border-stone-200 divide-x divide-stone-200 bg-white mb-6" data-testid="woo-conversion-kpis">
        {pipelineSteps.map(step => {
          const Icon = step.icon;
          return (
            <div key={step.label} className="px-4 py-3">
              <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
                <Icon size={10} /> {step.label}
              </div>
              <p className="text-xl font-bold text-stone-900 mt-0.5">{step.count}</p>
            </div>
          );
        })}
      </div>

      <div className="border border-stone-200 bg-stone-50 p-3 mb-6" data-testid="panel-conversion-pipeline">
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Konverteringspipeline</p>
        <div className="flex items-center gap-0">
          {[
            { label: "Ordre mottatt", color: "bg-stone-500" },
            { label: "WooCommerce godkjent", color: "bg-stone-700" },
            { label: "FB Purchase sendt", color: "bg-[#C4A030]" },
          ].map((step, i) => (
            <div key={step.label} className="flex items-center">
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-stone-200">
                <div className={`w-2 h-2 ${step.color}`} />
                <span className="text-xs font-medium text-stone-700">{step.label}</span>
              </div>
              {i < 2 && <ArrowRight size={12} className="text-stone-500 mx-1" />}
            </div>
          ))}
          <div className="ml-3 text-[10px] text-stone-500 leading-tight max-w-xs">
            FB Purchase sendes kun etter WooCommerce-godkjenning (forsinket konvertering). Sendingsrate: <span className={`font-bold ${conversionStats.fireRate >= 70 ? "text-[#D4AF37]" : conversionStats.fireRate >= 40 ? "text-stone-500" : "text-stone-500"}`}>{conversionStats.fireRate}%</span>
          </div>
        </div>
      </div>

      {conversionStats.expired > 0 && (
        <div className="border border-stone-200 bg-stone-50 p-3 mb-6 flex items-center justify-between" data-testid="panel-expired-conversions-alert">
          <div className="flex items-center gap-2">
            <AlertTriangle size={14} className="text-stone-500" />
            <span className="text-xs text-stone-600">
              <span className="font-semibold">{conversionStats.expired}</span> {t("wooCommerceTab:konverteringerUtlopt")}
              {t("wooCommerceTab:reProsessering")}
            </span>
          </div>
          <button
            onClick={() => reprocessMutation.mutate()}
            disabled={reprocessMutation.isPending}
            className="px-3 py-1.5 text-xs font-medium bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50 flex items-center gap-1.5"
            data-testid="button-reprocess-expired"
          >
            <RefreshCw size={12} className={reprocessMutation.isPending ? "animate-spin" : ""} />
            {reprocessMutation.isPending ? "Prosesserer..." : t("wooCommerceTab:reProsesserUtloepte")}
          </button>
        </div>
      )}

      <div className="border border-stone-200 bg-white mb-6" data-testid="panel-pending-conversions">
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-200">
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <Zap size={15} className="text-stone-400" />
            Konverteringer ({filteredConversions.length})
          </h3>
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setConversionsPage(1); }}>
            <SelectTrigger className="w-[180px] rounded-none border-stone-200" data-testid="select-conversion-status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("wooCommerceTab:alleStatuser")}</SelectItem>
              <SelectItem value="pending">{t("wooCommerceTab:ventende")} ({conversionStats.pending})</SelectItem>
              <SelectItem value="fired">{t("wooCommerceTab:sendt")} ({conversionStats.fired})</SelectItem>
              <SelectItem value="expired">{t("wooCommerceTab:utlopt")} ({conversionStats.expired})</SelectItem>
              <SelectItem value="cancelled">{t("wooCommerceTab:kansellert")} ({conversionStats.cancelled})</SelectItem>
              <SelectItem value="fraud_blocked">{t("wooCommerceTab:fraudBlokkert")} ({conversionStats.fraudBlocked})</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">WooOrdre</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Svindelscore</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Opprettet</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Fyrte/Kansellert</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Grunn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredConversions.slice((conversionsPage - 1) * PAGE_SIZE, conversionsPage * PAGE_SIZE).map((conv) => {
                const statusCfg = conversionStatusConfig[conv.status || "pending"] || conversionStatusConfig.pending;
                return (
                  <tr key={conv.id} className={`transition-colors ${highlightOrderId && (conv.orderId === highlightOrderId || conv.wooOrderId === highlightOrderId) ? "bg-stone-50 ring-1 ring-inset ring-stone-300" : "hover:bg-stone-50"}`} data-testid={`row-conversion-${conv.id}`}>
                    <td className="py-2.5 px-4 font-medium text-stone-800">#{conv.wooOrderId || conv.orderId?.slice(0, 8) || "—"}</td>
                    <td className="py-2.5 px-4 text-center">
                      <span className={`px-2 py-0.5 text-[10px] font-semibold ${statusCfg.bg} ${statusCfg.color}`}>
                        {statusCfg.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      {conv.fraudScore !== null ? (
                        <span className={`font-semibold tabular-nums text-xs ${
                          conv.fraudScore > 60 ? "text-stone-500" : conv.fraudScore >= 30 ? "text-stone-500" : "text-[#D4AF37]"
                        }`}>{conv.fraudScore}</span>
                      ) : (
                        <span className="text-stone-500 text-xs">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-stone-600 text-xs">{formatDateTime(conv.createdAt)}</td>
                    <td className="py-2.5 px-4 text-stone-600 text-xs">
                      {conv.firedAt ? formatDateTime(conv.firedAt) : conv.cancelledAt ? formatDateTime(conv.cancelledAt) : "—"}
                    </td>
                    <td className="py-2.5 px-4 text-stone-500 text-xs max-w-[200px] truncate">{conv.cancelReason || "—"}</td>
                  </tr>
                );
              })}
              {filteredConversions.slice((conversionsPage - 1) * PAGE_SIZE, conversionsPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-stone-500">Ingen konverteringer funnet</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-stone-200 px-5 py-2">
          <PaginationControls currentPage={conversionsPage} totalItems={filteredConversions.length} pageSize={PAGE_SIZE} onPageChange={setConversionsPage} />
        </div>
      </div>

      <div className="border border-stone-200 bg-white" data-testid="panel-sync-log">
        <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <Database size={15} className="text-stone-500" />
            Synkroniseringslogg ({syncStats.total})
          </h3>
          <div className="flex items-center gap-4 text-xs text-stone-500">
            <span>Suksessrate: <span className={`font-bold ${syncStats.successRate >= 80 ? "text-[#D4AF37]" : syncStats.successRate >= 50 ? "text-stone-500" : "text-stone-500"}`}>{syncStats.successRate}%</span></span>
            <span>Behandlet: <span className="font-bold text-stone-700">{syncStats.totalProcessed}</span></span>
            {syncStats.totalErrors > 0 && <span>Feil: <span className="font-bold text-stone-500">{syncStats.totalErrors}</span></span>}
          </div>
        </div>

        <div className="divide-y divide-stone-100">
          {syncLogs.slice((syncPage - 1) * PAGE_SIZE, syncPage * PAGE_SIZE).map((log) => {
            const statusCfg = syncStatusConfig[log.status || "pending"] || syncStatusConfig.pending;
            const isExpanded = expandedSync === log.id;
            let errors: string[] = [];
            if (log.errors) {
              try {
                const parsed = JSON.parse(log.errors);
                errors = Array.isArray(parsed) ? parsed : [log.errors];
              } catch {
                errors = [log.errors];
              }
            }

            return (
              <div key={log.id} data-testid={`row-sync-${log.id}`}>
                <div className="px-5 py-3 flex items-center gap-4">
                  <div className={`w-1.5 h-8 shrink-0 ${log.status === "failed" ? "bg-stone-500" : log.status === "success" || log.status === "completed" ? "bg-[#D4AF37]" : "bg-stone-500"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-stone-800 text-sm">{log.syncType || "Webhook"}</span>
                      <span className={`px-2 py-0.5 text-[10px] font-semibold ${statusCfg.bg} ${statusCfg.color}`}>{statusCfg.label}</span>
                      {log.duration !== null && (
                        <span className="text-[10px] text-stone-500 bg-stone-100 px-1.5 py-0.5">{formatDuration(log.duration)}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-stone-500">
                      <span>{formatDateTime(log.startedAt)}</span>
                      <span>Behandlet: {log.recordsProcessed ?? 0}</span>
                      <span>Opprettet: {log.recordsCreated ?? 0}</span>
                      <span>Oppdatert: {log.recordsUpdated ?? 0}</span>
                      {errors.length > 0 && <span className="text-stone-500">{errors.length} feil</span>}
                    </div>
                  </div>
                  {errors.length > 0 && (
                    <button
                      onClick={() => setExpandedSync(isExpanded ? null : log.id)}
                      className="p-1 text-stone-500 hover:text-stone-700"
                      data-testid={`button-expand-sync-${log.id}`}
                    >
                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  )}
                </div>
                {isExpanded && errors.length > 0 && (
                  <div className="px-5 pb-3 pl-9">
                    <div className="bg-stone-50 border border-stone-200 p-3">
                      <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1.5">Feilmeldinger</p>
                      <div className="space-y-1">
                        {errors.map((err, i) => (
                          <p key={i} className="text-xs text-stone-600 font-mono break-all">{err}</p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {syncLogs.slice((syncPage - 1) * PAGE_SIZE, syncPage * PAGE_SIZE).length === 0 && (
            <div className="py-12 text-center text-stone-500">Ingen synkroniseringslogg</div>
          )}
        </div>
        <div className="border-t border-stone-200 px-5 py-2">
          <PaginationControls currentPage={syncPage} totalItems={syncLogs.length} pageSize={PAGE_SIZE} onPageChange={setSyncPage} />
        </div>
      </div>
    </div>
  );
}
