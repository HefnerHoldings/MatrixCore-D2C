import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  Webhook,
  AlertTriangle,
  CheckCircle,
  Clock,
  ShieldAlert,
  Database,
  Eye,
  Zap,
  RefreshCw,
  TrendingUp,
  Sparkles,
} from "lucide-react";
import { useCancellationAiSummary, useTriggerCancellationAiSummary } from "@/hooks/useAdminApi";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";
import { JobsPanel } from "@/components/admin/JobsPanel";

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

interface ConversionSummary {
  pending: number;
  fired: number;
  failed: number;
  cancelled: number;
  expired: number;
  fraud_blocked: number;
  total: number;
}

interface HighRiskOrder {
  id: string;
  fraudScore: number;
  fraudReviewed: boolean;
  orderValue: number | null;
}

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

type WindowKey = "24h" | "7d" | "30d";
type Granularity = "hour" | "day";

const WINDOW_OPTIONS: { key: WindowKey; label: string; hours: number; granularity: Granularity }[] = [
  { key: "24h", label: "Siste 24 t", hours: 24, granularity: "hour" },
  { key: "7d", label: "Siste 7 d", hours: 24 * 7, granularity: "day" },
  { key: "30d", label: "Siste 30 d", hours: 24 * 30, granularity: "day" },
];

interface SyncTrendBucket {
  bucket: string;
  total: number;
  successful: number;
  failed: number;
}

interface SyncTrendResponse {
  since: string;
  granularity: Granularity;
  buckets: SyncTrendBucket[];
}

const DEFAULT_STALE_SYNC_HOURS = 2;
const DEFAULT_FAILURE_RATE_THRESHOLD = 0.2;
const REFETCH_INTERVAL_MS = 30_000;

interface SiteSettingsResponse {
  driftStaleSyncHours?: string | null;
  driftFailureRateThreshold?: string | null;
  [key: string]: string | null | undefined;
}

function parseStaleSyncHours(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_STALE_SYNC_HOURS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_STALE_SYNC_HOURS;
}

function parseFailureRateThreshold(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_FAILURE_RATE_THRESHOLD;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_FAILURE_RATE_THRESHOLD;
  return Math.min(1, n / 100);
}

function formatDateTime(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function formatRelative(dateStr: string | null): string {
  if (!dateStr) return "aldri";
  const ts = new Date(dateStr).getTime();
  if (!Number.isFinite(ts)) return "ukjent";
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return "nå";
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return "nå";
  if (min < 60) return `for ${min} min siden`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `for ${hours} t siden`;
  const days = Math.floor(hours / 24);
  return `for ${days} d siden`;
}

export function DriftDashboard({ onExpand, onNavigate }: DriftDashboardProps) {
  const { t } = useTranslation();
  const [windowKey, setWindowKey] = useState<WindowKey>("24h");

  const churnSummaryQuery = useCancellationAiSummary();
  const triggerChurnSummary = useTriggerCancellationAiSummary();
  const windowOpt = useMemo(
    () => WINDOW_OPTIONS.find(w => w.key === windowKey)!,
    [windowKey],
  );
  const sinceIso = useMemo(() => {
    return new Date(Date.now() - windowOpt.hours * 60 * 60 * 1000).toISOString();
  }, [windowOpt]);

  const siteSettingsQuery = useQuery<SiteSettingsResponse>({
    queryKey: ["site-settings"],
    queryFn: () => apiRequest<SiteSettingsResponse>("/api/admin/site-settings"),
    staleTime: 60_000,
  });
  const staleSyncHours = parseStaleSyncHours(siteSettingsQuery.data?.driftStaleSyncHours);
  const failureRateThreshold = parseFailureRateThreshold(siteSettingsQuery.data?.driftFailureRateThreshold);

  const syncQuery = useQuery<WooSyncLog[]>({
    queryKey: ["admin-woo-sync-log", sinceIso],
    queryFn: () => apiRequest<WooSyncLog[]>(`/api/admin/woo/sync-log?limit=100&since=${encodeURIComponent(sinceIso)}`),
    refetchInterval: REFETCH_INTERVAL_MS,
  });

  const syncTrendQuery = useQuery<SyncTrendResponse>({
    queryKey: ["admin-woo-sync-trend", sinceIso, windowOpt.granularity],
    queryFn: () =>
      apiRequest<SyncTrendResponse>(
        `/api/admin/woo/sync-trend?since=${encodeURIComponent(sinceIso)}&granularity=${windowOpt.granularity}`,
      ),
    refetchInterval: REFETCH_INTERVAL_MS,
  });

  const lastSuccessfulSyncQuery = useQuery<WooSyncLog[]>({
    queryKey: ["admin-woo-sync-log-last-success"],
    queryFn: () => apiRequest<WooSyncLog[]>(`/api/admin/woo/sync-log?limit=50`),
    refetchInterval: REFETCH_INTERVAL_MS,
  });

  const conversionQuery = useQuery<ConversionSummary>({
    queryKey: ["admin-conversions-summary", sinceIso],
    queryFn: () => apiRequest<ConversionSummary>(`/api/admin/conversions/summary?since=${encodeURIComponent(sinceIso)}`),
    refetchInterval: REFETCH_INTERVAL_MS,
  });

  const fraudQuery = useQuery<HighRiskOrder[]>({
    queryKey: ["admin-fraud-high-risk", sinceIso],
    queryFn: () => apiRequest<HighRiskOrder[]>(`/api/admin/fraud/high-risk-orders?minScore=31&since=${encodeURIComponent(sinceIso)}`),
    refetchInterval: REFETCH_INTERVAL_MS,
  });

  const syncLogs = syncQuery.data ?? [];
  const allRecentSyncs = lastSuccessfulSyncQuery.data ?? [];
  const conversionSummary = conversionQuery.data;
  const highRiskOrders = fraudQuery.data ?? [];

  const syncStats = useMemo(() => {
    const total = syncLogs.length;
    if (total === 0) {
      return { total: 0, successful: 0, failed: 0, successRate: null as number | null, hasData: false };
    }
    const successful = syncLogs.filter(l => l.status === "success" || l.status === "completed").length;
    const failed = syncLogs.filter(l => l.status === "failed").length;
    const successRate = Math.round((successful / total) * 100);
    return { total, successful, failed, successRate, hasData: true };
  }, [syncLogs]);

  const conversionStats = useMemo(() => {
    if (!conversionSummary) {
      return {
        pending: 0,
        fired: 0,
        failed: 0,
        fireRate: null as number | null,
        hasData: false,
        cancelled: 0,
        expired: 0,
        fraudBlocked: 0,
        total: 0,
      };
    }
    const { pending, fired, failed, cancelled, expired, fraud_blocked, total } = conversionSummary;
    const denom = fired + pending + failed;
    const fireRate = denom > 0 ? Math.round((fired / denom) * 100) : null;
    return {
      pending,
      fired,
      failed,
      fireRate,
      hasData: total > 0,
      cancelled,
      expired,
      fraudBlocked: fraud_blocked,
      total,
    };
  }, [conversionSummary]);

  const fraudStats = useMemo(() => {
    const heldOrders = highRiskOrders.filter(o => !o.fraudReviewed);
    const heldWithValue = heldOrders.filter(o => typeof o.orderValue === "number" && o.orderValue > 0);
    const heldWithoutValue = heldOrders.length - heldWithValue.length;
    const totalHeldValue = heldWithValue.reduce((sum, o) => sum + (o.orderValue || 0), 0);
    const veryHighRisk = highRiskOrders.filter(o => o.fraudScore >= 60).length;
    return {
      held: heldOrders.length,
      heldWithValue: heldWithValue.length,
      heldWithoutValue,
      totalHeldValue,
      veryHighRisk,
      hasData: highRiskOrders.length > 0 || heldOrders.length > 0,
    };
  }, [highRiskOrders]);

  const trendData = useMemo(() => {
    const buckets = syncTrendQuery.data?.buckets ?? [];
    const granularity = syncTrendQuery.data?.granularity ?? windowOpt.granularity;
    if (buckets.length === 0) {
      return { points: [], avgFailureRate: null as number | null, deltaFailureRate: null as number | null, totalSyncs: 0 };
    }
    const points = buckets.map(b => {
      const ts = new Date(b.bucket).getTime();
      const successRate = b.total > 0 ? Math.round((b.successful / b.total) * 100) : null;
      const failureRate = b.total > 0 ? Math.round((b.failed / b.total) * 100) : null;
      return {
        ts,
        bucket: b.bucket,
        label:
          granularity === "hour"
            ? new Date(ts).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })
            : new Date(ts).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" }),
        total: b.total,
        successful: b.successful,
        failed: b.failed,
        successRate,
        failureRate,
      };
    });
    const totalSyncs = buckets.reduce((s, b) => s + b.total, 0);
    const totalFailed = buckets.reduce((s, b) => s + b.failed, 0);
    const avgFailureRate = totalSyncs > 0 ? Math.round((totalFailed / totalSyncs) * 100) : null;
    let deltaFailureRate: number | null = null;
    if (points.length >= 4) {
      const half = Math.floor(points.length / 2);
      const first = points.slice(0, half);
      const second = points.slice(half);
      const firstTotal = first.reduce((s, p) => s + p.total, 0);
      const secondTotal = second.reduce((s, p) => s + p.total, 0);
      if (firstTotal > 0 && secondTotal > 0) {
        const firstFail = first.reduce((s, p) => s + p.failed, 0);
        const secondFail = second.reduce((s, p) => s + p.failed, 0);
        const firstRate = (firstFail / firstTotal) * 100;
        const secondRate = (secondFail / secondTotal) * 100;
        deltaFailureRate = Math.round((secondRate - firstRate) * 10) / 10;
      }
    }
    return { points, avgFailureRate, deltaFailureRate, totalSyncs };
  }, [syncTrendQuery.data, windowOpt.granularity]);

  const lastSync = syncLogs.length > 0 ? syncLogs[0] : null;
  const lastSyncStatus = lastSync ? syncStatusConfig[lastSync.status || "pending"] : null;
  const lastSuccessfulSync = useMemo(() => {
    return allRecentSyncs.find(l => (l.status === "success" || l.status === "completed") && l.startedAt) || null;
  }, [allRecentSyncs]);
  const lastSuccessfulSyncAgeMs = lastSuccessfulSync?.startedAt
    ? Date.now() - new Date(lastSuccessfulSync.startedAt).getTime()
    : null;
  const syncIsStale = lastSuccessfulSyncAgeMs !== null && lastSuccessfulSyncAgeMs > staleSyncHours * 60 * 60 * 1000;
  const syncNeverRan = lastSuccessfulSync === null && lastSuccessfulSyncQuery.isSuccess && allRecentSyncs.length === 0;

  const failureRate = syncStats.hasData ? syncStats.failed / Math.max(syncStats.total, 1) : 0;
  const anyQueryError = syncQuery.isError || conversionQuery.isError || fraudQuery.isError || lastSuccessfulSyncQuery.isError;
  const systemHasFailure = syncStats.hasData && (failureRate >= failureRateThreshold || syncStats.failed > 0);
  const systemStatus: { label: string; ok: boolean; warn: boolean } = anyQueryError
    ? { label: "Henter data feilet", ok: false, warn: true }
    : syncNeverRan
      ? { label: "Ingen synk kjørt", ok: false, warn: true }
      : syncIsStale
        ? { label: "Synk er forsinket", ok: false, warn: true }
        : systemHasFailure
          ? { label: "Synkfeil", ok: false, warn: true }
          : { label: "OK", ok: true, warn: false };

  const lastSyncLabel = lastSuccessfulSyncQuery.isLoading
    ? "…"
    : lastSuccessfulSync
      ? formatRelative(lastSuccessfulSync.startedAt)
      : syncNeverRan
        ? "aldri"
        : "—";

  return (
    <div data-testid="panel-drift-dashboard">
      <div className="mb-5">
        <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Webhook size={20} className="text-[#D4AF37]" />
            <h2 className="text-xl font-bold text-stone-900 tracking-tight">Drift</h2>
          </div>
          <div className="flex items-center gap-1 border border-stone-200 bg-white" data-testid="window-selector">
            {WINDOW_OPTIONS.map(opt => (
              <button
                key={opt.key}
                onClick={() => setWindowKey(opt.key)}
                className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  windowKey === opt.key
                    ? "bg-[#D4AF37] text-white"
                    : "text-stone-500 hover:text-stone-800"
                }`}
                data-testid={`btn-window-${opt.key}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-stone-500 mb-1">Systemstatus, WooCommerce-synkronisering og svindelbeskyttelse.</p>
        <p className="text-[10px] text-stone-400 mb-4" data-testid="text-drift-thresholds">
          Terskler: forsinket synk &gt; {staleSyncHours} t · feilrate ≥ {Math.round(failureRateThreshold * 100)}%. Justeres i Innstillinger → Drift-terskler.
        </p>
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

      {anyQueryError && (
        <div
          className="border border-stone-300 bg-stone-50 px-3 py-2 mb-4 flex items-center gap-2 text-xs text-stone-700"
          data-testid="banner-drift-error"
        >
          <AlertTriangle size={14} className="text-stone-600" />
          <span>{"En eller flere driftspørringer feilet. Tallene kan være ufullstendige."}</span>
        </div>
      )}

      <MiniKPIStripe
        items={[
          {
            label: "Systemstatus",
            value: systemStatus.label,
            icon: systemStatus.ok ? <CheckCircle size={14} /> : <AlertTriangle size={14} />,
          },
          {
            label: "Siste synk",
            value: lastSyncLabel,
            icon: <RefreshCw size={14} />,
          },
          {
            label: "Ventende konv.",
            value: conversionQuery.isError ? "—" : conversionStats.pending,
            icon: <Clock size={14} />,
          },
          {
            label: "Svindel holdt",
            value: fraudQuery.isError ? "—" : fraudStats.held,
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
          {syncQuery.isError ? (
            <div className="text-xs text-stone-600 border border-stone-200 bg-stone-50 px-3 py-2" data-testid="error-sync-stats">
              Kunne ikke hente synkroniseringslogg.
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-4 text-sm">
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Synker i vinduet</span>
                <span className="font-semibold text-stone-900">{syncQuery.isLoading ? "…" : syncStats.total}</span>
              </div>
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Vellykket</span>
                <span className="font-semibold text-stone-700">{syncStats.hasData ? syncStats.successful : "—"}</span>
              </div>
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Feilet</span>
                <span className={`font-semibold ${syncStats.failed > 0 ? "text-stone-500" : "text-stone-900"}`}>
                  {syncStats.hasData ? syncStats.failed : "—"}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Suksessrate</span>
                <span
                  className={`font-semibold ${
                    syncStats.successRate === null
                      ? "text-stone-400"
                      : syncStats.successRate >= 80
                        ? "text-stone-700"
                        : "text-stone-500"
                  }`}
                  data-testid="text-sync-success-rate"
                >
                  {syncStats.successRate === null ? "—" : `${syncStats.successRate}%`}
                </span>
              </div>
            </div>
          )}

          <div className="border border-stone-100 bg-stone-50/40 px-3 py-2.5" data-testid="chart-sync-trend-wrapper">
            <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
                <TrendingUp size={11} />
                <span>Feilrate over tid ({windowOpt.granularity === "hour" ? "per time" : "per dag"})</span>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500">
                <span data-testid="text-trend-avg-failure">
                  Snitt:{" "}
                  <span className="font-semibold text-stone-700">
                    {trendData.avgFailureRate === null ? "—" : `${trendData.avgFailureRate}%`}
                  </span>
                </span>
                {trendData.deltaFailureRate !== null && (
                  <span data-testid="text-trend-delta-failure">
                    Endring:{" "}
                    <span
                      className={`font-semibold ${
                        trendData.deltaFailureRate > 1
                          ? "text-stone-900"
                          : trendData.deltaFailureRate < -1
                            ? "text-stone-700"
                            : "text-stone-500"
                      }`}
                    >
                      {trendData.deltaFailureRate > 0 ? "+" : ""}
                      {trendData.deltaFailureRate} pp
                    </span>
                  </span>
                )}
              </div>
            </div>
            {syncTrendQuery.isError ? (
              <div className="text-xs text-stone-500 italic py-6 text-center" data-testid="error-sync-trend">
                Kunne ikke hente trenddata.
              </div>
            ) : syncTrendQuery.isLoading ? (
              <div className="text-xs text-stone-400 italic py-6 text-center">Laster trend…</div>
            ) : trendData.points.length === 0 ? (
              <div className="text-xs text-stone-400 italic py-6 text-center" data-testid="empty-sync-trend">
                Ingen synker registrert i valgt tidsvindu.
              </div>
            ) : (
              <div className="h-20" data-testid="chart-sync-trend">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData.points} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 9, fill: "#78716c" }}
                      axisLine={{ stroke: "#e7e5e4" }}
                      tickLine={false}
                      interval="preserveStartEnd"
                      minTickGap={20}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 9, fill: "#78716c" }}
                      axisLine={false}
                      tickLine={false}
                      width={28}
                      tickFormatter={(v: number) => `${v}%`}
                    />
                    <ReferenceLine
                      y={Math.round(failureRateThreshold * 100)}
                      stroke="#d6d3d1"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                    <RechartsTooltip
                      contentStyle={{
                        background: "#ffffff",
                        border: "1px solid #e7e5e4",
                        fontSize: 11,
                        padding: "6px 8px",
                      }}
                      labelStyle={{ color: "#44403c", fontWeight: 600, marginBottom: 2 }}
                      formatter={(value: any, name: any, item: any) => {
                        if (name === "Feilrate") {
                          const p = item?.payload;
                          return [
  t("driftDashboard.valuePFailed0P", { value: value, p_failed__0: p?.failed ?? 0, p_total__0: p?.total ?? 0 }),
                            "Feilrate",
                          ];
                        }
                        return [value, name];
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="failureRate"
                      name="Feilrate"
                      stroke="#D4AF37"
                      strokeWidth={1.75}
                      dot={{ r: 2, fill: "#D4AF37" }}
                      activeDot={{ r: 4 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {lastSync && (
            <div className="border border-stone-100 bg-stone-50 px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-stone-600">
                <span className="font-medium">{lastSync.syncType || "Ukjent"}</span>
                <span className={`px-1.5 py-0.5 text-[10px] font-semibold ${lastSyncStatus?.color || "text-stone-600"} bg-white border border-stone-200`}>
                  {lastSyncStatus?.label || lastSync.status}
                </span>
              </div>
              <span className="text-[10px] text-stone-500">{formatDateTime(lastSync.startedAt)}</span>
            </div>
          )}

          {!syncQuery.isError && !syncQuery.isLoading && syncLogs.length === 0 && (
            <div className="text-xs text-stone-400 italic">Ingen synker registrert i valgt tidsvindu.</div>
          )}

          {conversionQuery.isError ? (
            <div className="text-xs text-stone-600 border border-stone-200 bg-stone-50 px-3 py-2" data-testid="error-conversion-stats">
              Kunne ikke hente konverteringer.
            </div>
          ) : (
            <div className="flex items-center gap-4 text-xs text-stone-500 flex-wrap">
              <span className="flex items-center gap-1"><Zap size={10} /> Konverteringer: {conversionQuery.isLoading ? "…" : conversionStats.total}</span>
              <span>Sendt: {conversionStats.hasData ? conversionStats.fired : "—"}</span>
              <span>Ventende: {conversionStats.hasData ? conversionStats.pending : "—"}</span>
              <span>Feilet: {conversionStats.hasData ? conversionStats.failed : "—"}</span>
              <span>
                Sendingsrate:{" "}
                <span
                  className={`font-bold ${
                    conversionStats.fireRate === null
                      ? "text-stone-400"
                      : conversionStats.fireRate >= 70
                        ? "text-[#D4AF37]"
                        : "text-stone-500"
                  }`}
                  data-testid="text-fire-rate"
                >
                  {conversionStats.fireRate === null ? "—" : `${conversionStats.fireRate}%`}
                </span>
              </span>
            </div>
          )}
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
          {fraudQuery.isError ? (
            <div className="text-xs text-stone-600 border border-stone-200 bg-stone-50 px-3 py-2" data-testid="error-fraud-stats">
              Kunne ikke hente svindeldata.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Venter godkjenning</span>
                <span className={`font-semibold ${fraudStats.held > 0 ? "text-stone-500" : "text-stone-900"}`} data-testid="text-fraud-held">
                  {fraudQuery.isLoading ? "…" : fraudStats.held}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Holdt verdi</span>
                <span className="font-semibold text-stone-900" data-testid="text-fraud-held-value">
                  {fraudStats.heldWithValue === 0 ? "—" : formatKr(fraudStats.totalHeldValue)}
                </span>
                {fraudStats.heldWithoutValue > 0 && (
                  <span className="block text-[10px] text-stone-400 mt-0.5" data-testid="text-fraud-missing-value">
                    {fraudStats.heldWithoutValue} uten kjent verdi
                  </span>
                )}
              </div>
              <div>
                <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">{"Veldig høy risiko (≥60)"}</span>
                <span className={`font-semibold ${fraudStats.veryHighRisk > 0 ? "text-stone-500" : "text-stone-900"}`} data-testid="text-fraud-very-high-risk">
                  {fraudQuery.isLoading ? "…" : fraudStats.veryHighRisk}
                </span>
              </div>
            </div>
          )}

          {fraudStats.held > 0 && (
            <div className="border border-stone-100 bg-stone-50/50 px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs">
                <Eye size={12} className="text-stone-500" />
                <span className="text-stone-600 font-medium">{t("driftDashboard.ordrerVenterPaaGjennomgang", { count: fraudStats.held })}</span>
              </div>
              <button
                onClick={() => onExpand("svindel")}
                className="text-[11px] font-medium text-stone-500 hover:text-stone-700 transition-colors"
                data-testid="btn-review-fraud"
              >
                {"Gjennomgå →"}
              </button>
            </div>
          )}
        </div>
      </DashboardSection>

      <DashboardSection
        title="Churn-innsikt"
        description="AI-analyse av kansellerings-årsaker"
        icon={<Sparkles size={16} />}
        delay={0.15}
        testId="section-churn-insight"
      >
        <div data-testid="widget-churn-ai-summary-drift">
          {churnSummaryQuery.isLoading ? (
            <p className="text-xs text-stone-400 italic" data-testid="state-churn-loading">
              Henter analyse…
            </p>
          ) : churnSummaryQuery.isError ? (
            <p className="text-xs text-stone-600 border border-stone-200 bg-stone-50 px-3 py-2" data-testid="state-churn-error">
              Kunne ikke hente churn-analyse.
            </p>
          ) : !churnSummaryQuery.data?.summary ? (
            <div data-testid="state-churn-empty">
              <p className="text-xs text-stone-500 mb-2">
                Ingen AI-analyse tilgjengelig ennå.
                {(churnSummaryQuery.data?.recentResponseCount ?? 0) > 0 && (
                  <span className="ml-1">
                    {churnSummaryQuery.data!.recentResponseCount} svar venter på analyse.
                  </span>
                )}
              </p>
              <button
                onClick={() => triggerChurnSummary.mutate()}
                disabled={triggerChurnSummary.isPending}
                className="text-[11px] font-medium text-stone-500 hover:text-stone-700 border border-stone-200 px-2.5 py-1 transition-colors disabled:opacity-50"
                data-testid="btn-trigger-churn-analysis"
              >
                {triggerChurnSummary.isPending ? "Analyserer…" : "Kjør analyse nå"}
              </button>
              {triggerChurnSummary.isError && (
                <p className="text-[10px] text-stone-500 mt-1" data-testid="state-churn-trigger-error">
                  Analysen feilet. Prøv igjen.
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] text-stone-400">
                  Claude-analyse · {churnSummaryQuery.data.summary.basedOn} svar ·{" "}
                  {new Date(churnSummaryQuery.data.summary.generatedAt).toLocaleDateString("nb-NO")}
                </p>
                {(churnSummaryQuery.data.recentResponseCount ?? 0) > 0 && (
                  <span className="text-[10px] text-stone-400" data-testid="text-churn-new-responses">
                    +{churnSummaryQuery.data.recentResponseCount} nye svar
                  </span>
                )}
              </div>
              <ul className="space-y-1.5 mb-3" data-testid="churn-ai-suggestions-drift">
                {churnSummaryQuery.data.summary.suggestions.slice(0, 3).map((s, i) => (
                  <li key={i} className="flex gap-2 text-[12px] text-stone-700">
                    <span className="flex-shrink-0 w-4 h-4 rounded-full bg-amber-100 text-amber-700 text-[9px] font-bold grid place-items-center">
                      {i + 1}
                    </span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
              {onNavigate && (
                <button
                  onClick={() => onNavigate("abonnement")}
                  className="text-[11px] font-medium text-stone-500 hover:text-stone-700 transition-colors"
                  data-testid="btn-churn-full-report"
                >
                  Full rapport →
                </button>
              )}
            </>
          )}
        </div>
      </DashboardSection>

      <DashboardSection title="Bakgrunnsjobber" icon={<Clock size={16} />}>
        <JobsPanel />
      </DashboardSection>
    </div>
  );
}
