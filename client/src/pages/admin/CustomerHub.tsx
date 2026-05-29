import { useState, useMemo, useEffect, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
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
  Pin,
  PinOff,
  MessageCircle,
  Pencil,
  Trash2,
  StickyNote,
  MessageSquareText,
  Radio,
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  useFronts,
  useCustomerNotes,
  useCreateCustomerNote,
  useUpdateCustomerNote,
  useDeleteCustomerNote,
  useCustomerActivityComments,
  useUpdateActivityComment,
  type CustomerActivityComment,
  useCreateActivityComment,
  useDeleteActivityComment,
  useSendCustomerSms,
  useNoteRevisions,
  useActivityCommentRevisions,
  type CommentRevisionResponse,
} from "@/hooks/useAdminApi";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAdminMe } from "@/hooks/useAdminMe";
import { useWebSocket } from "@/hooks/useWebSocket";
import { AiMarkdown } from "@/components/admin/AiMarkdown";
import { MentionTextarea } from "@/components/admin/MentionTextarea";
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

const RFM_SEGMENT_KEYS: { value: string; key: string }[] = [
  { value: "champion", key: "champion" },
  { value: "loyal", key: "loyal" },
  { value: "at_risk", key: "atRisk" },
  { value: "hibernating", key: "hibernating" },
  { value: "new", key: "new" },
  { value: "lost", key: "lost" },
];

function useRfmSegments() {
  const { t } = useTranslation();
  return RFM_SEGMENT_KEYS.map((s) => ({ value: s.value, label: t(`customers.hub.rfmSegments.${s.key}`) }));
}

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

// Task #2432 — kort relativ tid for "redigert"-pille på inline-kommentarer.
// Vi viser en tett form i pillen ("nå", "5 min", "3 t", "2 d") og lar full
// tidsstempel ligge i tooltip (`title`-attributt) på hover.
function formatRelativeShort(dateStr: string | null, t: (k: string, opts?: any) => string): string {
  if (!dateStr) return "";
  const diffMs = Date.now() - new Date(dateStr).getTime();
  if (diffMs < 60_000) return t("customers.hub.timeline.relative.now");
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return t("customers.hub.timeline.relative.minutes", { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t("customers.hub.timeline.relative.hours", { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t("customers.hub.timeline.relative.days", { count: days });
  const months = Math.floor(days / 30);
  return t("customers.hub.timeline.relative.months", { count: months });
}

// Task #2436 — Felles popover som viser full redigeringshistorikk for et
// notat eller en inline-kommentar. Klient-koden henter revisjons-listen
// kun når popoveren åpnes (lazy via `enabled`-flagget i hook'en) for å
// unngå å laste alle historikker for hver render. Server returnerer
// `body: null` med `redacted: true` for andre admins enn forfatter, så
// vi viser en placeholder-tekst i stedet for innholdet.
type RevisionKind = "note" | "activity_comment";

function EditHistoryPopover({
  customerId,
  entityId,
  kind,
  trigger,
  testIdPrefix,
}: {
  customerId: string;
  entityId: string;
  kind: RevisionKind;
  trigger: React.ReactNode;
  testIdPrefix: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const noteQuery = useNoteRevisions(customerId, kind === "note" && open ? entityId : null);
  const commentQuery = useActivityCommentRevisions(customerId, kind === "activity_comment" && open ? entityId : null);
  const query = kind === "note" ? noteQuery : commentQuery;
  const data: CommentRevisionResponse | undefined = query.data;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-96 rounded-none p-0 border-stone-300"
        data-testid={`popover-history-${testIdPrefix}-${entityId}`}
      >
        <div className="px-4 py-2 border-b border-stone-200 bg-stone-50">
          <h4 className="text-xs font-semibold text-stone-800">{t("customers.hub.notes.history.title")}</h4>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {query.isLoading && (
            <div className="px-4 py-6 text-center text-xs text-stone-500" data-testid={`text-history-loading-${testIdPrefix}-${entityId}`}>
              <Loader2 size={14} className="inline animate-spin mr-1" />
              {t("customers.hub.notes.history.loading")}
            </div>
          )}
          {query.isError && (
            <div className="px-4 py-6 text-center text-xs text-amber-700" data-testid={`text-history-error-${testIdPrefix}-${entityId}`}>
              {t("customers.hub.notes.history.errorTitle")}
            </div>
          )}
          {data && (
            <ul className="divide-y divide-stone-100">
              {[
                { entry: { ...data.current, id: "__current__" }, isCurrent: true, index: 0 },
                ...data.revisions.map((r, i) => ({ entry: r, isCurrent: false, index: i + 1 })),
              ].map(({ entry, isCurrent, index }) => {
                const versionLabel = isCurrent
                  ? t("customers.hub.notes.history.currentLabel")
                  : t("customers.hub.notes.history.versionLabel", { n: data.revisions.length - index + 1 });
                const editorName = entry.editorName || t("customers.hub.notes.history.noAuthor");
                return (
                  <li
                    key={entry.id ?? `${index}`}
                    className="px-4 py-3 text-xs space-y-1"
                    data-testid={`row-history-${testIdPrefix}-${entityId}-${index}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                      <span className="font-medium text-stone-700">{versionLabel}</span>
                      <span>{entry.editedAt ? formatDateTime(entry.editedAt) : "—"}</span>
                    </div>
                    <div className="text-[11px] text-stone-500">
                      {t("customers.hub.notes.history.by", { name: editorName })}
                    </div>
                    {entry.redacted || entry.body == null ? (
                      <p className="italic text-stone-400" data-testid={`text-history-redacted-${testIdPrefix}-${entityId}-${index}`}>
                        {t("customers.hub.notes.history.redacted")}
                      </p>
                    ) : (
                      <p className="text-stone-800 whitespace-pre-wrap" data-testid={`text-history-body-${testIdPrefix}-${entityId}-${index}`}>
                        {entry.body}
                      </p>
                    )}
                  </li>
                );
              })}
              {data.revisions.length === 0 && (
                <li className="px-4 py-3 text-[11px] text-stone-500 italic" data-testid={`text-history-empty-${testIdPrefix}-${entityId}`}>
                  {t("customers.hub.notes.history.empty")}
                </li>
              )}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function RfmBadge({ segment }: { segment: string | null }) {
  const segs = useRfmSegments();
  if (!segment) return <span className="text-xs text-stone-500">—</span>;
  const meta = segs.find(s => s.value === segment);
  return <span className="px-2 py-0.5 text-xs font-medium bg-stone-100 text-stone-700" data-testid={`badge-rfm-${segment}`}>{meta?.label ?? segment}</span>;
}

const STATUS_KEYS: Record<string, string> = {
  pending: "pending", processing: "processing", shipped: "shipped",
  completed: "completed", delivered: "delivered", fulfilled: "fulfilled",
  partially_refunded: "partiallyRefunded",
  failed: "failed", cancelled: "cancelled", refunded: "refunded",
  fraud_held: "fraudHeld",
  woo_failed: "wooFailed", woo_failed_permanent: "wooFailedPermanent",
};

function StatusBadge({ status }: { status: string | null }) {
  const { t } = useTranslation();
  if (!status) return <span className="text-xs text-stone-500">—</span>;
  const k = STATUS_KEYS[status];
  const label = k ? t(`customers.hub.orderStatus.${k}`) : status;
  return <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-700">{label}</span>;
}

function shortenUrl(url: string) {
  try {
    const parsed = new URL(url, "https://example.com");
    return parsed.pathname || "/";
  } catch {
    return url.length > 50 ? url.slice(0, 47) + "..." : url;
  }
}

type HubTab = "profile" | "orders" | "timeline" | "notes" | "communications" | "activation" | "ai";

interface EmailPrefill { subject?: string; body?: string }
interface RfmPrefill { segment?: string }

export function CustomerHub({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<HubTab>("profile");
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [emailPrefill, setEmailPrefill] = useState<EmailPrefill | null>(null);
  // Task #2386 — Personlig SMS fra Kunde-Hub.
  const [smsDialogOpen, setSmsDialogOpen] = useState(false);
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

  // Task #2386 — Tab badge counters (samme TanStack-cache som tabs leser fra)
  const notesQuery = useCustomerNotes(customerId);
  const activityCommentsQuery = useCustomerActivityComments(customerId);
  const notesCount = notesQuery.data?.notes.length ?? 0;
  const timelineCommentsCount = activityCommentsQuery.data?.comments.length ?? 0;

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
          <ArrowLeft size={16} /> {t("customers.hub.back")}
        </button>
        <div className="border border-stone-200 bg-white p-6">
          <h2 className="text-lg font-semibold text-stone-900">{t("customers.hub.notFound")}</h2>
          <p className="text-sm text-stone-600 mt-2">{error instanceof Error ? error.message : t("customers.hub.unknownError")}</p>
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
          <ArrowLeft size={16} /> {t("customers.hub.back")}
        </button>
      </div>

      <CustomerHeader customer={customer} fullName={fullName} ordersCount={data!.orders.length} />

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5">
        <div className="space-y-5 min-w-0">
          <HubTabs
            active={activeTab}
            onChange={setActiveTab}
            badges={{
              timeline: timelineCommentsCount,
              notes: notesCount,
            }}
          />

          {activeTab === "profile" && <ProfileTab customer={customer} addresses={data!.addresses} />}
          {activeTab === "orders" && <OrdersTab orders={data!.orders} onOpenOrder={setOpenOrder} />}
          {activeTab === "timeline" && <TimelineTab customerId={customerId} />}
          {activeTab === "notes" && <NotesTab customerId={customerId} />}
          {activeTab === "communications" && <CommunicationsTab customerId={customerId} />}
          {activeTab === "activation" && <ActivationTab customerId={customerId} />}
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
          onSendSms={() => setSmsDialogOpen(true)}
          onMerge={() => setMergeDialogOpen(true)}
          onAdjustRfm={() => openRfm()}
        />
      </div>

      <SendSmsDialog
        customer={customer}
        open={smsDialogOpen}
        onOpenChange={setSmsDialogOpen}
        onSent={() => {
          queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
          toast({ title: t("customers.hub.sms.toastSent"), description: t("customers.hub.sms.toastSentDesc", { phone: customer.phone }) });
        }}
      />

      <SendEmailDialog
        customer={customer}
        open={emailDialogOpen}
        onOpenChange={(o) => { setEmailDialogOpen(o); if (!o) setEmailPrefill(null); }}
        prefill={emailPrefill}
        onSent={() => {
          queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
          toast({ title: t("customers.hub.email.toastSent"), description: t("customers.hub.email.toastSentDesc", { email: customer.email }) });
        }}
      />

      <MergeDuplicatesDialog
        customerId={customerId}
        open={mergeDialogOpen}
        onOpenChange={setMergeDialogOpen}
        onMerged={() => {
          queryClient.invalidateQueries({ queryKey: ["customer-hub", customerId] });
          queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
          toast({ title: t("customers.hub.merge.toastMerged"), description: t("customers.hub.merge.toastMergedDesc") });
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
          toast({ title: t("customers.hub.rfmAdjust.toastSaved") });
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
  const { t } = useTranslation();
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
              {customer.isBlocked && <span className="px-2 py-0.5 bg-stone-200 text-stone-800 text-xs font-medium" data-testid="badge-blocked">{t("customers.hub.blocked")}</span>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-0 border border-stone-200 divide-x divide-stone-200">
          <KpiCell icon={<TrendingUp size={11} />} label={t("customers.hub.kpi.rfm")} value={<RfmBadge segment={customer.rfmSegment} />} testId="kpi-rfm" />
          <KpiCell icon={<DollarSign size={11} />} label={t("customers.hub.kpi.clv")} value={<span className="font-bold text-stone-900">{formatKr(customer.clv)}</span>} testId="kpi-clv" />
          <KpiCell icon={<ShoppingCart size={11} />} label={t("customers.hub.kpi.orders")} value={<span className="font-bold text-stone-900">{ordersCount}</span>} testId="kpi-orders" />
          <KpiCell icon={<Calendar size={11} />} label={t("customers.hub.kpi.first")} value={<span className="text-stone-700">{formatDate(customer.firstOrderAt)}</span>} testId="kpi-first-order" />
          <KpiCell icon={<Calendar size={11} />} label={t("customers.hub.kpi.last")} value={<span className="text-stone-700">{formatDate(customer.lastOrderAt)}</span>} testId="kpi-last-order" />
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

function HubTabs({ active, onChange, badges }: {
  active: HubTab;
  onChange: (k: HubTab) => void;
  badges?: Partial<Record<HubTab, number>>;
}) {
  const { t } = useTranslation();
  const tabs: { key: HubTab; label: string; icon: React.ReactNode }[] = [
    { key: "profile", label: t("customers.hub.tabs.profile"), icon: <Users size={14} /> },
    { key: "orders", label: t("customers.hub.tabs.orders"), icon: <ShoppingCart size={14} /> },
    { key: "timeline", label: t("customers.hub.tabs.timeline"), icon: <Activity size={14} /> },
    { key: "notes", label: t("customers.hub.tabs.notes"), icon: <StickyNote size={14} /> },
    { key: "communications", label: t("customers.hub.tabs.communications"), icon: <MessageSquare size={14} /> },
    { key: "activation", label: t("customers.hub.tabs.activation"), icon: <Radio size={14} /> },
    { key: "ai", label: t("customers.hub.tabs.ai"), icon: <Sparkles size={14} /> },
  ];
  return (
    <div className="border border-stone-200 bg-white flex flex-wrap" data-testid="tabs-customer-hub">
      {tabs.map(tab => {
        const badge = badges?.[tab.key];
        return (
          <button
            key={tab.key}
            onClick={() => onChange(tab.key)}
            className={`flex items-center gap-2 px-4 py-3 text-sm border-r border-stone-200 transition-colors ${
              active === tab.key ? "bg-stone-100 text-stone-900 font-medium border-b-2 border-b-[#D4AF37]" : "text-stone-600 hover:bg-stone-50"
            }`}
            data-testid={`tab-${tab.key}`}
          >
            {tab.icon} {tab.label}
            {badge !== undefined && badge > 0 && (
              <span
                className="ml-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-medium bg-stone-900 text-white rounded-full"
                data-testid={`badge-tab-${tab.key}`}
              >
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function ProfileTab({ customer, addresses }: { customer: Customer; addresses: CustomerAddress[] }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-5" data-testid="panel-profile-tab">
      <ActiveConsentsCard customerId={customer.id} />
      <div className="grid md:grid-cols-2 gap-5">
        <div className="border border-stone-200 bg-white p-5" data-testid="panel-customer-stats">
          <h3 className="text-sm font-medium text-stone-800 mb-3">{t("customers.hub.stats.title")}</h3>
          <dl className="space-y-2 text-sm">
            <Row label={t("customers.hub.stats.orders")} value={String(customer.totalOrders)} />
            <Row label={t("customers.hub.stats.totalRevenue")} value={formatKr(customer.totalRevenue)} />
            <Row label={t("customers.hub.stats.clv")} value={formatKr(customer.clv)} />
            <Row label={t("customers.hub.stats.cancelledOrders")} value={String(customer.cancelledOrders)} />
            <Row label={t("customers.hub.stats.fraudScore")} value={String(customer.fraudScore)} />
            <Row label={t("customers.hub.stats.subscription")} value={customer.subscriptionStatus || t("customers.hub.stats.noSubscription")} />
            {customer.subscriptionDurationDays && <Row label={t("customers.hub.stats.subDuration")} value={`${customer.subscriptionDurationDays} ${t("customers.hub.stats.days")}`} />}
            {customer.totalRenewals !== null && customer.totalRenewals !== undefined && <Row label={t("customers.hub.stats.renewals")} value={String(customer.totalRenewals)} />}
          </dl>
        </div>

        <div className="border border-stone-200 bg-white p-5" data-testid="panel-attribution">
          <h3 className="text-sm font-medium text-stone-800 mb-3">{t("customers.hub.attribution.title")}</h3>
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">{t("customers.hub.attribution.firstTouch")}</p>
              <Row label={t("customers.hub.attribution.source")} value={customer.firstUtmSource || "—"} />
              <Row label={t("customers.hub.attribution.medium")} value={customer.firstUtmMedium || "—"} />
              <Row label={t("customers.hub.attribution.campaign")} value={customer.firstUtmCampaign || "—"} />
              {customer.firstLandingPage && <Row label={t("customers.hub.attribution.landingPage")} value={shortenUrl(customer.firstLandingPage)} />}
            </div>
            <div className="border-t border-stone-100 pt-3">
              <p className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">{t("customers.hub.attribution.lastTouch")}</p>
              <Row label={t("customers.hub.attribution.source")} value={customer.lastUtmSource || "—"} />
              <Row label={t("customers.hub.attribution.medium")} value={customer.lastUtmMedium || "—"} />
              <Row label={t("customers.hub.attribution.campaign")} value={customer.lastUtmCampaign || "—"} />
            </div>
          </div>
        </div>
      </div>

      <div className="border border-stone-200 bg-white p-5" data-testid="panel-addresses">
        <h3 className="text-sm font-medium text-stone-800 mb-3 flex items-center gap-2"><MapPin size={14} /> {t("customers.hub.addresses.title")} ({addresses.length})</h3>
        {addresses.length === 0 ? (
          <p className="text-sm text-stone-500 italic">{t("customers.hub.addresses.empty")}</p>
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
                    {a.timesUsed}{t("customers.hub.addresses.usedSuffix", { date: formatDate(a.lastUsedAt) })}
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
  const { t } = useTranslation();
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
    if (!id) return t("customers.hub.consents.global");
    return frontsQ.data?.find((f) => f.id === id)?.name ?? t("customers.hub.consents.frontFallback", { id: id.slice(0, 8) });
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
          <ShieldCheck size={14} className="text-stone-600" /> {t("customers.hub.consents.title")}
          {byFront.length > 0 && (
            <span className="text-xs text-stone-500 font-normal">({t("customers.hub.consents.fronts", { count: byFront.length })})</span>
          )}
        </h3>
        <button
          type="button"
          onClick={() => setLocation(historyHref)}
          className="text-xs text-stone-600 hover:text-stone-900 flex items-center gap-1"
          data-testid="link-consent-history"
        >
          {t("customers.hub.consents.viewHistory")} <ExternalLink size={11} />
        </button>
      </div>

      {isLoading && (
        <div className="text-sm text-stone-500 italic" data-testid="loading-active-consents">
          {t("customers.hub.consents.loading")}
        </div>
      )}

      {isError && (
        <div className="text-sm text-stone-500 italic" data-testid="error-active-consents">
          {t("customers.hub.consents.error")}
        </div>
      )}

      {!isLoading && !isError && byFront.length === 0 && (
        <p className="text-sm text-stone-500 italic" data-testid="empty-active-consents">
          {t("customers.hub.consents.empty")}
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
                      {t("customers.hub.consents.updated", { date: formatDateTime(c.createdAt), source: sourceLabel(c.source) })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOverrideRow(c)}
                      className="text-[11px] font-medium text-stone-700 hover:text-stone-900 underline underline-offset-2"
                      data-testid={`button-withdraw-consent-${frontKey}`}
                    >
                      {t("customers.hub.consents.withdraw")}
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
                      {t("customers.hub.consents.rejectedAll")}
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
  const { t } = useTranslation();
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
      toast({ title: t("customers.hub.consents.toastUpdated"), description: t("customers.hub.consents.toastUpdatedDesc") });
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
            <Trans i18nKey="customers.consentDialog.intro" components={[<code key="0" />]} />
          </p>
          <div className="space-y-2">
            {Object.keys(draft).length === 0 && (
              <p className="text-sm text-stone-500 italic">{t("customers.consentDialog.noCategories")}</p>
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
            {"Avbryt"}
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
  const { t } = useTranslation();
  return (
    <div className="border border-stone-200 bg-white" data-testid="panel-orders-tab">
      <div className="px-5 py-3 border-b border-stone-200">
        <h3 className="text-sm font-medium text-stone-800">{t("customers.hub.ordersTab.title", { count: orders.length })}</h3>
      </div>
      {orders.length === 0 ? (
        <div className="px-5 py-8 text-center text-stone-500 text-sm">{t("customers.hub.ordersTab.empty")}</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-stone-50">
            <tr>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.ordersTab.colDate")}</th>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.ordersTab.colOrderId")}</th>
              <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.ordersTab.colValue")}</th>
              <th className="text-center py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.ordersTab.colStatus")}</th>
              <th className="text-left py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.ordersTab.colSource")}</th>
              <th className="text-right py-2.5 px-4 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.ordersTab.colDetails")}</th>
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
                    <Eye size={12} /> {t("customers.hub.ordersTab.viewOrder")}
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

interface CdpEventRow {
  id: string;
  type: string;
  eventName: string;
  frontId: string | null;
  profileId: string | null;
  anonymousId: string | null;
  properties: Record<string, unknown>;
  occurredAt: string;
}

// Task #2440 — Siste 100 cdp_events for kunden, vist som eget kort
// over den eksisterende timeline. Bruker /api/admin/customers/:id/cdp-events
// som joiner via unified_profiles.customer_id ELLER identity_links.
function CdpEventsCard({ customerId }: { customerId: string }) {
  const { data } = useQuery<{ events: CdpEventRow[] }>({
    queryKey: ["customer-cdp-events", customerId],
    queryFn: () => apiRequest<{ events: CdpEventRow[] }>(`/api/admin/customers/${customerId}/cdp-events?limit=100`),
  });
  const events = data?.events ?? [];
  if (events.length === 0) return null;
  return (
    <div className="border border-stone-200 bg-white p-4" data-testid="card-cdp-events">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-medium text-stone-800">CDP-events (siste 100)</h3>
        <span className="text-[11px] text-stone-500">{events.length} events</span>
      </div>
      <div className="max-h-72 overflow-auto divide-y divide-stone-100">
        {events.map((e) => (
          <div key={e.id} data-testid={`row-cdp-event-${e.id}`} className="py-2 flex items-start gap-3 text-xs">
            <span className="text-stone-400 shrink-0 w-32 tabular-nums">{new Date(e.occurredAt).toLocaleString()}</span>
            <span className="text-amber-700 shrink-0 w-16 uppercase">{e.type}</span>
            <span className="font-medium text-stone-800 shrink-0 w-40 truncate">{e.eventName}</span>
            <span className="text-stone-500 truncate font-mono">
              {Object.keys(e.properties).length === 0 ? "" : JSON.stringify(e.properties)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TimelineTab({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const { user } = useAdminMe();
  const { data, isLoading } = useQuery<TimelineData>({
    queryKey: ["customer-timeline", customerId],
    queryFn: () => apiRequest<TimelineData>(`/api/admin/customers/${customerId}/timeline`),
  });

  // Task #2386 — Inline kommentarer pr. timeline-rad. eventKey er
  // klient-generert og må være stabil pr. event (samme nøkkel hver gang
  // listen rendres) så server kan slå dem sammen.
  const commentsQuery = useCustomerActivityComments(customerId);
  const createComment = useCreateActivityComment(customerId);
  const updateComment = useUpdateActivityComment(customerId);
  const deleteComment = useDeleteActivityComment(customerId);
  const { on } = useWebSocket();
  const [openCommentKey, setOpenCommentKey] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // Task #2420 — id-en til kommentaren brukeren svarer på (null = ny tråd-kommentar).
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  // Task #2429 — Inline-edit av egen kommentar + konflikt-banner som
  // speiler NotesTab. Når en kollega oppdaterer/sletter kommentaren jeg
  // har åpen for redigering, viser vi banner i stedet for å overskrive.
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState("");
  const [commentConflict, setCommentConflict] = useState<
    | { kind: "updated"; commentId: string; actorName: string }
    | { kind: "deleted"; commentId: string; actorName: string }
    | null
  >(null);

  // Task #2420 — Bygg tråd-tre pr. eventKey: topp-nivå-kommentarer +
  // svar gruppert under sin parent. Vi flater ut alle svar uansett
  // dybde til ett innrykk-nivå (ingen dyp nesting i UI).
  const threadsByKey = useMemo(() => {
    const map = new Map<string, Array<{ root: CustomerActivityComment; replies: CustomerActivityComment[] }>>();
    const all = commentsQuery.data?.comments ?? [];
    const byId = new Map(all.map((c) => [c.id, c]));
    // Sorter eldste først så tråden leses naturlig
    const sorted = [...all].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const repliesByRoot = new Map<string, CustomerActivityComment[]>();
    const roots: CustomerActivityComment[] = [];
    for (const c of sorted) {
      if (!c.parentCommentId) {
        roots.push(c);
        continue;
      }
      // Walk opp til topp-nivå-roten (i tilfelle kjedet svar)
      let cur: CustomerActivityComment | undefined = c;
      let guard = 0;
      while (cur?.parentCommentId && guard < 20) {
        const next = byId.get(cur.parentCommentId);
        if (!next) break;
        cur = next;
        guard += 1;
      }
      if (cur && !cur.parentCommentId) {
        const arr = repliesByRoot.get(cur.id) ?? [];
        arr.push(c);
        repliesByRoot.set(cur.id, arr);
      } else {
        // Foreldre er borte (slettet) — vis som topp-nivå
        roots.push(c);
      }
    }
    for (const root of roots) {
      const arr = map.get(root.eventKey) ?? [];
      arr.push({ root, replies: repliesByRoot.get(root.id) ?? [] });
      map.set(root.eventKey, arr);
    }
    return map;
  }, [commentsQuery.data]);
  const totalComments = commentsQuery.data?.comments.length ?? 0;

  const items = useMemo(() => {
    if (!data) return [];
    const all: Array<{ key: string; kind: string; ts: string; label: string; sub?: string; visitorId?: string; meta?: string }> = [];
    for (const pv of data.pageViews) {
      all.push({
        key: `pv:${pv.id ?? `${pv.visitorId}:${pv.createdAt}:${pv.url}`}`,
        kind: "pageview",
        ts: pv.createdAt,
        label: pv.title || shortenUrl(pv.url),
        sub: shortenUrl(pv.url),
        visitorId: pv.visitorId,
        meta: pv.duration ? `${pv.duration}s` : undefined,
      });
    }
    for (const fe of data.funnelEvents) {
      all.push({ key: `fn:${fe.id ?? `${fe.visitorId}:${fe.createdAt}:${fe.step}`}`, kind: "funnel", ts: fe.createdAt, label: `${t("customers.hub.timeline.funnel")} ${fe.step}`, sub: fe.page ? shortenUrl(fe.page) : undefined, visitorId: fe.visitorId });
    }
    for (const tp of data.touchpoints) {
      const parts: string[] = [];
      if (tp.scrollDepthMax) parts.push(t("customers.hub.timeline.scroll", { pct: tp.scrollDepthMax }));
      if (tp.ctaClickCount) parts.push(t("customers.hub.timeline.ctaClicks", { count: tp.ctaClickCount }));
      if (tp.timeOnPageMs) parts.push(`${Math.round(tp.timeOnPageMs / 1000)}s`);
      all.push({ key: `tp:${tp.id ?? `${tp.visitorId}:${tp.createdAt}:${tp.page}`}`, kind: "touchpoint", ts: tp.createdAt, label: shortenUrl(tp.page), sub: parts.join(" · "), visitorId: tp.visitorId });
    }
    for (const o of data.orders) {
      all.push({ key: `order:${o.id}`, kind: "order", ts: o.createdAt, label: t("customers.hub.timeline.orderLabel", { id: o.wooOrderId ? `#${o.wooOrderId}` : o.id.slice(0, 8) }), sub: `${formatKr(o.orderValue || 0)} · ${o.status}`, visitorId: o.visitorId ?? undefined });
    }
    return all.sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime()).slice(0, 200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Task #2429 — Lytt på real-time-events for å oppdage at noen andre
  // har endret/slettet kommentaren jeg redigerer akkurat nå. Vi kjenner
  // igjen selv-endringer via actorId og ignorerer dem (samme mønster
  // som NotesTab i Task #2419).
  useEffect(() => {
    const off = on("customer:activity_changed", (event) => {
      const data = event.data as {
        customerId?: string;
        commentId?: string;
        action?: string;
        actorId?: string | null;
        actorName?: string | null;
      };
      if (data.customerId !== customerId) return;
      if (!editingCommentId || data.commentId !== editingCommentId) return;
      if (data.actorId && user && data.actorId === user.id) return;
      const actorName = data.actorName || t("customers.hub.notes.unknownAuthor");
      if (data.action === "deleted") {
        setCommentConflict({ kind: "deleted", commentId: editingCommentId, actorName });
      } else if (data.action === "updated") {
        setCommentConflict({ kind: "updated", commentId: editingCommentId, actorName });
      }
    });
    return off;
  }, [on, customerId, editingCommentId, user, t]);

  const handleSubmitComment = async (eventKey: string) => {
    const body = draft.trim();
    if (!body) return;
    await createComment.mutateAsync({ eventKey, body });
    setDraft("");
  };

  const handleSaveEditComment = async (commentId: string) => {
    const body = editingCommentBody.trim();
    if (!body) return;
    await updateComment.mutateAsync({ commentId, body });
    setEditingCommentId(null);
    setEditingCommentBody("");
    setCommentConflict(null);
  };

  const handleKeepMineComment = () => {
    setCommentConflict(null);
  };

  const handleDiscardMineComment = () => {
    if (!commentConflict) return;
    if (commentConflict.kind === "deleted") {
      setEditingCommentId(null);
      setEditingCommentBody("");
    } else {
      const fresh = commentsQuery.data?.comments.find((c) => c.id === commentConflict.commentId);
      if (fresh) {
        setEditingCommentBody(fresh.body);
      } else {
        setEditingCommentId(null);
        setEditingCommentBody("");
      }
    }
    setCommentConflict(null);
  };

  // Task #2420 — Send et svar i tråden under en konkret kommentar.
  const handleSubmitReply = async (eventKey: string, parentCommentId: string) => {
    const body = replyDraft.trim();
    if (!body) return;
    await createComment.mutateAsync({ eventKey, body, parentCommentId });
    setReplyDraft("");
    setReplyToId(null);
  };

  const handleExportCsv = () => {
    window.open(`/api/admin/customers/${customerId}/timeline-export.csv`, "_blank");
  };

  if (isLoading) {
    return (
      <div className="border border-stone-200 bg-white p-8 flex justify-center" data-testid="loading-timeline">
        <Loader2 className="animate-spin text-stone-400" size={24} />
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="panel-timeline-tab">
      <CdpEventsCard customerId={customerId} />
      <div className="border border-stone-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-medium text-stone-800">{t("customers.hub.timeline.title")}</h3>
            <p className="text-xs text-stone-500 mt-1">
              {t("customers.hub.timeline.summary", {
                visitors: data?.visitorIds.length ?? 0,
                sessions: data?.sessions.length ?? 0,
                pageViews: data?.pageViews.length ?? 0,
                events: data?.funnelEvents.length ?? 0,
              })}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {totalComments > 0 && (
              <span className="text-[11px] px-2 py-0.5 bg-stone-100 text-stone-700" data-testid="badge-timeline-comments">
                {t("customers.hub.timeline.commentsBadge", { count: totalComments })}
              </span>
            )}
            <Button
              onClick={handleExportCsv}
              variant="outline"
              size="sm"
              className="rounded-none border-stone-300"
              data-testid="button-timeline-export-csv"
            >
              <Download size={12} className="mr-1" />
              {t("customers.hub.timeline.exportCsv")}
            </Button>
          </div>
        </div>
      </div>

      {data?.sessions && data.sessions.length > 0 && (
        <div className="border border-stone-200 bg-white" data-testid="panel-sessions">
          <div className="px-5 py-3 border-b border-stone-200">
            <h4 className="text-sm font-medium text-stone-800">{t("customers.hub.timeline.sessionsTitle")}</h4>
          </div>
          <div className="divide-y divide-stone-100">
            {data.sessions.slice(0, 10).map(s => (
              <div key={s.id} className="px-5 py-3 text-sm" data-testid={`row-session-${s.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-stone-700">
                      <Globe size={12} className="text-stone-500" />
                      <span className="text-xs font-medium">{s.utmSource || t("customers.hub.timeline.direct")}</span>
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
          <h4 className="text-sm font-medium text-stone-800">{t("customers.hub.timeline.eventsTitle")}</h4>
        </div>
        {items.length === 0 ? (
          <div className="px-5 py-8 text-center text-stone-500 text-sm">{t("customers.hub.timeline.noEvents")}</div>
        ) : (
          <div className="divide-y divide-stone-100">
            {items.map((item, idx) => {
              const threads = threadsByKey.get(item.key) ?? [];
              const eventCommentsCount = threads.reduce((sum, t) => sum + 1 + t.replies.length, 0);
              const isOpen = openCommentKey === item.key;

              const renderComment = (c: CustomerActivityComment, opts: { isReply: boolean }) => {
                const mine = !!user && c.adminId === user.id;
                const isReplyTarget = replyToId === c.id;
                // Task #2429 — Edit-mode + tilhørende konflikt-banner
                // når kollega rører kommentaren mens jeg redigerer.
                const editing = editingCommentId === c.id;
                const showConflict = commentConflict && commentConflict.commentId === c.id;
                return (
                  <div key={c.id} className="space-y-1.5" data-testid={`row-comment-${c.id}`}>
                    {showConflict && (
                      <div
                        className="border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-start gap-2"
                        data-testid={`banner-comment-conflict-${c.id}`}
                      >
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <p className="font-medium" data-testid={`text-comment-conflict-title-${c.id}`}>
                            {commentConflict.kind === "deleted"
                              ? t("customers.hub.timeline.conflict.deletedBy", { name: commentConflict.actorName })
                              : t("customers.hub.timeline.conflict.updatedBy", { name: commentConflict.actorName })}
                          </p>
                          <p className="text-[11px] text-amber-800 mt-0.5">
                            {commentConflict.kind === "deleted"
                              ? t("customers.hub.timeline.conflict.deletedHint")
                              : t("customers.hub.timeline.conflict.updatedHint")}
                          </p>
                          <div className="flex gap-2 mt-1.5">
                            {commentConflict.kind === "updated" && (
                              <button
                                type="button"
                                onClick={handleKeepMineComment}
                                className="px-2 py-0.5 border border-amber-400 bg-white text-amber-900 hover:bg-amber-100 text-[11px]"
                                data-testid={`button-comment-conflict-keep-${c.id}`}
                              >
                                {t("customers.hub.timeline.conflict.keepMine")}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleDiscardMineComment}
                              className="px-2 py-0.5 border border-amber-500 bg-amber-600 text-white hover:bg-amber-700 text-[11px]"
                              data-testid={`button-comment-conflict-discard-${c.id}`}
                            >
                              {commentConflict.kind === "deleted"
                                ? t("customers.hub.timeline.conflict.closeEditor")
                                : t("customers.hub.timeline.conflict.discardMine")}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-stone-500">
                          <span data-testid={`text-comment-author-${c.id}`}>{c.adminName || t("customers.hub.notes.unknownAuthor")}</span>
                          {" · "}
                          <span>{formatDateTime(c.createdAt)}</span>
                          {c.updatedAt && (
                            <>
                              {" "}
                              <EditHistoryPopover
                                customerId={customerId}
                                entityId={c.id}
                                kind="activity_comment"
                                testIdPrefix="comment"
                                trigger={
                                  <button
                                    type="button"
                                    data-testid={`text-comment-updated-${c.id}`}
                                    title={t("customers.hub.timeline.editedTooltip", {
                                      name: c.updatedByName || t("customers.hub.notes.unknownAuthor"),
                                      at: formatDateTime(c.updatedAt),
                                    })}
                                    className="inline-flex items-center gap-1 align-middle ml-1 px-1.5 py-0.5 text-[11px] text-stone-600 bg-stone-100 border border-stone-200 rounded-sm cursor-pointer hover:bg-stone-200"
                                  >
                                    <Pencil size={10} className="shrink-0" />
                                    <span>
                                      {t("customers.hub.timeline.editedByPill", {
                                        name: c.updatedByName || t("customers.hub.notes.unknownAuthor"),
                                      })}
                                    </span>
                                    <span className="text-stone-400">· {formatRelativeShort(c.updatedAt, t)}</span>
                                  </button>
                                }
                              />
                            </>
                          )}
                        </div>
                        {editing ? (
                          <MentionTextarea
                            value={editingCommentBody}
                            onChange={setEditingCommentBody}
                            rows={2}
                            className="rounded-none text-xs mt-1"
                            data-testid={`textarea-edit-comment-${c.id}`}
                          />
                        ) : (
                          <p className="text-stone-800 whitespace-pre-wrap" data-testid={`text-comment-body-${c.id}`}>{c.body}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!opts.isReply && !editing && (
                          <button
                            onClick={() => {
                              setReplyToId(isReplyTarget ? null : c.id);
                              setReplyDraft("");
                            }}
                            className="text-[10px] text-stone-500 hover:text-stone-800 px-1"
                            title={t("customers.hub.timeline.replyTitle")}
                            data-testid={`button-reply-comment-${c.id}`}
                          >
                            {t("customers.hub.timeline.reply")}
                          </button>
                        )}
                        {mine && editing && (
                          <>
                            <button
                              onClick={() => handleSaveEditComment(c.id)}
                              disabled={updateComment.isPending}
                              className="p-1 text-stone-700 hover:text-stone-900"
                              title={t("customers.hub.notes.save")}
                              data-testid={`button-save-comment-${c.id}`}
                            >
                              <CheckCircle2 size={12} />
                            </button>
                            <button
                              onClick={() => {
                                setEditingCommentId(null);
                                setEditingCommentBody("");
                                setCommentConflict(null);
                              }}
                              className="p-1 text-stone-500 hover:text-stone-700"
                              title={t("customers.hub.notes.cancelEdit")}
                              data-testid={`button-cancel-edit-comment-${c.id}`}
                            >
                              <X size={12} />
                            </button>
                          </>
                        )}
                        {mine && !editing && (
                          <>
                            <button
                              onClick={() => {
                                setEditingCommentId(c.id);
                                setEditingCommentBody(c.body);
                                setCommentConflict(null);
                              }}
                              className="p-1 text-stone-500 hover:text-stone-700"
                              title={t("customers.hub.notes.edit")}
                              data-testid={`button-edit-comment-${c.id}`}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              onClick={() => deleteComment.mutate(c.id)}
                              className="p-1 text-stone-400 hover:text-red-700"
                              title={t("customers.hub.timeline.deleteComment")}
                              data-testid={`button-delete-comment-${c.id}`}
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {isReplyTarget && (
                      <div className="flex items-start gap-2 pt-1 ml-3">
                        <MentionTextarea
                          value={replyDraft}
                          onChange={setReplyDraft}
                          rows={2}
                          placeholder={t("customers.hub.timeline.replyPlaceholder")}
                          className="rounded-none text-xs w-full"
                          data-testid={`textarea-reply-${c.id}`}
                        />
                        <Button
                          onClick={() => handleSubmitReply(item.key, c.id)}
                          disabled={!replyDraft.trim() || createComment.isPending}
                          size="sm"
                          className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
                          data-testid={`button-submit-reply-${c.id}`}
                        >
                          {createComment.isPending ? <Loader2 className="animate-spin" size={12} /> : t("customers.hub.timeline.reply")}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              };

              return (
              <div key={item.key} className="px-5 py-3 text-sm" data-testid={`row-event-${idx}`}>
                <div className="flex items-start gap-3">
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
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => { setOpenCommentKey(isOpen ? null : item.key); setDraft(""); }}
                    className="flex items-center gap-1 text-[11px] text-stone-500 hover:text-stone-800"
                    data-testid={`button-toggle-comment-${idx}`}
                  >
                    <MessageCircle size={12} />
                    {eventCommentsCount > 0 && <span>{eventCommentsCount}</span>}
                  </button>
                  <div className="text-[11px] text-stone-500">{formatDateTime(item.ts)}</div>
                </div>
                </div>
                {(isOpen || threads.length > 0) && (
                  <div className="mt-2 ml-7 border-l-2 border-stone-200 pl-3 space-y-3" data-testid={`thread-event-${idx}`}>
                    {threads.map((thread) => (
                      <div key={thread.root.id} className="space-y-2">
                        {renderComment(thread.root, { isReply: false })}
                        {thread.replies.length > 0 && (
                          <div className="ml-4 border-l border-stone-200 pl-3 space-y-2" data-testid={`replies-${thread.root.id}`}>
                            {thread.replies.map((r) => renderComment(r, { isReply: true }))}
                          </div>
                        )}
                      </div>
                    ))}
                    {isOpen && (
                      <div className="flex items-start gap-2 pt-1">
                        <MentionTextarea
                          value={draft}
                          onChange={setDraft}
                          rows={2}
                          placeholder={t("customers.hub.timeline.commentPlaceholder")}
                          className="rounded-none text-xs w-full"
                          data-testid={`textarea-comment-${idx}`}
                        />
                        <Button
                          onClick={() => handleSubmitComment(item.key)}
                          disabled={!draft.trim() || createComment.isPending}
                          size="sm"
                          className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
                          data-testid={`button-add-comment-${idx}`}
                        >
                          {createComment.isPending ? <Loader2 className="animate-spin" size={12} /> : t("customers.hub.timeline.addComment")}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              );
            })}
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
  const { t } = useTranslation();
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
      if (!payload) throw new Error(t("customers.hub.comm.missingRetryInfo"));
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
          title: t("customers.hub.comm.toastAlreadySent"),
          description: t("customers.hub.comm.toastAlreadySentDesc"),
        });
      } else if (res?.sentOk) {
        toast({ title: t("customers.hub.comm.toastResent"), description: t("customers.hub.comm.toastResentDesc") });
      } else {
        toast({
          title: t("customers.hub.comm.toastAttemptLogged"),
          description: res?.error ? t("customers.hub.comm.toastFailedAgainPrefix", { error: res.error }) : t("customers.hub.comm.toastFailedAgain"),
          variant: "destructive",
        });
      }
    },
    onError: (e: unknown) => {
      toast({
        title: t("customers.hub.comm.toastCannotRetry"),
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
          title: t("customers.hub.comm.toastAlreadyAssigned"),
          description: res.acknowledgedByName
            ? t("customers.hub.comm.toastAssigned", { name: res.acknowledgedByName })
            : t("customers.hub.comm.toastAssignedAlready"),
        });
      } else {
        toast({
          title: t("customers.hub.comm.toastTakenCase"),
          description: res?.queueUpdated
            ? t("customers.hub.comm.toastTaken")
            : t("customers.hub.comm.toastTakenCaseDesc"),
        });
      }
    },
    onError: (e: unknown) => {
      toast({
        title: t("customers.hub.comm.toastCannotAck"),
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
        toast({ title: t("customers.hub.comm.toastResent"), description: t("customers.hub.comm.toastResentOutbox") });
      } else {
        toast({
          title: t("customers.hub.comm.toastAttemptLogged"),
          description: res?.error ? t("customers.hub.comm.toastFailedAgainPrefix", { error: res.error }) : t("customers.hub.comm.toastFailedAgain"),
          variant: "destructive",
        });
      }
    },
    onError: (e: unknown) => {
      queryClient.invalidateQueries({ queryKey: ["customer-communications", customerId] });
      toast({
        title: t("customers.hub.comm.toastCannotRetry"),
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
        <h3 className="text-sm font-medium text-stone-800">{t("customers.hub.comm.title", { count: logs.length })}</h3>
        {failedCount > 0 && (
          <span
            className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded"
            data-testid="badge-comm-failed-count"
          >
            <AlertTriangle size={12} />
            {t("customers.hub.comm.failedBadge", { count: failedCount })}
          </span>
        )}
      </div>
      {logs.length === 0 ? (
        <div className="px-5 py-8 text-center text-stone-500 text-sm">{t("customers.hub.comm.empty")}</div>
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
                ? t("customers.hub.comm.handoffTooltipTaken", {
                    name: acknowledgedByName ?? acknowledgedBy ?? t("customers.hub.comm.agent"),
                    date: acknowledgedAt ? ` ${new Date(acknowledgedAt).toLocaleString("nb-NO")}` : "",
                  })
                : t("customers.hub.comm.handoffTooltipAuto", {
                    trigger: handoffTrigger === "negative_survey_submit"
                      ? t("customers.hub.comm.handoffTriggerNegative")
                      : "",
                    generated: handoffGeneratedAt
                      ? t("customers.hub.comm.handoffGenerated", { date: new Date(handoffGeneratedAt).toLocaleString("nb-NO") })
                      : "",
                  })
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
                          title={log.errorMessage ?? t("customers.hub.comm.sendingFailedShort")}
                          data-testid={`icon-comm-failed-${log.id}`}
                          aria-label={`${t("customers.hub.comm.sendingFailedShort")}${log.errorMessage ? `: ${log.errorMessage}` : ""}`}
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
                          {t("customers.hub.comm.autoHandoff")}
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
                          {t("customers.hub.comm.takenBy", { name: acknowledgedByName ?? t("customers.hub.comm.agent") })}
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
                    <p className="text-stone-800 font-medium truncate">{log.subject || t("customers.hub.comm.noSubject")}</p>
                    <p className="text-xs text-stone-500 truncate mt-0.5">{t("customers.hub.comm.to")} {log.recipientAddress}</p>
                    {isFailed && log.errorMessage && (
                      <div
                        className="mt-2 flex items-start gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5"
                        data-testid={`text-comm-error-${log.id}`}
                      >
                        <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                        <span className="break-words">
                          <span className="font-semibold">{t("customers.hub.comm.sendingFailed")}</span> {log.errorMessage}
                        </span>
                      </div>
                    )}
                    {isFailed && !log.errorMessage && (
                      <div
                        className="mt-2 text-xs text-red-700"
                        data-testid={`text-comm-error-${log.id}`}
                      >
                        {t("customers.hub.comm.sendingFailedNoMessage")}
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
                        title={t("customers.hub.comm.assignTitle")}
                      >
                        {isAckPending ? (
                          <><Loader2 size={12} className="mr-1 animate-spin" /> {t("customers.hub.comm.assigning")}</>
                        ) : (
                          <><CheckCircle2 size={12} className="mr-1" /> {t("customers.hub.comm.assignToMe")}</>
                        )}
                      </Button>
                    )}
                    {isAutoHandoff && isAcknowledged && acknowledgedAt && (
                      <div
                        className="text-[11px] text-stone-500 text-right"
                        data-testid={`text-handoff-acknowledged-at-${log.id}`}
                      >
                        {t("customers.hub.comm.takenBy", { name: acknowledgedByName ?? acknowledgedBy ?? t("customers.hub.comm.agent") })}<br />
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
                          <><Loader2 size={12} className="mr-1 animate-spin" /> {t("customers.hub.comm.sending")}</>
                        ) : (
                          <><RefreshCw size={12} className="mr-1" /> {t("customers.hub.comm.retry")}</>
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
                        title={t("customers.hub.comm.retryViaOutboxTitle")}
                      >
                        {isOutboxRetrying ? (
                          <><Loader2 size={12} className="mr-1 animate-spin" /> {t("customers.hub.comm.sending")}</>
                        ) : (
                          <><RefreshCw size={12} className="mr-1" /> {t("customers.hub.comm.retryViaOutbox")}</>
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

// Task #3017 — Aktiverings-tidslinje for kunden.
interface ActivationEntry {
  id: string;
  destinationId: string;
  destinationName: string;
  destinationType: string;
  eventName: string;
  eventId: string;
  status: "sent" | "failed" | "dropped";
  reason: string | null;
  latencyMs: number;
  occurredAt: string;
}
interface ActivationDestinationOption {
  destinationId: string;
  name: string;
  type: string;
}
interface ActivationResponse {
  customerId: string;
  entries: ActivationEntry[];
  destinations: ActivationDestinationOption[];
}

const ACTIVATION_WINDOWS = [
  { key: "24h", hours: 24 },
  { key: "7d", hours: 24 * 7 },
  { key: "30d", hours: 24 * 30 },
  { key: "all", hours: null },
] as const;
type ActivationWindowKey = (typeof ACTIVATION_WINDOWS)[number]["key"];

function ActivationTab({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [destinationFilter, setDestinationFilter] = useState<string>("all");
  const [windowFilter, setWindowFilter] = useState<ActivationWindowKey>("7d");

  const sinceIso = useMemo(() => {
    const win = ACTIVATION_WINDOWS.find((w) => w.key === windowFilter);
    if (!win || win.hours === null) return null;
    return new Date(Date.now() - win.hours * 3600_000).toISOString();
  }, [windowFilter]);

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (destinationFilter !== "all") p.set("destinationId", destinationFilter);
    if (sinceIso) p.set("since", sinceIso);
    p.set("limitPerDestination", "50");
    return p.toString();
  }, [destinationFilter, sinceIso]);

  const { data, isLoading, error, refetch, isFetching } = useQuery<ActivationResponse>({
    queryKey: ["customer-activation", customerId, queryParams],
    queryFn: () => apiRequest<ActivationResponse>(
      `/api/admin/cdp/activation/customer/${customerId}?${queryParams}`,
    ),
  });

  // Husk destinasjons-katalogen på tvers av re-fetcher slik at
  // dropdown-en ikke "tømmes" når brukeren filtrerer den ned til én.
  const [destCatalog, setDestCatalog] = useState<ActivationDestinationOption[]>([]);
  useEffect(() => {
    if (!data?.destinations) return;
    setDestCatalog((prev) => {
      const merged = new Map<string, ActivationDestinationOption>();
      for (const d of prev) merged.set(d.destinationId, d);
      for (const d of data.destinations) merged.set(d.destinationId, d);
      return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
    });
  }, [data?.destinations]);

  const grouped = useMemo(() => {
    const map = new Map<string, ActivationEntry[]>();
    for (const e of data?.entries ?? []) {
      const list = map.get(e.destinationId) ?? [];
      list.push(e);
      map.set(e.destinationId, list);
    }
    return Array.from(map.entries()).map(([destinationId, entries]) => {
      const head = entries[0];
      return {
        destinationId,
        destinationName: head?.destinationName ?? destinationId,
        destinationType: head?.destinationType ?? "",
        entries,
      };
    }).sort((a, b) => a.destinationName.localeCompare(b.destinationName));
  }, [data?.entries]);

  const relayMutation = useMutation({
    mutationFn: async (entry: ActivationEntry) => {
      return apiRequest<{ ok: boolean; consent: { allowed: boolean; reason: string | null }; destinations: Array<{ destinationId: string; wouldDeliver: boolean }> }>(
        `/api/admin/cdp/activation/relay-test`,
        {
          method: "POST",
          body: JSON.stringify({ customerId, eventName: entry.eventName, payload: {} }),
        },
      );
    },
    onSuccess: (res, entry) => {
      const target = res.destinations.find((d) => d.destinationId === entry.destinationId);
      if (!res.consent.allowed) {
        toast({
          title: t("customers.hub.activation.toastDryRunBlocked"),
          description: res.consent.reason ?? t("customers.hub.activation.toastDryRunBlockedDesc"),
          variant: "destructive",
        });
      } else if (target?.wouldDeliver) {
        toast({
          title: t("customers.hub.activation.toastDryRunOk"),
          description: t("customers.hub.activation.toastDryRunOkDesc", { destination: entry.destinationName }),
        });
      } else {
        toast({
          title: t("customers.hub.activation.toastDryRunMissing"),
          description: t("customers.hub.activation.toastDryRunMissingDesc", { destination: entry.destinationName }),
        });
      }
    },
    onError: (e: unknown) => {
      toast({
        title: t("customers.hub.activation.toastDryRunFailed"),
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    },
  });

  // Task #3031 — faktisk re-sending til destinasjon.
  const [resendConfirm, setResendConfirm] = useState<ActivationEntry | null>(null);
  const realResendMutation = useMutation({
    mutationFn: async (entry: ActivationEntry) => {
      return apiRequest<{ ok: boolean; newEventId: string; status: string; reason: string | null }>(
        `/api/admin/cdp/activation/resend`,
        {
          method: "POST",
          body: JSON.stringify({
            originalEventId: entry.eventId,
            destinationId: entry.destinationId,
            customerId,
            eventName: entry.eventName,
            payload: {},
            confirmed: true,
          }),
        },
      );
    },
    onSuccess: (res, entry) => {
      setResendConfirm(null);
      refetch();
      if (res.ok) {
        toast({
          title: t("customers.hub.activation.toastResendOk"),
          description: t("customers.hub.activation.toastResendOkDesc", { destination: entry.destinationName }),
        });
      } else {
        toast({
          title: t("customers.hub.activation.toastResendFailed"),
          description: res.reason ?? t("customers.hub.activation.toastResendFailedDesc"),
          variant: "destructive",
        });
      }
    },
    onError: (e: unknown) => {
      setResendConfirm(null);
      toast({
        title: t("customers.hub.activation.toastResendFailed"),
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    },
  });

  return (
    <div className="space-y-4" data-testid="panel-activation-tab">
      <AlertDialog open={!!resendConfirm} onOpenChange={(o) => { if (!o) setResendConfirm(null); }}>
        <AlertDialogContent data-testid="dialog-confirm-resend">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("customers.hub.activation.confirmResendTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("customers.hub.activation.confirmResendDesc", {
                eventName: resendConfirm?.eventName ?? "",
                destination: resendConfirm?.destinationName ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-confirm-resend-cancel" disabled={realResendMutation.isPending}>
              {t("customers.hub.activation.confirmResendCancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-confirm-resend-ok"
              disabled={realResendMutation.isPending}
              onClick={() => { if (resendConfirm) realResendMutation.mutate(resendConfirm); }}
            >
              {realResendMutation.isPending
                ? t("customers.hub.activation.confirmResendSending")
                : t("customers.hub.activation.confirmResendOk")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="border border-stone-200 bg-white p-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-sm text-stone-700">
          <Radio size={14} className="text-stone-500" />
          <span className="font-medium">{t("customers.hub.activation.title")}</span>
        </div>
        <div className="flex-1" />
        <select
          value={destinationFilter}
          onChange={(e) => setDestinationFilter(e.target.value)}
          className="border border-stone-300 bg-white text-sm px-2 py-1.5"
          data-testid="select-activation-destination"
        >
          <option value="all">{t("customers.hub.activation.filterAllDestinations")}</option>
          {destCatalog.map((d) => (
            <option key={d.destinationId} value={d.destinationId}>{d.name}</option>
          ))}
        </select>
        <select
          value={windowFilter}
          onChange={(e) => setWindowFilter(e.target.value as ActivationWindowKey)}
          className="border border-stone-300 bg-white text-sm px-2 py-1.5"
          data-testid="select-activation-window"
        >
          {ACTIVATION_WINDOWS.map((w) => (
            <option key={w.key} value={w.key}>{t(`customers.hub.activation.window.${w.key}`)}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-1 px-2 py-1.5 border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 text-sm"
          data-testid="button-activation-refresh"
        >
          <RefreshCw size={14} className={isFetching ? "animate-spin" : undefined} />
          {t("customers.hub.activation.refresh")}
        </button>
      </div>

      {isLoading && (
        <div className="border border-stone-200 bg-white p-8 text-center text-sm text-stone-500" data-testid="status-activation-loading">
          <Loader2 size={18} className="animate-spin inline-block mr-2" />
          {t("customers.hub.activation.loading")}
        </div>
      )}

      {error && !isLoading && (
        <div className="border border-red-200 bg-red-50 p-4 text-sm text-red-800" data-testid="status-activation-error">
          {t("customers.hub.activation.loadFailed")}
        </div>
      )}

      {!isLoading && !error && grouped.length === 0 && (
        <div className="border border-stone-200 bg-white p-8 text-center text-sm text-stone-500" data-testid="status-activation-empty">
          {t("customers.hub.activation.empty")}
        </div>
      )}

      {grouped.map((g) => (
        <div key={g.destinationId} className="border border-stone-200 bg-white" data-testid={`panel-activation-destination-${g.destinationId}`}>
          <div className="flex items-center justify-between px-4 py-2 border-b border-stone-200 bg-stone-50">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-stone-800" data-testid={`text-activation-dest-name-${g.destinationId}`}>
                {g.destinationName}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-stone-500">{g.destinationType}</span>
            </div>
            <span className="text-xs text-stone-500" data-testid={`text-activation-dest-count-${g.destinationId}`}>
              {t("customers.hub.activation.entryCount", { count: g.entries.length })}
            </span>
          </div>
          <ul className="divide-y divide-stone-100">
            {g.entries.map((entry) => (
              <li
                key={entry.id}
                className="px-4 py-2.5 flex items-start gap-3 text-sm"
                data-testid={`row-activation-entry-${entry.id}`}
              >
                <ActivationStatusBadge status={entry.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-stone-800" data-testid={`text-activation-event-${entry.id}`}>{entry.eventName}</span>
                    {entry.reason && (
                      <span className="text-[11px] px-1.5 py-0.5 bg-stone-100 text-stone-700" data-testid={`text-activation-reason-${entry.id}`}>
                        {t(`customers.hub.activation.reason.${entry.reason}`, { defaultValue: entry.reason })}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5 flex items-center gap-2 flex-wrap">
                    <span>{new Date(entry.occurredAt).toLocaleString()}</span>
                    {entry.status === "sent" && entry.latencyMs > 0 && (
                      <span>· {entry.latencyMs} ms</span>
                    )}
                    <span className="truncate">· id: {entry.eventId}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => relayMutation.mutate(entry)}
                    disabled={relayMutation.isPending || realResendMutation.isPending}
                    className="text-xs px-2 py-1 border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 inline-flex items-center gap-1 disabled:opacity-50"
                    data-testid={`button-activation-dryrun-${entry.id}`}
                    title={t("customers.hub.activation.resendTitle")}
                  >
                    <Send size={12} /> {t("customers.hub.activation.resend")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResendConfirm(entry)}
                    disabled={relayMutation.isPending || realResendMutation.isPending}
                    className="text-xs px-2 py-1 border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-800 inline-flex items-center gap-1 disabled:opacity-50"
                    data-testid={`button-activation-resend-real-${entry.id}`}
                    title={t("customers.hub.activation.realResendTitle")}
                  >
                    <Send size={12} /> {t("customers.hub.activation.realResend")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function ActivationStatusBadge({ status }: { status: "sent" | "failed" | "dropped" }) {
  const { t } = useTranslation();
  const cfg = status === "sent"
    ? { bg: "bg-emerald-100", text: "text-emerald-800", icon: <CheckCircle2 size={12} /> }
    : status === "failed"
      ? { bg: "bg-red-100", text: "text-red-800", icon: <AlertTriangle size={12} /> }
      : { bg: "bg-amber-100", text: "text-amber-800", icon: <X size={12} /> };
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${cfg.bg} ${cfg.text}`}
      data-testid={`badge-activation-status-${status}`}
    >
      {cfg.icon} {t(`customers.hub.activation.status.${status}`)}
    </span>
  );
}

function AiTab({
  customerId, onSendEmail, onAdjustRfm,
}: {
  customerId: string;
  onSendEmail: (prefill?: EmailPrefill) => void;
  onAdjustRfm: (prefill?: RfmPrefill) => void;
}) {
  const { t } = useTranslation();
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
      toast({ title: t("customers.hub.tools.toastBlocked") });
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
        if (confirm(t("customers.hub.ai.confirmBlock"))) blockMutation.mutate();
        break;
      case "manual_followup":
        toast({ title: t("customers.hub.ai.toastManualFollowup"), description: action.params.note || action.description });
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
            <h3 className="text-sm font-medium text-stone-800 flex items-center gap-2"><Sparkles size={14} className="text-[#D4AF37]" /> {t("customers.hub.ai.title")}</h3>
            <p className="text-xs text-stone-500 mt-1">{t("customers.hub.ai.subtitle")}</p>
          </div>
          <Button
            onClick={() => generate.mutate()}
            disabled={generate.isPending}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-generate-recommendations"
          >
            {generate.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Sparkles size={14} className="mr-2" />}
            {data ? t("customers.hub.ai.regenerate") : t("customers.hub.ai.generate")}
          </Button>
        </div>
      </div>

      {generate.isError && (
        <div className="border border-stone-200 bg-stone-50 p-4 text-sm text-stone-700" data-testid="error-recommendations">
          {(generate.error as Error)?.message || t("customers.hub.ai.errorFallback")}
        </div>
      )}

      {data && (
        <>
          {data.summary && (
            <div className="border border-stone-200 bg-white p-5" data-testid="panel-ai-summary">
              <p className="text-[11px] text-stone-500 mb-2">{t("customers.hub.ai.summaryLabel", { date: formatDateTime(data.generatedAt) })}</p>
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
                        {action.priority === "high" ? t("customers.hub.ai.priorityHigh") : action.priority === "medium" ? t("customers.hub.ai.priorityMedium") : t("customers.hub.ai.priorityLow")}
                      </span>
                      <span className="text-[10px] uppercase text-stone-400">· {action.actionType.replace(/_/g, " ")}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-stone-900" data-testid={`text-recommendation-title-${idx}`}>{action.title}</h4>
                    <p className="text-sm text-stone-600 mt-1 leading-relaxed">{action.description}</p>
                    {action.actionType === "send_email" && action.params.subject && (
                      <p className="text-xs text-stone-500 mt-2 italic">{t("customers.hub.ai.foreslaattEmne", { subject: action.params.subject })}</p>
                    )}
                    {action.actionType === "adjust_rfm" && action.params.rfmSegment && (
                      <p className="text-xs text-stone-500 mt-2 italic">{t("customers.hub.ai.foreslaattSegment", { segment: action.params.rfmSegment })}</p>
                    )}
                  </div>
                  {action.actionType !== "note" && (
                    <Button
                      onClick={() => handleExecute(action)}
                      size="sm"
                      className="rounded-none bg-stone-900 hover:bg-stone-800 text-white shrink-0"
                      data-testid={`button-execute-recommendation-${idx}`}
                    >
                      {t("customers.hub.ai.execute")}
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {data.actions.length === 0 && (
              <div className="border border-stone-200 bg-white p-5 text-sm text-stone-500 italic">{t("customers.hub.ai.noActions")}</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ToolsSidebar({
  customer, onSendEmail, onSendSms, onMerge, onAdjustRfm,
}: {
  customer: Customer;
  onSendEmail: () => void;
  onSendSms: () => void;
  onMerge: () => void;
  onAdjustRfm: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const blockMutation = useMutation({
    mutationFn: (isBlocked: boolean) =>
      apiRequest(`/api/admin/customers/${customer.id}/block`, { method: "PUT", body: JSON.stringify({ isBlocked }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-hub", customer.id] });
      toast({ title: customer.isBlocked ? t("customers.hub.tools.toastUnblocked") : t("customers.hub.tools.toastBlocked") });
    },
  });

  const handleExport = () => {
    window.open(`/api/admin/customers/${customer.id}/export-csv`, "_blank");
  };

  return (
    <aside className="border border-stone-200 bg-white p-4 space-y-3 h-fit lg:sticky lg:top-4" data-testid="panel-tools-sidebar">
      <h3 className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("customers.hub.tools.title")}</h3>

      <Button
        onClick={onSendEmail}
        disabled={!customer.email}
        className="w-full rounded-none bg-stone-900 hover:bg-stone-800 text-white justify-start"
        data-testid="button-send-email"
      >
        <Send size={14} className="mr-2" /> {t("customers.hub.tools.sendEmail")}
      </Button>

      <Button
        onClick={onSendSms}
        disabled={!customer.phone}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-send-sms"
      >
        <MessageSquareText size={14} className="mr-2" /> {t("customers.hub.tools.sendSms")}
      </Button>

      <Button
        onClick={handleExport}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-export-csv"
      >
        <Download size={14} className="mr-2" /> {t("customers.hub.tools.exportCsv")}
      </Button>

      <Button
        onClick={onMerge}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-merge-duplicates"
      >
        <Merge size={14} className="mr-2" /> {t("customers.hub.tools.mergeDuplicates")}
      </Button>

      <Button
        onClick={onAdjustRfm}
        variant="outline"
        className="w-full rounded-none border-stone-300 justify-start"
        data-testid="button-adjust-rfm"
      >
        <Sliders size={14} className="mr-2" /> {t("customers.hub.tools.rfmAdjust")}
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
          {customer.isBlocked ? t("customers.hub.unblock") : t("customers.hub.block")}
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

function interpolateVars(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
}

// Bygg vars-kart for klientforhåndsvisning. Serveren gjør samme interpolering på nytt
// før utsending, så klienten viser kun en visuell forhåndsvisning.
function buildPreviewVars(customer: Customer): Record<string, string> {
  return {
    firstName: customer.firstName || "kunde",
    lastName: customer.lastName || "",
    email: customer.email || "",
    phone: customer.phone,
    orderId: "",
    lastOrderId: "",
    orderValue: "",
    lastOrderValue: "",
    orderStatus: "",
  };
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
  const { t } = useTranslation();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [bodyIsHtml, setBodyIsHtml] = useState(false);
  const [templateType, setTemplateType] = useState<string>("__custom__");
  const [view, setView] = useState<"editor" | "preview">("editor");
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
      if (prefill.body) { setBody(prefill.body); setBodyIsHtml(false); }
    }
  }, [open, prefill]);

  const applyTemplate = (type: string) => {
    setTemplateType(type);
    setView("editor");
    if (type === "__custom__") {
      setBodyIsHtml(false);
      return;
    }
    const tpl = templates?.find(tp => tp.type === type);
    if (!tpl) return;
    // Behold rå HTML — token-erstatning skjer på server. Vi viser malen
    // som-er i editor, og den interpolerte varianten i forhåndsvisningen.
    setSubject(tpl.subject);
    setBody(tpl.htmlContent);
    setBodyIsHtml(true);
  };

  const handleClose = (o: boolean) => {
    if (!o) {
      setSubject("");
      setBody("");
      setBodyIsHtml(false);
      setTemplateType("__custom__");
      setView("editor");
      setError(null);
    }
    onOpenChange(o);
  };

  const previewVars = useMemo(() => buildPreviewVars(customer), [customer]);
  const previewSubject = useMemo(() => interpolateVars(subject, previewVars), [subject, previewVars]);
  const previewHtml = useMemo(() => {
    const interpolated = interpolateVars(body, previewVars);
    return bodyIsHtml ? interpolated : interpolated.replace(/\n/g, "<br/>");
  }, [body, bodyIsHtml, previewVars]);

  const send = useMutation({
    mutationFn: () => apiRequest(`/api/admin/customers/${customer.id}/send-email`, {
      method: "POST",
      body: JSON.stringify({
        subject,
        htmlContent: bodyIsHtml ? body : body.replace(/\n/g, "<br/>"),
        templateType: templateType !== "__custom__" ? templateType : undefined,
      }),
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
          <DialogTitle className="flex items-center gap-2"><Send size={16} /> {t("customers.hub.email.title", { name: customer.firstName || customer.phone })}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.email.to")}</label>
            <Input value={customer.email || ""} disabled className="rounded-none" data-testid="input-email-to" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.email.template")}</label>
            <Select value={templateType} onValueChange={applyTemplate}>
              <SelectTrigger className="rounded-none" data-testid="select-email-template">
                <SelectValue placeholder={t("customers.hub.email.templatePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__custom__">{t("customers.hub.email.templateCustom")}</SelectItem>
                {templates?.filter(tp => tp.isActive).map(tp => (
                  <SelectItem key={tp.type} value={tp.type} data-testid={`template-option-${tp.type}`}>{tp.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-stone-500 mt-1">{t("customers.hub.email.templateHelp", { token: "{{firstName}}" })}</p>
          </div>
          <div className="flex items-center gap-2 border-b border-stone-200">
            <button
              type="button"
              onClick={() => setView("editor")}
              className={`text-xs px-3 py-1.5 -mb-px border-b-2 ${view === "editor" ? "border-stone-900 text-stone-900 font-medium" : "border-transparent text-stone-500 hover:text-stone-700"}`}
              data-testid="tab-email-editor"
            >
              {t("customers.hub.email.editorTab")}
            </button>
            <button
              type="button"
              onClick={() => setView("preview")}
              className={`text-xs px-3 py-1.5 -mb-px border-b-2 ${view === "preview" ? "border-stone-900 text-stone-900 font-medium" : "border-transparent text-stone-500 hover:text-stone-700"}`}
              data-testid="tab-email-preview"
            >
              {t("customers.hub.email.previewTab")}
            </button>
          </div>
          {view === "editor" ? (
            <>
              <div>
                <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.email.subject")}</label>
                <Input
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  className="rounded-none"
                  placeholder={t("customers.hub.email.subjectPlaceholder")}
                  data-testid="input-email-subject"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.email.content")}</label>
                <Textarea
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  rows={10}
                  className="rounded-none font-mono text-xs"
                  placeholder={t("customers.hub.email.contentPlaceholder")}
                  data-testid="input-email-body"
                />
                {bodyIsHtml && (
                  <p className="text-[11px] text-stone-500 mt-1">{t("customers.hub.email.htmlSourceHint")}</p>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <div>
                <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.email.previewSubject")}</label>
                <div className="border border-stone-200 bg-stone-50 px-3 py-2 text-sm" data-testid="text-email-preview-subject">
                  {previewSubject || <span className="text-stone-400">—</span>}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.email.previewBody")}</label>
                <iframe
                  title="email-preview"
                  sandbox=""
                  srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,-apple-system,sans-serif;font-size:14px;color:#1c1917;margin:12px;}a{color:#0f172a;}</style></head><body>${previewHtml}</body></html>`}
                  className="w-full h-[320px] border border-stone-200 bg-white"
                  data-testid="iframe-email-preview"
                />
                <p className="text-[11px] text-stone-500 mt-1">{t("customers.hub.email.previewHint")}</p>
              </div>
            </div>
          )}
          {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2" data-testid="text-email-error">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} className="rounded-none" data-testid="button-email-cancel">{t("customers.hub.email.cancel")}</Button>
          <Button
            onClick={() => send.mutate()}
            disabled={!subject || !body || send.isPending || !customer.email}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-email-send"
          >
            {send.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Send size={14} className="mr-2" />}
            {t("customers.hub.email.send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MergeDuplicatesDialog({
  customerId, open, onOpenChange, onMerged,
}: {
  customerId: string; open: boolean; onOpenChange: (o: boolean) => void; onMerged: () => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // Task #2386 — Bekreftelses-trinn FØR vi fyrer av selve merge-mutationen.
  // Merge er destruktivt (sletter duplikater for godt og flytter ordre),
  // så vi krever et eksplisitt "ja, jeg er sikker"-klikk istedenfor å la
  // primær-knappen kjøre rett gjennom.
  const [phase, setPhase] = useState<"select" | "confirm">("select");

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
      setSelected(new Set()); setError(null); setPhase("select");
      onOpenChange(false);
      onMerged();
    },
    onError: (err: Error) => setError(err.message),
  });

  // Reset state når dialogen lukkes — ellers viser confirm-skjermen seg
  // igjen neste gang admin åpner den uten å ha valgt noe.
  useEffect(() => {
    if (!open) {
      setSelected(new Set());
      setError(null);
      setPhase("select");
    }
  }, [open]);

  const toggle = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectedRows = (candidates ?? []).filter(c => selected.has(c.id));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none max-w-2xl" data-testid="dialog-merge-duplicates">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Merge size={16} /> {t("customers.hub.merge.title")}</DialogTitle>
        </DialogHeader>
        {phase === "select" ? (
          <>
            <div className="space-y-3">
              <p className="text-sm text-stone-600">{t("customers.hub.merge.description")}</p>
              {isLoading && <Loader2 className="animate-spin text-stone-400" size={20} />}
              {!isLoading && candidates && candidates.length === 0 && (
                <p className="text-sm text-stone-500 italic" data-testid="text-no-duplicates">{t("customers.hub.merge.noDuplicates")}</p>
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
                        <div className="text-xs text-stone-500">{c.email || "—"} · {c.totalOrders} {t("customers.hub.merge.ordersSuffix")} · {formatKr(c.totalRevenue)}</div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-none" data-testid="button-merge-cancel">{t("customers.hub.merge.cancel")}</Button>
              <Button
                onClick={() => { setError(null); setPhase("confirm"); }}
                disabled={selected.size === 0}
                className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
                data-testid="button-merge-next"
              >
                <Merge size={14} className="mr-2" />
                {t("customers.hub.merge.next", { count: selected.size })}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="space-y-3">
              <div className="border border-stone-300 bg-stone-50 p-3" data-testid="panel-merge-confirm">
                <div className="flex items-start gap-2">
                  <AlertTriangle size={16} className="text-stone-700 mt-0.5 shrink-0" />
                  <div className="text-sm text-stone-800">
                    <p className="font-medium">{t("customers.hub.merge.confirmTitle", { count: selected.size })}</p>
                    <p className="text-stone-600 mt-1">{t("customers.hub.merge.confirmBody")}</p>
                  </div>
                </div>
              </div>
              <div className="border border-stone-200 divide-y divide-stone-100 max-h-[220px] overflow-y-auto">
                {selectedRows.map(c => (
                  <div key={c.id} className="px-3 py-2 text-sm" data-testid={`row-confirm-${c.id}`}>
                    <div className="text-stone-800">{c.firstName || ""} {c.lastName || ""} <span className="text-stone-500">— {c.phone}</span></div>
                    <div className="text-xs text-stone-500">{c.email || "—"} · {c.totalOrders} {t("customers.hub.merge.ordersSuffix")}</div>
                  </div>
                ))}
              </div>
              {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2" data-testid="text-merge-error">{error}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPhase("select")} className="rounded-none" data-testid="button-merge-back" disabled={merge.isPending}>
                {t("customers.hub.merge.back")}
              </Button>
              <Button
                onClick={() => merge.mutate()}
                disabled={merge.isPending}
                className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
                data-testid="button-merge-confirm"
              >
                {merge.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Merge size={14} className="mr-2" />}
                {t("customers.hub.merge.confirm")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// =====================================================================
// Task #2386 — NotesTab: notater på Kunde-Hub med real-time WS-push,
// forfatter + tidsstempler, "redigert av X"-spor, AlertDialog ved
// sletting av andres notater.
// =====================================================================
function NotesTab({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const { user } = useAdminMe();
  const { data, isLoading } = useCustomerNotes(customerId);
  const create = useCreateCustomerNote(customerId);
  const update = useUpdateCustomerNote(customerId);
  const remove = useDeleteCustomerNote(customerId);
  const { on } = useWebSocket();
  const [newBody, setNewBody] = useState("");
  const [newPinned, setNewPinned] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState("");
  // Task #2419 — Hvis en kollega oppdaterer (eller sletter) notatet jeg
  // har åpent for redigering, viser vi en banner i stedet for å overskrive
  // editor-state. Brukeren kan velge å beholde sine endringer eller
  // forkaste dem og laste inn kollegaens versjon.
  const [conflict, setConflict] = useState<
    | { kind: "updated"; noteId: string; actorName: string }
    | { kind: "deleted"; noteId: string; actorName: string }
    | null
  >(null);
  // Et notat som er valgt for sletting og krever AlertDialog-bekreftelse
  // (kun når notatet ikke er ditt eget).
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; authorName: string } | null>(null);

  const notes = data?.notes ?? [];

  // Task #2419 — Lytt på real-time-events for å oppdage at noen andre
  // har endret notatet jeg redigerer akkurat nå. Vi kjenner igjen
  // selv-endringer via actorId og ignorerer dem.
  useEffect(() => {
    const off = on("customer:note_changed", (event) => {
      const data = event.data as {
        customerId?: string;
        noteId?: string;
        action?: string;
        actorId?: string | null;
        actorName?: string | null;
      };
      if (data.customerId !== customerId) return;
      if (!editingId || data.noteId !== editingId) return;
      if (data.actorId && user && data.actorId === user.id) return;
      const actorName = data.actorName || t("customers.hub.notes.unknownAuthor");
      if (data.action === "deleted") {
        setConflict({ kind: "deleted", noteId: editingId, actorName });
      } else if (data.action === "updated") {
        setConflict({ kind: "updated", noteId: editingId, actorName });
      }
    });
    return off;
  }, [on, customerId, editingId, user, t]);

  const handleCreate = async () => {
    const body = newBody.trim();
    if (!body) return;
    await create.mutateAsync({ body, pinned: newPinned });
    setNewBody("");
    setNewPinned(false);
  };

  const handleSaveEdit = async (noteId: string) => {
    const body = editingBody.trim();
    if (!body) return;
    await update.mutateAsync({ noteId, body });
    setEditingId(null);
    setEditingBody("");
    setConflict(null);
  };

  const handleKeepMine = () => {
    setConflict(null);
  };

  const handleDiscardMine = () => {
    if (!conflict) return;
    if (conflict.kind === "deleted") {
      setEditingId(null);
      setEditingBody("");
    } else {
      const fresh = notes.find((n) => n.id === conflict.noteId);
      if (fresh) {
        setEditingBody(fresh.body);
      } else {
        setEditingId(null);
        setEditingBody("");
      }
    }
    setConflict(null);
  };

  return (
    <div className="space-y-4" data-testid="panel-notes-tab">
      <div className="border border-stone-200 bg-white p-4">
        <h3 className="text-sm font-medium text-stone-800 mb-2">{t("customers.hub.notes.addTitle")}</h3>
        <Textarea
          value={newBody}
          onChange={(e) => setNewBody(e.target.value)}
          placeholder={t("customers.hub.notes.placeholder")}
          rows={3}
          className="rounded-none"
          data-testid="textarea-new-note"
        />
        <div className="flex items-center justify-between mt-2">
          <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
            <input
              type="checkbox"
              checked={newPinned}
              onChange={(e) => setNewPinned(e.target.checked)}
              data-testid="checkbox-new-note-pinned"
            />
            {t("customers.hub.notes.pin")}
          </label>
          <Button
            onClick={handleCreate}
            disabled={!newBody.trim() || create.isPending}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-create-note"
          >
            {create.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : null}
            {t("customers.hub.notes.create")}
          </Button>
        </div>
      </div>

      {conflict && (
        <div
          className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-start gap-3"
          data-testid="banner-note-conflict"
        >
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-medium" data-testid="text-note-conflict-title">
              {conflict.kind === "deleted"
                ? t("customers.hub.notes.conflict.deletedBy", { name: conflict.actorName })
                : t("customers.hub.notes.conflict.updatedBy", { name: conflict.actorName })}
            </p>
            <p className="text-xs text-amber-800 mt-1">
              {conflict.kind === "deleted"
                ? t("customers.hub.notes.conflict.deletedHint")
                : t("customers.hub.notes.conflict.updatedHint")}
            </p>
            <div className="flex gap-2 mt-2">
              {conflict.kind === "updated" && (
                <button
                  type="button"
                  onClick={handleKeepMine}
                  className="px-3 py-1 border border-amber-400 bg-white text-amber-900 hover:bg-amber-100 text-xs"
                  data-testid="button-note-conflict-keep"
                >
                  {t("customers.hub.notes.conflict.keepMine")}
                </button>
              )}
              <button
                type="button"
                onClick={handleDiscardMine}
                className="px-3 py-1 border border-amber-500 bg-amber-600 text-white hover:bg-amber-700 text-xs"
                data-testid="button-note-conflict-discard"
              >
                {conflict.kind === "deleted"
                  ? t("customers.hub.notes.conflict.closeEditor")
                  : t("customers.hub.notes.conflict.discardMine")}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="border border-stone-200 bg-white" data-testid="panel-notes-list">
        <div className="px-5 py-3 border-b border-stone-200">
          <h4 className="text-sm font-medium text-stone-800">{t("customers.hub.notes.listTitle", { count: notes.length })}</h4>
        </div>
        {isLoading ? (
          <div className="px-5 py-8 text-center text-stone-500"><Loader2 className="animate-spin inline" size={18} /></div>
        ) : notes.length === 0 ? (
          <div className="px-5 py-8 text-center text-stone-500 text-sm" data-testid="text-no-notes">{t("customers.hub.notes.empty")}</div>
        ) : (
          <div className="divide-y divide-stone-100">
            {notes.map(note => {
              const isMine = !!user && note.adminId === user.id;
              const editing = editingId === note.id;
              return (
                <div key={note.id} className="px-5 py-3 text-sm" data-testid={`row-note-${note.id}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11px] text-stone-500">
                        {note.pinned && <Pin size={11} className="text-[#D4AF37]" />}
                        <span data-testid={`text-note-author-${note.id}`}>{note.adminName || t("customers.hub.notes.unknownAuthor")}</span>
                        <span>·</span>
                        <span data-testid={`text-note-created-${note.id}`}>{formatDateTime(note.createdAt)}</span>
                        {note.updatedAt && (
                          <>
                            <span>·</span>
                            <EditHistoryPopover
                              customerId={customerId}
                              entityId={note.id}
                              kind="note"
                              testIdPrefix="note"
                              trigger={
                                <button
                                  type="button"
                                  data-testid={`text-note-updated-${note.id}`}
                                  title={t("customers.hub.notes.editedTooltip", {
                                    name: note.updatedByName || t("customers.hub.notes.unknownAuthor"),
                                    at: formatDateTime(note.updatedAt),
                                  })}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-stone-600 bg-stone-100 border border-stone-200 rounded-sm cursor-pointer hover:bg-stone-200"
                                >
                                  <Pencil size={10} className="shrink-0" />
                                  <span>
                                    {t("customers.hub.notes.editedByPillShort", {
                                      name: note.updatedByName || t("customers.hub.notes.unknownAuthor"),
                                    })}
                                  </span>
                                </button>
                              }
                            />
                          </>
                        )}
                      </div>
                      {editing ? (
                        <Textarea
                          value={editingBody}
                          onChange={(e) => setEditingBody(e.target.value)}
                          rows={3}
                          className="rounded-none mt-2"
                          data-testid={`textarea-edit-note-${note.id}`}
                        />
                      ) : (
                        <p className="text-stone-800 whitespace-pre-wrap mt-1" data-testid={`text-note-body-${note.id}`}>{note.body}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => update.mutate({ noteId: note.id, pinned: !note.pinned })}
                        className="p-1 text-stone-500 hover:text-[#D4AF37]"
                        title={note.pinned ? t("customers.hub.notes.unpin") : t("customers.hub.notes.pin")}
                        data-testid={`button-toggle-pin-${note.id}`}
                      >
                        {note.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                      </button>
                      {editing ? (
                        <>
                          <button
                            onClick={() => handleSaveEdit(note.id)}
                            disabled={update.isPending}
                            className="p-1 text-stone-700 hover:text-stone-900"
                            title={t("customers.hub.notes.save")}
                            data-testid={`button-save-note-${note.id}`}
                          >
                            <CheckCircle2 size={14} />
                          </button>
                          <button
                            onClick={() => { setEditingId(null); setEditingBody(""); }}
                            className="p-1 text-stone-500 hover:text-stone-700"
                            title={t("customers.hub.notes.cancelEdit")}
                            data-testid={`button-cancel-edit-${note.id}`}
                          >
                            <X size={14} />
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => { setEditingId(note.id); setEditingBody(note.body); }}
                          className="p-1 text-stone-500 hover:text-stone-700"
                          title={t("customers.hub.notes.edit")}
                          data-testid={`button-edit-note-${note.id}`}
                        >
                          <Pencil size={14} />
                        </button>
                      )}
                      <button
                        onClick={() => {
                          if (isMine) {
                            remove.mutate(note.id);
                          } else {
                            setConfirmDelete({ id: note.id, authorName: note.adminName || t("customers.hub.notes.unknownAuthor") });
                          }
                        }}
                        className="p-1 text-stone-500 hover:text-red-700"
                        title={t("customers.hub.notes.delete")}
                        data-testid={`button-delete-note-${note.id}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => { if (!o) setConfirmDelete(null); }}>
        <AlertDialogContent data-testid="dialog-confirm-delete-note">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("customers.hub.notes.confirmDeleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("customers.hub.notes.confirmDeleteBody", { author: confirmDelete?.authorName ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-confirm-delete-cancel">{t("customers.hub.notes.cancelDelete")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) remove.mutate(confirmDelete.id);
                setConfirmDelete(null);
              }}
              data-testid="button-confirm-delete-confirm"
            >
              {t("customers.hub.notes.confirmDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// =====================================================================
// Task #2386 — Personlig SMS fra Kunde-Hub. Bruker eksisterende
// /send-sms-endepunkt som logger via communicationLog + sender via
// Twilio-bus.
// =====================================================================
function SendSmsDialog({
  customer, open, onOpenChange, onSent,
}: {
  customer: Customer;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSent: () => void;
}) {
  const { t } = useTranslation();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = useSendCustomerSms(customer.id);

  useEffect(() => {
    if (!open) { setBody(""); setError(null); }
  }, [open]);

  const handleSend = async () => {
    setError(null);
    try {
      await send.mutateAsync({ body: body.trim() });
      onOpenChange(false);
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const charCount = body.length;
  const segments = Math.max(1, Math.ceil(charCount / 160));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-none max-w-md" data-testid="dialog-send-sms">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MessageSquareText size={16} /> {t("customers.hub.sms.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="text-xs text-stone-600">
            {t("customers.hub.sms.recipient")}: <span className="font-medium text-stone-800">{customer.phone}</span>
          </div>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("customers.hub.sms.placeholder")}
            rows={5}
            className="rounded-none"
            maxLength={1000}
            data-testid="textarea-sms-body"
          />
          <div className="flex items-center justify-between text-[11px] text-stone-500">
            <span data-testid="text-sms-charcount">{t("customers.hub.sms.charCount", { count: charCount })}</span>
            <span>{t("customers.hub.sms.segments", { count: segments })}</span>
          </div>
          {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2" data-testid="text-sms-error">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-none" data-testid="button-sms-cancel">{t("customers.hub.sms.cancel")}</Button>
          <Button
            onClick={handleSend}
            disabled={!body.trim() || send.isPending || !customer.phone}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-sms-send"
          >
            {send.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : <Send size={14} className="mr-2" />}
            {t("customers.hub.sms.send")}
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
  const { t } = useTranslation();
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
          <DialogTitle className="flex items-center gap-2"><Sliders size={16} /> {t("customers.hub.rfmAdjust.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">{t("customers.hub.rfmAdjust.segment")}</label>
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
          <p className="text-[11px] text-stone-500">{t("customers.hub.rfmAdjust.help")}</p>
          {error && <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-2">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-none" data-testid="button-rfm-cancel">{t("customers.hub.rfmAdjust.cancel")}</Button>
          <Button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="rounded-none bg-stone-900 hover:bg-stone-800 text-white"
            data-testid="button-rfm-save"
          >
            {save.isPending ? <Loader2 className="animate-spin mr-2" size={14} /> : null}
            {t("customers.hub.rfmAdjust.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default CustomerHub;
