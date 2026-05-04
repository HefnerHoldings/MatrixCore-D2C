import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Users, BarChart3, ExternalLink, FileText, Loader2, AlertTriangle,
  TrendingUp, TrendingDown, Target, ChevronDown, Sparkles, ArrowRight,
} from "lucide-react";
import type { PartnerInfo } from "../PartnerPortal";

type Dimension = "age" | "gender" | "region" | "device" | "placement";

const DIMENSIONS: { id: Dimension; label: string }[] = [
  { id: "age", label: "Alder" },
  { id: "gender", label: "Kjønn" },
  { id: "region", label: "Region" },
  { id: "device", label: "Enhet" },
  { id: "placement", label: "Plassering" },
];

function roasColor(roas: number): string {
  if (roas >= 3) return "text-emerald-400";
  if (roas >= 2) return "text-lime-400";
  if (roas >= 1) return "text-amber-400";
  return "text-red-400";
}

function roasBg(roas: number): string {
  if (roas >= 3) return "bg-emerald-500/15";
  if (roas >= 2) return "bg-lime-500/15";
  if (roas >= 1) return "bg-amber-500/15";
  return "bg-red-500/15";
}

export function PerformanceAnalytics({ partner }: { partner: PartnerInfo }) {
  const [dimension, setDimension] = useState<Dimension>("age");
  const [expandedReport, setExpandedReport] = useState<string | null>(null);

  const demographics = useQuery({
    queryKey: ["partner-demographics", dimension],
    queryFn: async () => {
      const res = await fetch(`/api/partner/performance-analytics/demographics?dimension=${dimension}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const landingPages = useQuery({
    queryKey: ["partner-landing-pages"],
    queryFn: async () => {
      const res = await fetch("/api/partner/performance-analytics/landing-pages", { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const reports = useQuery({
    queryKey: ["partner-reports"],
    queryFn: async () => {
      const res = await fetch("/api/partner/performance-analytics/reports", { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const demoData = demographics.data || [];
  const totalSpend = demoData.reduce((s: number, d: any) => s + d.spend, 0);
  const totalRevenue = demoData.reduce((s: number, d: any) => s + d.revenue, 0);
  const totalConversions = demoData.reduce((s: number, d: any) => s + d.conversions, 0);
  const overallRoas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(1) : "0";

  return (
    <div className="space-y-8" data-testid="partner-performance-analytics">
      <div>
        <h2 className="text-lg font-bold text-white" data-testid="text-section-title">Ytelsesanalyse</h2>
        <p className="text-xs text-stone-500 mt-0.5">Se hvem som responderer best på annonsene dine</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg p-3" data-testid="metric-total-spend">
          <div className="flex items-center gap-1.5 text-stone-500 text-[10px] mb-1">
            <TrendingDown size={12} />Totalt forbruk
          </div>
          <div className="text-white font-bold">{Math.round(totalSpend).toLocaleString("nb-NO")} kr</div>
        </div>
        <div className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg p-3" data-testid="metric-total-revenue">
          <div className="flex items-center gap-1.5 text-stone-500 text-[10px] mb-1">
            <TrendingUp size={12} />Inntekt
          </div>
          <div className="text-white font-bold">{Math.round(totalRevenue).toLocaleString("nb-NO")} kr</div>
        </div>
        <div className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg p-3" data-testid="metric-conversions">
          <div className="flex items-center gap-1.5 text-stone-500 text-[10px] mb-1">
            <Target size={12} />Konverteringer
          </div>
          <div className="text-white font-bold">{totalConversions}</div>
        </div>
        <div className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg p-3" data-testid="metric-roas">
          <div className="flex items-center gap-1.5 text-stone-500 text-[10px] mb-1">
            <BarChart3 size={12} />ROAS
          </div>
          <div className={`font-bold ${roasColor(parseFloat(overallRoas))}`}>{overallRoas}x</div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Users size={14} className="text-stone-400" />
            Demografisk breakdown
          </h3>
          <div className="flex items-center gap-1.5">
            {DIMENSIONS.map(d => (
              <button
                key={d.id}
                onClick={() => setDimension(d.id)}
                className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                  dimension === d.id
                    ? "bg-[var(--portal-accent)]/20 text-[var(--portal-accent)]"
                    : "bg-stone-800 text-stone-500 hover:text-white"
                }`}
                data-testid={`dimension-${d.id}`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {demographics.isError ? (
          <div className="text-center py-12" data-testid="error-demographics">
            <AlertTriangle size={28} className="mx-auto text-red-400 mb-2" />
            <p className="text-stone-400 text-xs mb-3">Kunne ikke laste demografi-data</p>
            <button onClick={() => demographics.refetch()} className="px-3 py-1.5 bg-stone-800 text-stone-300 rounded text-xs hover:bg-stone-700">Prøv igjen</button>
          </div>
        ) : demographics.isLoading ? (
          <div className="flex items-center justify-center py-16 text-stone-500">
            <Loader2 className="animate-spin mr-2" size={16} />Laster data...
          </div>
        ) : !demoData.length ? (
          <div className="text-center py-16 text-stone-500">
            <Users size={28} className="mx-auto mb-2 opacity-40" />
            <p className="text-xs">Ingen demografiske data tilgjengelig</p>
          </div>
        ) : (
          <div className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-800">
                  <th className="text-left px-3 py-2.5 text-stone-400 font-medium">{DIMENSIONS.find(d => d.id === dimension)?.label}</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">Visninger</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">Klikk</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">CTR</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">Konv.</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {demoData.map((row: any, i: number) => (
                  <tr key={i} className="border-b border-stone-800/50 hover:bg-stone-800/20">
                    <td className="px-3 py-2 text-white font-medium">{row.value}</td>
                    <td className="px-3 py-2 text-right text-stone-300">{row.impressions.toLocaleString("nb-NO")}</td>
                    <td className="px-3 py-2 text-right text-stone-300">{row.clicks.toLocaleString("nb-NO")}</td>
                    <td className="px-3 py-2 text-right text-stone-300">{row.ctr}%</td>
                    <td className="px-3 py-2 text-right text-stone-300">{row.conversions}</td>
                    <td className="px-3 py-2 text-right">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${roasBg(row.roas)} ${roasColor(row.roas)}`}>
                        {row.roas}x
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
          <ExternalLink size={14} className="text-stone-400" />
          Landingssider
        </h3>
        {landingPages.isError ? (
          <div className="text-center py-12" data-testid="error-landing-pages">
            <AlertTriangle size={28} className="mx-auto text-red-400 mb-2" />
            <p className="text-stone-400 text-xs mb-3">Kunne ikke laste landingsside-data</p>
            <button onClick={() => landingPages.refetch()} className="px-3 py-1.5 bg-stone-800 text-stone-300 rounded text-xs hover:bg-stone-700">Prøv igjen</button>
          </div>
        ) : landingPages.isLoading ? (
          <div className="flex items-center justify-center py-12 text-stone-500">
            <Loader2 className="animate-spin mr-2" size={16} />Laster...
          </div>
        ) : !landingPages.data?.length ? (
          <div className="text-center py-12 text-stone-500">
            <ExternalLink size={24} className="mx-auto mb-2 opacity-40" />
            <p className="text-xs">Ingen landingssidedata ennå</p>
          </div>
        ) : (
          <div className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-800">
                  <th className="text-left px-3 py-2.5 text-stone-400 font-medium">URL</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">Klikk</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">Konv.</th>
                  <th className="text-right px-3 py-2.5 text-stone-400 font-medium">Konv.rate</th>
                </tr>
              </thead>
              <tbody>
                {landingPages.data.map((lp: any, i: number) => (
                  <tr key={i} className="border-b border-stone-800/50">
                    <td className="px-3 py-2 text-white truncate max-w-[200px]">{lp.label || lp.url}</td>
                    <td className="px-3 py-2 text-right text-stone-300">{lp.clicks}</td>
                    <td className="px-3 py-2 text-right text-stone-300">{lp.conversions}</td>
                    <td className={`px-3 py-2 text-right ${lp.conversionRate > 3 ? "text-emerald-400" : "text-stone-400"}`}>
                      {lp.conversionRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(reports.data?.length || 0) > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
            <FileText size={14} className="text-stone-400" />
            AI-rapporter
          </h3>
          <div className="space-y-2">
            {reports.data.map((report: any) => (
              <div key={report.id} className="bg-[var(--portal-card-deep)] border border-stone-800 rounded-lg overflow-hidden" data-testid={`report-${report.id}`}>
                <button
                  onClick={() => setExpandedReport(expandedReport === report.id ? null : report.id)}
                  className="w-full flex items-center justify-between p-3 text-left hover:bg-stone-800/20 transition-colors"
                >
                  <div>
                    <span className="text-white text-xs font-medium">
                      {report.reportType === "weekly" ? "Ukentlig rapport" : report.reportType}
                    </span>
                    <span className="text-stone-500 text-[10px] ml-2">
                      {new Date(report.createdAt).toLocaleDateString("nb-NO")}
                    </span>
                  </div>
                  <ChevronDown size={14} className={`text-stone-400 transition-transform ${expandedReport === report.id ? "rotate-180" : ""}`} />
                </button>
                {expandedReport === report.id && (
                  <div className="border-t border-stone-800 p-3 space-y-3">
                    <p className="text-stone-300 text-xs">{report.summary}</p>
                    {report.aiGeneratedContent && (
                      <div className="bg-stone-900/50 rounded p-3">
                        <div className="flex items-center gap-1.5 text-[var(--portal-accent)] text-[10px] font-medium mb-1.5">
                          <Sparkles size={10} />AI-analyse
                        </div>
                        <div className="text-stone-300 text-xs whitespace-pre-wrap leading-relaxed">{report.aiGeneratedContent}</div>
                      </div>
                    )}
                    {report.recommendations?.length > 0 && (
                      <ul className="space-y-1">
                        {report.recommendations.map((r: string, i: number) => (
                          <li key={i} className="flex items-start gap-1.5 text-xs">
                            <ArrowRight size={10} className="text-[var(--portal-accent)] mt-0.5 shrink-0" />
                            <span className="text-stone-300">{r}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
