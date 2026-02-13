import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  TrendingUp,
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

function Sparkline({ data, color = "#D4AF37", height = 28, width = 64 }: { data: number[]; color?: string; height?: number; width?: number }) {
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
        <linearGradient id={`sg-${color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints.join(" ")} fill={`url(#sg-${color.replace("#", "")})`} />
      <polyline points={points.join(" ")} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TrendsChart({ data }: { data: DailyTrend[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[180px] text-stone-400 text-sm">
        Ingen data tilgjengelig ennå
      </div>
    );
  }

  const w = 720;
  const h = 180;
  const pad = { top: 12, right: 12, bottom: 28, left: 40 };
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
          <line x1={pad.left} y1={yScale(v)} x2={w - pad.right} y2={yScale(v)} stroke="#e7e5e4" strokeWidth="1" strokeDasharray="4 4" />
          <text x={pad.left - 6} y={yScale(v) + 3} textAnchor="end" fill="#78716c" fontSize="10" fontFamily="system-ui">
            {v}
          </text>
        </g>
      ))}

      <defs>
        <linearGradient id="areaPV" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#57534e" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#57534e" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="areaCV" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path d={buildArea("pageViews")} fill="url(#areaPV)" />
      <path d={buildSmooth("pageViews")} fill="none" stroke="#78716c" strokeWidth="2" strokeLinecap="round" />

      <path d={buildArea("conversions")} fill="url(#areaCV)" />
      <path d={buildSmooth("conversions")} fill="none" stroke="#D4AF37" strokeWidth="2" strokeLinecap="round" />

      {data.map((d, i) => (
        <circle key={`pv-${i}`} cx={xScale(i)} cy={yScale(d.pageViews)} r="2.5" fill="#78716c" />
      ))}
      {data.map((d, i) => (
        <circle key={`cv-${i}`} cx={xScale(i)} cy={yScale(d.conversions)} r="2.5" fill="#D4AF37" />
      ))}

      {data.map((d, i) => {
        if (i % labelEvery !== 0) return null;
        const parts = d.date.split("-");
        const label = `${parts[2]}/${parts[1]}`;
        return (
          <text key={i} x={xScale(i)} y={h - 4} textAnchor="middle" fill="#78716c" fontSize="9" fontFamily="system-ui">
            {label}
          </text>
        );
      })}
    </svg>
  );
}

function FunnelVisual({ funnel }: { funnel: FunnelStats }) {
  const steps = [
    { label: "Besøk", value: funnel.landing, icon: Eye, color: "#44403c" },
    { label: "Produktvisning", value: funnel.productView, icon: ShoppingBag, color: "#57534e" },
    { label: "Kassen", value: funnel.checkoutStart, icon: CreditCard, color: "#78716c" },
    { label: "Kjøp", value: funnel.checkoutComplete, icon: Activity, color: "#D4AF37" },
  ];

  const maxVal = Math.max(funnel.landing, 1);

  return (
    <div className="space-y-1" data-testid="card-funnel">
      {steps.map((step, idx) => {
        const pct = (step.value / maxVal) * 100;
        const dropRate = idx > 0 && funnel.dropOffRates[idx - 1] ? funnel.dropOffRates[idx - 1].rate : null;
        const Icon = step.icon;

        return (
          <div key={idx}>
            {idx > 0 && dropRate !== null && (
              <div className="flex items-center gap-1.5 pl-10 py-0.5">
                <ChevronDown size={10} className="text-stone-300" />
                <span className={`text-[10px] font-medium ${dropRate > 70 ? "text-red-500" : dropRate > 40 ? "text-amber-600" : "text-emerald-600"}`}>
                  {dropRate}% frafall
                </span>
              </div>
            )}
            <div className="flex items-center gap-3" data-testid={`row-funnel-${idx}`}>
              <div className="w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0" style={{ backgroundColor: step.color + "15" }}>
                <Icon size={13} style={{ color: step.color }} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-stone-600">{step.label}</span>
                  <span className="text-sm font-bold text-stone-800 tabular-nums" data-testid={`text-funnel-value-${idx}`}>
                    {fmt(step.value)}
                  </span>
                </div>
                <div className="h-1.5 bg-stone-200/50 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(pct, 3)}%` }}
                    transition={{ duration: 0.8, delay: idx * 0.15, ease: "easeOut" }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: step.color }}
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
      <div className="space-y-8">
        <div className="h-8 w-48 bg-stone-200 rounded animate-pulse" />
        <div className="grid grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-stone-200/60 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-52 bg-stone-200/60 rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between" data-testid="panel-period-selector">
        <h2 className="text-2xl font-bold text-stone-900 tracking-tight">Oversikt</h2>
        <div className="flex items-center gap-1 bg-stone-200/60 rounded-lg p-0.5">
          {[
            { value: 7, label: "7d" },
            { value: 30, label: "30d" },
            { value: 90, label: "90d" },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => setDays(opt.value)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                days === opt.value
                  ? "bg-stone-800 text-white shadow-sm"
                  : "text-stone-500 hover:text-stone-700"
              }`}
              data-testid={`button-period-${opt.value}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Row - no cards, just metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-6" data-testid="panel-kpi-cards">
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          data-testid="card-kpi-revenue"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Omsetning</span>
            <Sparkline data={convTrend} color="#D4AF37" />
          </div>
          <p className="text-3xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-revenue">
            {fmt(orderStats?.totalRevenue || 0)} <span className="text-base font-semibold text-stone-400">kr</span>
          </p>
          <p className="text-xs text-stone-500 mt-1.5">
            {orderStats?.completedOrders || 0} ordre &middot; snitt {fmt(orderStats?.averageOrderValue || 0)} kr
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          data-testid="card-kpi-visitors"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Besøkende</span>
            <Sparkline data={sessionTrend} color="#57534e" />
          </div>
          <p className="text-3xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-visitors">
            {fmt(overview?.uniqueVisitors || 0)}
          </p>
          <p className="text-xs text-stone-500 mt-1.5">
            {fmt(overview?.totalPageViews || 0)} sidevisninger
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          data-testid="card-kpi-conversions"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Konvertering</span>
            <Sparkline data={convTrend} color="#16a34a" />
          </div>
          <p className="text-3xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-conversions">
            {overview?.conversionRate || 0}<span className="text-base font-semibold text-stone-400">%</span>
          </p>
          <p className="text-xs text-stone-500 mt-1.5">
            {fmt(overview?.totalConversions || 0)} totalt
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          data-testid="card-kpi-content"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Innhold</span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span className="text-[10px] font-medium text-emerald-600">{publishedCount} live</span>
            </span>
          </div>
          <p className="text-3xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-articles">
            {articles?.length || 0}
          </p>
          <p className="text-xs text-stone-500 mt-1.5">
            {draftCount} utkast &middot; {scheduledCount} planlagt
          </p>
        </motion.div>
      </div>

      <hr className="border-stone-200/80" />

      {/* Chart + Funnel */}
      <div className="grid lg:grid-cols-5 gap-8">
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="lg:col-span-3"
          data-testid="card-chart-trends"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-stone-800">Trafikk & konverteringer</h3>
            <div className="flex items-center gap-4 text-[11px] text-stone-500">
              <span className="flex items-center gap-1.5">
                <span className="w-5 h-[2px] bg-stone-500 inline-block rounded-full" />
                Sidevisninger
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-5 h-[2px] bg-[#D4AF37] inline-block rounded-full" />
                Konverteringer
              </span>
            </div>
          </div>
          <TrendsChart data={dailyTrends || []} />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="lg:col-span-2"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-stone-800">Konverteringstrakt</h3>
            {onNavigate && (
              <button onClick={() => nav("analytics")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors" data-testid="button-funnel-details">
                Detaljer <ArrowRight size={10} />
              </button>
            )}
          </div>
          {funnelStats ? (
            <FunnelVisual funnel={funnelStats} />
          ) : (
            <div className="flex items-center justify-center h-40 text-stone-400 text-sm">
              Ingen data ennå
            </div>
          )}
        </motion.div>
      </div>

      <hr className="border-stone-200/80" />

      {/* Sources + Pages */}
      <div className="grid lg:grid-cols-2 gap-8">
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          data-testid="card-sources-by-conversion"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-stone-800">Trafikkkilder</h3>
            {onNavigate && (
              <button onClick={() => nav("analytics")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors">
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
                  <div key={idx} data-testid={`row-source-conv-${idx}`}>
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <CircleDot size={8} className="text-stone-400" />
                        <span className="text-sm font-medium text-stone-700" data-testid={`text-source-conv-name-${idx}`}>
                          {displaySource}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-stone-500 tabular-nums" data-testid={`text-source-conv-sessions-${idx}`}>
                          {fmt(src.sessions)} bes.
                        </span>
                        <span className="text-xs font-bold text-stone-800 tabular-nums w-12 text-right" data-testid={`text-source-conv-rate-${idx}`}>
                          {src.conversionRate.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-1 bg-stone-200/60 rounded-full overflow-hidden ml-4">
                      <div className="h-full bg-stone-400 rounded-full transition-all" style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-stone-400 text-sm py-6">Ingen data ennå</div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          data-testid="card-pages-by-conversion"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-stone-800">Topp-sider</h3>
            {onNavigate && (
              <button onClick={() => nav("pages")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors">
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
                  <div key={idx} data-testid={`row-page-conv-${idx}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-medium text-stone-700 truncate max-w-[220px]" title={page.url} data-testid={`text-page-conv-url-${idx}`}>
                        {page.url === "/" ? "Forside" : page.url}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-stone-500 tabular-nums" data-testid={`text-page-conv-views-${idx}`}>
                          {fmt(page.views)} vis.
                        </span>
                        <span className="text-xs font-bold text-stone-800 tabular-nums w-12 text-right" data-testid={`text-page-conv-rate-${idx}`}>
                          {page.conversionRate.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-1 bg-stone-200/60 rounded-full overflow-hidden">
                      <div className="h-full bg-stone-400 rounded-full transition-all" style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-stone-400 text-sm py-6">Ingen data ennå</div>
          )}
        </motion.div>
      </div>

      <hr className="border-stone-200/80" />

      {/* Recent content + Quick actions */}
      <div className="grid lg:grid-cols-5 gap-8">
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45 }}
          className="lg:col-span-3"
          data-testid="card-recent-content"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-stone-800">Siste innhold</h3>
            {onNavigate && (
              <button onClick={() => nav("articles")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors">
                Alle artikler <ArrowRight size={10} />
              </button>
            )}
          </div>
          {articles && articles.length > 0 ? (
            <div className="space-y-0">
              {articles.slice(0, 5).map((article, idx) => (
                <div key={article.id} className={`flex items-center justify-between py-2.5 ${idx < Math.min(articles.length, 5) - 1 ? "border-b border-stone-200/60" : ""}`}>
                  <div className="min-w-0 flex-1 mr-4">
                    <p className="text-sm text-stone-800 truncate font-medium">{article.title}</p>
                    <p className="text-[11px] text-stone-400 mt-0.5">
                      {article.publishedAt
                        ? new Date(article.publishedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" })
                        : "Ikke publisert"
                      }
                    </p>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-xs text-stone-500 tabular-nums">{fmt(article.views)} vis.</span>
                    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      article.status === "published"
                        ? "bg-emerald-100 text-emerald-700"
                        : article.status === "scheduled"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-stone-200 text-stone-600"
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${
                        article.status === "published" ? "bg-emerald-500" : article.status === "scheduled" ? "bg-amber-500" : "bg-stone-400"
                      }`} />
                      {article.status === "published" ? "Publisert" : article.status === "scheduled" ? "Planlagt" : "Utkast"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-stone-400 text-sm py-6">Ingen artikler ennå</div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="lg:col-span-2"
          data-testid="section-quick-actions"
        >
          <h3 className="text-sm font-bold text-stone-800 mb-3">Hurtighandlinger</h3>
          <div className="space-y-1">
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
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-stone-200/50 text-left transition-colors group"
                  data-testid={`button-quick-${action.tab}`}
                >
                  <div className="w-8 h-8 rounded-md bg-stone-200/60 flex items-center justify-center group-hover:bg-stone-300/50 transition-colors">
                    <Icon size={14} className="text-stone-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-stone-700">{action.label}</p>
                    <p className="text-[11px] text-stone-400">{action.desc}</p>
                  </div>
                  <ArrowUpRight size={12} className="text-stone-300 group-hover:text-stone-500 transition-colors" />
                </button>
              );
            })}
          </div>
        </motion.div>
      </div>

      {/* AI Recommendations */}
      {recommendations.length > 0 && (
        <>
          <hr className="border-stone-200/80" />
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.55 }}
            data-testid="card-ai-recommendations"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Sparkles size={14} className="text-[#D4AF37]" />
                <h3 className="text-sm font-bold text-stone-800">AI-anbefalinger</h3>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => generateRecsMutation.mutate()}
                disabled={generateRecsMutation.isPending}
                className="text-xs text-stone-400 hover:text-stone-700 h-7"
                data-testid="button-generate-recommendations"
              >
                <RefreshCw size={12} className={`mr-1 ${generateRecsMutation.isPending ? "animate-spin" : ""}`} />
                Oppdater
              </Button>
            </div>
            <div className="space-y-2">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-start gap-3 py-2 group"
                  data-testid={`card-recommendation-${rec.id}`}
                >
                  <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                    rec.priority === "high" ? "bg-red-500" : rec.priority === "medium" ? "bg-amber-500" : "bg-emerald-500"
                  }`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-stone-700 font-medium" data-testid={`text-recommendation-title-${rec.id}`}>
                      {rec.title}
                    </p>
                    <p className="text-xs text-stone-400 mt-0.5 line-clamp-2" data-testid={`text-recommendation-desc-${rec.id}`}>
                      {rec.description}
                    </p>
                  </div>
                  <button
                    onClick={() => dismissRecMutation.mutate(rec.id)}
                    className="text-stone-300 hover:text-stone-600 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                    data-testid={`button-dismiss-recommendation-${rec.id}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          </motion.div>
        </>
      )}

      {recommendations.length === 0 && (
        <>
          <hr className="border-stone-200/80" />
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.55 }}
            className="flex items-center justify-between"
            data-testid="card-ai-recommendations"
          >
            <div className="flex items-center gap-3">
              <Sparkles size={16} className="text-[#D4AF37]" />
              <div>
                <p className="text-sm font-medium text-stone-700">AI-anbefalinger</p>
                <p className="text-[11px] text-stone-400">Få intelligente forslag for å forbedre ytelsen</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => generateRecsMutation.mutate()}
              disabled={generateRecsMutation.isPending}
              className="text-xs border-stone-300 text-stone-600 hover:bg-stone-200/50 h-8"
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
        </>
      )}
    </motion.div>
  );
}
