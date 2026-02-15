import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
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

const rfmSegments: { value: string; label: string; color: string; bg: string }[] = [
  { value: "champion", label: "Champion", color: "text-amber-700", bg: "bg-amber-100" },
  { value: "loyal", label: "Lojal", color: "text-blue-700", bg: "bg-blue-100" },
  { value: "at_risk", label: "At Risk", color: "text-red-700", bg: "bg-red-100" },
  { value: "hibernating", label: "Hibernating", color: "text-stone-700", bg: "bg-stone-100" },
  { value: "new", label: "Ny", color: "text-green-700", bg: "bg-green-100" },
  { value: "lost", label: "Tapt", color: "text-purple-700", bg: "bg-purple-100" },
];

function getRfmBadge(segment: string | null) {
  const s = rfmSegments.find((r) => r.value === segment);
  if (!s) return <span className="text-xs text-stone-400">—</span>;
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${s.bg} ${s.color}`}>
      {s.label}
    </span>
  );
}

function getFraudColor(score: number) {
  if (score > 60) return "text-red-600";
  if (score >= 30) return "text-yellow-600";
  return "text-green-600";
}

function getFraudBg(score: number) {
  if (score > 60) return "bg-red-100";
  if (score >= 30) return "bg-yellow-100";
  return "bg-green-100";
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatRevenue(cents: number) {
  return (cents / 100).toLocaleString("nb-NO") + " kr";
}

function CustomerDetailDialog({
  customerId,
  open,
  onOpenChange,
}: {
  customerId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<CustomerDetail>({
    queryKey: ["customer-detail", customerId],
    queryFn: () => fetch(`/api/admin/customers/${customerId}`).then((r) => r.json()),
    enabled: open,
  });

  const blockMutation = useMutation({
    mutationFn: (isBlocked: boolean) =>
      fetch(`/api/admin/customers/${customerId}/block`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isBlocked }),
      }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-detail", customerId] });
      queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
      queryClient.invalidateQueries({ queryKey: ["admin-customers-stats"] });
    },
  });

  const customer = data?.customer;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto" data-testid="dialog-customer-detail">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2" data-testid="text-customer-dialog-title">
            <Users size={20} className="text-[#D4AF37]" />
            {customer ? `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || customer.phone : "Laster..."}
          </DialogTitle>
        </DialogHeader>

        {isLoading || !customer ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin w-6 h-6 border-2 border-[#D4AF37] border-t-transparent rounded-full" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-customer-info">
                <h4 className="font-medium text-stone-800 mb-3 text-sm">Kundeinformasjon</h4>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center gap-2">
                    <Phone size={14} className="text-stone-400" />
                    <span className="text-stone-600" data-testid="text-customer-phone">{customer.phone}</span>
                  </div>
                  {customer.email && (
                    <div className="flex items-center gap-2">
                      <Mail size={14} className="text-stone-400" />
                      <span className="text-stone-600" data-testid="text-customer-email">{customer.email}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-stone-500">Ordrer:</span>
                    <span className="font-medium text-stone-700">{customer.totalOrders}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">Omsetning:</span>
                    <span className="font-medium text-stone-700">{formatRevenue(customer.totalRevenue)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">CLV:</span>
                    <span className="font-medium text-stone-700">{formatRevenue(customer.clv)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">Svindelscore:</span>
                    <span className={`font-medium ${getFraudColor(customer.fraudScore)}`}>{customer.fraudScore}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-stone-500">RFM:</span>
                    {getRfmBadge(customer.rfmSegment)}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">Første ordre:</span>
                    <span className="text-stone-600">{formatDate(customer.firstOrderAt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">Siste ordre:</span>
                    <span className="text-stone-600">{formatDate(customer.lastOrderAt)}</span>
                  </div>
                </div>
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant={customer.isBlocked ? "default" : "destructive"}
                    onClick={() => blockMutation.mutate(!customer.isBlocked)}
                    disabled={blockMutation.isPending}
                    data-testid="toggle-block-customer"
                  >
                    {customer.isBlocked ? (
                      <>
                        <Shield size={14} className="mr-1" /> Fjern blokkering
                      </>
                    ) : (
                      <>
                        <ShieldOff size={14} className="mr-1" /> Blokker kunde
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-utm-attribution">
                <h4 className="font-medium text-stone-800 mb-3 text-sm">UTM-attribusjon</h4>
                <div className="space-y-1.5 text-sm">
                  <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">Første besøk</p>
                  {customer.firstUtmSource && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Kilde:</span>
                      <span className="text-stone-700 font-medium">{customer.firstUtmSource}</span>
                    </div>
                  )}
                  {customer.firstUtmMedium && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Medium:</span>
                      <span className="text-stone-700 font-medium">{customer.firstUtmMedium}</span>
                    </div>
                  )}
                  {customer.firstUtmCampaign && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Kampanje:</span>
                      <span className="text-stone-700 font-medium">{customer.firstUtmCampaign}</span>
                    </div>
                  )}
                  {customer.firstLandingPage && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Landing:</span>
                      <span className="text-stone-700 font-medium truncate max-w-[150px]" title={customer.firstLandingPage}>
                        {customer.firstLandingPage}
                      </span>
                    </div>
                  )}
                  {customer.firstReferrer && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Referrer:</span>
                      <span className="text-stone-700 font-medium truncate max-w-[150px]" title={customer.firstReferrer}>
                        {customer.firstReferrer}
                      </span>
                    </div>
                  )}
                  <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider mt-3 mb-2">Siste besøk</p>
                  {customer.lastUtmSource && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Kilde:</span>
                      <span className="text-stone-700 font-medium">{customer.lastUtmSource}</span>
                    </div>
                  )}
                  {customer.lastUtmMedium && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Medium:</span>
                      <span className="text-stone-700 font-medium">{customer.lastUtmMedium}</span>
                    </div>
                  )}
                  {customer.lastUtmCampaign && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Kampanje:</span>
                      <span className="text-stone-700 font-medium">{customer.lastUtmCampaign}</span>
                    </div>
                  )}
                  {!customer.firstUtmSource && !customer.lastUtmSource && (
                    <p className="text-stone-400 italic">Ingen UTM-data</p>
                  )}
                </div>
              </div>
            </div>

            {data.addresses && data.addresses.length > 0 && (
              <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-customer-addresses">
                <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
                  <MapPin size={16} className="text-[#D4AF37]" />
                  Adresser ({data.addresses.length})
                </h4>
                <div className="space-y-2">
                  {data.addresses.map((addr, idx) => (
                    <div key={addr.id} className="flex items-center justify-between text-sm bg-white rounded-lg p-3" data-testid={`row-address-${idx}`}>
                      <span className="text-stone-700">{addr.address}, {addr.zipCode} {addr.city}</span>
                      <span className="text-xs text-stone-400">Brukt {addr.timesUsed}x</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.orders && data.orders.length > 0 && (
              <div className="bg-stone-50 rounded-lg p-4" data-testid="panel-customer-orders">
                <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
                  <ShoppingCart size={16} className="text-[#D4AF37]" />
                  Ordrehistorikk ({data.orders.length})
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-2 text-xs font-semibold text-stone-500 uppercase">Ordre</th>
                        <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase">Verdi</th>
                        <th className="text-center py-2 text-xs font-semibold text-stone-500 uppercase">Status</th>
                        <th className="text-right py-2 text-xs font-semibold text-stone-500 uppercase">Dato</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.orders.map((order, idx) => (
                        <tr key={order.id} className="border-b border-stone-100" data-testid={`row-order-${idx}`}>
                          <td className="py-2 text-stone-700 font-medium">#{order.wooOrderId || order.id.slice(0, 8)}</td>
                          <td className="py-2 text-right text-stone-600">{order.orderValue ? formatRevenue(order.orderValue) : "—"}</td>
                          <td className="py-2 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                              order.status === "completed" ? "bg-green-100 text-green-700" :
                              order.status === "failed" ? "bg-red-100 text-red-700" :
                              "bg-yellow-100 text-yellow-700"
                            }`}>{order.status || "pending"}</span>
                          </td>
                          <td className="py-2 text-right text-stone-500 text-xs">{formatDate(order.createdAt)}</td>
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

export function CustomersTab() {
  const [search, setSearch] = useState("");
  const [rfmFilter, setRfmFilter] = useState("all");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 20;

  const rfmMutation = useMutation({
    mutationFn: () =>
      fetch("/api/admin/rfm/recompute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      }).then((r) => r.json()),
  });

  const aiMutation = useMutation({
    mutationFn: () =>
      fetch("/api/admin/ai/customer-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      }).then((r) => r.json()),
    onSuccess: (data) => {
      setAiAnalysis(data.analysis);
    },
  });

  const { data: stats } = useQuery<CustomerStats>({
    queryKey: ["admin-customers-stats"],
    queryFn: () => fetch("/api/admin/customers/stats").then((r) => r.json()),
  });

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: ["admin-customers", search, rfmFilter],
    queryFn: () =>
      fetch(
        `/api/admin/customers?search=${encodeURIComponent(search)}&rfmSegment=${rfmFilter === "all" ? "" : rfmFilter}&limit=100`
      ).then((r) => r.json()),
  });

  const kpis = [
    { label: "Total kunder", value: stats?.total ?? 0, icon: Users, color: "text-[#D4AF37]" },
    { label: "Champions", value: stats?.champions ?? 0, icon: Crown, color: "text-amber-500" },
    { label: "Lojale", value: stats?.loyal ?? 0, icon: Heart, color: "text-blue-500" },
    { label: "At Risk", value: stats?.atRisk ?? 0, icon: AlertTriangle, color: "text-red-500" },
    { label: "Blokkerte", value: stats?.blocked ?? 0, icon: ShieldOff, color: "text-stone-500" },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-customers-tab">
      <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Kundeadministrasjon</h2>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              className="bg-white rounded-xl p-5 shadow-sm"
              data-testid={`card-kpi-${kpi.label.toLowerCase().replace(/\s/g, "-")}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-stone-500 text-sm">{kpi.label}</span>
                <Icon size={18} className={kpi.color} />
              </div>
              <p className="text-2xl font-bold text-[#1C1C1C]">{kpi.value.toLocaleString("nb-NO")}</p>
            </motion.div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3 mb-6">
        <Button
          onClick={() => aiMutation.mutateAsync()}
          disabled={aiMutation.isPending}
          className="bg-[#D4AF37] hover:bg-[#B8962E] text-black font-medium"
          data-testid="button-generate-customer-insights"
        >
          <Sparkles size={16} className="mr-2" />
          {aiMutation.isPending ? "Genererer..." : "Generer kundeinnsikt"}
        </Button>
        <Button
          onClick={() => rfmMutation.mutateAsync()}
          disabled={rfmMutation.isPending}
          variant="outline"
          className="border-[#D4AF37]/50 text-[#D4AF37] hover:bg-[#D4AF37]/10"
          data-testid="button-recompute-rfm"
        >
          <RefreshCw size={16} className={`mr-2 ${rfmMutation.isPending ? "animate-spin" : ""}`} />
          {rfmMutation.isPending ? "Beregner..." : "Beregn RFM"}
        </Button>
      </div>

      {aiAnalysis && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#1a1500]/50 border border-[#D4AF37]/30 rounded-lg p-4 mb-6"
          data-testid="panel-ai-customer-insights"
        >
          <div className="flex items-center gap-2 mb-3">
            <Sparkles size={18} className="text-[#D4AF37]" />
            <h3 className="font-medium text-[#D4AF37] text-sm">AI Kundeinnsikt</h3>
          </div>
          <div className="text-stone-300 text-sm whitespace-pre-wrap">{aiAnalysis}</div>
        </motion.div>
      )}

      <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="panel-customers-table">
        <div className="flex flex-col md:flex-row items-start md:items-center gap-4 mb-6">
          <div className="relative flex-1 w-full">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <Input
              placeholder="Søk på telefon, e-post eller navn..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
              className="pl-9"
              data-testid="input-search-customers"
            />
          </div>
          <Select value={rfmFilter} onValueChange={(v) => { setRfmFilter(v); setCurrentPage(1); }}>
            <SelectTrigger className="w-[180px]" data-testid="select-rfm-filter">
              <SelectValue placeholder="RFM-segment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle segmenter</SelectItem>
              <SelectItem value="champion">Champion</SelectItem>
              <SelectItem value="loyal">Lojal</SelectItem>
              <SelectItem value="at_risk">At Risk</SelectItem>
              <SelectItem value="hibernating">Hibernating</SelectItem>
              <SelectItem value="new">Ny</SelectItem>
              <SelectItem value="lost">Tapt</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kunde</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Telefon</th>
                <th className="text-left py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">E-post</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Ordrer</th>
                <th className="text-right py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Omsetning</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Svindelscore</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">RFM</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-center py-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Konvertering</th>
              </tr>
            </thead>
            <tbody>
              {customers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((c, idx) => (
                <tr
                  key={c.id}
                  className="border-b border-stone-50 hover:bg-stone-50 cursor-pointer transition-colors"
                  onClick={() => setSelectedCustomerId(c.id)}
                  data-testid={`row-customer-${c.id}`}
                >
                  <td className="py-3">
                    <span className="font-medium text-stone-800">
                      {c.firstName || c.lastName ? `${c.firstName || ""} ${c.lastName || ""}`.trim() : "—"}
                    </span>
                  </td>
                  <td className="py-3 text-stone-600">{c.phone}</td>
                  <td className="py-3 text-stone-600 truncate max-w-[180px]">{c.email || "—"}</td>
                  <td className="py-3 text-right text-stone-700 tabular-nums font-medium">{c.totalOrders}</td>
                  <td className="py-3 text-right text-stone-700 tabular-nums font-medium">{formatRevenue(c.totalRevenue)}</td>
                  <td className="py-3 text-center">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${getFraudBg(c.fraudScore)} ${getFraudColor(c.fraudScore)}`}>
                      {c.fraudScore}
                    </span>
                  </td>
                  <td className="py-3 text-center">{getRfmBadge(c.rfmSegment)}</td>
                  <td className="py-3 text-center">
                    {c.isBlocked ? (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">Blokkert</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">Aktiv</span>
                    )}
                  </td>
                  <td className="py-3 text-center" data-testid={`cell-conversion-${c.id}`}>
                    {c.totalOrders > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">Konvertert</span>
                        <span className="text-xs text-stone-500 tabular-nums">{formatRevenue(c.totalRevenue)}</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-500">Ikke konvertert</span>
                    )}
                  </td>
                </tr>
              ))}
              {customers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-stone-400">
                    Ingen kunder funnet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={currentPage}
          totalItems={customers.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
        />
      </div>

      {selectedCustomerId && (
        <CustomerDetailDialog
          customerId={selectedCustomerId}
          open={!!selectedCustomerId}
          onOpenChange={(open) => {
            if (!open) setSelectedCustomerId(null);
          }}
        />
      )}
    </motion.div>
  );
}
