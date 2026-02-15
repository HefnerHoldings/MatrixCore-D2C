import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaginationControls } from "@/components/ui/pagination-controls";

interface HighRiskOrder {
  id: string;
  wooOrderId: string | null;
  firstName: string;
  lastName: string;
  phone: string;
  fraudScore: number;
  fraudFlags: string | null;
  fraudReviewed: boolean;
  status: string | null;
  orderValue: number | null;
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

const severityConfig: Record<string, { label: string; color: string; bg: string }> = {
  low: { label: "Lav", color: "text-green-700", bg: "bg-green-100" },
  medium: { label: "Medium", color: "text-yellow-700", bg: "bg-yellow-100" },
  high: { label: "Høy", color: "text-orange-700", bg: "bg-orange-100" },
  critical: { label: "Kritisk", color: "text-red-700", bg: "bg-red-100" },
};

function getFraudScoreColor(score: number) {
  if (score > 60) return { bar: "bg-red-500", text: "text-red-600" };
  if (score >= 30) return { bar: "bg-yellow-500", text: "text-yellow-600" };
  return { bar: "bg-green-500", text: "text-green-600" };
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
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FraudTab() {
  const queryClient = useQueryClient();
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [highRiskPage, setHighRiskPage] = useState(1);
  const [profilesPage, setProfilesPage] = useState(1);
  const PAGE_SIZE = 20;

  const aiMutation = useMutation({
    mutationFn: () =>
      fetch("/api/admin/ai/fraud-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      }).then((r) => r.json()),
    onSuccess: (data) => {
      setAiAnalysis(data.analysis);
    },
  });

  const { data: highRiskOrders = [] } = useQuery<HighRiskOrder[]>({
    queryKey: ["admin-fraud-high-risk"],
    queryFn: () => fetch("/api/admin/fraud/high-risk-orders?minScore=31").then((r) => r.json()),
  });

  const { data: fraudProfiles = [] } = useQuery<FraudProfile[]>({
    queryKey: ["admin-fraud-profiles"],
    queryFn: () => fetch("/api/admin/fraud/profiles?isActive=true&limit=100").then((r) => r.json()),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ orderId, action }: { orderId: string; action: "approve" | "reject" }) =>
      fetch(`/api/admin/fraud/review/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-fraud-high-risk"] });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) =>
      fetch(`/api/admin/fraud/deactivate/${id}`, { method: "POST" }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-fraud-profiles"] });
    },
  });

  const totalFlagged = highRiskOrders.length;
  const activeProfiles = fraudProfiles.filter((p) => p.isActive).length;
  const heldOrders = highRiskOrders.filter((o) => !o.fraudReviewed).length;
  const avgScore = highRiskOrders.length > 0
    ? Math.round(highRiskOrders.reduce((s, o) => s + o.fraudScore, 0) / highRiskOrders.length)
    : 0;

  const kpis = [
    { label: "Totalt flagget", value: totalFlagged, icon: AlertTriangle, color: "text-yellow-500" },
    { label: "Aktive profiler", value: activeProfiles, icon: ShieldAlert, color: "text-red-500" },
    { label: "Ordrer holdt", value: heldOrders, icon: Eye, color: "text-orange-500" },
    { label: "Gjennomsnitt score", value: avgScore, icon: Activity, color: "text-[#D4AF37]" },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-fraud-tab">
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Svindelovervåking</h2>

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

      <div className="flex flex-wrap gap-3 mb-6">
        <Button
          onClick={() => aiMutation.mutateAsync()}
          disabled={aiMutation.isPending}
          className="bg-[#D4AF37] hover:bg-[#B8962E] text-black font-medium"
          data-testid="button-generate-fraud-insights"
        >
          <Sparkles size={16} className="mr-2" />
          {aiMutation.isPending ? "Genererer..." : "Generer svindelanalyse"}
        </Button>
      </div>

      {aiAnalysis && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#1a1500]/50 border border-[#D4AF37]/30 rounded-lg p-4 mb-6"
          data-testid="panel-ai-fraud-insights"
        >
          <div className="flex items-center gap-2 mb-3">
            <Sparkles size={18} className="text-[#D4AF37]" />
            <h3 className="font-medium text-[#D4AF37] text-sm">AI Svindelanalyse</h3>
          </div>
          <div className="text-stone-300 text-sm whitespace-pre-wrap">{aiAnalysis}</div>
        </motion.div>
      )}

      <div className="bg-white rounded-xl p-6 shadow-sm mb-8" data-testid="panel-high-risk-orders">
        <h3 className="font-medium text-[#1C1C1C] mb-6 text-sm flex items-center gap-2">
          <AlertTriangle size={18} className="text-red-500" />
          Høyrisiko-ordrer
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Ordre</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kunde</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Telefon</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Score</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Flagg</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {highRiskOrders.slice((highRiskPage - 1) * PAGE_SIZE, highRiskPage * PAGE_SIZE).map((order) => {
                const scoreColors = getFraudScoreColor(order.fraudScore);
                const flags = parseFraudFlags(order.fraudFlags);
                return (
                  <tr key={order.id} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-high-risk-${order.id}`}>
                    <td className="py-3 font-medium text-stone-800">#{order.wooOrderId || order.id.slice(0, 8)}</td>
                    <td className="py-3 text-stone-700">{order.firstName} {order.lastName}</td>
                    <td className="py-3 text-stone-600">{order.phone}</td>
                    <td className="py-3">
                      <div className="flex flex-col items-center gap-1">
                        <span className={`font-bold tabular-nums ${scoreColors.text}`}>{order.fraudScore}</span>
                        <div className="w-16 h-1.5 bg-stone-100 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${scoreColors.bar}`} style={{ width: `${Math.min(order.fraudScore, 100)}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1">
                        {flags.some(f => f.toLowerCase().includes('vpn')) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-700 rounded-full" data-testid={`badge-vpn-${order.id}`}>
                            <Wifi size={12} /> VPN
                          </span>
                        )}
                        {flags.map((flag, i) => (
                          <span key={i} className="px-1.5 py-0.5 bg-red-50 text-red-600 text-xs rounded" data-testid={`tag-flag-${order.id}-${i}`}>
                            {flag}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 text-center">
                      {order.fraudReviewed ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">Gjennomgått</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">Venter</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {!order.fraudReviewed && (
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-green-600 border-green-200 hover:bg-green-50 h-7 px-2"
                            onClick={() => reviewMutation.mutate({ orderId: order.id, action: "approve" })}
                            disabled={reviewMutation.isPending}
                            data-testid={`approve-order-${order.id}`}
                          >
                            <CheckCircle size={14} className="mr-1" /> Godkjenn
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 border-red-200 hover:bg-red-50 h-7 px-2"
                            onClick={() => reviewMutation.mutate({ orderId: order.id, action: "reject" })}
                            disabled={reviewMutation.isPending}
                            data-testid={`reject-order-${order.id}`}
                          >
                            <XCircle size={14} className="mr-1" /> Avvis
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {highRiskOrders.slice((highRiskPage - 1) * PAGE_SIZE, highRiskPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-stone-400">
                    Ingen høyrisiko-ordrer
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={highRiskPage}
          totalItems={highRiskOrders.length}
          pageSize={PAGE_SIZE}
          onPageChange={setHighRiskPage}
        />
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="panel-fraud-profiles">
        <h3 className="font-medium text-[#1C1C1C] mb-6 text-sm flex items-center gap-2">
          <ShieldAlert size={18} className="text-[#D4AF37]" />
          Svindelprofiler
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Type</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Identifikator</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kilde</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Alvorlighet</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {fraudProfiles.slice((profilesPage - 1) * PAGE_SIZE, profilesPage * PAGE_SIZE).map((profile) => {
                const sev = severityConfig[profile.severity || "medium"] || severityConfig.medium;
                const identifier = profile.phone || profile.email || profile.ipAddress || profile.addressHash?.slice(0, 12) || "—";
                return (
                  <tr key={profile.id} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-profile-${profile.id}`}>
                    <td className="py-3 font-medium text-stone-800">{profile.riskType || "—"}</td>
                    <td className="py-3 text-stone-600 font-mono text-xs">{identifier}</td>
                    <td className="py-3 text-stone-600">{profile.source || "—"}</td>
                    <td className="py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${sev.bg} ${sev.color}`}>
                        {sev.label}
                      </span>
                    </td>
                    <td className="py-3 text-center">
                      {profile.isActive ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">Aktiv</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-500">Inaktiv</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {profile.isActive && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-stone-600 h-7 px-2"
                          onClick={() => deactivateMutation.mutate(profile.id)}
                          disabled={deactivateMutation.isPending}
                          data-testid={`deactivate-profile-${profile.id}`}
                        >
                          <Ban size={14} className="mr-1" /> Deaktiver
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {fraudProfiles.slice((profilesPage - 1) * PAGE_SIZE, profilesPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-stone-400">
                    Ingen aktive svindelprofiler
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={profilesPage}
          totalItems={fraudProfiles.length}
          pageSize={PAGE_SIZE}
          onPageChange={setProfilesPage}
        />
      </div>
    </motion.div>
  );
}
