import {
  CheckCircle,
  Clock,
  Loader2,
  Truck,
  XCircle,
} from "lucide-react";
import {
  ORDER_STATUS_META,
  getOrderStatusMeta,
  FUNNEL_STEP_LABELS,
} from "@shared/admin-labels";

export interface Order {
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
  // Task #301 — adferdsmotor (composite fraud-score + signaturer som slo til).
  compositeFraudScore?: number | null;
  signatureMatchIds?: string[] | null;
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

export interface ChannelQualityItem {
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

export interface CampaignItem {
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

export interface CustomerJourney {
  order: Order;
  pageViews: { id: string; url: string; title: string | null; duration: number | null; createdAt: string }[];
  funnelEvents: { id: string; step: string; page: string | null; createdAt: string }[];
  session: { device: string | null; browser: string | null; firstSeen: string; referrer: string | null } | null;
  timeToConvert: number | null;
}

/**
 * Status-konfigurasjon for ordre-badges.
 * Labels og beskrivelser hentes fra @shared/admin-labels (sentralisert).
 * Farger holdes lokalt fordi de matcher admin-stones design-tokens.
 */
export const statusConfig: Record<string, { label: string; color: string; bgColor: string; description: string }> = Object.fromEntries(
  Object.entries(ORDER_STATUS_META).map(([key, meta]) => [
    key,
    {
      label: meta.label,
      color: meta.color,
      bgColor: meta.bgColor,
      description: meta.description,
    },
  ]),
);

export const pipelineSteps = [
  { key: "pending", label: ORDER_STATUS_META.pending.label, color: "#EAB308", icon: Clock },
  { key: "processing", label: ORDER_STATUS_META.processing.label, color: "#3B82F6", icon: Loader2 },
  { key: "shipped", label: ORDER_STATUS_META.shipped.label, color: "#57534E", icon: Truck },
  { key: "completed", label: ORDER_STATUS_META.completed.label, color: "#22C55E", icon: CheckCircle },
  { key: "failed", label: ORDER_STATUS_META.failed.label, color: "#EF4444", icon: XCircle },
];

export const funnelStepLabels = FUNNEL_STEP_LABELS;


export function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatDateTime(dateStr: string) {
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString("nb-NO", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function shortenUrl(url: string) {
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

export function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}t ${mins}m`;
}

export function getStatusBadge(status: string | null) {
  const config = statusConfig[status || "pending"] || statusConfig.pending;
  return (
    <span className={`px-2 py-1 text-xs font-medium ${config.bgColor} ${config.color}`}>
      {config.label}
    </span>
  );
}
