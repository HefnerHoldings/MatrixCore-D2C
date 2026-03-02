import { useState, useMemo } from "react";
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
} from "lucide-react";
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

interface CustomerJourney {
  order: Order;
  pageViews: { id: string; url: string; title: string | null; duration: number | null; createdAt: string }[];
  funnelEvents: { id: string; step: string; page: string | null; createdAt: string }[];
  session: { device: string | null; browser: string | null; firstSeen: string; referrer: string | null } | null;
  timeToConvert: number | null;
}

const statusConfig: Record<string, { label: string; color: string; bgColor: string }> = {
  pending: { label: "Venter", color: "text-yellow-700", bgColor: "bg-yellow-100" },
  processing: { label: "Behandles", color: "text-blue-700", bgColor: "bg-blue-100" },
  shipped: { label: "Sendt", color: "text-indigo-700", bgColor: "bg-indigo-100" },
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
  { key: "processing", label: "Behandles", color: "#3B82F6", icon: Loader2 },
  { key: "shipped", label: "Sendt", color: "#6366F1", icon: Truck },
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
    <span className={`px-2 py-1 rounded-full text-xs font-medium ${config.bgColor} ${config.color}`}>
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
            <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-customer-info">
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

            <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-attribution-info">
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

          <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-customer-journey">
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
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800 flex items-center gap-2" data-testid="panel-time-to-convert">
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
                              : "border-blue-400 bg-blue-50"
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
                                <Eye size={10} className="inline mr-1 text-blue-400" />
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

export function OrdersTab({ initialSearch }: { initialSearch?: string }) {
  const [days, setDays] = useState(30);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchFilter, setSearchFilter] = useState(initialSearch || "");
  const PAGE_SIZE = 20;
  const queryClient = useQueryClient();
  const { toast } = useToast();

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
    if (!searchFilter.trim()) return orders;
    const q = searchFilter.toLowerCase();
    return orders.filter(o =>
      `${o.firstName} ${o.lastName}`.toLowerCase().includes(q) ||
      o.email?.toLowerCase().includes(q) ||
      o.phone?.toLowerCase().includes(q) ||
      o.wooOrderId?.toLowerCase().includes(q)
    );
  }, [orders, searchFilter]);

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
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Ordreadministrasjon</h2>
        <div className="flex items-center gap-2">
          <span className="text-sm text-stone-500">Periode:</span>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              onClick={() => { setDays(d); setCurrentPage(1); }}
              className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                days === d
                  ? "bg-[#D4AF37] text-black font-medium"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
              data-testid={`button-orders-period-${d}`}
            >
              {d} dager
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="bg-white rounded-xl p-6 shadow-sm"
          data-testid="card-orders-total"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-stone-500 text-sm flex items-center gap-1">Totalt antall ordre <InfoTooltip text="Alle registrerte ordrer i valgt periode, uavhengig av status." /></span>
            <ShoppingCart size={20} className="text-[#D4AF37]" />
          </div>
          <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-orders-total">
            {orderStats?.totalOrders?.toLocaleString("nb-NO") || 0}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-white rounded-xl p-6 shadow-sm"
          data-testid="card-orders-completed"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-stone-500 text-sm flex items-center gap-1">Vellykkede ordre <InfoTooltip text="Ordrer med status fullført eller godkjent i WooCommerce." /></span>
            <CheckCircle size={20} className="text-green-500" />
          </div>
          <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-orders-completed">
            {orderStats?.completedOrders?.toLocaleString("nb-NO") || 0}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-white rounded-xl p-6 shadow-sm"
          data-testid="card-orders-revenue"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-stone-500 text-sm flex items-center gap-1">Omsetning <InfoTooltip text="Samlet omsetning fra alle ordrer i perioden, i kroner (NOK)." /></span>
            <TrendingUp size={20} className="text-purple-500" />
          </div>
          <p className="text-3xl font-bold text-[#1C1C1C]" data-testid="text-orders-revenue">
            {formatCurrency(orderStats?.totalRevenue || 0)}
          </p>
        </motion.div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8" data-testid="panel-order-status-breakdown">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-emerald-50 border border-emerald-100 rounded-xl p-5"
          data-testid="card-status-godkjent"
        >
          <div className="flex items-center gap-1.5 mb-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span className="text-sm font-semibold text-emerald-800">Godkjent</span>
            <InfoTooltip text="Ordren er godkjent ved import — kunden hadde ingen sperrer (aktivt abo, kreditsperre, uønsket kunde) og bestillingen er aktivert" id="orders-status-godkjent" />
          </div>
          <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-status-godkjent-count">
            {orderStats?.completedOrders?.toLocaleString("nb-NO") || 0}
          </p>
          <p className="text-xs text-stone-500 mt-1" data-testid="text-status-godkjent-revenue">
            {formatCurrency(orderStats?.totalRevenue || 0)}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="bg-amber-50 border border-amber-100 rounded-xl p-5"
          data-testid="card-status-venter"
        >
          <div className="flex items-center gap-1.5 mb-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span className="text-sm font-semibold text-amber-800">Venter</span>
            <InfoTooltip text="Ordren er mottatt og venter på behandling og validering mot kundelister" id="orders-status-venter" />
          </div>
          <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-status-venter-count">
            {orderStats?.pendingOrders?.toLocaleString("nb-NO") || 0}
          </p>
          <p className="text-xs text-stone-500 mt-1" data-testid="text-status-venter-revenue">
            {formatCurrency(orderStats?.pendingRevenue || 0)}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-red-50 border border-red-100 rounded-xl p-5"
          data-testid="card-status-avvist"
        >
          <div className="flex items-center gap-1.5 mb-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
            <span className="text-sm font-semibold text-red-800">Avvist</span>
            <InfoTooltip text="Ordren ble avvist ved import — f.eks. allerede aktivt abonnement, kreditsperre, eller markert som uønsket kunde" id="orders-status-avvist" />
          </div>
          <p className="text-2xl font-bold text-[#1C1C1C]" data-testid="text-status-avvist-count">
            {orderStats?.cancelledOrders?.toLocaleString("nb-NO") || 0}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {orderStats?.failedOrders || 0} feilet
          </p>
        </motion.div>
      </div>

      <div className="bg-white rounded-xl p-6 shadow-sm mb-8" data-testid="panel-order-pipeline">
        <h3 className="font-medium text-[#1C1C1C] mb-6 text-sm">Ordrepipeline</h3>
        <div className="flex items-center justify-between px-4">
          {pipelineSteps.map((step, idx) => {
            const Icon = step.icon;
            return (
              <div key={step.key} className="flex items-center" data-testid={`pipeline-step-${step.key}`}>
                <div className="flex flex-col items-center">
                  <div
                    className="w-12 h-12 rounded-full flex items-center justify-center mb-2"
                    style={{ backgroundColor: step.color + "20", border: `2px solid ${step.color}` }}
                  >
                    <Icon size={20} style={{ color: step.color }} />
                  </div>
                  <span className="text-lg font-bold text-[#1C1C1C]">{statusCounts[step.key] || 0}</span>
                  <span className="text-xs text-stone-500 mt-0.5">{step.label}</span>
                </div>
                {idx < pipelineSteps.length - 1 && (
                  <div className="w-12 h-[2px] bg-stone-200 mx-2 mt-[-20px]" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-8 mb-8">
        <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-revenue-by-source">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2 text-sm">
            <Globe size={18} className="text-[#D4AF37]" />
            Omsetning per kilde
          </h3>
          {orderStats?.ordersBySource && orderStats.ordersBySource.length > 0 ? (
            <div className="space-y-3">
              {orderStats.ordersBySource.map((source, idx) => {
                let displaySource = source.source || "Direkte";
                if (displaySource.includes("__replco") || displaySource.includes("replit.dev")) {
                  displaySource = "Direkte";
                }
                return (
                  <div key={idx} className="flex items-center justify-between py-2 border-b border-stone-50 last:border-0" data-testid={`row-orders-revenue-source-${idx}`}>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-stone-100 flex items-center justify-center">
                        <Globe size={14} className="text-stone-500" />
                      </div>
                      <div>
                        <p className="font-medium text-stone-800 text-sm" data-testid={`text-orders-source-name-${idx}`}>{displaySource}</p>
                        <p className="text-xs text-stone-500" data-testid={`text-orders-source-count-${idx}`}>{source.count} ordre</p>
                      </div>
                    </div>
                    <p className="font-bold text-green-600 text-sm" data-testid={`text-orders-source-revenue-${idx}`}>{formatCurrency(source.revenue)}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-stone-500 text-sm" data-testid="text-revenue-source-empty">Ingen omsetningsdata per kilde ennå.</p>
          )}
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-orders-followup">
          {strandedOrders.length > 0 && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg" data-testid="banner-stranded-orders">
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
          {pendingOrFailedOrders.length > 0 ? (
            <div className="space-y-2">
              {pendingOrFailedOrders.slice(0, 8).map((order, idx) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-stone-50 cursor-pointer transition-colors"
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
          ) : (
            <p className="text-stone-500 text-sm text-center py-4" data-testid="text-followup-empty">
              Ingen ordre trenger oppfølging
            </p>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm overflow-hidden" data-testid="table-orders">
        <div className="p-6 border-b border-stone-100 flex flex-col md:flex-row items-start md:items-center gap-3">
          <h3 className="font-medium text-[#1C1C1C] text-sm">Alle ordre</h3>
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
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-stone-100 bg-stone-50">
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
                    className="border-b border-stone-50 hover:bg-stone-50 cursor-pointer transition-colors"
                    onClick={() => setSelectedOrder(order)}
                    data-testid={`row-order-${idx}`}
                  >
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
                  <td colSpan={6} className="px-6 py-12 text-center text-stone-500 text-sm" data-testid="text-orders-empty">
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
