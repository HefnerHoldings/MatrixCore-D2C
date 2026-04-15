import React, { useState, useMemo, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import {
  AlertTriangle,
  Clock,
  Loader2,
  Search,
  CheckCircle,
  XCircle,
  ChevronDown,
  Filter,
  Download,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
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
import { differenceInDays } from "date-fns";

import {
  type Order,
  type OrderStats,
  type SalesDashboardData,
  statusConfig,
  pipelineSteps,
  formatDate,
  getStatusBadge,
} from "./OrdersTab-types";
import { formatKr } from "@/lib/admin-utils";
import { OrderDetailDialog } from "./OrdersTab-detail";
import { ChannelQualityDashboard } from "./OrdersTab-channels";
import { SalesKPISection, UserPatternsSection } from "./OrdersTab-sales";
import { DailySalesTrend } from "./OrdersTab-trend";

export { SalesKPISection, UserPatternsSection } from "./OrdersTab-sales";
export { DailySalesTrend } from "./OrdersTab-trend";
export { ChannelQualityDashboard } from "./OrdersTab-channels";
export type { SalesDashboardData } from "./OrdersTab-types";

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
      {error && <p className="text-sm text-stone-500 text-center py-4">Kunne ikke laste data</p>}

      {pendingOrFailedOrders.length > 0 && (
        <div className="bg-white border border-stone-200 p-6 mb-8" data-testid="card-orders-followup">
          {strandedOrders.length > 0 && (
            <div className="mb-4 p-3 bg-stone-50 border border-stone-200" data-testid="banner-stranded-orders">
              <p className="text-sm font-medium text-stone-600 flex items-center gap-2">
                <AlertTriangle size={16} />
                {strandedOrders.length} bestilling(er) venter behandling i mer enn 5 minutter
              </p>
            </div>
          )}
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2 text-sm">
            <AlertTriangle size={18} className="text-stone-500" />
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
                        <span className="ml-2 text-stone-500 font-medium">({getOrderAge(order.createdAt)})</span>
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
                    {order.orderValue ? formatKr(order.orderValue) : "-"}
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
              <div className="absolute top-full left-0 mt-1 bg-white border border-stone-200 z-20 min-w-[180px]" data-testid="dropdown-status-filter">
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
          <div className="sticky top-0 z-10 bg-[#1C1C1C] text-white px-6 py-3 flex items-center gap-4" data-testid="panel-bulk-actions">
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
                        className="bg-[#C4A030] hover:bg-stone-700 text-white text-xs h-7"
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
                        className="border-stone-400 text-stone-400 hover:bg-stone-800/20 text-xs h-7"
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
                        className="border-stone-300 text-stone-400 hover:bg-stone-800/20 text-xs h-7"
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
                      {order.orderValue ? formatKr(order.orderValue) : "-"}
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
                <AlertTriangle size={20} className="text-stone-400" />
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
                  className={showBulkConfirm.action === "reject" ? "bg-stone-600 hover:bg-stone-600 text-white" : "bg-[#D4AF37] hover:bg-[#b8942e] text-white"}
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
