import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  Users,
  Search,
  Crown,
  Heart,
  AlertTriangle,
  ShieldOff,
  Shield,
  Phone,
  Mail,
  MapPin,
  ShoppingCart,
  TrendingUp,
  Globe,
  X,
  Sparkles,
  RefreshCw,
  DollarSign,
  Target,
  Zap,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Eye,
  Repeat,
  CalendarDays,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { AiMarkdown } from "./AiMarkdown";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Customer {
  id: string;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  totalOrders: number;
  totalRevenue: number;
  cancelledOrders: number;
  clv: number;
  fraudScore: number;
  fraudFlags: string | null;
  isBlocked: boolean;
  firstUtmSource: string | null;
  firstUtmMedium: string | null;
  firstUtmCampaign: string | null;
  firstLandingPage: string | null;
  firstReferrer: string | null;
  lastUtmSource: string | null;
  lastUtmMedium: string | null;
  lastUtmCampaign: string | null;
  rfmRecency: number | null;
  rfmFrequency: number | null;
  rfmMonetary: number | null;
  rfmSegment: string | null;
  subscriptionStatus: string | null;
  subscriptionStartDate: string | null;
  subscriptionCancelledDate: string | null;
  subscriptionDurationDays: number | null;
  totalRenewals: number | null;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CustomerStats {
  total: number;
  champions: number;
  loyal: number;
  atRisk: number;
  blocked: number;
}

interface CustomerDetail {
  customer: Customer;
  addresses: Array<{
    id: string;
    address: string;
    zipCode: string;
    city: string;
    timesUsed: number;
    lastUsedAt: string | null;
  }>;
  orders: Array<{
    id: string;
    wooOrderId: string | null;
    orderValue: number | null;
    status: string | null;
    createdAt: string;
  }>;
}

const RFM_SEGMENT_KEYS: { value: string; key: string; color: string; bg: string }[] = [
  { value: "champion", key: "champion", color: "text-stone-600", bg: "bg-stone-100" },
  { value: "loyal", key: "loyal", color: "text-stone-700", bg: "bg-stone-100" },
  { value: "at_risk", key: "atRisk", color: "text-stone-600", bg: "bg-stone-100" },
  { value: "hibernating", key: "hibernating", color: "text-stone-700", bg: "bg-stone-100" },
  { value: "new", key: "new", color: "text-stone-700", bg: "bg-stone-100" },
  { value: "lost", key: "lost", color: "text-stone-700", bg: "bg-stone-100" },
];

function useRfmSegments() {
  const { t } = useTranslation();
  return RFM_SEGMENT_KEYS.map((s) => ({
    ...s,
    label: t(`customers.tab.rfmSeg.${s.key}`),
    description: t(`customers.tab.rfmSeg.${s.key}Desc`),
  }));
}

function RfmBadge({ segment }: { segment: string | null }) {
  const segs = useRfmSegments();
  const s = segs.find((r) => r.value === segment);
  if (!s) return <span className="text-xs text-stone-500">—</span>;
  return <span className={`px-2 py-0.5 text-xs font-medium ${s.bg} ${s.color}`}>{s.label}</span>;
}

function SubscriptionBadge({ status }: { status: string | null }) {
  const { t } = useTranslation();
  if (!status || status === "none") return <span className="text-xs text-stone-400">—</span>;
  const map: Record<string, { key: string; bg: string; color: string }> = {
    active: { key: "active", bg: "bg-stone-100", color: "text-stone-700" },
    "on-hold": { key: "onHold", bg: "bg-stone-100", color: "text-stone-600" },
    "pending-cancel": { key: "pendingCancel", bg: "bg-stone-100", color: "text-stone-600" },
    cancelled: { key: "cancelled", bg: "bg-stone-100", color: "text-stone-600" },
    expired: { key: "expired", bg: "bg-stone-100", color: "text-stone-600" },
  };
  const s = map[status];
  const label = s ? t(`customers.tab.subStatus.${s.key}`) : status;
  const cls = s ? `${s.bg} ${s.color}` : "bg-stone-100 text-stone-600";
  return <span className={`px-2 py-0.5 text-xs font-medium ${cls}`} data-testid={`badge-sub-${status}`}>{label}</span>;
}

function getFraudColor(score: number) {
  if (score > 60) return "text-stone-500";
  if (score >= 30) return "text-stone-500";
  return "text-[#D4AF37]";
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatRevenue(amount: number) {
  return formatKr(amount);
}

function daysSince(dateStr: string | null): number | null {
  if (!dateStr) return null;
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

function CustomerDetailDialog({
  customerId, open, onOpenChange,
}: {
  customerId: string; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<CustomerDetail>({
    queryKey: ["customer-detail", customerId],
    queryFn: () => apiRequest<CustomerDetail>(`/api/admin/customers/${customerId}`),
    enabled: open,
  });

  const blockMutation = useMutation({
    mutationFn: (isBlocked: boolean) =>
      apiRequest(`/api/admin/customers/${customerId}/block`, { method: "PUT", body: JSON.stringify({ isBlocked }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-detail", customerId] });
      queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
      queryClient.invalidateQueries({ queryKey: ["admin-customers-stats"] });
    },
  });

  const customer = data?.customer;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto rounded-none p-0 border border-stone-200" data-testid="dialog-customer-detail">
        <div className="bg-white border-l-4 border-l-[#D4AF37] px-6 pt-6 pb-5">
          <DialogHeader className="p-0">
            <DialogTitle className="text-xl font-bold text-stone-900 flex items-center gap-3" data-testid="text-customer-dialog-title">
              <div className="w-10 h-10 bg-stone-100 flex items-center justify-center">
                <Users size={18} className="text-stone-600" />
              </div>
              <div>
                <span>{customer ? `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || customer.phone : t("customers.tab.dialog.loading")}</span>
                {customer && (
                  <div className="flex items-center gap-3 mt-1 text-sm font-normal text-stone-500">
                    <span className="flex items-center gap-1"><Phone size={12} /> {customer.phone}</span>
                    {customer.email && <span className="flex items-center gap-1"><Mail size={12} /> {customer.email}</span>}
                  </div>
                )}
              </div>
            </DialogTitle>
          </DialogHeader>
          {customer && (
            <div className="mt-3">
              <RfmBadge segment={customer.rfmSegment} />
            </div>
          )}
        </div>

        {isLoading || !customer ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin w-6 h-6 border-2 border-stone-300 border-t-[#D4AF37] rounded-full" />
          </div>
        ) : (
          <div className="p-6 space-y-6 bg-stone-50/50">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
              <div className="bg-white p-4">
                <div className="flex items-center gap-1.5 mb-1">
                  <ShoppingCart size={12} className="text-stone-400" />
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.dialog.ordersLabel")}</p>
                </div>
                <p className="text-2xl font-bold text-stone-900">{customer.totalOrders}</p>
              </div>
              <div className="bg-white p-4">
                <div className="flex items-center gap-1.5 mb-1">
                  <TrendingUp size={12} className="text-stone-400" />
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.dialog.revenue")}</p>
                </div>
                <p className="text-2xl font-bold text-stone-900">{formatRevenue(customer.totalRevenue)}</p>
              </div>
              <div className="bg-white p-4">
                <div className="flex items-center gap-1.5 mb-1">
                  <Crown size={12} className="text-[#D4AF37]" />
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.dialog.clv")}</p>
                </div>
                <p className="text-2xl font-bold text-stone-900">{formatRevenue(customer.clv)}</p>
              </div>
              <div className="bg-white p-4">
                <div className="flex items-center gap-1.5 mb-1">
                  <Shield size={12} className={getFraudColor(customer.fraudScore)} />
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.dialog.fraudScore")}</p>
                </div>
                <p className={`text-2xl font-bold ${getFraudColor(customer.fraudScore)}`}>{customer.fraudScore}</p>
              </div>
            </div>

            {customer.subscriptionStatus && customer.subscriptionStatus !== "none" && (
              <div className="bg-white border border-stone-200 p-5" data-testid="panel-subscription-info">
                <p className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <Repeat size={12} className="text-stone-500" /> {t("customers.tab.dialog.subscription")}
                </p>
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-stone-500">{t("customers.tab.dialog.status")}</span>
                    <SubscriptionBadge status={customer.subscriptionStatus} />
                  </div>
                  {customer.subscriptionDurationDays != null && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">{t("customers.tab.dialog.duration")}</span>
                      <span className="text-stone-800 font-medium">{t("customers.hub.stats.days", { count: customer.subscriptionDurationDays })}</span>
                    </div>
                  )}
                  {customer.totalRenewals != null && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">{t("customers.tab.dialog.renewals")}</span>
                      <span className="text-stone-800 font-medium">{customer.totalRenewals}</span>
                    </div>
                  )}
                  {customer.subscriptionStartDate && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">{t("customers.tab.dialog.started")}</span>
                      <span className="text-stone-800 font-medium">{formatDate(customer.subscriptionStartDate)}</span>
                    </div>
                  )}
                  {customer.subscriptionCancelledDate && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">{t("customers.tab.dialog.cancelled")}</span>
                      <span className="text-stone-800 font-medium">{formatDate(customer.subscriptionCancelledDate)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white border border-stone-200 p-5">
                <p className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-3">{t("customers.tab.dialog.customerInfo")}</p>
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.firstOrder")}</span><span className="text-stone-800 font-medium">{formatDate(customer.firstOrderAt)}</span></div>
                  <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.lastOrder")}</span><span className="text-stone-800 font-medium">{formatDate(customer.lastOrderAt)}</span></div>
                  <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.daysSinceLast")}</span><span className="text-stone-800 font-medium">{daysSince(customer.lastOrderAt) ?? "—"}</span></div>
                  <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.cancelledOrders")}</span><span className="text-stone-800 font-medium">{customer.cancelledOrders}</span></div>
                  <div className="flex justify-between items-center">
                    <span className="text-stone-500">{t("customers.tab.dialog.status")}</span>
                    {customer.isBlocked ? (
                      <span className="text-xs px-2 py-0.5 bg-stone-100 text-stone-600 font-medium">{t("customers.tab.dialog.blocked")}</span>
                    ) : (
                      <span className="text-xs px-2 py-0.5 bg-stone-100 text-stone-700 font-medium">{t("customers.tab.dialog.active")}</span>
                    )}
                  </div>
                  <div className="pt-2">
                    <Button
                      size="sm"
                      variant={customer.isBlocked ? "default" : "destructive"}
                      onClick={() => blockMutation.mutate(!customer.isBlocked)}
                      disabled={blockMutation.isPending}
                      className="rounded-none text-xs h-8"
                      data-testid="toggle-block-customer"
                    >
                      {customer.isBlocked ? <><Shield size={13} className="mr-1" /> {t("customers.tab.dialog.removeBlock")}</> : <><ShieldOff size={13} className="mr-1" /> {t("customers.tab.dialog.blockCustomer")}</>}
                    </Button>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-stone-200 p-5">
                <p className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-3">{t("customers.tab.dialog.utm")}</p>
                <div className="space-y-1.5 text-sm" data-testid="panel-utm-attribution">
                  <p className="text-[10px] font-semibold text-stone-500 uppercase mb-1">{t("customers.tab.dialog.firstVisit")}</p>
                  {customer.firstUtmSource && <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.source")}</span><span className="text-stone-800 font-medium">{customer.firstUtmSource}</span></div>}
                  {customer.firstUtmMedium && <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.medium")}</span><span className="text-stone-800 font-medium">{customer.firstUtmMedium}</span></div>}
                  {customer.firstUtmCampaign && <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.campaign")}</span><span className="text-stone-800 font-medium">{customer.firstUtmCampaign}</span></div>}
                  <div className="border-t border-dotted border-stone-200 my-2" />
                  <p className="text-[10px] font-semibold text-stone-500 uppercase mb-1">{t("customers.tab.dialog.lastVisit")}</p>
                  {customer.lastUtmSource && <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.source")}</span><span className="text-stone-800 font-medium">{customer.lastUtmSource}</span></div>}
                  {customer.lastUtmMedium && <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.medium")}</span><span className="text-stone-800 font-medium">{customer.lastUtmMedium}</span></div>}
                  {customer.lastUtmCampaign && <div className="flex justify-between"><span className="text-stone-500">{t("customers.tab.dialog.campaign")}</span><span className="text-stone-800 font-medium">{customer.lastUtmCampaign}</span></div>}
                  {!customer.firstUtmSource && !customer.lastUtmSource && <p className="text-stone-500 italic text-xs">{t("customers.tab.dialog.noUtm")}</p>}
                </div>
              </div>
            </div>

            {data?.addresses && data.addresses.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-2 flex items-center gap-1.5"><MapPin size={12} className="text-stone-500" /> {t("customers.tab.dialog.addresses", { count: data.addresses.length })}</p>
                <div className="space-y-2">
                  {data.addresses.map((addr) => (
                    <div key={addr.id} className="flex items-center justify-between px-4 py-3 text-sm bg-white border border-stone-200 hover:bg-stone-50 transition-colors">
                      <span className="text-stone-700">{addr.address}, {addr.zipCode} {addr.city}</span>
                      <span className="text-xs text-stone-500 bg-stone-100 px-2 py-0.5">{t("customers.tab.dialog.usedX", { count: addr.timesUsed })}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data?.orders && data.orders.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-700 uppercase tracking-wider mb-2 flex items-center gap-1.5"><ShoppingCart size={12} className="text-stone-500" /> {t("customers.tab.dialog.orderHistory", { count: data.orders.length })}</p>
                <div className="bg-white border border-stone-200 overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50">
                        <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase">{t("customers.tab.dialog.colOrder")}</th>
                        <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase">{t("customers.tab.dialog.colValue")}</th>
                        <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase">{t("customers.tab.dialog.colStatus")}</th>
                        <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase">{t("customers.tab.dialog.colDate")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.orders.map((order, idx) => (
                        <tr key={order.id} className={idx % 2 === 1 ? "bg-stone-50/50" : ""}>
                          <td className="py-2.5 px-4 text-stone-800 font-medium">#{order.wooOrderId || order.id.slice(0, 8)}</td>
                          <td className="py-2.5 px-4 text-right text-stone-600">{order.orderValue ? formatRevenue(order.orderValue) : "—"}</td>
                          <td className="py-2.5 px-4 text-center">
                            <span className={`px-2 py-0.5 text-xs font-medium ${
                              order.status === "completed" ? "bg-stone-100 text-stone-700" :
                              order.status === "failed" || order.status === "cancelled" ? "bg-stone-100 text-stone-600" :
                              "bg-stone-100 text-stone-600"
                            }`}>{order.status || t("customers.tab.dialog.statusPending")}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right text-stone-500 text-xs">{formatDate(order.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CustomersTab({ initialSearch, onNavigate }: { initialSearch?: string; onNavigate?: (tab: string, filter?: any) => void }) {
  const { t } = useTranslation();
  const rfmSegments = useRfmSegments();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const openCustomerHub = (id: string) => setLocation( t("customersTab:adminSalgKunderId", { id: id }));
  const [search, setSearch] = useState(initialSearch || "");
  const [rfmFilter, setRfmFilter] = useState("all");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [showActionCenter, setShowActionCenter] = useState(true);
  const PAGE_SIZE = 20;

  const rfmMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/rfm/recompute", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
      queryClient.invalidateQueries({ queryKey: ["admin-customers-stats"] });
    },
  });

  const aiMutation = useMutation({
    mutationFn: () => apiRequest<{ analysis: string; stats: CustomerStats; segments: Record<string, number> }>("/api/admin/ai/customer-insights", { method: "POST" }),
    onSuccess: (data) => setAiAnalysis(data.analysis),
  });

  const { data: stats } = useQuery<CustomerStats>({
    queryKey: ["admin-customers-stats"],
    queryFn: () => apiRequest<CustomerStats>("/api/admin/customers/stats"),
  });

  const { data: customers = [], error } = useQuery<Customer[]>({
    queryKey: ["admin-customers", search, rfmFilter],
    queryFn: () =>
      apiRequest<Customer[]>(`/api/admin/customers?search=${encodeURIComponent(search)}&rfmSegment=${rfmFilter === "all" ? "" : rfmFilter}&limit=200`),
  });

  const intelligence = useMemo(() => {
    const totalRevenue = customers.reduce((s, c) => s + (c.totalRevenue || 0), 0);
    const totalClv = customers.reduce((s, c) => s + (c.clv || 0), 0);
    const avgClv = customers.length > 0 ? totalClv / customers.length : 0;
    const topCustomers = [...customers].sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, 5);
    const atRiskCustomers = customers.filter(c => c.rfmSegment === "at_risk");
    const hibernating = customers.filter(c => c.rfmSegment === "hibernating" || c.rfmSegment === "lost");
    const withAttribution = customers.filter(c => c.firstUtmSource);
    const withoutAttribution = customers.filter(c => !c.firstUtmSource && c.totalOrders > 0);
    const attributionRate = customers.length > 0 ? Math.round((withAttribution.length / customers.length) * 100) : 0;

    const segmentDistribution = rfmSegments.map(seg => ({
      ...seg,
      count: customers.filter(c => c.rfmSegment === seg.value).length,
      revenue: customers.filter(c => c.rfmSegment === seg.value).reduce((s, c) => s + c.totalRevenue, 0),
    }));

    const highFraud = customers.filter(c => c.fraudScore > 30 && !c.isBlocked);

    return {
      totalRevenue, totalClv, avgClv, topCustomers, atRiskCustomers, hibernating,
      withAttribution, withoutAttribution, attributionRate, segmentDistribution,
      highFraud,
    };
  }, [customers]);

  return (
    <div data-testid="panel-customers-tab">
      {error && <p className="text-sm text-stone-500 text-center py-4">{t("customers.tab.errorLoad")}</p>}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-stone-900">{t("customers.tab.title")}</h2>
          <p className="text-stone-500 text-sm mt-1">{t("customers.tab.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => aiMutation.mutateAsync()}
            disabled={aiMutation.isPending}
            className="bg-stone-900 hover:bg-stone-800 text-white rounded-none"
            data-testid="button-generate-customer-insights"
          >
            <Sparkles size={16} className="mr-2" />
            {aiMutation.isPending ? t("customers.tab.analyzing") : t("customers.tab.aiInsight")}
          </Button>
          <Button
            onClick={() => rfmMutation.mutateAsync()}
            disabled={rfmMutation.isPending}
            variant="outline"
            className="rounded-none border-stone-300 text-stone-900 bg-white hover:bg-stone-100"
            data-testid="button-recompute-rfm"
          >
            <RefreshCw size={16} className={`mr-2 ${rfmMutation.isPending ? "animate-spin" : ""}`} />
            {t("customers.tab.computeRfm")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-0 border border-stone-200 divide-x divide-stone-200 bg-white mb-6" data-testid="customer-kpis">
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Users size={10} /> {t("customers.tab.kpi.total")} <InfoTooltip text={t("customers.tab.kpi.totalTip")} size={10} /></div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{stats?.total ?? 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Crown size={10} /> {t("customers.tab.kpi.champions")} <InfoTooltip text={t("customers.tab.kpi.championsTip")} size={10} /></div>
          <p className="text-xl font-bold text-stone-500 mt-0.5">{stats?.champions ?? 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><Heart size={10} /> {t("customers.tab.kpi.loyal")} <InfoTooltip text={t("customers.tab.kpi.loyalTip")} size={10} /></div>
          <p className="text-xl font-bold text-stone-600 mt-0.5">{stats?.loyal ?? 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><AlertTriangle size={10} /> {t("customers.tab.kpi.atRisk")} <InfoTooltip text={t("customers.tab.kpi.atRiskTip")} size={10} /></div>
          <p className={`text-xl font-bold mt-0.5 ${(stats?.atRisk ?? 0) > 0 ? "text-stone-500" : "text-stone-900"}`}>{stats?.atRisk ?? 0}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1"><DollarSign size={10} /> {t("customers.tab.kpi.avgClv")} <InfoTooltip text={t("customers.tab.kpi.avgClvTip")} size={10} /></div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{formatRevenue(intelligence.avgClv)}</p>
        </div>
      </div>

      {aiAnalysis && (
        <div className="border border-stone-200 bg-stone-50/50 p-4 mb-6" data-testid="panel-ai-customer-insights">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-stone-500" />
              <h3 className="text-sm font-medium text-stone-800">{t("customers.tab.aiPanel")}</h3>
            </div>
            <button onClick={() => setAiAnalysis(null)} className="text-stone-500 hover:text-stone-600"><X size={14} /></button>
          </div>
          <div className="max-h-[500px] overflow-y-auto">
            <AiMarkdown content={aiAnalysis} />
          </div>
        </div>
      )}

      <div className="border border-stone-200 bg-white mb-6">
        <button
          className="w-full flex items-center justify-between px-5 py-3 border-b border-stone-200 hover:bg-stone-50 transition-colors"
          onClick={() => setShowActionCenter(!showActionCenter)}
          data-testid="button-toggle-action-center"
        >
          <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
            <Zap size={15} className="text-stone-400" />
            {t("customers.tab.actionCenter")}
          </h3>
          {showActionCenter ? <ChevronUp size={15} className="text-stone-500" /> : <ChevronDown size={15} className="text-stone-500" />}
        </button>

        {showActionCenter && (
          <div className="p-5 space-y-5">
            <div className="grid lg:grid-cols-3 gap-5">
              <div className="border border-stone-200 p-4">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">{t("customers.tab.rfmSegments")}</p>
                <div className="space-y-2">
                  {intelligence.segmentDistribution.filter(s => s.count > 0).map(seg => {
                    const pct = customers.length > 0 ? Math.round((seg.count / customers.length) * 100) : 0;
                    const isHighValue = seg.value === "champion" || seg.value === "loyal";
                    return (
                      <div key={seg.value} className="flex items-center gap-3">
                        <div className="w-20">
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 ${seg.bg} ${seg.color}`}>{seg.label}</span>
                        </div>
                        <div className="flex-1 h-3 bg-stone-100 overflow-hidden">
                          <div className={`h-full ${seg.bg}`} style={{ width: `${pct}%` }} />
                        </div>
                        <div className="w-14 text-right">
                          <span className="text-xs font-medium text-stone-700">{seg.count}</span>
                          <span className="text-[10px] text-stone-500 ml-1">({pct}%)</span>
                        </div>
                        {onNavigate && seg.count > 0 && (
                          <button
                            onClick={() => onNavigate("audiences", {
                              prefillSegment: {
                                name: t("customers.tab.audienceNameSuffix", { label: seg.label }),
                                rules: { match: "all" as const, conditions: [{ field: "rfm_segment", operator: "equals", value: seg.value }] },
                                segmentType: isHighValue ? "lookalike_seed" : "custom_audience",
                                includeCustomerValue: isHighValue,
                              },
                            })}
                            className="text-[10px] text-stone-500 hover:text-[#D4AF37] transition-colors flex items-center gap-0.5"
                            title={t("customers.tab.createAudienceTitle")}
                            data-testid={`button-create-audience-${seg.value}`}
                          >
                            <UsersRound size={10} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border border-stone-200 p-4">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">{t("customers.tab.topCustomers")}</p>
                <div className="space-y-2">
                  {intelligence.topCustomers.map((c, i) => (
                    <button
                      key={c.id}
                      className="w-full flex items-center gap-2 text-left p-2 bg-stone-50 border border-stone-100 hover:bg-stone-100 transition-colors"
                      onClick={() => openCustomerHub(c.id)}
                      data-testid={`button-top-customer-${i}`}
                    >
                      <span className="text-[10px] font-bold text-stone-500 w-4">#{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-stone-800 truncate">
                          {c.firstName || c.lastName ? `${c.firstName || ""} ${c.lastName || ""}`.trim() : c.phone}
                        </p>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-stone-500">{t("customers.tab.ordersSuffix", { count: c.totalOrders })}</span>
                          <RfmBadge segment={c.rfmSegment} />
                        </div>
                      </div>
                      <span className="text-xs font-bold text-stone-900 shrink-0">{formatRevenue(c.totalRevenue)}</span>
                    </button>
                  ))}
                  {intelligence.topCustomers.length === 0 && <p className="text-xs text-stone-500 italic">{t("customers.tab.noCustomers")}</p>}
                </div>
              </div>

              <div className="space-y-4">
                {intelligence.atRiskCustomers.length > 0 && (
                  <div className="border border-stone-200 bg-stone-50/30 p-4">
                    <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                      <AlertTriangle size={10} /> {t("customers.tab.atRiskTitle", { count: intelligence.atRiskCustomers.length })}
                    </p>
                    <div className="space-y-1">
                      {intelligence.atRiskCustomers.slice(0, 3).map(c => {
                        const days = daysSince(c.lastOrderAt);
                        return (
                        <button
                          key={c.id}
                          className="w-full flex items-center justify-between p-2 bg-white border border-stone-100 hover:bg-stone-50 transition-colors text-left"
                          onClick={() => openCustomerHub(c.id)}
                        >
                          <div className="min-w-0">
                            <p className="text-sm text-stone-800 truncate">{c.firstName || c.phone}</p>
                            <p className="text-[10px] text-stone-500">{days != null ? t("customers.tab.daysSince", { count: days }) : t("customers.tab.unknownDaysSince")}</p>
                          </div>
                          <span className="text-xs font-medium text-stone-600 shrink-0">{formatRevenue(c.totalRevenue)}</span>
                        </button>
                        );
                      })}
                      {intelligence.atRiskCustomers.length > 3 && (
                        <button
                          onClick={() => { setRfmFilter("at_risk"); setShowActionCenter(false); }}
                          className="text-xs text-stone-500 hover:text-stone-700 font-medium flex items-center gap-1 mt-1"
                        >
                          {t("customers.tab.showAll", { count: intelligence.atRiskCustomers.length })} <ArrowRight size={10} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="border border-stone-200 p-4">
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <Target size={10} /> {t("customers.tab.attribution")}
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="flex-1">
                      <div className="h-3 bg-stone-100 overflow-hidden">
                        <div className="h-full bg-[#D4AF37]" style={{ width: `${intelligence.attributionRate}%` }} />
                      </div>
                    </div>
                    <span className={`text-sm font-bold ${intelligence.attributionRate >= 70 ? "text-[#D4AF37]" : intelligence.attributionRate >= 40 ? "text-stone-500" : "text-stone-500"}`}>
                      {intelligence.attributionRate}%
                    </span>
                  </div>
                  <p className="text-[10px] text-stone-500 mt-1">
                    {t("customers.tab.attributionDesc", { with: intelligence.withAttribution.length, total: customers.length })}
                  </p>
                  {intelligence.withoutAttribution.length > 0 && (
                    <p className="text-[10px] text-stone-500 mt-1">
                      {t("customers.tab.withoutAttribution", { count: intelligence.withoutAttribution.length })}
                    </p>
                  )}
                </div>

                {intelligence.highFraud.length > 0 && (
                  <div className="border border-stone-200 bg-stone-50/30 p-4">
                    <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Shield size={10} /> {t("customers.tab.highFraud", { count: intelligence.highFraud.length })}
                    </p>
                    <p className="text-xs text-stone-500">{t("customers.tab.highFraudDesc", { count: intelligence.highFraud.length })}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="border border-stone-200 bg-white" data-testid="panel-customers-table">
        <div className="flex flex-col md:flex-row items-start md:items-center gap-3 px-5 py-3 border-b border-stone-200">
          <div className="relative flex-1 w-full">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
            <Input
              placeholder={t("customers.tab.searchPlaceholder")}
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
              className="pl-9 rounded-none border-stone-200"
              data-testid="input-search-customers"
            />
          </div>
          <Select value={rfmFilter} onValueChange={(v) => { setRfmFilter(v); setCurrentPage(1); }}>
            <SelectTrigger className="w-[180px] rounded-none border-stone-200" data-testid="select-rfm-filter"><SelectValue placeholder={t("customers.tab.rfmFilterPlaceholder")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("customers.tab.allSegments")}</SelectItem>
              {rfmSegments.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.customer")}</th>
                <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.phone")}</th>
                <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.orders")}</th>
                <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.revenue")}</th>
                <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.clv")}</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.subscription")}</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.fraud")}</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.rfm")}</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.attribution")}</th>
                <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.tab.col.details")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {customers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((c) => (
                <tr key={c.id} className="hover:bg-stone-50 transition-colors" data-testid={`row-customer-${c.id}`}>
                  <td className="py-2.5 px-4">
                    <span className="font-medium text-stone-800">
                      {c.firstName || c.lastName ? `${c.firstName || ""} ${c.lastName || ""}`.trim() : "—"}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-stone-600">{c.phone}</td>
                  <td className="py-2.5 px-4 text-right text-stone-700 tabular-nums font-medium">{c.totalOrders}</td>
                  <td className="py-2.5 px-4 text-right text-stone-700 tabular-nums font-medium">{formatRevenue(c.totalRevenue)}</td>
                  <td className="py-2.5 px-4 text-right text-stone-700 tabular-nums">{formatRevenue(c.clv)}</td>
                  <td className="py-2.5 px-4 text-center" data-testid={`cell-sub-status-${c.id}`}>
                    <SubscriptionBadge status={c.subscriptionStatus} />
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold tabular-nums ${c.fraudScore > 60 ? "bg-stone-100 text-stone-500" : c.fraudScore >= 30 ? "bg-stone-100 text-stone-500" : "bg-stone-100 text-[#D4AF37]"}`}>
                      {c.fraudScore}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-center"><RfmBadge segment={c.rfmSegment} /></td>
                  <td className="py-2.5 px-4 text-center">
                    {c.firstUtmSource ? (
                      <span className="text-[10px] px-1.5 py-0.5 bg-stone-50 text-stone-700 font-medium">{c.firstUtmSource}</span>
                    ) : (
                      <span className="text-[10px] text-stone-500">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <button
                      onClick={() => openCustomerHub(c.id)}
                      className="p-1 text-stone-500 hover:text-stone-700 transition-colors"
                      data-testid={`button-view-customer-${c.id}`}
                    >
                      <Eye size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {customers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-stone-500">{t("customers.tab.noResults")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-stone-200 px-5 py-2">
          <PaginationControls currentPage={currentPage} totalItems={customers.length} pageSize={PAGE_SIZE} onPageChange={setCurrentPage} />
        </div>
      </div>

      {selectedCustomerId && (
        <CustomerDetailDialog
          customerId={selectedCustomerId}
          open={!!selectedCustomerId}
          onOpenChange={(open) => { if (!open) setSelectedCustomerId(null); }}
        />
      )}
    </div>
  );
}
