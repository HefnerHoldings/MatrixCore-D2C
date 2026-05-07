import React, { useState, useMemo } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  Signal,
  Megaphone,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import {
  type SalesDashboardData,
  type ChannelQualityItem,
  type CampaignItem,
} from "./OrdersTab-types";
import { formatKr } from "@/lib/admin-utils";

type ChannelSortKey = keyof ChannelQualityItem;
type ChannelSortDir = "asc" | "desc";
type CampaignSortKey = keyof CampaignItem;

const CHANNEL_COLORS: Record<string, string> = {
  facebook: "#1877F2",
  google: "#EA4335",
  instagram: "#E4405F",
  tiktok: "#000000",
  direct: "#D4AF37",
  organisk: "#22C55E",
  artikkel: "#8B5CF6",
  email: "#F59E0B",
  sms: "#06B6D4",
};

function getChannelColor(source: string) {
  return CHANNEL_COLORS[source.toLowerCase()] || "#78716C";
}

function getQualityBadge(score: number) {
  if (score >= 70) return { bg: "bg-stone-100", text: "text-stone-700", border: "border-stone-200" };
  if (score >= 40) return { bg: "bg-stone-50", text: "text-stone-600", border: "border-stone-200" };
  return { bg: "bg-stone-50", text: "text-stone-600", border: "border-stone-200" };
}

function formatDurationShort(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export function ChannelQualityDashboard({ data }: { data: SalesDashboardData }) {
  const { t } = useTranslation();
  const [sortKey, setSortKey] = useState<ChannelSortKey>("qualityScore");
  const [sortDir, setSortDir] = useState<ChannelSortDir>("desc");
  const [expandedSource, setExpandedSource] = useState<string | null>(null);
  const [campSortKey, setCampSortKey] = useState<CampaignSortKey>("revenue");
  const [campSortDir, setCampSortDir] = useState<ChannelSortDir>("desc");

  const toggleSort = (key: ChannelSortKey) => {
    if (sortKey === key) {
      setSortDir(d => d === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const toggleCampSort = (key: CampaignSortKey) => {
    if (campSortKey === key) {
      setCampSortDir(d => d === "asc" ? "desc" : "asc");
    } else {
      setCampSortKey(key);
      setCampSortDir("desc");
    }
  };

  const sortedChannels = useMemo(() => {
    return [...data.channelQuality].sort((a, b) => {
      const aVal = a[sortKey] ?? 0;
      const bVal = b[sortKey] ?? 0;
      if (typeof aVal === "string" && typeof bVal === "string") {
        return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortDir === "asc" ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
  }, [data.channelQuality, sortKey, sortDir]);

  const sortedCampaigns = useMemo(() => {
    return [...data.salesByCampaign].sort((a, b) => {
      const aVal = a[campSortKey] ?? 0;
      const bVal = b[campSortKey] ?? 0;
      if (typeof aVal === "string" && typeof bVal === "string") {
        return campSortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return campSortDir === "asc" ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
  }, [data.salesByCampaign, campSortKey, campSortDir]);

  const totalOrders = data.channelQuality.reduce((s, c) => s + c.orders, 0);
  const maxConvRate = Math.max(...data.channelQuality.map(c => c.conversionRate), 0.01);

  const bestChannel = sortedChannels.length > 0 ? data.channelQuality.reduce((best, ch) => ch.qualityScore > best.qualityScore ? ch : best, data.channelQuality[0]) : null;
  const highBounce = data.channelQuality.filter(c => c.bounceRate > 70 && c.totalSessions > 5);

  const SortIcon = ({ col }: { col: ChannelSortKey }) => {
    if (sortKey !== col) return <ArrowUpDown size={10} className="text-stone-300 ml-0.5" />;
    return sortDir === "asc" ? <ArrowUp size={10} className="text-[#D4AF37] ml-0.5" /> : <ArrowDown size={10} className="text-[#D4AF37] ml-0.5" />;
  };

  const CampSortIcon = ({ col }: { col: CampaignSortKey }) => {
    if (campSortKey !== col) return <ArrowUpDown size={10} className="text-stone-300 ml-0.5" />;
    return campSortDir === "asc" ? <ArrowUp size={10} className="text-[#D4AF37] ml-0.5" /> : <ArrowDown size={10} className="text-[#D4AF37] ml-0.5" />;
  };

  return (
    <div className="space-y-6">
      <DashboardSection
        title={t("orders.channels.title")}
        icon={<Signal size={18} />}
        description={t("orders.channels.description")}
        testId="section-channel-quality"
      >
        {data.channelQuality.length > 0 && (
          <div className="mb-6" data-testid="panel-channel-distribution">
            <p className="text-[11px] text-stone-500 mb-2 font-medium">{t("orders.channels.orderDistribution")}</p>
            <div className="flex h-6 overflow-hidden border border-stone-200">
              {sortedChannels.filter(c => c.orders > 0).map((ch) => {
                const pct = totalOrders > 0 ? (ch.orders / totalOrders) * 100 : 0;
                if (pct < 1) return null;
                return (
                  <div
                    key={ch.source}
                    className="relative group h-full flex items-center justify-center text-[9px] font-semibold text-white overflow-hidden"
                    style={{ width: `${pct}%`, backgroundColor: getChannelColor(ch.source), minWidth: pct > 3 ? undefined : "24px" }}
                    data-testid={`bar-channel-${ch.source}`}
                  >
                    {pct > 8 && <span>{ch.source}</span>}
                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 hidden group-hover:block bg-stone-800 text-white text-[10px] px-2 py-1 whitespace-nowrap z-10 rounded">
                      {t("orders.channels.ordersTooltip", { source: ch.source, orders: ch.orders, pct: pct.toFixed(1) })}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-3 mt-2">
              {sortedChannels.filter(c => c.orders > 0).map((ch) => (
                <div key={ch.source} className="flex items-center gap-1 text-[10px] text-stone-500">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getChannelColor(ch.source) }} />
                  {ch.source}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="overflow-x-auto" data-testid="table-channel-quality">
          <table className="w-full">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                {([
                  ["source", t("orders.channels.columns.source")],
                  ["totalSessions", t("orders.channels.columns.sessions")],
                  ["orders", t("orders.channels.columns.orders")],
                  ["conversionRate", t("orders.channels.columns.conversionRate")],
                  ["cancellationRate", t("orders.channels.columns.cancellationRate")],
                  ["avgPagesPerSession", t("orders.channels.columns.pagesPerSession")],
                  ["avgSessionDuration", t("orders.channels.columns.time")],
                  ["bounceRate", t("orders.channels.columns.bounce")],
                  ["qualityScore", t("orders.channels.columns.qualityScore")],
                  ["revenue", t("orders.channels.columns.revenue")],
                ] as [ChannelSortKey, string][]).map(([key, label]) => (
                  <th
                    key={key}
                    className="text-left text-[10px] font-medium text-stone-500 px-3 py-2 cursor-pointer hover:text-stone-800 select-none whitespace-nowrap"
                    onClick={() => toggleSort(key)}
                    data-testid={`th-channel-${key}`}
                  >
                    <span className="inline-flex items-center gap-0.5">
                      {label}
                      <SortIcon col={key} />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedChannels.map((ch) => {
                const qBadge = getQualityBadge(ch.qualityScore);
                const isExpanded = expandedSource === ch.source;
                return (
                  <React.Fragment key={ch.source}>
                    <tr
                      className="border-b border-stone-50 hover:bg-stone-50 cursor-pointer transition-colors"
                      onClick={() => setExpandedSource(isExpanded ? null : ch.source)}
                      data-testid={`row-channel-${ch.source}`}
                    >
                      <td className="px-3 py-2.5 text-xs font-medium text-stone-800">
                        <span className="inline-flex items-center gap-1.5">
                          {isExpanded ? <ChevronDown size={12} className="text-stone-400" /> : <ChevronRight size={12} className="text-stone-400" />}
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getChannelColor(ch.source) }} />
                          {ch.source}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{ch.totalSessions.toLocaleString("nb-NO")}</td>
                      <td className="px-3 py-2.5 text-xs text-stone-600 font-medium">{ch.orders}</td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          <div className="w-16 h-1.5 bg-stone-100 overflow-hidden">
                            <div className="h-full bg-[#D4AF37]" style={{ width: `${(ch.conversionRate / maxConvRate) * 100}%` }} />
                          </div>
                          <span className="text-stone-700 font-medium">{ch.conversionRate}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{ch.cancellationRate}%</td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{ch.avgPagesPerSession}</td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{formatDurationShort(ch.avgSessionDuration)}</td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{ch.bounceRate}%</td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold ${qBadge.bg} ${qBadge.text} border ${qBadge.border}`} data-testid={`badge-quality-${ch.source}`}>
                          {ch.qualityScore}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-800 font-medium text-right">{formatKr(ch.revenue)}</td>
                    </tr>
                    {isExpanded && (
                      <tr key={`${ch.source}-detail`} className="bg-stone-50/50">
                        <td colSpan={10} className="px-6 py-3">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <p className="text-[10px] font-semibold text-stone-500 mb-2">UTM Medium</p>
                              {data.salesByMedium.filter(m => m.medium !== "none").length > 0 ? (
                                <div className="space-y-1">
                                  {data.salesByMedium.filter(m => m.medium !== "none").map((m, i) => (
                                    <div key={i} className="flex justify-between text-[11px] text-stone-600 py-0.5 border-b border-stone-100 last:border-0">
                                      <span>{m.medium}</span>
                                      <span className="font-medium">{m.orders} {t("orders.channels.columns.orders").toLowerCase()} · {formatKr(m.revenue)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-[11px] text-stone-400 italic">{t("orders.channels.noMedium")}</p>
                              )}
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-500 mb-2">UTM Content</p>
                              {data.salesByContent.filter(c => c.content !== "none").length > 0 ? (
                                <div className="space-y-1">
                                  {data.salesByContent.filter(c => c.content !== "none").map((c, i) => (
                                    <div key={i} className="flex justify-between text-[11px] text-stone-600 py-0.5 border-b border-stone-100 last:border-0">
                                      <span className="truncate max-w-[120px]">{c.content}</span>
                                      <span className="font-medium">{c.orders} {t("orders.channels.columns.orders").toLowerCase()} · {formatKr(c.revenue)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-[11px] text-stone-400 italic">{t("orders.channels.noContent")}</p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {sortedChannels.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-stone-500 text-sm">
                    {t("orders.channels.noData")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {(bestChannel || highBounce.length > 0) && (
          <div className="mt-4 space-y-2" data-testid="panel-channel-insights">
            {bestChannel && (
              <div className="flex items-start gap-2 p-3 bg-stone-50 border border-stone-100 text-[12px] text-stone-800">
                <Lightbulb size={14} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                <span data-testid="text-insight-best-channel">
                  {t("orders.channels.bestChannel", { source: bestChannel.source, conv: bestChannel.conversionRate, cancel: bestChannel.cancellationRate, score: bestChannel.qualityScore })}
                </span>
              </div>
            )}
            {highBounce.map(ch => (
              <div key={ch.source} className="flex items-start gap-2 p-3 bg-stone-50 border border-stone-100 text-[12px] text-stone-700">
                <AlertTriangle size={14} className="text-stone-500 mt-0.5 flex-shrink-0" />
                <span data-testid={`text-insight-bounce-${ch.source}`}>
                  {t("orders.channels.bounceWarning", { source: ch.source, bounce: ch.bounceRate })}
                </span>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      {data.salesByCampaign.length > 0 && (
        <DashboardSection
          title={t("orders.channels.campaignsTitle")}
          icon={<Megaphone size={18} />}
          description={t("orders.channels.campaignsDescription")}
          badge={data.salesByCampaign.length}
          testId="section-campaign-overview"
        >
          <div className="overflow-x-auto" data-testid="table-campaign-overview">
            <table className="w-full">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  {([
                    ["campaign", t("orders.channels.campaignColumns.campaign")],
                    ["orders", t("orders.channels.campaignColumns.orders")],
                    ["revenue", t("orders.channels.campaignColumns.revenue")],
                    ["conversionRate", t("orders.channels.campaignColumns.conversionRate")],
                    ["cancellationRate", t("orders.channels.campaignColumns.cancellationRate")],
                  ] as [CampaignSortKey, string][]).map(([key, label]) => (
                    <th
                      key={key}
                      className="text-left text-[10px] font-medium text-stone-500 px-3 py-2 cursor-pointer hover:text-stone-800 select-none whitespace-nowrap"
                      onClick={() => toggleCampSort(key)}
                      data-testid={`th-campaign-${key}`}
                    >
                      <span className="inline-flex items-center gap-0.5">
                        {label}
                        <CampSortIcon col={key} />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedCampaigns.map((camp, idx) => (
                  <tr key={camp.campaign} className="border-b border-stone-50 hover:bg-stone-50 transition-colors" data-testid={`row-campaign-${idx}`}>
                    <td className="px-3 py-2.5 text-xs font-medium text-stone-800">{camp.campaign}</td>
                    <td className="px-3 py-2.5 text-xs text-stone-600">
                      {camp.orders}
                      {camp.cancelledOrders > 0 && (
                        <span className="text-stone-500 ml-1">{t("orders.channels.cancelledSuffix", { count: camp.cancelledOrders })}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-stone-800 font-medium">{formatKr(camp.revenue)}</td>
                    <td className="px-3 py-2.5 text-xs text-stone-600">{camp.conversionRate}%</td>
                    <td className="px-3 py-2.5 text-xs text-stone-600">{camp.cancellationRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DashboardSection>
      )}
    </div>
  );
}
