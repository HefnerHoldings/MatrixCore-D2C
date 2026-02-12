import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  TrendingUp,
  TrendingDown,
  Sparkles,
  X,
  RefreshCw,
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  Activity,
  ShoppingBag,
  Eye,
  CreditCard,
  BarChart3,
  Layers,
  CircleDot,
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

interface ArticleSummary {
  id: string;
  title: string;
  status: string;
  views: number;
  publishedAt: string | null;
  scheduledAt: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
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

interface DashboardTabProps {
  onNavigate?: (tab: string) => void;
}

function fmt(n: number) {
  return n.toLocaleString("nb-NO");
}

function fmtCurrency(n: number) {
  if (n >= 1000) return (n / 1000).toFixed(1).replace(".", ",") + "k kr";
  return n.toLocaleString("nb-NO") + " kr";
}

function fmtCompact(n: number) {
  if (n >= 10000) return (n / 1000).toFixed(0) + "k";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(".", ",") + "k";
  return n.toString();
}

function Sparkline({ data, color = "#D4AF37", height = 32, width = 80 }: { data: number[]; color?: string; height?: number; width?: number }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 4) - 2;
    return `${x},${y}`;
  });
  const areaPoints = [...points, `${width},${height}`, `0,${height}`];

  return (
    <svg width={width} height={height} className="flex-shrink-0">
      <defs>
        <linearGradient id={`sparkGrad-${color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.2" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints.join(" ")} fill={`url(#sparkGrad-${color.replace("#", "")})`} />
      <polyline points={points.join(" ")} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RevenueChart({ data }: { data: DailyTrend[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[200px] text-neutral-400 text-sm">
        Ingen data tilgjengelig enn\u00e5
      </div>
    );
  }

  const w = 720;
  const h = 200;
  const pad = { top: 16, right: 16, bottom: 32, left: 48 };
  const cw = w - pad.left - pad.right;
  const ch = h - pad.top - pad.bottom;

  const maxPV = Math.max(...data.map((d) => d.pageViews), 1);
  const maxConv = Math.max(...data.map((d) => d.conversions), 1);
  const maxY = Math.max(maxPV, maxConv);
  const yStep = Math.ceil(maxY / 4) || 1;
  const yMax = yStep * 4;

  const xScale = (i: number) => pad.left + (i / Math.max(data.length - 1, 1)) * cw;
  const yScale = (v: number) => pad.top + ch - (v / yMax) * ch;

  const buildSmooth = (key: "pageViews" | "conversions") => {
    const pts = data.map((d, i) => ({ x: xScale(i), y: yScale(d[key]) }));
    if (pts.length < 2) return "";
    let path = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const cp1x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * 0.4;
      const cp2x = pts[i].x - (pts[i].x - pts[i - 1].x) * 0.4;
      path += ` C${cp1x},${pts[i - 1].y} ${cp2x},${pts[i].y} ${pts[i].x},${pts[i].y}`;
    }
    return path;
  };

  const buildArea = (key: "pageViews" | "conversions") => {
    const line = buildSmooth(key);
    if (!line) return "";
    return `${line} L${xScale(data.length - 1)},${yScale(0)} L${xScale(0)},${yScale(0)} Z`;
  };

  const gridLines = Array.from({ length: 5 }, (_, i) => i * yStep);
  const labelEvery = data.length <= 7 ? 1 : data.length <= 14 ? 2 : data.length <= 21 ? 3 : 5;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" data-testid="chart-daily-trends">
      {gridLines.map((v) => (
        <g key={v}>
          <line x1={pad.left} y1={yScale(v)} x2={w - pad.right} y2={yScale(v)} stroke="#f5f5f4" strokeWidth="1" />
          <text x={pad.left - 8} y={yScale(v) + 3} textAnchor="end" fill="#a8a29e" fontSize="10" fontFamily="system-ui">
            {v}
          </text>
        </g>
      ))}

      <defs>
        <linearGradient id="areaGradPV" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#78716c" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#78716c" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="areaGradConv" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path d={buildArea("pageViews")} fill="url(#areaGradPV)" />
      <path d={buildSmooth("pageViews")} fill="none" stroke="#78716c" strokeWidth="2" strokeLinecap="round" />

      <path d={buildArea("conversions")} fill="url(#areaGradConv)" />
      <path d={buildSmooth("conversions")} fill="none" stroke="#D4AF37" strokeWidth="2" strokeLinecap="round" />

      {data.map((d, i) => (
        <circle key={`pv-${i}`} cx={xScale(i)} cy={yScale(d.pageViews)} r="2.5" fill="#78716c" opacity="0.6" />
      ))}
      {data.map((d, i) => (
        <circle key={`cv-${i}`} cx={xScale(i)} cy={yScale(d.conversions)} r="2.5" fill="#D4AF37" opacity="0.8" />
      ))}

      {data.map((d, i) => {
        if (i % labelEvery !== 0) return null;
        const parts = d.date.split("-");
        const label = `${parts[2]}/${parts[1]}`;
        return (
          <text key={i} x={xScale(i)} y={h - 6} textAnchor="middle" fill="#a8a29e" fontSize="9" fontFamily="system-ui">
            {label}
          </text>
        );
      })}
    </svg>
  );
}

function FunnelVisual({ funnel }: { funnel: FunnelStats }) {
  const steps = [
    { label: "Besøk", value: funnel.landing, icon: Eye },
    { label: "Produktvisning", value: funnel.productView, icon: ShoppingBag },
    { label: "Kassen", value: funnel.checkoutStart, icon: CreditCard },
    { label: "Kjøp", value: funnel.checkoutComplete, icon: Activity },
  ];

  const maxVal = Math.max(funnel.landing, 1);

  return (
    <div className="space-y-3" data-testid="card-funnel">
      {steps.map((step, idx) => {
        const pct = (step.value / maxVal) * 100;
        const dropRate = idx > 0 && funnel.dropOffRates[idx - 1] ? funnel.dropOffRates[idx - 1].rate : null;
        const Icon = step.icon;

        return (
          <div key={idx}>
            {idx > 0 && dropRate !== null && (
              <div className="flex items-center justify-center py-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <ChevronDown size={12} className="text-neutral-300" />
                  <span className={dropRate > 70 ? "text-red-400 font-medium" : dropRate > 40 ? "text-amber-500" : "text-emerald-500"}>
                    {dropRate}% frafall
                  </span>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3" data-testid={`row-funnel-${idx}`}>
              <div className="w-8 h-8 rounded-lg bg-neutral-50 border border-neutral-100 flex items-center justify-center flex-shrink-0">
                <Icon size={14} className="text-neutral-500" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-neutral-500">{step.label}</span>
                  <span className="text-sm font-semibold text-neutral-800 tabular-nums" data-testid={`text-funnel-value-${idx}`}>
                    {fmt(step.value)}
                  </span>
                </div>
                <div className="h-2 bg-neutral-50 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(pct, 2)}%` }}
                    transition={{ duration: 0.8, delay: idx * 0.15, ease: "easeOut" }}
                    className="h-full rounded-full"
                    style={{
                      background: idx === steps.length - 1
                        ? "linear-gradient(90deg, #D4AF37, #e8c94a)"
                        : `linear-gradient(90deg, rgba(28,28,28,${0.7 - idx * 0.12}), rgba(28,28,28,${0.5 - idx * 0.1}))`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DashboardTab({ onNavigate }: DashboardTabProps) {
  const [days, setDays] = useState(7);
  const queryClient = useQueryClient();

  const { data: overview, isLoading } = useQuery<AnalyticsOverview>({
    queryKey: ["dashboard-overview", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/overview?days=${days}`);
      return res.json();
    },
  });

  const { data: orderStats } = useQuery<OrderStats>({
    queryKey: ["dashboard-orders", days],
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
    queryKey: ["dashboard-funnel", days],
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

  const { data: articles } = useQuery<ArticleSummary[]>({
    queryKey: ["articles"],
    queryFn: async () => {
      const res = await fetch("/api/articles");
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

  const pvTrend = dailyTrends?.map((d) => d.pageViews) || [];
  const convTrend = dailyTrends?.map((d) => d.conversions) || [];
  const sessionTrend = dailyTrends?.map((d) => d.sessions) || [];

  const publishedCount = articles?.filter((a) => a.status === "published").length || 0;
  const draftCount = articles?.filter((a) => a.status === "draft").length || 0;
  const scheduledCount = articles?.filter((a) => a.scheduledAt && new Date(a.scheduledAt) > new Date()).length || 0;

  const nav = (tab: string) => onNavigate?.(tab);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 bg-neutral-100 rounded animate-pulse" />
        <div className="grid grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-neutral-50 rounded-2xl border border-neutral-100 animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-neutral-50 rounded-2xl border border-neutral-100 animate-pulse" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <div className="flex items-center justify-between" data-testid="panel-period-selector">
        <div>
          <h2 className="text-[22px] font-semibold text-neutral-900 tracking-tight">Oversikt</h2>
          <p className="text-sm text-neutral-400 mt-0.5">
            {days === 7 ? "Siste 7 dager" : days === 30 ? "Siste 30 dager" : "Siste 90 dager"}
          </p>
        </div>
        <div className="flex items-center gap-1 bg-neutral-50 border border-neutral-100 rounded-xl p-1">
          {[
            { value: 7, label: "7d" },
            { value: 30, label: "30d" },
            { value: 90, label: "90d" },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => setDays(opt.value)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all ${
                days === opt.value
                  ? "bg-neutral-900 text-white shadow-sm"
                  : "text-neutral-500 hover:text-neutral-700"
              }`}
              data-testid={`button-period-${opt.value}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="panel-kpi-cards">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5 hover:border-neutral-200 transition-colors"
          data-testid="card-kpi-revenue"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-medium text-neutral-400 uppercase tracking-widest">Omsetning</span>
            <Sparkline data={convTrend} color="#D4AF37" />
          </div>
          <p className="text-2xl font-bold text-neutral-900 tracking-tight tabular-nums" data-testid="text-kpi-revenue">
            {fmt(orderStats?.totalRevenue || 0)} <span className="text-sm font-normal text-neutral-400">kr</span>
          </p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-[11px] text-neutral-400">
              {orderStats?.completedOrders || 0} ordre &middot; snitt {fmt(orderStats?.averageOrderValue || 0)} kr
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5 hover:border-neutral-200 transition-colors"
          data-testid="card-kpi-visitors"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-medium text-neutral-400 uppercase tracking-widest">Bes\u00f8kende</span>
            <Sparkline data={sessionTrend} color="#78716c" />
          </div>
          <p className="text-2xl font-bold text-neutral-900 tracking-tight tabular-nums" data-testid="text-kpi-visitors">
            {fmt(overview?.uniqueVisitors || 0)}
          </p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-[11px] text-neutral-400">
              {fmt(overview?.totalPageViews || 0)} sidevisninger
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5 hover:border-neutral-200 transition-colors"
          data-testid="card-kpi-conversions"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-medium text-neutral-400 uppercase tracking-widest">Konvertering</span>
            <Sparkline data={convTrend} color="#16a34a" />
          </div>
          <p className="text-2xl font-bold text-neutral-900 tracking-tight tabular-nums" data-testid="text-kpi-conversions">
            {overview?.conversionRate || 0}<span className="text-sm font-normal text-neutral-400">%</span>
          </p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-[11px] text-neutral-400">
              {fmt(overview?.totalConversions || 0)} totalt
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5 hover:border-neutral-200 transition-colors"
          data-testid="card-kpi-content"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-medium text-neutral-400 uppercase tracking-widest">Innhold</span>
            <div className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span className="text-[10px] text-neutral-400">{publishedCount} live</span>
            </div>
          </div>
          <p className="text-2xl font-bold text-neutral-900 tracking-tight tabular-nums" data-testid="text-kpi-articles">
            {(articles?.length || 0)}
          </p>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-[11px] text-neutral-400">
              {draftCount} utkast &middot; {scheduledCount} planlagt
            </span>
          </div>
        </motion.div>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="lg:col-span-2 bg-white rounded-2xl border border-neutral-100 p-5"
          data-testid="card-chart-trends"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-semibold text-neutral-800">Trafikk & konverteringer</h3>
            </div>
            <div className="flex items-center gap-5 text-[11px] text-neutral-400">
              <span className="flex items-center gap-1.5">
                <span className="w-6 h-[2px] bg-neutral-400 inline-block rounded-full" />
                Sidevisninger
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-6 h-[2px] bg-[#D4AF37] inline-block rounded-full" />
                Konverteringer
              </span>
            </div>
          </div>
          <RevenueChart data={dailyTrends || []} />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-neutral-800">Konverteringstrakt</h3>
            {onNavigate && (
              <button onClick={() => nav("analytics")} className="text-[11px] text-neutral-400 hover:text-neutral-600 flex items-center gap-1 transition-colors" data-testid="button-funnel-details">
                Detaljer <ArrowRight size={10} />
              </button>
            )}
          </div>
          {funnelStats ? (
            <FunnelVisual funnel={funnelStats} />
          ) : (
            <div className="flex items-center justify-center h-40 text-neutral-300 text-sm">
              Ingen data enn\u00e5
            </div>
          )}
        </motion.div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5"
          data-testid="card-sources-by-conversion"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-neutral-800">Trafikkkilder</h3>
            {onNavigate && (
              <button onClick={() => nav("analytics")} className="text-[11px] text-neutral-400 hover:text-neutral-600 flex items-center gap-1 transition-colors">
                Se alle <ArrowRight size={10} />
              </button>
            )}
          </div>
          {sourceConversions && sourceConversions.length > 0 ? (
            <div className="space-y-3">
              {sourceConversions.slice(0, 5).map((src, idx) => {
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
                const maxSessions = sourceConversions[0]?.sessions || 1;
                const barWidth = (src.sessions / maxSessions) * 100;

                return (
                  <div key={idx} className="group" data-testid={`row-source-conv-${idx}`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <CircleDot size={10} className="text-neutral-300" />
                        <span className="text-sm text-neutral-700" data-testid={`text-source-conv-name-${idx}`}>
                          {displaySource}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-neutral-400 tabular-nums" data-testid={`text-source-conv-sessions-${idx}`}>
                          {fmt(src.sessions)}
                        </span>
                        <span className="text-xs font-semibold text-neutral-800 tabular-nums w-12 text-right" data-testid={`text-source-conv-rate-${idx}`}>
                          {src.conversionRate.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-1 bg-neutral-50 rounded-full overflow-hidden ml-[18px]">
                      <div className="h-full bg-neutral-200 group-hover:bg-neutral-300 rounded-full transition-colors" style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center justify-center h-32 text-neutral-300 text-sm">Ingen data enn\u00e5</div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5"
          data-testid="card-pages-by-conversion"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-neutral-800">Topp-sider</h3>
            {onNavigate && (
              <button onClick={() => nav("pages")} className="text-[11px] text-neutral-400 hover:text-neutral-600 flex items-center gap-1 transition-colors">
                Administrer <ArrowRight size={10} />
              </button>
            )}
          </div>
          {pageConversions && pageConversions.length > 0 ? (
            <div className="space-y-3">
              {pageConversions.slice(0, 5).map((page, idx) => {
                const maxViews = pageConversions[0]?.views || 1;
                const barWidth = (page.views / maxViews) * 100;
                return (
                  <div key={idx} className="group" data-testid={`row-page-conv-${idx}`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-sm text-neutral-700 truncate max-w-[220px]" title={page.url} data-testid={`text-page-conv-url-${idx}`}>
                        {page.url === "/" ? "Forside" : page.url}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-neutral-400 tabular-nums" data-testid={`text-page-conv-views-${idx}`}>
                          {fmtCompact(page.views)} vis.
                        </span>
                        <span className="text-xs font-semibold text-neutral-800 tabular-nums w-12 text-right" data-testid={`text-page-conv-rate-${idx}`}>
                          {page.conversionRate.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-1 bg-neutral-50 rounded-full overflow-hidden">
                      <div className="h-full bg-neutral-200 group-hover:bg-neutral-300 rounded-full transition-colors" style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center justify-center h-32 text-neutral-300 text-sm">Ingen data enn\u00e5</div>
          )}
        </motion.div>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45 }}
          className="lg:col-span-2 bg-white rounded-2xl border border-neutral-100 p-5"
          data-testid="card-recent-content"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-neutral-800">Siste innhold</h3>
            {onNavigate && (
              <button onClick={() => nav("articles")} className="text-[11px] text-neutral-400 hover:text-neutral-600 flex items-center gap-1 transition-colors">
                Alle artikler <ArrowRight size={10} />
              </button>
            )}
          </div>
          {articles && articles.length > 0 ? (
            <div className="divide-y divide-neutral-50">
              {articles.slice(0, 5).map((article) => (
                <div key={article.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0 group">
                  <div className="min-w-0 flex-1 mr-4">
                    <p className="text-sm text-neutral-800 truncate font-medium">{article.title}</p>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      {article.publishedAt
                        ? new Date(article.publishedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" })
                        : "Ikke publisert"
                      }
                    </p>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-[11px] text-neutral-400 tabular-nums">{fmt(article.views)} vis.</span>
                    <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full ${
                      article.status === "published"
                        ? "bg-emerald-50 text-emerald-600"
                        : article.status === "scheduled"
                        ? "bg-amber-50 text-amber-600"
                        : "bg-neutral-50 text-neutral-500"
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${
                        article.status === "published" ? "bg-emerald-400" : article.status === "scheduled" ? "bg-amber-400" : "bg-neutral-300"
                      }`} />
                      {article.status === "published" ? "Publisert" : article.status === "scheduled" ? "Planlagt" : "Utkast"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center h-32 text-neutral-300 text-sm">Ingen artikler enn\u00e5</div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5"
          data-testid="section-quick-actions"
        >
          <h3 className="text-sm font-semibold text-neutral-800 mb-4">Hurtighandlinger</h3>
          <div className="space-y-2">
            {[
              { label: "Ny artikkel", desc: "AI-generert innhold", tab: "generate", icon: Sparkles },
              { label: "Se ordre", desc: `${orderStats?.totalOrders || 0} totalt`, tab: "orders", icon: ShoppingBag },
              { label: "Innholdspipeline", desc: "Planlegg & produser", tab: "pipeline", icon: Layers },
              { label: "Full analyse", desc: "Detaljerte data", tab: "analytics", icon: BarChart3 },
            ].map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.tab}
                  onClick={() => nav(action.tab)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-neutral-50 text-left transition-colors group"
                  data-testid={`button-quick-${action.tab}`}
                >
                  <div className="w-8 h-8 rounded-lg bg-neutral-50 border border-neutral-100 flex items-center justify-center group-hover:border-neutral-200 transition-colors">
                    <Icon size={14} className="text-neutral-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-neutral-800">{action.label}</p>
                    <p className="text-[11px] text-neutral-400">{action.desc}</p>
                  </div>
                  <ArrowUpRight size={12} className="text-neutral-300 group-hover:text-neutral-500 transition-colors" />
                </button>
              );
            })}
          </div>
        </motion.div>
      </div>

      {recommendations.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55 }}
          className="bg-white rounded-2xl border border-neutral-100 p-5"
          data-testid="card-ai-recommendations"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md bg-amber-50 flex items-center justify-center">
                <Sparkles size={12} className="text-[#D4AF37]" />
              </div>
              <h3 className="text-sm font-semibold text-neutral-800">AI-anbefalinger</h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => generateRecsMutation.mutate()}
              disabled={generateRecsMutation.isPending}
              className="text-xs text-neutral-400 hover:text-neutral-600"
              data-testid="button-generate-recommendations"
            >
              {generateRecsMutation.isPending ? (
                <RefreshCw size={12} className="animate-spin mr-1.5" />
              ) : (
                <RefreshCw size={12} className="mr-1.5" />
              )}
              Oppdater
            </Button>
          </div>
          <div className="space-y-2">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="flex items-start gap-3 p-3 rounded-xl bg-neutral-50 group"
                data-testid={`card-recommendation-${rec.id}`}
              >
                <div className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${
                  rec.priority === "high" ? "bg-red-400" : rec.priority === "medium" ? "bg-amber-400" : "bg-emerald-400"
                }`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-neutral-700 font-medium" data-testid={`text-recommendation-title-${rec.id}`}>
                    {rec.title}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-0.5 line-clamp-2" data-testid={`text-recommendation-desc-${rec.id}`}>
                    {rec.description}
                  </p>
                </div>
                <button
                  onClick={() => dismissRecMutation.mutate(rec.id)}
                  className="text-neutral-300 hover:text-neutral-500 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  data-testid={`button-dismiss-recommendation-${rec.id}`}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {recommendations.length === 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55 }}
          className="bg-neutral-50 rounded-2xl border border-neutral-100 p-5 flex items-center justify-between"
          data-testid="card-ai-recommendations"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center">
              <Sparkles size={14} className="text-[#D4AF37]" />
            </div>
            <div>
              <p className="text-sm font-medium text-neutral-700">AI-anbefalinger</p>
              <p className="text-[11px] text-neutral-400">F\u00e5 intelligente forslag for \u00e5 forbedre ytelsen</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => generateRecsMutation.mutate()}
            disabled={generateRecsMutation.isPending}
            className="text-xs border-neutral-200 text-neutral-600 hover:bg-white"
            data-testid="button-generate-recommendations"
          >
            {generateRecsMutation.isPending ? (
              <RefreshCw size={12} className="animate-spin mr-1.5" />
            ) : (
              <Sparkles size={12} className="mr-1.5" />
            )}
            Generer forslag
          </Button>
        </motion.div>
      )}
    </motion.div>
  );
}
