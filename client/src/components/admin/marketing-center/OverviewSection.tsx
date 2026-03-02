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
} from "lucide-react";
import type { OverviewData } from "./types";
import { fmt, fmtCurrency } from "./utils";

function TrendBadge({ value, invert = false }: { value: number; invert?: boolean }) {
  if (value === 0) return null;
  const positive = invert ? value < 0 : value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
        positive ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"
      }`}
      data-testid="badge-trend"
    >
      {value > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
      {value > 0 ? "+" : ""}{value.toFixed(1)}%
    </span>
  );
}

export function OverviewSection({ days }: { days: number }) {
  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ["mc-overview", days],
    queryFn: () => apiRequest<OverviewData>(`/api/admin/marketing-center/overview?days=${days}`),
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
    return <p className="text-sm text-red-500 text-center py-8">Kunne ikke laste oversiktdata</p>;
  }

  const kpis = data.kpis;

  const kpiCards: { label: string; value: string; suffix?: string; trend: number; icon: any; iconBg: string; iconColor: string; invert?: boolean }[] = [
    {
      label: "Omsetning",
      value: fmtCurrency(kpis.revenue.current),
      suffix: "kr",
      trend: kpis.revenue.trend,
      icon: DollarSign,
      iconBg: "bg-amber-50",
      iconColor: "text-[#D4AF37]",
    },
    {
      label: "Konverteringer",
      value: fmt(kpis.conversions.current),
      trend: kpis.conversions.trend,
      icon: TrendingUp,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-600",
    },
    {
      label: "Besøkende",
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
      iconBg: "bg-blue-50",
      iconColor: "text-blue-600",
    },
    {
      label: "Annonsekost",
      value: fmtCurrency(kpis.adSpend.current),
      suffix: "kr",
      trend: kpis.adSpend.trend,
      icon: Megaphone,
      iconBg: "bg-red-50",
      iconColor: "text-red-500",
      invert: true,
    },
    {
      label: "CPA",
      value: fmtCurrency(kpis.cpa.current),
      suffix: "kr",
      trend: kpis.cpa.trend,
      icon: Target,
      iconBg: "bg-orange-50",
      iconColor: "text-orange-600",
      invert: true,
    },
    {
      label: "ROAS",
      value: `${kpis.roas.current}`,
      suffix: "x",
      trend: kpis.roas.trend,
      icon: TrendingUp,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-700",
    },
  ];

  return (
    <div className="space-y-6" data-testid="mc-overview">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-xs text-stone-500">
            {data.activeExperiments} aktive eksperimenter
          </span>
          {data.anomalies.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded" data-testid="badge-anomaly">
              <AlertTriangle size={10} />
              {data.anomalies.length} anomali{data.anomalies.length > 1 ? "er" : ""}
            </span>
          )}
        </div>
        <span className="text-[10px] text-stone-400 flex items-center gap-1" data-testid="text-data-freshness">
          <Clock size={10} />
          Oppdatert {new Date(data.dataFreshness).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-px bg-stone-200 border border-stone-200" data-testid="panel-mc-kpis">
        {kpiCards.map((kpi, i) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            className="bg-white p-4"
            data-testid={`card-mc-kpi-${kpi.label.toLowerCase().replace(/[^a-z]/g, "")}`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className={`w-7 h-7 ${kpi.iconBg} flex items-center justify-center`}>
                <kpi.icon size={13} className={kpi.iconColor} />
              </div>
              <TrendBadge value={kpi.trend} invert={kpi.invert} />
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
              className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded"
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
