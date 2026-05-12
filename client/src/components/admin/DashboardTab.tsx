import { useState, useMemo, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient, useIsFetching } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import { dashboardQueryOptions, DASHBOARD_STALE_TIME } from "@/lib/queryClient";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Sparkles,
  ArrowUpRight,
  Activity,
  ShoppingBag,
  BarChart3,
  Layers,
  Globe,
  MapPin,
  TrendingUp,
  DollarSign,
  ExternalLink,
  Download,
  CalendarIcon,
  Settings2,
  AlertCircle,
  Eye,
  Search,
  Repeat,
  RotateCcw,
  RefreshCw,
} from "lucide-react";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { InfoTooltip } from "@/components/ui/info-tooltip";
import {
  SectionSkeleton,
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
import { KPICard, KPIGrid, KPISkeleton } from "./shared/KPICard";
import { StatusDot } from "./shared/StatusBadge";
import { fmt } from "./shared/formatters";
import { formatKrCompact } from "@/lib/admin-utils";
import { useArticleSummary } from "@/contexts/AdminDataContext";
import type { AnalyticsOverview, OrderStats, ComparisonStats, SystemHealth, SystemEvent, DashboardGoal, AiGoalSuggestion, AiGoalAnalysis, AiStrategyPlan, AiRecommendation, WidgetId, DashboardLayout, DashboardTabProps } from "./DashboardTab-types";
import { WIDGET_LABELS, DEFAULT_LAYOUT } from "./DashboardTab-types";
import { arrayMove, useDashboardLayout, DraggableWidget, LiveIndicator } from "./DashboardTab-widgets";
import { ActionItemsPanel } from "./DashboardTab-actions";
import { ConvSettingsDialog, GoalDialog, StrategyDialog } from "./DashboardTab-dialogs";
import { GoalsSection, AiRecommendationsSection } from "./DashboardTab-sections";
import { AutopilotDashboardWidget } from "./AutopilotDashboardWidget";

export function DashboardTab({ onNavigate, onReviewArticle }: DashboardTabProps) {
  const { t } = useTranslation();
  const [days, setDays] = useState(7);
  const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date }>({});
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [convSettingsOpen, setConvSettingsOpen] = useState(false);
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const [goalDialogMode, setGoalDialogMode] = useState<"choose" | "manual" | "ai">("choose");
  const [expandedGoalId, setExpandedGoalId] = useState<string | null>(null);
  const [strategyPlan, setStrategyPlan] = useState<AiStrategyPlan | null>(null);
  const [strategyOpen, setStrategyOpen] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [newGoal, setNewGoal] = useState({ name: "", metric: "revenue", targetValue: "", deadline: "", description: "", category: "revenue" });
  const [layoutEditMode, setLayoutEditMode] = useState(false);
  const [highlightedWidget, setHighlightedWidget] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { isConnected, lastEvent } = useWebSocket();
  const { layout, saveLayout } = useDashboardLayout();

  const [draggedWidgetId, setDraggedWidgetId] = useState<string | null>(null);

  useEffect(() => {
    if (lastEvent) {
      const eventWidgetMap: Record<string, WidgetId> = {
        "order:new": "order-status",
        "order:status_changed": "order-status",
        "fraud:alert": "action-items",
        "visitor:new": "kpi",
        "system:event": "system-health",
      };
      const widgetId = eventWidgetMap[lastEvent.type];
      if (widgetId) {
        setHighlightedWidget(widgetId);
        const timer = setTimeout(() => setHighlightedWidget(null), 2000);
        return () => clearTimeout(timer);
      }
    }
  }, [lastEvent]);

  const handleWidgetDragStart = useCallback((id: string) => { setDraggedWidgetId(id); }, []);
  const handleWidgetDragOver = useCallback((e: React.DragEvent, _id: string) => { e.preventDefault(); }, []);
  const handleWidgetDrop = useCallback((targetId: string) => {
    if (!draggedWidgetId || draggedWidgetId === targetId) {
      setDraggedWidgetId(null);
      return;
    }
    const oldIndex = layout.order.indexOf(draggedWidgetId as WidgetId);
    const newIndex = layout.order.indexOf(targetId as WidgetId);
    if (oldIndex === -1 || newIndex === -1) {
      setDraggedWidgetId(null);
      return;
    }
    const newOrder = arrayMove(layout.order, oldIndex, newIndex);
    saveLayout.mutate({ ...layout, order: newOrder });
    setDraggedWidgetId(null);
  }, [draggedWidgetId, layout, saveLayout]);

  const toggleWidgetVisibility = useCallback((widgetId: WidgetId) => {
    const newHidden = layout.hidden.includes(widgetId)
      ? layout.hidden.filter((id) => id !== widgetId)
      : [...layout.hidden, widgetId];
    saveLayout.mutate({ ...layout, hidden: newHidden });
  }, [layout, saveLayout]);

  const resetLayout = useCallback(() => {
    saveLayout.mutate({ ...DEFAULT_LAYOUT });
    setLayoutEditMode(false);
  }, [saveLayout]);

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
    return t("controlCenter.lastDays", "Siste {{count}} dager", { count: days });
  }, [days, dateRange]);

  const handlePreset = (d: number) => { setDays(d); setDateRange({}); };
  const handleDateSelect = (range: { from?: Date; to?: Date } | undefined) => {
    if (range?.from && range?.to) {
      setDateRange(range);
      setCalendarOpen(false);
    } else if (range?.from) {
      setDateRange({ from: range.from });
    }
  };

  const overviewQuery = useQuery<AnalyticsOverview>({
    queryKey: ["dashboard-overview", queryParams],
    queryFn: () => apiRequest<AnalyticsOverview>(`/api/analytics/overview?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: overview, isLoading, error } = overviewQuery;

  const orderStatsQuery = useQuery<OrderStats>({
    queryKey: ["dashboard-orders", queryParams],
    queryFn: () => apiRequest<OrderStats>(`/api/orders/stats?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: orderStats } = orderStatsQuery;

  const comparisonQuery = useQuery<ComparisonStats>({
    queryKey: ["dashboard-comparison", queryParams],
    queryFn: () => apiRequest<ComparisonStats>(`/api/analytics/comparison?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: comparison } = comparisonQuery;

  const { data: dailyTrends } = useQuery<DailyTrend[]>({
    queryKey: ["daily-trends", queryParams],
    queryFn: () => apiRequest<DailyTrend[]>(`/api/analytics/daily-trends?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: funnelStats } = useQuery<FunnelStats>({
    queryKey: ["dashboard-funnel", queryParams],
    queryFn: () => apiRequest<FunnelStats>(`/api/analytics/funnel?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: sourceAttribution } = useQuery<SourceAttribution>({
    queryKey: ["source-attribution", queryParams],
    queryFn: () => apiRequest<SourceAttribution>(`/api/analytics/source-attribution?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: pagePerformance } = useQuery<PagePerformance>({
    queryKey: ["page-performance", queryParams],
    queryFn: () => apiRequest<PagePerformance>(`/api/analytics/page-performance?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });
  const { data: purchaseJourneys } = useQuery<PurchaseJourneys>({
    queryKey: ["purchase-journeys", queryParams],
    queryFn: () => apiRequest<PurchaseJourneys>(`/api/analytics/purchase-journeys?${queryParams}`),
    ...dashboardQueryOptions,
    placeholderData: (prev) => prev,
  });

  const { articles } = useArticleSummary();
  const { data: dashboardKpiExtras } = useQuery<{ avgSeoScore: number; repeatRate: number }>({
    queryKey: ["dashboard-kpi-extras"],
    queryFn: () => apiRequest<{ avgSeoScore: number; repeatRate: number }>("/api/admin/dashboard-kpi-extras"),
    ...dashboardQueryOptions,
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
    mutationFn: (data: Record<string, unknown>) =>
      apiRequest("/api/admin/dashboard-goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-goals"] });
      setGoalDialogOpen(false);
      setGoalDialogMode("choose");
      setNewGoal({ name: "", metric: "revenue", targetValue: "", deadline: "", description: "", category: "revenue" });
    },
  });

  const deleteGoalMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/dashboard-goals/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-goals"] });
    },
  });

  const [aiSuggestions, setAiSuggestions] = useState<AiGoalSuggestion[]>([]);
  const [aiSuggestLoading, setAiSuggestLoading] = useState(false);
  const [aiSuggestError, setAiSuggestError] = useState<string | null>(null);
  const [goalAnalyses, setGoalAnalyses] = useState<Record<string, AiGoalAnalysis>>({});
  const [analyzingGoalId, setAnalyzingGoalId] = useState<string | null>(null);
  const [strategyLoading, setStrategyLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    if (!goals.length) return;
    const parsed: Record<string, AiGoalAnalysis> = {};
    goals.forEach((g) => {
      if (g.aiAnalysis && !goalAnalyses[g.id]) {
        try { parsed[g.id] = JSON.parse(g.aiAnalysis); } catch { /* skip */ }
      }
    });
    if (Object.keys(parsed).length > 0) {
      setGoalAnalyses(prev => ({ ...parsed, ...prev }));
    }
  }, [goals]);

  const fetchAiSuggestions = async () => {
    setAiSuggestLoading(true);
    setAiSuggestError(null);
    try {
      const res = await apiRequest<{ goals: AiGoalSuggestion[] }>("/api/admin/goals/ai-suggest", { method: "POST" });
      setAiSuggestions(res.goals || []);
    } catch {
      setAiSuggestError(t("controlCenter.aiSuggestError", "Kunne ikke hente AI-forslag. Prøv igjen."));
      setAiSuggestions([]);
    }
    setAiSuggestLoading(false);
  };

  const analyzeGoal = async (goalId: string) => {
    setAnalyzingGoalId(goalId);
    setAiError(null);
    try {
      const res = await apiRequest<AiGoalAnalysis>(`/api/admin/goals/${goalId}/ai-analyze`, { method: "POST" });
      setGoalAnalyses(prev => ({ ...prev, [goalId]: res }));
    } catch {
      setAiError(t("controlCenter.aiAnalyzeError", "Kunne ikke analysere mål. Prøv igjen."));
    }
    setAnalyzingGoalId(null);
  };

  const fetchStrategy = async () => {
    setStrategyLoading(true);
    setAiError(null);
    try {
      const res = await apiRequest<AiStrategyPlan>("/api/admin/goals/ai-strategy", { method: "POST" });
      setStrategyPlan(res);
      setStrategyOpen(true);
    } catch {
      setAiError(t("controlCenter.aiStrategyError", "Kunne ikke generere strategiplan. Prøv igjen."));
    }
    setStrategyLoading(false);
  };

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

  const isDashboardRefreshing = useIsFetching({
    predicate: (query) => {
      const key = query.queryKey[0] as string;
      return [
        "dashboard-overview", "dashboard-orders", "dashboard-comparison",
        "daily-trends", "dashboard-funnel", "source-attribution",
        "page-performance", "purchase-journeys",
      ].includes(key);
    },
  }) > 0;

  const refreshAllDashboard = useCallback(async () => {
    try {
      await fetch("/api/admin/cache/refresh", { method: "POST", credentials: "include" });
    } catch {}
    const dashboardKeys = [
      "dashboard-overview", "dashboard-orders", "dashboard-comparison",
      "daily-trends", "dashboard-funnel", "source-attribution",
      "page-performance", "purchase-journeys", "system-health",
      "system-events", "dashboard-goals", "ai-recommendations",
    ];
    dashboardKeys.forEach((key) => {
      queryClient.invalidateQueries({ queryKey: [key] });
    });
  }, [queryClient]);

  const kpiLastUpdated = useMemo(() => {
    const timestamps = [
      overviewQuery.dataUpdatedAt,
      orderStatsQuery.dataUpdatedAt,
      comparisonQuery.dataUpdatedAt,
    ].filter(Boolean);
    if (timestamps.length === 0) return null;
    const oldest = Math.min(...timestamps);
    return oldest > 0 ? new Date(oldest) : null;
  }, [overviewQuery.dataUpdatedAt, orderStatsQuery.dataUpdatedAt, comparisonQuery.dataUpdatedAt]);

  const kpiIsStale = useMemo(() => {
    if (!kpiLastUpdated) return false;
    return Date.now() - kpiLastUpdated.getTime() > DASHBOARD_STALE_TIME;
  }, [kpiLastUpdated]);

  const kpiHasError = overviewQuery.isError || orderStatsQuery.isError || comparisonQuery.isError;
  const kpiIsCachedFallback = kpiHasError && (!!overview || !!orderStats || !!comparison);

  const convTrend = dailyTrends?.map((d) => d.conversions) || [];
  const sessionTrend = dailyTrends?.map((d) => d.sessions) || [];
  const publishedCount = articles?.filter((a) => a.status === "published").length || 0;
  const organicSessions = useMemo(() => {
    if (!sourceAttribution?.sources) return 0;
    return sourceAttribution.sources
      .filter(s => !s.medium || s.medium === "organic" || s.medium === "(none)")
      .reduce((sum, s) => sum + s.sessions, 0);
  }, [sourceAttribution]);

  const nav = (tab: string, filter?: any) => onNavigate?.(tab, filter);
  const goalCurrentValues = useMemo(() => {
    const map: Record<string, number> = {};
    if (orderStats) {
      map.revenue = orderStats.totalRevenue;
      map.orders = orderStats.totalOrders;
      map.avg_order_value = orderStats.averageOrderValue;
    }
    if (overview) {
      map.visitors = overview.uniqueVisitors;
      map.conversions = overview.totalConversions;
      map.conversion_rate = overview.conversionRate;
      map.page_views = overview.totalPageViews;
    }
    if (articles) {
      map.articles = articles.filter(a => a.status === "published").length;
      map.content_velocity = map.articles;
    }
    map.organic_traffic = organicSessions;
    map.cancellation_rate = orderStats?.totalOrders ? Math.round(((orderStats?.cancelledOrders || 0) / orderStats.totalOrders) * 1000) / 10 : 0;
    map.seo_score = dashboardKpiExtras?.avgSeoScore ?? 0;
    map.repeat_rate = dashboardKpiExtras?.repeatRate ?? 0;
    return map;
  }, [orderStats, overview, articles, organicSessions, dashboardKpiExtras]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-7 w-32 bg-stone-200 animate-pulse" />
          <div className="h-8 w-36 bg-stone-200 animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-6">
          {[1, 2, 3, 4, 5].map((i) => <KPISkeleton key={i} />)}
        </div>
        <SectionSkeleton />
        <SectionSkeleton />
      </div>
    );
  }

  if (error && !overview && !orderStats) {
    return (
      <div className="text-center py-8 space-y-3">
        <p className="text-sm text-stone-500">{t("controlCenter.loadError")}</p>
        <Button variant="outline" size="sm" onClick={refreshAllDashboard} data-testid="button-retry-load">
          <RefreshCw size={14} className="mr-1.5" />
          {t("controlCenter.tryAgain")}
        </Button>
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0">
      <div className="flex items-center justify-between pb-6" data-testid="panel-period-selector">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-xl font-bold text-stone-900 tracking-tight">{t("controlCenter.heading")}</h2>
            <p className="text-xs text-stone-500 mt-0.5">{periodLabel}</p>
          </div>
          <LiveIndicator isConnected={isConnected} />
        </div>
        <div className="flex items-center gap-2">
          {kpiIsStale && (
            <Button variant="outline" size="sm" onClick={refreshAllDashboard} className="h-7 text-xs text-stone-500 border-stone-200 hover:bg-stone-50 gap-1" data-testid="button-stale-refresh">
              <RefreshCw size={12} />
              {t("controlCenter.refresh")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={refreshAllDashboard}
            disabled={isDashboardRefreshing}
            className="h-7 text-xs text-stone-400 hover:text-stone-600 gap-1"
            data-testid="button-refresh-all"
          >
            <RefreshCw size={12} className={isDashboardRefreshing ? "animate-spin" : ""} />
            {t("controlCenter.refreshAll")}
          </Button>
          {layoutEditMode && (
            <div className="flex items-center gap-1 mr-2 border border-stone-200 bg-stone-50 p-1" data-testid="panel-layout-controls">
              <Button variant="ghost" size="sm" onClick={resetLayout} className="h-7 text-xs text-stone-500 gap-1" data-testid="button-reset-layout">
                <RotateCcw size={12} />
                {t("controlCenter.resetLayout")}
              </Button>
              {layout.hidden.length > 0 && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-stone-500 gap-1" data-testid="button-show-hidden">
                      <Eye size={12} />
                      {t("controlCenter.hidden", { count: layout.hidden.length })}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-48 p-2" align="end">
                    <div className="space-y-1">
                      {layout.hidden.map((id) => (
                        <button
                          key={id}
                          onClick={() => toggleWidgetVisibility(id)}
                          className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-stone-600 hover:bg-stone-50 transition-colors"
                          data-testid={`button-unhide-${id}`}
                        >
                          <Eye size={12} className="text-stone-400" />
                          {WIDGET_LABELS[id]}
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              )}
              <Button variant="ghost" size="sm" onClick={() => setLayoutEditMode(false)} className="h-7 text-xs text-stone-500" data-testid="button-done-layout">
                {t("controlCenter.done")}
              </Button>
            </div>
          )}
          {!layoutEditMode && (
            <Button variant="ghost" size="sm" onClick={() => setLayoutEditMode(true)} className="h-7 text-xs text-stone-400 hover:text-stone-600" data-testid="button-edit-layout" title={t("controlCenter.customizeLayout", "Tilpass layout")}>
              <Settings2 size={14} />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" data-testid="button-export">
                <Download className="w-4 h-4 mr-1" />
                {t("controlCenter.export")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem data-testid="button-export-orders" onClick={() => {
                window.open(`/api/admin/export/orders-csv?${queryParams}`, '_blank');
              }}>
                {t("controlCenter.exportOrders")}
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-analytics" onClick={() => {
                window.open(`/api/admin/export/analytics-csv?${queryParams}`, '_blank');
              }}>
                {t("controlCenter.exportAnalytics")}
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-report" onClick={() => {
                window.open(`/api/admin/export/dashboard-pdf?${queryParams}`, '_blank');
              }}>
                {t("controlCenter.exportReport")}
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-pdf" onClick={() => {
                window.open(`/api/admin/export/report-pdf?type=dashboard&${queryParams}`, '_blank');
              }}>
                {t("controlCenter.exportPdf")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={`text-xs ${dateRange.from ? "text-stone-900" : "text-stone-500"}`} data-testid="button-date-picker">
                <CalendarIcon className="w-3.5 h-3.5 mr-1.5" />
                {dateRange.from && dateRange.to
                  ? `${format(dateRange.from, "d. MMM", { locale: nb })} – ${format(dateRange.to, "d. MMM", { locale: nb })}`
                  : t("controlCenter.selectPeriod")}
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
                    ? "bg-white text-stone-900 border border-stone-200/80"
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

      <div>
          {layout.order.map((widgetId) => {
            const isHidden = layout.hidden.includes(widgetId);
            const isHighlighted = highlightedWidget === widgetId;

            const renderWidgetContent = () => {
              switch (widgetId) {
                case "kpi":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <KPIGrid cols={5} data-testid="panel-kpi-cards">
                        <KPICard icon={<DollarSign size={15} />} iconBg="bg-stone-50" iconColor="text-[#D4AF37]" label={t("controlCenter.kpiRevenue")} value={formatKrCompact(orderStats?.totalRevenue || 0)} subValue={(() => {
                          const total = orderStats?.totalOrders || 0;
                          const completed = orderStats?.completedOrders || 0;
                          const cancelled = orderStats?.cancelledOrders || 0;
                          const pending = orderStats?.pendingOrders || 0;
                          if (total === 0) return t("controlCenter.noOrders", "Ingen bestillinger ennå");
                          if (completed === 0 && (cancelled > 0 || pending > 0)) {
                            const parts = [];
                            if (pending > 0) parts.push(`${pending} ${t("controlCenter.waiting", "venter")}`);
                            if (cancelled > 0) parts.push(`${cancelled} ${t("controlCenter.cancelled", "kansellert")}`);
                            return `${total} ${t("controlCenter.orders", "bestilling{{s}}", { s: total === 1 ? "" : "er" })} · ${parts.join(" · ")}`;
                          }
                          return `${completed} ${t("controlCenter.completedOf", "fullført av")} ${total} · ${t("controlCenter.avg", "snitt")} ${formatKr(orderStats?.averageOrderValue || 0)}`;
                        })()} current={comparison?.current.revenue} previous={comparison?.previous.revenue} comparisonLabel={t("controlCenter.vsPrevPeriod", "vs forrige periode")} tooltip={t("controlCenter.tooltipRevenue", "Total omsetning fra alle ordrer i valgt periode (ekskl. kansellerte/refunderte).")} sparkline={<Sparkline data={convTrend} color="#D4AF37" height={28} width={64} />} delay={0.05} testId="card-kpi-revenue" orbId="orb-kpi-revenue" onClick={() => nav("orders")} lastUpdated={kpiLastUpdated} isStale={kpiIsStale} isError={kpiHasError} isCachedFallback={kpiIsCachedFallback} />
                        <KPICard icon={<Search size={15} />} iconBg="bg-stone-50" iconColor="text-[#D4AF37]" label={t("controlCenter.kpiOrganic")} value={fmt(organicSessions)} subValue={`${fmt(overview?.uniqueVisitors || 0)} ${t("controlCenter.totalVisitors", "totalt besøkende")}${pagePerformance?.siteMetrics ? ` · ${pagePerformance.siteMetrics.avgPagesPerSession} ${t("controlCenter.pagesPerSession", "sider/sesjon")}` : ""}`} current={comparison?.current.visitors} previous={comparison?.previous.visitors} tooltip={t("controlCenter.tooltipOrganic", "Organiske besøkende fra søkemotorer — innholdssystemets viktigste vekstmåler.")} sparkline={<Sparkline data={sessionTrend} color="#16a34a" height={28} width={64} />} delay={0.1} testId="card-kpi-organic" orbId="orb-kpi-organic" onClick={() => nav("analytics")} lastUpdated={kpiLastUpdated} isStale={kpiIsStale} isError={kpiHasError} isCachedFallback={kpiIsCachedFallback} />
                        <KPICard icon={<TrendingUp size={15} />} iconBg="bg-stone-100" iconColor="text-stone-600" label={t("controlCenter.kpiConvRate")} value={`${overview?.conversionRate || 0}%`} subValue={`${fmt(overview?.totalConversions || 0)} ${t("controlCenter.sales", "salg")}${pagePerformance?.siteMetrics ? ` · ${pagePerformance.siteMetrics.bounceRate}% bounce` : ""}`} current={comparison?.current.conversionRate} previous={comparison?.previous.conversionRate} tooltip={t("controlCenter.tooltipConvRate", "Andel besøkende som fullfører et kjøp: (antall betalte ordrer / unike besøkende) × 100.")} sparkline={<Sparkline data={convTrend} color="#78716c" height={28} width={64} />} delay={0.15} testId="card-kpi-conversions" orbId="orb-kpi-conversion" onClick={() => nav("advanced-analytics")} lastUpdated={kpiLastUpdated} isStale={kpiIsStale} isError={kpiHasError} isCachedFallback={kpiIsCachedFallback} />
                        <KPICard icon={<AlertCircle size={15} />} iconBg="bg-stone-100" iconColor="text-stone-500" label={t("controlCenter.kpiCancellationRate")} value={`${orderStats?.totalOrders ? Math.round(((orderStats?.cancelledOrders || 0) / orderStats.totalOrders) * 1000) / 10 : 0}%`} subValue={t("controlCenter.kansellertOrdrer", "{{cancelled}} kansellert av {{total}} ordrer", { cancelled: orderStats?.cancelledOrders || 0, total: orderStats?.totalOrders || 0 })} tooltip={t("controlCenter.tooltipCancellationRate", "Andel ordrer som er kansellert — viser andelen som avvises i backend-vasken.")} delay={0.2} testId="card-kpi-cancellation-rate" orbId="orb-kpi-cancellation" onClick={() => nav("orders")} lastUpdated={kpiLastUpdated} isStale={kpiIsStale} isError={kpiHasError} isCachedFallback={kpiIsCachedFallback} />
                        <KPICard icon={<Repeat size={15} />} iconBg="bg-stone-50" iconColor="text-[#D4AF37]" label={t("controlCenter.kpiSubscription")} value={fmt(orderStats?.completedOrders || 0)} subValue={`${publishedCount} ${t("controlCenter.articlesLive", "artikler live")} · ${orderStats?.pendingOrders || 0} ${t("controlCenter.waiting", "venter")}`} tooltip={t("controlCenter.tooltipSubscription", "Abonnement og gjenkjøp. MRR = månedlig gjentakende inntekt.")} delay={0.25} testId="card-kpi-subscriptions" orbId="orb-kpi-subscriptions" onClick={() => nav("woocommerce")} lastUpdated={kpiLastUpdated} isStale={kpiIsStale} isError={kpiHasError} isCachedFallback={kpiIsCachedFallback} />
                      </KPIGrid>
                    </div>
                  );

                case "system-health":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.27 }} className="pt-4 pb-4 border-b border-stone-200" data-testid="panel-system-health" data-orb-id="orb-panel-system-health">
                        <div className="flex items-center gap-6 text-[11px]">
                          <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">{t("controlCenter.systemLabel")}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-woo"><StatusDot status={systemHealth?.wooSync.status || "inactive"} /><span className="text-stone-600">WooCommerce</span>{systemHealth?.wooSync.ordersPast24h ? <span className="text-stone-400">({systemHealth.wooSync.ordersPast24h} ordre/24t)</span> : null}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-content"><StatusDot status={systemHealth?.contentEngine.status || "inactive"} /><span className="text-stone-600">{t("controlCenter.contentLabel")}</span>{systemHealth?.contentEngine.lastArticle && <span className="text-stone-400 truncate max-w-[120px]">({systemHealth.contentEngine.lastArticle.title})</span>}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-rank"><StatusDot status={systemHealth?.rankTracking.status || "inactive"} /><span className="text-stone-600">{t("controlCenter.rankingLabel")}</span>{systemHealth?.rankTracking.lastCheck && <span className="text-stone-400">({new Date(systemHealth.rankTracking.lastCheck).toLocaleDateString("nb-NO")})</span>}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-scheduler"><StatusDot status={systemHealth?.scheduler.status || "ok"} /><span className="text-stone-600">{t("controlCenter.schedulerLabel")}</span></span>
                        </div>
                      </motion.div>
                      {systemEvents.length > 0 && (
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="pt-4 pb-5 border-b border-stone-200" data-testid="panel-event-stream">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">{t("controlCenter.lastEvents")}</span>
                          </div>
                          <div className="space-y-1">
                            {systemEvents.slice(0, 5).map((event) => (
                              <div key={event.id} className="flex items-center gap-2 text-[11px] py-1" data-testid={`event-${event.id}`}>
                                <span className={`w-1.5 h-1.5 flex-shrink-0 ${event.severity === "error" ? "bg-stone-500" : event.severity === "warning" ? "bg-stone-400" : "bg-stone-300"}`} />
                                <span className="text-stone-600 flex-1 truncate">{event.title}</span>
                                {event.detail && <span className="text-stone-400 truncate max-w-[160px]">{event.detail}</span>}
                                <span className="text-stone-400 flex-shrink-0 tabular-nums">{new Date(event.createdAt).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}</span>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </div>
                  );

                case "action-items":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <ActionItemsPanel onNavigate={nav} onReviewArticle={onReviewArticle} />
                    </div>
                  );

                case "order-status":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.27 }} className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-order-status-breakdown" data-orb-id="orb-panel-orders">
                        <div className="flex items-center justify-between mb-4">
                          <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.orderStatus")}</h3>
                          {onNavigate && <button onClick={() => nav("orders")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders">{t("controlCenter.seeAll")} <ExternalLink size={10} /></button>}
                        </div>
                        <div className="grid grid-cols-3 gap-4">
                          <div className="bg-stone-50 border border-stone-100 p-4" data-testid="card-status-godkjent">
                            <div className="flex items-center gap-1.5 mb-2"><span className="w-2 h-2 rounded-full bg-[#D4AF37]" /><span className="text-xs font-semibold text-stone-800">{t("controlCenter.approved")}</span><InfoTooltip text={t("controlCenter.tooltipApproved", "Ordren er godkjent ved import")} id="status-godkjent" /></div>
                            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-godkjent-count">{orderStats?.completedOrders || 0}</p>
                            <p className="text-[11px] text-stone-500 mt-1" data-testid="text-status-godkjent-revenue">{formatKr(orderStats?.totalRevenue || 0)}</p>
                          </div>
                          <div className="bg-stone-50 border border-stone-100 p-4" data-testid="card-status-venter">
                            <div className="flex items-center gap-1.5 mb-2"><span className="w-2 h-2 rounded-full bg-stone-400" /><span className="text-xs font-semibold text-stone-700">{t("controlCenter.pending")}</span><InfoTooltip text={t("controlCenter.tooltipPending", "Ordren er mottatt og venter på behandling")} id="status-venter" /></div>
                            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-venter-count">{orderStats?.pendingOrders || 0}</p>
                            <p className="text-[11px] text-stone-500 mt-1" data-testid="text-status-venter-revenue">{formatKr(orderStats?.pendingRevenue || 0)}</p>
                          </div>
                          <div className="bg-stone-50 border border-stone-100 p-4" data-testid="card-status-avvist">
                            <div className="flex items-center gap-1.5 mb-2"><span className="w-2 h-2 rounded-full bg-stone-500" /><span className="text-xs font-semibold text-stone-700">{t("controlCenter.rejected")}</span><InfoTooltip text={t("controlCenter.tooltipRejected", "Ordren ble avvist ved import")} id="status-avvist" /></div>
                            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-avvist-count">{orderStats?.cancelledOrders || 0}</p>
                            <p className="text-[11px] text-stone-500 mt-1">{orderStats?.failedOrders || 0} {t("controlCenter.failedOrders")}</p>
                          </div>
                        </div>
                      </motion.div>
                    </div>
                  );

                case "goals":
                  return (
                    <GoalsSection
                      goals={goals}
                      goalCurrentValues={goalCurrentValues}
                      expandedGoalId={expandedGoalId}
                      onExpandGoal={setExpandedGoalId}
                      onDeleteGoal={(id) => deleteGoalMutation.mutate(id)}
                      onAnalyzeGoal={analyzeGoal}
                      analyzingGoalId={analyzingGoalId}
                      goalAnalyses={goalAnalyses}
                      aiError={aiError}
                      onClearAiError={() => setAiError(null)}
                      onOpenGoalDialog={() => { setGoalDialogOpen(true); setGoalDialogMode("choose"); }}
                      onFetchStrategy={fetchStrategy}
                      strategyLoading={strategyLoading}
                      isHighlighted={isHighlighted}
                    />
                  );

                case "traffic-sources":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="pt-8 pb-6 border-b border-stone-200">
                        <div className="flex items-center justify-between mb-5">
                          <div>
                            <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.trafficSources")}</h3>
                            <p className="text-[11px] text-stone-500 mt-0.5">{t("controlCenter.trafficSourcesSub")}</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <Button variant="ghost" size="sm" onClick={() => setConvSettingsOpen(true)} className="h-7 w-7 p-0 text-stone-500 hover:text-stone-600" data-testid="button-conv-settings"><Settings2 size={14} /></Button>
                            {sourceAttribution && <DeviceDonut data={sourceAttribution} />}
                          </div>
                        </div>
                        {sourceAttribution ? <SourceAttributionTable data={sourceAttribution} /> : <EmptyState icon={Globe} title={t("controlCenter.noSourceData")} description={t("controlCenter.noSourceDataDesc")} />}
                      </motion.div>
                    </div>
                  );

                case "trends-funnel":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="lg:col-span-3" data-testid="card-chart-trends" data-orb-id="orb-chart-trend">
                          <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.trafficConversions")}</h3>
                            <div className="flex items-center gap-4 text-[11px] text-stone-500">
                              <span className="flex items-center gap-1.5"><span className="w-4 h-[2px] bg-stone-400 inline-block" />{t("controlCenter.pageViews")}</span>
                              <span className="flex items-center gap-1.5"><span className="w-4 h-[2px] bg-[#D4AF37] inline-block" />{t("controlCenter.conversions")}</span>
                            </div>
                          </div>
                          <TrendsChart data={dailyTrends || []} />
                        </motion.div>
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="lg:col-span-2">
                          <h3 className="text-sm font-semibold text-stone-900 mb-4">{t("controlCenter.conversionFunnel")}</h3>
                          {funnelStats ? <FunnelVisual funnel={funnelStats} /> : <EmptyState icon={Activity} title={t("controlCenter.noFunnelData")} description={t("controlCenter.noFunnelDataDesc")} />}
                        </motion.div>
                      </div>
                    </div>
                  );

                case "journeys":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="pt-8 pb-6 border-b border-stone-200">
                        <div className="flex items-center justify-between mb-5">
                          <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.journeys")}</h3>
                          {onNavigate && <button onClick={() => nav("orders")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders-journey">{t("controlCenter.seeOrders")} <ExternalLink size={10} /></button>}
                        </div>
                        {purchaseJourneys ? <JourneyFlow journeys={purchaseJourneys} /> : <EmptyState icon={MapPin} title={t("controlCenter.noJourneyData")} description={t("controlCenter.noJourneyDataDesc")} />}
                      </motion.div>
                    </div>
                  );

                case "quick-actions":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
                      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }} className="lg:col-span-3" data-testid="section-quick-actions">
                          <h3 className="text-sm font-semibold text-stone-900 mb-4">{t("controlCenter.quickActions")}</h3>
                          <div className="space-y-0.5">
                            {[
                              { label: t("controlCenter.quickActionNewArticle"), desc: t("controlCenter.quickActionNewArticleDesc"), tab: "generate", icon: Sparkles, iconBg: "bg-stone-50", iconColor: "text-[#D4AF37]" },
                              { label: t("controlCenter.quickActionSeeOrders"), desc: `${orderStats?.totalOrders || 0} totalt`, tab: "orders", icon: ShoppingBag, iconBg: "bg-stone-50", iconColor: "text-[#D4AF37]" },
                              { label: t("controlCenter.quickActionPipeline"), desc: t("controlCenter.quickActionPipelineDesc"), tab: "pipeline", icon: Layers, iconBg: "bg-stone-100", iconColor: "text-stone-600" },
                              { label: t("controlCenter.quickActionFullAnalyse"), desc: t("controlCenter.quickActionFullAnalyseDesc"), tab: "analytics", icon: BarChart3, iconBg: "bg-stone-100", iconColor: "text-stone-600" },
                            ].map((action) => {
                              const Icon = action.icon;
                              return (
                                <button key={action.tab} onClick={() => nav(action.tab)} className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50 text-left transition-colors group" data-testid={`button-quick-${action.tab}`}>
                                  <div className={`w-8 h-8 ${action.iconBg} flex items-center justify-center flex-shrink-0 transition-transform group-hover:scale-105`}><Icon size={14} className={action.iconColor} /></div>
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
                            <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.contentStatus")}</h3>
                            {onNavigate && <button onClick={() => nav("articles")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-articles">{t("controlCenter.allArticles")} <ExternalLink size={10} /></button>}
                          </div>
                          <div className="space-y-3">
                            <div className="flex items-center justify-between py-2 border-b border-stone-100"><span className="text-[13px] text-stone-600 flex items-center gap-2"><span className="w-2 h-2 bg-[#D4AF37] animate-pulse" />{t("controlCenter.published")}</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{publishedCount}</span></div>
                            <div className="flex items-center justify-between py-2 border-b border-stone-100"><span className="text-[13px] text-stone-600 flex items-center gap-2"><span className="w-2 h-2 bg-stone-300" />{t("controlCenter.draft")}</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.filter(a => a.status === "draft").length || 0}</span></div>
                            <div className="flex items-center justify-between py-2 border-b border-stone-100"><span className="text-[13px] text-stone-600 flex items-center gap-2"><span className="w-2 h-2 bg-stone-400" />{t("controlCenter.scheduled")}</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.filter(a => a.scheduledAt && new Date(a.scheduledAt) > new Date()).length || 0}</span></div>
                            <div className="flex items-center justify-between py-2"><span className="text-[13px] text-stone-600">{t("controlCenter.total")}</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.length || 0}</span></div>
                          </div>
                        </motion.div>
                      </div>
                    </div>
                  );

                case "ai-recommendations":
                  return (
                    <AiRecommendationsSection
                      recommendations={recommendations}
                      onGenerateRecs={() => generateRecsMutation.mutate()}
                      generateRecsPending={generateRecsMutation.isPending}
                      onDismissRec={(id) => dismissRecMutation.mutate(id)}
                      isHighlighted={isHighlighted}
                    />
                  );

                case "autopilot":
                  return (
                    <AutopilotDashboardWidget onNavigate={(tab, sub) => nav(tab, sub ? { sub } : undefined)} />
                  );

                default:
                  return null;
              }
            };

            if (isHidden) return null;

            return (
              <DraggableWidget
                key={widgetId}
                id={widgetId}
                onToggleVisibility={() => toggleWidgetVisibility(widgetId as WidgetId)}
                onDragStart={handleWidgetDragStart}
                onDragOver={handleWidgetDragOver}
                onDrop={handleWidgetDrop}
                draggedId={draggedWidgetId}
              >
                {renderWidgetContent()}
              </DraggableWidget>
            );
          })}
      </div>

      <ConvSettingsDialog
        open={convSettingsOpen}
        onOpenChange={setConvSettingsOpen}
        convSteps={convSteps}
        onUpdateSteps={(steps) => updateConvSettings.mutate(steps)}
        newStep={newStep}
        onNewStepChange={setNewStep}
      />

      <GoalDialog
        open={goalDialogOpen}
        onOpenChange={(o) => { setGoalDialogOpen(o); if (!o) { setAiSuggestions([]); } }}
        mode={goalDialogMode}
        onModeChange={setGoalDialogMode}
        newGoal={newGoal}
        onNewGoalChange={setNewGoal}
        onCreateGoal={(data) => createGoalMutation.mutate(data)}
        createPending={createGoalMutation.isPending}
        aiSuggestions={aiSuggestions}
        aiSuggestLoading={aiSuggestLoading}
        aiSuggestError={aiSuggestError}
        onFetchAiSuggestions={fetchAiSuggestions}
      />

      <StrategyDialog
        open={strategyOpen}
        onOpenChange={setStrategyOpen}
        strategyPlan={strategyPlan}
      />
    </motion.div>
  );
}
