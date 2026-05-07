import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  DollarSign,
  TrendingUp,
  Users,
  Activity,
  Megaphone,
  Target,
  AlertTriangle,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  Unplug,
  Shield,
} from "lucide-react";
import type { OverviewData } from "./types";
import { fmt } from "./utils";
import { formatKr, formatKrCompact } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
function TrendBadge({ value, invert = false }: { value: number; invert?: boolean }) {
  if (value === 0) return null;
  const positive = invert ? value < 0 : value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
        positive ? "bg-stone-50 text-stone-700" : "bg-stone-50 text-stone-500"
      }`}
      data-testid="badge-trend"
    >
      {value > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
      {value > 0 ? "+" : ""}{value.toFixed(1)}%
    </span>
  );
}

export function OverviewSection({ days, includeAdmin = false }: { days: number; includeAdmin?: boolean }) {
  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ["mc-overview", days, includeAdmin],
    queryFn: () => apiRequest<OverviewData>(`/api/admin/marketing-center/overview?days=${days}&includeAdmin=${includeAdmin}`),
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error || !data) {
    return <p className="text-sm text-stone-500 text-center py-8">Kunne ikke laste oversiktdata</p>;
  }

  const kpis = data.kpis;
  const hasAdPlatform = data.connectionStatus?.connected;

  const kpiCards: { label: string; value: string; suffix?: string; trend: number; icon: any; iconBg: string; iconColor: string; invert?: boolean; disabled?: boolean }[] = [
    {
      label: "Omsetning",
      value: formatKr(kpis.revenue.current),
      trend: kpis.revenue.trend,
      icon: DollarSign,
      iconBg: "bg-stone-50",
      iconColor: "text-[#D4AF37]",
    },
    {
      label: "Konverteringer",
      value: fmt(kpis.conversions.current),
      trend: kpis.conversions.trend,
      icon: TrendingUp,
      iconBg: "bg-stone-50",
      iconColor: "text-[#D4AF37]",
    },
    {
      label: t("overviewSection:besoekende"),
      value: fmt(kpis.visitors.current),
      trend: kpis.visitors.trend,
      icon: Users,
      iconBg: "bg-stone-100",
      iconColor: "text-stone-500",
    },
    {
      label: "Konv.rate",
      value: `${kpis.conversionRate.current}`,
      suffix: "%",
      trend: kpis.conversionRate.trend,
      icon: Activity,
      iconBg: "bg-stone-100",
      iconColor: "text-stone-600",
    },
    {
      label: "Annonsekost",
      value: hasAdPlatform ? formatKr(kpis.adSpend.current) : "—",
      trend: hasAdPlatform ? kpis.adSpend.trend : 0,
      icon: Megaphone,
      iconBg: "bg-stone-50",
      iconColor: "text-stone-500",
      invert: true,
      disabled: !hasAdPlatform,
    },
    {
      label: "CPA",
      value: hasAdPlatform ? formatKr(kpis.cpa.current) : "—",
      trend: hasAdPlatform ? kpis.cpa.trend : 0,
      icon: Target,
      iconBg: "bg-stone-50",
      iconColor: "text-stone-500",
      invert: true,
      disabled: !hasAdPlatform,
    },
    {
      label: "ROAS",
      value: hasAdPlatform ? `${kpis.roas.current}` : "—",
      suffix: hasAdPlatform ? "x" : undefined,
      trend: hasAdPlatform ? kpis.roas.trend : 0,
      icon: TrendingUp,
      iconBg: "bg-stone-50",
      iconColor: "text-stone-700",
      disabled: !hasAdPlatform,
    },
  ];

  // Task #361 — sanity-banner som viser hvor mye admin-trafikk som er
  // ekskludert/inkludert i perioden. Hjelper med å verifisere at
  // tallene faktisk reflekterer reelle besøkende.
  const adminTraffic = data.adminTraffic;

  return (
    <div className="space-y-6" data-testid="mc-overview">
      {!hasAdPlatform && (
        <div className="flex items-center gap-2 px-3 py-2.5 bg-stone-50 border border-stone-200 text-stone-600 text-xs" data-testid="banner-no-ad-platforms">
          <Unplug size={14} className="flex-shrink-0 text-stone-400" />
          <span>Ingen annonseplattformer koblet til — annonsekost, CPA og ROAS er utilgjengelig. Koble til via Integrasjoner-fanen.</span>
        </div>
      )}

      {adminTraffic && (
        <div
          className="flex flex-wrap items-center gap-3 px-3 py-2 bg-amber-50/40 border border-amber-200/60 text-stone-700 text-xs rounded"
          data-testid="banner-admin-traffic"
        >
          <Shield size={14} className="flex-shrink-0 text-amber-700" />
          <span className="font-medium">
            {adminTraffic.excludeAdmin ? t("overviewSection:kunReellTrafikk") : t("overviewSection:inklAdminTrafikk")}
          </span>
          <span data-testid="text-mc-real-visitors">
            {fmt(adminTraffic.realVisitors)} {t("overviewSection:reelleBesoekende")}
          </span>
          <span className="text-stone-400">·</span>
          <span data-testid="text-mc-admin-visitors">
            {fmt(adminTraffic.adminVisitors)} {t("overviewSection:adminBesoekende")}
          </span>
          <span className="text-stone-400">·</span>
          <span data-testid="text-mc-total-visitors-incl-admin">
            {fmt(adminTraffic.totalVisitorsInclAdmin)} totalt
          </span>
          <span className="text-stone-400 ml-2">|</span>
          <span data-testid="text-mc-real-conversions">
            {fmt(adminTraffic.realConversions)} reelle konv.
          </span>
          <span className="text-stone-400">·</span>
          <span data-testid="text-mc-admin-conversions">
            {fmt(adminTraffic.adminConversions)} admin-konv.
          </span>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-xs text-stone-500">
            {data.activeExperiments} aktive eksperimenter
          </span>
          {data.anomalies.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-stone-600 bg-stone-50 px-2 py-0.5 rounded" data-testid="badge-anomaly">
              <AlertTriangle size={10} />
              {data.anomalies.length} anomali{data.anomalies.length > 1 ? "er" : ""}
            </span>
          )}
        </div>
        <span className="text-[10px] text-stone-400 flex items-center gap-1" data-testid="text-data-freshness">
          <Clock size={10} />
          {data.dataFreshness
            ? `Sist synkronisert ${new Date(data.dataFreshness).toLocaleString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
            : "Ingen synkronisering"}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-px bg-stone-200 border border-stone-200" data-testid="panel-mc-kpis">
        {kpiCards.map((kpi, i) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            className={`bg-white p-4 ${kpi.disabled ? "opacity-50" : ""}`}
            data-testid={`card-mc-kpi-${kpi.label.toLowerCase().replace(/[^a-z]/g, "")}`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className={`w-7 h-7 ${kpi.iconBg} flex items-center justify-center`}>
                <kpi.icon size={13} className={kpi.iconColor} />
              </div>
              {!kpi.disabled && <TrendBadge value={kpi.trend} invert={kpi.invert} />}
            </div>
            <p className="text-xl font-bold text-stone-900 tabular-nums leading-none" data-testid={`text-mc-kpi-${kpi.label.toLowerCase().replace(/[^a-z]/g, "")}`}>
              {kpi.value}
              {kpi.suffix && <span className="text-xs font-medium text-stone-500 ml-0.5">{kpi.suffix}</span>}
            </p>
            <p className="text-[10px] text-stone-500 mt-1.5">{kpi.label}</p>
          </motion.div>
        ))}
      </div>

      {data.anomalies.length > 0 && (
        <div className="space-y-2" data-testid="panel-anomalies">
          {data.anomalies.map((a, i) => (
            <div
              key={i}
              className="flex items-center gap-2 px-3 py-2 bg-stone-50 border border-stone-200 text-stone-700 text-xs rounded"
              data-testid={`alert-anomaly-${i}`}
            >
              <AlertTriangle size={12} className="flex-shrink-0" />
              {a.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
