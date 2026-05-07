import { useState, useMemo, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Users,
  Phone,
  Mail,
  MapPin,
  ShoppingCart,
  TrendingUp,
  Calendar,
  DollarSign,
  Sparkles,
  Send,
  Download,
  Merge,
  Sliders,
  Eye,
  Globe,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
  ExternalLink,
  Clock,
  Activity,
  MessageSquare,
  ShieldCheck,
  Bot,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
  DialogFooter,
} from "@/components/ui/dialog";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { useFronts } from "@/hooks/useAdminApi";
import { AiMarkdown } from "@/components/admin/AiMarkdown";
import { OrderDetailDialog } from "@/components/admin/OrdersTab-detail";
import type { Order } from "@/components/admin/OrdersTab-types";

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

type CustomerOrder = Order;

interface CustomerAddress {
  id: string;
  address: string;
  zipCode: string;
  city: string;
  timesUsed: number;
  lastUsedAt: string | null;
}

interface CustomerDetail {
  customer: Customer;
  addresses: CustomerAddress[];
  orders: CustomerOrder[];
}

interface TimelineData {
  visitorIds: string[];
  sessions: Array<{
    id: string;
    visitorId: string;
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    referrer: string | null;
    landingPage: string | null;
    device: string | null;
    browser: string | null;
    country: string | null;
    firstSeen: string;
    lastSeen: string;
  }>;
  touchpoints: Array<{
    id: string;
    visitorId: string;
    page: string;
    timeOnPageMs: number | null;
    scrollDepthMax: number | null;
    ctaClickCount: number | null;
    formInteractions: number | null;
    deviceType: string | null;
    createdAt: string;
  }>;
  pageViews: Array<{
    id: string;
    visitorId: string;
    sessionId: string | null;
    url: string;
    title: string | null;
    duration: number | null;
    createdAt: string;
  }>;
  funnelEvents: Array<{
    id: string;
    visitorId: string;
    sessionId: string | null;
    step: string;
    page: string | null;
    createdAt: string;
  }>;
  orders: CustomerOrder[];
}

// Task #596 — siste samtykke per front for kunden, hentet fra
// `/api/admin/cookie-banner/_/consents?customerId=…&currentOnly=true`.
interface ConsentRow {
  id: string;
  customerId: string | null;
  visitorHash: string | null;
  frontId: string | null;
  purposes: Record<string, boolean>;
  bannerVersion: number | null;
  source: string;
  isCurrent: boolean;
  createdAt: string;
}

interface CommunicationLog {
  id: string;
  channel: string;
  type: string;
  recipientAddress: string;
  recipientName: string | null;
  senderAddress: string | null;
  subject: string | null;
  // Task #915 — `textContent` brukes til å re-poste fritekst-svar mot
  // /reply-endepunktet når et support-svar feilet og må prøves på nytt.
  textContent: string | null;
  status: string;
  errorMessage: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  metadata: any;
  createdAt: string;
  // Task #996 — server-derivert flagg: true hvis raden har lagret html eller
  // tekst som /communication-log/:id/retry kan re-sende. Lar Kunde-Hub vise
  // generisk "Prøv igjen via utboks"-knapp for ordrebekreftelse,
  // abandoned-cart, marketing-flows og SMS-rader uten queueId.
  hasRetryableContent?: boolean;
}

const RFM_SEGMENTS = [
  { value: "champion", label: "Champion" },
  { value: "loyal", label: "Lojal" },
  { value: "at_risk", label: "I faresonen" },
  { value: "hibernating", label: "Sovende" },
  { value: "new", label: "Ny" },
  { value: "lost", label: "Tapt" },
];

function formatDate(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatDateTime(dateStr: string | null) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function daysSince(dateStr: string | null): number | null {
  if (!dateStr) return null;
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}

function getRfmBadge(segment: string | null) {
  if (!segment) return <span className="text-xs text-stone-500">—</span>;
  const meta = RFM_SEGMENTS.find(s => s.value === segment);
  return <span className="px-2 py-0.5 text-xs font-medium bg-stone-100 text-stone-700" data-testid={`badge-rfm-${segment}`}>{meta?.label ?? segment}</span>;
}

function getStatusBadge(status: string | null) {
  if (!status) return <span className="text-xs text-stone-500">—</span>;
  const labels: Record<string, string> = {
    pending: "Venter", processing: "Behandles", shipped: "Sendt",
    completed: "Fullført", failed: "Feilet", cancelled: "Kansellert", refunded: "Refundert",
    woo_failed: "Woo-feil", woo_failed_permanent: "Woo permanent feil",
  };
  return <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-700">{labels[status] ?? status}</span>;
}

function shortenUrl(url: string) {
  try {
    const parsed = new URL(url, "https://example.com");
    return parsed.pathname || "/";
  } catch {
    return url.length > 50 ? url.slice(0, 47) + "..." : url;
  }
}

type HubTab = "profile" | "orders" | "timeline" | "communications" | "ai";

interface EmailPrefill { subject?: string; body?: string }
interface RfmPrefill { segment?: string }

export function CustomerHub({ customerId }: { customerId: string }) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<HubTab>("profile");
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [emailPrefill, setEmailPrefill] = useState<EmailPrefill | null>(null);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [rfmDialogOpen, setRfmDialogOpen] = useState(false);
  const [rfmPrefill, setRfmPrefill] = useState<RfmPrefill | null>(null);
  const [openOrder, setOpenOrder] = useState<Order | null>(null);

  const openEmail = (prefill?: EmailPrefill) => { setEmailPrefill(prefill ?? null); setEmailDialogOpen(true); };
  const openRfm = (prefill?: RfmPrefill) => { setRfmPrefill(prefill ?? null); setRfmDialogOpen(true); };

  const { data, isLoading, error } = useQuery<CustomerDetail>({
    queryKey: ["customer-hub", customerId],
    queryFn: () => apiRequest<CustomerDetail>(`/api/admin/customers/${customerId}`),
  });

  const customer = data?.customer;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]" data-testid="loading-customer-hub">
        <Loader2 className="animate-spin text-stone-400" size={32} />
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="p-8 max-w-2xl mx-auto" data-testid="error-customer-hub">
        <button
          onClick={() => setLocation("/admin/salg/kunder")}
          className="flex items-center gap-2 text-stone-600 hover:text-stone-900 mb-4"
          data-testid="link-back-customers"
        >
          <ArrowLeft size={16} /> Tilbake til kunder
        </button>
        <div className="border border-stone-200 bg-white p-6">
          <h2 className="text-lg font-semibold text-stone-900">Kunde ikke funnet</h2>
          <p className="text-sm text-stone-600 mt-2">{error instanceof Error ? error.message : "Ukjent feil"}</p>
        </div>
      </div>
    );
  }

  const fullName = `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || customer.phone;

  return (
    <div className="space-y-5" data-testid="page-customer-hub">
      <div className="flex items-center justify-between">
        <button
          onClick={() => setLocation("/admin/salg/kunder")}
          className="flex items-center gap-2 text-sm text-stone-600 hover:text-stone-900"
          data-testid="link-back-customers"
        >
          <ArrowLeft size={16} /> Tilbake til kunder
        </button>
      </div>

      <CustomerHeader customer={customer} fullName={fullName} ordersCount={data!.orders.length} />

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5">
        <div className="space-y-5 min-w-0">
          <HubTabs active={activeTab} onChange={setActiveTab} />

          {activeTab === "profile" && <ProfileTab customer={customer} addresses={data!.addresses} />}
          {activeTab === "orders" && <OrdersTab orders={data!.orders} onOpenOrder={setOpenOrder} />}
          {activeTab === "timeline" && <TimelineTab customerId={customerId} />}
          {activeTab === "communications" && <CommunicationsTab customerId={customerId} />}
          {activeTab === "ai" && (
            <AiTab
              customerId={customerId}
              onSendEmail={openEmail}
              onAdjustRfm={openRfm}
            />
          )}
        </div>

        <ToolsSidebar
          customer={customer}
          onSendEmail={() => openEmail()}
          onMerge={() => setMergeDialogOpen(true)}
          onAdjustRfm={() => openRfm()}
        />
      </div>

      <SendEmailDialog
        customer={customer}
        open={emailDialogOpen}
        onOpenChange={(o) => { setEmailDialogOpen(o); if (!o) setEmailPrefill(null); }}
        prefill={emailPrefill}
        onSent={() => {
          queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
          toast({ title: "E-post sendt", description: `Sendt til ${customer.email}` });
        }}
      />

      <MergeDuplicatesDialog
        customerId={customerId}
        open={mergeDialogOpen}
        onOpenChange={setMergeDialogOpen}
        onMerged={() => {
          queryClient.invalidateQueries({ queryKey: ["customer-hub", customerId] });
          queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
          toast({ title: "Slått sammen", description: "Duplikater slått sammen" });
        }}
      />

      <AdjustRfmDialog
        customer={customer}
        open={rfmDialogOpen}
        onOpenChange={(o) => { setRfmDialogOpen(o); if (!o) setRfmPrefill(null); }}
        prefill={rfmPrefill}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["customer-hub", customerId] });
          queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
          toast({ title: "RFM oppdatert" });
        }}
      />

      {openOrder && (
        <OrderDetailDialog
          order={openOrder}
          open={!!openOrder}
          onOpenChange={(o) => { if (!o) setOpenOrder(null); }}
        />
      )}
    </div>
  );
}

function CustomerHeader({ customer, fullName, ordersCount }: { customer: Customer; fullName: string; ordersCount: number }) {
  return (
    <div className="border border-stone-200 border-l-4 border-l-[#D4AF37] bg-white p-5" data-testid="panel-customer-header">
      <div className="flex flex-col lg:flex-row lg:items-center gap-5">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <div className="w-14 h-14 bg-stone-100 flex items-center justify-center shrink-0">
            <Users size={22} className="text-stone-600" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-stone-900 truncate" data-testid="text-customer-name">{fullName}</h1>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-sm text-stone-600">
              <span className="flex items-center gap-1" data-testid="text-customer-phone"><Phone size={12} /> {customer.phone}</span>
              {customer.email && <span className="flex items-center gap-1" data-testid="text-customer-email"><Mail size={12} /> {customer.email}</span>}
              {customer.isBlocked && <span className="px-2 py-0.5 bg-stone-200 text-stone-800 text-xs font-medium" data-testid="badge-blocked">Blokkert</span>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-0 border border-stone-200 divide-x divide-stone-200">
          <KpiCell icon={<TrendingUp size={11} />} label="RFM" value={getRfmBadge(customer.rfmSegment)} testId="kpi-rfm" />
          <KpiCell icon={<DollarSign size={11} />} label="CLV" value={<span className="font-bold text-stone-900">{formatKr(customer.clv)}</span>} testId="kpi-clv" />
          <KpiCell icon={<ShoppingCart size={11} />} label="Ordrer" value={<span className="font-bold text-stone-900">{ordersCount}</span>} testId="kpi-orders" />
          <KpiCell icon={<Calendar size={11} />} label="Første" value={<span className="text-stone-700">{formatDate(customer.firstOrderAt)}</span>} testId="kpi-first-order" />
          <KpiCell icon={<Calendar size={11} />} label="Siste" value={<span className="text-stone-700">{formatDate(customer.lastOrderAt)}</span>} testId="kpi-last-order" />
        </div>
      </div>
    </div>
  );
}

function KpiCell({ icon, label, value, testId }: { icon: React.ReactNode; label: string; value: React.ReactNode; testId: string }) {
  return (
    <div className="px-4 py-3 min-w-[110px]" data-testid={testId}>
      <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">{icon} {label}</div>
      <div className="mt-1 text-sm">{value}</div>
    </div>
  );
}

function HubTabs({ active, onChange }: { active: HubTab; onChange: (t: HubTab) => void }) {
  const tabs: { key: HubTab; label: string; icon: React.ReactNode }[] = [
    { key: "profile", label: "Profil", icon: <Users size={14} /> },
    { key: "orders", label: "Ordrehistorikk", icon: <ShoppingCart size={14} /> },
    { key: "timeline", label: "Sporings-tidslinje", icon: <Activity size={14} /> },
    { key: "communications", label: "Kommunikasjon", icon: <MessageSquare size={14} /> },
    { key: "ai", label: "AI-anbefalinger", icon: <Sparkles size={14} /> },
  ];
  return (
    <div className="border border-stone-200 bg-white flex flex-wrap" data-testid="tabs-customer-hub">
      {tabs.map(t => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`flex items-center gap-2 px-4 py-3 text-sm border-r border-stone-200 transition-colors ${
            active === t.key ? "bg-stone-100 text-stone-900 font-medium border-b-2 border-b-[#D4AF37]" : "text-stone-600 hover:bg-stone-50"
          }`}
          data-testid={`tab-${t.key}`}
        >
          {t.icon} {t.label}
        </button>
      ))}
    </div>
  );
}

function ProfileTab({ customer, addresses }: { customer: Customer; addresses: CustomerAddress[] }) {
  return (
    <div className="space-y-5" data-testid="panel-profile-tab">
      <ActiveConsentsCard customerId={customer.id} />
      <div className="grid md:grid-cols-2 gap-5">
        <div className="border border-stone-200 bg-white p-5" data-testid="panel-customer-stats">
          <h3 className="text-sm font-medium text-stone-800 mb-3">Kundestatistikk</h3>
          <dl className="space-y-2 text-sm">
            <Row label="Ordrer" value={String(customer.totalOrders)} />
            <Row label="Total omsetning" value={formatKr(customer.totalRevenue)} />
            <Row label="CLV" value={formatKr(customer.clv)} />
            <Row label="Kansellerte ordrer" value={String(customer.cancelledOrders)} />
            <Row label="Svindelscore" value={String(customer.fraudScore)} />
            <Row label="Abonnement" value={customer.subscriptionStatus || "ingen"} />
            {customer.subscriptionDurationDays && <Row label="Abo-varighet" value={`${customer.subscriptionDurationDays} dager`} />}
            {customer.totalRenewals !== null && customer.totalRenewals !== undefined && <Row label="Fornyelser" value={String(customer.totalRenewals)} />}
          </dl>
        </div>

        <div className="border border-stone-200 bg-white p-5" data-testid="panel-attribution">
          <h3 className="text-sm font-medium text-stone-800 mb-3">Attribusjon</h3>
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Første berøring</p>
              <Row label="Kilde" value={customer.firstUtmSource || "—"} />
              <Row label="Medium" value={customer.firstUtmMedium || "—"} />
              <Row label="Kampanje" value={customer.firstUtmCampaign || "—"} />
              {customer.firstLandingPage && <Row label="Landingside" value={shortenUrl(customer.firstLandingPage)} />}
            </div>
            <div className="border-t border-stone-100 pt-3">
              <p className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Siste berøring</p>
              <Row label="Kilde" value={customer.lastUtmSource || "—"} />
              <Row label="Medium" value={customer.lastUtmMedium || "—"} />
              <Row label="Kampanje" value={customer.lastUtmCampaign || "—"} />
            </div>
          </div>
        </div>
      </div>

      <div className="border border-stone-200 bg-white p-5" data-testid="panel-addresses">
        <h3 className="text-sm font-medium text-stone-800 mb-3 flex items-center gap-2"><MapPin size={14} /> Adresser ({addresses.length})</h3>
        {addresses.length === 0 ? (
          <p className="text-sm text-stone-500 italic">Ingen adresser registrert</p>
        ) : (
          <div className="space-y-2">
            {addresses.map(a => (
              <div key={a.id} className="border border-stone-100 p-3 text-sm" data-testid={`row-address-${a.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="text-stone-700">
                    {a.address}
                    {a.zipCode && `, ${a.zipCode}`}
                    {a.city && ` ${a.city}`}
                  </div>
                  <div className="text-[11px] text-stone-500 shrink-0">
                    {a.timesUsed}× brukt · sist {formatDate(a.lastUsedAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-center text-sm">
      <span className="text-stone-500">{label}</span>
      <span className="text-stone-800 font-medium">{value}</span>
    </div>
  );
}

// Task #596 — "Aktive samtykker"-widget. Henter siste isCurrent=true-rad
// per front kunden har vært på via /api/admin/cookie-banner/_/consents
// (endepunktet aksepterer customerId-filter siden Task #588). Kundeservice
// kan dermed se "har kunden sagt ja til markedsføring?" uten å åpne CMP-
// redaktøren — men "Se full historikk"-lenken sender dem dit med kunde-
// filteret forhåndsutfylt om de trenger hele audit-loggen.
function ActiveConsentsCard({ customerId }: { customerId: string }) {
  const [, setLocation] = useLocation();
  const frontsQ = useFronts();
  const [overrideRow, setOverrideRow] = useState<ConsentRow | null>(null);
  const consentsUrl = `/api/admin/cookie-banner/_/consents?customerId=${encodeURIComponent(customerId)}&currentOnly=true&limit=50`;
  const { data, isLoading, isError } = useQuery<{ consents: ConsentRow[] }>({
    queryKey: ["customer-consents", customerId],
    queryFn: () => apiRequest<{ consents: ConsentRow[] }>(consentsUrl),
  });

  // Endepunktet returnerer allerede kun isCurrent=true, men kunder kan ha
  // én rad per front. Dedupliser defensivt på frontId og behold den
  // nyeste createdAt om noe overlapper.
  const byFront = useMemo(() => {
    const map = new Map<string, ConsentRow>();
    for (const c of data?.consents ?? []) {
      const key = c.frontId ?? "__global__";
      const existing = map.get(key);
      if (!existing || new Date(c.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
        map.set(key, c);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [data?.consents]);

  const frontName = (id: string | null) => {
    if (!id) return "Global";
    return frontsQ.data?.find((f) => f.id === id)?.name ?? `Front ${id.slice(0, 8)}`;
  };

  const sourceLabel = (s: string) => {
    switch (s) {
      case "banner": return "banner";
      case "preferences_modal": return "preferences";
      case "admin_override": return "admin";
      case "api": return "api";
      default: return s;
    }
  };

  const historyHref = `/admin/innhold/cmp?customerId=${encodeURIComponent(customerId)}`;

  return (
    <div className="border border-stone-200 bg-white p-5" data-testid="panel-active-consents">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2">
          <ShieldCheck size={14} className="text-stone-600" /> Aktive samtykker
          {byFront.length > 0 && (
            <span className="text-xs text-stone-500 font-normal">({byFront.length} front{byFront.length === 1 ? "" : "er"})</span>
          )}
        </h3>
        <button
          type="button"
          onClick={() => setLocation(historyHref)}
          className="text-xs text-stone-600 hover:text-stone-900 flex items-center gap-1"
          data-testid="link-consent-history"
        >
          Se full historikk <ExternalLink size={11} />
        </button>
      </div>

      {isLoading && (
        <div className="text-sm text-stone-500 italic" data-testid="loading-active-consents">
          Henter samtykker…
        </div>
      )}

      {isError && (
        <div className="text-sm text-stone-500 italic" data-testid="error-active-consents">
          Kunne ikke hente samtykker.
        </div>
      )}

      {!isLoading && !isError && byFront.length === 0 && (
        <p className="text-sm text-stone-500 italic" data-testid="empty-active-consents">
          Ingen samtykker registrert for denne kunden ennå.
        </p>
      )}

      {byFront.length > 0 && (
        <div className="space-y-2">
          {byFront.map((c) => {
            const enabled = Object.entries(c.purposes ?? {})
              .filter(([, v]) => v)
              .map(([k]) => k);
            const frontKey = c.frontId ?? "global";
            return (
              <div
                key={c.id}
                className="border border-stone-100 p-3"
                data-testid={`row-active-consent-${frontKey}`}
              >
                <div className="flex items-center justify-between gap-3 mb-2">
                  <span
                    className="text-xs font-medium text-stone-700 flex items-center gap-1.5"
                    data-testid={`text-consent-front-${frontKey}`}
                  >
                    <Globe size={11} className="text-stone-500" />
                    {frontName(c.frontId)}
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className="text-[11px] text-stone-500"
                      data-testid={`text-consent-meta-${frontKey}`}
                    >
                      Oppdatert {formatDateTime(c.createdAt)} · kilde: {sourceLabel(c.source)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOverrideRow(c)}
                      className="text-[11px] font-medium text-stone-700 hover:text-stone-900 underline underline-offset-2"
                      data-testid={`button-withdraw-consent-${frontKey}`}
                    >
                      Trekk tilbake
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {enabled.length > 0 ? (
                    enabled.map((k) => (
                      <span
                        key={k}
                        className="px-2 py-0.5 bg-stone-100 text-stone-700 text-[11px] font-medium"
                        data-testid={`pill-consent-${frontKey}-${k}`}
                      >
                        {k}
                      </span>
                    ))
                  ) : (
                    <span
                      className="text-[11px] text-stone-500 italic"
                      data-testid={`pill-consent-empty-${frontKey}`}
                    >
                      avvist alle
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <WithdrawConsentDialog
        customerId={customerId}
        row={overrideRow}
        frontLabel={overrideRow ? frontName(overrideRow.frontId) : ""}
        onClose={() => setOverrideRow(null)}
      />
    </div>
  );
}

// Task #879 — bekreftelses-dialog som lar kundeservice toggle hvilke
// kategorier kunden fortsatt skal ha aktive på en gitt front og lagrer
// resultatet via admin-override-endepunktet.
function WithdrawConsentDialog({
  customerId,
  row,
  frontLabel,
  onClose,
}: {
  customerId: string;
  row: ConsentRow | null;
  frontLabel: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  // Synkroniser lokal toggle-state hver gang en ny rad åpnes — vi
  // pre-fyller med kundens nåværende verdier slik at en agent kan
  // skru av kun det kunden ber om uten å miste andre kategorier.
  useEffect(() => {
    if (row) {
      const purposes = row.purposes ?? {};
      const seeded: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(purposes)) {
        seeded[k] = Boolean(v);
      }
      // Hvis ingen kategorier finnes ennå, gi i det minste markedsføring
      // som en toggle å skru av (vanligste support-scenarioet).
      if (Object.keys(seeded).length === 0) seeded.marketing = false;
      setDraft(seeded);
      setError(null);
    }
  }, [row?.id]);

  const save = useMutation({
    mutationFn: () =>
      apiRequest<{ ok: boolean }>(`/api/admin/cookie-banner/_/consents/admin-override`, {
        method: "POST",
        body: JSON.stringify({
          customerId,
          frontId: row?.frontId ?? null,
          purposes: draft,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customer-consents", customerId] });
      toast({ title: "Samtykke oppdatert", description: "Endringen er logget i audit-loggen." });
      onClose();
    },
    onError: (err: Error) => setError(err.message),
  });

  const open = row !== null;
  const handleOpenChange = (o: boolean) => {
    if (!o && !save.isPending) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="rounded-none max-w-md" data-testid="dialog-withdraw-consent">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck size={16} /> Endre samtykker — {frontLabel}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-stone-600">
            Skru av kategoriene kunden ber om å ikke lenger motta. Endringen logges som <code>admin_override</code> i audit-loggen.
          </p>
          <div className="space-y-2">
            {Object.keys(draft).length === 0 && (
              <p className="text-sm text-stone-500 italic">Ingen kategorier å endre.</p>
            )}
            {Object.entries(draft).map(([key, value]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 border border-stone-200 px-3 py-2 cursor-pointer hover:bg-stone-50"
                data-testid={`row-toggle-consent-${key}`}
              >
                <span className="text-sm text-stone-700 capitalize">{key}</span>
                <input
                  type="checkbox"
                  checked={value}
                  onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.checked }))}
                  className="h-4 w-4 accent-stone-800"
                  data-testid={`checkbox-consent-${key}`}
                />
              </label>
            ))}
          </div>
          {error && (
            <p className="text-xs text-red-600" data-testid="error-withdraw-consent">{error}</p>
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onClose()}
            disabled={save.isPending}
            className="rounded-none"
            data-testid="button-cancel-withdraw"
          >
            Avbryt
          </Button>
          <Button
            type="button"
            onClick={() => save.mutate()}
            disabled={save.isPending || Object.keys(draft).length === 0}
            className="rounded-none"
            data-testid="button-confirm-withdraw"
          >
            {save.isPending ? "Lagrer…" : "Lagre endring"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OrdersTab({ orders, onOpenOrder }: { orders: CustomerOrder[]; onOpenOrder: (o: Order) => void }) {
  return (
    <div className="border border-stone-200 bg-white" data-testid="panel-orders-tab">
      <div className="px-5 py-3 border-b border-stone-200">
        <h3 className="text-sm font-medium text-stone-800">Ordrehistorikk ({orders.length})</h3>
      </div>
      {orders.length === 0 ? (
        <div className="px-5 py-8 text-center text-stone-500 text-sm">Ingen ordrer</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-stone-50">
            <tr>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Dato</th>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Ordre-ID</th>
              <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Verdi</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Status</th>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kilde</th>
              <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Detaljer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {orders.map(o => (
              <tr key={o.id} data-testid={`row-order-${o.id}`} className="hover:bg-stone-50 cursor-pointer" onClick={() => onOpenOrder(o)}>
                <td className="py-2.5 px-4 text-stone-700">{formatDateTime(o.createdAt)}</td>
                <td className="py-2.5 px-4 text-stone-600 font-mono text-xs">
                  {o.wooOrderId ? `#${o.wooOrderId}` : o.id.slice(0, 8)}
                </td>
                <td className="py-2.5 px-4 text-right text-stone-800 font-medium tabular-nums">{formatKr(o.orderValue || 0)}</td>
                <td className="py-2.5 px-4 text-center">{getStatusBadge(o.status)}</td>
                <td className="py-2.5 px-4 text-stone-600 text-xs">{o.utmSource || "—"}</td>
                <td className="py-2.5 px-4 text-right">
                  <button
                    onClick={(e) => { e.stopPropagation(); onOpenOrder(o); }}
                    className="inline-flex items-center gap-1 text-xs text-stone-700 hover:text-[#D4AF37]"
                    data-testid={`button-view-order-${o.id}`}
                  >
                    <Eye size={12} /> Se ordre
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function TimelineTab({ customerId }: { customerId: string }) {
  const { data, isLoading } = useQuery<TimelineData>({
    queryKey: ["customer-timeline", customerId],
    queryFn: () => apiRequest<TimelineData>(`/api/admin/customers/${customerId}/timeline`),
  });

  const items = useMemo(() => {
    if (!data) return [];
    const all: Array<{ kind: string; ts: string; label: string; sub?: string; visitorId?: string; meta?: string }> = [];
    for (const pv of data.pageViews) {
      all.push({
        kind: "pageview",
        ts: pv.createdAt,
        label: pv.title || shortenUrl(pv.url),
        sub: shortenUrl(pv.url),
        visitorId: pv.visitorId,
        meta: pv.duration ? `${pv.duration}s` : undefined,
      });
    }
    for (const fe of data.funnelEvents) {
      all.push({ kind: "funnel", ts: fe.createdAt, label: `Funnel: ${fe.step}`, sub: fe.page ? shortenUrl(fe.page) : undefined, visitorId: fe.visitorId });
    }
    for (const tp of data.touchpoints) {
      const parts: string[] = [];
      if (tp.scrollDepthMax) parts.push(`scroll ${tp.scrollDepthMax}%`);
      if (tp.ctaClickCount) parts.push(`${tp.ctaClickCount} CTA-klikk`);
      if (tp.timeOnPageMs) parts.push(`${Math.round(tp.timeOnPageMs / 1000)}s`);
      all.push({ kind: "touchpoint", ts: tp.createdAt, label: shortenUrl(tp.page), sub: parts.join(" · "), visitorId: tp.visitorId });
    }
    for (const o of data.orders) {
      all.push({ kind: "order", ts: o.createdAt, label: `Ordre ${o.wooOrderId ? `#${o.wooOrderId}` : o.id.slice(0, 8)}`, sub: `${formatKr(o.orderValue || 0)} · ${o.status}`, visitorId: o.visitorId ?? undefined });
    }
    return all.sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime()).slice(0, 200);
  }, [data]);

  if (isLoading) {
    return (
      <div className="border border-stone-200 bg-white p-8 flex justify-center" data-testid="loading-timeline">
        <Loader2 className="animate-spin text-stone-400" size={24} />
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="panel-timeline-tab">
      <div className="border border-stone-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium text-stone-800">Tverrøkts-tidslinje</h3>
            <p className="text-xs text-stone-500 mt-1">
              {data?.visitorIds.length ?? 0} unike besøkende-ID-er · {data?.sessions.length ?? 0} økter · {data?.pageViews.length ?? 0} sidevisninger · {data?.funnelEvents.length ?? 0} funnel-hendelser
            </p>
          </div>
        </div>
      </div>

      {data?.sessions && data.sessions.length > 0 && (
        <div className="border border-stone-200 bg-white" data-testid="panel-sessions">
          <div className="px-5 py-3 border-b border-stone-200">
            <h4 className="text-sm font-medium text-stone-800">Økter</h4>
          </div>
          <div className="divide-y divide-stone-100">
            {data.sessions.slice(0, 10).map(s => (
              <div key={s.id} className="px-5 py-3 text-sm" data-testid={`row-session-${s.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-stone-700">
                      <Globe size={12} className="text-stone-500" />
                      <span className="text-xs font-medium">{s.utmSource || "direkte"}</span>
                      {s.utmCampaign && <span className="text-xs text-stone-500">· {s.utmCampaign}</span>}
                    </div>
                    {s.landingPage && <p className="text-xs text-stone-500 mt-1 truncate">{shortenUrl(s.landingPage)}</p>}
                  </div>
                  <div className="text-right text-[11px] text-stone-500 shrink-0">
                    <div>{formatDateTime(s.firstSeen)}</div>
                    <div>{s.device || "—"} · {s.country || "—"}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="border border-stone-200 bg-white" data-testid="panel-events">
        <div className="px-5 py-3 border-b border-stone-200">
          <h4 className="text-sm font-medium text-stone-800">Hendelser</h4>
        </div>
        {items.length === 0 ? (
          <div className="px-5 py-8 text-center text-stone-500 text-sm">Ingen hendelser registrert</div>
        ) : (
          <div className="divide-y divide-stone-100">
            {items.map((item, idx) => (
              <div key={idx} className="px-5 py-3 text-sm flex items-start gap-3" data-testid={`row-event-${idx}`}>
                <div className="shrink-0 mt-0.5">
                  {item.kind === "order" && <ShoppingCart size={14} className="text-[#D4AF37]" />}
                  {item.kind === "funnel" && <CheckCircle2 size={14} className="text-stone-500" />}
                  {item.kind === "pageview" && <Eye size={14} className="text-stone-400" />}
                  {item.kind === "touchpoint" && <Activity size={14} className="text-stone-500" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-stone-800 font-medium truncate">{item.label}</span>
                    {item.meta && <span className="text-[11px] text-stone-500 shrink-0">{item.meta}</span>}
                  </div>
                  {item.sub && <p className="text-xs text-stone-500 truncate">{item.sub}</p>}
                </div>
                <div className="text-[11px] text-stone-500 shrink-0">{formatDateTime(item.ts)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Task #915 — bygger payload for re-sending mot
// /api/admin/survey-approval-queue/:queueId/reply. Returnerer null når
// raden mangler informasjon vi trenger for retry (f.eks. SMS-rader, eller
// e-post uten queueId i metadata). Templated-rader sender kun templateType
// + variables; fritekst-rader (type=support_freeform_reply) sender
// subjectOverride + bodyOverride hentet fra subject/textContent.
function buildSupportRetryPayload(log: CommunicationLog): {
  queueId: string;
  body: Record<string, unknown>;
} | null {
  if (log.channel !== "email") return null;
  const meta = (log.metadata && typeof log.metadata === "object") ? log.metadata as Record<string, unknown> : null;
  const queueId = meta && typeof meta.queueId === "string" ? meta.queueId : null;
  if (!queueId) return null;
  if (log.type === "support_freeform_reply") {
    if (!log.subject || !log.textContent) return null;
    return {
      queueId,
      body: {
        channel: "email",
        templateType: "support_freeform_reply",
        subjectOverride: log.subject,
        bodyOverride: log.textContent,
      },
    };
  }
  const templateType = meta && typeof meta.templateType === "string" ? meta.templateType : log.type;
  const variables = meta && meta.variables && typeof meta.variables === "object"
    ? meta.variables as Record<string, string>
    : {};
  return {
    queueId,
    body: {
      channel: "email",
      templateType,
      variables,
    },
  };
}

// Task #996 — sjekker om en feilet rad kan re-sendes via den generiske
// utboks-retry-ruten (/api/admin/communication-log/:id/retry). Denne ruten
// gjenoppbygger meldingen fra lagret html/text på raden, så vi krever
// minst tekstinnhold for SMS og minst html eller tekst for e-post.
function canRetryViaOutbox(log: CommunicationLog): boolean {
  if (log.status !== "failed" && log.status !== "bouncing") return false;
  if (log.channel !== "email" && log.channel !== "sms") return false;
  // For SMS holder textContent på selve raden, for e-post stoler vi på det
  // server-deriverte hasRetryableContent-flagget (htmlContent sendes ikke i
  // listing-payloaden for å holde størrelsen nede).
  if (log.channel === "sms") return Boolean(log.textContent);
  return Boolean(log.hasRetryableContent || log.textContent);
}

function CommunicationsTab({ customerId }: { customerId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<CommunicationLog[]>({
    queryKey: ["customer-communications", customerId],
    queryFn: () => apiRequest<CommunicationLog[]>(`/api/admin/customers/${customerId}/communications`),
  });

  // Task #997 — idempotency-nøkler per failed log id. Vi gjenbruker samme
  // nøkkel innen et 30-sekunders vindu slik at dobbel-klikk fra samme
  // bruker (eller fra to faner samtidig) blir deduplisert på serveren.
  // Etter vinduet utløper genereres en ny nøkkel slik at en bevisst
  // ny retry senere fortsatt går igjennom.
  const idempotencyKeysRef = useRef<Map<string, { key: string; expiresAt: number }>>(new Map());
  const getIdempotencyKey = (logId: string): string => {
    const now = Date.now();
    const existing = idempotencyKeysRef.current.get(logId);
    if (existing && existing.expiresAt > now) return existing.key;
    const key = `retry-${logId}-${now}-${Math.random().toString(36).slice(2, 10)}`;
    idempotencyKeysRef.current.set(logId, { key, expiresAt: now + 30_000 });
    return key;
  };

  // Task #915 — re-poster mot /reply med samme subject/body/templateType.
  // Endepunktet logger en ny communication_logs-rad selv (med ny status),
  // så vi invalider bare query'en når mutationen fullføres.
  const retryMutation = useMutation({
    mutationFn: async (log: CommunicationLog) => {
      const payload = buildSupportRetryPayload(log);
      if (!payload) throw new Error("Mangler informasjon for å sende på nytt");
      const idempotencyKey = getIdempotencyKey(log.id);
      return apiRequest<{ ok: boolean; sentOk: boolean; deduplicated?: boolean; error?: string | null }>(
        `/api/admin/survey-approval-queue/${payload.queueId}/reply`,
        { method: "POST", body: JSON.stringify({ ...payload.body, idempotencyKey }) },
      );
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
      if (res?.deduplicated) {
        toast({
          title: "Allerede sendt",
          description: "Forrige forsøk er fortsatt under behandling — vi sendte ikke på nytt.",
        });
      } else if (res?.sentOk) {
        toast({ title: "Sendt på nytt", description: "Meldingen ble levert." });
      } else {
        toast({
          title: "Forsøk logget",
          description: res?.error ? `Utsending feilet igjen: ${res.error}` : "Utsending feilet igjen — se loggen.",
          variant: "destructive",
        });
      }
    },
    onError: (e: unknown) => {
      toast({
        title: "Kunne ikke sende på nytt",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    },
  });

  // Task #1455 — kvitter ut den automatiske handoff-raden slik at det blir
  // tydelig at en agent har overtatt saken. Endepunktet skriver ack-info
  // inn i metadata på communication-log-raden og speiler det til
  // survey_approval_queue.
  const ackHandoffMutation = useMutation({
    mutationFn: async (log: CommunicationLog) => {
      return apiRequest<{
        ok: boolean;
        alreadyAcknowledged?: boolean;
        acknowledgedAt?: string;
        acknowledgedBy?: string;
        acknowledgedByName?: string | null;
        queueUpdated?: boolean;
      }>(
        `/api/admin/communication-log/${log.id}/acknowledge-handoff`,
        { method: "POST" },
      );
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
      if (res?.alreadyAcknowledged) {
        toast({
          title: "Allerede tildelt",
          description: res.acknowledgedByName
            ? `${res.acknowledgedByName} har allerede tatt saken.`
            : "Saken er allerede kvittert ut.",
        });
      } else {
        toast({
          title: "Du har tatt saken",
          description: res?.queueUpdated
            ? "Handoff-raden og support-køen er oppdatert."
            : "Handoff-raden er oppdatert.",
        });
      }
    },
    onError: (e: unknown) => {
      toast({
        title: "Kunne ikke kvittere ut",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    },
  });

  // Task #996 — generisk retry for feilede rader uten metadata.queueId
  // Note: /retry-ruten oppdaterer raden in-place (retryCount++, status,
  // errorMessage) selv når Resend/Twilio-utsendingen feiler igjen — derfor
  // inval'er vi query'en både ved suksess og feil slik at UI alltid speiler
  // siste tilstand fra serveren.
  // (ordrebekreftelse, abandoned-cart, marketing-flows, SMS-rader). Ruten
  // oppdaterer den eksisterende communication_logs-raden in-place
  // (status='sent' / 'failed' + retry_count++), så vi inval'er bare query'en.
  const outboxRetryMutation = useMutation({
    mutationFn: async (log: CommunicationLog) => {
      return apiRequest<{ ok: boolean; status: string; messageId?: string | null; error?: string }>(
        `/api/admin/communication-log/${log.id}/retry`,
        { method: "POST" },
      );
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
      if (res?.status === "sent") {
        toast({ title: "Sendt på nytt", description: "Meldingen ble levert via utboks." });
      } else {
        toast({
          title: "Forsøk logget",
          description: res?.error ? `Utsending feilet igjen: ${res.error}` : "Utsending feilet igjen — se loggen.",
          variant: "destructive",
        });
      }
    },
    onError: (e: unknown) => {
      queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
      toast({
        title: "Kunne ikke sende på nytt",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="border border-stone-200 bg-white p-8 flex justify-center" data-testid="loading-communications">
        <Loader2 className="animate-spin text-stone-400" size={24} />
      </div>
    );
  }

  const logs = data || [];
  const failedCount = logs.filter(l => l.status === "failed").length;

  return (
    <div className="border border-stone-200 bg-white" data-testid="panel-communications-tab">
      <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
        <h3 className="text-sm font-medium text-stone-800">Kommunikasjonslogg ({logs.length})</h3>
        {failedCount > 0 && (
          <span
            className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded"
            data-testid="badge-comm-failed-count"
          >
            <AlertTriangle size={12} />
            {failedCount} feilet
          </span>
        )}
      </div>
      {logs.length === 0 ? (
        <div className="px-5 py-8 text-center text-stone-500 text-sm">Ingen kommunikasjon registrert</div>
      ) : (
        <div className="divide-y divide-stone-100">
          {logs.map(log => {
            const isFailed = log.status === "failed";
            const retryPayload = isFailed ? buildSupportRetryPayload(log) : null;
            const isRetrying = retryMutation.isPending && retryMutation.variables?.id === log.id;
            // Task #996 — vis "Prøv igjen via utboks" når det _ikke_ finnes
            // en queueId-basert support-retry, men raden har lagret innhold
            // vi kan re-sende. Dekker ordrebekreftelse, abandoned-cart,
            // marketing-flows og SMS-rader uten queueId.
            const showOutboxRetry = isFailed && !retryPayload && canRetryViaOutbox(log);
            const isOutboxRetrying =
              outboxRetryMutation.isPending && outboxRetryMutation.variables?.id === log.id;
            // Task #998 — markér rader som er generert automatisk av systemet
            // (f.eks. "survey_negative_followup" som skrives ved submit av et
            // negativt undersøkelses-svar) slik at første support-respondent
            // ser eksplisitt at ingen menneskelig agent har sett saken ennå.
            // Vi godtar både den nye metadata-markøren og selve type-koden,
            // slik at eldre rader uten markør i metadata fortsatt får merket.
            const meta = (log.metadata && typeof log.metadata === "object")
              ? (log.metadata as Record<string, unknown>)
              : null;
            const metaSource = typeof meta?.source === "string" ? (meta.source as string) : null;
            const metaAutoHandoff = meta?.autoHandoff === true;
            const isAutoHandoff =
              metaSource === "auto_handoff" ||
              metaAutoHandoff ||
              log.type === "survey_negative_followup";
            const handoffTrigger = typeof meta?.handoffTrigger === "string"
              ? (meta.handoffTrigger as string)
              : null;
            const handoffGeneratedAt = typeof meta?.handoffGeneratedAt === "string"
              ? (meta.handoffGeneratedAt as string)
              : null;
            // Task #1455 — leser ack-info fra metadata for å vise hvem som
            // tok saken og dempe det automatiske merket.
            const acknowledgedAt = typeof meta?.acknowledgedAt === "string"
              ? (meta.acknowledgedAt as string)
              : null;
            const acknowledgedByName = typeof meta?.acknowledgedByName === "string"
              ? (meta.acknowledgedByName as string)
              : null;
            const acknowledgedBy = typeof meta?.acknowledgedBy === "string"
              ? (meta.acknowledgedBy as string)
              : null;
            const isAcknowledged = isAutoHandoff && Boolean(acknowledgedAt);
            const isAckPending = ackHandoffMutation.isPending && ackHandoffMutation.variables?.id === log.id;
            const handoffTooltip = isAutoHandoff
              ? isAcknowledged
                ? `Tatt av ${acknowledgedByName ?? acknowledgedBy ?? "agent"}${
                    acknowledgedAt ? ` ${new Date(acknowledgedAt).toLocaleString("nb-NO")}` : ""
                  }.`
                : `Automatisk generert av systemet${
                    handoffTrigger === "negative_survey_submit"
                      ? " da kunden sendte inn et negativt tilfredshets-svar"
                      : ""
                  }. Ingen menneskelig agent har sett saken ennå.${
                    handoffGeneratedAt ? ` Generert ${new Date(handoffGeneratedAt).toLocaleString("nb-NO")}.` : ""
                  }`
              : "";
            return (
              <div
                key={log.id}
                className={`px-5 py-3 text-sm ${
                  isFailed
                    ? "bg-red-50/40 border-l-4 border-red-500"
                    : isAutoHandoff && !isAcknowledged
                      ? "bg-indigo-50/30 border-l-4 border-indigo-400"
                      : isAutoHandoff && isAcknowledged
                        ? "border-l-4 border-stone-200"
                        : ""
                }`}
                data-testid={`row-comm-${log.id}`}
                data-status={log.status}
                data-auto-handoff={isAutoHandoff ? "true" : undefined}
                data-handoff-acknowledged={isAcknowledged ? "true" : undefined}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      {isFailed && (
                        <span
                          className="inline-flex items-center text-red-600"
                          title={log.errorMessage ?? "Utsending feilet"}
                          data-testid={`icon-comm-failed-${log.id}`}
                          aria-label={`Utsending feilet${log.errorMessage ? `: ${log.errorMessage}` : ""}`}
                        >
                          <AlertTriangle size={14} />
                        </span>
                      )}
                      {isAutoHandoff && !isAcknowledged && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-help"
                          title={handoffTooltip}
                          aria-label={handoffTooltip}
                          data-testid={`badge-auto-handoff-${log.id}`}
                        >
                          <Bot size={11} />
                          Automatisk handoff
                        </span>
                      )}
                      {isAutoHandoff && isAcknowledged && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200 cursor-help"
                          title={handoffTooltip}
                          aria-label={handoffTooltip}
                          data-testid={`badge-handoff-acknowledged-${log.id}`}
                        >
                          <CheckCircle2 size={11} />
                          Tatt av {acknowledgedByName ?? "agent"}
                        </span>
                      )}
                      <span className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 ${log.channel === "email" ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"}`}>
                        {log.channel}
                      </span>
                      <span className="text-[10px] text-stone-500">{log.type}</span>
                      <span
                        className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                          log.status === "sent"
                            ? "bg-emerald-50 text-emerald-700"
                            : isFailed
                              ? "bg-red-100 text-red-700"
                              : log.status === "queued"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-stone-100 text-stone-600"
                        }`}
                        data-testid={`status-comm-${log.id}`}
                      >
                        {log.status}
                      </span>
                    </div>
                    <p className="text-stone-800 font-medium truncate">{log.subject || "(uten emne)"}</p>
                    <p className="text-xs text-stone-500 truncate mt-0.5">Til: {log.recipientAddress}</p>
                    {isFailed && log.errorMessage && (
                      <div
                        className="mt-2 flex items-start gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5"
                        data-testid={`text-comm-error-${log.id}`}
                      >
                        <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                        <span className="break-words">
                          <span className="font-semibold">Utsending feilet:</span> {log.errorMessage}
                        </span>
                      </div>
                    )}
                    {isFailed && !log.errorMessage && (
                      <div
                        className="mt-2 text-xs text-red-700"
                        data-testid={`text-comm-error-${log.id}`}
                      >
                        Utsending feilet (ingen feilmelding registrert).
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="text-[11px] text-stone-500">{formatDateTime(log.createdAt)}</div>
                    {isAutoHandoff && !isAcknowledged && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs border-indigo-300 text-indigo-700 hover:bg-indigo-50 hover:text-indigo-800"
                        disabled={ackHandoffMutation.isPending}
                        onClick={() => ackHandoffMutation.mutate(log)}
                        data-testid={`button-ack-handoff-${log.id}`}
                        title="Marker som sett og tildel saken til deg"
                      >
                        {isAckPending ? (
                          <><Loader2 size={12} className="mr-1 animate-spin" /> Tildeler…</>
                        ) : (
                          <><CheckCircle2 size={12} className="mr-1" /> Tildel meg</>
                        )}
                      </Button>
                    )}
                    {isAutoHandoff && isAcknowledged && acknowledgedAt && (
                      <div
                        className="text-[11px] text-stone-500 text-right"
                        data-testid={`text-handoff-acknowledged-at-${log.id}`}
                      >
                        Tatt av {acknowledgedByName ?? acknowledgedBy ?? "agent"}<br />
                        {formatDateTime(acknowledgedAt)}
                      </div>
                    )}
                    {isFailed && retryPayload && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
                        disabled={retryMutation.isPending}
                        onClick={() => retryMutation.mutate(log)}
                        data-testid={`button-comm-retry-${log.id}`}
                      >
                        {isRetrying ? (
                          <><Loader2 size={12} className="mr-1 animate-spin" /> Sender…</>
                        ) : (
                          <><RefreshCw size={12} className="mr-1" /> Prøv igjen</>
                        )}
                      </Button>
                    )}
                    {showOutboxRetry && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
                        disabled={outboxRetryMutation.isPending}
                        onClick={() => outboxRetryMutation.mutate(log)}
                        data-testid={`button-comm-outbox-retry-${log.id}`}
                        title="Re-sender meldingen via utboks-køen"
                      >
                        {isOutboxRetrying ? (
                          <><Loader2 size={12} className="mr-1 animate-spin" /> Sender…</>
                        ) : (
                          <><RefreshCw size={12} className="mr-1" /> Prøv igjen via utboks</>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface AiAction {
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
  actionType: "send_email" | "adjust_rfm" | "block_customer" | "manual_followup" | "note";
  params: { subject?: string; body?: string; rfmSegment?: string; note?: string };
}

interface AiRecommendations {
  summary: string;
  actions: AiAction[];
  generatedAt: string;
}

function AiTab({
  customerId, onSendEmail, onAdjustRfm,
}: {
  customerId: string;
  onSendEmail: (prefill?: EmailPrefill) => void;
  onAdjustRfm: (prefill?: RfmPrefill) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [data, setData] = useState<AiRecommendations | null>(null);

  const generate = useMutation({
    mutationFn: () => apiRequest<AiRecommendations>(`/api/admin/customers/${customerId}/recommendations`, { method: "POST" }),
    onSuccess: (r) => setData(r),
  });

  const blockMutation = useMutation({
    mutationFn: () => apiRequest(`/api/admin/customers/${customerId}/block`, { method: "PUT", body: JSON.stringify({ isBlocked: true }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-hub", customerId] });
      toast({ title: "Kunde blokkert" });
    },
  });

  const handleExecute = (action: AiAction) => {
    switch (action.actionType) {
      case "send_email":
        onSendEmail({ subject: action.params.subject, body: action.params.body });
        break;
      case "adjust_rfm":
        onAdjustRfm({ segment: action.params.rfmSegment });
        break;
      case "block_customer":
        if (confirm("Er du sikker på at du vil blokkere denne kunden?")) blockMutation.mutate();
        break;
      case "manual_followup":
        toast({ title: "Manuell oppfølging", description: action.params.note || action.description });
        break;
    }
  };

  const priorityColor = (p: string) =>
    p === "high" ? "border-l-[#D4AF37]" : p === "medium" ? "border-l-stone-400" : "border-l-stone-200";

  return (
    <div className="space-y-5" data-testid="panel-ai-tab">
      <div className="border border-stone-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2"><Sparkles size={14} className="text-[#D4AF37]" /> AI-anbefalinger</h3>
            <p className="text-xs text-stone-500 mt-1">Få konkrete forslag til neste handling for denne kunden.</p>
          </div>
          <Button
            onClick={() => generate.mutate()}
            disabled={generate.isPending}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-generate-recommendations"
          >
            {generate.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Sparkles size={14} className="mr-2" />}
            {data ? "Generer på nytt" : "Generer anbefalinger"}
          </Button>
        </div>
      </div>

      {generate.isError && (
        <div className="border border-stone-200 bg-stone-50 p-4 text-sm text-stone-700" data-testid="error-recommendations">
          {(generate.error as Error)?.message || "Kunne ikke generere anbefalinger"}
        </div>
      )}

      {data && (
        <>
          {data.summary && (
            <div className="border border-stone-200 bg-white p-5" data-testid="panel-ai-summary">
              <p className="text-[11px] text-stone-500 mb-2">Oppsummering · generert {formatDateTime(data.generatedAt)}</p>
              <p className="text-sm text-stone-800 leading-relaxed">{data.summary}</p>
            </div>
          )}

          <div className="space-y-3" data-testid="panel-ai-actions">
            {data.actions.map((action, idx) => (
              <div
                key={idx}
                className={`border border-stone-200 border-l-4 ${priorityColor(action.priority)} bg-white p-4`}
                data-testid={`card-recommendation-${idx}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[10px] uppercase font-semibold tracking-wider text-stone-500">
                        {action.priority === "high" ? "Høy prioritet" : action.priority === "medium" ? "Medium" : "Lav"}
                      </span>
                      <span className="text-[10px] uppercase text-stone-400">· {action.actionType.replace(/_/g, " ")}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-stone-900" data-testid={`text-recommendation-title-${idx}`}>{action.title}</h4>
                    <p className="text-sm text-stone-600 mt-1 leading-relaxed">{action.description}</p>
                    {action.actionType === "send_email" && action.params.subject && (
                      <p className="text-xs text-stone-500 mt-2 italic">Foreslått emne: {action.params.subject}</p>
                    )}
                    {action.actionType === "adjust_rfm" && action.params.rfmSegment && (
                      <p className="text-xs text-stone-500 mt-2 italic">Foreslått segment: {action.params.rfmSegment}</p>
                    )}
                  </div>
                  {action.actionType !== "note" && (
                    <Button
                      onClick={() => handleExecute(action)}
                      size="sm"
                      className="rounded-none bg-stone-900 hover:bg-stone-800 text-white shrink-0"
                      data-testid={`button-execute-recommendation-${idx}`}
                    >
                      Utfør
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {data.actions.length === 0 && (
              <div className="border border-stone-200 bg-white p-5 text-sm text-stone-500 italic">Ingen handlinger foreslått.</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ToolsSidebar({
  customer, onSendEmail, onMerge, onAdjustRfm,
}: {
  customer: Customer;
  onSendEmail: () => void;
  onMerge: () => void;
  onAdjustRfm: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const blockMutation = useMutation({
    mutationFn: (isBlocked: boolean) =>
      apiRequest(`/api/admin/customers/${customer.id}/block`, { method: "PUT", body: JSON.stringify({ isBlocked }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-hub", customer.id] });
      toast({ title: customer.isBlocked ? "Avblokkert" : "Blokkert" });
    },
  });

  const handleExport = () => {
    window.open(`/api/admin/customers/${customer.id}/export-csv`, "_blank");
  };

  return (
    <aside className="border border-stone-200 bg-white p-4 space-y-3 h-fit lg:sticky lg:top-4" data-testid="panel-tools-sidebar">
      <h3 className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Verktøy</h3>

      <Button
        onClick={onSendEmail}
        disabled={!customer.email}
        className="w-full rounded-none bg-stone-900 hover:bg-stone-800 text-white justify-start"
        data-testid="button-send-email"
      >
        <Send size={14} className="mr-2" /> Send e-post
      </Button>

      <Button
        onClick={handleExport}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-export-csv"
      >
        <Download size={14} className="mr-2" /> Eksporter CSV
      </Button>

      <Button
        onClick={onMerge}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-merge-duplicates"
      >
        <Merge size={14} className="mr-2" /> Slå sammen duplikater
      </Button>

      <Button
        onClick={onAdjustRfm}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-adjust-rfm"
      >
        <Sliders size={14} className="mr-2" /> RFM-justering
      </Button>

      <div className="border-t border-stone-100 pt-3">
        <Button
          onClick={() => blockMutation.mutate(!customer.isBlocked)}
          disabled={blockMutation.isPending}
          variant="outline"
          className={`w-full rounded-none justify-start ${customer.isBlocked ? "border-stone-300" : "border-stone-300 text-stone-700"}`}
          data-testid="button-toggle-block"
        >
          <AlertTriangle size={14} className="mr-2" />
          {customer.isBlocked ? "Avblokker kunde" : "Blokker kunde"}
        </Button>
      </div>
    </aside>
  );
}

interface EmailTemplate {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  variables: string[];
  isActive: boolean;
}

function htmlToPlainText(html: string): string {
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  return (tmp.textContent || tmp.innerText || "").trim();
}

function interpolateVars(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
}

function SendEmailDialog({
  customer, open, onOpenChange, onSent, prefill,
}: {
  customer: Customer;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSent: () => void;
  prefill?: EmailPrefill | null;
}) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [templateType, setTemplateType] = useState<string>("__custom__");
  const [error, setError] = useState<string | null>(null);

  const { data: templates } = useQuery<EmailTemplate[]>({
    queryKey: ["email-templates"],
    queryFn: () => apiRequest<EmailTemplate[]>(`/api/admin/email-templates`),
    enabled: open,
  });

  // Apply prefill (from AI action) when dialog opens
  useEffect(() => {
    if (open && prefill) {
      if (prefill.subject) setSubject(prefill.subject);
      if (prefill.body) setBody(prefill.body);
    }
  }, [open, prefill]);

  const applyTemplate = (type: string) => {
    setTemplateType(type);
    if (type === "__custom__") return;
    const tpl = templates?.find(t => t.type === type);
    if (!tpl) return;
    const vars: Record<string, string> = {
      firstName: customer.firstName || "kunde",
      lastName: customer.lastName || "",
      email: customer.email || "",
      phone: customer.phone,
    };
    setSubject(interpolateVars(tpl.subject, vars));
    setBody(htmlToPlainText(interpolateVars(tpl.htmlContent, vars)));
  };

  const handleClose = (o: boolean) => {
    if (!o) { setSubject(""); setBody(""); setTemplateType("__custom__"); setError(null); }
    onOpenChange(o);
  };

  const send = useMutation({
    mutationFn: () => apiRequest(`/api/admin/customers/${customer.id}/send-email`, {
      method: "POST",
      body: JSON.stringify({ subject, htmlContent: body.replace(/\n/g, "<br/>") }),
    }),
    onSuccess: () => {
      handleClose(false);
      onSent();
    },
    onError: (err: Error) => setError(err.message),
  });

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="rounded-none max-w-2xl" data-testid="dialog-send-email">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Send size={16} /> Send e-post til {customer.firstName || customer.phone}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">Til</label>
            <Input value={customer.email || ""} disabled className="rounded-none" data-testid="input-email-to" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">E-postmal</label>
            <Select value={templateType} onValueChange={applyTemplate}>
              <SelectTrigger className="rounded-none" data-testid="select-email-template">
                <SelectValue placeholder="Velg en mal eller skriv egen melding" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__custom__">Egen melding (ingen mal)</SelectItem>
                {templates?.filter(t => t.isActive).map(t => (
                  <SelectItem key={t.type} value={t.type} data-testid={`template-option-${t.type}`}>{t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-stone-500 mt-1">Maler henter forhåndsdefinert emne og innhold med {`{{firstName}}`}-tokens. Du kan redigere etterpå.</p>
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">Emne</label>
            <Input
              value={subject}
              onChange={e => setSubject(e.target.value)}
              className="rounded-none"
              placeholder="Emne for e-posten"
              data-testid="input-email-subject"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">Innhold</label>
            <Textarea
              value={body}
              onChange={e => setBody(e.target.value)}
              rows={10}
              className="rounded-none"
              placeholder="Skriv meldingen din her..."
              data-testid="input-email-body"
            />
          </div>
          {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2" data-testid="text-email-error">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} className="rounded-none" data-testid="button-email-cancel">Avbryt</Button>
          <Button
            onClick={() => send.mutate()}
            disabled={!subject || !body || send.isPending || !customer.email}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-email-send"
          >
            {send.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Send size={14} className="mr-2" />}
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MergeDuplicatesDialog({
  customerId, open, onOpenChange, onMerged,
}: {
  customerId: string; open: boolean; onOpenChange: (o: boolean) => void; onMerged: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const { data: candidates, isLoading } = useQuery<Customer[]>({
    queryKey: ["customer-duplicates", customerId],
    queryFn: () => apiRequest<Customer[]>(`/api/admin/customers/${customerId}/duplicates`),
    enabled: open,
  });

  const merge = useMutation({
    mutationFn: () => apiRequest(`/api/admin/customers/merge`, {
      method: "POST",
      body: JSON.stringify({ primaryId: customerId, duplicateIds: Array.from(selected) }),
    }),
    onSuccess: () => {
      setSelected(new Set()); setError(null);
      onOpenChange(false);
      onMerged();
    },
    onError: (err: Error) => setError(err.message),
  });

  const toggle = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none max-w-2xl" data-testid="dialog-merge-duplicates">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Merge size={16} /> Slå sammen duplikater</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-stone-600">Velg kundeprofiler å slå sammen til denne. Ordrer vil flyttes og duplikatene slettes.</p>
          {isLoading && <Loader2 className="animate-spin text-stone-400" size={20} />}
          {!isLoading && candidates && candidates.length === 0 && (
            <p className="text-sm text-stone-500 italic" data-testid="text-no-duplicates">Ingen mulige duplikater funnet</p>
          )}
          {candidates && candidates.length > 0 && (
            <div className="border border-stone-200 divide-y divide-stone-100 max-h-[300px] overflow-y-auto">
              {candidates.map(c => (
                <label key={c.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-stone-50" data-testid={`row-duplicate-${c.id}`}>
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={() => toggle(c.id)}
                    data-testid={`checkbox-duplicate-${c.id}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-stone-800 truncate">{c.firstName || ""} {c.lastName || ""} <span className="text-stone-500">— {c.phone}</span></div>
                    <div className="text-xs text-stone-500">{c.email || "—"} · {c.totalOrders} ordrer · {formatKr(c.totalRevenue)}</div>
                  </div>
                </label>
              ))}
            </div>
          )}
          {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-none" data-testid="button-merge-cancel">Avbryt</Button>
          <Button
            onClick={() => merge.mutate()}
            disabled={selected.size === 0 || merge.isPending}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-merge-confirm"
          >
            {merge.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Merge size={14} className="mr-2" />}
            Slå sammen ({selected.size})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AdjustRfmDialog({
  customer, open, onOpenChange, onSaved, prefill,
}: {
  customer: Customer; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void;
  prefill?: RfmPrefill | null;
}) {
  const [segment, setSegment] = useState(customer.rfmSegment || "new");
  const [recency, setRecency] = useState(String(customer.rfmRecency ?? ""));
  const [frequency, setFrequency] = useState(String(customer.rfmFrequency ?? ""));
  const [monetary, setMonetary] = useState(String(customer.rfmMonetary ?? ""));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && prefill?.segment) setSegment(prefill.segment);
  }, [open, prefill]);

  const save = useMutation({
    mutationFn: () => apiRequest(`/api/admin/customers/${customer.id}/rfm-adjust`, {
      method: "PUT",
      body: JSON.stringify({
        rfmSegment: segment,
        rfmRecency: recency ? Number(recency) : undefined,
        rfmFrequency: frequency ? Number(frequency) : undefined,
        rfmMonetary: monetary ? Number(monetary) : undefined,
      }),
    }),
    onSuccess: () => {
      setError(null);
      onOpenChange(false);
      onSaved();
    },
    onError: (err: Error) => setError(err.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none max-w-md" data-testid="dialog-adjust-rfm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sliders size={16} /> Manuell RFM-justering</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">Segment</label>
            <Select value={segment} onValueChange={setSegment}>
              <SelectTrigger className="rounded-none" data-testid="select-rfm-segment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RFM_SEGMENTS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1 block">R</label>
              <Input value={recency} onChange={e => setRecency(e.target.value)} type="number" className="rounded-none" data-testid="input-rfm-recency" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1 block">F</label>
              <Input value={frequency} onChange={e => setFrequency(e.target.value)} type="number" className="rounded-none" data-testid="input-rfm-frequency" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1 block">M</label>
              <Input value={monetary} onChange={e => setMonetary(e.target.value)} type="number" className="rounded-none" data-testid="input-rfm-monetary" />
            </div>
          </div>
          <p className="text-[11px] text-stone-500">Manuell justering overstyrer den automatiske RFM-beregningen til neste re-beregning.</p>
          {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-none" data-testid="button-rfm-cancel">Avbryt</Button>
          <Button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-rfm-save"
          >
            {save.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : null}
            Lagre
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default CustomerHub;
