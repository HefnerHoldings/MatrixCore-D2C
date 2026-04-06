import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, TrendingUp, ShoppingCart, Eye, MousePointerClick, Target, Star } from "lucide-react";

const PLATFORM_LABELS: Record<string, string> = {
  vg: "VG Native",
  facebook: "Facebook",
  google: "Google",
  tiktok: "TikTok",
  custom: "Egendefinert",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  active: "Aktiv",
  paused: "Pauset",
  completed: "Fullført",
};

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-700",
};

interface RapportData {
  campaign: {
    id: string;
    name: string;
    platform: string;
    status: string;
    startDate: string | null;
    endDate: string | null;
    goalType: string | null;
    goalValue: number | null;
  };
  summary: {
    totalImpressions: number;
    totalClicks: number;
    totalConversions: number;
    totalRevenue: number;
    ctr: string;
    cpa: number;
  };
  variantBreakdown: Array<{
    id: string;
    label: string;
    utmId: string | null;
    utmContent: string;
    headline: string | null;
    impressions: number;
    clicks: number;
    ctr: string;
    conversions: number;
    revenue: number;
    cpa: number;
    isWinner: boolean;
  }>;
  timeChart: Array<{ date: string; clicks: number }>;
}

function fmt(n: number): string {
  return n.toLocaleString("nb-NO");
}

export default function RapportPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const { data, isLoading, isError } = useQuery<RapportData>({
    queryKey: ["rapport", token],
    queryFn: async () => {
      const res = await fetch(`/api/rapport/${token}`);
      if (!res.ok) throw new Error("Rapport ikke funnet");
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
    staleTime: 4 * 60 * 1000,
    enabled: !!token,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center" data-testid="rapport-loading">
        <p className="text-stone-400 text-sm animate-pulse">Laster rapport...</p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center" data-testid="rapport-error">
        <div className="text-center p-8">
          <BarChart3 size={48} className="mx-auto text-stone-300 mb-4" />
          <p className="text-stone-700 font-medium mb-1">Rapport ikke funnet</p>
          <p className="text-stone-400 text-sm">Denne rapporten eksisterer ikke eller har utløpt.</p>
        </div>
      </div>
    );
  }

  const { campaign, summary, variantBreakdown, timeChart } = data;
  const platform = PLATFORM_LABELS[campaign.platform] || campaign.platform;

  const maxClicks = Math.max(...timeChart.map(d => d.clicks), 1);

  const GOAL_LABELS: Record<string, string> = {
    klikk: "Klikk",
    konverteringer: "Konverteringer",
    omsetning: "Omsetning (kr)",
    cpa: "Maks CPA (kr)",
  };

  return (
    <div className="min-h-screen bg-stone-50" data-testid="rapport-page">
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-start justify-between mb-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <BarChart3 size={18} className="text-stone-600" />
              <h1 className="text-xl font-bold text-stone-900" data-testid="rapport-campaign-name">{campaign.name}</h1>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[10px] font-medium px-1.5 py-0.5 ${STATUS_COLORS[campaign.status] || "bg-stone-100 text-stone-600"}`} data-testid="rapport-status">
                {STATUS_LABELS[campaign.status] || campaign.status}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600" data-testid="rapport-platform">{platform}</span>
              {campaign.startDate && (
                <span className="text-xs text-stone-400">
                  {new Date(campaign.startDate).toLocaleDateString("nb-NO")}
                  {campaign.endDate && ` – ${new Date(campaign.endDate).toLocaleDateString("nb-NO")}`}
                </span>
              )}
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-stone-400">Oppdateres hvert 5. min</p>
            <p className="text-[10px] text-stone-400">betakaroten.plus</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200 mb-5">
          {[
            { label: "Visninger", value: fmt(summary.totalImpressions), icon: <Eye size={14} /> },
            { label: "Klikk", value: fmt(summary.totalClicks), icon: <MousePointerClick size={14} /> },
            { label: "CTR", value: `${summary.ctr}%`, icon: <BarChart3 size={14} /> },
            { label: "Konverteringer", value: fmt(summary.totalConversions), icon: <ShoppingCart size={14} /> },
            { label: "Omsetning", value: summary.totalRevenue > 0 ? `${fmt(summary.totalRevenue)} kr` : "–", icon: <TrendingUp size={14} /> },
            { label: "CPA", value: summary.cpa > 0 ? `${fmt(summary.cpa)} kr` : "–", icon: <Target size={14} /> },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-rapport-${kpi.label}`}>
              <div className="flex items-center gap-1.5 text-stone-400 mb-1">{kpi.icon}<span className="text-[10px]">{kpi.label}</span></div>
              <p className="text-lg font-bold text-stone-900">{kpi.value}</p>
            </div>
          ))}
        </div>

        {timeChart.length > 0 && (
          <div className="bg-white border border-stone-200 p-4 mb-5" data-testid="time-chart">
            <h2 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><Eye size={14} /> Klikk per dag (siste 30 dager)</h2>
            <div className="flex items-end gap-1 h-20">
              {timeChart.map((d) => (
                <div key={d.date} className="flex-1 flex flex-col items-center gap-0.5">
                  <div
                    className="w-full bg-[#D4AF37] transition-all"
                    style={{ height: `${(d.clicks / maxClicks) * 64}px`, minHeight: d.clicks > 0 ? "2px" : "0" }}
                    title={`${d.date}: ${d.clicks} klikk`}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-between mt-1">
              <span className="text-[9px] text-stone-400">{timeChart[0]?.date}</span>
              <span className="text-[9px] text-stone-400">{timeChart[timeChart.length - 1]?.date}</span>
            </div>
          </div>
        )}

        <div className="bg-white border border-stone-200 p-4" data-testid="variant-breakdown-table">
          <h2 className="text-xs font-bold text-stone-700 mb-3 flex items-center gap-1.5"><BarChart3 size={14} /> Variant-breakdown</h2>
          {variantBreakdown.length === 0 ? (
            <p className="text-xs text-stone-400">Ingen varianter ennå</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-4">Variant</th>
                    <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-3">utm_id</th>
                    <th className="text-left text-[10px] font-medium text-stone-500 py-2 pr-3">utm_content</th>
                    <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Imp.</th>
                    <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Klikk</th>
                    <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">CTR</th>
                    <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Konv.</th>
                    <th className="text-right text-[10px] font-medium text-stone-500 py-2 pr-3">Omsetn.</th>
                    <th className="text-right text-[10px] font-medium text-stone-500 py-2">CPA</th>
                  </tr>
                </thead>
                <tbody>
                  {variantBreakdown.map((v) => (
                    <tr
                      key={v.id}
                      className={`border-b border-stone-50 ${v.isWinner ? "bg-[#D4AF37]/5" : ""}`}
                      data-testid={`rapport-row-${v.id}`}
                    >
                      <td className="py-2 pr-4">
                        <div className="flex items-center gap-1">
                          <span className="font-medium text-stone-800">{v.label}</span>
                          {v.isWinner && <Star size={10} className="text-[#D4AF37]" fill="currentColor" />}
                        </div>
                        {v.headline && <p className="text-[10px] text-stone-400 truncate max-w-[120px]">{v.headline}</p>}
                      </td>
                      <td className="py-2 pr-3 text-stone-500 font-mono text-[10px]">{v.utmId || "–"}</td>
                      <td className="py-2 pr-3 text-stone-500 font-mono text-[10px]">{v.utmContent || "–"}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{fmt(v.impressions)}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{fmt(v.clicks)}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.ctr}%</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.conversions}</td>
                      <td className="py-2 pr-3 text-right text-stone-700">{v.revenue > 0 ? `${fmt(v.revenue)} kr` : "–"}</td>
                      <td className="py-2 text-right text-stone-700">{v.cpa > 0 ? `${fmt(v.cpa)} kr` : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <p className="text-center text-[10px] text-stone-300 mt-6">Powered by betakaroten.plus · Rapport oppdateres automatisk</p>
      </div>
    </div>
  );
}
