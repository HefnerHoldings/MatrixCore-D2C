import { useState, useMemo, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import { format, subDays } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Sparkles,
  X,
  RefreshCw,
  ArrowUpRight,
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
  AlertTriangle,
  Eye,
  EyeOff,
  Target,
  Check,
  CheckCircle2,
  AlertCircle,
  Clock,
  Search,
  Repeat,
  GripVertical,
  RotateCcw,
  Radio,
} from "lucide-react";
function arrayMove<T>(arr: T[], from: number, to: number): T[] {
  const copy = [...arr];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}
import { useWebSocket } from "@/hooks/useWebSocket";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { SectionHeader } from "./shared/SectionHeader";
import { fmt, fmtCurrency, pctChange } from "./shared/formatters";
import { useArticleSummary } from "@/contexts/AdminDataContext";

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

interface GoalTactic {
  title: string;
  description: string;
  status: string;
  priority: string;
}

interface GoalMilestone {
  value: number;
  label: string;
  reached: boolean;
}

interface DashboardGoal {
  id: string;
  name: string;
  metric: string;
  targetValue: number;
  currentValue: number;
  period: string;
  active: boolean;
  deadline: string | null;
  description: string | null;
  category: string | null;
  aiSuggested: boolean;
  aiAnalysis: string | null;
  aiAnalysisDate: string | null;
  milestones: GoalMilestone[] | null;
  tactics: GoalTactic[] | null;
}

interface AiGoalSuggestion {
  name: string;
  metric: string;
  targetValue: number;
  category: string;
  period: string;
  description: string;
  deadline: string;
  tactics: GoalTactic[];
  milestones: GoalMilestone[];
}

interface AiGoalAnalysis {
  status: string;
  statusLabel: string;
  summary: string;
  forecast: string;
  tactics: GoalTactic[];
  risks: string[];
  weeklyTarget: string;
  currentValue: number;
  progress: number;
  daysRemaining: number | null;
}

interface AiStrategyPlan {
  overallStatus: string;
  synergies: string[];
  prioritizedActions: Array<{ title: string; description: string; impact: string; priority: string; timeframe: string }>;
  weeklyPlan: Array<{ week: string; focus: string; actions: string[] }>;
  risks: string[];
}

interface ActionItem {
  id: string;
  title: string;
  slug?: string;
  createdAt: string;
  updatedAt?: string;
  categoryId?: string;
}

interface FraudActionItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  fraudScore: number;
  fraudFlags: string | null;
  orderValue: number;
  createdAt: string;
}

interface ContentPlanActionItem {
  id: string;
  month: number;
  year: number;
  status: string;
  totalArticles: number;
  createdAt: string;
}

interface ActionItemsData {
  pendingReviewArticles: ActionItem[];
  fraudHeldOrders: FraudActionItem[];
  pendingContentPlans?: ContentPlanActionItem[];
}

const MONTH_NAMES = ["", "Januar", "Februar", "Mars", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Desember"];

type WidgetId = "kpi" | "system-health" | "action-items" | "order-status" | "goals" | "traffic-sources" | "trends-funnel" | "journeys" | "quick-actions" | "ai-recommendations";

const WIDGET_LABELS: Record<WidgetId, string> = {
  "kpi": "KPI-stripe",
  "system-health": "Systemhelse",
  "action-items": "Handlinger",
  "order-status": "Ordrestatus",
  "goals": "Mål & progresjon",
  "traffic-sources": "Trafikkilder",
  "trends-funnel": "Trafikk & trakt",
  "journeys": "Kjøpsbaner",
  "quick-actions": "Hurtighandlinger",
  "ai-recommendations": "AI-anbefalinger",
};

const DEFAULT_WIDGET_ORDER: WidgetId[] = [
  "kpi", "system-health", "action-items", "order-status", "goals",
  "traffic-sources", "trends-funnel", "journeys", "quick-actions", "ai-recommendations",
];

interface DashboardLayout {
  order: WidgetId[];
  hidden: WidgetId[];
}

const DEFAULT_LAYOUT: DashboardLayout = {
  order: [...DEFAULT_WIDGET_ORDER],
  hidden: [],
};

function useDashboardLayout() {
  const queryClient = useQueryClient();

  const { data: layoutSetting } = useQuery<{ key: string; value: DashboardLayout | null }>({
    queryKey: ["dashboard-settings", "dashboard_layout"],
    queryFn: () => apiRequest<{ key: string; value: DashboardLayout | null }>("/api/admin/settings/dashboard_layout"),
  });

  const layout: DashboardLayout = useMemo(() => {
    if (layoutSetting?.value && Array.isArray(layoutSetting.value.order)) {
      const validOrder = layoutSetting.value.order.filter((id) => DEFAULT_WIDGET_ORDER.includes(id));
      const missing = DEFAULT_WIDGET_ORDER.filter((id) => !validOrder.includes(id));
      return {
        order: [...validOrder, ...missing],
        hidden: Array.isArray(layoutSetting.value.hidden) ? layoutSetting.value.hidden : [],
      };
    }
    return { ...DEFAULT_LAYOUT };
  }, [layoutSetting]);

  const saveLayout = useMutation({
    mutationFn: (newLayout: DashboardLayout) =>
      apiRequest("/api/admin/settings/dashboard_layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: newLayout }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard-settings", "dashboard_layout"] });
    },
  });

  return { layout, saveLayout };
}

function DraggableWidget({ id, children, onToggleVisibility, onDragStart, onDragOver, onDrop, draggedId }: {
  id: string;
  children: React.ReactNode;
  onToggleVisibility?: () => void;
  onDragStart: (id: string) => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDrop: (id: string) => void;
  draggedId: string | null;
}) {
  return (
    <div
      className={`relative group/widget transition-opacity ${draggedId === id ? "opacity-50" : ""}`}
      data-testid={`widget-${id}`}
      onDragOver={(e) => onDragOver(e, id)}
      onDrop={() => onDrop(id)}
    >
      <div className="absolute -left-8 top-3 flex flex-col items-center gap-1 opacity-0 group-hover/widget:opacity-100 transition-opacity z-10">
        <span
          draggable
          onDragStart={() => onDragStart(id)}
          className="p-1 text-stone-300 hover:text-stone-500 cursor-grab active:cursor-grabbing"
          data-testid={`drag-handle-${id}`}
          title="Dra for å flytte"
        >
          <GripVertical size={14} />
        </span>
        {onToggleVisibility && (
          <button
            onClick={onToggleVisibility}
            className="p-1 text-stone-300 hover:text-stone-500"
            data-testid={`toggle-visibility-${id}`}
            title="Skjul widget"
          >
            <EyeOff size={12} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function LiveIndicator({ isConnected }: { isConnected: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[10px] font-medium px-2 py-1 ${
        isConnected
          ? "text-emerald-600 bg-emerald-50"
          : "text-stone-400 bg-stone-100"
      }`}
      data-testid="indicator-live"
      title={isConnected ? "Sanntidsdata aktiv" : "Kobler til..."}
    >
      <span className="relative flex h-2 w-2">
        {isConnected && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        )}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${isConnected ? "bg-emerald-500" : "bg-stone-300"}`} />
      </span>
      {isConnected ? "Live" : "Offline"}
    </span>
  );
}

function ActionItemsPanel({ onNavigate, onReviewArticle }: { onNavigate: (tab: string, filter?: any) => void; onReviewArticle?: (id: string) => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery<ActionItemsData>({
    queryKey: ["/api/admin/action-items"],
    queryFn: () => apiRequest<ActionItemsData>("/api/admin/action-items"),
    refetchInterval: 30000,
  });

  const approveArticleMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest(`/api/admin/review/${articleId}/approve`, { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  const approvePlanMutation = useMutation({
    mutationFn: (planId: string) =>
      apiRequest(`/api/admin/content-plans/${planId}/approve`, { method: "PUT" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["content-plans"] });
    },
  });

  const fraudCount = data?.fraudHeldOrders?.length || 0;
  const articleCount = data?.pendingReviewArticles?.length || 0;
  const planCount = data?.pendingContentPlans?.length || 0;
  const totalItems = fraudCount + articleCount + planCount;
  if (!totalItems) return null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}
      className="pt-5 pb-5 border-b border-stone-200" data-testid="panel-action-items">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
          <span className="w-5 h-5 bg-amber-100 flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={12} className="text-amber-600" />
          </span>
          Krever handling
          <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5">{totalItems}</span>
        </h3>
      </div>

      <div className="space-y-4">
        {fraudCount > 0 && (
          <div data-testid="action-group-fraud">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <AlertTriangle size={11} className="text-red-500" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Svindelsaker ({fraudCount})</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.fraudHeldOrders || []).map((order) => {
                const topFlag = order.fraudFlags ? (() => { try { const f = JSON.parse(order.fraudFlags); return Array.isArray(f) && f.length > 0 ? f[0] : null; } catch { return null; } })() : null;
                const flagText = typeof topFlag === 'string' ? topFlag.replace(/\s*\(\+\d+p\)$/,'') : (topFlag && typeof topFlag === 'object' && topFlag.rule) ? topFlag.rule : null;
                return (
                  <button
                    key={`fraud-${order.id}`}
                    onClick={() => onNavigate("fraud", { search: order.id })}
                    className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-red-50/40 text-left transition-colors group bg-white"
                    data-testid={`action-fraud-${order.id}`}
                  >
                    <div className="w-8 h-8 bg-red-50 flex items-center justify-center flex-shrink-0">
                      <AlertTriangle size={14} className="text-red-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800 truncate">
                        {order.firstName} {order.lastName}
                      </p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {flagText || `Svindelvurdering`} · {formatCurrency(order.orderValue || 0)}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-red-600 tabular-nums flex-shrink-0">{order.fraudScore}p</span>
                    <ArrowUpRight size={12} className="text-stone-300 group-hover:text-red-500 flex-shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {articleCount > 0 && (
          <div data-testid="action-group-articles">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <Eye size={11} className="text-amber-600" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Artikler til gjennomgang ({articleCount})</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.pendingReviewArticles || []).map((article) => (
                <div
                  key={`review-${article.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-amber-50/40 transition-colors group bg-white"
                  data-testid={`action-review-${article.id}`}
                >
                  <button
                    onClick={() => onReviewArticle ? onReviewArticle(article.id) : onNavigate("articles")}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="w-8 h-8 bg-amber-50 flex items-center justify-center flex-shrink-0">
                      <FileText size={14} className="text-amber-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800 truncate">{article.title || "Uten tittel"}</p>
                      <p className="text-[11px] text-stone-500">Venter på godkjenning</p>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); approveArticleMutation.mutate(article.id); }}
                    disabled={approveArticleMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors flex-shrink-0"
                    data-testid={`button-approve-article-${article.id}`}
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                  <button
                    onClick={() => onReviewArticle ? onReviewArticle(article.id) : onNavigate("articles")}
                    className="p-1.5 text-stone-400 hover:text-amber-600 flex-shrink-0"
                    title="Åpne artikkel"
                    data-testid={`button-open-article-${article.id}`}
                  >
                    <ArrowUpRight size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {planCount > 0 && (
          <div data-testid="action-group-plans">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <Layers size={11} className="text-stone-500" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Publiseringsplaner ({planCount})</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.pendingContentPlans || []).map((plan) => (
                <div
                  key={`plan-${plan.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50 transition-colors group bg-white"
                  data-testid={`action-plan-${plan.id}`}
                >
                  <button
                    onClick={() => onNavigate("marketing-center")}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="w-8 h-8 bg-stone-100 flex items-center justify-center flex-shrink-0">
                      <Layers size={14} className="text-stone-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800">
                        {MONTH_NAMES[plan.month]} {plan.year}
                      </p>
                      <p className="text-[11px] text-stone-500">{plan.totalArticles || 0} artikler planlagt · venter på godkjenning</p>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); approvePlanMutation.mutate(plan.id); }}
                    disabled={approvePlanMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors flex-shrink-0"
                    data-testid={`button-approve-plan-${plan.id}`}
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                  <button
                    onClick={() => onNavigate("marketing-center")}
                    className="p-1.5 text-stone-400 hover:text-stone-600 flex-shrink-0"
                    title="Åpne plan"
                    data-testid={`button-open-plan-${plan.id}`}
                  >
                    <ArrowUpRight size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

interface DashboardTabProps {
  onNavigate?: (tab: string, filter?: any) => void;
  onReviewArticle?: (articleId: string) => void;
}

export function DashboardTab({ onNavigate, onReviewArticle }: DashboardTabProps) {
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

  const handleWidgetDragStart = useCallback((id: string) => {
    setDraggedWidgetId(id);
  }, []);

  const handleWidgetDragOver = useCallback((e: React.DragEvent, _id: string) => {
    e.preventDefault();
  }, []);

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

  const { articles } = useArticleSummary();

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
      setAiSuggestError("Kunne ikke hente AI-forslag. Prøv igjen.");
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
      setAiError("Kunne ikke analysere mål. Prøv igjen.");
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
      setAiError("Kunne ikke generere strategiplan. Prøv igjen.");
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
    map.seo_score = 0;
    map.repeat_rate = 0;
    return map;
  }, [orderStats, overview, articles, organicSessions]);

  const metricLabels: Record<string, string> = {
    revenue: "Omsetning", orders: "Ordrer", visitors: "Besøkende", conversions: "Konverteringer",
    articles: "Artikler", conversion_rate: "Konv.rate", avg_order_value: "Snitt ordreverdi",
    repeat_rate: "Gjenkjøpsrate", organic_traffic: "Organisk trafikk", seo_score: "SEO-score",
    content_velocity: "Innholdstempo", page_views: "Sidevisninger", cancellation_rate: "Kanselleringsrate",
  };

  const metricUnits: Record<string, string> = {
    revenue: "kr", avg_order_value: "kr", cancellation_rate: "%", conversion_rate: "%", repeat_rate: "%", seo_score: "%",
  };

  const formatMetricValue = (metric: string, value: number) => {
    if (metricUnits[metric] === "kr") return formatCurrency(value);
    if (metricUnits[metric] === "%") return `${Math.round(value * 10) / 10}%`;
    return fmt(value);
  };

  const categoryLabels: Record<string, string> = {
    revenue: "Inntekt", traffic: "Trafikk", conversion: "Konvertering", content: "Innhold", growth: "Vekst", custom: "Egendefinert",
  };

  const paceStatus = (goal: DashboardGoal, currentVal: number) => {
    if (!goal.deadline) return null;
    const deadlineMs = new Date(goal.deadline).getTime();
    if (isNaN(deadlineMs)) return null;
    const daysLeft = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 86400000));
    const valueProgress = goal.targetValue > 0 ? (currentVal / goal.targetValue) * 100 : 0;
    if (valueProgress >= 100) return { label: "Mål nådd", color: "text-emerald-600", bg: "bg-emerald-50", daysLeft };
    if (daysLeft === 0) return { label: "Frist utløpt", color: "text-red-600", bg: "bg-red-50", daysLeft: 0 };
    const totalDays = Math.max(30, daysLeft + 30);
    const timeProgress = ((totalDays - daysLeft) / totalDays) * 100;
    if (valueProgress >= timeProgress * 0.9) return { label: "I rute", color: "text-emerald-600", bg: "bg-emerald-50", daysLeft };
    if (valueProgress >= timeProgress * 0.6) return { label: "Litt bak", color: "text-amber-600", bg: "bg-amber-50", daysLeft };
    return { label: "Bak skjema", color: "text-red-600", bg: "bg-red-50", daysLeft };
  };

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

  if (error) {
    return <p className="text-sm text-red-500 text-center py-4">Kunne ikke laste data</p>;
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0">
      <div className="flex items-center justify-between pb-6" data-testid="panel-period-selector">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-xl font-bold text-stone-900 tracking-tight">Kontrollsenter</h2>
            <p className="text-xs text-stone-500 mt-0.5">{periodLabel}</p>
          </div>
          <LiveIndicator isConnected={isConnected} />
        </div>
        <div className="flex items-center gap-2">
          {layoutEditMode && (
            <div className="flex items-center gap-1 mr-2 border border-stone-200 bg-stone-50 p-1" data-testid="panel-layout-controls">
              <Button variant="ghost" size="sm" onClick={resetLayout} className="h-7 text-xs text-stone-500 gap-1" data-testid="button-reset-layout">
                <RotateCcw size={12} />
                Tilbakestill
              </Button>
              {layout.hidden.length > 0 && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-stone-500 gap-1" data-testid="button-show-hidden">
                      <Eye size={12} />
                      Skjulte ({layout.hidden.length})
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
                Ferdig
              </Button>
            </div>
          )}
          {!layoutEditMode && (
            <Button variant="ghost" size="sm" onClick={() => setLayoutEditMode(true)} className="h-7 text-xs text-stone-400 hover:text-stone-600" data-testid="button-edit-layout" title="Tilpass layout">
              <Settings2 size={14} />
            </Button>
          )}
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
                Rapport (HTML)
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="button-export-pdf" onClick={() => {
                window.open(`/api/admin/export/report-pdf?type=dashboard&${queryParams}`, '_blank');
              }}>
                Eksporter PDF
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
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <KPIGrid cols={5} data-testid="panel-kpi-cards">
                        <KPICard icon={<DollarSign size={15} />} iconBg="bg-amber-50" iconColor="text-[#D4AF37]" label="Omsetning" value={`${fmtCurrency(orderStats?.totalRevenue || 0)} kr`} subValue={`${orderStats?.completedOrders || 0} ordre · snitt ${formatCurrency(orderStats?.averageOrderValue || 0)}`} current={comparison?.current.revenue} previous={comparison?.previous.revenue} tooltip="Total omsetning fra alle ordrer i valgt periode (ekskl. kansellerte/refunderte)." sparkline={<Sparkline data={convTrend} color="#D4AF37" height={28} width={64} />} delay={0.05} testId="card-kpi-revenue" orbId="orb-kpi-revenue" onClick={() => nav("orders")} />
                        <KPICard icon={<Search size={15} />} iconBg="bg-emerald-50" iconColor="text-emerald-600" label="Organisk" value={fmt(organicSessions)} subValue={`${fmt(overview?.uniqueVisitors || 0)} totalt besøkende${pagePerformance?.siteMetrics ? ` · ${pagePerformance.siteMetrics.avgPagesPerSession} sider/sesjon` : ""}`} current={comparison?.current.visitors} previous={comparison?.previous.visitors} tooltip="Organiske besøkende fra søkemotorer — innholdssystemets viktigste vekstmåler." sparkline={<Sparkline data={sessionTrend} color="#16a34a" height={28} width={64} />} delay={0.1} testId="card-kpi-organic" orbId="orb-kpi-organic" onClick={() => nav("analytics")} />
                        <KPICard icon={<TrendingUp size={15} />} iconBg="bg-stone-100" iconColor="text-stone-600" label="Konvertering" value={`${overview?.conversionRate || 0}%`} subValue={`${fmt(overview?.totalConversions || 0)} konverteringer${pagePerformance?.siteMetrics ? ` · ${pagePerformance.siteMetrics.bounceRate}% bounce` : ""}`} current={comparison?.current.conversionRate} previous={comparison?.previous.conversionRate} tooltip="Andel besøkende som fullfører et kjøp. (konverteringer / unike besøkende) × 100." sparkline={<Sparkline data={convTrend} color="#78716c" height={28} width={64} />} delay={0.15} testId="card-kpi-conversions" orbId="orb-kpi-conversion" onClick={() => nav("advanced-analytics")} />
                        <KPICard icon={<AlertCircle size={15} />} iconBg="bg-red-50" iconColor="text-red-500" label="Kanselleringsrate" value={`${orderStats?.totalOrders ? Math.round(((orderStats?.cancelledOrders || 0) / orderStats.totalOrders) * 1000) / 10 : 0}%`} subValue={`${orderStats?.cancelledOrders || 0} kansellert av ${orderStats?.totalOrders || 0} ordrer`} tooltip="Andel ordrer som er kansellert — viser andelen som avvises i backend-vasken." delay={0.2} testId="card-kpi-cancellation-rate" orbId="orb-kpi-cancellation" onClick={() => nav("orders")} />
                        <KPICard icon={<Repeat size={15} />} iconBg="bg-amber-50" iconColor="text-[#D4AF37]" label="Abonnement" value={fmt(orderStats?.completedOrders || 0)} subValue={`${publishedCount} artikler live · ${orderStats?.pendingOrders || 0} venter`} tooltip="Abonnement og gjenkjøp. MRR = månedlig gjentakende inntekt." delay={0.25} testId="card-kpi-subscriptions" orbId="orb-kpi-subscriptions" onClick={() => nav("woocommerce")} />
                      </KPIGrid>
                    </div>
                  );

                case "system-health":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.27 }} className="pt-4 pb-4 border-b border-stone-200" data-testid="panel-system-health" data-orb-id="orb-panel-system-health">
                        <div className="flex items-center gap-6 text-[11px]">
                          <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">System</span>
                          <span className="flex items-center gap-1.5" data-testid="status-woo"><StatusDot status={systemHealth?.wooSync.status || "inactive"} /><span className="text-stone-600">WooCommerce</span>{systemHealth?.wooSync.ordersPast24h ? <span className="text-stone-400">({systemHealth.wooSync.ordersPast24h} ordre/24t)</span> : null}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-content"><StatusDot status={systemHealth?.contentEngine.status || "inactive"} /><span className="text-stone-600">Innhold</span>{systemHealth?.contentEngine.lastArticle && <span className="text-stone-400 truncate max-w-[120px]">({systemHealth.contentEngine.lastArticle.title})</span>}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-rank"><StatusDot status={systemHealth?.rankTracking.status || "inactive"} /><span className="text-stone-600">Rangering</span>{systemHealth?.rankTracking.lastCheck && <span className="text-stone-400">({new Date(systemHealth.rankTracking.lastCheck).toLocaleDateString("nb-NO")})</span>}</span>
                          <span className="flex items-center gap-1.5" data-testid="status-scheduler"><StatusDot status={systemHealth?.scheduler.status || "ok"} /><span className="text-stone-600">Scheduler</span></span>
                        </div>
                      </motion.div>
                      {systemEvents.length > 0 && (
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="pt-4 pb-5 border-b border-stone-200" data-testid="panel-event-stream">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Siste hendelser</span>
                          </div>
                          <div className="space-y-1">
                            {systemEvents.slice(0, 5).map((event) => (
                              <div key={event.id} className="flex items-center gap-2 text-[11px] py-1" data-testid={`event-${event.id}`}>
                                <span className={`w-1.5 h-1.5 flex-shrink-0 ${event.severity === "error" ? "bg-red-500" : event.severity === "warning" ? "bg-amber-500" : "bg-stone-300"}`} />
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
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <ActionItemsPanel onNavigate={nav} onReviewArticle={onReviewArticle} />
                    </div>
                  );

                case "order-status":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.27 }} className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-order-status-breakdown" data-orb-id="orb-panel-orders">
                        <div className="flex items-center justify-between mb-4">
                          <h3 className="text-sm font-semibold text-stone-900">Ordrestatus</h3>
                          {onNavigate && <button onClick={() => nav("orders")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders">Se alle <ExternalLink size={10} /></button>}
                        </div>
                        <div className="grid grid-cols-3 gap-4">
                          <div className="bg-emerald-50 border border-emerald-100 p-4" data-testid="card-status-godkjent">
                            <div className="flex items-center gap-1.5 mb-2"><span className="w-2 h-2 rounded-full bg-emerald-500" /><span className="text-xs font-semibold text-emerald-800">Godkjent</span><InfoTooltip text="Ordren er godkjent ved import" id="status-godkjent" /></div>
                            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-godkjent-count">{orderStats?.completedOrders || 0}</p>
                            <p className="text-[11px] text-stone-500 mt-1" data-testid="text-status-godkjent-revenue">{formatCurrency(orderStats?.totalRevenue || 0)}</p>
                          </div>
                          <div className="bg-amber-50 border border-amber-100 p-4" data-testid="card-status-venter">
                            <div className="flex items-center gap-1.5 mb-2"><span className="w-2 h-2 rounded-full bg-amber-500" /><span className="text-xs font-semibold text-amber-800">Venter</span><InfoTooltip text="Ordren er mottatt og venter på behandling" id="status-venter" /></div>
                            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-venter-count">{orderStats?.pendingOrders || 0}</p>
                            <p className="text-[11px] text-stone-500 mt-1" data-testid="text-status-venter-revenue">{formatCurrency(orderStats?.pendingRevenue || 0)}</p>
                          </div>
                          <div className="bg-red-50 border border-red-100 p-4" data-testid="card-status-avvist">
                            <div className="flex items-center gap-1.5 mb-2"><span className="w-2 h-2 rounded-full bg-red-500" /><span className="text-xs font-semibold text-red-800">Avvist</span><InfoTooltip text="Ordren ble avvist ved import" id="status-avvist" /></div>
                            <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-status-avvist-count">{orderStats?.cancelledOrders || 0}</p>
                            <p className="text-[11px] text-stone-500 mt-1">{orderStats?.failedOrders || 0} feilet</p>
                          </div>
                        </div>
                      </motion.div>
                    </div>
                  );

                case "goals":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.32 }} className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-goals">
                        <div className="flex items-center justify-between mb-4">
                          <h3 className="text-sm font-semibold text-stone-900">Mål & progresjon</h3>
                          <div className="flex items-center gap-2">
                            {goals.length >= 2 && (
                              <Button variant="ghost" size="sm" onClick={fetchStrategy} disabled={strategyLoading} className="h-7 text-xs text-stone-500 gap-1" data-testid="button-ai-strategy">
                                {strategyLoading ? <RefreshCw size={11} className="animate-spin" /> : <Sparkles size={11} />}
                                Strategiplan
                              </Button>
                            )}
                            <Button variant="ghost" size="sm" onClick={() => { setGoalDialogOpen(true); setGoalDialogMode("choose"); }} className="h-7 text-xs text-stone-500" data-testid="button-add-goal">
                              <Plus size={12} className="mr-1" /> Nytt mål
                            </Button>
                          </div>
                        </div>
                        {aiError && (
                          <div className="flex items-center justify-between px-3 py-2 mb-3 border border-red-200 bg-red-50 text-red-700 text-[11px]">
                            <span>{aiError}</span>
                            <button onClick={() => setAiError(null)} className="text-red-400 hover:text-red-600"><X size={12} /></button>
                          </div>
                        )}
                        {goals.length === 0 ? (
                          <div className="flex items-center justify-between" data-testid="panel-goals-empty">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><Target size={14} className="text-stone-500" /></div>
                              <div>
                                <p className="text-sm font-medium text-stone-700">Sett mål</p>
                                <p className="text-[11px] text-stone-500">Definer mål manuelt eller la AI foreslå basert på data</p>
                              </div>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => { setGoalDialogOpen(true); setGoalDialogMode("choose"); }} className="text-xs border-stone-200 text-stone-600 h-8" data-testid="button-add-goal-first">
                              <Plus size={12} className="mr-1" /> Opprett mål
                            </Button>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {goals.map((goal) => {
                              const currentVal = goalCurrentValues[goal.metric] ?? goal.currentValue ?? 0;
                              const progress = goal.targetValue > 0 ? Math.min((currentVal / goal.targetValue) * 100, 100) : 0;
                              const pace = paceStatus(goal, currentVal);
                              const isExpanded = expandedGoalId === goal.id;
                              const analysis = goalAnalyses[goal.id];
                              const isAnalyzing = analyzingGoalId === goal.id;
                              return (
                                <div key={goal.id} className="border border-stone-200 bg-white" data-testid={`goal-${goal.id}`}>
                                  <div className="p-3 cursor-pointer" onClick={() => setExpandedGoalId(isExpanded ? null : goal.id)}>
                                    <div className="flex items-center justify-between mb-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <Target size={13} className="text-stone-400 shrink-0" />
                                        <span className="text-[13px] font-medium text-stone-800 truncate">{goal.name}</span>
                                        {goal.aiSuggested && <span className="text-[9px] px-1.5 py-0.5 bg-stone-100 text-stone-500 shrink-0">AI</span>}
                                        {goal.category && goal.category !== "custom" && <span className="text-[9px] px-1.5 py-0.5 bg-stone-50 text-stone-400 shrink-0">{categoryLabels[goal.category] || goal.category}</span>}
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        {pace && <span className={`text-[10px] px-1.5 py-0.5 ${pace.bg} ${pace.color} font-medium`}>{pace.label}</span>}
                                        {pace && <span className="text-[10px] text-stone-400 tabular-nums">{pace.daysLeft}d igjen</span>}
                                        <button onClick={(e) => { e.stopPropagation(); deleteGoalMutation.mutate(goal.id); }} className="text-stone-300 hover:text-red-500 transition-colors" data-testid={`button-delete-goal-${goal.id}`}><Trash2 size={12} /></button>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-3 mb-1.5">
                                      <div className="flex-1 h-2 bg-stone-100 overflow-hidden relative">
                                        {goal.milestones && goal.milestones.length > 0 && goal.milestones.map((ms, i) => {
                                          const msPos = goal.targetValue > 0 ? (ms.value / goal.targetValue) * 100 : 0;
                                          return <div key={i} className="absolute top-0 bottom-0 w-px bg-stone-300" style={{ left: `${msPos}%` }} title={ms.label} />;
                                        })}
                                        <div className={`h-full transition-all duration-500 ${progress >= 100 ? "bg-emerald-500" : progress >= 50 ? "bg-[#D4AF37]" : "bg-stone-300"}`} style={{ width: `${progress}%` }} />
                                      </div>
                                      <span className="text-[11px] text-stone-600 tabular-nums font-medium shrink-0 w-10 text-right">{Math.round(progress)}%</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                      <span className="text-[11px] text-stone-500">{metricLabels[goal.metric] || goal.metric}: {formatMetricValue(goal.metric, currentVal)} / {formatMetricValue(goal.metric, goal.targetValue)}</span>
                                      {goal.deadline && <span className="text-[10px] text-stone-400">Frist: {format(new Date(goal.deadline), "d. MMM yyyy", { locale: nb })}</span>}
                                    </div>
                                  </div>
                                  {isExpanded && (
                                    <div className="border-t border-stone-100 p-3 bg-stone-50/50 space-y-3">
                                      {goal.description && <p className="text-[12px] text-stone-600">{goal.description}</p>}
                                      <div className="flex items-center gap-2">
                                        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); analyzeGoal(goal.id); }} disabled={isAnalyzing} className="h-7 text-[11px] border-stone-200 text-stone-600 gap-1" data-testid={`button-analyze-goal-${goal.id}`}>
                                          {isAnalyzing ? <RefreshCw size={11} className="animate-spin" /> : <Sparkles size={11} />}
                                          {analysis ? "Oppdater analyse" : "AI-analyse"}
                                        </Button>
                                      </div>
                                      {analysis && (
                                        <div className="space-y-2.5">
                                          <div className="flex items-center gap-2 mb-2">
                                            <span className={`text-[11px] font-medium px-2 py-0.5 ${analysis.status === "ahead" ? "bg-emerald-50 text-emerald-700" : analysis.status === "on_track" ? "bg-emerald-50 text-emerald-600" : analysis.status === "behind" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600"}`}>{analysis.statusLabel}</span>
                                            {analysis.daysRemaining !== null && <span className="text-[10px] text-stone-400">{analysis.daysRemaining} dager igjen</span>}
                                          </div>
                                          <p className="text-[12px] text-stone-600 leading-relaxed">{analysis.summary}</p>
                                          <p className="text-[11px] text-stone-500 italic">{analysis.forecast}</p>
                                          {analysis.weeklyTarget && <div className="flex items-center gap-1.5 text-[11px] text-stone-600"><Clock size={11} className="text-stone-400" /><span>Ukentlig mål: {analysis.weeklyTarget}</span></div>}
                                          {analysis.tactics && analysis.tactics.length > 0 && (
                                            <div>
                                              <p className="text-[11px] font-medium text-stone-700 mb-1.5">Anbefalte tiltak</p>
                                              <div className="space-y-1.5">
                                                {analysis.tactics.map((tactic, i) => (
                                                  <div key={i} className="flex items-start gap-2 text-[11px]">
                                                    <span className={`shrink-0 mt-0.5 w-1.5 h-1.5 rounded-full ${tactic.priority === "high" ? "bg-red-400" : tactic.priority === "medium" ? "bg-amber-400" : "bg-stone-300"}`} />
                                                    <div className="min-w-0"><span className="font-medium text-stone-700">{tactic.title}</span><span className="text-stone-500 ml-1">{tactic.description}</span></div>
                                                  </div>
                                                ))}
                                              </div>
                                            </div>
                                          )}
                                          {analysis.risks && analysis.risks.length > 0 && (
                                            <div>
                                              <p className="text-[11px] font-medium text-stone-700 mb-1">Risikoer</p>
                                              {analysis.risks.map((risk, i) => (<div key={i} className="flex items-start gap-1.5 text-[11px] text-stone-500"><AlertCircle size={10} className="text-stone-400 mt-0.5 shrink-0" /><span>{risk}</span></div>))}
                                            </div>
                                          )}
                                        </div>
                                      )}
                                      {goal.tactics && goal.tactics.length > 0 && !analysis && (
                                        <div>
                                          <p className="text-[11px] font-medium text-stone-700 mb-1.5">Tiltak</p>
                                          <div className="space-y-1">
                                            {goal.tactics.map((tactic, i) => (
                                              <div key={i} className="flex items-start gap-2 text-[11px]">
                                                <span className={`shrink-0 mt-0.5 w-1.5 h-1.5 rounded-full ${tactic.priority === "high" ? "bg-red-400" : tactic.priority === "medium" ? "bg-amber-400" : "bg-stone-300"}`} />
                                                <div><span className="font-medium text-stone-700">{tactic.title}</span>{tactic.description && <span className="text-stone-500 ml-1">{tactic.description}</span>}</div>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                      {goal.milestones && goal.milestones.length > 0 && (
                                        <div>
                                          <p className="text-[11px] font-medium text-stone-700 mb-1">Milepæler</p>
                                          <div className="flex items-center gap-3">
                                            {goal.milestones.map((ms, i) => {
                                              const reached = currentVal >= ms.value;
                                              return (<div key={i} className="flex items-center gap-1 text-[10px]">{reached ? <CheckCircle2 size={10} className="text-emerald-500" /> : <div className="w-2.5 h-2.5 border border-stone-300 rounded-full" />}<span className={reached ? "text-emerald-600" : "text-stone-400"}>{ms.label}</span></div>);
                                            })}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </motion.div>
                    </div>
                  );

                case "traffic-sources":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="pt-8 pb-6 border-b border-stone-200">
                        <div className="flex items-center justify-between mb-5">
                          <div>
                            <h3 className="text-sm font-semibold text-stone-900">Trafikkilder</h3>
                            <p className="text-[11px] text-stone-500 mt-0.5">Kilde &rarr; sesjoner &rarr; konverteringer &rarr; omsetning</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <Button variant="ghost" size="sm" onClick={() => setConvSettingsOpen(true)} className="h-7 w-7 p-0 text-stone-500 hover:text-stone-600" data-testid="button-conv-settings"><Settings2 size={14} /></Button>
                            {sourceAttribution && <DeviceDonut data={sourceAttribution} />}
                          </div>
                        </div>
                        {sourceAttribution ? <SourceAttributionTable data={sourceAttribution} /> : <EmptyState icon={Globe} title="Ingen kildedata" description="Trafikkilder vises her når besøkende ankommer" />}
                      </motion.div>
                    </div>
                  );

                case "trends-funnel":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="lg:col-span-3" data-testid="card-chart-trends" data-orb-id="orb-chart-trend">
                          <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-semibold text-stone-900">Trafikk & konverteringer</h3>
                            <div className="flex items-center gap-4 text-[11px] text-stone-500">
                              <span className="flex items-center gap-1.5"><span className="w-4 h-[2px] bg-stone-400 inline-block" />Sidevisninger</span>
                              <span className="flex items-center gap-1.5"><span className="w-4 h-[2px] bg-[#D4AF37] inline-block" />Konverteringer</span>
                            </div>
                          </div>
                          <TrendsChart data={dailyTrends || []} />
                        </motion.div>
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="lg:col-span-2">
                          <h3 className="text-sm font-semibold text-stone-900 mb-4">Konverteringstrakt</h3>
                          {funnelStats ? <FunnelVisual funnel={funnelStats} /> : <EmptyState icon={Activity} title="Ingen trakt-data" description="Konverteringstrakten vises etter brukeraktivitet" />}
                        </motion.div>
                      </div>
                    </div>
                  );

                case "journeys":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="pt-8 pb-6 border-b border-stone-200">
                        <div className="flex items-center justify-between mb-5">
                          <h3 className="text-sm font-semibold text-stone-900">Kjøpsbaner & kundejourney</h3>
                          {onNavigate && <button onClick={() => nav("orders")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-orders-journey">Se ordre <ExternalLink size={10} /></button>}
                        </div>
                        {purchaseJourneys ? <JourneyFlow journeys={purchaseJourneys} /> : <EmptyState icon={MapPin} title="Ingen kjøpsbaner" description="Vises etter fullførte kjøp" />}
                      </motion.div>
                    </div>
                  );

                case "quick-actions":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
                      <div className="grid lg:grid-cols-5 gap-8 pt-8 pb-6 border-b border-stone-200">
                        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }} className="lg:col-span-3" data-testid="section-quick-actions">
                          <h3 className="text-sm font-semibold text-stone-900 mb-4">Hurtighandlinger</h3>
                          <div className="space-y-0.5">
                            {[
                              { label: "Ny artikkel", desc: "AI-generert innhold", tab: "generate", icon: Sparkles, iconBg: "bg-amber-50", iconColor: "text-[#D4AF37]" },
                              { label: "Se ordre", desc: `${orderStats?.totalOrders || 0} totalt`, tab: "orders", icon: ShoppingBag, iconBg: "bg-emerald-50", iconColor: "text-emerald-600" },
                              { label: "Innholdspipeline", desc: "Planlegg & produser", tab: "pipeline", icon: Layers, iconBg: "bg-stone-100", iconColor: "text-stone-600" },
                              { label: "Full analyse", desc: "Detaljerte data", tab: "analytics", icon: BarChart3, iconBg: "bg-stone-100", iconColor: "text-stone-600" },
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
                            <h3 className="text-sm font-semibold text-stone-900">Innholdsstatus</h3>
                            {onNavigate && <button onClick={() => nav("articles")} className="text-[11px] text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors font-medium" data-testid="link-articles">Alle artikler <ExternalLink size={10} /></button>}
                          </div>
                          <div className="space-y-3">
                            <div className="flex items-center justify-between py-2 border-b border-stone-100"><span className="text-[13px] text-stone-600 flex items-center gap-2"><span className="w-2 h-2 bg-emerald-500 animate-pulse" />Publisert</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{publishedCount}</span></div>
                            <div className="flex items-center justify-between py-2 border-b border-stone-100"><span className="text-[13px] text-stone-600 flex items-center gap-2"><span className="w-2 h-2 bg-stone-300" />Utkast</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.filter(a => a.status === "draft").length || 0}</span></div>
                            <div className="flex items-center justify-between py-2 border-b border-stone-100"><span className="text-[13px] text-stone-600 flex items-center gap-2"><span className="w-2 h-2 bg-amber-500" />Planlagt</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.filter(a => a.scheduledAt && new Date(a.scheduledAt) > new Date()).length || 0}</span></div>
                            <div className="flex items-center justify-between py-2"><span className="text-[13px] text-stone-600">Totalt</span><span className="text-[13px] font-bold text-stone-900 tabular-nums">{articles?.length || 0}</span></div>
                          </div>
                        </motion.div>
                      </div>
                    </div>
                  );

                case "ai-recommendations":
                  return (
                    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-emerald-300 ring-offset-2" : ""}`}>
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
                    </div>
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

      <Dialog open={convSettingsOpen} onOpenChange={setConvSettingsOpen}>
        <DialogContent className="max-w-md bg-white text-stone-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-stone-900">Konverteringsdefinisjoner</DialogTitle>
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

      <Dialog open={goalDialogOpen} onOpenChange={(open) => { setGoalDialogOpen(open); if (!open) { setGoalDialogMode("choose"); setAiSuggestions([]); } }}>
        <DialogContent className="max-w-md bg-white text-stone-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-stone-900">
              {goalDialogMode === "choose" ? "Nytt mål" : goalDialogMode === "ai" ? "AI-foreslåtte mål" : "Opprett mål manuelt"}
            </DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              {goalDialogMode === "choose" ? "Velg hvordan du vil opprette mål." : goalDialogMode === "ai" ? "Basert på nåværende data og ytelse." : "Definer mål, metrikk og frist."}
            </DialogDescription>
          </DialogHeader>

          {goalDialogMode === "choose" && (
            <div className="grid grid-cols-2 gap-3 py-3">
              <button onClick={() => setGoalDialogMode("manual")}
                className="border border-stone-200 p-4 text-left hover:border-stone-400 transition-colors"
                data-testid="button-goal-manual">
                <Target size={16} className="text-stone-500 mb-2" />
                <p className="text-[13px] font-medium text-stone-800">Sett mål selv</p>
                <p className="text-[11px] text-stone-500 mt-1">Velg metrikk, målverdi og frist</p>
              </button>
              <button onClick={() => { setGoalDialogMode("ai"); fetchAiSuggestions(); }}
                className="border border-stone-200 p-4 text-left hover:border-[#D4AF37] transition-colors"
                data-testid="button-goal-ai">
                <Sparkles size={16} className="text-[#D4AF37] mb-2" />
                <p className="text-[13px] font-medium text-stone-800">AI-forslag</p>
                <p className="text-[11px] text-stone-500 mt-1">La AI analysere data og foreslå mål</p>
              </button>
            </div>
          )}

          {goalDialogMode === "manual" && (
            <div className="space-y-3 py-3">
              <div>
                <label className="text-xs font-medium text-stone-600">Navn</label>
                <Input value={newGoal.name} onChange={(e) => setNewGoal(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="f.eks. Omsetning mars" className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-name" />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Kategori</label>
                <select value={newGoal.category} onChange={(e) => setNewGoal(prev => ({ ...prev, category: e.target.value }))}
                  className="w-full h-8 text-sm border border-stone-200 px-2 mt-1 bg-white text-stone-900" data-testid="select-goal-category">
                  <option value="revenue">Inntekt</option>
                  <option value="traffic">Trafikk</option>
                  <option value="conversion">Konvertering</option>
                  <option value="content">Innhold</option>
                  <option value="growth">Vekst</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Måling</label>
                <select value={newGoal.metric} onChange={(e) => setNewGoal(prev => ({ ...prev, metric: e.target.value }))}
                  className="w-full h-8 text-sm border border-stone-200 px-2 mt-1 bg-white text-stone-900" data-testid="select-goal-metric">
                  <optgroup label="Inntekt">
                    <option value="revenue">Omsetning (kr)</option>
                    <option value="orders">Antall ordrer</option>
                    <option value="avg_order_value">Snitt ordreverdi (kr)</option>
                  </optgroup>
                  <optgroup label="Trafikk">
                    <option value="visitors">Besøkende</option>
                    <option value="page_views">Sidevisninger</option>
                    <option value="organic_traffic">Organisk trafikk</option>
                  </optgroup>
                  <optgroup label="Konvertering">
                    <option value="conversions">Konverteringer</option>
                    <option value="conversion_rate">Konverteringsrate (%)</option>
                  </optgroup>
                  <optgroup label="Innhold">
                    <option value="articles">Publiserte artikler</option>
                    <option value="seo_score">SEO-score</option>
                    <option value="content_velocity">Innholdstempo</option>
                  </optgroup>
                  <optgroup label="Vekst">
                    <option value="ltv">Livstidsverdi (kr)</option>
                    <option value="repeat_rate">Gjenkjøpsrate (%)</option>
                  </optgroup>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Målverdi</label>
                <Input type="number" value={newGoal.targetValue}
                  onChange={(e) => setNewGoal(prev => ({ ...prev, targetValue: e.target.value }))}
                  placeholder="f.eks. 50000" className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-target" />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Frist (valgfritt)</label>
                <Input type="date" value={newGoal.deadline}
                  onChange={(e) => setNewGoal(prev => ({ ...prev, deadline: e.target.value }))}
                  className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-deadline" />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600">Beskrivelse (valgfritt)</label>
                <Input value={newGoal.description}
                  onChange={(e) => setNewGoal(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Kort beskrivelse av målet" className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-description" />
              </div>
            </div>
          )}

          {goalDialogMode === "ai" && (
            <div className="py-3 space-y-3">
              {aiSuggestLoading ? (
                <div className="flex items-center justify-center py-8 gap-2 text-stone-500">
                  <RefreshCw size={14} className="animate-spin" />
                  <span className="text-sm">Analyserer data...</span>
                </div>
              ) : aiSuggestions.length === 0 ? (
                <div className="text-center py-8">
                  {aiSuggestError ? (
                    <>
                      <AlertCircle size={16} className="mx-auto text-red-400 mb-2" />
                      <p className="text-sm text-red-600">{aiSuggestError}</p>
                    </>
                  ) : (
                    <p className="text-sm text-stone-500">Ingen forslag tilgjengelig</p>
                  )}
                  <Button variant="outline" size="sm" onClick={fetchAiSuggestions} className="mt-2 text-xs">
                    Prøv igjen
                  </Button>
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {aiSuggestions.map((suggestion, i) => (
                    <div key={i} className="border border-stone-200 p-3 hover:border-stone-300 transition-colors" data-testid={`ai-suggestion-${i}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-stone-800">{suggestion.name}</p>
                          <p className="text-[11px] text-stone-500 mt-0.5">
                            {metricLabels[suggestion.metric] || suggestion.metric}: {formatMetricValue(suggestion.metric, suggestion.targetValue)}
                            {suggestion.deadline && ` · Frist: ${format(new Date(suggestion.deadline), "d. MMM", { locale: nb })}`}
                          </p>
                          {suggestion.description && (
                            <p className="text-[11px] text-stone-500 mt-1">{suggestion.description}</p>
                          )}
                        </div>
                        <Button size="sm" variant="outline" className="shrink-0 h-7 text-[11px] border-stone-200 text-stone-600"
                          disabled={createGoalMutation.isPending}
                          onClick={() => createGoalMutation.mutate({
                            name: suggestion.name, metric: suggestion.metric, targetValue: String(suggestion.targetValue),
                            category: suggestion.category, period: suggestion.period, deadline: suggestion.deadline,
                            description: suggestion.description, aiSuggested: true,
                            tactics: suggestion.tactics, milestones: suggestion.milestones,
                          })}
                          data-testid={`button-accept-suggestion-${i}`}>
                          <Plus size={10} className="mr-1" /> Legg til
                        </Button>
                      </div>
                      {suggestion.tactics && suggestion.tactics.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-stone-100">
                          {suggestion.tactics.slice(0, 2).map((t, j) => (
                            <div key={j} className="flex items-start gap-1.5 text-[10px] text-stone-500">
                              <span className={`mt-0.5 w-1 h-1 rounded-full shrink-0 ${t.priority === "high" ? "bg-red-400" : t.priority === "medium" ? "bg-amber-400" : "bg-stone-300"}`} />
                              <span>{t.title}</span>
                            </div>
                          ))}
                          {suggestion.tactics.length > 2 && (
                            <p className="text-[10px] text-stone-400 mt-0.5">+{suggestion.tactics.length - 2} flere tiltak</p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            {goalDialogMode !== "choose" && (
              <Button variant="ghost" size="sm" onClick={() => { setGoalDialogMode("choose"); setAiSuggestions([]); }} className="mr-auto text-xs text-stone-500">
                Tilbake
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setGoalDialogOpen(false)}>
              {goalDialogMode === "ai" ? "Lukk" : "Avbryt"}
            </Button>
            {goalDialogMode === "manual" && (
              <Button size="sm" onClick={() => createGoalMutation.mutate({
                ...newGoal, deadline: newGoal.deadline || undefined, description: newGoal.description || undefined,
              })}
                disabled={!newGoal.name || !newGoal.targetValue || createGoalMutation.isPending}
                className="bg-[#D4AF37] hover:bg-[#B4941F] text-white" data-testid="button-create-goal">
                {createGoalMutation.isPending ? "Oppretter..." : "Opprett"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={strategyOpen} onOpenChange={setStrategyOpen}>
        <DialogContent className="max-w-lg bg-white text-stone-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-stone-900">AI Strategiplan</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              Helhetlig analyse og handlingsplan basert på alle aktive mål.
            </DialogDescription>
          </DialogHeader>
          {strategyPlan && (
            <div className="space-y-4 py-3 max-h-[60vh] overflow-y-auto">
              <div>
                <p className="text-[12px] text-stone-700 leading-relaxed">{strategyPlan.overallStatus}</p>
              </div>

              {strategyPlan.synergies.length > 0 && (
                <div>
                  <p className="text-[11px] font-medium text-stone-800 mb-1.5">Synergier mellom mål</p>
                  {strategyPlan.synergies.map((s, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-[11px] text-stone-600 mb-1">
                      <Zap size={10} className="text-[#D4AF37] mt-0.5 shrink-0" />
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
              )}

              {strategyPlan.prioritizedActions.length > 0 && (
                <div>
                  <p className="text-[11px] font-medium text-stone-800 mb-1.5">Prioriterte handlinger</p>
                  <div className="space-y-2">
                    {strategyPlan.prioritizedActions.map((action, i) => (
                      <div key={i} className="border border-stone-100 p-2.5">
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${action.priority === "high" ? "bg-red-400" : action.priority === "medium" ? "bg-amber-400" : "bg-stone-300"}`} />
                          <span className="text-[12px] font-medium text-stone-700">{action.title}</span>
                          <span className="text-[9px] px-1.5 py-0.5 bg-stone-50 text-stone-400 ml-auto">{action.timeframe}</span>
                        </div>
                        <p className="text-[11px] text-stone-500">{action.description}</p>
                        <p className="text-[10px] text-stone-400 mt-1">Påvirker: {action.impact}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {strategyPlan.weeklyPlan.length > 0 && (
                <div>
                  <p className="text-[11px] font-medium text-stone-800 mb-1.5">Ukesplan</p>
                  <div className="space-y-2">
                    {strategyPlan.weeklyPlan.map((week, i) => (
                      <div key={i} className="border-l-2 border-stone-200 pl-3">
                        <p className="text-[11px] font-medium text-stone-700">{week.week}: {week.focus}</p>
                        <div className="mt-1 space-y-0.5">
                          {week.actions.map((a, j) => (
                            <p key={j} className="text-[10px] text-stone-500">• {a}</p>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {strategyPlan.risks.length > 0 && (
                <div>
                  <p className="text-[11px] font-medium text-stone-800 mb-1">Risikoer</p>
                  {strategyPlan.risks.map((r, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-[11px] text-stone-500 mb-1">
                      <AlertCircle size={10} className="text-stone-400 mt-0.5 shrink-0" />
                      <span>{r}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setStrategyOpen(false)}>Lukk</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
