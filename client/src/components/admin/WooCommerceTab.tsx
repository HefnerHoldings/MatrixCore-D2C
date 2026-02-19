import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { motion } from "framer-motion";
import {
  RefreshCw,
  Clock,
  CheckCircle,
  XCircle,
  ShieldAlert,
  Zap,
  AlertTriangle,
  Database,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PaginationControls } from "@/components/ui/pagination-controls";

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
  pending: { label: "Venter", color: "text-yellow-700", bg: "bg-yellow-100" },
  fired: { label: "Fired", color: "text-green-700", bg: "bg-green-100" },
  cancelled: { label: "Kansellert", color: "text-red-700", bg: "bg-red-100" },
  fraud_blocked: { label: "Fraud-blokkert", color: "text-red-700", bg: "bg-red-100" },
};

const syncStatusConfig: Record<string, { label: string; color: string; bg: string }> = {
  success: { label: "Vellykket", color: "text-green-700", bg: "bg-green-100" },
  completed: { label: "Fullført", color: "text-green-700", bg: "bg-green-100" },
  failed: { label: "Feilet", color: "text-red-700", bg: "bg-red-100" },
  running: { label: "Kjører", color: "text-blue-700", bg: "bg-blue-100" },
  pending: { label: "Venter", color: "text-yellow-700", bg: "bg-yellow-100" },
};

function formatDateTime(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null) {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function WooCommerceTab() {
  const [statusFilter, setStatusFilter] = useState("all");
  const [conversionsPage, setConversionsPage] = useState(1);
  const [syncPage, setSyncPage] = useState(1);
  const PAGE_SIZE = 20;

  const { data: syncLogs = [] } = useQuery<WooSyncLog[]>({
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

  const pendingCount = allConversions.filter((c) => c.status === "pending").length;
  const firedCount = allConversions.filter((c) => c.status === "fired").length;
  const cancelledCount = allConversions.filter((c) => c.status === "cancelled").length;
  const fraudBlockedCount = allConversions.filter((c) => c.status === "fraud_blocked").length;

  const kpis = [
    { label: "Ventende", value: pendingCount, icon: Clock, color: "text-yellow-500" },
    { label: "Fired", value: firedCount, icon: Zap, color: "text-green-500" },
    { label: "Kansellerte", value: cancelledCount, icon: XCircle, color: "text-red-500" },
    { label: "Fraud-blokkerte", value: fraudBlockedCount, icon: ShieldAlert, color: "text-red-600" },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-woocommerce-tab">
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">WooCommerce</h2>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              className="bg-white rounded-xl p-5 shadow-sm"
              data-testid={`card-kpi-${kpi.label.toLowerCase().replace(/\s/g, "-")}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">{kpi.label}</span>
                <Icon size={18} className={kpi.color} />
              </div>
              <p className="text-2xl font-bold text-[#1C1C1C]">{kpi.value}</p>
            </motion.div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm mb-8" data-testid="panel-pending-conversions">
        <div className="flex items-center justify-between mb-6">
          <h3 className="font-medium text-[#1C1C1C] text-sm flex items-center gap-2">
            <Zap size={18} className="text-[#D4AF37]" />
            Ventende konverteringer
          </h3>
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setConversionsPage(1); }}>
            <SelectTrigger className="w-[180px]" data-testid="select-conversion-status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle statuser</SelectItem>
              <SelectItem value="pending">Ventende</SelectItem>
              <SelectItem value="fired">Fired</SelectItem>
              <SelectItem value="cancelled">Kansellert</SelectItem>
              <SelectItem value="fraud_blocked">Fraud-blokkert</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">WooOrdre</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Svindelscore</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Opprettet</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Fyrte/Kansellert</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Grunn</th>
              </tr>
            </thead>
            <tbody>
              {filteredConversions.slice((conversionsPage - 1) * PAGE_SIZE, conversionsPage * PAGE_SIZE).map((conv) => {
                const statusCfg = conversionStatusConfig[conv.status || "pending"] || conversionStatusConfig.pending;
                return (
                  <tr key={conv.id} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-conversion-${conv.id}`}>
                    <td className="py-3 font-medium text-stone-800">#{conv.wooOrderId || conv.orderId?.slice(0, 8) || "—"}</td>
                    <td className="py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusCfg.bg} ${statusCfg.color}`}>
                        {statusCfg.label}
                      </span>
                    </td>
                    <td className="py-3 text-center">
                      {conv.fraudScore !== null ? (
                        <span className={`font-semibold tabular-nums ${
                          conv.fraudScore > 60 ? "text-red-600" : conv.fraudScore >= 30 ? "text-yellow-600" : "text-green-600"
                        }`}>{conv.fraudScore}</span>
                      ) : (
                        <span className="text-stone-400">—</span>
                      )}
                    </td>
                    <td className="py-3 text-stone-600 text-xs">{formatDateTime(conv.createdAt)}</td>
                    <td className="py-3 text-stone-600 text-xs">
                      {conv.firedAt ? formatDateTime(conv.firedAt) : conv.cancelledAt ? formatDateTime(conv.cancelledAt) : "—"}
                    </td>
                    <td className="py-3 text-stone-500 text-xs max-w-[200px] truncate">{conv.cancelReason || "—"}</td>
                  </tr>
                );
              })}
              {filteredConversions.slice((conversionsPage - 1) * PAGE_SIZE, conversionsPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-stone-400">
                    Ingen konverteringer funnet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={conversionsPage}
          totalItems={filteredConversions.length}
          pageSize={PAGE_SIZE}
          onPageChange={setConversionsPage}
        />
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="panel-sync-log">
        <h3 className="font-medium text-[#1C1C1C] mb-6 text-sm flex items-center gap-2">
          <Database size={18} className="text-[#D4AF37]" />
          Synkroniseringslogg
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Type</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Behandlet</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Opprettet</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Oppdatert</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Feil</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Tidspunkt</th>
              </tr>
            </thead>
            <tbody>
              {syncLogs.slice((syncPage - 1) * PAGE_SIZE, syncPage * PAGE_SIZE).map((log) => {
                const statusCfg = syncStatusConfig[log.status || "pending"] || syncStatusConfig.pending;
                let errorCount = 0;
                if (log.errors) {
                  try {
                    const parsed = JSON.parse(log.errors);
                    errorCount = Array.isArray(parsed) ? parsed.length : 1;
                  } catch {
                    errorCount = log.errors ? 1 : 0;
                  }
                }
                return (
                  <tr key={log.id} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-sync-${log.id}`}>
                    <td className="py-3 font-medium text-stone-800">{log.syncType || "—"}</td>
                    <td className="py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusCfg.bg} ${statusCfg.color}`}>
                        {statusCfg.label}
                      </span>
                    </td>
                    <td className="py-3 text-right text-stone-700 tabular-nums">{log.recordsProcessed ?? 0}</td>
                    <td className="py-3 text-right text-stone-700 tabular-nums">{log.recordsCreated ?? 0}</td>
                    <td className="py-3 text-right text-stone-700 tabular-nums">{log.recordsUpdated ?? 0}</td>
                    <td className="py-3 text-right">
                      {errorCount > 0 ? (
                        <span className="text-red-600 font-medium tabular-nums">{errorCount}</span>
                      ) : (
                        <span className="text-stone-400">0</span>
                      )}
                    </td>
                    <td className="py-3 text-stone-500 text-xs">{formatDateTime(log.startedAt)}</td>
                  </tr>
                );
              })}
              {syncLogs.slice((syncPage - 1) * PAGE_SIZE, syncPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-stone-400">
                    Ingen synkroniseringslogg
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={syncPage}
          totalItems={syncLogs.length}
          pageSize={PAGE_SIZE}
          onPageChange={setSyncPage}
        />
      </div>
    </motion.div>
  );
}
