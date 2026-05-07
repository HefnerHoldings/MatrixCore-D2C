import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  TrendingUp, Sparkles,
  Target, DollarSign, ShoppingCart, Eye, MousePointerClick,
  RefreshCw, Filter, Loader2, FileText, Globe, Layers
} from "lucide-react";
import {
  KPICard
} from "./AdsPartnersSeksjon-types";
import { formatKr } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
interface PartnerData {
  id: string;
  name: string;
  isActive: boolean;
  campaigns: string[];
  revenue: number;
  conversions: number;
  visitors: number;
}

interface CampaignData {
  id: string;
  name: string;
  status: string;
  platform: string | null;
  pricingModel: string | null;
  budget: number;
  spent: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  partnerId: string | null;
  variantCount: number;
  activeVariants: number;
}

interface OverviewData {
  partners: PartnerData[];
  campaigns: CampaignData[];
}

function useAdsPartnersOverview() {
  return useQuery<OverviewData>({
    queryKey: ["admin-ads-partners-overview"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ads-partners/overview", { credentials: "include" });
      if (!res.ok) return { partners: [], campaigns: [] };
      return res.json();
    },
  });
}

export function Sporingsrapporter() {
  const { data, isLoading } = useAdsPartnersOverview();
  const [filterPartner, setFilterPartner] = useState("all");
  const [filterCampaign, setFilterCampaign] = useState("all");

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={24} className="animate-spin text-stone-400" />
      </div>
    );
  }

  const partners = data?.partners || [];
  const campaigns = data?.campaigns || [];

  const filteredCampaigns = campaigns.filter(c => {
    if (filterPartner !== "all" && c.partnerId !== filterPartner) return false;
    if (filterCampaign !== "all" && c.id !== filterCampaign) return false;
    return true;
  });

  const totalImpressions = filteredCampaigns.reduce((s, c) => s + c.impressions, 0);
  const totalClicks = filteredCampaigns.reduce((s, c) => s + c.clicks, 0);
  const totalConversions = filteredCampaigns.reduce((s, c) => s + c.conversions, 0);
  const totalRevenue = filteredCampaigns.reduce((s, c) => s + c.revenue, 0);
  const totalSpent = filteredCampaigns.reduce((s, c) => s + c.spent, 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
  const convRate = totalClicks > 0 ? ((totalConversions / totalClicks) * 100).toFixed(1) : "0";
  const roas = totalSpent > 0 ? (totalRevenue / totalSpent).toFixed(1) : "0";

  const funnelSteps = [
    { label: "Visninger", value: totalImpressions, pct: 100 },
    { label: "Klikk", value: totalClicks, pct: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0 },
    { label: "Konvertering", value: totalConversions, pct: totalImpressions > 0 ? (totalConversions / totalImpressions) * 100 : 0 },
  ];

  return (
    <div className="space-y-4" data-testid="panel-ads-partners-sporingsrapporter">
      <div className="flex items-center gap-2 mb-2">
        <TrendingUp size={18} className="text-[#D4AF37]" />
        <h2 className="text-lg font-serif text-[#1C1C1C]">Sporingsrapporter</h2>
      </div>

      <div className="flex items-center gap-3 bg-white border border-stone-200 p-3" data-testid="filter-bar">
        <Filter size={12} className="text-stone-400" />
        <select value={filterPartner} onChange={(e) => setFilterPartner(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-partner">
          <option value="all">Alle partnere</option>
          {partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={filterCampaign} onChange={(e) => setFilterCampaign(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-campaign">
          <option value="all">{t("adsPartnersSeksjonAnalytics:alleKampanjer")}</option>
          {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <KPICard icon={Eye} label="Visninger" value={totalImpressions.toLocaleString("nb-NO")} />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} />
        <KPICard icon={DollarSign} label="Inntekt" value={formatKr(totalRevenue)} />
        <KPICard icon={MousePointerClick} label="CTR" value={`${ctr}%`} />
        <KPICard icon={Target} label="ROAS" value={`${roas}x`} />
        <KPICard icon={TrendingUp} label="Konv.rate" value={`${convRate}%`} />
      </div>

      <div className="bg-white border border-stone-200 overflow-x-auto" data-testid="table-campaign-breakdown">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-stone-50 border-b border-stone-200">
              <th className="text-left px-3 py-2 font-medium text-stone-500">{t("adsPartnersSeksjonAnalytics:kampanje")}</th>
              <th className="text-left px-3 py-2 font-medium text-stone-500">Partner</th>
              <th className="text-left px-3 py-2 font-medium text-stone-500">Plattform</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Visninger</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Klikk</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">CTR</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Konv.</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Inntekt</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">ROAS</th>
            </tr>
          </thead>
          <tbody>
            {filteredCampaigns.length === 0 ? (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-stone-400">{t("adsPartnersSeksjonAnalytics:ingenKampanjerAaVise")}</td></tr>
            ) : filteredCampaigns.map(c => {
              const cCtr = c.impressions > 0 ? ((c.clicks / c.impressions) * 100).toFixed(2) : "0";
              const cRoas = c.spent > 0 ? (c.revenue / c.spent).toFixed(1) : "—";
              const partner = partners.find(p => p.campaigns.includes(c.id));
              return (
                <tr key={c.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-campaign-${c.id}`}>
                  <td className="px-3 py-2 font-medium text-stone-800">{c.name}</td>
                  <td className="px-3 py-2 text-stone-500">{partner?.name || "—"}</td>
                  <td className="px-3 py-2 text-stone-500">{c.platform || "—"}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{c.impressions.toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{c.clicks.toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{cCtr}%</td>
                  <td className="px-3 py-2 text-right text-stone-600">{c.conversions}</td>
                  <td className="px-3 py-2 text-right font-medium text-stone-800">{formatKr(c.revenue)}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{cRoas}x</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-conversion-funnel">
        <h3 className="text-xs font-bold text-stone-700 mb-4">Konverteringstrakt</h3>
        <div className="space-y-2">
          {funnelSteps.map((step, i) => (
            <div key={step.label} className="flex items-center gap-3" data-testid={`funnel-step-${i}`}>
              <span className="text-[10px] text-stone-500 w-20">{step.label}</span>
              <div className="flex-1 h-6 bg-stone-100 overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37] flex items-center px-2"
                  style={{ width: `${Math.max(step.pct, 2)}%` }}
                >
                  <span className="text-[9px] font-medium text-black whitespace-nowrap">{step.value.toLocaleString("nb-NO")}</span>
                </div>
              </div>
              <span className="text-[9px] text-stone-400 w-12 text-right">{step.pct.toFixed(1)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AIAnalyse() {
  const { data, isLoading } = useAdsPartnersOverview();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={24} className="animate-spin text-stone-400" />
      </div>
    );
  }

  const partners = data?.partners || [];
  const campaigns = data?.campaigns || [];

  const totalRevenue = campaigns.reduce((s, c) => s + c.revenue, 0);
  const totalSpent = campaigns.reduce((s, c) => s + c.spent, 0);
  const totalClicks = campaigns.reduce((s, c) => s + c.clicks, 0);
  const totalConversions = campaigns.reduce((s, c) => s + c.conversions, 0);

  const roas = totalSpent > 0 ? totalRevenue / totalSpent : 0;
  const convRate = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;

  const platformGroups: Record<string, { revenue: number; clicks: number; conversions: number; impressions: number; count: number }> = {};
  for (const c of campaigns) {
    const key = c.platform || "other";
    if (!platformGroups[key]) platformGroups[key] = { revenue: 0, clicks: 0, conversions: 0, impressions: 0, count: 0 };
    platformGroups[key].revenue += c.revenue;
    platformGroups[key].clicks += c.clicks;
    platformGroups[key].conversions += c.conversions;
    platformGroups[key].impressions += c.impressions;
    platformGroups[key].count += 1;
  }

  const calcScore = (g: typeof platformGroups[string]) => {
    if (!g || g.count === 0) return 0;
    const cr = g.clicks > 0 ? (g.conversions / g.clicks) * 100 : 0;
    const ctr = g.impressions > 0 ? (g.clicks / g.impressions) * 100 : 0;
    return Math.round(Math.min(100, cr * 10 + ctr * 5 + (g.revenue / 10000)));
  };

  const platformLabels: Record<string, { label: string; icon: typeof FileText }> = {
    vg: { label: "VG / Native", icon: FileText },
    facebook: { label: "Meta / Social", icon: Globe },
    google: { label: "Google", icon: Target },
    other: { label: "Andre", icon: Layers },
  };
  const platformScores = Object.entries(platformGroups).map(([key, val]) => ({
    key,
    label: platformLabels[key]?.label || key,
    icon: platformLabels[key]?.icon || Layers,
    score: calcScore(val),
  }));

  const topCampaigns = [...campaigns]
    .sort((a, b) => {
      const aRate = a.clicks > 0 ? a.conversions / a.clicks : 0;
      const bRate = b.clicks > 0 ? b.conversions / b.clicks : 0;
      return bRate - aRate;
    })
    .slice(0, 5);

  const actionItems: Array<{ type: "increase" | "observe" | "pause"; text: string; priority: "high" | "medium" | "low" }> = [];

  if (topCampaigns.length > 0) {
    actionItems.push({
      type: "increase",
      text: t("adsPartnersSeksjonAnalytics:topCampaigns0nameHarHoeyesteKonverteringsrateVurde", { topCampaigns0name: topCampaigns[0].name }),
      priority: "high",
    });
  }

  const bestPlatform = platformScores.sort((a, b) => b.score - a.score)[0];
  if (bestPlatform && bestPlatform.score > 0) {
    actionItems.push({
      type: "observe",
      text: `${bestPlatform.label} har best score (${bestPlatform.score}/100) — allokér mer budsjett hit`,
      priority: "medium",
    });
  }

  const lowPerformers = campaigns.filter(c => c.clicks > 0 && (c.conversions / c.clicks) < 0.01 && c.spent > 0);
  if (lowPerformers.length > 0) {
    actionItems.push({
      type: "pause",
      text: t("adsPartnersSeksjonAnalytics:lowPerformerslengthKampanjeRHarUnder", { lowPerformerslength: lowPerformers.length }),
      priority: "high",
    });
  }

  if (campaigns.length === 0) {
    actionItems.push({
      type: "observe",
      text: t("adsPartnersSeksjonAnalytics:ingenKampanjerRegistrertOpprettKampanjer"),
      priority: "low",
    });
  }

  const recIcons: Record<string, React.ComponentType<{ size?: number; className?: string }>> = { increase: TrendingUp, observe: Eye, pause: RefreshCw };

  return (
    <div className="space-y-4" data-testid="panel-ads-partners-ai-analyse">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles size={18} className="text-[#D4AF37]" />
        <h2 className="text-lg font-serif text-[#1C1C1C]">AI Analyse</h2>
      </div>

      <div className="bg-white border border-stone-200 p-5" data-testid="panel-ai-summary">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0">
            <Sparkles size={16} className="text-[#D4AF37]" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-stone-800 mb-2">AI Innsikt — Sammendrag</h3>
            {campaigns.length === 0 ? (
              <p className="text-xs text-stone-500">{t("adsPartnersSeksjonAnalytics:ingenDataTilgjengeligEnnaaOpprett")}</p>
            ) : (
              <>
                <p className="text-xs text-stone-600 leading-relaxed mb-3">
                  {t("adsPartnersSeksjonAnalytics:dinPartnerannonseringRoas")} <strong>{roas.toFixed(1)}x</strong> {t("adsPartnersSeksjonAnalytics:medEnKonverteringsratePaa")} <strong>{convRate.toFixed(1)}%</strong>.
                  {t("adsPartnersSeksjonAnalytics:totaltHarPartnerne", { revenue: formatKr(totalRevenue), conversions: totalConversions, campaigns: campaigns.length })}
                </p>
                <div className="flex items-center gap-4 text-[10px] text-stone-500">
                  <span>{campaigns.reduce((s, c) => s + c.variantCount, 0)} annonse-varianter</span>
                  <span>{partners.filter(p => p.isActive).length} aktive partnere</span>
                  <span>{campaigns.filter(c => c.status === "active").length} {t("adsPartnersSeksjonAnalytics:aktiveKampanjer")}</span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {topCampaigns.length > 0 && (
        <div className="bg-white border border-stone-200 p-4" data-testid="panel-top-performers">
          <h3 className="text-xs font-bold text-stone-700 mb-3">{t("adsPartnersSeksjonAnalytics:toppKampanjerEtterKonverteringsrate")}</h3>
          <div className="space-y-2">
            {topCampaigns.map((c, i) => {
              const cr = c.clicks > 0 ? ((c.conversions / c.clicks) * 100).toFixed(1) : "0";
              const partner = partners.find(p => p.campaigns.includes(c.id));
              return (
                <div key={c.id} className="flex items-center gap-3 py-1.5 border-b border-stone-100 last:border-0" data-testid={`top-campaign-${c.id}`}>
                  <span className="text-[10px] font-bold text-[#D4AF37] w-4">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <span className="text-xs text-stone-800">{c.name}</span>
                    {partner && <span className="text-[9px] text-stone-400 ml-2">{partner.name}</span>}
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-stone-500">
                    <span className="font-medium text-[#B8941F]">{cr}% konv.</span>
                    <span>{c.conversions} konv.</span>
                    <span className="font-medium text-stone-700">{formatKr(c.revenue)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {platformScores.length > 0 && (
        <div className="bg-white border border-stone-200 p-5" data-testid="panel-platform-comparison">
          <h3 className="text-sm font-bold text-stone-800 mb-4">Plattform-sammenligning</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {platformScores.map(t => (
              <div key={t.key} className="text-center" data-testid={`platform-score-${t.key}`}>
                <div className={`w-16 h-16 mx-auto flex items-center justify-center text-xl font-bold mb-2 ${
                  t.score >= 70 ? "bg-[#D4AF37]/10 text-[#B8941F]" : t.score >= 40 ? "bg-stone-200 text-stone-700" : "bg-stone-100 text-stone-500"
                }`}>{t.score}</div>
                <div className="flex items-center justify-center gap-1">
                  <t.icon size={12} className="text-stone-400" />
                  <span className="text-xs text-stone-700">{t.label}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {actionItems.length > 0 && (
        <div className="bg-white border border-stone-200 p-4" data-testid="panel-action-items">
          <h3 className="text-xs font-bold text-stone-700 mb-3">Handlingspunkter</h3>
          <div className="space-y-2">
            {actionItems.map((item, i) => {
              const RecIcon = recIcons[item.type];
              const colors = {
                increase: "border-l-[#D4AF37] bg-[#D4AF37]/5",
                observe: "border-l-stone-400 bg-stone-50",
                pause: "border-l-stone-600 bg-stone-100",
              };
              return (
                <div key={i} className={`flex items-start gap-2 p-2 border-l-2 ${colors[item.type]}`} data-testid={`action-item-${i}`}>
                  <RecIcon size={12} className={`mt-0.5 ${item.type === "increase" ? "text-[#B8941F]" : item.type === "observe" ? "text-stone-500" : "text-stone-700"}`} />
                  <div>
                    <span className="text-[10px] font-medium text-stone-700">{item.text}</span>
                    <span className={`text-[8px] ml-2 px-1 py-0.5 ${item.priority === "high" ? "bg-stone-300 text-stone-800" : item.priority === "medium" ? "bg-stone-200 text-stone-600" : "bg-stone-100 text-stone-500"}`}>
                      {item.priority === "high" ? t("adsPartnersSeksjonAnalytics:hoey") : item.priority === "medium" ? "Medium" : "Lav"} prioritet
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
