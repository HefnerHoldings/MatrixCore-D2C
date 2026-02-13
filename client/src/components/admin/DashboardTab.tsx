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

const CHART_W = 720;
const CHART_H = 240;
const CHART_PAD = { top: 16, right: 16, bottom: 36, left: 44 };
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
      <div className="flex flex-col items-center justify-center h-[240px] text-stone-400">
        <BarChart3 size={32} className="mb-2 text-stone-300" />
        <p className="text-sm">Ingen trafikkdata ennå</p>
        <p className="text-xs text-stone-300 mt-1">Data vises her når besøkende kommer til nettstedet</p>
      </div>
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

  const barWidth = Math.min(Math.max(cw / data.length * 0.6, 4), 24);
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
  const hDate = hd ? (() => { const p = hd.date.split("-"); return `${p[2]}.${p[1]}.${p[0]}`; })() : "";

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
          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#a8a29e" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#a8a29e" stopOpacity="0.15" />
          </linearGradient>
          <linearGradient id="barGradHover" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#78716c" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#78716c" stopOpacity="0.3" />
          </linearGradient>
          <linearGradient id="convLineGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#c9a22e" />
          </linearGradient>
          <linearGradient id="convAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
          </linearGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="2" result="coloredBlur"/>
            <feMerge>
              <feMergeNode in="coloredBlur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>

        {gridLines.map((v) => (
          <g key={v}>
            <line x1={pad.left} y1={yScale(v)} x2={w - pad.right} y2={yScale(v)} stroke="#d6d3d1" strokeWidth="0.5" />
            <text x={pad.left - 8} y={yScale(v) + 4} textAnchor="end" fill="#78716c" fontSize="10" fontFamily="system-ui">
              {v}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const barH = Math.max(((d.pageViews / yMax) * ch), 1);
          const isHovered = hoverIdx === i;
          return (
            <rect
              key={`bar-${i}`}
              x={xScale(i) - barWidth / 2}
              y={yScale(d.pageViews)}
              width={barWidth}
              height={barH}
              rx={Math.min(barWidth / 2, 3)}
              fill={isHovered ? "url(#barGradHover)" : "url(#barGrad)"}
              className="transition-all duration-150"
            />
          );
        })}

        <path d={buildArea("conversions")} fill="url(#convAreaGrad)" />
        <path d={buildSmooth("conversions")} fill="none" stroke="url(#convLineGrad)" strokeWidth="2.5" strokeLinecap="round" />

        {data.map((d, i) => {
          const isHovered = hoverIdx === i;
          return (
            <circle
              key={`cv-${i}`}
              cx={xScale(i)}
              cy={yScale(d.conversions)}
              r={isHovered ? 5 : 3}
              fill="#D4AF37"
              stroke="white"
              strokeWidth={isHovered ? 2 : 0}
              filter={isHovered ? "url(#glow)" : undefined}
              className="transition-all duration-150"
            />
          );
        })}

        {hoverIdx !== null && (
          <line x1={xScale(hoverIdx)} y1={pad.top} x2={xScale(hoverIdx)} y2={pad.top + ch} stroke="#78716c" strokeWidth="1" strokeDasharray="3 3" opacity="0.5" />
        )}

        {data.map((d, i) => {
          if (i % labelEvery !== 0) return null;
          const parts = d.date.split("-");
          const label = `${parts[2]}/${parts[1]}`;
          return (
            <text key={i} x={xScale(i)} y={h - 8} textAnchor="middle" fill="#78716c" fontSize="10" fontFamily="system-ui" fontWeight={hoverIdx === i ? "600" : "400"}>
              {label}
            </text>
          );
        })}
      </svg>

      {hd && hoverIdx !== null && (
        <div
          className="absolute pointer-events-none bg-stone-800 text-white rounded-lg px-3 py-2 text-xs shadow-lg z-10"
          style={{
            left: `${(xScale(hoverIdx) / w) * 100}%`,
            top: "8px",
            transform: hoverIdx > data.length * 0.7 ? "translateX(-100%)" : hoverIdx < data.length * 0.3 ? "translateX(0%)" : "translateX(-50%)",
          }}
        >
          <p className="font-semibold text-stone-300 mb-1">{hDate}</p>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-sm bg-stone-400 inline-block" />
              {hd.pageViews} visn.
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#D4AF37] inline-block" />
              {hd.conversions} konv.
            </span>
          </div>
        </div>
      )}
    </div>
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
  const convRate = maxVal > 0 ? ((funnel.checkoutComplete / maxVal) * 100).toFixed(1) : "0";

  const w = 280;
  const h = 200;
  const funnelTop = 20;
  const funnelBottom = h - 20;
  const funnelH = funnelBottom - funnelTop;
  const stepH = funnelH / steps.length;
  const maxW = w * 0.85;
  const minW = w * 0.25;

  return (
    <div data-testid="card-funnel">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto">
        <defs>
          <linearGradient id="funnelGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#57534e" />
            <stop offset="75%" stopColor="#78716c" />
            <stop offset="100%" stopColor="#D4AF37" />
          </linearGradient>
        </defs>
        {steps.map((step, idx) => {
          const pct = step.value / maxVal;
          const nextPct = idx < steps.length - 1 ? steps[idx + 1].value / maxVal : pct * 0.8;
          const topW = minW + (maxW - minW) * pct;
          const botW = idx < steps.length - 1 ? minW + (maxW - minW) * nextPct : topW * 0.7;
          const y = funnelTop + idx * stepH;
          const cx = w / 2;
          const dropRate = idx > 0 && funnel.dropOffRates[idx - 1] ? funnel.dropOffRates[idx - 1].rate : null;
          const isLast = idx === steps.length - 1;
          const opacity = 0.15 + (idx / (steps.length - 1)) * 0.55;

          return (
            <g key={idx} data-testid={`row-funnel-${idx}`}>
              <path
                d={`M${cx - topW / 2},${y} L${cx + topW / 2},${y} L${cx + botW / 2},${y + stepH} L${cx - botW / 2},${y + stepH} Z`}
                fill={isLast ? "#D4AF37" : "#57534e"}
                opacity={isLast ? 0.85 : opacity}
                rx="2"
              />
              <text x={cx} y={y + stepH / 2 - 4} textAnchor="middle" fill="white" fontSize="13" fontWeight="700" fontFamily="system-ui">
                {fmt(step.value)}
              </text>
              <text x={cx} y={y + stepH / 2 + 10} textAnchor="middle" fill="rgba(255,255,255,0.7)" fontSize="9" fontFamily="system-ui">
                {step.label}
              </text>
              {dropRate !== null && (
                <text
                  x={cx + topW / 2 + 6}
                  y={y + 4}
                  fill={dropRate > 70 ? "#ef4444" : dropRate > 40 ? "#d97706" : "#16a34a"}
                  fontSize="9"
                  fontWeight="600"
                  fontFamily="system-ui"
                >
                  -{dropRate}%
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="text-center mt-1">
        <span className="text-xs text-stone-500">Total konvertering: </span>
        <span className="text-sm font-bold text-stone-800">{convRate}%</span>
      </div>
    </div>
  );
}

function SourceAttributionTable({ data }: { data: SourceAttribution }) {
  if (!data?.sources?.length) {
    return <div className="text-stone-400 text-sm py-6">Ingen kildedata ennå</div>;
  }

  const sources = data.sources.filter(s => 
    !s.source.includes("__replco") && !s.source.includes("replit.dev")
  );

  const totalSessions = sources.reduce((s, r) => s + r.sessions, 0);
  const totalRevenue = sources.reduce((s, r) => s + r.revenue, 0);

  return (
    <div className="overflow-x-auto" data-testid="table-source-attribution">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200/60">
            <th className="text-left py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kilde</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Sesjoner</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Besøk</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Konv.</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Konv.rate</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Ordre</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">Omsetning</th>
          </tr>
        </thead>
        <tbody>
          {sources.slice(0, 10).map((src, idx) => {
            let displaySource = src.source || "Direkte";
            if (displaySource.startsWith("http")) {
              try { displaySource = new URL(displaySource).hostname.replace("www.", ""); } catch { displaySource = displaySource.slice(0, 30); }
            }
            const sessionPct = totalSessions > 0 ? (src.sessions / totalSessions) * 100 : 0;

            return (
              <tr key={idx} className="border-b border-stone-100/80 hover:bg-stone-50/50 transition-colors" data-testid={`row-source-${idx}`}>
                <td className="py-2.5">
                  <div className="flex items-center gap-2">
                    <Globe size={12} className="text-stone-400 flex-shrink-0" />
                    <div>
                      <span className="font-medium text-stone-800 block">{displaySource}</span>
                      {src.medium !== "none" && (
                        <span className="text-[10px] text-stone-400">{src.medium}</span>
                      )}
                    </div>
                  </div>
                </td>
                <td className="text-right py-2.5 px-3 tabular-nums text-stone-700">
                  <div>
                    {fmt(src.sessions)}
                    <div className="w-full bg-stone-100 rounded-full h-1 mt-1">
                      <div className="bg-stone-400 h-1 rounded-full" style={{ width: `${Math.max(sessionPct, 2)}%` }} />
                    </div>
                  </div>
                </td>
                <td className="text-right py-2.5 px-3 tabular-nums text-stone-600">{fmt(src.uniqueVisitors)}</td>
                <td className="text-right py-2.5 px-3 tabular-nums text-stone-700">{src.conversions}</td>
                <td className="text-right py-2.5 px-3">
                  <span className={`tabular-nums font-semibold ${src.conversionRate > 5 ? "text-emerald-600" : src.conversionRate > 1 ? "text-stone-700" : "text-stone-500"}`}>
                    {src.conversionRate.toFixed(1)}%
                  </span>
                </td>
                <td className="text-right py-2.5 px-3 tabular-nums text-stone-700">{src.orders}</td>
                <td className="text-right py-2.5 tabular-nums">
                  {src.revenue > 0 ? (
                    <span className="font-semibold text-stone-900">{fmt(src.revenue)} kr</span>
                  ) : (
                    <span className="text-stone-400">-</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-stone-200">
            <td className="py-2.5 text-xs font-bold text-stone-700 uppercase">Totalt</td>
            <td className="text-right py-2.5 px-3 tabular-nums font-bold text-stone-800">{fmt(totalSessions)}</td>
            <td className="text-right py-2.5 px-3 tabular-nums font-bold text-stone-800">{fmt(sources.reduce((s, r) => s + r.uniqueVisitors, 0))}</td>
            <td className="text-right py-2.5 px-3 tabular-nums font-bold text-stone-800">{sources.reduce((s, r) => s + r.conversions, 0)}</td>
            <td className="text-right py-2.5 px-3 tabular-nums font-bold text-stone-800">
              {totalSessions > 0 ? ((sources.reduce((s, r) => s + r.conversions, 0) / totalSessions) * 100).toFixed(1) : "0"}%
            </td>
            <td className="text-right py-2.5 px-3 tabular-nums font-bold text-stone-800">{sources.reduce((s, r) => s + r.orders, 0)}</td>
            <td className="text-right py-2.5 tabular-nums font-bold text-stone-900">{fmt(totalRevenue)} kr</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function JourneyFlow({ journeys }: { journeys: PurchaseJourneys }) {
  if (!journeys?.journeys?.length) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-stone-400">
        <MapPin size={24} className="mb-2 text-stone-300" />
        <p className="text-sm">Ingen kjøpsbaner ennå</p>
        <p className="text-xs text-stone-300 mt-1">Data vises her når kunder gjennomfører kjøp</p>
      </div>
    );
  }

  const { summary } = journeys;

  return (
    <div data-testid="section-purchase-journeys">
      <div className="grid grid-cols-3 gap-6 mb-6">
        <div>
          <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider block mb-1">Snitt sider før kjøp</span>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">{summary.avgPagesBeforePurchase}</p>
        </div>
        <div>
          <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider block mb-1">Snitt tid til kjøp</span>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">
            {summary.avgTimeToConvert ? fmtTime(summary.avgTimeToConvert) : "-"}
          </p>
        </div>
        <div>
          <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider block mb-1">Totale kjøp</span>
          <p className="text-2xl font-bold text-stone-900 tabular-nums">{summary.totalPurchases}</p>
        </div>
      </div>

      {summary.persuasionPages.length > 0 && (
        <div className="mb-6">
          <h4 className="text-xs font-bold text-stone-700 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <MousePointerClick size={12} className="text-[#D4AF37]" />
            Overtalelsessider
            <span className="font-normal text-stone-400 normal-case tracking-normal ml-1">Siste side før bestilling</span>
          </h4>
          <div className="space-y-2">
            {summary.persuasionPages.slice(0, 5).map((p, idx) => {
              const maxCount = summary.persuasionPages[0]?.count || 1;
              const barW = (p.count / maxCount) * 100;
              return (
                <div key={idx} className="flex items-center gap-3" data-testid={`row-persuasion-${idx}`}>
                  <span className="w-36 text-sm font-medium text-stone-700 truncate flex-shrink-0">{pageName(p.page)}</span>
                  <div className="flex-1 h-5 bg-stone-100 rounded overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(barW, 3)}%` }}
                      transition={{ duration: 0.5, delay: idx * 0.08 }}
                      className="h-full bg-[#D4AF37]/50 rounded flex items-center justify-end pr-2"
                    >
                      {barW > 20 && (
                        <span className="text-[10px] font-semibold text-stone-800 tabular-nums">{p.count}x</span>
                      )}
                    </motion.div>
                  </div>
                  {barW <= 20 && (
                    <span className="text-[10px] text-stone-500 tabular-nums flex-shrink-0">{p.count}x</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <h4 className="text-xs font-bold text-stone-700 uppercase tracking-wider mb-3">Kjøpsbaner</h4>
        <div className="space-y-3">
          {journeys.journeys.slice(0, 4).map((j, idx) => (
            <div key={idx} className="py-2 border-b border-stone-100/80 last:border-0" data-testid={`row-journey-${idx}`}>
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <Globe size={10} />
                  <span className="font-medium text-stone-700">{j.source}</span>
                  <span>&middot;</span>
                  <span>{j.pageCount} sider</span>
                  {j.timeToConvert && (
                    <>
                      <span>&middot;</span>
                      <Clock size={10} />
                      <span>{fmtTime(j.timeToConvert)}</span>
                    </>
                  )}
                </div>
                <span className="text-sm font-bold text-stone-900 tabular-nums">{fmt(j.value)} kr</span>
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {j.pages.slice(0, 8).map((p, pi) => (
                  <span key={pi} className="flex items-center gap-1">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                      p === "/bestill" ? "bg-[#D4AF37]/20 text-[#a68a25] font-semibold" :
                      p === "/takk" ? "bg-emerald-100 text-emerald-700 font-semibold" :
                      p === "/" ? "bg-stone-200/60 text-stone-600" :
                      "bg-stone-100 text-stone-500"
                    }`}>
                      {pageName(p)}
                    </span>
                    {pi < Math.min(j.pages.length, 8) - 1 && (
                      <ArrowRight size={8} className="text-stone-300" />
                    )}
                  </span>
                ))}
                {j.pages.length > 8 && (
                  <span className="text-[10px] text-stone-400">+{j.pages.length - 8} til</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DeviceBreakdown({ data }: { data: SourceAttribution }) {
  if (!data?.deviceBreakdown?.length) return null;
  const total = data.deviceBreakdown.reduce((s, d) => s + d.sessions, 0);
  if (total === 0) return null;

  const deviceIcons: Record<string, typeof Monitor> = {
    desktop: Monitor,
    mobile: Smartphone,
    tablet: Tablet,
  };

  return (
    <div className="flex items-center gap-4">
      {data.deviceBreakdown.filter(d => d.device !== "unknown").map((d) => {
        const Icon = deviceIcons[d.device] || Monitor;
        const pct = Math.round((d.sessions / total) * 100);
        return (
          <div key={d.device} className="flex items-center gap-1.5">
            <Icon size={13} className="text-stone-400" />
            <span className="text-xs font-medium text-stone-700 capitalize">{d.device}</span>
            <span className="text-xs font-bold text-stone-800 tabular-nums">{pct}%</span>
          </div>
        );
      })}
    </div>
  );
}

function PagePerformanceTable({ data }: { data: PagePerformance }) {
  if (!data?.pages?.length) {
    return <div className="text-stone-400 text-sm py-6">Ingen sidedata ennå</div>;
  }

  const pages = data.pages
    .filter(p => !p.url.startsWith("/admin"))
    .slice(0, 8);

  return (
    <div data-testid="table-page-performance">
      <div className="flex items-center gap-6 mb-4">
        <div>
          <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Bounce rate</span>
          <span className={`text-lg font-bold tabular-nums ${data.siteMetrics.bounceRate > 60 ? "text-amber-600" : "text-stone-900"}`}>
            {data.siteMetrics.bounceRate}%
          </span>
        </div>
        <div>
          <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Sider/sesjon</span>
          <span className="text-lg font-bold text-stone-900 tabular-nums">{data.siteMetrics.avgPagesPerSession}</span>
        </div>
        <div>
          <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block">Sesjoner</span>
          <span className="text-lg font-bold text-stone-900 tabular-nums">{fmt(data.siteMetrics.totalSessions)}</span>
        </div>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200/60">
            <th className="text-left py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">Side</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Visninger</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider px-3">Unike</th>
            <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">Snitt tid</th>
          </tr>
        </thead>
        <tbody>
          {pages.map((p, idx) => (
            <tr key={idx} className="border-b border-stone-100/80 hover:bg-stone-50/50 transition-colors" data-testid={`row-page-perf-${idx}`}>
              <td className="py-2 font-medium text-stone-800">{pageName(p.url)}</td>
              <td className="text-right py-2 px-3 tabular-nums text-stone-700">{fmt(p.totalViews)}</td>
              <td className="text-right py-2 px-3 tabular-nums text-stone-600">{fmt(p.uniqueVisitors)}</td>
              <td className="text-right py-2 tabular-nums text-stone-600">{p.avgDuration > 0 ? fmtTime(p.avgDuration) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {data.exitToCheckout?.length > 0 && (
        <div className="mt-4 pt-3 border-t border-stone-100">
          <h4 className="text-xs font-bold text-stone-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <ArrowRight size={10} className="text-[#D4AF37]" />
            Sider som sender til bestilling
          </h4>
          <div className="flex flex-wrap gap-2">
            {data.exitToCheckout.slice(0, 5).map((e, idx) => (
              <span key={idx} className="text-xs bg-stone-100 text-stone-700 px-2 py-1 rounded font-medium" data-testid={`badge-exit-checkout-${idx}`}>
                {pageName(e.page)} <span className="text-stone-400">({e.count}x)</span>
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

      {/* 1. KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-6" data-testid="panel-kpi-cards">
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} data-testid="card-kpi-revenue">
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

        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} data-testid="card-kpi-visitors">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Besøkende</span>
            <Sparkline data={sessionTrend} color="#57534e" />
          </div>
          <p className="text-3xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-visitors">
            {fmt(overview?.uniqueVisitors || 0)}
          </p>
          <p className="text-xs text-stone-500 mt-1.5">
            {fmt(overview?.totalPageViews || 0)} sidevisninger
            {pagePerformance?.siteMetrics && (
              <> &middot; {pagePerformance.siteMetrics.avgPagesPerSession} s/sesjon</>
            )}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} data-testid="card-kpi-conversions">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Konvertering</span>
            <Sparkline data={convTrend} color="#16a34a" />
          </div>
          <p className="text-3xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-conversions">
            {overview?.conversionRate || 0}<span className="text-base font-semibold text-stone-400">%</span>
          </p>
          <p className="text-xs text-stone-500 mt-1.5">
            {fmt(overview?.totalConversions || 0)} totalt
            {pagePerformance?.siteMetrics && (
              <> &middot; {pagePerformance.siteMetrics.bounceRate}% bounce</>
            )}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} data-testid="card-kpi-content">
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

      {/* 2. Trafikkilder - Hovedseksjon */}
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-sm font-bold text-stone-800">Trafikkilder & attribusjon</h3>
          {sourceAttribution && <DeviceBreakdown data={sourceAttribution} />}
        </div>
        <p className="text-xs text-stone-400 mb-4">Kilde → sesjoner → konverteringer → omsetning</p>
        {sourceAttribution && <SourceAttributionTable data={sourceAttribution} />}
      </motion.div>

      <hr className="border-stone-200/80" />

      {/* 3. Trender + Funnel */}
      <div className="grid lg:grid-cols-5 gap-8">
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="lg:col-span-3" data-testid="card-chart-trends">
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

        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-stone-800">Konverteringstrakt</h3>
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

      {/* 4. Kjøpsbaner */}
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
        <h3 className="text-sm font-bold text-stone-800 mb-4">Kjøpsbaner & kundejourney</h3>
        {purchaseJourneys && <JourneyFlow journeys={purchaseJourneys} />}
      </motion.div>

      <hr className="border-stone-200/80" />

      {/* 5. Sideytelse */}
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-stone-800">Sideytelse</h3>
          {onNavigate && (
            <button onClick={() => nav("pages")} className="text-[11px] text-stone-400 hover:text-stone-700 flex items-center gap-1 transition-colors">
              Administrer <ArrowRight size={10} />
            </button>
          )}
        </div>
        {pagePerformance && <PagePerformanceTable data={pagePerformance} />}
      </motion.div>

      <hr className="border-stone-200/80" />

      {/* 6. Siste innhold + Hurtighandlinger */}
      <div className="grid lg:grid-cols-5 gap-8">
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="lg:col-span-3" data-testid="card-recent-content">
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

        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }} className="lg:col-span-2" data-testid="section-quick-actions">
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
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} data-testid="card-ai-recommendations">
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
                <div key={rec.id} className="flex items-start gap-3 py-2 group" data-testid={`card-recommendation-${rec.id}`}>
                  <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                    rec.priority === "high" ? "bg-red-500" : rec.priority === "medium" ? "bg-amber-500" : "bg-emerald-500"
                  }`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-stone-700 font-medium">{rec.title}</p>
                    <p className="text-xs text-stone-400 mt-0.5 line-clamp-2">{rec.description}</p>
                  </div>
                  <button
                    onClick={() => dismissRecMutation.mutate(rec.id)}
                    className="text-stone-300 hover:text-stone-600 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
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
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="flex items-center justify-between" data-testid="card-ai-recommendations">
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
