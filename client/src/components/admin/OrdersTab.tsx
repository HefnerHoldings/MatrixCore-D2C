import React, { useState, useMemo, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import {
  ShoppingCart,
  CheckCircle,
  TrendingUp,
  Globe,
  AlertTriangle,
  Clock,
  Mail,
  Phone,
  MapPin,
  Eye,
  Target,
  Truck,
  XCircle,
  Loader2,
  Monitor,
  Navigation,
  Search,
  DollarSign,
  Package,
  BarChart3,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Zap,
  Megaphone,
  Lightbulb,
  Signal,
  Timer,
  FileText,
  Filter,
  Users,
  Download,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { apiRequest } from "@/lib/admin-utils";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PeriodSelector, type PeriodSelection } from "@/components/admin/shared/PeriodSelector";
import { KPICard, KPIGrid } from "@/components/admin/shared/KPICard";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { fmtCurrency } from "@/components/admin/shared/formatters";
import { differenceInDays } from "date-fns";

interface Order {
  id: string;
  wooOrderId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string | null;
  zipCode: string | null;
  city: string | null;
  orderValue: number | null;
  currency: string | null;
  status: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  referrer: string | null;
  landingPage: string | null;
  sessionId: string | null;
  visitorId: string | null;
  gclid: string | null;
  fbclid: string | null;
  createdAt: string;
}

interface OrderStats {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  failedOrders: number;
  totalRevenue: number;
  pendingRevenue: number;
  averageOrderValue: number;
  ordersBySource: { source: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; count: number }[];
}

interface ChannelQualityItem {
  source: string;
  totalSessions: number;
  orders: number;
  cancelledOrders: number;
  revenue: number;
  conversionRate: number;
  cancellationRate: number;
  avgPagesPerSession: number;
  avgSessionDuration: number;
  bounceRate: number;
  qualityScore: number;
}

interface CampaignItem {
  campaign: string;
  orders: number;
  cancelledOrders: number;
  revenue: number;
  conversionRate: number;
  cancellationRate: number;
}

export interface SalesDashboardData {
  period: { from: string; to: string; days: number };
  current: {
    totalSales: number;
    cancelledOrders: number;
    netSales: number;
    grossRevenue: number;
    shippingRevenue: number;
    productRevenue: number;
    avgOrderValue: number;
    ordersPerDay: number;
  };
  previous: {
    totalSales: number;
    cancelledOrders: number;
    netSales: number;
    grossRevenue: number;
    shippingRevenue: number;
    productRevenue: number;
    avgOrderValue: number;
    ordersPerDay: number;
  };
  comparison: Record<string, number>;
  channelQuality: ChannelQualityItem[];
  salesByCampaign: CampaignItem[];
  salesByMedium: { medium: string; orders: number; revenue: number }[];
  salesByContent: { content: string; orders: number; revenue: number }[];
  userPatterns: {
    avgPagesBeforePurchase: number;
    pageCountDistribution: { pages: string; count: number }[];
    avgTimeToConvert: number;
    timeDistribution: { bucket: string; count: number }[];
    persuasionPages: { page: string; count: number }[];
  };
  dailySales: { date: string; orders: number; revenue: number }[];
  prevDailySales: { date: string; orders: number; revenue: number }[];
}

interface CustomerJourney {
  order: Order;
  pageViews: { id: string; url: string; title: string | null; duration: number | null; createdAt: string }[];
  funnelEvents: { id: string; step: string; page: string | null; createdAt: string }[];
  session: { device: string | null; browser: string | null; firstSeen: string; referrer: string | null } | null;
  timeToConvert: number | null;
}

function MiniSparkline({ data, color = "#D4AF37" }: { data: number[]; color?: string }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const w = 80;
  const h = 24;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * (h - 4) - 2;
    return `${x},${y}`;
  });
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SalesKPISection({ period }: { period: PeriodSelection }) {
  const { data: dashboard } = useQuery<SalesDashboardData>({
    queryKey: ["sales-dashboard", period.from.toISOString(), period.to.toISOString(), period.compareFrom.toISOString(), period.compareTo.toISOString()],
    queryFn: async () => {
      return apiRequest<SalesDashboardData>(
        `/api/orders/sales-dashboard?from=${period.from.toISOString()}&to=${period.to.toISOString()}&compareFrom=${period.compareFrom.toISOString()}&compareTo=${period.compareTo.toISOString()}`
      );
    },
  });

  const dailyOrders = dashboard?.dailySales?.map(d => d.orders) || [];
  const dailyRevenue = dashboard?.dailySales?.map(d => d.revenue) || [];

  const cur = dashboard?.current;
  const prev = dashboard?.previous;

  return (
    <DashboardSection
      title="Salgs-KPIer"
      icon={<TrendingUp size={18} />}
      testId="section-sales-kpis"
      description="Nøkkeltall for valgt periode med sammenligning"
    >
      <KPIGrid cols={3}>
        <KPICard
          icon={<ShoppingCart size={16} />}
          label="Salg"
          value={cur?.totalSales?.toLocaleString("nb-NO") || "0"}
          subValue={cur?.cancelledOrders ? `${cur.cancelledOrders} kansellert` : undefined}
          current={cur?.totalSales}
          previous={prev?.totalSales}
          tooltip="Antall aktive ordrer (ekskl. kansellerte) i perioden"
          sparkline={<MiniSparkline data={dailyOrders} />}
          testId="kpi-total-sales"
          delay={0}
        />
        <KPICard
          icon={<DollarSign size={16} />}
          label="Brutto omsetning"
          value={`${fmtCurrency(cur?.grossRevenue || 0)} kr`}
          current={cur?.grossRevenue}
          previous={prev?.grossRevenue}
          tooltip="Total omsetning inkludert frakt fra aktive ordrer"
          sparkline={<MiniSparkline data={dailyRevenue} />}
          testId="kpi-gross-revenue"
          delay={0.05}
        />
        <KPICard
          icon={<Package size={16} />}
          label="Produktinntekt"
          value={`${fmtCurrency(cur?.productRevenue || 0)} kr`}
          current={cur?.productRevenue}
          previous={prev?.productRevenue}
          tooltip="Omsetning fra produkter (brutto minus frakt)"
          testId="kpi-product-revenue"
          delay={0.1}
        />
        <KPICard
          icon={<Truck size={16} />}
          label="Fraktinntekt"
          value={`${fmtCurrency(cur?.shippingRevenue || 0)} kr`}
          current={cur?.shippingRevenue}
          previous={prev?.shippingRevenue}
          tooltip="49 kr frakt per aktiv ordre"
          testId="kpi-shipping-revenue"
          delay={0.15}
        />
        <KPICard
          icon={<BarChart3 size={16} />}
          label="Snitt ordreverdi"
          value={`${fmtCurrency(cur?.avgOrderValue || 0)} kr`}
          current={cur?.avgOrderValue}
          previous={prev?.avgOrderValue}
          tooltip="Gjennomsnittlig ordreverdi for aktive ordrer"
          testId="kpi-avg-order-value"
          delay={0.2}
        />
        <KPICard
          icon={<TrendingUp size={16} />}
          label="Salg/dag"
          value={cur?.ordersPerDay?.toFixed(1) || "0"}
          current={cur?.ordersPerDay}
          previous={prev?.ordersPerDay}
          tooltip="Gjennomsnittlig antall salg per dag i perioden"
          testId="kpi-orders-per-day"
          delay={0.25}
        />
      </KPIGrid>
    </DashboardSection>
  );
}

function HorizontalBar({ label, value, max, total }: { label: string; value: number; max: number; total: number }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const share = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3" data-testid={`bar-${label}`}>
      <span className="text-xs text-stone-600 w-16 text-right font-medium shrink-0">{label}</span>
      <div className="flex-1 h-5 bg-stone-100 relative overflow-hidden">
        <div
          className="h-full bg-[#D4AF37]/30 transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
        <div
          className="absolute inset-0 h-full bg-[#D4AF37] transition-all duration-500"
          style={{ width: `${pct * 0.7}%`, opacity: 0.6 }}
        />
      </div>
      <span className="text-xs text-stone-800 font-semibold w-8 text-right shrink-0">{value}</span>
      <span className="text-[10px] text-stone-400 w-10 text-right shrink-0">{share}%</span>
    </div>
  );
}

export function UserPatternsSection({ period }: { period: PeriodSelection }) {
  const { data: dashboard } = useQuery<SalesDashboardData>({
    queryKey: ["sales-dashboard", period.from.toISOString(), period.to.toISOString(), period.compareFrom.toISOString(), period.compareTo.toISOString()],
    queryFn: async () => {
      return apiRequest<SalesDashboardData>(
        `/api/orders/sales-dashboard?from=${period.from.toISOString()}&to=${period.to.toISOString()}&compareFrom=${period.compareFrom.toISOString()}&compareTo=${period.compareTo.toISOString()}`
      );
    },
  });

  const patterns = dashboard?.userPatterns;

  const pageDistSorted = useMemo(() => {
    if (!patterns?.pageCountDistribution) return [];
    const order = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10+"];
    return [...patterns.pageCountDistribution].sort((a, b) => {
      const ia = order.indexOf(a.pages);
      const ib = order.indexOf(b.pages);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [patterns?.pageCountDistribution]);

  const timeDistSorted = useMemo(() => {
    if (!patterns?.timeDistribution) return [];
    const order = ["<1min", "1-5min", "5-15min", "15-30min", "30-60min", "60min+"];
    return [...patterns.timeDistribution].sort((a, b) => {
      const ia = order.indexOf(a.bucket);
      const ib = order.indexOf(b.bucket);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [patterns?.timeDistribution]);

  const pageMax = useMemo(() => Math.max(...(pageDistSorted.map(d => d.count)), 1), [pageDistSorted]);
  const pageTotal = useMemo(() => pageDistSorted.reduce((s, d) => s + d.count, 0), [pageDistSorted]);
  const timeMax = useMemo(() => Math.max(...(timeDistSorted.map(d => d.count)), 1), [timeDistSorted]);
  const timeTotal = useMemo(() => timeDistSorted.reduce((s, d) => s + d.count, 0), [timeDistSorted]);

  const formatTimeBucket = (bucket: string) => {
    const labels: Record<string, string> = {
      "<1min": "< 1 min",
      "1-5min": "1–5 min",
      "5-15min": "5–15 min",
      "15-30min": "15–30 min",
      "30-60min": "30–60 min",
      "60min+": "60+ min",
    };
    return labels[bucket] || bucket;
  };

  const formatAvgTime = (seconds: number) => {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hours}t ${mins}m`;
  };

  if (!patterns) {
    return (
      <DashboardSection
        title="Brukermønstre"
        icon={<Users size={18} />}
        testId="section-user-patterns"
        description="Sider, tid og atferd før kjøp"
      >
        <p className="text-stone-400 text-sm text-center py-6" data-testid="text-patterns-empty">Ingen data tilgjengelig</p>
      </DashboardSection>
    );
  }

  return (
    <DashboardSection
      title="Brukermønstre"
      icon={<Users size={18} />}
      testId="section-user-patterns"
      description="Sider, tid og atferd før kjøp"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div data-testid="panel-pages-before-purchase">
          <div className="flex items-center gap-2 mb-3">
            <FileText size={14} className="text-[#D4AF37]" />
            <h4 className="text-[12px] font-semibold text-stone-800">Sider før kjøp</h4>
          </div>
          <div className="bg-stone-50 border border-stone-100 px-3 py-2 mb-3 flex items-center justify-between">
            <span className="text-[11px] text-stone-500">Gjennomsnitt</span>
            <span className="text-sm font-bold text-stone-900" data-testid="text-avg-pages">{patterns.avgPagesBeforePurchase} sider</span>
          </div>
          <div className="space-y-1.5">
            {pageDistSorted.length > 0 ? (
              pageDistSorted.map((d) => (
                <HorizontalBar
                  key={d.pages}
                  label={d.pages === "10+" ? "10+" : `${d.pages} s.`}
                  value={d.count}
                  max={pageMax}
                  total={pageTotal}
                />
              ))
            ) : (
              <p className="text-[11px] text-stone-400 text-center py-2">Ingen data</p>
            )}
          </div>
        </div>

        <div data-testid="panel-time-to-convert">
          <div className="flex items-center gap-2 mb-3">
            <Timer size={14} className="text-[#D4AF37]" />
            <h4 className="text-[12px] font-semibold text-stone-800">Tid til konvertering</h4>
          </div>
          <div className="bg-stone-50 border border-stone-100 px-3 py-2 mb-3 flex items-center justify-between">
            <span className="text-[11px] text-stone-500">Gjennomsnitt</span>
            <span className="text-sm font-bold text-stone-900" data-testid="text-avg-time">{formatAvgTime(patterns.avgTimeToConvert)}</span>
          </div>
          <div className="space-y-1.5">
            {timeDistSorted.length > 0 ? (
              timeDistSorted.map((d) => (
                <HorizontalBar
                  key={d.bucket}
                  label={formatTimeBucket(d.bucket)}
                  value={d.count}
                  max={timeMax}
                  total={timeTotal}
                />
              ))
            ) : (
              <p className="text-[11px] text-stone-400 text-center py-2">Ingen data</p>
            )}
          </div>
        </div>

        <div data-testid="panel-persuasion-pages">
          <div className="flex items-center gap-2 mb-3">
            <Target size={14} className="text-[#D4AF37]" />
            <h4 className="text-[12px] font-semibold text-stone-800">Overtakelsessider</h4>
            <InfoTooltip text="Topp 5 sider besøkt rett før checkout — sidene som overbeviser kunden" />
          </div>
          <p className="text-[10px] text-stone-400 mb-3">Siste side før /bestill</p>
          {patterns.persuasionPages && patterns.persuasionPages.length > 0 ? (
            <div className="space-y-2">
              {patterns.persuasionPages.map((p, idx) => (
                <div
                  key={p.page}
                  className="flex items-center gap-2 py-1.5 px-2 bg-stone-50 border border-stone-100"
                  data-testid={`row-persuasion-page-${idx}`}
                >
                  <span className="text-[10px] font-bold text-[#D4AF37] w-4 text-center">{idx + 1}</span>
                  <span className="text-xs text-stone-700 flex-1 truncate" title={p.page}>{p.page}</span>
                  <span className="text-xs font-semibold text-stone-800">{p.count}</span>
                  <span className="text-[10px] text-stone-400">kjøp</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-stone-400 text-center py-2">Ingen data</p>
          )}
        </div>
      </div>
    </DashboardSection>
  );
}

const statusConfig: Record<string, { label: string; color: string; bgColor: string }> = {
  pending: { label: "Venter", color: "text-yellow-700", bgColor: "bg-yellow-100" },
  processing: { label: "Behandles", color: "text-stone-700", bgColor: "bg-stone-100" },
  shipped: { label: "Sendt", color: "text-stone-700", bgColor: "bg-stone-100" },
  completed: { label: "Fullført", color: "text-green-700", bgColor: "bg-green-100" },
  failed: { label: "Feilet", color: "text-red-700", bgColor: "bg-red-100" },
  woo_created: { label: "WooCommerce opprettet", color: "text-green-700", bgColor: "bg-green-100" },
  woo_failed: { label: "WooCommerce feilet", color: "text-orange-700", bgColor: "bg-orange-100" },
  woo_failed_permanent: { label: "WooCommerce permanent feil", color: "text-red-700", bgColor: "bg-red-100" },
  fraud_held: { label: "Svindelsjekk", color: "text-yellow-700", bgColor: "bg-yellow-100" },
  cancelled: { label: "Kansellert", color: "text-stone-700", bgColor: "bg-stone-100" },
};

const pipelineSteps = [
  { key: "pending", label: "Venter", color: "#EAB308", icon: Clock },
  { key: "processing", label: "Behandles", color: "#78716C", icon: Loader2 },
  { key: "shipped", label: "Sendt", color: "#57534E", icon: Truck },
  { key: "completed", label: "Fullført", color: "#22C55E", icon: CheckCircle },
  { key: "failed", label: "Feilet", color: "#EF4444", icon: XCircle },
];

const funnelStepLabels: Record<string, string> = {
  landing: "Landing",
  product_view: "Produktvisning",
  checkout_start: "Startet bestilling",
  checkout_complete: "Fullført kjøp",
};

function formatCurrency(num: number) {
  return num.toLocaleString("nb-NO") + " kr";
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateTime(dateStr: string) {
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString("nb-NO", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function shortenUrl(url: string) {
  try {
    const parsed = new URL(url, "https://example.com");
    const path = parsed.pathname;
    if (path.length > 40) {
      return path.substring(0, 37) + "...";
    }
    return path || "/";
  } catch {
    return url.length > 40 ? url.substring(0, 37) + "..." : url;
  }
}

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}t ${mins}m`;
}

function getStatusBadge(status: string | null) {
  const config = statusConfig[status || "pending"] || statusConfig.pending;
  return (
    <span className={`px-2 py-1 text-xs font-medium ${config.bgColor} ${config.color}`}>
      {config.label}
    </span>
  );
}

function OrderDetailDialog({ order, open, onOpenChange }: { order: Order; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: journey, isLoading: journeyLoading } = useQuery<CustomerJourney>({
    queryKey: ["order-journey", order.id],
    queryFn: async () => {
      return apiRequest<CustomerJourney>(`/api/orders/${order.id}/journey`);
    },
    enabled: open,
  });

  const timelineItems = journey
    ? [
        ...journey.pageViews.map((pv) => ({
          type: "pageview" as const,
          id: pv.id,
          timestamp: pv.createdAt,
          label: pv.title || shortenUrl(pv.url),
          url: shortenUrl(pv.url),
          duration: pv.duration,
        })),
        ...journey.funnelEvents.map((fe) => ({
          type: "funnel" as const,
          id: fe.id,
          timestamp: fe.createdAt,
          label: funnelStepLabels[fe.step] || fe.step,
          url: fe.page ? shortenUrl(fe.page) : null,
          duration: null,
        })),
      ].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" data-testid="dialog-order-detail">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2" data-testid="text-order-dialog-title">
            <ShoppingCart size={20} className="text-[#D4AF37]" />
            Ordre #{order.wooOrderId || order.id.slice(0, 8)}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-stone-50 p-4" data-testid="panel-customer-info">
              <h4 className="font-medium text-stone-800 mb-3 text-sm">Kundeinformasjon</h4>
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-stone-600" data-testid="text-customer-name">
                    {order.firstName} {order.lastName}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail size={14} className="text-stone-500" />
                  <span className="text-stone-600" data-testid="text-customer-email">{order.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone size={14} className="text-stone-500" />
                  <span className="text-stone-600" data-testid="text-customer-phone">{order.phone}</span>
                </div>
                {order.address && (
                  <div className="flex items-start gap-2">
                    <MapPin size={14} className="text-stone-500 mt-0.5" />
                    <span className="text-stone-600" data-testid="text-customer-address">
                      {order.address}
                      {order.zipCode && `, ${order.zipCode}`}
                      {order.city && ` ${order.city}`}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-stone-50 p-4" data-testid="panel-attribution-info">
              <h4 className="font-medium text-stone-800 mb-3 text-sm">Attribusjon</h4>
              <div className="space-y-1.5 text-sm">
                {order.utmSource && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">Kilde:</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-source">{order.utmSource}</span>
                  </div>
                )}
                {order.utmMedium && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">Medium:</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-medium">{order.utmMedium}</span>
                  </div>
                )}
                {order.utmCampaign && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">Kampanje:</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-campaign">{order.utmCampaign}</span>
                  </div>
                )}
                {order.utmContent && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">Innhold:</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-content">{order.utmContent}</span>
                  </div>
                )}
                {order.landingPage && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">Landingsside:</span>
                    <span className="text-stone-700 font-medium truncate max-w-[150px]" title={order.landingPage} data-testid="text-landing-page">
                      {shortenUrl(order.landingPage)}
                    </span>
                  </div>
                )}
                {order.gclid && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">GCLID:</span>
                    <span className="text-stone-700 font-medium truncate max-w-[120px]" data-testid="text-gclid">{order.gclid}</span>
                  </div>
                )}
                {order.fbclid && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">FBCLID:</span>
                    <span className="text-stone-700 font-medium truncate max-w-[120px]" data-testid="text-fbclid">{order.fbclid}</span>
                  </div>
                )}
                {!order.utmSource && !order.utmMedium && !order.utmCampaign && !order.gclid && !order.fbclid && (
                  <p className="text-stone-500 italic">Ingen attribusjonsdata</p>
                )}
              </div>
            </div>
          </div>

          <div className="bg-stone-50 p-4" data-testid="panel-customer-journey">
            <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
              <Navigation size={16} className="text-[#D4AF37]" />
              Kundereise
            </h4>

            {journeyLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="animate-spin text-[#D4AF37]" size={24} />
              </div>
            ) : journey ? (
              <div className="space-y-4">
                {journey.session && (
                  <div className="flex flex-wrap gap-4 text-xs text-stone-500 mb-4" data-testid="panel-session-info">
                    {journey.session.device && (
                      <span className="flex items-center gap-1" data-testid="text-session-device">
                        <Monitor size={12} /> {journey.session.device}
                      </span>
                    )}
                    {journey.session.browser && (
                      <span className="flex items-center gap-1" data-testid="text-session-browser">
                        <Globe size={12} /> {journey.session.browser}
                      </span>
                    )}
                    <span className="flex items-center gap-1" data-testid="text-session-first-seen">
                      <Clock size={12} /> Først sett: {formatDateTime(journey.session.firstSeen)}
                    </span>
                  </div>
                )}

                {journey.timeToConvert !== null && (
                  <div className="bg-stone-50 border border-stone-200 p-3 text-sm text-stone-800 flex items-center gap-2" data-testid="panel-time-to-convert">
                    <Clock size={16} className="text-[#D4AF37]" />
                    Tid til konvertering: <strong>{formatDuration(journey.timeToConvert)}</strong>
                  </div>
                )}

                {timelineItems.length > 0 ? (
                  <div className="relative pl-6" data-testid="panel-journey-timeline">
                    <div className="absolute left-[9px] top-2 bottom-2 w-[2px] bg-stone-200" />
                    {timelineItems.map((item, idx) => (
                      <div key={item.id} className="relative flex items-start gap-3 mb-3 last:mb-0" data-testid={`timeline-item-${idx}`}>
                        <div
                          className={`absolute left-[-18px] top-1 w-[14px] h-[14px] rounded-full border-2 ${
                            item.type === "funnel"
                              ? "border-[#D4AF37] bg-amber-50"
                              : "border-stone-400 bg-stone-50"
                          }`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-stone-500 whitespace-nowrap">
                              {formatTime(item.timestamp)}
                            </span>
                            {item.type === "funnel" ? (
                              <span className="text-xs font-medium text-[#D4AF37] bg-amber-50 px-1.5 py-0.5 rounded">
                                {item.label}
                              </span>
                            ) : (
                              <span className="text-xs text-stone-600 truncate" title={item.url}>
                                <Eye size={10} className="inline mr-1 text-stone-400" />
                                {item.url}
                              </span>
                            )}
                            {item.duration !== null && item.duration !== undefined && (
                              <span className="text-xs text-stone-500">({item.duration}s)</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 text-sm italic">Ingen kundereisedata tilgjengelig</p>
                )}
              </div>
            ) : (
              <p className="text-stone-500 text-sm italic">Kunne ikke hente kundereise</p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SalesTrendTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;
  const date = new Date(label + "T00:00:00");
  const formatted = date.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  return (
    <div className="bg-white border border-stone-200 shadow-lg p-3 text-xs" data-testid="tooltip-sales-trend">
      <p className="font-medium text-stone-800 mb-2">{formatted}</p>
      {payload.map((entry: any) => (
        <div key={entry.dataKey} className="flex items-center gap-2 mb-1">
          <span
            className="w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: entry.color }}
          />
          <span className="text-stone-600">{entry.name}:</span>
          <span className="font-medium text-stone-800">
            {entry.dataKey.includes("revenue") || entry.dataKey.includes("Revenue")
              ? `${Number(entry.value).toLocaleString("nb-NO")} kr`
              : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DailySalesTrend({ period }: { period: PeriodSelection }) {
  const { data: dashboardData } = useQuery<SalesDashboardData>({
    queryKey: [
      "sales-dashboard",
      period.from.toISOString(),
      period.to.toISOString(),
      period.compareFrom.toISOString(),
      period.compareTo.toISOString(),
    ],
    queryFn: async () => {
      const params = new URLSearchParams({
        from: period.from.toISOString(),
        to: period.to.toISOString(),
        compareFrom: period.compareFrom.toISOString(),
        compareTo: period.compareTo.toISOString(),
      });
      return apiRequest<SalesDashboardData>(`/api/orders/sales-dashboard?${params}`);
    },
  });

  const chartData = useMemo(() => {
    if (!dashboardData) return [];

    const current = dashboardData.dailySales || [];
    const prev = dashboardData.prevDailySales || [];

    const maxLen = Math.max(current.length, prev.length);
    const merged: {
      dayIndex: number;
      date: string;
      orders: number;
      revenue: number;
      prevOrders: number | null;
      prevRevenue: number | null;
    }[] = [];

    for (let i = 0; i < maxLen; i++) {
      const c = current[i];
      const p = prev[i];
      merged.push({
        dayIndex: i,
        date: c?.date || "",
        orders: c?.orders || 0,
        revenue: c?.revenue || 0,
        prevOrders: p ? p.orders : null,
        prevRevenue: p ? p.revenue : null,
      });
    }

    return merged;
  }, [dashboardData]);

  if (!dashboardData || chartData.length === 0) {
    return (
      <DashboardSection title="Daglig salgstrend" icon={<TrendingUp size={18} className="text-[#D4AF37]" />}>
        <p className="text-stone-500 text-sm text-center py-8" data-testid="text-sales-trend-empty">
          Ingen salgsdata for valgt periode
        </p>
      </DashboardSection>
    );
  }

  const formatXAxis = (dateStr: string) => {
    if (!dateStr) return "";
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
  };

  return (
    <DashboardSection title="Daglig salgstrend" icon={<TrendingUp size={18} className="text-[#D4AF37]" />}>
      <div className="h-[320px] w-full" data-testid="chart-daily-sales-trend">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatXAxis}
              tick={{ fontSize: 11, fill: "#78716C" }}
              axisLine={{ stroke: "#D6D3D1" }}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              yAxisId="left"
              tick={{ fontSize: 11, fill: "#78716C" }}
              axisLine={false}
              tickLine={false}
              width={36}
              allowDecimals={false}
            />
            <YAxis
              yAxisId="right"
              orientation="right"
              tick={{ fontSize: 11, fill: "#78716C" }}
              axisLine={false}
              tickLine={false}
              width={60}
              tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`}
            />
            <RechartsTooltip content={<SalesTrendTooltip />} />
            <Legend
              verticalAlign="top"
              height={36}
              iconType="line"
              wrapperStyle={{ fontSize: 11 }}
            />
            <Line
              yAxisId="left"
              type="monotone"
              dataKey="orders"
              name="Ordrer"
              stroke="#D4AF37"
              strokeWidth={2}
              dot={{ r: 3, fill: "#D4AF37" }}
              activeDot={{ r: 5 }}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="revenue"
              name="Omsetning (kr)"
              stroke="#1C1C1C"
              strokeWidth={2}
              dot={{ r: 3, fill: "#1C1C1C" }}
              activeDot={{ r: 5 }}
            />
            <Line
              yAxisId="left"
              type="monotone"
              dataKey="prevOrders"
              name="Ordrer (forrige)"
              stroke="#D4AF37"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              strokeOpacity={0.4}
              dot={false}
              connectNulls={false}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="prevRevenue"
              name="Omsetning (forrige)"
              stroke="#1C1C1C"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              strokeOpacity={0.4}
              dot={false}
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </DashboardSection>
  );
}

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
  if (score >= 70) return { bg: "bg-green-100", text: "text-green-700", border: "border-green-200" };
  if (score >= 40) return { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" };
  return { bg: "bg-red-50", text: "text-red-700", border: "border-red-200" };
}

function formatDurationShort(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export function ChannelQualityDashboard({ data }: { data: SalesDashboardData }) {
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
        title="Kanalkvalitet"
        icon={<Signal size={18} />}
        description="Kvalitetsscore per trafikkilde basert på konvertering, engasjement og kanselleringsrate"
        testId="section-channel-quality"
      >
        {data.channelQuality.length > 0 && (
          <div className="mb-6" data-testid="panel-channel-distribution">
            <p className="text-[11px] text-stone-500 mb-2 font-medium">Ordrefordeling per kilde</p>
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
                      {ch.source}: {ch.orders} ordrer ({pct.toFixed(1)}%)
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
                  ["source", "Kilde"],
                  ["totalSessions", "Besøk"],
                  ["orders", "Ordrer"],
                  ["conversionRate", "Konv.%"],
                  ["cancellationRate", "Kansellert%"],
                  ["avgPagesPerSession", "Sider/besøk"],
                  ["avgSessionDuration", "Tid"],
                  ["bounceRate", "Bounce%"],
                  ["qualityScore", "Kvalitetsscore"],
                  ["revenue", "Omsetning"],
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
                      <td className="px-3 py-2.5 text-xs text-stone-800 font-medium text-right">{formatCurrency(ch.revenue)}</td>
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
                                      <span className="font-medium">{m.orders} ordrer · {formatCurrency(m.revenue)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-[11px] text-stone-400 italic">Ingen medium-data</p>
                              )}
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-stone-500 mb-2">UTM Content</p>
                              {data.salesByContent.filter(c => c.content !== "none").length > 0 ? (
                                <div className="space-y-1">
                                  {data.salesByContent.filter(c => c.content !== "none").map((c, i) => (
                                    <div key={i} className="flex justify-between text-[11px] text-stone-600 py-0.5 border-b border-stone-100 last:border-0">
                                      <span className="truncate max-w-[120px]">{c.content}</span>
                                      <span className="font-medium">{c.orders} ordrer · {formatCurrency(c.revenue)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-[11px] text-stone-400 italic">Ingen content-data</p>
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
                    Ingen kanalkvalitetsdata tilgjengelig
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {(bestChannel || highBounce.length > 0) && (
          <div className="mt-4 space-y-2" data-testid="panel-channel-insights">
            {bestChannel && (
              <div className="flex items-start gap-2 p-3 bg-green-50 border border-green-100 text-[12px] text-green-800">
                <Lightbulb size={14} className="text-green-600 mt-0.5 flex-shrink-0" />
                <span data-testid="text-insight-best-channel">
                  Beste kanal: <strong>{bestChannel.source}</strong> med {bestChannel.conversionRate}% konvertering og {bestChannel.cancellationRate}% kanselleringsrate (score: {bestChannel.qualityScore})
                </span>
              </div>
            )}
            {highBounce.map(ch => (
              <div key={ch.source} className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-100 text-[12px] text-amber-800">
                <AlertTriangle size={14} className="text-amber-600 mt-0.5 flex-shrink-0" />
                <span data-testid={`text-insight-bounce-${ch.source}`}>
                  Advarsel: <strong>{ch.source}</strong> har høy bounce rate ({ch.bounceRate}%) — vurder å forbedre landingssiden for denne kilden
                </span>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      {data.salesByCampaign.length > 0 && (
        <DashboardSection
          title="Kampanjeoversikt"
          icon={<Megaphone size={18} />}
          description="Ytelse per UTM-kampanje"
          badge={data.salesByCampaign.length}
          testId="section-campaign-overview"
        >
          <div className="overflow-x-auto" data-testid="table-campaign-overview">
            <table className="w-full">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  {([
                    ["campaign", "Kampanje"],
                    ["orders", "Ordrer"],
                    ["revenue", "Omsetning"],
                    ["conversionRate", "Konv.%"],
                    ["cancellationRate", "Kansellert%"],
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
                        <span className="text-red-500 ml-1">(+{camp.cancelledOrders} kansellert)</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-stone-800 font-medium">{formatCurrency(camp.revenue)}</td>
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

interface BulkActionResult {
  success: boolean;
  results: { orderId: string; success: boolean; error?: string }[];
  summary: { total: number; succeeded: number; failed: number };
}

export function OrdersTab({ initialSearch, period }: { initialSearch?: string; period?: PeriodSelection }) {
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchFilter, setSearchFilter] = useState(initialSearch || "");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const [localPeriod, setLocalPeriod] = useState<PeriodSelection | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [showBulkConfirm, setShowBulkConfirm] = useState<{ action: "approve" | "reject" | "retry"; count: number } | null>(null);
  const PAGE_SIZE = 20;
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const activePeriod = period || localPeriod;
  const days = activePeriod ? Math.max(1, differenceInDays(activePeriod.to, activePeriod.from) + 1) : 30;

  const handlePeriodChange = useCallback((sel: PeriodSelection) => {
    setLocalPeriod(sel);
    setCurrentPage(1);
  }, []);

  const toggleOrderSelection = useCallback((orderId: string) => {
    setSelectedOrderIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(orderId)) newSet.delete(orderId);
      else newSet.add(orderId);
      return newSet;
    });
  }, []);

  const bulkActionMutation = useMutation({
    mutationFn: async ({ orderIds, action }: { orderIds: string[]; action: "approve" | "reject" | "retry" }) => {
      return apiRequest<BulkActionResult>("/api/admin/orders/bulk-action", {
        method: "POST",
        body: JSON.stringify({ orderIds, action }),
      });
    },
    onSuccess: (data) => {
      const { summary } = data;
      const actionLabels: Record<string, string> = { approve: "godkjent", reject: "avvist", retry: "prøvd på nytt" };
      const actionLabel = actionLabels[showBulkConfirm?.action || "approve"] || "behandlet";
      let description = `${summary.succeeded} ${actionLabel}`;
      if (summary.failed > 0) description += `, ${summary.failed} feilet`;
      toast({ title: "Bulk-handling fullført", description });
      setSelectedOrderIds(new Set());
      setShowBulkConfirm(null);
      queryClient.invalidateQueries({ queryKey: ["orders-list"] });
      queryClient.invalidateQueries({ queryKey: ["order-stats"] });
    },
    onError: (error: any) => {
      toast({
        title: "Bulk-handling feilet",
        description: error?.message || "Noe gikk galt",
        variant: "destructive",
      });
      setShowBulkConfirm(null);
    },
  });

  const retryWooMutation = useMutation({
    mutationFn: async (orderId: string) => {
      return apiRequest(`/api/admin/orders/${orderId}/retry-woo`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      toast({ title: "WooCommerce-ordre opprettet på nytt" });
      queryClient.invalidateQueries({ queryKey: ["orders-list"] });
      queryClient.invalidateQueries({ queryKey: ["order-stats"] });
    },
    onError: (error: any) => {
      toast({
        title: "Kunne ikke prøve på nytt",
        description: error?.message || "Noe gikk galt",
        variant: "destructive",
      });
    },
  });

  const { data: orderStats, error } = useQuery<OrderStats>({
    queryKey: ["order-stats", days],
    queryFn: async () => {
      return apiRequest<OrderStats>(`/api/orders/stats?days=${days}`);
    },
  });

  const { data: orders = [] } = useQuery<Order[]>({
    queryKey: ["orders-list", days],
    queryFn: async () => {
      return apiRequest<Order[]>(`/api/orders?days=${days}`);
    },
  });

  const statusCounts: Record<string, number> = {};
  pipelineSteps.forEach((s) => (statusCounts[s.key] = 0));
  if (orderStats?.ordersByStatus) {
    orderStats.ordersByStatus.forEach((s) => {
      statusCounts[s.status] = s.count;
    });
  }

  const pendingOrFailedOrders = orders.filter(
    (o) => o.status === "pending" || o.status === "failed" || o.status === "woo_failed" || o.status === "woo_failed_permanent"
  );

  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  const strandedOrders = pendingOrFailedOrders.filter(
    (o) => new Date(o.createdAt) < fiveMinutesAgo
  );

  const filteredOrders = useMemo(() => {
    let result = orders;
    if (statusFilter !== "all") {
      result = result.filter(o => o.status === statusFilter);
    }
    if (searchFilter.trim()) {
      const q = searchFilter.toLowerCase();
      result = result.filter(o =>
        `${o.firstName} ${o.lastName}`.toLowerCase().includes(q) ||
        o.email?.toLowerCase().includes(q) ||
        o.phone?.toLowerCase().includes(q) ||
        o.wooOrderId?.toLowerCase().includes(q)
      );
    }
    return result;
  }, [orders, searchFilter, statusFilter]);

  const getOrderAge = (createdAt: string) => {
    const mins = Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000);
    if (mins < 60) return `${mins} min siden`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}t ${mins % 60}m siden`;
    return `${Math.floor(hours / 24)}d ${hours % 24}t siden`;
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-orders-tab">
      {error && <p className="text-sm text-red-500 text-center py-4">Kunne ikke laste data</p>}

      {pendingOrFailedOrders.length > 0 && (
        <div className="bg-white border border-stone-200 p-6 mb-8" data-testid="card-orders-followup">
          {strandedOrders.length > 0 && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200" data-testid="banner-stranded-orders">
              <p className="text-sm font-medium text-red-700 flex items-center gap-2">
                <AlertTriangle size={16} />
                {strandedOrders.length} bestilling(er) venter behandling i mer enn 5 minutter
              </p>
            </div>
          )}
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2 text-sm">
            <AlertTriangle size={18} className="text-red-500" />
            Ordre som trenger oppfølging
          </h3>
          <div className="space-y-2">
            {pendingOrFailedOrders.slice(0, 8).map((order, idx) => (
              <div
                key={order.id}
                className="flex items-center justify-between py-2 px-3 hover:bg-stone-50 cursor-pointer transition-colors"
                onClick={() => setSelectedOrder(order)}
                data-testid={`row-followup-order-${idx}`}
              >
                <div className="flex items-center gap-3">
                  <div>
                    <p className="text-sm font-medium text-stone-800">
                      {order.firstName} {order.lastName}
                    </p>
                    <p className="text-xs text-stone-500">
                      {formatDate(order.createdAt)}
                      {new Date(order.createdAt) < fiveMinutesAgo && (
                        <span className="ml-2 text-red-500 font-medium">({getOrderAge(order.createdAt)})</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {getStatusBadge(order.status)}
                  {(order.status === "woo_failed" || order.status === "woo_failed_permanent") && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-7 px-2"
                      disabled={retryWooMutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation();
                        retryWooMutation.mutate(order.id);
                      }}
                      data-testid={`button-retry-woo-${order.id}`}
                    >
                      {retryWooMutation.isPending ? (
                        <Loader2 size={12} className="animate-spin mr-1" />
                      ) : null}
                      Prøv igjen
                    </Button>
                  )}
                  <span className="text-sm font-medium text-stone-700">
                    {order.orderValue ? formatCurrency(order.orderValue) : "-"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="table-orders" data-orb-id="orb-table-orders">
        <div className="p-6 border-b border-stone-100 flex flex-col md:flex-row items-start md:items-center gap-3">
          <h3 className="font-medium text-[#1C1C1C] text-sm">Alle ordre</h3>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => window.open(`/api/admin/export/report-pdf?type=orders&period=${days}`, '_blank')}
            data-testid="button-export-orders-pdf"
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            Eksporter PDF
          </Button>
          <div className="relative ml-auto md:ml-0" data-testid="panel-status-filter">
            <button
              onClick={() => setStatusDropdownOpen(!statusDropdownOpen)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium border border-stone-200 bg-white hover:bg-stone-50 transition-colors"
              data-testid="button-status-filter"
            >
              <Filter size={12} className="text-stone-400" />
              {statusFilter === "all" ? "Alle statuser" : (statusConfig[statusFilter]?.label || statusFilter)}
              <ChevronDown size={12} className="text-stone-400" />
            </button>
            {statusDropdownOpen && (
              <div className="absolute top-full left-0 mt-1 bg-white border border-stone-200 shadow-lg z-20 min-w-[180px]" data-testid="dropdown-status-filter">
                <button
                  onClick={() => { setStatusFilter("all"); setStatusDropdownOpen(false); setCurrentPage(1); }}
                  className={`w-full text-left px-3 py-2 text-xs hover:bg-stone-50 transition-colors ${statusFilter === "all" ? "bg-stone-100 font-medium" : ""}`}
                  data-testid="option-status-all"
                >
                  Alle statuser
                </button>
                {Object.entries(statusConfig).map(([key, cfg]) => (
                  <button
                    key={key}
                    onClick={() => { setStatusFilter(key); setStatusDropdownOpen(false); setCurrentPage(1); }}
                    className={`w-full text-left px-3 py-2 text-xs hover:bg-stone-50 transition-colors flex items-center gap-2 ${statusFilter === key ? "bg-stone-100 font-medium" : ""}`}
                    data-testid={`option-status-${key}`}
                  >
                    <span className={`w-2 h-2 rounded-full ${cfg.bgColor}`} />
                    {cfg.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="relative flex-1 w-full md:max-w-xs ml-auto">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
            <Input
              placeholder="Søk på navn, e-post, telefon..."
              value={searchFilter}
              onChange={(e) => { setSearchFilter(e.target.value); setCurrentPage(1); }}
              className="pl-9 rounded-none border-stone-200"
              data-testid="input-search-orders"
            />
          </div>
        </div>

        {selectedOrderIds.size > 0 && (
          <div className="sticky top-0 z-10 bg-[#1C1C1C] text-white px-6 py-3 flex items-center gap-4 shadow-lg" data-testid="panel-bulk-actions">
            <span className="text-sm font-medium" data-testid="text-selected-count">
              {selectedOrderIds.size} valgt
            </span>
            <div className="flex gap-2 flex-1">
              {(() => {
                const selectedOrders = orders.filter(o => selectedOrderIds.has(o.id));
                const hasFraudHeld = selectedOrders.some(o => o.status === "fraud_held");
                const hasWooFailed = selectedOrders.some(o => o.status === "woo_failed" || o.status === "woo_failed_permanent");
                return (
                  <>
                    {hasFraudHeld && (
                      <Button
                        size="sm"
                        className="bg-green-600 hover:bg-green-700 text-white text-xs h-7"
                        disabled={bulkActionMutation.isPending}
                        onClick={() => {
                          const fraudHeldIds = selectedOrders.filter(o => o.status === "fraud_held").map(o => o.id);
                          setShowBulkConfirm({ action: "approve", count: fraudHeldIds.length });
                        }}
                        data-testid="button-bulk-approve"
                      >
                        <CheckCircle size={12} className="mr-1" />
                        Godkjenn valgte ({selectedOrders.filter(o => o.status === "fraud_held").length})
                      </Button>
                    )}
                    {hasFraudHeld && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-red-400 text-red-400 hover:bg-red-900/20 text-xs h-7"
                        disabled={bulkActionMutation.isPending}
                        onClick={() => {
                          const fraudHeldIds = selectedOrders.filter(o => o.status === "fraud_held").map(o => o.id);
                          setShowBulkConfirm({ action: "reject", count: fraudHeldIds.length });
                        }}
                        data-testid="button-bulk-reject"
                      >
                        <XCircle size={12} className="mr-1" />
                        Avvis valgte
                      </Button>
                    )}
                    {hasWooFailed && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-amber-400 text-amber-400 hover:bg-amber-900/20 text-xs h-7"
                        disabled={bulkActionMutation.isPending}
                        onClick={() => {
                          const wooFailedIds = selectedOrders.filter(o => o.status === "woo_failed" || o.status === "woo_failed_permanent").map(o => o.id);
                          setShowBulkConfirm({ action: "retry", count: wooFailedIds.length });
                        }}
                        data-testid="button-bulk-retry"
                      >
                        <Loader2 size={12} className="mr-1" />
                        Prøv WooCommerce på nytt ({selectedOrders.filter(o => o.status === "woo_failed" || o.status === "woo_failed_permanent").length})
                      </Button>
                    )}
                  </>
                );
              })()}
            </div>
            <button
              className="text-xs text-stone-400 hover:text-white transition-colors"
              onClick={() => setSelectedOrderIds(new Set())}
              data-testid="button-bulk-cancel"
            >
              Avbryt
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-stone-100 bg-stone-50">
                <th className="w-10 px-3 py-3">
                  <input
                    type="checkbox"
                    checked={filteredOrders.length > 0 && filteredOrders.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).every(o => selectedOrderIds.has(o.id))}
                    onChange={(e) => {
                      const pageOrders = filteredOrders.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
                      if (e.target.checked) {
                        setSelectedOrderIds(prev => {
                          const newSet = new Set(prev);
                          pageOrders.forEach(o => newSet.add(o.id));
                          return newSet;
                        });
                      } else {
                        setSelectedOrderIds(prev => {
                          const newSet = new Set(prev);
                          pageOrders.forEach(o => newSet.delete(o.id));
                          return newSet;
                        });
                      }
                    }}
                    className="border-stone-300"
                    data-testid="checkbox-select-all-orders"
                  />
                </th>
                <th className="text-left text-xs font-medium text-stone-500 px-6 py-3">Dato</th>
                <th className="text-left text-xs font-medium text-stone-500 px-6 py-3">Kunde</th>
                <th className="text-left text-xs font-medium text-stone-500 px-6 py-3">Kilde</th>
                <th className="text-left text-xs font-medium text-stone-500 px-6 py-3">Kampanje</th>
                <th className="text-left text-xs font-medium text-stone-500 px-6 py-3">Status</th>
                <th className="text-right text-xs font-medium text-stone-500 px-6 py-3">Verdi</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.length > 0 ? (
                filteredOrders.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((order, idx) => (
                  <tr
                    key={order.id}
                    className={`border-b border-stone-50 hover:bg-stone-50 cursor-pointer transition-colors ${selectedOrderIds.has(order.id) ? 'bg-stone-100' : ''}`}
                    onClick={() => setSelectedOrder(order)}
                    data-testid={`row-order-${idx}`}
                  >
                    <td className="w-10 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedOrderIds.has(order.id)}
                        onChange={() => toggleOrderSelection(order.id)}
                        className="border-stone-300"
                        data-testid={`checkbox-order-${order.id}`}
                      />
                    </td>
                    <td className="px-6 py-3 text-sm text-stone-600" data-testid={`text-order-date-${idx}`}>
                      {formatDate(order.createdAt)}
                    </td>
                    <td className="px-6 py-3 text-sm text-stone-800 font-medium" data-testid={`text-order-customer-${idx}`}>
                      {order.firstName} {order.lastName}
                    </td>
                    <td className="px-6 py-3 text-sm text-stone-600" data-testid={`text-order-source-${idx}`}>
                      {order.utmSource || "Direkte"}
                    </td>
                    <td className="px-6 py-3 text-sm text-stone-600" data-testid={`text-order-campaign-${idx}`}>
                      {order.utmCampaign || "-"}
                    </td>
                    <td className="px-6 py-3" data-testid={`text-order-status-${idx}`}>
                      <div className="flex items-center gap-2">
                        {getStatusBadge(order.status)}
                        {(order.status === "woo_failed" || order.status === "woo_failed_permanent") && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-6 px-2"
                            disabled={retryWooMutation.isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              retryWooMutation.mutate(order.id);
                            }}
                            data-testid={`button-retry-woo-table-${order.id}`}
                          >
                            {retryWooMutation.isPending ? (
                              <Loader2 size={10} className="animate-spin mr-1" />
                            ) : null}
                            Prøv igjen
                          </Button>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-3 text-sm text-stone-800 font-medium text-right" data-testid={`text-order-value-${idx}`}>
                      {order.orderValue ? formatCurrency(order.orderValue) : "-"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-stone-500 text-sm" data-testid="text-orders-empty">
                    Ingen ordre funnet i denne perioden
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-6 pb-6">
          <PaginationControls
            currentPage={currentPage}
            totalItems={filteredOrders.length}
            pageSize={PAGE_SIZE}
            onPageChange={setCurrentPage}
          />
        </div>
      </div>

      {showBulkConfirm && (
        <Dialog open={true} onOpenChange={() => setShowBulkConfirm(null)}>
          <DialogContent className="max-w-md" data-testid="dialog-bulk-confirm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2" data-testid="text-bulk-confirm-title">
                <AlertTriangle size={20} className="text-amber-500" />
                Bekreft handling
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <p className="text-sm text-stone-600" data-testid="text-bulk-confirm-message">
                {showBulkConfirm.action === "approve" && `Er du sikker på at du vil godkjenne ${showBulkConfirm.count} ordre(r)?`}
                {showBulkConfirm.action === "reject" && `Er du sikker på at du vil avvise ${showBulkConfirm.count} ordre(r)? Denne handlingen kan ikke angres.`}
                {showBulkConfirm.action === "retry" && `Er du sikker på at du vil prøve WooCommerce på nytt for ${showBulkConfirm.count} ordre(r)?`}
              </p>
              <div className="flex gap-2 justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowBulkConfirm(null)}
                  data-testid="button-bulk-confirm-cancel"
                >
                  Avbryt
                </Button>
                <Button
                  size="sm"
                  className={showBulkConfirm.action === "reject" ? "bg-red-600 hover:bg-red-700 text-white" : "bg-[#D4AF37] hover:bg-[#b8942e] text-white"}
                  disabled={bulkActionMutation.isPending}
                  onClick={() => {
                    const selectedOrders = orders.filter(o => selectedOrderIds.has(o.id));
                    let targetIds: string[];
                    if (showBulkConfirm.action === "approve" || showBulkConfirm.action === "reject") {
                      targetIds = selectedOrders.filter(o => o.status === "fraud_held").map(o => o.id);
                    } else {
                      targetIds = selectedOrders.filter(o => o.status === "woo_failed" || o.status === "woo_failed_permanent").map(o => o.id);
                    }
                    bulkActionMutation.mutate({ orderIds: targetIds, action: showBulkConfirm.action });
                  }}
                  data-testid="button-bulk-confirm-execute"
                >
                  {bulkActionMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin mr-1" />
                  ) : null}
                  {showBulkConfirm.action === "approve" ? "Godkjenn" : showBulkConfirm.action === "reject" ? "Avvis" : "Prøv igjen"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {selectedOrder && (
        <OrderDetailDialog
          order={selectedOrder}
          open={!!selectedOrder}
          onOpenChange={(open) => {
            if (!open) setSelectedOrder(null);
          }}
        />
      )}
    </motion.div>
  );
}
