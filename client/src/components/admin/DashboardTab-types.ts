import { formatCurrency } from "@/lib/admin-utils";
import { fmt } from "./shared/formatters";

export interface AnalyticsOverview {
  totalPageViews: number;
  uniqueVisitors: number;
  totalConversions: number;
  conversionRate: number;
  topSources: { source: string; count: number }[];
  topPages: { url: string; count: number }[];
}

export interface OrderStats {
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

export interface ArticleSummary {
  id: string;
  title: string;
  status: string;
  views: number;
  publishedAt: string | null;
  scheduledAt: string | null;
}

export interface AiRecommendation {
  id: string;
  section: string;
  type: string;
  priority: string;
  title: string;
  description: string;
  status: string;
  impact: string;
}

export interface ComparisonStats {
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

export interface SystemHealth {
  wooSync: { status: string; lastSync: string | null; ordersPast24h: number };
  contentEngine: { status: string; lastArticle: { title: string; publishedAt: string } | null };
  rankTracking: { status: string; lastCheck: string | null };
  scheduler: { status: string };
}

export interface SystemEvent {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  severity: string;
  createdAt: string;
}

export interface GoalTactic {
  title: string;
  description: string;
  status: string;
  priority: string;
}

export interface GoalMilestone {
  value: number;
  label: string;
  reached: boolean;
}

export interface DashboardGoal {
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

export interface AiGoalSuggestion {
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

export interface AiGoalAnalysis {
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

export interface AiStrategyPlan {
  overallStatus: string;
  synergies: string[];
  prioritizedActions: Array<{ title: string; description: string; impact: string; priority: string; timeframe: string }>;
  weeklyPlan: Array<{ week: string; focus: string; actions: string[] }>;
  risks: string[];
}

export interface ActionItem {
  id: string;
  title: string;
  slug?: string;
  createdAt: string;
  updatedAt?: string;
  categoryId?: string;
}

export interface FraudActionItem {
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

export interface ContentPlanActionItem {
  id: string;
  month: number;
  year: number;
  status: string;
  totalArticles: number;
  createdAt: string;
}

export interface ActionItemsData {
  pendingReviewArticles: ActionItem[];
  fraudHeldOrders: FraudActionItem[];
  pendingContentPlans?: ContentPlanActionItem[];
}

export const MONTH_NAMES = ["", "Januar", "Februar", "Mars", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Desember"];

export type WidgetId = "kpi" | "system-health" | "action-items" | "order-status" | "goals" | "traffic-sources" | "trends-funnel" | "journeys" | "quick-actions" | "ai-recommendations" | "autopilot";

export const WIDGET_LABELS: Record<WidgetId, string> = {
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
  "autopilot": "Ukentlig Autopilot",
};

export const DEFAULT_WIDGET_ORDER: WidgetId[] = [
  "kpi", "system-health", "action-items", "order-status", "goals",
  "traffic-sources", "trends-funnel", "journeys", "quick-actions", "ai-recommendations", "autopilot",
];

export interface DashboardLayout {
  order: WidgetId[];
  hidden: WidgetId[];
}

export const DEFAULT_LAYOUT: DashboardLayout = {
  order: [...DEFAULT_WIDGET_ORDER],
  hidden: [],
};

export interface DashboardTabProps {
  onNavigate?: (tab: string, filter?: any) => void;
  onReviewArticle?: (articleId: string) => void;
}

export const metricLabels: Record<string, string> = {
  revenue: "Omsetning", orders: "Ordrer", visitors: "Besøkende", conversions: "Konverteringer",
  articles: "Artikler", conversion_rate: "Konv.rate", avg_order_value: "Snitt ordreverdi",
  repeat_rate: "Gjenkjøpsrate", organic_traffic: "Organisk trafikk", seo_score: "SEO-score",
  content_velocity: "Innholdstempo", page_views: "Sidevisninger", cancellation_rate: "Kanselleringsrate",
};

export const metricUnits: Record<string, string> = {
  revenue: "kr", avg_order_value: "kr", cancellation_rate: "%", conversion_rate: "%", repeat_rate: "%", seo_score: "%",
};

export const categoryLabels: Record<string, string> = {
  revenue: "Inntekt", traffic: "Trafikk", conversion: "Konvertering", content: "Innhold", growth: "Vekst", custom: "Egendefinert",
};

export const formatMetricValue = (metric: string, value: number) => {
  if (metricUnits[metric] === "kr") return formatCurrency(value);
  if (metricUnits[metric] === "%") return `${Math.round(value * 10) / 10}%`;
  return fmt(value);
};

export const paceStatus = (goal: DashboardGoal, currentVal: number) => {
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
