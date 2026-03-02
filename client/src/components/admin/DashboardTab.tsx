import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import { format, subDays } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Sparkles,
  X,
  RefreshCw,
  ArrowUpRight,
  ArrowDownRight,
  Activity,
  ShoppingBag,
  BarChart3,
  Layers,
  Globe,
  MapPin,
  TrendingUp,
  Users,
  DollarSign,
  FileText,
  Zap,
  ExternalLink,
  Download,
  CalendarIcon,
  Settings2,
  Plus,
  Trash2,
  Heart,
  Target,
  CheckCircle2,
  AlertCircle,
  Clock,
  Search,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import {
  fmt,
  fmtCurrency,
  SectionSkeleton,
  KpiSkeleton,
  EmptyState,
  Sparkline,
  TrendsChart,
  FunnelVisual,
  SourceAttributionTable,
  DeviceDonut,
  JourneyFlow,
} from "./dashboard-charts";
import type {
  DailyTrend,
  FunnelStats,
  SourceAttribution,
  PagePerformance,
  PurchaseJourneys,
} from "./dashboard-charts";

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
  pendingOrders: number;
  cancelledOrders: number;
  failedOrders: number;
  totalRevenue: number;
  pendingRevenue: number;
  averageOrderValue: number;
  ordersBySource: { source: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; count: number }[];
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

interface ComparisonStats {
  current: {
    revenue: number;
    orders: number;
    visitors: number;
    pageViews: number;
    conversionRate: number;
    avgOrderValue: number;
  };
  previous: {
    revenue: number;
    orders: number;
    visitors: number;
    pageViews: number;
    conversionRate: number;
    avgOrderValue: number;
  };
}

interface SystemHealth {
  wooSync: { status: string; lastSync: string | null; ordersPast24h: number };
  contentEngine: { status: string; lastArticle: { title: string; publishedAt: string } | null };
  rankTracking: { status: string; lastCheck: string | null };
  scheduler: { status: string };
}

interface SystemEvent {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  severity: string;
  createdAt: string;
}

interface DashboardGoal {
  id: string;
  name: string;
  metric: string;
  targetValue: number;
  currentValue: number;
  period: string;
  active: boolean;
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function ChangeIndicator({ current, previous, invert = false }: { current: number; previous: number; invert?: boolean }) {
  const change = pctChange(current, previous);
  if (change === null) return null;
  const positive = invert ? change < 0 : change > 0;
  const neutral = change === 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-medium ${
      neutral ? "text-stone-500" : positive ? "text-emerald-600" : "text-red-500"
    }`} data-testid="indicator-change">
      {!neutral && (change > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />)}
      {change > 0 ? "+" : ""}{change}%
    </span>
  );
}

function StatusDot({ status }: { status: string }) {
  const color = status === "ok" ? "bg-emerald-500" : status === "warning" ? "bg-amber-500" : "bg-stone-300";
  return <span className={`w-2 h-2 ${color} ${status === "ok" ? "animate-pulse" : ""}`} />;
}

interface DashboardTabProps {
  onNavigate?: (tab: string) => void;
}

export function DashboardTab({ onNavigate }: DashboardTabProps) {
  const [days, setDays] = useState(7);
  const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date }>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [convSettingsOpen, setConvSettingsOpen] = useState(false);
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [newGoal, setNewGoal] = useState({ name: "", metric: "revenue", targetValue: "" });
  const queryClient = useQueryClient();

  const { data: convSettings } = useQuery<{ key: string; value: string[] | null }>({
    queryKey: ["dashboard-settings", "conversion_events"],
    queryFn: () => apiRequest<{ key: string; value: string[] | null }>("/api/admin/settings/conversion_events"),
  });

  const convSteps = convSettings?.value ?? ["checkout_start", "checkout_complete"];

  const updateConvSettings = useMutation({
    mutationFn: (steps: string[]) => apiRequest("/api/admin/settings/conversion_events", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: steps }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-settings"] });
      queryClient.invalidateQueries({ queryKey: ["source-attribution"] });
    },
  });

  const queryParams = useMemo(() => {
    if (dateRange.from && dateRange.to) {
      return `from=${format(dateRange.from, "yyyy-MM-dd")}&to=${format(dateRange.to, "yyyy-MM-dd")}`;
    }
    return `days=${days}`;
  }, [days, dateRange]);

  const periodLabel = useMemo(() => {
    if (dateRange.from && dateRange.to) {
      return `${format(dateRange.from, "d. MMM", { locale: nb })} – ${format(dateRange.to, "d. MMM yyyy", { locale: nb })}`;
    }
    return `Siste ${days} dager`;
  }, [days, dateRange]);

  const handlePreset = (d: number) => {
    setDays(d);
    setDateRange({});
  };

  const handleDateSelect = (range: { from?: Date; to?: Date } | undefined) => {
    if (range?.from && range?.to) {
      setDateRange(range);
      setCalendarOpen(false);
    } else if (range?.from) {
      setDateRange({ from: range.from });
    }
  };

  const { data: overview, isLoading, error } = useQuery<AnalyticsOverview>({
    queryKey: ["dashboard-overview", queryParams],
    queryFn: () => apiRequest<AnalyticsOverview>(`/api/analytics/overview?${queryParams}`),
  });

  const { data: orderStats } = useQuery<OrderStats>({
    queryKey: ["dashboard-orders", queryParams],
    queryFn: () => apiRequest<OrderStats>(`/api/orders/stats?${queryParams}`),
  });

  const { data: comparison } = useQuery<ComparisonStats>({
    queryKey: ["dashboard-comparison", queryParams],
    queryFn: () => apiRequest<ComparisonStats>(`/api/analytics/comparison?${queryParams}`),
  });

  const { data: dailyTrends } = useQuery<DailyTrend[]>({
    queryKey: ["daily-trends", queryParams],
    queryFn: () => apiRequest<DailyTrend[]>(`/api/analytics/daily-trends?${queryParams}`),
  });

  const { data: funnelStats } = useQuery<FunnelStats>({
    queryKey: ["dashboard-funnel", queryParams],
    queryFn: () => apiRequest<FunnelStats>(`/api/analytics/funnel?${queryParams}`),
  });

  const { data: sourceAttribution } = useQuery<SourceAttribution>({
    queryKey: ["source-attribution", queryParams],
    queryFn: () => apiRequest<SourceAttribution>(`/api/analytics/source-attribution?${queryParams}`),
  });

  const { data: pagePerformance } = useQuery<PagePerformance>({
    queryKey: ["page-performance", queryParams],
    queryFn: () => apiRequest<PagePerformance>(`/api/analytics/page-performance?${queryParams}`),
  });

  const { data: purchaseJourneys } = useQuery<PurchaseJourneys>({
    queryKey: ["purchase-journeys", queryParams],
    queryFn: () => apiRequest<PurchaseJourneys>(`/api/analytics/purchase-journeys?${queryParams}`),
  });

  const { data: articles } = useQuery<ArticleSummary[]>({
    queryKey: ["articles"],
    queryFn: () => apiRequest<ArticleSummary[]>("/api/articles"),
  });

  const { data: systemHealth } = useQuery<SystemHealth>({
    queryKey: ["system-health"],
    queryFn: async () => {
      try {
        return await apiRequest<SystemHealth>("/api/admin/system-health");
      } catch {
        return {
          wooSync: { status: "inactive", lastSync: null, ordersPast24h: 0 },
          contentEngine: { status: "inactive", lastArticle: null },
          rankTracking: { status: "inactive", lastCheck: null },
          scheduler: { status: "ok" },
        };
      }
    },
    refetchInterval: 60000,
  });

  const { data: systemEvents = [] } = useQuery<SystemEvent[]>({
    queryKey: ["system-events"],
    queryFn: async () => {
      try {
        return await apiRequest<SystemEvent[]>("/api/admin/system-events?limit=5");
      } catch {
        return [];
      }
    },
    refetchInterval: 30000,
  });

  const { data: goals = [] } = useQuery<DashboardGoal[]>({
    queryKey: ["dashboard-goals"],
    queryFn: async () => {
      try {
        return await apiRequest<DashboardGoal[]>("/api/admin/dashboard-goals");
      } catch {
        return [];
      }
    },
  });

  const createGoalMutation = useMutation({
    mutationFn: (data: { name: string; metric: string; targetValue: string }) =>
      apiRequest("/api/admin/dashboard-goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-goals"] });
      setGoalDialogOpen(false);
      setNewGoal({ name: "", metric: "revenue", targetValue: "" });
    },
  });

  const deleteGoalMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/dashboard-goals/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-goals"] });
    },
  });

  const { data: recommendations = [] } = useQuery<AiRecommendation[]>({
    queryKey: ["ai-recommendations", "dashboard"],
    queryFn: () => apiRequest<AiRecommendation[]>("/api/ai-recommendations?section=dashboard"),
  });

  const generateRecsMutation = useMutation({
    mutationFn: () => apiRequest("/api/ai/generate-recommendations", {
      method: "POST",
      body: JSON.stringify({ section: "dashboard" }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] });
    },
  });

  const dismissRecMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/ai-recommendations/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-recommendations"] });
    },
  });

  const pvTrend = dailyTrends?.map((d) => d.pageViews) || [];
  const convTrend = dailyTrends?.map((d) => d.conversions) || [];
  const sessionTrend = dailyTrends?.map((d) => d.sessions) || [];

  const publishedCount = articles?.filter((a) => a.status === "published").length || 0;

  const organicSessions = useMemo(() => {
    if (!sourceAttribution?.sources) return 0;
    return sourceAttribution.sources
      .filter(s => !s.medium || s.medium === "organic" || s.medium === "(none)")
      .reduce((sum, s) => sum + s.sessions, 0);
  }, [sourceAttribution]);

  const nav = (tab: string) => onNavigate?.(tab);

  const goalCurrentValues = useMemo(() => {
    const map: Record<string, number> = {};
    if (orderStats) {
      map.revenue = orderStats.totalRevenue;
      map.orders = orderStats.totalOrders;
    }
    if (overview) {
      map.visitors = overview.uniqueVisitors;
      map.conversions = overview.totalConversions;
      map.conversion_rate = overview.conversionRate;
    }
    if (articles) {
      map.articles = articles.filter(a => a.status === "published").length;
    }
    return map;
  }, [orderStats, overview, articles]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-7 w-32 bg-stone-200 animate-pulse" />
          <div className="h-8 w-36 bg-stone-200 animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-6">
          {[1, 2, 3, 4, 5].map((i) => <KpiSkeleton key={i} />)}
        </div>
        <SectionSkeleton />
        <SectionSkeleton />
      </div>
    );
  }

  if (error) {
    return <p className="text-sm text-red-500 text-center py-4">Kunne ikke laste data</p>;
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0">
      <div className="flex items-center justify-between pb-6" data-testid="panel-period-selector">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Kontrollsenter</h2>
          <p className="text-xs text-stone-500 mt-0.5">{periodLabel}</p>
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
                window.open(`/api/admin/export/orders-csv?${queryParams}`, '_blank');
              }}>
                Ordrer (CSV)
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-analytics" onClick={() => {
                window.open(`/api/admin/export/analytics-csv?${queryParams}`, '_blank');
              }}>
                Analyse (CSV)
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-report" onClick={() => {
                window.open(`/api/admin/export/dashboard-pdf?${queryParams}`, '_blank');
              }}>
                Rapport (HTML/PDF)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={`text-xs ${dateRange.from ? "text-stone-900" : "text-stone-500"}`} data-testid="button-date-picker">
                <CalendarIcon className="w-3.5 h-3.5 mr-1.5" />
                {dateRange.from && dateRange.to
                  ? `${format(dateRange.from, "d. MMM", { locale: nb })} – ${format(dateRange.to, "d. MMM", { locale: nb })}`
                  : "Velg periode"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar
                mode="range"
                selected={dateRange.from ? { from: dateRange.from, to: dateRange.to } : undefined}
                onSelect={handleDateSelect}
                numberOfMonths={2}
                disabled={{ after: new Date() }}
              />
            </PopoverContent>
          </Popover>
          <div className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60">
            {[
              { value: 7, label: "7d" },
              { value: 30, label: "30d" },
              { value: 90, label: "90d" },
            ].map((opt) => (
              <button
                key={opt.value}
                onClick={() => handlePreset(opt.value)}
                className={`px-3.5 py-1.5 text-xs font-medium transition-all ${
                  !dateRange.from && days === opt.value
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

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-stone-200 border-y border-stone-200" data-testid="panel-kpi-cards">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="bg-white p-5" data-testid="card-kpi-revenue">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 bg-amber-50 flex items-center justify-center">
                <DollarSign size={15} className="text-[#D4AF37]" />
              </div>
              <InfoTooltip text="Total omsetning fra fullførte ordrer i valgt periode." />
            </div>
            <Sparkline data={convTrend} color="#D4AF37" height={28} width={64} />
          </div>
          <div className="flex items-center gap-2">
            <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-revenue">
              {fmtCurrency(orderStats?.totalRevenue || 0)} <span className="text-sm font-medium text-stone-500">kr</span>
            </p>
            {comparison && <ChangeIndicator current={comparison.current.revenue} previous={comparison.previous.revenue} />}
          </div>
          <p className="text-[11px] text-stone-500 mt-2">
            {orderStats?.completedOrders || 0} ordre &middot; snitt {formatCurrency(orderStats?.averageOrderValue || 0)}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-white p-5" data-testid="card-kpi-organic">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 bg-emerald-50 flex items-center justify-center">
                <Search size={15} className="text-emerald-600" />
              </div>
              <InfoTooltip text="Organiske besøkende fra søkemotorer — innholdssystemets viktigste vekstmåler." />
            </div>
            <Sparkline data={sessionTrend} color="#16a34a" height={28} width={64} />
          </div>
          <div className="flex items-center gap-2">
            <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-organic">
              {fmt(organicSessions)}
            </p>
            {comparison && <ChangeIndicator current={comparison.current.visitors} previous={comparison.previous.visitors} />}
          </div>
          <p className="text-[11px] text-stone-500 mt-2">
            {fmt(overview?.uniqueVisitors || 0)} totalt besøkende
            {pagePerformance?.siteMetrics && (
              <> &middot; {pagePerformance.siteMetrics.avgPagesPerSession} sider/sesjon</>
            )}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="bg-white p-5" data-testid="card-kpi-conversions">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 bg-blue-50 flex items-center justify-center">
                <TrendingUp size={15} className="text-blue-600" />
              </div>
              <InfoTooltip text="Andel besøkende som fullfører et kjøp. (konverteringer / unike besøkende) × 100." />
            </div>
            <Sparkline data={convTrend} color="#2563eb" height={28} width={64} />
          </div>
          <div className="flex items-center gap-2">
            <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-conversions">
              {overview?.conversionRate || 0}<span className="text-sm font-medium text-stone-500">%</span>
            </p>
            {comparison && <ChangeIndicator current={comparison.current.conversionRate} previous={comparison.previous.conversionRate} />}
          </div>
          <p className="text-[11px] text-stone-500 mt-2">
            {fmt(overview?.totalConversions || 0)} konverteringer
            {pagePerformance?.siteMetrics && (
              <> &middot; {pagePerformance.siteMetrics.bounceRate}% bounce</>
            )}
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-white p-5" data-testid="card-kpi-ltv">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 bg-purple-50 flex items-center justify-center">
                <Heart size={15} className="text-purple-600" />
              </div>
              <InfoTooltip text="Livstidsverdi (LTV) og kundeanskaffelseskostnad (CAC). LTV:CAC ratio > 3 er sunt." />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-ltv">
              {fmtCurrency((orderStats?.averageOrderValue || 0) * 4)} <span className="text-sm font-medium text-stone-500">kr</span>
            </p>
          </div>
          <p className="text-[11px] text-stone-500 mt-2">
            LTV &middot; AOV × snitt 4 mnd
          </p>
          <p className="text-[11px] text-purple-600 mt-0.5 font-medium" data-testid="text-kpi-ltv-ratio">
            LTV:CAC estimat
          </p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="bg-white p-5" data-testid="card-kpi-subscriptions">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <div className="w-8 h-8 bg-amber-50 flex items-center justify-center">
                <Repeat size={15} className="text-[#D4AF37]" />
              </div>
              <InfoTooltip text="Abonnement og gjenkjøp. MRR = månedlig gjentakende inntekt." />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <p className="text-2xl font-bold text-stone-900 tabular-nums leading-none" data-testid="text-kpi-mrr">
              {fmt(orderStats?.completedOrders || 0)}
            </p>
          </div>
          <p className="text-[11px] text-stone-500 mt-2">
            {publishedCount} artikler live
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">
            {orderStats?.pendingOrders || 0} venter
          </p>
        </motion.div>
      </div>

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.27 }}
        className="pt-4 pb-4 border-b border-stone-200" data-testid="panel-system-health">
        <div className="flex items-center gap-6 text-[11px]">
          <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">System</span>
          <span className="flex items-center gap-1.5" data-testid="status-woo">
            <StatusDot status={systemHealth?.wooSync.status || "inactive"} />
            <span className="text-stone-600">WooCommerce</span>
            {systemHealth?.wooSync.ordersPast24h ? (
              <span className="text-stone-400">({systemHealth.wooSync.ordersPast24h} ordre/24t)</span>
            ) : null}
          </span>
          <span className="flex items-center gap-1.5" data-testid="status-content">
            <StatusDot status={systemHealth?.contentEngine.status || "inactive"} />
            <span className="text-stone-600">Innhold</span>
            {systemHealth?.contentEngine.lastArticle && (
              <span className="text-stone-400 truncate max-w-[120px]">
                ({systemHealth.contentEngine.lastArticle.title})
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5" data-testid="status-rank">
            <StatusDot status={systemHealth?.rankTracking.status || "inactive"} />
            <span className="text-stone-600">Rangering</span>
            {systemHealth?.rankTracking.lastCheck && (
              <span className="text-stone-400">
                ({new Date(systemHealth.rankTracking.lastCheck).toLocaleDateString("nb-NO")})
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5" data-testid="status-scheduler">
            <StatusDot status={systemHealth?.scheduler.status || "ok"} />
            <span className="text-stone-600">Scheduler</span>
          </span>
        </div>
      </motion.div>

      {systemEvents.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
          className="pt-4 pb-5 border-b border-stone-200" data-testid="panel-event-stream">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Siste hendelser</span>
          </div>
          <div className="space-y-1">
            {systemEvents.slice(0, 5).map((event) => (
              <div key={event.id} className="flex items-center gap-2 text-[11px] py-1" data-testid={`event-${event.id}`}>
                <span className={`w-1.5 h-1.5 flex-shrink-0 ${
                  event.severity === "error" ? "bg-red-500" : event.severity === "warning" ? "bg-amber-500" : "bg-stone-300"
                }`} />
                <span className="text-stone-600 flex-1 truncate">{event.title}</span>
                {event.detail && <span className="text-stone-400 truncate max-w-[160px]">{event.detail}</span>}
                <span className="text-stone-400 flex-shrink-0 tabular-nums">
                  {new Date(event.createdAt).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.27 }} className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-order-status-breakdown">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-stone-900">Ordrestatus</h3>
          {onNavigate && (
            <button onClick={() => nav("orders")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders">
              Se alle <ExternalLink size={10} />
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-emerald-50 border border-emerald-100 p-4" data-testid="card-status-godkjent">
            <div className="flex items-center gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-xs font-semibold text-emerald-800">Godkjent</span>
              <InfoTooltip text="Ordren er godkjent ved import" id="status-godkjent" />
            </div>
            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-godkjent-count">
              {orderStats?.completedOrders || 0}
            </p>
            <p className="text-[11px] text-stone-500 mt-1" data-testid="text-status-godkjent-revenue">
              {formatCurrency(orderStats?.totalRevenue || 0)}
            </p>
          </div>

          <div className="bg-amber-50 border border-amber-100 p-4" data-testid="card-status-venter">
            <div className="flex items-center gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span className="text-xs font-semibold text-amber-800">Venter</span>
              <InfoTooltip text="Ordren er mottatt og venter på behandling" id="status-venter" />
            </div>
            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-venter-count">
              {orderStats?.pendingOrders || 0}
            </p>
            <p className="text-[11px] text-stone-500 mt-1" data-testid="text-status-venter-revenue">
              {formatCurrency(orderStats?.pendingRevenue || 0)}
            </p>
          </div>

          <div className="bg-red-50 border border-red-100 p-4" data-testid="card-status-avvist">
            <div className="flex items-center gap-1.5 mb-2">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              <span className="text-xs font-semibold text-red-800">Avvist</span>
              <InfoTooltip text="Ordren ble avvist ved import" id="status-avvist" />
            </div>
            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-avvist-count">
              {orderStats?.cancelledOrders || 0}
            </p>
            <p className="text-[11px] text-stone-500 mt-1">
              {orderStats?.failedOrders || 0} feilet
            </p>
          </div>
        </div>
      </motion.div>

      {goals.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.32 }}
          className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-goals">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-900">Mål & progresjon</h3>
            <Button variant="ghost" size="sm" onClick={() => setGoalDialogOpen(true)} className="h-7 text-xs text-stone-500" data-testid="button-add-goal">
              <Plus size={12} className="mr-1" /> Nytt mål
            </Button>
          </div>
          <div className="space-y-3">
            {goals.map((goal) => {
              const currentVal = goalCurrentValues[goal.metric] ?? goal.currentValue ?? 0;
              const progress = goal.targetValue > 0 ? Math.min((currentVal / goal.targetValue) * 100, 100) : 0;
              return (
                <div key={goal.id} className="group" data-testid={`goal-${goal.id}`}>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <Target size={12} className="text-stone-400" />
                      <span className="text-[13px] font-medium text-stone-700">{goal.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-stone-500 tabular-nums">
                        {goal.metric === "revenue" ? formatCurrency(currentVal) : fmt(currentVal)} / {goal.metric === "revenue" ? formatCurrency(goal.targetValue) : fmt(goal.targetValue)}
                      </span>
                      <button onClick={() => deleteGoalMutation.mutate(goal.id)} className="opacity-0 group-hover:opacity-100 text-stone-400 hover:text-red-500 transition-all" data-testid={`button-delete-goal-${goal.id}`}>
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-stone-100 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${progress >= 100 ? "bg-emerald-500" : progress >= 50 ? "bg-[#D4AF37]" : "bg-stone-300"}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-stone-400 mt-1">
                    {progress >= 100 ? "Mål nådd!" : `${Math.round(progress)}% av målet`}
                  </p>
                </div>
              );
            })}
          </div>
        </motion.div>
      )}

      {goals.length === 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.32 }}
          className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-goals-empty">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
                <Target size={14} className="text-stone-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-stone-700">Sett mål</p>
                <p className="text-[11px] text-stone-500">Definer omsetnings- og vekstmål for å spore progresjon</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => setGoalDialogOpen(true)} className="text-xs border-stone-200 text-stone-600 h-8" data-testid="button-add-goal-first">
              <Plus size={12} className="mr-1" />
              Opprett mål
            </Button>
          </div>
        </motion.div>
      )}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="pt-8 pb-6 border-b border-stone-200">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">Trafikkilder</h3>
            <p className="text-[11px] text-stone-500 mt-0.5">Kilde &rarr; sesjoner &rarr; konverteringer &rarr; omsetning</p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConvSettingsOpen(true)}
              className="h-7 w-7 p-0 text-stone-500 hover:text-stone-600"
              data-testid="button-conv-settings"
            >
              <Settings2 size={14} />
            </Button>
            {sourceAttribution && <DeviceDonut data={sourceAttribution} />}
          </div>
        </div>
        {sourceAttribution ? <SourceAttributionTable data={sourceAttribution} /> : (
          <EmptyState icon={Globe} title="Ingen kildedata" description="Trafikkilder vises her når besøkende ankommer" />
        )}
      </motion.div>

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

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="pt-8 pb-6 border-b border-stone-200">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-sm font-semibold text-stone-900">Kjøpsbaner & kundejourney</h3>
          {onNavigate && (
            <button onClick={() => nav("orders")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders-journey">
              Se ordre <ExternalLink size={10} />
            </button>
          )}
        </div>
        {purchaseJourneys ? <JourneyFlow journeys={purchaseJourneys} /> : (
          <EmptyState icon={MapPin} title="Ingen kjøpsbaner" description="Vises etter fullførte kjøp" />
        )}
      </motion.div>

      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }} className="lg:col-span-3" data-testid="section-quick-actions">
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
                    <p className="text-[11px] text-stone-500">{action.desc}</p>
                  </div>
                  <ArrowUpRight size={12} className="text-stone-500 group-hover:text-stone-500 transition-colors flex-shrink-0" />
                </button>
              );
            })}
          </div>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="lg:col-span-2" data-testid="card-content-summary">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-900">Innholdsstatus</h3>
            {onNavigate && (
              <button onClick={() => nav("articles")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-articles">
                Alle artikler <ExternalLink size={10} />
              </button>
            )}
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between py-2 border-b border-stone-100">
              <span className="text-[13px] text-stone-600 flex items-center gap-2">
                <span className="w-2 h-2 bg-emerald-500 animate-pulse" />
                Publisert
              </span>
              <span className="text-[13px] font-bold text-stone-900 tabular-nums">{publishedCount}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-stone-100">
              <span className="text-[13px] text-stone-600 flex items-center gap-2">
                <span className="w-2 h-2 bg-stone-300" />
                Utkast
              </span>
              <span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.filter(a => a.status === "draft").length || 0}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-stone-100">
              <span className="text-[13px] text-stone-600 flex items-center gap-2">
                <span className="w-2 h-2 bg-amber-500" />
                Planlagt
              </span>
              <span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.filter(a => a.scheduledAt && new Date(a.scheduledAt) > new Date()).length || 0}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[13px] text-stone-600">Totalt</span>
              <span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.length || 0}</span>
            </div>
          </div>
        </motion.div>
      </div>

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
              className="text-xs text-stone-500 hover:text-stone-700 h-7"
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
                  <div className="flex items-center gap-2 mb-0.5">
                    <p className="text-[13px] text-stone-700 font-medium">{rec.title}</p>
                    <span className={`text-[9px] font-medium px-1.5 py-0.5 ${
                      rec.priority === "high" ? "bg-red-50 text-red-600 border border-red-100" : rec.priority === "medium" ? "bg-amber-50 text-amber-600 border border-amber-100" : "bg-stone-50 text-stone-500 border border-stone-200"
                    }`}>
                      {rec.priority === "high" ? "Kritisk" : rec.priority === "medium" ? "Viktig" : "Forbedring"}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500 line-clamp-2">{rec.description}</p>
                </div>
                <button
                  onClick={() => dismissRecMutation.mutate(rec.id)}
                  className="text-stone-500 hover:text-stone-600 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1"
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
                <p className="text-[11px] text-stone-500">Få intelligente forslag for å forbedre ytelsen</p>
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

      <Dialog open={convSettingsOpen} onOpenChange={setConvSettingsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Konverteringsdefinisjoner</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              Velg hvilke trinn i trakten som teller som konverteringer i kildetabellen.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-3">
            {convSteps.map((step, idx) => (
              <div key={step} className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded px-3 py-2">
                <span className="text-sm text-stone-700 capitalize">{step.replace(/_/g, " ")}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0 text-stone-500 hover:text-red-500"
                  onClick={() => {
                    const updated = convSteps.filter((_, i) => i !== idx);
                    updateConvSettings.mutate(updated);
                  }}
                  data-testid={`button-remove-step-${idx}`}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))}
            <div className="flex gap-2 pt-2">
              <Input
                value={newStep}
                onChange={(e) => setNewStep(e.target.value)}
                placeholder="f.eks. checkout_start"
                className="text-sm h-8"
                data-testid="input-new-conv-step"
              />
              <Button
                size="sm"
                className="h-8 px-3"
                disabled={!newStep.trim() || convSteps.includes(newStep.trim())}
                onClick={() => {
                  updateConvSettings.mutate([...convSteps, newStep.trim()]);
                  setNewStep("");
                }}
                data-testid="button-add-conv-step"
              >
                <Plus size={12} className="mr-1" />
                Legg til
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setConvSettingsOpen(false)} data-testid="button-close-conv-settings">
              Lukk
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={goalDialogOpen} onOpenChange={setGoalDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Nytt mål</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              Definer et mål for å spore progresjon.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-3">
            <div>
              <label className="text-xs font-medium text-stone-600">Navn</label>
              <Input
                value={newGoal.name}
                onChange={(e) => setNewGoal(prev => ({ ...prev, name: e.target.value }))}
                placeholder="f.eks. Omsetning mars"
                className="text-sm h-8 mt-1"
                data-testid="input-goal-name"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Måling</label>
              <select
                value={newGoal.metric}
                onChange={(e) => setNewGoal(prev => ({ ...prev, metric: e.target.value }))}
                className="w-full h-8 text-sm border border-stone-200 px-2 mt-1 bg-white"
                data-testid="select-goal-metric"
              >
                <option value="revenue">Omsetning (kr)</option>
                <option value="orders">Antall ordrer</option>
                <option value="visitors">Besøkende</option>
                <option value="conversions">Konverteringer</option>
                <option value="articles">Publiserte artikler</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Målverdi</label>
              <Input
                type="number"
                value={newGoal.targetValue}
                onChange={(e) => setNewGoal(prev => ({ ...prev, targetValue: e.target.value }))}
                placeholder="f.eks. 50000"
                className="text-sm h-8 mt-1"
                data-testid="input-goal-target"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setGoalDialogOpen(false)}>
              Avbryt
            </Button>
            <Button
              size="sm"
              onClick={() => createGoalMutation.mutate(newGoal)}
              disabled={!newGoal.name || !newGoal.targetValue || createGoalMutation.isPending}
              className="bg-[#D4AF37] hover:bg-[#B4941F]"
              data-testid="button-create-goal"
            >
              {createGoalMutation.isPending ? "Oppretter..." : "Opprett"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
