import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useOrderStats } from "@/hooks/useAdminApi";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";
import { fmtCompact, fmtPercent, fmtTime } from "@/components/admin/shared/formatters";
import {
  Users,
  Eye,
  TrendingUp,
  Clock,
  BarChart3,
  Fingerprint,
  Activity,
  LineChart,
  RefreshCw,
  Check,
  ArrowUpDown,
} from "lucide-react";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

type ExpandedView = "avansert" | "besokere" | "sporing" | null;

interface AnalyseDashboardProps {
  onExpand: (view: ExpandedView) => void;
}

export function AnalyseDashboard({ onExpand }: AnalyseDashboardProps) {
  const { t } = useTranslation();
  // Eksponer isError på alle dashboard-queries for samlet feil-banner.
  const overviewQ = useQuery({
    queryKey: ["analytics-overview-dashboard"],
    queryFn: () => apiRequest<any>("/api/analytics/overview?days=30"),
    retry: 1,
  });
  // Bruker delt useOrderStats(30) (canonical key) — samme data som server-default,
  // men deler cache med EcomKommandoSentral/SSE-invalideringer så vi unngår
  // duplikat-fetch ved admin-load (logg 2026-05-14: 4-5 calls innen 1 sek).
  // Beholder retry:1 fra opprinnelig dashboard-policy (transient 5xx-resilience).
  const orderStatsQ = useOrderStats(30, { retry: 1 });
  const visitorStatsQ = useQuery({
    queryKey: ["admin-visitor-profiles-count"],
    queryFn: () => apiRequest<{ visitors: any[]; total: number }>("/api/admin/visitor-profiles?limit=1&offset=0"),
    retry: 1,
  });
  const emqStatsQ = useQuery({
    queryKey: ["admin-fb-emq-dashboard"],
    queryFn: () => apiRequest<any[]>("/api/admin/fb/emq?days=7"),
    retry: 1,
  });
  const overview = overviewQ.data;
  const orderStats = orderStatsQ.data;
  const visitorStats = visitorStatsQ.data;
  const emqStats = emqStatsQ.data;
  const dashboardError = overviewQ.isError || orderStatsQ.isError || visitorStatsQ.isError || emqStatsQ.isError;
  const retryAll = () => {
    if (overviewQ.isError) overviewQ.refetch();
    if (orderStatsQ.isError) orderStatsQ.refetch();
    if (visitorStatsQ.isError) visitorStatsQ.refetch();
    if (emqStatsQ.isError) emqStatsQ.refetch();
  };

  const totalVisitors = overview?.uniqueVisitors ?? visitorStats?.total ?? 0;
  const pageViews = overview?.totalPageViews ?? 0;
  const convRate = overview?.conversionRate ?? 0;
  const avgTimeToConvert = overview?.avgTimeToConvert ?? 0;

  const totalTracked = emqStats?.reduce((s: number, e: any) => s + e.count, 0) ?? 0;
  // Defensive: unngå NaN/0-divisjon når ingen events er sporet ennå.
  const avgSuccessRate = emqStats && emqStats.length > 0 && totalTracked > 0
    ? emqStats.reduce((s: number, e: any) => s + e.successRate * e.count, 0) / totalTracked
    : null;
  const emqScore = emqStats && emqStats.length > 0 && totalTracked > 0
    ? Math.min(
        (emqStats.reduce((s: number, e: any) => s + e.avgParams * e.count, 0) / totalTracked / 13) * 10,
        10,
      ).toFixed(1)
    : "—";

  return (
    <div data-testid="panel-analyse-dashboard">
      {dashboardError && (
        <div
          className="mb-4 rounded border border-rose-200 bg-rose-50 p-3 text-rose-800 flex items-start justify-between gap-3"
          role="alert"
          data-testid="banner-analyse-error"
        >
          <div className="text-xs">
            <div className="font-semibold">{t("analyseDashboard.loadError")}</div>
            <div className="mt-0.5 text-rose-700">
              {t("analyseDashboard.loadErrorDesc")}
            </div>
          </div>
          <button
            type="button"
            onClick={retryAll}
            className="text-[11px] border border-rose-300 rounded px-2 py-1 hover:bg-rose-100 shrink-0"
            data-testid="btn-analyse-retry"
          >
            {t("analyseDashboard.tryAgain")}
          </button>
        </div>
      )}
      <div className="mb-5">
        <div className="flex items-center gap-2.5 mb-1">
          <TrendingUp size={20} className="text-[#D4AF37]" />
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">{t("analyseDashboard.heading")}</h2>
        </div>
        <p className="text-xs text-stone-500 mb-4">{t("analyseDashboard.subtitle")}</p>
        <div className="flex items-center gap-1 flex-wrap">
          {[
            { label: t("analyseDashboard.advancedAnalysis"), icon: <BarChart3 size={12} />, view: "avansert" as ExpandedView },
            { label: t("analyseDashboard.visitorProfiles"), icon: <Fingerprint size={12} />, view: "besokere" as ExpandedView },
            { label: t("analyseDashboard.facebookTracking"), icon: <Activity size={12} />, view: "sporing" as ExpandedView },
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
          { label: t("analyseDashboard.visitors"), value: fmtCompact(totalVisitors), icon: <Users size={12} /> },
          { label: t("analyseDashboard.pageViews"), value: fmtCompact(pageViews), icon: <Eye size={12} /> },
          { label: t("analyseDashboard.convRate"), value: fmtPercent(convRate), icon: <TrendingUp size={12} /> },
          { label: t("analyseDashboard.timeToPurchase"), value: avgTimeToConvert > 0 ? fmtTime(avgTimeToConvert) : "—", icon: <Clock size={12} /> },
        ]}
      />

      <GA4Panel internalPageViews={pageViews} internalSessions={overview?.totalSessions ?? 0} />

      <DashboardSection
        title={t("analyseDashboard.advancedAnalysis")}
        description={t("analyseDashboard.advancedAnalysisDesc")}
        icon={<BarChart3 size={16} />}
        onExpand={() => onExpand("avansert")}
        delay={0.1}
        testId="section-avansert-analyse"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SummaryCard label={t("analyseDashboard.cohorts")} value={t("analyseDashboard.cohortsValue")} sub={t("analyseDashboard.cohortsSub")} />
          <SummaryCard label={t("analyseDashboard.geography")} value={t("analyseDashboard.geographyValue")} sub={t("analyseDashboard.geographySub")} />
          <SummaryCard label={t("analyseDashboard.attribution")} value={t("analyseDashboard.attributionValue")} sub={t("analyseDashboard.attributionSub")} />
          <SummaryCard label={t("analyseDashboard.retention")} value={t("analyseDashboard.retentionValue")} sub={t("analyseDashboard.retentionSub")} />
        </div>
      </DashboardSection>

      <DashboardSection
        title={t("analyseDashboard.visitorsTitle")}
        description={t("analyseDashboard.visitorsDesc")}
        icon={<Fingerprint size={16} />}
        onExpand={() => onExpand("besokere")}
        badge={visitorStats?.total}
        delay={0.2}
        testId="section-besokere"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <SummaryCard label={t("analyseDashboard.totalProfiles")} value={fmtCompact(visitorStats?.total ?? 0)} sub={t("analyseDashboard.datapointsLabel")} />
          <SummaryCard label={t("analyseDashboard.fingerprint")} value={t("analyseDashboard.fingerprintValue")} sub={t("analyseDashboard.fingerprintSub")} />
          <SummaryCard label={t("analyseDashboard.privacy")} value={t("analyseDashboard.privacyValue")} sub={t("analyseDashboard.privacySub")} />
        </div>
      </DashboardSection>

      <DashboardSection
        title={t("analyseDashboard.trackingTitle")}
        description={t("analyseDashboard.trackingDesc")}
        icon={<Activity size={16} />}
        onExpand={() => onExpand("sporing")}
        delay={0.3}
        testId="section-sporing"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SummaryCard label={t("analyseDashboard.eventsSent")} value={fmtCompact(totalTracked)} sub={t("analyseDashboard.eventsSentSub")} />
          <SummaryCard label={t("analyseDashboard.successRate")} value={avgSuccessRate === null ? "—" : fmtPercent(avgSuccessRate)} sub={t("analyseDashboard.successRateSub")} />
          <SummaryCard label={t("analyseDashboard.emqScore")} value={emqScore} sub={t("analyseDashboard.emqScoreSub")} />
          <SummaryCard label={t("analyseDashboard.eventTypes")} value={emqStats?.length ?? 0} sub={t("analyseDashboard.eventTypesSub")} />
        </div>
      </DashboardSection>
    </div>
  );
}

function GA4Panel({ internalPageViews, internalSessions }: { internalPageViews: number; internalSessions: number }) {
  const { t } = useTranslation();
  const [ga4Days, setGa4Days] = useState("30");
  const queryClient = useQueryClient();

  const { data: ga4Status, isLoading: statusLoading } = useQuery({
    queryKey: ["ga4-status"],
    queryFn: () => apiRequest<any>("/api/ga4/status"),
    retry: 1,
  });

  const { data: ga4Metrics, isLoading: metricsLoading, isError: metricsError } = useQuery({
    queryKey: ["ga4-metrics", ga4Days],
    queryFn: () => apiRequest<any>(`/api/ga4/metrics?days=${ga4Days}`),
    enabled: !!ga4Status?.connected && !!ga4Status?.propertyId,
    retry: 1,
  });

  const { data: ga4Properties, isLoading: propertiesLoading, isError: propertiesError } = useQuery({
    queryKey: ["ga4-properties"],
    queryFn: () => apiRequest<any>("/api/ga4/properties"),
    enabled: !!ga4Status?.connected && !ga4Status?.propertyId,
    retry: 1,
  });

  const selectPropertyMutation = useMutation({
    mutationFn: (data: { propertyId: string; propertyName: string }) =>
      apiRequest("/api/ga4/select-property", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ga4-status"] });
      // Predicate matcher alle ["ga4-metrics", *] uavhengig av periode.
      queryClient.invalidateQueries({
        predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "ga4-metrics",
      });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => apiRequest("/api/ga4/sync", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "ga4-metrics",
      });
    },
  });

  if (statusLoading) {
    return (
      <div className="mt-4 mb-4 border border-stone-200 bg-white p-4" data-testid="panel-ga4-loading">
        <div className="h-20 bg-stone-50 animate-pulse" />
      </div>
    );
  }

  if (!ga4Status?.connected) {
    return (
      <div className="mt-4 mb-4 border border-stone-200 bg-white p-4" data-testid="panel-ga4-not-connected">
        <div className="flex items-center gap-2 mb-2">
          <LineChart size={16} className="text-stone-400" />
          <h3 className="text-sm font-semibold text-stone-700">{t("analyseDashboard.ga4Title")}</h3>
        </div>
        <p className="text-xs text-stone-500">
          {t("analyseDashboard.ga4NotConnectedDesc")}
        </p>
      </div>
    );
  }

  if (!ga4Status.propertyId) {
    return (
      <div className="mt-4 mb-4 border border-stone-200 bg-white p-4" data-testid="panel-ga4-property-select">
        <div className="flex items-center gap-2 mb-3">
          <LineChart size={16} className="text-[#D4AF37]" />
          <h3 className="text-sm font-semibold text-stone-700">{t("analyseDashboard.ga4SelectProperty")}</h3>
        </div>
        {propertiesLoading ? (
          <div className="h-12 bg-stone-50 animate-pulse" />
        ) : propertiesError ? (
          <p className="text-xs text-stone-400">{t("analyseDashboard.ga4LoadError")}</p>
        ) : ga4Properties?.properties?.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs text-stone-500">{t("analyseDashboard.ga4SelectPropDesc")}</p>
            <div className="grid gap-2">
              {ga4Properties.properties.map((prop: any) => (
                <button
                  key={prop.propertyId}
                  onClick={() => selectPropertyMutation.mutate({ propertyId: prop.propertyId, propertyName: prop.displayName })}
                  disabled={selectPropertyMutation.isPending}
                  className="flex items-center justify-between px-3 py-2 text-left border border-stone-200 hover:border-[#D4AF37]/40 hover:bg-stone-50 transition-colors text-xs"
                  data-testid={`ga4-property-${prop.propertyId}`}
                >
                  <div>
                    <p className="font-medium text-stone-700">{prop.displayName}</p>
                    <p className="text-stone-400">ID: {prop.propertyId}</p>
                  </div>
                  <Check size={14} className="text-stone-300" />
                </button>
              ))}
            </div>
            {selectPropertyMutation.isError && (
              <p className="text-xs text-stone-400 mt-2">{t("analyseDashboard.ga4SelectError")}</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-stone-500">{t("analyseDashboard.ga4NoProperties")}</p>
        )}
      </div>
    );
  }

  const m = ga4Metrics?.metrics;
  const fmtDuration = (secs: number) => {
    if (!secs || secs <= 0) return "0s";
    const mins = Math.floor(secs / 60);
    const s = Math.round(secs % 60);
    if (mins === 0) return `${s}s`;
    return `${mins}m ${s}s`;
  };

  const diffPercent = (internal: number, ga4: number) => {
    if (ga4 === 0 && internal === 0) return null;
    if (ga4 === 0) return null;
    const diff = ((internal - ga4) / ga4) * 100;
    return diff;
  };

  const pvDiff = m ? diffPercent(internalPageViews, m.pageViews) : null;
  const sessDiff = m ? diffPercent(internalSessions, m.sessions) : null;

  return (
    <div className="mt-4 mb-4 border border-stone-200 bg-white p-4" data-testid="panel-ga4-dashboard">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <LineChart size={16} className="text-[#D4AF37]" />
          <h3 className="text-sm font-semibold text-stone-700">Google Analytics</h3>
          {ga4Status.propertyName && (
            <span className="text-[10px] text-stone-400 bg-stone-50 px-2 py-0.5 border border-stone-100">
              {ga4Status.propertyName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Select value={ga4Days} onValueChange={setGa4Days}>
            <SelectTrigger className="w-28 h-7 text-[11px] border-stone-200 bg-stone-50 text-stone-600" data-testid="select-ga4-days">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">{t("analyseDashboard.ga4Days7")}</SelectItem>
              <SelectItem value="30">{t("analyseDashboard.ga4Days30")}</SelectItem>
              <SelectItem value="90">{t("analyseDashboard.ga4Days90")}</SelectItem>
            </SelectContent>
          </Select>
          <button
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
            className="p-1.5 text-stone-400 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 transition-colors"
            title={t("analyseDashboard.ga4SyncTitle")}
            data-testid="btn-ga4-sync"
          >
            <RefreshCw size={12} className={syncMutation.isPending ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {metricsLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-16 bg-stone-50 animate-pulse" />
          ))}
        </div>
      ) : metricsError ? (
        <p className="text-xs text-stone-400 py-4 text-center">{t("analyseDashboard.ga4MetricsError")}</p>
      ) : m ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-3">
            <GA4KPI label={t("analyseDashboard.ga4ActiveUsers")} value={fmtCompact(m.activeUsers)} icon={<Users size={12} />} />
            <GA4KPI label={t("analyseDashboard.ga4Sessions")} value={fmtCompact(m.sessions)} icon={<BarChart3 size={12} />} />
            <GA4KPI label={t("analyseDashboard.ga4BounceRate")} value={fmtPercent(m.bounceRate * 100)} icon={<TrendingUp size={12} />} />
            <GA4KPI label={t("analyseDashboard.ga4AvgSessionDuration")} value={fmtDuration(m.avgSessionDuration)} icon={<Clock size={12} />} />
            <GA4KPI label={t("analyseDashboard.ga4PagesPerSession")} value={m.screenPageViewsPerSession?.toFixed(1) ?? "0"} icon={<Eye size={12} />} />
          </div>

          {(pvDiff !== null || sessDiff !== null) && (
            <div className="border-t border-stone-100 pt-3">
              <div className="flex items-center gap-1.5 mb-2">
                <ArrowUpDown size={12} className="text-stone-400" />
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("analyseDashboard.ga4CompareTitle")}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {pvDiff !== null && (
                  <ComparisonRow
                    label={t("analyseDashboard.pageViews")}
                    internal={internalPageViews}
                    ga4={m.pageViews}
                    diff={pvDiff}
                  />
                )}
                {sessDiff !== null && (
                  <ComparisonRow
                    label={t("analyseDashboard.ga4Sessions")}
                    internal={internalSessions}
                    ga4={m.sessions}
                    diff={sessDiff}
                  />
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-stone-500 py-4 text-center">{t("analyseDashboard.ga4NoData")}</p>
      )}
    </div>
  );
}

function GA4KPI({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="bg-stone-50 border border-stone-100 px-3 py-2.5" data-testid={`ga4-kpi-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex items-center gap-1 mb-0.5">
        <span className="text-stone-400">{icon}</span>
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{label}</p>
      </div>
      <p className="text-sm font-bold text-stone-900 tabular-nums">{value}</p>
    </div>
  );
}

function ComparisonRow({ label, internal, ga4, diff }: { label: string; internal: number; ga4: number; diff: number }) {
  const { t } = useTranslation();
  const absDiff = Math.abs(diff);
  const diffColor = absDiff < 10 ? "text-[#D4AF37]" : absDiff < 25 ? "text-stone-500" : "text-stone-500";
  const diffLabel = diff > 0 ? `+${absDiff.toFixed(0)}%` : `-${absDiff.toFixed(0)}%`;

  return (
    <div className="bg-stone-50 border border-stone-100 px-3 py-2 flex items-center justify-between" data-testid={`ga4-comparison-${label.toLowerCase()}`}>
      <div>
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{label}</p>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="text-xs text-stone-600">{t("analyseDashboard.ga4Internal")}: <strong className="tabular-nums">{fmtCompact(internal)}</strong></span>
          <span className="text-xs text-stone-400">|</span>
          <span className="text-xs text-stone-600">GA4: <strong className="tabular-nums">{fmtCompact(ga4)}</strong></span>
        </div>
      </div>
      <span className={`text-xs font-bold tabular-nums ${diffColor}`}>{diffLabel}</span>
    </div>
  );
}

function SummaryCard({ label, value, sub }: { label: string; value: string | number; sub: string }) {
  return (
    <div className="bg-stone-50 border border-stone-100 px-3 py-2.5">
      <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{label}</p>
      <p className="text-sm font-bold text-stone-900 mt-0.5 tabular-nums">{value}</p>
      <p className="text-[10px] text-stone-400 mt-0.5">{sub}</p>
    </div>
  );
}
