import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  Webhook,
  AlertTriangle,
  CheckCircle,
  Clock,
  ShieldAlert,
  Activity,
  Zap,
  Database,
  Eye,
  ShoppingCart,
  Image,
} from "lucide-react";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";
import { JobsPanel } from "@/components/admin/JobsPanel";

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

interface HighRiskOrder {
  id: string;
  fraudScore: number;
  fraudReviewed: boolean;
  orderValue: number | null;
}

interface ImageLogEntry {
  id: string;
  articleId: string;
  motifCategory: string;
  prompt: string;
  method: string;
  imageUrl: string | null;
  aiDescription: string | null;
  imageType: string | null;
  createdAt: string;
}

const MOTIF_LABELS: Record<string, string> = {
  strand_kyst: "Strand/kyst",
  basseng_spa: "Basseng/spa",
  aktiv_utendors: "Aktiv utendørs",
  mat_ingredienser: "Mat/ingredienser",
  livsstil_venner: "Livsstil/venner",
  morgenrutine_bad: "Morgenrutine/bad",
  natur_solnedgang: "Natur/solnedgang",
  tanning_sol: "Tanning/sol",
};

interface DriftDashboardProps {
  onExpand: (view: string) => void;
  onNavigate?: (tab: string, filter?: { search: string }) => void;
}

const syncStatusConfig: Record<string, { label: string; color: string }> = {
  success: { label: "Vellykket", color: "text-stone-700" },
  completed: { label: "Fullført", color: "text-stone-700" },
  failed: { label: "Feilet", color: "text-stone-600" },
  running: { label: "Kjører", color: "text-stone-700" },
  pending: { label: "Venter", color: "text-stone-600" },
};

function formatDateTime(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function DriftDashboard({ onExpand, onNavigate }: DriftDashboardProps) {
  const { data: syncLogs = [] } = useQuery<WooSyncLog[]>({
    queryKey: ["admin-woo-sync-log"],
    queryFn: () => apiRequest<WooSyncLog[]>("/api/admin/woo/sync-log?limit=50"),
  });

  const { data: allConversions = [] } = useQuery<PendingConversion[]>({
    queryKey: ["admin-conversions-pending"],
    queryFn: () => apiRequest<PendingConversion[]>("/api/admin/conversions/pending"),
  });

  const { data: highRiskOrders = [] } = useQuery<HighRiskOrder[]>({
    queryKey: ["admin-fraud-high-risk"],
    queryFn: () => apiRequest<HighRiskOrder[]>("/api/admin/fraud/high-risk-orders?minScore=31"),
  });

  const { data: imageLogs = [] } = useQuery<ImageLogEntry[]>({
    queryKey: ["admin-image-log"],
    queryFn: () => apiRequest<ImageLogEntry[]>("/api/admin/image-log?limit=20"),
  });

  const imageLogStats = useMemo(() => {
    const total = imageLogs.length;
    const aiCount = imageLogs.filter(l => l.method === "ai").length;
    const pexelsCount = imageLogs.filter(l => l.method === "pexels").length;
    const categoryCounts = new Map<string, number>();
    imageLogs.forEach(l => {
      categoryCounts.set(l.motifCategory, (categoryCounts.get(l.motifCategory) || 0) + 1);
    });
    const uniqueCategories = categoryCounts.size;
    return { total, aiCount, pexelsCount, uniqueCategories };
  }, [imageLogs]);

  const syncStats = useMemo(() => {
    const total = syncLogs.length;
    const successful = syncLogs.filter(l => l.status === "success" || l.status === "completed").length;
    const failed = syncLogs.filter(l => l.status === "failed").length;
    const successRate = total > 0 ? Math.round((successful / total) * 100) : 0;
    return { total, successful, failed, successRate };
  }, [syncLogs]);

  const conversionStats = useMemo(() => {
    const pending = allConversions.filter(c => c.status === "pending").length;
    const fired = allConversions.filter(c => c.status === "fired").length;
    const total = allConversions.length;
    const fireRate = total > 0 ? Math.round((fired / total) * 100) : 0;
    return { pending, fired, total, fireRate };
  }, [allConversions]);

  const fraudStats = useMemo(() => {
    const heldOrders = highRiskOrders.filter(o => !o.fraudReviewed);
    const totalHeldValue = heldOrders.reduce((sum, o) => sum + (o.orderValue || 0), 0);
    const critical = highRiskOrders.filter(o => o.fraudScore >= 31).length;
    return { held: heldOrders.length, totalHeldValue, critical };
  }, [highRiskOrders]);

  const systemOk = syncStats.failed === 0 && fraudStats.held === 0;

  const lastSync = syncLogs.length > 0 ? syncLogs[0] : null;
  const lastSyncStatus = lastSync ? syncStatusConfig[lastSync.status || "pending"] : null;

  return (
    <div data-testid="panel-drift-dashboard">
      <div className="mb-5">
        <div className="flex items-center gap-2.5 mb-1">
          <Webhook size={20} className="text-[#D4AF37]" />
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Drift</h2>
        </div>
        <p className="text-xs text-stone-500 mb-4">Systemstatus, WooCommerce-synkronisering og svindelbeskyttelse.</p>
        <div className="flex items-center gap-1 flex-wrap">
          {[
            { label: "WooCommerce", icon: <Database size={12} />, view: "woocommerce" },
            { label: "Svindelmotor", icon: <ShieldAlert size={12} />, view: "svindel" },
          ].map(link => (
            <button
              key={link.view}
              onClick={() => onExpand(link.view)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 bg-white transition-colors"
              data-testid={`quicklink-${link.view}`}
            >
              {link.icon}
              {link.label}
            </button>
          ))}
        </div>
      </div>

      <MiniKPIStripe
        items={[
          {
            label: "Systemstatus",
            value: systemOk ? "OK" : "Krever oppmerksomhet",
            icon: systemOk ? <CheckCircle size={14} /> : <AlertTriangle size={14} />,
          },
          {
            label: "WooCommerce synk",
            value: `${syncStats.successRate}%`,
            icon: <Database size={14} />,
          },
          {
            label: "Ventende konv.",
            value: conversionStats.pending,
            icon: <Clock size={14} />,
          },
          {
            label: "Svindel holdt",
            value: fraudStats.held,
            icon: <ShieldAlert size={14} />,
          },
        ]}
      />

      <DashboardSection
        title="WooCommerce"
        description="Ordresynkronisering, konverteringshendelser og synklogg"
        icon={<Webhook size={16} />}
        onExpand={() => onExpand("woocommerce")}
        badge={syncStats.failed > 0 ? `${syncStats.failed} feil` : undefined}
        delay={0.05}
        testId="section-woocommerce"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-4 text-sm">
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Siste 50 synk</span>
              <span className="font-semibold text-stone-900">{syncStats.total}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Vellykket</span>
              <span className="font-semibold text-stone-700">{syncStats.successful}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Feilet</span>
              <span className={`font-semibold ${syncStats.failed > 0 ? "text-stone-500" : "text-stone-900"}`}>{syncStats.failed}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Suksessrate</span>
              <span className={`font-semibold ${syncStats.successRate >= 80 ? "text-stone-700" : syncStats.successRate >= 50 ? "text-stone-500" : "text-stone-500"}`}>{syncStats.successRate}%</span>
            </div>
          </div>

          {lastSync && (
            <div className="border border-stone-100 bg-stone-50 px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-stone-600">
                <span className="font-medium">{lastSync.syncType || "Webhook"}</span>
                <span className={`px-1.5 py-0.5 text-[10px] font-semibold ${lastSyncStatus?.color || "text-stone-600"} bg-white border border-stone-200`}>
                  {lastSyncStatus?.label || lastSync.status}
                </span>
              </div>
              <span className="text-[10px] text-stone-500">{formatDateTime(lastSync.startedAt)}</span>
            </div>
          )}

          <div className="flex items-center gap-4 text-xs text-stone-500">
            <span className="flex items-center gap-1"><Zap size={10} /> Konverteringer: {conversionStats.total}</span>
            <span>Sendt: {conversionStats.fired}</span>
            <span>Ventende: {conversionStats.pending}</span>
            <span>Sendingsrate: <span className={`font-bold ${conversionStats.fireRate >= 70 ? "text-[#D4AF37]" : conversionStats.fireRate >= 40 ? "text-stone-500" : "text-stone-500"}`}>{conversionStats.fireRate}%</span></span>
          </div>
        </div>
      </DashboardSection>

      <DashboardSection
        title="Svindelmotor"
        description="Automatisk svindeldeteksjon med 31-poengs terskel"
        icon={<ShieldAlert size={16} />}
        onExpand={() => onExpand("svindel")}
        badge={fraudStats.held > 0 ? `${fraudStats.held} venter` : undefined}
        delay={0.1}
        testId="section-fraud"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Venter godkjenning</span>
              <span className={`font-semibold ${fraudStats.held > 0 ? "text-stone-500" : "text-stone-900"}`}>{fraudStats.held}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Holdt verdi</span>
              <span className="font-semibold text-stone-900">{formatKr(fraudStats.totalHeldValue)}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Kritisk (≥31)</span>
              <span className={`font-semibold ${fraudStats.critical > 0 ? "text-stone-500" : "text-stone-900"}`}>{fraudStats.critical}</span>
            </div>
          </div>

          {fraudStats.held > 0 && (
            <div className="border border-stone-100 bg-stone-50/50 px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs">
                <Eye size={12} className="text-stone-500" />
                <span className="text-stone-600 font-medium">{fraudStats.held} ordrer venter på manuell gjennomgang</span>
              </div>
              <button
                onClick={() => onExpand("svindel")}
                className="text-[11px] font-medium text-stone-500 hover:text-stone-700 transition-colors"
                data-testid="btn-review-fraud"
              >
                Gjennomgå →
              </button>
            </div>
          )}
        </div>
      </DashboardSection>

      <DashboardSection
        title="Bildeoversikt"
        description="Automatisk genererte artikkelbilder med motivkategori og variasjon"
        icon={<Image size={16} />}
        delay={0.15}
        testId="section-image-log"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-4 text-sm">
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Totalt</span>
              <span className="font-semibold text-stone-900">{imageLogStats.total}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">AI-generert</span>
              <span className="font-semibold text-stone-700">{imageLogStats.aiCount}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Pexels</span>
              <span className="font-semibold text-stone-900">{imageLogStats.pexelsCount}</span>
            </div>
            <div>
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Kategorier</span>
              <span className="font-semibold text-stone-900">{imageLogStats.uniqueCategories}/8</span>
            </div>
          </div>

          {imageLogs.length > 0 && (
            <div className="border border-stone-100 overflow-hidden">
              <table className="w-full text-xs" data-testid="table-image-log">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-100">
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Artikkel</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Kategori</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Metode</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Type</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Beskrivelse</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-stone-600">Tidspunkt</th>
                  </tr>
                </thead>
                <tbody>
                  {imageLogs.slice(0, 10).map(log => (
                    <tr key={log.id} className="border-b border-stone-50 hover:bg-stone-50/50" data-testid={`row-image-log-${log.id}`}>
                      <td className="px-2 py-1.5">
                        <span
                          className="text-[10px] font-medium text-stone-700 cursor-pointer hover:text-[#D4AF37] truncate block max-w-[100px]"
                          title={log.articleId}
                          onClick={() => onNavigate?.("content", { search: log.articleId })}
                          data-testid={`link-article-${log.articleId}`}
                        >
                          {log.articleId.substring(0, 8)}...
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold bg-stone-50 text-stone-700 border border-stone-200">
                          {MOTIF_LABELS[log.motifCategory] || log.motifCategory}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className={`text-[10px] font-medium ${log.method === "ai" ? "text-stone-600" : "text-[#D4AF37]"}`}>
                          {log.method === "ai" ? "AI" : "Pexels"}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-stone-600">{log.imageType || "kontekstuelt"}</td>
                      <td className="px-2 py-1.5 text-stone-500 max-w-[180px] truncate" title={log.aiDescription || log.prompt}>
                        {(log.aiDescription || log.prompt).substring(0, 50)}...
                      </td>
                      <td className="px-2 py-1.5 text-stone-500 whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {imageLogs.length === 0 && (
            <div className="text-xs text-stone-400 text-center py-4">
              Ingen bilder logget ennå. Bildene logges automatisk ved artikkelgenerering.
            </div>
          )}
        </div>
      </DashboardSection>

      <DashboardSection title="Bakgrunnsjobber" icon={<Clock size={16} />}>
        <JobsPanel />
      </DashboardSection>
    </div>
  );
}
