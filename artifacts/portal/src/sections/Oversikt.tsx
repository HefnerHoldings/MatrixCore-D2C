import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Users, Eye, ShoppingCart, DollarSign, MousePointerClick,
  TrendingUp, Layers, ArrowRight, Target, BarChart3, Megaphone
} from "lucide-react";

import type { PartnerInfo } from "../PartnerPortal";

interface OverviewData {
  visitors: number; uniqueVisitors: number; pageViews: number;
  conversions: number; conversionRate: number; revenue: number;
  pagesPerSession: number; avgTimeOnPage: number; bounceRate: number;
}

interface DailyTrend { date: string; sessions: number; conversions: number; }

interface FunnelData {
  landing: number; productView: number; checkoutStart: number; checkoutComplete: number;
}

interface CampaignSummary {
  id: string; name: string; status: string; totalRevenue: number; totalConversions: number;
}

type Period = "7" | "30" | "90" | "custom";

import { formatKr } from "../lib/format";

function fmt(n: number): string { return n.toLocaleString("nb-NO"); }

function KpiCard({ label, value, icon, accent }: {
  label: string; value: string; icon: React.ReactNode; accent?: boolean;
}) {
  return (
    <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4" data-testid={`kpi-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex items-center gap-2 text-[var(--portal-text-muted)] mb-2">
        {icon}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <p className={`text-xl font-bold ${accent ? "text-[var(--portal-accent)]" : "text-[var(--portal-text)]"}`}>{value}</p>
    </div>
  );
}

export function Oversikt({ partner }: { partner: PartnerInfo }) {
  const [period, setPeriod] = useState<Period>("30");

  const { data: overview, isLoading } = useQuery<OverviewData>({
    queryKey: ["partner-overview", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/overview?days=${period === "custom" ? "30" : period}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: trends } = useQuery<DailyTrend[]>({
    queryKey: ["partner-trends", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/daily-trends?days=${period === "custom" ? "30" : period}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: funnel } = useQuery<FunnelData>({
    queryKey: ["partner-funnel", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/funnel?days=${period === "custom" ? "30" : period}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: campaignsData } = useQuery<CampaignSummary[]>({
    queryKey: ["partner-portal-campaigns-overview"],
    queryFn: async () => {
      const res = await fetch("/api/partner/portal/campaigns", { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const periodLabels: Record<string, string> = { "7": "7 dager", "30": "30 dager", "90": "90 dager", custom: "Egendefinert" };

  return (
    <div className="space-y-6 max-w-6xl" data-testid="section-oversikt">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--portal-text)]" data-testid="text-oversikt-title">Ytelse siste {periodLabels[period]}</h2>
          <p className="text-xs text-[var(--portal-text-muted)] mt-0.5">Oppdateres hvert 5. min</p>
        </div>
        <div className="flex gap-1 bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-1">
          {(["7", "30", "90"] as Period[]).map(p => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                period === p ? "bg-[var(--portal-accent)] text-black" : "text-[var(--portal-text-muted)] hover:text-[var(--portal-text)]"
              }`}
              data-testid={`button-period-${p}`}
            >
              {p}d
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 animate-pulse">
              <div className="h-3 bg-stone-700 rounded w-20 mb-3" />
              <div className="h-6 bg-stone-700 rounded w-16" />
            </div>
          ))}
        </div>
      ) : overview ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard label="Besokende" value={fmt(overview.visitors)} icon={<Users size={14} className="text-[var(--portal-accent)]" />} />
          <KpiCard label="Unike besokende" value={fmt(overview.uniqueVisitors)} icon={<Users size={14} className="text-[var(--portal-accent)]" />} />
          <KpiCard label="Sidevisninger" value={fmt(overview.pageViews)} icon={<Eye size={14} className="text-[var(--portal-accent)]" />} />
          <KpiCard label="Konverteringer" value={fmt(overview.conversions)} icon={<ShoppingCart size={14} className="text-emerald-400" />} />
          <KpiCard label="Konv.rate" value={`${overview.conversionRate}%`} icon={<MousePointerClick size={14} className="text-[var(--portal-accent)]" />} />
          <KpiCard label="Inntekt" value={formatKr(overview.revenue)} icon={<DollarSign size={14} className="text-[var(--portal-accent)]" />} accent />
          <KpiCard label="CTR" value={overview.pagesPerSession > 0 ? `${overview.pagesPerSession}` : "0"} icon={<Target size={14} className="text-[var(--portal-accent)]" />} />
          <KpiCard label="ROAS" value={overview.revenue > 0 ? `${(overview.revenue / Math.max(1, overview.visitors)).toFixed(1)}` : "-"} icon={<BarChart3 size={14} className="text-[var(--portal-accent)]" />} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {trends && trends.length > 0 && (
          <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="trend-chart">
            <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
              <TrendingUp size={16} className="text-[var(--portal-accent)]" />
              Daglig trend
            </h3>
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-[var(--portal-text-muted)]">Besok</span>
                  <span className="text-[10px] text-[var(--portal-accent)]">{fmt(trends.reduce((s, d) => s + d.sessions, 0))} totalt</span>
                </div>
                <div className="flex items-end gap-0.5 h-16">
                  {trends.map((d) => {
                    const maxS = Math.max(...trends.map(t => t.sessions), 1);
                    return (
                      <div key={`s-${d.date}`} className="flex-1 flex flex-col justify-end">
                        <div
                          className="w-full bg-[var(--portal-accent)] rounded-t-sm transition-all hover:bg-[#E5C040]"
                          style={{ height: `${(d.sessions / maxS) * 56}px`, minHeight: d.sessions > 0 ? "2px" : "0" }}
                          title={`${d.date}: ${d.sessions} besok`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-[var(--portal-text-muted)]">Konverteringer</span>
                  <span className="text-[10px] text-emerald-400">{fmt(trends.reduce((s, d) => s + d.conversions, 0))} totalt</span>
                </div>
                <div className="flex items-end gap-0.5 h-12">
                  {trends.map((d) => {
                    const maxC = Math.max(...trends.map(t => t.conversions), 1);
                    return (
                      <div key={`c-${d.date}`} className="flex-1 flex flex-col justify-end">
                        <div
                          className="w-full bg-emerald-500 rounded-t-sm transition-all hover:bg-emerald-400"
                          style={{ height: `${(d.conversions / maxC) * 40}px`, minHeight: d.conversions > 0 ? "2px" : "0" }}
                          title={`${d.date}: ${d.conversions} konverteringer`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-between">
                <span className="text-[9px] text-[var(--portal-text-muted)]">{trends[0]?.date}</span>
                <span className="text-[9px] text-[var(--portal-text-muted)]">{trends[trends.length - 1]?.date}</span>
              </div>
            </div>
          </div>
        )}

        {funnel && (
          <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="funnel-viz">
            <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
              <Layers size={16} className="text-[var(--portal-accent)]" />
              Konverteringstrakt
            </h3>
            <div className="space-y-3">
              {[
                { label: "Landing", value: funnel.landing, color: "bg-[var(--portal-accent)]" },
                { label: "Produktvisning", value: funnel.productView, color: "bg-amber-500" },
                { label: "Bestilling startet", value: funnel.checkoutStart, color: "bg-orange-500" },
                { label: "Kjop fullfort", value: funnel.checkoutComplete, color: "bg-emerald-500" },
              ].map((step, i, arr) => {
                const maxVal = Math.max(...arr.map(s => s.value), 1);
                const width = Math.max((step.value / maxVal) * 100, 4);
                const dropoff = i > 0 && arr[i - 1].value > 0
                  ? Math.round(((arr[i - 1].value - step.value) / arr[i - 1].value) * 100) : null;
                return (
                  <div key={step.label}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-[var(--portal-text)]">{step.label}</span>
                      <div className="flex items-center gap-2">
                        {dropoff !== null && dropoff > 0 && <span className="text-[10px] text-red-400">-{dropoff}%</span>}
                        <span className="text-xs font-bold text-[var(--portal-text)]">{fmt(step.value)}</span>
                      </div>
                    </div>
                    <div className="h-6 bg-stone-800 rounded overflow-hidden">
                      <div className={`h-full ${step.color} rounded transition-all`} style={{ width: `${width}%` }} />
                    </div>
                    {i < arr.length - 1 && (
                      <div className="flex justify-center py-1">
                        <ArrowRight size={12} className="text-[var(--portal-text-muted)] rotate-90" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {campaignsData && campaignsData.length > 0 && (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="top-campaigns-table">
          <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
            <Megaphone size={16} className="text-[var(--portal-accent)]" />
            Topp kampanjer
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--portal-border)]">
                  <th className="text-left text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Kampanje</th>
                  <th className="text-left text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Status</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Konv.</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2">Inntekt</th>
                </tr>
              </thead>
              <tbody>
                {[...campaignsData].sort((a, b) => (b.totalRevenue || 0) - (a.totalRevenue || 0)).map((c) => (
                  <tr key={c.id} className="border-b border-[var(--portal-border)]" data-testid={`campaign-row-${c.id}`}>
                    <td className="py-2 pr-3 text-[var(--portal-text)]">{c.name}</td>
                    <td className="py-2 pr-3">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        c.status === "active" ? "bg-emerald-500/10 text-emerald-400" :
                        c.status === "paused" ? "bg-amber-500/10 text-amber-400" :
                        "bg-stone-700/50 text-[var(--portal-text-muted)]"
                      }`}>{c.status}</span>
                    </td>
                    <td className="py-2 pr-3 text-right text-[var(--portal-text)]">{fmt(c.totalConversions || 0)}</td>
                    <td className="py-2 text-right text-[var(--portal-accent)] font-medium">{formatKr(c.totalRevenue || 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
