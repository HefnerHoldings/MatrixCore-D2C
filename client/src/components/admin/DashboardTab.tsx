import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Eye,
  Users,
  MousePointerClick,
  DollarSign,
  TrendingUp,
  TrendingDown,
  Sparkles,
  X,
  RefreshCw,
  Globe,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface DailyTrend {
  date: string;
  pageViews: number;
  sessions: number;
  conversions: number;
}

interface PageConversion {
  url: string;
  views: number;
  conversions: number;
  conversionRate: number;
}

interface SourceConversion {
  source: string;
  sessions: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
}

interface FunnelStats {
  landing: number;
  productView: number;
  checkoutStart: number;
  checkoutComplete: number;
  dropOffRates: { step: string; rate: number }[];
}

interface AnalyticsOverview {
  totalPageViews: number;
  uniqueVisitors: number;
  totalConversions: number;
  conversionRate: number;
  topSources: { source: string; count: number }[];
  topPages: { url: string; count: number }[];
}

interface OrderStats {
  totalOrders: number;
  completedOrders: number;
  failedOrders: number;
  totalRevenue: number;
  averageOrderValue: number;
}

interface AiRecommendation {
  id: string;
  section: string;
  type: string;
  priority: string;
  title: string;
  description: string;
  status: string;
  impact: string;
}

function formatNumber(num: number) {
  return num.toLocaleString("nb-NO");
}

function formatCurrency(num: number) {
  return num.toLocaleString("nb-NO") + " kr";
}

function TrendChart({ data }: { data: DailyTrend[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[250px] text-stone-400 text-sm">
        Ingen trenddata tilgjengelig
      </div>
    );
  }

  const width = 800;
  const height = 250;
  const padding = { top: 20, right: 20, bottom: 40, left: 50 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const maxPV = Math.max(...data.map((d) => d.pageViews), 1);
  const maxConv = Math.max(...data.map((d) => d.conversions), 1);
  const maxY = Math.max(maxPV, maxConv);
  const yStep = Math.ceil(maxY / 4);
  const yMax = yStep * 4 || 4;

  const xScale = (i: number) => padding.left + (i / Math.max(data.length - 1, 1)) * chartW;
  const yScale = (v: number) => padding.top + chartH - (v / yMax) * chartH;

  const buildLine = (key: "pageViews" | "conversions") =>
    data.map((d, i) => `${i === 0 ? "M" : "L"}${xScale(i)},${yScale(d[key])}`).join(" ");

  const buildArea = (key: "pageViews" | "conversions") => {
    const line = data.map((d, i) => `${i === 0 ? "M" : "L"}${xScale(i)},${yScale(d[key])}`).join(" ");
    return `${line} L${xScale(data.length - 1)},${yScale(0)} L${xScale(0)},${yScale(0)} Z`;
  };

  const labelEvery = data.length <= 10 ? 1 : data.length <= 20 ? 3 : 5;
  const gridLines = Array.from({ length: 5 }, (_, i) => i * yStep);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto"
      data-testid="chart-daily-trends"
    >
      {gridLines.map((v) => (
        <g key={v}>
          <line
            x1={padding.left}
            y1={yScale(v)}
            x2={width - padding.right}
            y2={yScale(v)}
            stroke="#e7e5e4"
            strokeDasharray="4 4"
          />
          <text
            x={padding.left - 8}
            y={yScale(v) + 4}
            textAnchor="end"
            className="fill-stone-400"
            fontSize="11"
          >
            {v}
          </text>
        </g>
      ))}

      <path d={buildArea("pageViews")} fill="rgba(96,165,250,0.15)" />
      <path d={buildLine("pageViews")} fill="none" stroke="#60a5fa" strokeWidth="2.5" />

      <path d={buildArea("conversions")} fill="rgba(212,175,55,0.15)" />
      <path d={buildLine("conversions")} fill="none" stroke="#D4AF37" strokeWidth="2.5" />

      {data.map((d, i) => {
        if (i % labelEvery !== 0) return null;
        const label = d.date.slice(5);
        return (
          <text
            key={i}
            x={xScale(i)}
            y={height - 8}
            textAnchor="middle"
            className="fill-stone-400"
            fontSize="10"
          >
            {label}
          </text>
        );
      })}

      <line
        x1={padding.left}
        y1={padding.top + chartH}
        x2={width - padding.right}
        y2={padding.top + chartH}
        stroke="#d6d3d1"
      />
    </svg>
  );
}

export function DashboardTab() {
  const [days, setDays] = useState(30);
  const queryClient = useQueryClient();

  const { data: overview, isLoading } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics-overview", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/overview?days=${days}`);
      return res.json();
    },
  });

  const { data: orderStats } = useQuery<OrderStats>({
    queryKey: ["order-stats", days],
    queryFn: async () => {
      const res = await fetch(`/api/orders/stats?days=${days}`);
      return res.json();
    },
  });

  const { data: dailyTrends } = useQuery<DailyTrend[]>({
    queryKey: ["daily-trends", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/daily-trends?days=${days}`);
      return res.json();
    },
  });

  const { data: funnelStats } = useQuery<FunnelStats>({
    queryKey: ["funnel-stats", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/funnel?days=${days}`);
      return res.json();
    },
  });

  const { data: pageConversions } = useQuery<PageConversion[]>({
    queryKey: ["pages-by-conversion", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/pages-by-conversion?days=${days}`);
      return res.json();
    },
  });

  const { data: sourceConversions } = useQuery<SourceConversion[]>({
    queryKey: ["sources-by-conversion", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/sources-by-conversion?days=${days}`);
      return res.json();
    },
  });

  const { data: recommendations = [] } = useQuery<AiRecommendation[]>({
    queryKey: ["ai-recommendations", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/ai-recommendations?section=dashboard");
      return res.json();
    },
  });

  const generateRecsMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/ai/generate-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section: "dashboard" }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] });
    },
  });

  const dismissRecMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/ai-recommendations/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] });
    },
  });

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8" data-testid="panel-period-selector">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Dashboard</h2>
        <div className="flex items-center gap-2">
          <span className="text-sm text-stone-500">Periode:</span>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                days === d
                  ? "bg-[#D4AF37] text-black font-medium"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
              data-testid={`button-period-${d}`}
            >
              {d} dager
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white rounded-xl p-6 shadow-sm animate-pulse">
              <div className="h-4 bg-stone-200 rounded w-1/2 mb-3" />
              <div className="h-8 bg-stone-200 rounded w-1/3" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8" data-testid="panel-kpi-cards">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 }}
              className="bg-white rounded-xl p-6 shadow-sm"
              data-testid="card-kpi-pageviews"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Sidevisninger</span>
                <Eye size={20} className="text-[#D4AF37]" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-kpi-pageviews">
                {formatNumber(overview?.totalPageViews || 0)}
              </p>
              <div className="flex items-center gap-1 mt-1">
                <TrendingUp size={14} className="text-green-500" />
                <span className="text-xs text-green-600" data-testid="text-kpi-pageviews-trend">siste {days} dager</span>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-white rounded-xl p-6 shadow-sm"
              data-testid="card-kpi-visitors"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Unike besøkende</span>
                <Users size={20} className="text-blue-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-kpi-visitors">
                {formatNumber(overview?.uniqueVisitors || 0)}
              </p>
              <div className="flex items-center gap-1 mt-1">
                <TrendingUp size={14} className="text-green-500" />
                <span className="text-xs text-green-600" data-testid="text-kpi-visitors-trend">siste {days} dager</span>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
              className="bg-white rounded-xl p-6 shadow-sm"
              data-testid="card-kpi-conversions"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Konverteringer</span>
                <MousePointerClick size={20} className="text-green-500" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-kpi-conversions">
                {formatNumber(overview?.totalConversions || 0)}
              </p>
              <div className="flex items-center gap-1 mt-1">
                <TrendingUp size={14} className="text-green-500" />
                <span className="text-xs text-green-600" data-testid="text-kpi-conversions-trend">siste {days} dager</span>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="bg-white rounded-xl p-6 shadow-sm"
              data-testid="card-kpi-revenue"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">Omsetning</span>
                <DollarSign size={20} className="text-[#D4AF37]" />
              </div>
              <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-kpi-revenue">
                {formatCurrency(orderStats?.totalRevenue || 0)}
              </p>
              <div className="flex items-center gap-1 mt-1">
                <TrendingUp size={14} className="text-green-500" />
                <span className="text-xs text-green-600" data-testid="text-kpi-revenue-trend">siste {days} dager</span>
              </div>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="bg-white rounded-xl p-6 shadow-sm mb-8"
            data-testid="card-chart-trends"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-[#1C1C1C]">Trafikk &amp; konverteringer</h3>
              <div className="flex items-center gap-4 text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-blue-400 inline-block rounded" />
                  Sidevisninger
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#D4AF37] inline-block rounded" />
                  Konverteringer
                </span>
              </div>
            </div>
            <TrendChart data={dailyTrends || []} />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="bg-white rounded-xl p-6 shadow-sm mb-8"
            data-testid="card-funnel"
          >
            <h3 className="font-medium text-[#1C1C1C] mb-6 flex items-center gap-2">
              <TrendingUp size={18} className="text-[#D4AF37]" />
              Konverteringstrakt
            </h3>
            {funnelStats ? (
              <div className="space-y-4">
                {[
                  { label: "Landing", value: funnelStats.landing, color: "from-blue-500 to-blue-600", pct: 100 },
                  { label: "Produkt", value: funnelStats.productView, color: "from-indigo-500 to-indigo-600", pct: Math.max(20, (funnelStats.productView / Math.max(funnelStats.landing, 1)) * 100) },
                  { label: "Bestilling", value: funnelStats.checkoutStart, color: "from-purple-500 to-purple-600", pct: Math.max(15, (funnelStats.checkoutStart / Math.max(funnelStats.landing, 1)) * 100) },
                  { label: "Fullført", value: funnelStats.checkoutComplete, color: "from-green-500 to-green-600", pct: Math.max(10, (funnelStats.checkoutComplete / Math.max(funnelStats.landing, 1)) * 100) },
                ].map((step, idx) => (
                  <div key={idx} className="flex items-center gap-4" data-testid={`row-funnel-${idx}`}>
                    <div className="w-24 text-right text-sm font-medium text-stone-700">{step.label}</div>
                    <div className="flex-1 relative">
                      <div
                        className={`h-9 bg-gradient-to-r ${step.color} rounded-lg flex items-center justify-end pr-3 transition-all`}
                        style={{ width: `${step.pct}%` }}
                      >
                        <span className="text-white font-bold text-sm" data-testid={`text-funnel-value-${idx}`}>
                          {formatNumber(step.value)}
                        </span>
                      </div>
                    </div>
                    <div className="w-16 text-left">
                      {idx > 0 && funnelStats.dropOffRates[idx - 1] && (
                        <span
                          className={`text-xs font-medium px-2 py-1 rounded ${
                            funnelStats.dropOffRates[idx - 1].rate > 70
                              ? "bg-red-100 text-red-700"
                              : funnelStats.dropOffRates[idx - 1].rate > 50
                              ? "bg-yellow-100 text-yellow-700"
                              : "bg-green-100 text-green-700"
                          }`}
                          data-testid={`text-funnel-dropoff-${idx}`}
                        >
                          -{funnelStats.dropOffRates[idx - 1].rate}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-stone-500 text-sm text-center py-8">Ingen trakt-data ennå.</p>
            )}
          </motion.div>

          <div className="grid lg:grid-cols-2 gap-8 mb-8">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.35 }}
              className="bg-white rounded-xl p-6 shadow-sm"
              data-testid="card-pages-by-conversion"
            >
              <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <ArrowUpRight size={18} className="text-[#D4AF37]" />
                Topp-sider etter konvertering
              </h3>
              {pageConversions && pageConversions.length > 0 ? (
                <div className="space-y-3">
                  {pageConversions.map((page, idx) => (
                    <div key={idx} className="py-2 border-b border-stone-50 last:border-0" data-testid={`row-page-conv-${idx}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm text-stone-800 truncate max-w-[200px]" title={page.url} data-testid={`text-page-conv-url-${idx}`}>
                          {page.url === "/" ? "Forside" : page.url}
                        </span>
                        <span className="text-sm font-bold text-[#D4AF37]" data-testid={`text-page-conv-rate-${idx}`}>
                          {page.conversionRate.toFixed(1)}%
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-stone-500 mb-1.5">
                        <span data-testid={`text-page-conv-views-${idx}`}>{formatNumber(page.views)} vis.</span>
                        <span data-testid={`text-page-conv-count-${idx}`}>{formatNumber(page.conversions)} konv.</span>
                      </div>
                      <div className="w-full h-1.5 bg-stone-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#D4AF37] rounded-full"
                          style={{ width: `${Math.min(100, page.conversionRate * 10)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-stone-500 text-sm">Ingen konverteringsdata per side ennå.</p>
              )}
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              className="bg-white rounded-xl p-6 shadow-sm"
              data-testid="card-sources-by-conversion"
            >
              <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <Globe size={18} className="text-[#D4AF37]" />
                Trafikkkilder etter konvertering
              </h3>
              {sourceConversions && sourceConversions.length > 0 ? (
                <div className="space-y-3">
                  {sourceConversions.map((src, idx) => {
                    let displaySource = src.source || "Direkte";
                    if (displaySource.includes("__replco") || displaySource.includes("replit.dev")) {
                      displaySource = "Direkte";
                    } else if (displaySource.startsWith("http")) {
                      try {
                        displaySource = new URL(displaySource).hostname.replace("www.", "");
                      } catch {
                        displaySource = displaySource.slice(0, 30);
                      }
                    }
                    return (
                      <div key={idx} className="py-2 border-b border-stone-50 last:border-0" data-testid={`row-source-conv-${idx}`}>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-medium text-stone-800" data-testid={`text-source-conv-name-${idx}`}>
                            {displaySource}
                          </span>
                          <span className="text-sm font-bold text-[#D4AF37]" data-testid={`text-source-conv-rate-${idx}`}>
                            {src.conversionRate.toFixed(1)}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-stone-500">
                          <div className="flex gap-3">
                            <span data-testid={`text-source-conv-sessions-${idx}`}>{formatNumber(src.sessions)} økter</span>
                            <span data-testid={`text-source-conv-count-${idx}`}>{formatNumber(src.conversions)} konv.</span>
                          </div>
                          <span className="font-medium text-green-600" data-testid={`text-source-conv-revenue-${idx}`}>
                            {formatCurrency(src.revenue)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-stone-500 text-sm">Ingen kildedata ennå.</p>
              )}
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45 }}
            className="bg-gradient-to-r from-amber-50 to-yellow-50 rounded-xl p-6 border border-amber-200"
            data-testid="card-ai-recommendations"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-[#1C1C1C] flex items-center gap-2">
                <Sparkles size={18} className="text-[#D4AF37]" />
                AI-anbefalinger
              </h3>
              <Button
                variant="outline"
                size="sm"
                onClick={() => generateRecsMutation.mutate()}
                disabled={generateRecsMutation.isPending}
                data-testid="button-generate-recommendations"
              >
                {generateRecsMutation.isPending ? (
                  <RefreshCw size={14} className="animate-spin mr-1" />
                ) : (
                  <Sparkles size={14} className="mr-1" />
                )}
                Generer forslag
              </Button>
            </div>
            {recommendations.length > 0 ? (
              <div className="space-y-3">
                {recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="bg-white/80 rounded-lg p-4 flex items-start gap-3"
                    data-testid={`card-recommendation-${rec.id}`}
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded ${
                            rec.priority === "high"
                              ? "bg-red-100 text-red-700"
                              : rec.priority === "medium"
                              ? "bg-yellow-100 text-yellow-700"
                              : "bg-green-100 text-green-700"
                          }`}
                          data-testid={`text-recommendation-priority-${rec.id}`}
                        >
                          {rec.priority}
                        </span>
                        {rec.impact && (
                          <span className="text-xs text-stone-500" data-testid={`text-recommendation-impact-${rec.id}`}>
                            {rec.impact}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-stone-800" data-testid={`text-recommendation-title-${rec.id}`}>
                        {rec.title}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5" data-testid={`text-recommendation-desc-${rec.id}`}>
                        {rec.description}
                      </p>
                    </div>
                    <button
                      onClick={() => dismissRecMutation.mutate(rec.id)}
                      className="text-stone-400 hover:text-stone-600 flex-shrink-0"
                      data-testid={`button-dismiss-recommendation-${rec.id}`}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-stone-500 text-sm" data-testid="text-no-recommendations">
                Ingen anbefalinger ennå. Klikk «Generer forslag» for å få AI-anbefalinger.
              </p>
            )}
          </motion.div>
        </>
      )}
    </motion.div>
  );
}
