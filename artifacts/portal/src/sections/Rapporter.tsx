import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Filter, Users, Eye, ShoppingCart, DollarSign, MousePointerClick,
  TrendingUp, Target, BarChart3, Layers, ArrowRight
} from "lucide-react";
import type { PartnerInfo } from "../PartnerPortal";
import { AutopilotReport } from "../components/AutopilotReport";

interface OverviewData {
  visitors: number; uniqueVisitors: number; pageViews: number;
  conversions: number; conversionRate: number; revenue: number;
  pagesPerSession: number; avgTimeOnPage: number; bounceRate: number;
}

interface DailyTrend { date: string; sessions: number; conversions: number; }
interface FunnelData { landing: number; productView: number; checkoutStart: number; checkoutComplete: number; }

interface VariantData {
  id: string; variantLabel: string; headline: string | null; campaignId: string;
  adSetId: string | null; impressions: number; clicks: number; conversions: number;
  revenue: number; spend: number; ctr: string | null; roas: string | null; status: string;
  landingPageId: string | null; trackingUrl: string | null;
}

interface CampaignRef { id: string; name: string; }
interface AdSetRef { id: string; name: string; campaignId: string; }

type Period = "7" | "30" | "90";

import { formatKr } from "../lib/format";

function fmt(n: number): string { return (n || 0).toLocaleString("nb-NO"); }

export function Rapporter({ partner }: { partner: PartnerInfo }) {
  const [period, setPeriod] = useState<Period>("30");
  const [filterCampaign, setFilterCampaign] = useState<string>("all");
  const [filterAdSet, setFilterAdSet] = useState<string>("all");
  const [filterVariant, setFilterVariant] = useState<string>("all");

  const { data: overview } = useQuery<OverviewData>({
    queryKey: ["partner-overview", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/overview?days=${period}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  const { data: trends } = useQuery<DailyTrend[]>({
    queryKey: ["partner-trends", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/daily-trends?days=${period}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  const { data: funnel } = useQuery<FunnelData>({
    queryKey: ["partner-funnel", period],
    queryFn: async () => {
      const res = await fetch(`/api/partner/funnel?days=${period}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  const { data: variantsData } = useQuery<{ variants: VariantData[]; campaigns: CampaignRef[]; adSets: AdSetRef[] }>({
    queryKey: ["partner-all-variants"],
    queryFn: async () => {
      const res = await fetch("/api/partner/portal/all-variants", { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  const campaigns = variantsData?.campaigns || [];
  const allAdSets = variantsData?.adSets || [];
  const variants = variantsData?.variants || [];

  const filteredAdSets = filterCampaign === "all"
    ? allAdSets
    : allAdSets.filter(s => s.campaignId === filterCampaign);

  const filteredVariants = variants.filter(v => {
    if (filterCampaign !== "all" && v.campaignId !== filterCampaign) return false;
    if (filterAdSet !== "all" && v.adSetId !== filterAdSet) return false;
    if (filterVariant !== "all" && v.id !== filterVariant) return false;
    return true;
  });

  const getCampaignName = (id: string) => campaigns.find(c => c.id === id)?.name || id;

  const uniqueLandingPages = new Map<string, { lpId: string; impressions: number; clicks: number; conversions: number; revenue: number }>();
  for (const v of filteredVariants) {
    const lpKey = v.landingPageId || "default";
    if (!uniqueLandingPages.has(lpKey)) {
      uniqueLandingPages.set(lpKey, { lpId: lpKey, impressions: 0, clicks: 0, conversions: 0, revenue: 0 });
    }
    const entry = uniqueLandingPages.get(lpKey)!;
    entry.impressions += v.impressions || 0;
    entry.clicks += v.clicks || 0;
    entry.conversions += v.conversions || 0;
    entry.revenue += v.revenue || 0;
  }

  return (
    <div className="max-w-6xl space-y-6" data-testid="section-rapporter">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--portal-text)]">Rapporter</h2>
          <p className="text-xs text-[var(--portal-text-muted)] mt-0.5">Detaljerte sporingsrapporter</p>
        </div>
        <div className="flex gap-1 bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-1">
          {(["7", "30", "90"] as Period[]).map(p => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                period === p ? "bg-[var(--portal-accent)] text-black" : "text-[var(--portal-text-muted)] hover:text-[var(--portal-text)]"
              }`}
              data-testid={`button-report-period-${p}`}
            >
              {p}d
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-3 flex-wrap items-center bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-3">
        <Filter size={14} className="text-[var(--portal-text-muted)]" />
        <select
          value={filterCampaign}
          onChange={e => { setFilterCampaign(e.target.value); setFilterAdSet("all"); setFilterVariant("all"); }}
          className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-1.5 text-xs text-[var(--portal-text)] focus:outline-none focus:border-[var(--portal-accent)]"
          data-testid="filter-report-campaign"
        >
          <option value="all">Alle kampanjer</option>
          {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select
          value={filterAdSet}
          onChange={e => { setFilterAdSet(e.target.value); setFilterVariant("all"); }}
          className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-1.5 text-xs text-[var(--portal-text)] focus:outline-none focus:border-[var(--portal-accent)]"
          data-testid="filter-report-adset"
        >
          <option value="all">Alle adsets</option>
          {filteredAdSets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select
          value={filterVariant}
          onChange={e => setFilterVariant(e.target.value)}
          className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-1.5 text-xs text-[var(--portal-text)] focus:outline-none focus:border-[var(--portal-accent)]"
          data-testid="filter-report-variant"
        >
          <option value="all">Alle varianter</option>
          {(filterAdSet !== "all" ? variants.filter(v => v.adSetId === filterAdSet) : filterCampaign !== "all" ? variants.filter(v => v.campaignId === filterCampaign) : variants).map(v => (
            <option key={v.id} value={v.id}>{v.headline || `Variant ${v.variantLabel}`}</option>
          ))}
        </select>
      </div>

      {overview && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: "Besokende", value: fmt(overview.visitors), icon: <Users size={14} className="text-[var(--portal-accent)]" /> },
            { label: "Sidevisninger", value: fmt(overview.pageViews), icon: <Eye size={14} className="text-[var(--portal-accent)]" /> },
            { label: "Konverteringer", value: fmt(overview.conversions), icon: <ShoppingCart size={14} className="text-emerald-400" /> },
            { label: "Konv.rate", value: `${overview.conversionRate}%`, icon: <MousePointerClick size={14} className="text-[var(--portal-accent)]" /> },
            { label: "Inntekt", value: formatKr(overview.revenue), icon: <DollarSign size={14} className="text-[var(--portal-accent)]" />, accent: true },
            { label: "Unike", value: fmt(overview.uniqueVisitors), icon: <Users size={14} className="text-[var(--portal-accent)]" /> },
            { label: "Sider/okt", value: `${overview.pagesPerSession}`, icon: <Target size={14} className="text-[var(--portal-accent)]" /> },
            { label: "Bounce", value: `${overview.bounceRate}%`, icon: <BarChart3 size={14} className="text-[var(--portal-accent)]" /> },
          ].map(kpi => (
            <div key={kpi.label} className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4">
              <div className="flex items-center gap-2 text-[var(--portal-text-muted)] mb-2">
                {kpi.icon}
                <span className="text-xs font-medium">{kpi.label}</span>
              </div>
              <p className={`text-xl font-bold ${'accent' in kpi && kpi.accent ? "text-[var(--portal-accent)]" : "text-[var(--portal-text)]"}`}>{kpi.value}</p>
            </div>
          ))}
        </div>
      )}

      {filteredVariants.length > 0 && (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="variant-breakdown-table">
          <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4">Variant-nedbrytning</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--portal-border)]">
                  <th className="text-left text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Variant</th>
                  <th className="text-left text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Kampanje</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Visn.</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Klikk</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">CTR</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Konv.</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2">Inntekt</th>
                </tr>
              </thead>
              <tbody>
                {filteredVariants.map(v => (
                  <tr key={v.id} className="border-b border-[var(--portal-border)]" data-testid={`report-variant-${v.id}`}>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="w-5 h-5 rounded bg-[var(--portal-accent)]/10 text-[var(--portal-accent)] text-[10px] font-bold flex items-center justify-center">{v.variantLabel}</span>
                        <span className="text-[var(--portal-text)] truncate max-w-[120px]">{v.headline || "Variant " + v.variantLabel}</span>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-[var(--portal-text-muted)]">{getCampaignName(v.campaignId)}</td>
                    <td className="py-2 pr-3 text-right text-[var(--portal-text)]">{fmt(v.impressions)}</td>
                    <td className="py-2 pr-3 text-right text-[var(--portal-text)]">{fmt(v.clicks)}</td>
                    <td className="py-2 pr-3 text-right text-[var(--portal-text)]">{v.ctr || "0"}%</td>
                    <td className="py-2 pr-3 text-right text-emerald-400">{fmt(v.conversions)}</td>
                    <td className="py-2 text-right text-[var(--portal-accent)] font-medium">{formatKr(v.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {uniqueLandingPages.size > 1 && (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="landing-page-comparison">
          <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4">Landingsside-sammenligning</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--portal-border)]">
                  <th className="text-left text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Landingsside</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Visn.</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Klikk</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2 pr-3">Konv.</th>
                  <th className="text-right text-[10px] font-medium text-[var(--portal-text-muted)] py-2">Inntekt</th>
                </tr>
              </thead>
              <tbody>
                {Array.from(uniqueLandingPages.values()).map(lp => (
                  <tr key={lp.lpId} className="border-b border-[var(--portal-border)]">
                    <td className="py-2 pr-3 text-[var(--portal-text)]">{lp.lpId === "default" ? "Standard" : lp.lpId}</td>
                    <td className="py-2 pr-3 text-right text-[var(--portal-text)]">{fmt(lp.impressions)}</td>
                    <td className="py-2 pr-3 text-right text-[var(--portal-text)]">{fmt(lp.clicks)}</td>
                    <td className="py-2 pr-3 text-right text-emerald-400">{fmt(lp.conversions)}</td>
                    <td className="py-2 text-right text-[var(--portal-accent)] font-medium">{formatKr(lp.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {trends && trends.length > 0 && (
          <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="report-trend">
            <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
              <TrendingUp size={16} className="text-[var(--portal-accent)]" /> Daglig trend
            </h3>
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-[var(--portal-text-muted)]">Besok</span>
                  <span className="text-[10px] text-[var(--portal-accent)]">{fmt(trends.reduce((s, d) => s + d.sessions, 0))} totalt</span>
                </div>
                <div className="flex items-end gap-0.5 h-16">
                  {trends.map(d => {
                    const maxS = Math.max(...trends.map(t => t.sessions), 1);
                    return (
                      <div key={`s-${d.date}`} className="flex-1 flex flex-col justify-end">
                        <div
                          className="w-full bg-[var(--portal-accent)] rounded-t-sm"
                          style={{ height: `${(d.sessions / maxS) * 56}px`, minHeight: d.sessions > 0 ? "2px" : "0" }}
                          title={`${d.date}: ${d.sessions}`}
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
          <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5" data-testid="report-funnel">
            <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
              <Layers size={16} className="text-[var(--portal-accent)]" /> Konverteringstrakt
            </h3>
            <div className="space-y-3">
              {[
                { label: "Landing", value: funnel.landing, color: "bg-[var(--portal-accent)]" },
                { label: "Produktvisning", value: funnel.productView, color: "bg-amber-500" },
                { label: "Bestilling", value: funnel.checkoutStart, color: "bg-orange-500" },
                { label: "Kjop", value: funnel.checkoutComplete, color: "bg-emerald-500" },
              ].map((step, i, arr) => {
                const maxVal = Math.max(...arr.map(s => s.value), 1);
                const w = Math.max((step.value / maxVal) * 100, 4);
                return (
                  <div key={step.label}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-[var(--portal-text)]">{step.label}</span>
                      <span className="text-xs font-bold text-[var(--portal-text)]">{fmt(step.value)}</span>
                    </div>
                    <div className="h-5 bg-stone-800 rounded overflow-hidden">
                      <div className={`h-full ${step.color} rounded`} style={{ width: `${w}%` }} />
                    </div>
                    {i < arr.length - 1 && <div className="flex justify-center py-0.5"><ArrowRight size={10} className="text-[var(--portal-text-muted)] rotate-90" /></div>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <AutopilotReport />
      </div>
    </div>
  );
}
