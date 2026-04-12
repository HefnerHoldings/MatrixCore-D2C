import { useState } from "react";
import {
  BarChart3, TrendingUp, Sparkles,
  Target, DollarSign, ShoppingCart, Eye, MousePointerClick,
  RefreshCw, Filter,
  Image, FileText, Globe
} from "lucide-react";
import {
  MOCK_PARTNERS, MOCK_CAMPAIGNS, LANDING_PAGES,
  formatKr, KPICard
} from "./AdsPartnersSeksjon-types";

export function Sporingsrapporter() {
  const [filterPartner, setFilterPartner] = useState("all");
  const [filterCampaign, setFilterCampaign] = useState("all");
  const [filterPeriod, setFilterPeriod] = useState("30");

  const allAds = MOCK_CAMPAIGNS.flatMap(c =>
    c.adsets.flatMap(as =>
      as.ads.map(ad => ({
        ...ad,
        campaignId: c.id,
        campaignName: c.name,
        partnerId: c.partnerId,
        partnerName: MOCK_PARTNERS.find(p => p.id === c.partnerId)?.name || "",
        type: c.type,
        adsetName: as.name,
        format: as.format,
      }))
    )
  ).filter(ad => {
    if (filterPartner !== "all" && ad.partnerId !== filterPartner) return false;
    if (filterCampaign !== "all" && ad.campaignId !== filterCampaign) return false;
    return true;
  });

  const totalImpressions = allAds.reduce((s, a) => s + a.impressions, 0);
  const totalClicks = allAds.reduce((s, a) => s + a.clicks, 0);
  const totalConversions = allAds.reduce((s, a) => s + a.conversions, 0);
  const totalRevenue = allAds.reduce((s, a) => s + a.revenue, 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
  const convRate = totalClicks > 0 ? ((totalConversions / totalClicks) * 100).toFixed(1) : "0";
  const totalSpent = MOCK_CAMPAIGNS.filter(c => filterPartner === "all" || c.partnerId === filterPartner).filter(c => filterCampaign === "all" || c.id === filterCampaign).reduce((s, c) => s + c.spent, 0);
  const roas = totalSpent > 0 ? (totalRevenue / totalSpent).toFixed(1) : "0";

  const dailyData = Array.from({ length: 7 }, (_, i) => ({
    day: ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"][i],
    visitors: Math.round(totalImpressions / 7 * (0.7 + Math.random() * 0.6)),
    conversions: Math.round(totalConversions / 7 * (0.6 + Math.random() * 0.8)),
    revenue: Math.round(totalRevenue / 7 * (0.5 + Math.random() * 1.0)),
  }));
  const maxDailyVisitors = Math.max(...dailyData.map(d => d.visitors));

  const funnelSteps = [
    { label: "Visninger", value: totalImpressions, pct: 100 },
    { label: "Klikk", value: totalClicks, pct: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0 },
    { label: "Landingsside", value: Math.round(totalClicks * 0.85), pct: totalImpressions > 0 ? (totalClicks * 0.85 / totalImpressions) * 100 : 0 },
    { label: "Handlekurv", value: Math.round(totalConversions * 1.4), pct: totalImpressions > 0 ? (totalConversions * 1.4 / totalImpressions) * 100 : 0 },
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
          {MOCK_PARTNERS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={filterCampaign} onChange={(e) => setFilterCampaign(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-campaign">
          <option value="all">Alle kampanjer</option>
          {MOCK_CAMPAIGNS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterPeriod} onChange={(e) => setFilterPeriod(e.target.value)} className="text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:border-[#D4AF37]" data-testid="select-filter-period">
          <option value="7">Siste 7 dager</option>
          <option value="30">Siste 30 dager</option>
          <option value="90">Siste 90 dager</option>
        </select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-px bg-stone-800">
        <KPICard icon={Eye} label="Besøkende" value={totalImpressions.toLocaleString("nb-NO")} />
        <KPICard icon={ShoppingCart} label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} />
        <KPICard icon={DollarSign} label="Inntekt" value={formatKr(totalRevenue)} />
        <KPICard icon={MousePointerClick} label="CTR" value={`${ctr}%`} />
        <KPICard icon={Target} label="ROAS" value={`${roas}x`} />
        <KPICard icon={TrendingUp} label="Konv.rate" value={`${convRate}%`} />
      </div>

      <div className="bg-white border border-stone-200 overflow-x-auto" data-testid="table-variant-breakdown">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-stone-50 border-b border-stone-200">
              <th className="text-left px-3 py-2 font-medium text-stone-500">Variant</th>
              <th className="text-left px-3 py-2 font-medium text-stone-500">Kampanje</th>
              <th className="text-left px-3 py-2 font-medium text-stone-500">Partner</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Visninger</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Klikk</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">CTR</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Konv.</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Konv.rate</th>
              <th className="text-right px-3 py-2 font-medium text-stone-500">Inntekt</th>
            </tr>
          </thead>
          <tbody>
            {allAds.map(ad => {
              const adCtr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : "0";
              const adConvRate = ad.clicks > 0 ? ((ad.conversions / ad.clicks) * 100).toFixed(1) : "0";
              return (
                <tr key={ad.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-variant-${ad.id}`}>
                  <td className="px-3 py-2 font-medium text-stone-800">{ad.name}</td>
                  <td className="px-3 py-2 text-stone-500">{ad.campaignName}</td>
                  <td className="px-3 py-2 text-stone-500">{ad.partnerName}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{ad.impressions.toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{ad.clicks.toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{adCtr}%</td>
                  <td className="px-3 py-2 text-right text-stone-600">{ad.conversions}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{adConvRate}%</td>
                  <td className="px-3 py-2 text-right font-medium text-stone-800">{formatKr(ad.revenue)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4" data-testid="panel-landing-comparison">
          <h3 className="text-xs font-bold text-stone-700 mb-3">Landingsside-sammenligning</h3>
          <div className="space-y-2">
            {LANDING_PAGES.slice(0, 6).map(lp => (
              <div key={lp.path} className="flex items-center justify-between py-1.5 border-b border-stone-100 last:border-0" data-testid={`lp-row-${lp.path}`}>
                <div>
                  <span className="text-xs text-stone-700">{lp.name}</span>
                  <span className="text-[9px] text-stone-400 font-mono ml-2">{lp.path}</span>
                </div>
                <div className="flex items-center gap-4 text-[10px] text-stone-500">
                  <span>{lp.convRate}% konv.</span>
                  <span>{lp.bounce}% bounce</span>
                  <span>{lp.avgTime} tid</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#1C1C1C] border border-stone-700/50 p-4" data-testid="panel-daily-trend">
          <h3 className="text-xs font-bold text-white mb-3">Daglig trend</h3>
          <div className="flex items-end gap-1 h-32">
            {dailyData.map((d, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full flex flex-col items-center gap-0.5" style={{ height: "100px" }}>
                  <div
                    className="w-full bg-[#D4AF37] min-h-[2px]"
                    style={{ height: `${maxDailyVisitors > 0 ? (d.visitors / maxDailyVisitors) * 100 : 0}%`, marginTop: "auto" }}
                  />
                </div>
                <span className="text-[9px] text-stone-500">{d.day}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 mt-3 text-[9px] text-stone-400">
            <span>Snitt: {Math.round(dailyData.reduce((s, d) => s + d.visitors, 0) / 7).toLocaleString("nb-NO")} vis/dag</span>
            <span>{Math.round(dailyData.reduce((s, d) => s + d.conversions, 0) / 7)} konv/dag</span>
          </div>
        </div>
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
  const allAds = MOCK_CAMPAIGNS.flatMap(c =>
    c.adsets.flatMap(as =>
      as.ads.map(ad => ({
        ...ad,
        campaignId: c.id,
        campaignName: c.name,
        partnerId: c.partnerId,
        type: c.type,
        model: c.model,
        costPerUnit: c.costPerUnit,
        spent: c.spent,
        budget: c.budget,
      }))
    )
  );

  const totalRevenue = allAds.reduce((s, a) => s + a.revenue, 0);
  const totalSpent = MOCK_CAMPAIGNS.reduce((s, c) => s + c.spent, 0);
  const totalImpressions = allAds.reduce((s, a) => s + a.impressions, 0);
  const totalClicks = allAds.reduce((s, a) => s + a.clicks, 0);
  const totalConversions = allAds.reduce((s, a) => s + a.conversions, 0);

  const roas = totalSpent > 0 ? totalRevenue / totalSpent : 0;
  const convRate = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;

  const nativeAds = allAds.filter(a => a.type === "native");
  const displayAds = allAds.filter(a => a.type === "display");
  const contentAds = allAds.filter(a => a.type === "content");

  const calcScore = (ads: typeof allAds) => {
    if (ads.length === 0) return 0;
    const rev = ads.reduce((s, a) => s + a.revenue, 0);
    const clicks = ads.reduce((s, a) => s + a.clicks, 0);
    const conv = ads.reduce((s, a) => s + a.conversions, 0);
    const impr = ads.reduce((s, a) => s + a.impressions, 0);
    const cr = clicks > 0 ? (conv / clicks) * 100 : 0;
    const ctr = impr > 0 ? (clicks / impr) * 100 : 0;
    return Math.round(Math.min(100, cr * 10 + ctr * 5 + (rev / 10000)));
  };

  const nativeScore = calcScore(nativeAds);
  const displayScore = calcScore(displayAds);
  const contentScore = calcScore(contentAds);

  const topAds = [...allAds].sort((a, b) => {
    const aScore = a.clicks > 0 ? (a.conversions / a.clicks) : 0;
    const bScore = b.clicks > 0 ? (b.conversions / b.clicks) : 0;
    return bScore - aScore;
  }).slice(0, 5);

  const recIcons: Record<string, React.ComponentType<{ size?: number; className?: string }>> = { increase: TrendingUp, observe: Eye, pause: RefreshCw };

  const actionItems = [
    { type: "increase" as const, text: `Øk budsjett for "${topAds[0]?.name}" — høyeste konverteringsrate`, priority: "high" as const },
    { type: "observe" as const, text: "Native-kampanjer har best ROAS — vurder å allokere mer budsjett hit", priority: "medium" as const },
    { type: "pause" as const, text: "Retargeting Display har lav konverteringsrate — vurder å pause", priority: "high" as const },
    { type: "increase" as const, text: `Landingsside "${LANDING_PAGES[0]?.name}" har høyest konvertering — send mer trafikk`, priority: "medium" as const },
    { type: "observe" as const, text: "Content-kampanjer har lavere CTR enn native — test nye overskrifter", priority: "low" as const },
  ];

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
            <p className="text-xs text-stone-600 leading-relaxed mb-3">
              Din partnerannonsering viser en samlet ROAS på <strong>{roas.toFixed(1)}x</strong> med en konverteringsrate på <strong>{convRate.toFixed(1)}%</strong>.
              Native-kampanjer presterer best med en score på {nativeScore}/100. Totalt har partnerne generert {formatKr(totalRevenue)} i inntekter
              fra {totalConversions} konverteringer.
            </p>
            <div className="flex items-center gap-4 text-[10px] text-stone-500">
              <span>Basert på {allAds.length} annonse-varianter</span>
              <span>{MOCK_PARTNERS.filter(p => p.isActive).length} aktive partnere</span>
              <span>{MOCK_CAMPAIGNS.filter(c => c.status === "active").length} aktive kampanjer</span>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-top-performers">
        <h3 className="text-xs font-bold text-stone-700 mb-3">Topp 5 varianter (etter konverteringsrate)</h3>
        <div className="space-y-2">
          {topAds.map((ad, i) => {
            const cr = ad.clicks > 0 ? ((ad.conversions / ad.clicks) * 100).toFixed(1) : "0";
            return (
              <div key={ad.id} className="flex items-center gap-3 py-1.5 border-b border-stone-100 last:border-0" data-testid={`top-ad-${ad.id}`}>
                <span className="text-[10px] font-bold text-[#D4AF37] w-4">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <span className="text-xs text-stone-800">{ad.name}</span>
                  <span className="text-[9px] text-stone-400 ml-2">{ad.campaignName}</span>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-stone-500">
                  <span className="font-medium text-emerald-600">{cr}% konv.</span>
                  <span>{ad.conversions} konv.</span>
                  <span className="font-medium text-stone-700">{formatKr(ad.revenue)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-ai-landing-comparison">
        <h3 className="text-xs font-bold text-stone-700 mb-3">Landingsside-sammenligning (AI)</h3>
        <div className="space-y-2">
          {LANDING_PAGES.sort((a, b) => b.convRate - a.convRate).slice(0, 5).map(lp => (
            <div key={lp.path} className="flex items-center gap-3 py-1.5 border-b border-stone-100 last:border-0">
              <div className={`w-7 h-7 flex items-center justify-center text-[10px] font-bold ${
                lp.convRate >= 5 ? "bg-emerald-50 text-emerald-700" : lp.convRate >= 3 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600"
              }`}>{lp.convRate}%</div>
              <div className="flex-1 min-w-0">
                <span className="text-xs text-stone-700">{lp.name}</span>
                <span className="text-[9px] text-stone-400 font-mono ml-2">{lp.path}</span>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500">
                <span>{lp.bounce}% bounce</span>
                <span>{lp.avgTime} tid</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-[#1C1C1C] border border-stone-700/50 p-5" data-testid="panel-type-comparison">
        <h3 className="text-sm font-bold text-white mb-4">Type-sammenligning</h3>
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: "Native", score: nativeScore, icon: FileText },
            { label: "Display", score: displayScore, icon: Image },
            { label: "Content", score: contentScore, icon: Globe },
          ].map(t => (
            <div key={t.label} className="text-center" data-testid={`type-score-${t.label.toLowerCase()}`}>
              <div className={`w-16 h-16 mx-auto flex items-center justify-center text-xl font-bold mb-2 ${
                t.score >= 70 ? "bg-emerald-900/30 text-emerald-400" : t.score >= 40 ? "bg-amber-900/30 text-amber-400" : "bg-red-900/30 text-red-400"
              }`}>{t.score}</div>
              <div className="flex items-center justify-center gap-1">
                <t.icon size={12} className="text-stone-500" />
                <span className="text-xs text-white">{t.label}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-stone-200 p-4" data-testid="panel-action-items">
        <h3 className="text-xs font-bold text-stone-700 mb-3">Handlingspunkter</h3>
        <div className="space-y-2">
          {actionItems.map((item, i) => {
            const RecIcon = recIcons[item.type];
            const colors = {
              increase: "border-l-emerald-500 bg-emerald-50",
              observe: "border-l-amber-500 bg-amber-50",
              pause: "border-l-red-500 bg-red-50",
            };
            return (
              <div key={i} className={`flex items-start gap-2 p-2 border-l-2 ${colors[item.type]}`} data-testid={`action-item-${i}`}>
                <RecIcon size={12} className={`mt-0.5 ${item.type === "increase" ? "text-emerald-600" : item.type === "observe" ? "text-amber-600" : "text-red-600"}`} />
                <div>
                  <span className="text-[10px] font-medium text-stone-700">{item.text}</span>
                  <span className={`text-[8px] ml-2 px-1 py-0.5 ${item.priority === "high" ? "bg-red-100 text-red-600" : item.priority === "medium" ? "bg-amber-100 text-amber-600" : "bg-stone-100 text-stone-500"}`}>
                    {item.priority === "high" ? "Høy" : item.priority === "medium" ? "Medium" : "Lav"} prioritet
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
