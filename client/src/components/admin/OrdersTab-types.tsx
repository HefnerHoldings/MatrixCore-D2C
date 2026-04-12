import {
  CheckCircle,
  Clock,
  Loader2,
  Truck,
  XCircle,
} from "lucide-react";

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

export const statusConfig: Record<string, { label: string; color: string; bgColor: string }> = {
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

export const pipelineSteps = [
  { key: "pending", label: "Venter", color: "#EAB308", icon: Clock },
  { key: "processing", label: "Behandles", color: "#78716C", icon: Loader2 },
  { key: "shipped", label: "Sendt", color: "#57534E", icon: Truck },
  { key: "completed", label: "Fullført", color: "#22C55E", icon: CheckCircle },
  { key: "failed", label: "Feilet", color: "#EF4444", icon: XCircle },
];

export const funnelStepLabels: Record<string, string> = {
  landing: "Landing",
  product_view: "Produktvisning",
  checkout_start: "Startet bestilling",
  checkout_complete: "Fullført kjøp",
};

export function formatCurrency(num: number) {
  return num.toLocaleString("nb-NO") + " kr";
}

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
