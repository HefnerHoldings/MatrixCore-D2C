import { useState, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Sparkles,
  X,
  RefreshCw,
  ArrowUpRight,
  ArrowRight,
  Activity,
  ShoppingBag,
  Eye,
  CreditCard,
  BarChart3,
  Layers,
  Monitor,
  Smartphone,
  Tablet,
  Globe,
  Clock,
  MapPin,
  MousePointerClick,
  TrendingUp,
  TrendingDown,
  Minus,
  Users,
  DollarSign,
  FileText,
  Zap,
  ExternalLink,
  Shield,
  ShieldAlert,
  Wifi,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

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
  formPhoneEntered: number;
  formDetailsShown: number;
  formSubmitted: number;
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

interface SourceAttribution {
  sources: Array<{
    source: string;
    medium: string;
    sessions: number;
    uniqueVisitors: number;
    conversions: number;
    conversionRate: number;
    orders: number;
    revenue: number;
    avgOrderValue: number;
  }>;
  deviceBreakdown: Array<{ device: string; sessions: number }>;
  browserBreakdown: Array<{ browser: string; sessions: number }>;
}

interface PagePerformance {
  pages: Array<{
    url: string;
    totalViews: number;
    uniqueSessions: number;
    uniqueVisitors: number;
    avgDuration: number;
  }>;
  siteMetrics: {
    bounceRate: number;
    avgPagesPerSession: number;
    totalSessions: number;
  };
  exitToCheckout: Array<{ page: string; count: number }>;
}

interface PurchaseJourneys {
  journeys: Array<{
    visitorId: string;
    value: number;
    pages: string[];
    pageCount: number;
    source: string;
    landingPage: string;
    timeToConvert: number | null;
    lastPageBeforeCheckout: string | null;
  }>;
  summary: {
    totalPurchases: number;
    avgPagesBeforePurchase: number;
    avgTimeToConvert: number | null;
    persuasionPages: Array<{ page: string; count: number }>;
  };
}

interface ArticleSummary {
  id: string;
  title: string;
  status: string;
  views: number;
  publishedAt: string | null;
  scheduledAt: string | null;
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

function fmtCurrency(n: number): string {
  const kr = n / 100;
  if (kr >= 1000000) return `${(kr / 1000000).toFixed(1)}M`;
  if (kr >= 10000) return `${(kr / 1000).toFixed(0)}k`;
  if (kr >= 1000) return `${(kr / 1000).toFixed(1)}k`;
  return fmt(Math.round(kr));
}

function fmtTime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}t ${m}m`;
}

function pageName(url: string): string {
  const map: Record<string, string> = {
    "/": "Forside",
    "/teknologi": "Teknologi",
    "/ingredienser": "Ingredienser",
    "/virkestoffer": "Virkestoffer",
    "/fordeler": "Fordeler",
    "/slik-fungerer-det": "Slik fungerer det",
    "/maksimal-opptak": "Maksimalt opptak",
    "/bestill": "Bestilling",
    "/takk": "Takk-side",
    "/historier": "Historier",
    "/support": "Support",
    "/kundeservice": "Kundeservice",
  };
  return map[url] || url;
}

function SectionSkeleton() {
  return (
    <div className="py-6 animate-pulse">
      <div className="h-4 w-32 bg-stone-200/80 mb-4" />
      <div className="space-y-3">
        <div className="h-3 w-full bg-stone-100" />
        <div className="h-3 w-3/4 bg-stone-100" />
        <div className="h-3 w-1/2 bg-stone-100" />
      </div>
    </div>
  );
}

function KpiSkeleton() {
  return (
    <div className="py-4 animate-pulse">
      <div className="h-3 w-20 bg-stone-200/80 mb-3" />
      <div className="h-8 w-24 bg-stone-200/80 mb-2" />
      <div className="h-3 w-32 bg-stone-100" />
    </div>
  );
}

function EmptyState({ icon: Icon, title, description, action, onAction }: {
  icon: typeof Eye;
  title: string;
  description: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <div className="w-12 h-12 bg-stone-100 flex items-center justify-center mb-3">
        <Icon size={20} className="text-stone-400" />
      </div>
      <p className="text-sm font-medium text-stone-600 mb-1">{title}</p>
      <p className="text-xs text-stone-400 max-w-[240px]">{description}</p>
      {action && onAction && (
        <button onClick={onAction} className="mt-3 text-xs font-medium text-[#D4AF37] hover:text-[#b8962f] transition-colors" data-testid="button-empty-state-action">
          {action}
        </button>
      )}
    </div>
  );
}

function Sparkline({ data, color = "#D4AF37", height = 32, width = 72 }: { data: number[]; color?: string; height?: number; width?: number }) {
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
          <stop offset="0%" stopColor={color} stopOpacity="0.2" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints.join(" ")} fill={`url(#sg-${color.replace("#", "")})`} />
      <polyline points={points.join(" ")} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DonutChart({ data, size = 80 }: { data: Array<{ label: string; value: number; color: string }>; size?: number }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return null;

  const r = size / 2;
  const strokeW = 10;
  const innerR = r - strokeW;
  const circumference = 2 * Math.PI * innerR;
  let accumulatedOffset = 0;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        {data.map((d, i) => {
          const pct = d.value / total;
          const dashLength = pct * circumference;
          const gap = circumference - dashLength;
          const offset = accumulatedOffset;
          accumulatedOffset += dashLength;

          return (
            <circle
              key={i}
              cx={r}
              cy={r}
              r={innerR}
              fill="none"
              stroke={d.color}
              strokeWidth={strokeW}
              strokeDasharray={`${dashLength} ${gap}`}
              strokeDashoffset={-offset}
              className="transition-all duration-500"
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-xs font-bold text-stone-700 tabular-nums">{fmt(total)}</span>
      </div>
    </div>
  );
}

const CHART_W = 720;
const CHART_H = 220;
const CHART_PAD = { top: 12, right: 16, bottom: 32, left: 44 };
const CHART_CW = CHART_W - CHART_PAD.left - CHART_PAD.right;
const CHART_CH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;

function TrendsChart({ data }: { data: DailyTrend[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const handleMouseMove = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || !data || data.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const mouseX = ((e.clientX - rect.left) / rect.width) * CHART_W;
    const relX = mouseX - CHART_PAD.left;
    if (relX < 0 || relX > CHART_CW) { setHoverIdx(null); return; }
    const idx = Math.round((relX / CHART_CW) * (data.length - 1));
    setHoverIdx(Math.max(0, Math.min(data.length - 1, idx)));
  }, [data]);

  if (!data || data.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Ingen trafikkdata ennå"
        description="Data vises her når besøkende kommer til nettstedet"
      />
    );
  }

  const w = CHART_W;
  const h = CHART_H;
  const pad = CHART_PAD;
  const cw = CHART_CW;
  const ch = CHART_CH;

  const maxPV = Math.max(...data.map((d) => d.pageViews), 1);
  const yStep = Math.ceil(maxPV / 4) || 1;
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
  const labelEvery = data.length <= 7 ? 1 : data.length <= 14 ? 2 : data.length <= 21 ? 3 : 7;

  const hd = hoverIdx !== null ? data[hoverIdx] : null;
  const hDate = hd ? (() => { const p = hd.date.split("-"); return `${p[2]}.${p[1]}`; })() : "";

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto cursor-crosshair"
        data-testid="chart-daily-trends"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="pvAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#78716c" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#78716c" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="convAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
          </linearGradient>
        </defs>

        {gridLines.map((v) => (
          <g key={v}>
            <line x1={pad.left} y1={yScale(v)} x2={w - pad.right} y2={yScale(v)} stroke="#e7e5e4" strokeWidth="0.5" />
            <text x={pad.left - 8} y={yScale(v) + 3} textAnchor="end" fill="#a8a29e" fontSize="9" fontFamily="system-ui">
              {v}
            </text>
          </g>
        ))}

        <path d={buildArea("pageViews")} fill="url(#pvAreaGrad)" />
        <path d={buildSmooth("pageViews")} fill="none" stroke="#a8a29e" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />

        <path d={buildArea("conversions")} fill="url(#convAreaGrad)" />
        <path d={buildSmooth("conversions")} fill="none" stroke="#D4AF37" strokeWidth="2" strokeLinecap="round" />

        {data.map((d, i) => {
          const isHovered = hoverIdx === i;
          if (!isHovered && d.conversions === 0) return null;
          return (
            <circle
              key={`cv-${i}`}
              cx={xScale(i)}
              cy={yScale(d.conversions)}
              r={isHovered ? 4 : 2.5}
              fill="#D4AF37"
              stroke="white"
              strokeWidth={isHovered ? 2 : 1}
              className="transition-all duration-100"
            />
          );
        })}

        {hoverIdx !== null && (
          <line x1={xScale(hoverIdx)} y1={pad.top} x2={xScale(hoverIdx)} y2={pad.top + ch} stroke="#d6d3d1" strokeWidth="1" strokeDasharray="2 2" />
        )}

        {data.map((d, i) => {
          if (i % labelEvery !== 0) return null;
          const parts = d.date.split("-");
          const label = `${parts[2]}/${parts[1]}`;
          return (
            <text key={i} x={xScale(i)} y={h - 6} textAnchor="middle" fill="#a8a29e" fontSize="9" fontFamily="system-ui" fontWeight={hoverIdx === i ? "600" : "400"}>
              {label}
            </text>
          );
        })}
      </svg>

      {hd && hoverIdx !== null && (
        <div
          className="absolute pointer-events-none bg-stone-900 text-white px-3 py-2 text-xs shadow-xl z-10 border border-stone-700"
          style={{
            left: `${(xScale(hoverIdx) / w) * 100}%`,
            top: "4px",
            transform: hoverIdx > data.length * 0.7 ? "translateX(-100%)" : hoverIdx < data.length * 0.3 ? "translateX(0%)" : "translateX(-50%)",
          }}
        >
          <p className="font-medium text-stone-400 mb-1.5 text-[10px] uppercase tracking-wider">{hDate}</p>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-[2px] bg-stone-400 inline-block" />
              <span className="tabular-nums">{hd.pageViews}</span>
              <span className="text-stone-500">visn.</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#D4AF37] inline-block" />
              <span className="tabular-nums">{hd.conversions}</span>
              <span className="text-stone-500">konv.</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function FunnelVisual({ funnel }: { funnel: FunnelStats }) {
  const steps = [
    { label: "Besøk", value: funnel.landing, icon: Eye, color: "#78716c" },
    { label: "Produktvisning", value: funnel.productView, icon: ShoppingBag, color: "#a8a29e" },
    { label: "Bestillingsside", value: funnel.checkoutStart, icon: CreditCard, color: "#D4AF37" },
    { label: "Telefon oppgitt", value: funnel.formPhoneEntered ?? 0, icon: Activity, color: "#ca8a04" },
    { label: "Skjema vist", value: funnel.formDetailsShown ?? 0, icon: Activity, color: "#b45309" },
    { label: "Skjema sendt", value: funnel.formSubmitted ?? 0, icon: Activity, color: "#ea580c" },
    { label: "Fullført kjøp", value: funnel.checkoutComplete, icon: Activity, color: "#16a34a" },
  ];

  const maxVal = Math.max(funnel.landing, 1);

  return (
    <div data-testid="card-funnel" className="space-y-2">
      {steps.map((step, idx) => {
        const pct = (step.value / maxVal) * 100;
        const Icon = step.icon;
        const dropRate = idx > 0 && funnel.dropOffRates[idx - 1] ? funnel.dropOffRates[idx - 1].rate : null;

        return (
          <div key={idx} data-testid={`row-funnel-${idx}`}>
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2">
                <Icon size={12} className="text-stone-400" />
                <span className="text-xs font-medium text-stone-600">{step.label}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-stone-800 tabular-nums">{fmt(step.value)}</span>
                {dropRate !== null && (
                  <span className={`text-[10px] font-semibold tabular-nums ${dropRate > 70 ? "text-red-500" : dropRate > 40 ? "text-amber-500" : "text-emerald-500"}`}>
                    -{dropRate}%
                  </span>
                )}
              </div>
            </div>
            <div className="w-full h-2 bg-stone-100 overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(pct, 1)}%` }}
                transition={{ duration: 0.6, delay: idx * 0.1, ease: "easeOut" }}
                className="h-full"
                style={{ backgroundColor: step.color }}
              />
            </div>
          </div>
        );
      })}
      <div className="flex items-center justify-between pt-2 mt-1 border-t border-stone-200">
        <span className="text-[11px] text-stone-500">Total konvertering</span>
        <span className="text-sm font-bold text-stone-900 tabular-nums">
          {maxVal > 0 ? ((funnel.checkoutComplete / maxVal) * 100).toFixed(1) : "0"}%
        </span>
      </div>
    </div>
  );
}

function SourceAttributionTable({ data }: { data: SourceAttribution }) {
  if (!data?.sources?.length) {
    return (
      <EmptyState
        icon={Globe}
        title="Ingen kildedata ennå"
        description="Trafikkilder vises her når besøkende kommer fra ulike kanaler"
      />
    );
  }

  const sources = data.sources.filter(s =>
    !s.source.includes("__replco") && !s.source.includes("replit.dev")
  );

  const totalSessions = sources.reduce((s, r) => s + r.sessions, 0);

  return (
    <div className="overflow-x-auto" data-testid="table-source-attribution">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-300">
            <th className="text-left py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Kilde</th>
            <th className="text-right py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Sesjoner</th>
            <th className="text-right py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Besøk</th>
            <th className="text-right py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Konv.</th>
            <th className="text-right py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Konv.rate</th>
            <th className="text-right py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Ordre</th>
            <th className="text-right py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Omsetning</th>
          </tr>
        </thead>
        <tbody>
          {sources.slice(0, 10).map((src, idx) => {
            let displaySource = src.source || "Direkte";
            if (displaySource.startsWith("http")) {
              try { displaySource = new URL(displaySource).hostname.replace("www.", ""); } catch { displaySource = displaySource.slice(0, 30); }
            }
            const sessionPct = totalSessions > 0 ? (src.sessions / totalSessions) * 100 : 0;
            const isEven = idx % 2 === 0;

            return (
              <tr
                key={idx}
                className={`border-b border-stone-100 transition-colors hover:bg-stone-50 ${isEven ? "bg-stone-50/40" : ""}`}
                data-testid={`row-source-${idx}`}
              >
                <td className="py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 bg-stone-100 flex items-center justify-center flex-shrink-0">
                      <Globe size={11} className="text-stone-400" />
                    </div>
                    <div>
                      <span className="font-medium text-stone-800 block text-[13px]">{displaySource}</span>
                      {src.medium !== "none" && (
                        <span className="text-[10px] text-stone-400">{src.medium}</span>
                      )}
                    </div>
                  </div>
                </td>
                <td className="text-right py-3 px-3">
                  <div className="flex flex-col items-end gap-1">
                    <span className="tabular-nums font-medium text-stone-700">{fmt(src.sessions)}</span>
                    <div className="w-16 bg-stone-100 h-1">
                      <div className="bg-stone-400 h-1 transition-all" style={{ width: `${Math.max(sessionPct, 3)}%` }} />
                    </div>
                  </div>
                </td>
                <td className="text-right py-3 px-3 tabular-nums text-stone-600">{fmt(src.uniqueVisitors)}</td>
                <td className="text-right py-3 px-3 tabular-nums text-stone-700 font-medium">{src.conversions}</td>
                <td className="text-right py-3 px-3">
                  <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    src.conversionRate > 5 ? "bg-emerald-50 text-emerald-700" :
                    src.conversionRate > 1 ? "bg-stone-100 text-stone-700" :
                    "text-stone-400"
                  }`}>
                    {src.conversionRate.toFixed(1)}%
                  </span>
                </td>
                <td className="text-right py-3 px-3 tabular-nums text-stone-700">{src.orders}</td>
                <td className="text-right py-3 tabular-nums">
                  {src.revenue > 0 ? (
                    <span className="font-semibold text-stone-900">{fmt(Math.round(src.revenue / 100))} kr</span>
                  ) : (
                    <span className="text-stone-300">-</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-stone-300">
            <td className="py-3 text-[11px] font-bold text-stone-600 uppercase tracking-wider">Totalt</td>
            <td className="text-right py-3 px-3 tabular-nums font-bold text-stone-800">{fmt(totalSessions)}</td>
            <td className="text-right py-3 px-3 tabular-nums font-bold text-stone-800">{fmt(sources.reduce((s, r) => s + r.uniqueVisitors, 0))}</td>
            <td className="text-right py-3 px-3 tabular-nums font-bold text-stone-800">{sources.reduce((s, r) => s + r.conversions, 0)}</td>
            <td className="text-right py-3 px-3 tabular-nums font-bold text-stone-800">
              {totalSessions > 0 ? ((sources.reduce((s, r) => s + r.conversions, 0) / totalSessions) * 100).toFixed(1) : "0"}%
            </td>
            <td className="text-right py-3 px-3 tabular-nums font-bold text-stone-800">{sources.reduce((s, r) => s + r.orders, 0)}</td>
            <td className="text-right py-3 tabular-nums font-bold text-stone-900">{fmt(Math.round(sources.reduce((s, r) => s + r.revenue, 0) / 100))} kr</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function DeviceDonut({ data }: { data: SourceAttribution }) {
  if (!data?.deviceBreakdown?.length) return null;
  const knownDevices = data.deviceBreakdown.filter(d => d.device !== "unknown");
  const total = knownDevices.reduce((s, d) => s + d.sessions, 0);
  if (total === 0) return null;

  const deviceConfig: Record<string, { icon: typeof Monitor; color: string; label: string }> = {
    desktop: { icon: Monitor, color: "#57534e", label: "Desktop" },
    mobile: { icon: Smartphone, color: "#D4AF37", label: "Mobil" },
    tablet: { icon: Tablet, color: "#a8a29e", label: "Nettbrett" },
  };

  const chartData = knownDevices.map(d => ({
    label: deviceConfig[d.device]?.label || d.device,
    value: d.sessions,
    color: deviceConfig[d.device]?.color || "#d6d3d1",
  }));

  return (
    <div className="flex items-center gap-5" data-testid="chart-device-breakdown">
      <DonutChart data={chartData} size={72} />
      <div className="space-y-1.5">
        {knownDevices.map((d) => {
          const cfg = deviceConfig[d.device];
          const Icon = cfg?.icon || Monitor;
          const pct = Math.round((d.sessions / total) * 100);
          return (
            <div key={d.device} className="flex items-center gap-2">
              <span className="w-2 h-2 flex-shrink-0" style={{ backgroundColor: cfg?.color || "#d6d3d1" }} />
              <Icon size={11} className="text-stone-400" />
              <span className="text-[11px] text-stone-600">{cfg?.label || d.device}</span>
              <span className="text-[11px] font-bold text-stone-800 tabular-nums ml-auto">{pct}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function JourneyFlow({ journeys }: { journeys: PurchaseJourneys }) {
  if (!journeys?.journeys?.length) {
    return (
      <EmptyState
        icon={MapPin}
        title="Ingen kjøpsbaner ennå"
        description="Data vises her når kunder gjennomfører kjøp"
      />
    );
  }

  const { summary } = journeys;

  return (
    <div data-testid="section-purchase-journeys">
      <div className="grid grid-cols-3 gap-4 mb-6">
        {[
          { label: "Snitt sider", value: summary.avgPagesBeforePurchase.toString(), sub: "før kjøp" },
          { label: "Snitt tid", value: summary.avgTimeToConvert ? fmtTime(summary.avgTimeToConvert) : "-", sub: "til kjøp" },
          { label: "Totale kjøp", value: summary.totalPurchases.toString(), sub: "i perioden" },
        ].map((m, i) => (
          <div key={i} className="bg-stone-50 p-3 text-center">
            <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-1">{m.label}</p>
            <p className="text-xl font-bold text-stone-900 tabular-nums">{m.value}</p>
            <p className="text-[10px] text-stone-400 mt-0.5">{m.sub}</p>
          </div>
        ))}
      </div>

      {summary.persuasionPages.length > 0 && (
        <div className="mb-5">
          <h4 className="text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <MousePointerClick size={11} className="text-[#D4AF37]" />
            Overtalelsessider
          </h4>
          <div className="space-y-1.5">
            {summary.persuasionPages.slice(0, 5).map((p, idx) => {
              const maxCount = summary.persuasionPages[0]?.count || 1;
              const barW = (p.count / maxCount) * 100;
              return (
                <div key={idx} className="flex items-center gap-3" data-testid={`row-persuasion-${idx}`}>
                  <span className="w-28 text-xs font-medium text-stone-600 truncate flex-shrink-0">{pageName(p.page)}</span>
                  <div className="flex-1 h-5 bg-stone-50 overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(barW, 3)}%` }}
                      transition={{ duration: 0.5, delay: idx * 0.08 }}
                      className="h-full bg-[#D4AF37]/30 flex items-center justify-end pr-2"
                    >
                      {barW > 25 && (
                        <span className="text-[10px] font-semibold text-stone-700 tabular-nums">{p.count}</span>
                      )}
                    </motion.div>
                  </div>
                  {barW <= 25 && (
                    <span className="text-[10px] text-stone-500 tabular-nums flex-shrink-0">{p.count}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <h4 className="text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-3">Siste kjøpsbaner</h4>
        <div className="space-y-0">
          {journeys.journeys.slice(0, 4).map((j, idx) => (
            <div key={idx} className={`py-3 ${idx < 3 ? "border-b border-stone-100" : ""}`} data-testid={`row-journey-${idx}`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <div className="w-5 h-5 bg-stone-100 flex items-center justify-center">
                    <Globe size={10} className="text-stone-400" />
                  </div>
                  <span className="font-medium text-stone-700">{j.source}</span>
                  <span className="text-stone-300">&middot;</span>
                  <span>{j.pageCount} sider</span>
                  {j.timeToConvert && (
                    <>
                      <span className="text-stone-300">&middot;</span>
                      <Clock size={9} className="text-stone-400" />
                      <span>{fmtTime(j.timeToConvert)}</span>
                    </>
                  )}
                </div>
                <span className="text-sm font-bold text-stone-900 tabular-nums bg-stone-50 px-2 py-0.5">{fmt(j.value)} kr</span>
              </div>
              <div className="flex items-center gap-1 flex-wrap pl-7">
                {j.pages.slice(0, 8).map((p, pi) => (
                  <span key={pi} className="flex items-center gap-0.5">
                    <span className={`text-[10px] px-1.5 py-0.5 ${
                      p === "/bestill" ? "bg-[#D4AF37]/15 text-[#a68a25] font-semibold border border-[#D4AF37]/20" :
                      p === "/takk" ? "bg-emerald-50 text-emerald-600 font-semibold border border-emerald-100" :
                      p === "/" ? "bg-stone-100 text-stone-500" :
                      "bg-stone-50 text-stone-500"
                    }`}>
                      {pageName(p)}
                    </span>
                    {pi < Math.min(j.pages.length, 8) - 1 && (
                      <ArrowRight size={7} className="text-stone-300 mx-0.5" />
                    )}
                  </span>
                ))}
                {j.pages.length > 8 && (
                  <span className="text-[10px] text-stone-400 ml-1">+{j.pages.length - 8}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PagePerformanceTable({ data }: { data: PagePerformance }) {
  if (!data?.pages?.length) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Ingen sidedata ennå"
        description="Sideytelse vises her etter at besøkende har brukt nettstedet"
      />
    );
  }

  const pages = data.pages
    .filter(p => !p.url.startsWith("/admin"))
    .slice(0, 8);

  return (
    <div data-testid="table-page-performance">
      <div className="flex items-center gap-6 mb-5">
        {[
          { label: "Bounce rate", value: `${data.siteMetrics.bounceRate}%`, warn: data.siteMetrics.bounceRate > 60 },
          { label: "Sider/sesjon", value: data.siteMetrics.avgPagesPerSession.toString() },
          { label: "Sesjoner", value: fmt(data.siteMetrics.totalSessions) },
        ].map((m, i) => (
          <div key={i} className="bg-stone-50 px-3 py-2">
            <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider block">{m.label}</span>
            <span className={`text-base font-bold tabular-nums ${m.warn ? "text-amber-600" : "text-stone-800"}`}>{m.value}</span>
          </div>
        ))}
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-300">
            <th className="text-left py-2.5 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Side</th>
            <th className="text-right py-2.5 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Visninger</th>
            <th className="text-right py-2.5 text-[11px] font-semibold text-stone-500 uppercase tracking-wider px-3">Unike</th>
            <th className="text-right py-2.5 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Snitt tid</th>
          </tr>
        </thead>
        <tbody>
          {pages.map((p, idx) => (
            <tr key={idx} className={`border-b border-stone-100 hover:bg-stone-50 transition-colors ${idx % 2 === 0 ? "bg-stone-50/40" : ""}`} data-testid={`row-page-perf-${idx}`}>
              <td className="py-2.5 font-medium text-stone-700 text-[13px]">{pageName(p.url)}</td>
              <td className="text-right py-2.5 px-3 tabular-nums text-stone-700 font-medium">{fmt(p.totalViews)}</td>
              <td className="text-right py-2.5 px-3 tabular-nums text-stone-500">{fmt(p.uniqueVisitors)}</td>
              <td className="text-right py-2.5 tabular-nums text-stone-500">{p.avgDuration > 0 ? fmtTime(p.avgDuration) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {data.exitToCheckout?.length > 0 && (
        <div className="mt-4 pt-3 border-t border-stone-200">
          <h4 className="text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <ArrowRight size={10} className="text-[#D4AF37]" />
            Sider som sender til bestilling
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {data.exitToCheckout.slice(0, 5).map((e, idx) => (
              <span key={idx} className="text-xs bg-stone-50 border border-stone-200/60 text-stone-600 px-2.5 py-1 font-medium" data-testid={`badge-exit-checkout-${idx}`}>
                {pageName(e.page)} <span className="text-stone-400 ml-0.5">({e.count})</span>
              </span>
            ))}
          </div>
        </div>
      )}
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

  const { data: sourceAttribution } = useQuery<SourceAttribution>({
    queryKey: ["source-attribution", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/source-attribution?days=${days}`);
      return res.json();
    },
  });

  const { data: pagePerformance } = useQuery<PagePerformance>({
    queryKey: ["page-performance", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/page-performance?days=${days}`);
      return res.json();
    },
  });

  const { data: purchaseJourneys } = useQuery<PurchaseJourneys>({
    queryKey: ["purchase-journeys", days],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/purchase-journeys?days=${days}`);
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

  const { data: adBlockerStats } = useQuery<{ total: number; blocked: number; percentage: number }>({
    queryKey: ["/api/admin/adblocker-stats"],
    queryFn: async () => {
      const res = await fetch("/api/admin/adblocker-stats", { credentials: "include" });
      if (!res.ok) return { total: 0, blocked: 0, percentage: 0 };
      return res.json();
    },
  });

  const { data: vpnStats } = useQuery<{ total: number; vpnSuspected: number; percentage: number }>({
    queryKey: ["/api/admin/vpn-stats"],
    queryFn: async () => {
      const res = await fetch("/api/admin/vpn-stats", { credentials: "include" });
      if (!res.ok) return { total: 0, vpnSuspected: 0, percentage: 0 };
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
        <div className="flex items-center justify-between">
          <div className="h-7 w-32 bg-stone-200 animate-pulse" />
          <div className="h-8 w-36 bg-stone-200 animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((i) => <KpiSkeleton key={i} />)}
        </div>
        <SectionSkeleton />
        <SectionSkeleton />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0">
      {/* Header */}
      <div className="flex items-center justify-between pb-6" data-testid="panel-period-selector">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Oversikt</h2>
          <p className="text-xs text-stone-400 mt-0.5">Siste {days} dager</p>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" data-testid="button-export">
                <Download className="w-4 h-4 mr-1" />
                Eksporter
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem data-testid="button-export-orders" onClick={() => {
                window.open(`/api/admin/export/orders-csv?days=${days}`, '_blank');
              }}>
                Ordrer (CSV)
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-analytics" onClick={() => {
                window.open(`/api/admin/export/analytics-csv?days=${days}`, '_blank');
              }}>
                Analyse (CSV)
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-report" onClick={() => {
                window.open(`/api/admin/export/dashboard-pdf?days=${days}`, '_blank');
              }}>
                Rapport (HTML/PDF)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60">
            {[
              { value: 7, label: "7d" },
              { value: 30, label: "30d" },
              { value: 90, label: "90d" },
            ].map((opt) => (
              <button
                key={opt.value}
                onClick={() => setDays(opt.value)}
                className={`px-3.5 py-1.5 text-xs font-medium transition-all ${
                  days === opt.value
                    ? "bg-white text-stone-900 shadow-sm border border-stone-200/80"
                    : "text-stone-500 hover:text-stone-700"
                }`}
                data-testid={`button-period-${opt.value}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-stone-200 border-y border-stone-200" data-testid="panel-kpi-cards">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="bg-white p-5" data-testid="card-kpi-revenue">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-amber-50 flex items-center justify-center">
              <DollarSign size={15} className="text-[#D4AF37]" />
            </div>
            <Sparkline data={convTrend} color="#D4AF37" height={28} width={64} />
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-revenue">
            {fmtCurrency(orderStats?.totalRevenue || 0)} <span className="text-sm font-medium text-stone-400">kr</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">
            {orderStats?.completedOrders || 0} ordre &middot; snitt {fmt(Math.round((orderStats?.averageOrderValue || 0) / 100))} kr
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-white p-5" data-testid="card-kpi-visitors">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
              <Users size={15} className="text-stone-500" />
            </div>
            <Sparkline data={sessionTrend} color="#78716c" height={28} width={64} />
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-visitors">
            {fmt(overview?.uniqueVisitors || 0)}
          </p>
          <p className="text-[11px] text-stone-500 mt-2">
            {fmt(overview?.totalPageViews || 0)} sidevisninger
            {pagePerformance?.siteMetrics && (
              <> &middot; {pagePerformance.siteMetrics.avgPagesPerSession} sider/sesjon</>
            )}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="bg-white p-5" data-testid="card-kpi-conversions">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-emerald-50 flex items-center justify-center">
              <TrendingUp size={15} className="text-emerald-600" />
            </div>
            <Sparkline data={convTrend} color="#16a34a" height={28} width={64} />
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-conversions">
            {overview?.conversionRate || 0}<span className="text-sm font-medium text-stone-400">%</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">
            {fmt(overview?.totalConversions || 0)} totalt
            {pagePerformance?.siteMetrics && (
              <> &middot; {pagePerformance.siteMetrics.bounceRate}% bounce</>
            )}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-white p-5" data-testid="card-kpi-content">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-blue-50 flex items-center justify-center">
              <FileText size={15} className="text-blue-600" />
            </div>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 bg-emerald-500 animate-pulse" />
              <span className="text-[10px] font-medium text-emerald-600">{publishedCount} live</span>
            </span>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-articles">
            {articles?.length || 0}
          </p>
          <p className="text-[11px] text-stone-500 mt-2">
            {draftCount} utkast &middot; {scheduledCount} planlagt
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="bg-white p-5" data-testid="card-kpi-adblocker">
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 bg-red-50 flex items-center justify-center">
              {(vpnStats?.vpnSuspected || 0) > 0 ? (
                <ShieldAlert size={15} className="text-red-500" />
              ) : (
                <Shield size={15} className="text-red-500" />
              )}
            </div>
          </div>
          <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-adblocker">
            {adBlockerStats?.percentage || 0}<span className="text-sm font-medium text-stone-400">%</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-2">
            {adBlockerStats?.blocked || 0} med adblocker
          </p>
          {(vpnStats?.vpnSuspected || 0) > 0 ? (
            <p className="text-[11px] text-amber-600 mt-1 flex items-center gap-1" data-testid="text-kpi-vpn">
              <Wifi size={10} /> {vpnStats?.vpnSuspected} VPN-mistenkt
            </p>
          ) : (
            <p className="text-[11px] text-stone-400 mt-1" data-testid="text-kpi-vpn">
              0 VPN-mistenkt
            </p>
          )}
        </motion.div>
      </div>

      {/* Source Attribution + Device Breakdown */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="pt-8 pb-6 border-b border-stone-200">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">Trafikkilder</h3>
            <p className="text-[11px] text-stone-400 mt-0.5">Kilde &rarr; sesjoner &rarr; konverteringer &rarr; omsetning</p>
          </div>
          {sourceAttribution && <DeviceDonut data={sourceAttribution} />}
        </div>
        {sourceAttribution ? <SourceAttributionTable data={sourceAttribution} /> : (
          <EmptyState icon={Globe} title="Ingen kildedata" description="Trafikkilder vises her når besøkende ankommer" />
        )}
      </motion.div>

      {/* Trends + Funnel */}
      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="lg:col-span-3" data-testid="card-chart-trends">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-900">Trafikk & konverteringer</h3>
            <div className="flex items-center gap-4 text-[11px] text-stone-500">
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-[2px] bg-stone-400 inline-block" />
                Sidevisninger
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-[2px] bg-[#D4AF37] inline-block" />
                Konverteringer
              </span>
            </div>
          </div>
          <TrendsChart data={dailyTrends || []} />
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="lg:col-span-2">
          <h3 className="text-sm font-semibold text-stone-900 mb-4">Konverteringstrakt</h3>
          {funnelStats ? (
            <FunnelVisual funnel={funnelStats} />
          ) : (
            <EmptyState icon={Activity} title="Ingen trakt-data" description="Konverteringstrakten vises etter brukeraktivitet" />
          )}
        </motion.div>
      </div>

      {/* Purchase Journeys */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="pt-8 pb-6 border-b border-stone-200">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-sm font-semibold text-stone-900">Kjøpsbaner & kundejourney</h3>
          {onNavigate && (
            <button onClick={() => nav("orders")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders">
              Se ordre <ExternalLink size={10} />
            </button>
          )}
        </div>
        {purchaseJourneys ? <JourneyFlow journeys={purchaseJourneys} /> : (
          <EmptyState icon={MapPin} title="Ingen kjøpsbaner" description="Vises etter fullførte kjøp" />
        )}
      </motion.div>

      {/* Page Performance */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }} className="pt-8 pb-6 border-b border-stone-200">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-sm font-semibold text-stone-900">Sideytelse</h3>
          {onNavigate && (
            <button onClick={() => nav("pages")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-pages">
              Administrer <ExternalLink size={10} />
            </button>
          )}
        </div>
        {pagePerformance ? <PagePerformanceTable data={pagePerformance} /> : (
          <EmptyState icon={BarChart3} title="Ingen sidedata" description="Sideytelse vises etter brukeraktivitet" />
        )}
      </motion.div>

      {/* Recent Content + Quick Actions */}
      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="lg:col-span-3" data-testid="card-recent-content">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-900">Siste innhold</h3>
            {onNavigate && (
              <button onClick={() => nav("articles")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-articles">
                Alle artikler <ExternalLink size={10} />
              </button>
            )}
          </div>
          {articles && articles.length > 0 ? (
            <div>
              {articles.slice(0, 5).map((article, idx) => (
                <div key={article.id} className={`flex items-center justify-between py-3.5 ${idx < Math.min(articles.length, 5) - 1 ? "border-b border-stone-100" : ""}`}>
                  <div className="min-w-0 flex-1 mr-4">
                    <p className="text-[13px] text-stone-800 truncate font-medium">{article.title}</p>
                    <p className="text-[11px] text-stone-400 mt-0.5">
                      {article.publishedAt
                        ? new Date(article.publishedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" })
                        : "Ikke publisert"
                      }
                    </p>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-xs text-stone-400 tabular-nums">{fmt(article.views)}</span>
                    <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 border ${
                      article.status === "published"
                        ? "bg-emerald-50 text-emerald-600 border-emerald-100"
                        : article.status === "scheduled"
                        ? "bg-amber-50 text-amber-600 border-amber-100"
                        : "bg-stone-50 text-stone-500 border-stone-200"
                    }`}>
                      <span className={`w-1 h-1 ${
                        article.status === "published" ? "bg-emerald-500" : article.status === "scheduled" ? "bg-amber-500" : "bg-stone-400"
                      }`} />
                      {article.status === "published" ? "Publisert" : article.status === "scheduled" ? "Planlagt" : "Utkast"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={FileText} title="Ingen artikler ennå" description="Lag din første artikkel for å komme i gang" action="Ny artikkel" onAction={() => nav("generate")} />
          )}
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }} className="lg:col-span-2" data-testid="section-quick-actions">
          <h3 className="text-sm font-semibold text-stone-900 mb-4">Hurtighandlinger</h3>
          <div className="space-y-0.5">
            {[
              { label: "Ny artikkel", desc: "AI-generert innhold", tab: "generate", icon: Sparkles, iconBg: "bg-amber-50", iconColor: "text-[#D4AF37]" },
              { label: "Se ordre", desc: `${orderStats?.totalOrders || 0} totalt`, tab: "orders", icon: ShoppingBag, iconBg: "bg-emerald-50", iconColor: "text-emerald-600" },
              { label: "Innholdspipeline", desc: "Planlegg & produser", tab: "pipeline", icon: Layers, iconBg: "bg-blue-50", iconColor: "text-blue-600" },
              { label: "Full analyse", desc: "Detaljerte data", tab: "analytics", icon: BarChart3, iconBg: "bg-stone-100", iconColor: "text-stone-600" },
            ].map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.tab}
                  onClick={() => nav(action.tab)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50 text-left transition-colors group"
                  data-testid={`button-quick-${action.tab}`}
                >
                  <div className={`w-8 h-8 ${action.iconBg} flex items-center justify-center flex-shrink-0 transition-transform group-hover:scale-105`}>
                    <Icon size={14} className={action.iconColor} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-medium text-stone-700">{action.label}</p>
                    <p className="text-[11px] text-stone-400">{action.desc}</p>
                  </div>
                  <ArrowUpRight size={12} className="text-stone-300 group-hover:text-stone-500 transition-colors flex-shrink-0" />
                </button>
              );
            })}
          </div>
        </motion.div>
      </div>

      {/* AI Recommendations */}
      {recommendations.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="pt-8 pb-6" data-testid="card-ai-recommendations">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 bg-amber-50 flex items-center justify-center">
                <Sparkles size={12} className="text-[#D4AF37]" />
              </div>
              <h3 className="text-sm font-semibold text-stone-900">AI-anbefalinger</h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => generateRecsMutation.mutate()}
              disabled={generateRecsMutation.isPending}
              className="text-xs text-stone-400 hover:text-stone-700 h-7"
              data-testid="button-generate-recommendations"
            >
              <RefreshCw size={11} className={`mr-1 ${generateRecsMutation.isPending ? "animate-spin" : ""}`} />
              Oppdater
            </Button>
          </div>
          <div>
            {recommendations.map((rec, idx) => (
              <div key={rec.id} className={`flex items-start gap-3 py-3 group ${idx < recommendations.length - 1 ? "border-b border-stone-100" : ""}`} data-testid={`card-recommendation-${rec.id}`}>
                <div className={`w-2 h-2 mt-1.5 flex-shrink-0 ${
                  rec.priority === "high" ? "bg-red-500" : rec.priority === "medium" ? "bg-amber-500" : "bg-emerald-500"
                }`} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] text-stone-700 font-medium">{rec.title}</p>
                  <p className="text-[11px] text-stone-400 mt-0.5 line-clamp-2">{rec.description}</p>
                </div>
                <button
                  onClick={() => dismissRecMutation.mutate(rec.id)}
                  className="text-stone-300 hover:text-stone-600 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1"
                  data-testid={`button-dismiss-rec-${rec.id}`}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {recommendations.length === 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="pt-8 pb-6" data-testid="card-ai-recommendations">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-amber-50 flex items-center justify-center">
                <Sparkles size={14} className="text-[#D4AF37]" />
              </div>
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
              className="text-xs border-stone-200 text-stone-600 hover:bg-stone-50 h-8"
              data-testid="button-generate-recommendations"
            >
              {generateRecsMutation.isPending ? (
                <RefreshCw size={11} className="animate-spin mr-1.5" />
              ) : (
                <Zap size={11} className="mr-1.5" />
              )}
              Generer forslag
            </Button>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}
