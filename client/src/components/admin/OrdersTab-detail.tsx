import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ShoppingCart,
  Clock,
  Mail,
  Phone,
  MapPin,
  Eye,
  Globe,
  Monitor,
  Navigation,
  Loader2,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Fingerprint,
  ChevronDown,
  ChevronRight,
  History,
  Truck,
  Download,
  Send,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  type Order,
  type CustomerJourney,
  funnelStepLabels,
  statusConfig,
  formatTime,
  formatDateTime,
  formatDuration,
  shortenUrl,
  getStatusBadge,
  formatDate,
} from "./OrdersTab-types";
import { formatKr } from "@/lib/admin-utils";
import { BehaviorScoreWhyPopover } from "./BehaviorScoreWhyPopover";
import { TrackingTimeline } from "./TrackingTimeline";
import { EmailNotificationPill, type EmailNotificationStatus } from "./EmailNotificationPill";

// Task #301 — adferds-score farger samkjørt med /admin/fraud/profiles.
function compositeScoreClass(score: number): string {
  if (score >= 85) return "text-rose-700 bg-rose-50 border-rose-200";
  if (score >= 60) return "text-amber-700 bg-amber-50 border-amber-200";
  if (score >= 30) return "text-yellow-700 bg-yellow-50 border-yellow-200";
  return "text-emerald-700 bg-emerald-50 border-emerald-200";
}

function compositeScoreLabel(score: number, t: TFunction): string {
  if (score >= 85) return t("orders.detailDialog.behavior.scoreHigh");
  if (score >= 60) return t("orders.detailDialog.behavior.scoreMedium");
  if (score >= 30) return t("orders.detailDialog.behavior.scoreLow");
  return t("orders.detailDialog.behavior.scoreSafe");
}

interface LabelHistoryEntry {
  id: string;
  label: string;
  reason: string | null;
  labeled_by: string | null;
  labeled_at: string | null;
}

interface BehavioralProfileSummary {
  id: string;
  visitor_id: string;
  manual_label: string | null;
  label_reason: string | null;
  labeled_by: string | null;
  labeled_at: string | null;
  labelHistory?: LabelHistoryEntry[];
}

// Task #344 — kortform for de tre etikettene som kan dukke opp i historikken.
function labelChipClass(label: string): string {
  if (label === "confirmed_fraud") return "bg-rose-50 text-rose-700 border-rose-200";
  if (label === "confirmed_safe") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  return "bg-stone-100 text-stone-700 border-stone-200";
}

// Task #375 — fyllfarge for tidslinje-prikkene (rødt/grønt/grått pr. label).
function labelDotClass(label: string): string {
  if (label === "confirmed_fraud") return "bg-rose-500 border-rose-700";
  if (label === "confirmed_safe") return "bg-emerald-500 border-emerald-700";
  return "bg-stone-400 border-stone-600";
}

function labelChipText(label: string, t: TFunction): string {
  if (label === "confirmed_fraud") return t("orders.detailDialog.behavior.chips.fraud");
  if (label === "confirmed_safe") return t("orders.detailDialog.behavior.chips.safe");
  if (label === "retire") return t("orders.detailDialog.behavior.chips.retire");
  return label;
}

// Task #327 — gjenbrukbar form-blokk for popover-en som ber saksbehandleren
// skrive en kort begrunnelse før etiketten sendes. Holdes lokalt i denne
// filen siden den kun brukes herfra; tar imot tekst-state fra forelderen
// så fraud- og safe-knappene kan dele samme `reasonText`.
function ReasonForm({
  title,
  description,
  placeholder,
  confirmLabel,
  confirmClass,
  value,
  onChange,
  onConfirm,
  onCancel,
  pending,
  valid,
}: {
  title: string;
  description: string;
  placeholder: string;
  confirmLabel: string;
  confirmClass: string;
  value: string;
  onChange: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  pending: boolean;
  valid: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2" data-testid="form-reason">
      <div>
        <div className="text-[13px] font-medium text-stone-800">{title}</div>
        <div className="text-[11px] text-stone-500 mt-0.5">{description}</div>
      </div>
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={3}
        maxLength={500}
        autoFocus
        disabled={pending}
        className="text-[12px]"
        data-testid="input-label-reason"
      />
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-[10px] tabular-nums ${valid ? "text-stone-400" : "text-amber-600"}`}
          data-testid="text-reason-count"
        >
          {valid ? t("orders.detailDialog.reasonForm.countOk", { n: value.length }) : t("orders.detailDialog.reasonForm.required")}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="px-2.5 py-1 text-[12px] border bg-white text-stone-700 border-stone-200 hover:bg-stone-50 disabled:opacity-50"
            data-testid="button-cancel-reason"
          >
            {t("orders.detailDialog.reasonForm.cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending || !valid}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium border disabled:opacity-50 ${confirmClass}`}
            data-testid="button-confirm-reason"
          >
            {pending && <Loader2 size={12} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function OrderDetailDialog({ order, open, onOpenChange }: { order: Order; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  // Task #327 — saksbehandlere må nå skrive en kort begrunnelse i en
  // popover før etiketten sendes. Vi holder hvilken etikett popoveren
  // gjelder og selve teksten i lokal state slik at fraud- og safe-knappene
  // kan dele samme popover-mal uten ekstra komponenter. Begrunnelsen er
  // påkrevd (trimmet) — hele poenget med tasken er at modell-trening og
  // review skal få faktisk kontekst, ikke tomme rader.
  const [reasonPopover, setReasonPopover] = useState<null | "confirmed_fraud" | "confirmed_safe">(null);
  const [reasonText, setReasonText] = useState("");
  const reasonTrimmed = reasonText.trim();
  const reasonValid = reasonTrimmed.length > 0;
  // Task #344 — historikk-disclosure er kollapset som standard slik at
  // metadatalinjen forblir kompakt; saksbehandleren åpner kun ved behov.
  // Nullstilles når dialogen åpnes/byttes til en annen ordre, slik at
  // tilstanden ikke "blør" mellom forskjellige ordrer.
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    if (!open) setHistoryOpen(false);
  }, [open, order.id]);

  const { data: journey, isLoading: journeyLoading } = useQuery<CustomerJourney>({
    queryKey: ["order-journey", order.id],
    queryFn: async () => {
      return apiRequest<CustomerJourney>(`/api/orders/${order.id}/journey`);
    },
    enabled: open,
  });

  const { data: customerLink } = useQuery<{ customerId: string | null }>({
    queryKey: ["order-customer-link", order.id],
    queryFn: () => apiRequest<{ customerId: string | null }>(`/api/admin/orders/${order.id}/customer-link`),
    enabled: open,
  });

  // Task #325 — slå opp adferds-profilen for denne ordren slik at vi kan
  // sette `manual_label` (confirmed_fraud / confirmed_safe) direkte fra
  // ordrevisningen uten å hoppe til /admin/fraud/profiles. Bruker server-
  // side `visitorId`-filter (lagt til i Task #310) for å hente nøyaktig
  // én profil.
  const profileQueryKey = ["order-behavioral-profile", order.visitorId] as const;
  const { data: behavioralProfile } = useQuery<BehavioralProfileSummary | null>({
    queryKey: profileQueryKey,
    queryFn: async () => {
      if (!order.visitorId) return null;
      const res = await apiRequest<{ profiles: BehavioralProfileSummary[] }>(
        `/api/admin/behavioral/profiles?visitorId=${encodeURIComponent(order.visitorId)}&limit=1`,
      );
      return res.profiles?.[0] ?? null;
    },
    enabled: open && !!order.visitorId,
  });

  // Task #611 — fraktintegrasjon. Henter eksisterende shipments-rad for
  // ordren slik at admin ser tracking + label-link før knappen trykkes.
  type ShipmentInfo = {
    shipment: {
      id: string;
      trackingNumber: string | null;
      carrier: string | null;
      status: string;
      shippedAt: string | null;
      labelUrl: string | null;
      labelId: string | null;
      serviceCode: string | null;
      weightGrams: number | null;
    } | null;
    trackingUrl: string | null;
    carriers?: Record<string, { configured: boolean }>;
    // Task #615 — sporings-events for tidslinjen.
    events?: Array<{
      type: string;
      status: string | null;
      occurredAt: string;
      location: string | null;
      description: string | null;
    }>;
    // Task #1044 — siste re-sendinger av fraktlapp-e-post.
    resendHistory?: Array<{
      id: string;
      at: string;
      adminLabel: string | null;
      recipient: string | null;
      dispatchStatus: string | null;
    }>;
    // Task #630 — siste email_outbox-rad for shipping_label_ready.
    notification?: EmailNotificationStatus | null;
  };
  const shipmentQueryKey = ["order-shipment", order.id] as const;
  const { data: shipmentInfo } = useQuery<ShipmentInfo>({
    queryKey: shipmentQueryKey,
    queryFn: () => apiRequest<ShipmentInfo>(`/api/admin/orders/${order.id}/shipment`),
    enabled: open,
  });

  // Task #628 — «Send på nytt» av fraktlapp-e-posten når kunden har
  // mistet eller slettet bekreftelsen. Overstyrer dispatcher-en sin
  // idempotens-lås på server. Audit-loggføres automatisk.
  const resendLabelMutation = useMutation({
    mutationFn: async (vars: { recipientOverride?: string } = {}) => {
      const body = vars.recipientOverride ? { recipientOverride: vars.recipientOverride } : {};
      return apiRequest<{ ok: boolean; recipient: string; attachmentIncluded: boolean }>(
        `/api/admin/orders/${order.id}/shipping-label/resend`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    onSuccess: (data) => {
      // Task #1044 — refetch så historikk-listen oppdateres umiddelbart.
      // Task #630 — refetch så varslings-pillen oppdateres umiddelbart.
      queryClient.invalidateQueries({ queryKey: shipmentQueryKey });
      const parts: string[] = [];
      if (data.recipient) parts.push(t("orders.detailDialog.shipping.toast.sentTo", { email: data.recipient }));
      if (data.attachmentIncluded === false) parts.push(t("orders.detailDialog.shipping.toast.noPdf"));
      toast({
        title: t("orders.detailDialog.shipping.toast.resentTitle"),
        description: parts.join(" · ") || undefined,
      });
      setResendDialogOpen(false);
    },
    onError: (err) => {
      toast({
        title: t("orders.detailDialog.shipping.toast.resendFailed"),
        description: err instanceof Error ? err.message : t("orders.detailDialog.behavior.toast.unknownError"),
        variant: "destructive",
      });
    },
  });

  // Task #1043 — dialog for å valgfritt overstyre mottaker-e-post
  // når kunden har byttet adresse eller skrev feil under checkout.
  const [resendDialogOpen, setResendDialogOpen] = useState(false);
  const [resendRecipient, setResendRecipient] = useState("");
  const [resendError, setResendError] = useState<string | null>(null);
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const openResendDialog = () => {
    setResendRecipient(order.email ?? "");
    setResendError(null);
    setResendDialogOpen(true);
  };
  const submitResend = () => {
    const trimmed = resendRecipient.trim();
    if (!trimmed || !emailRegex.test(trimmed)) {
      setResendError(t("orders.detailDialog.shipping.resendDialog.invalidEmail"));
      return;
    }
    setResendError(null);
    const override = trimmed === (order.email ?? "").trim() ? undefined : trimmed;
    resendLabelMutation.mutate({ recipientOverride: override });
  };

  const generateLabelMutation = useMutation({
    mutationFn: async (vars: { carrier?: "postnord" | "bring" }) => {
      return apiRequest<{
        shipment: { id: string; trackingNumber: string | null; carrier: string | null };
        trackingUrl: string | null;
        labelUrl?: string;
        isStub?: boolean;
        created: boolean;
      }>(`/api/admin/orders/${order.id}/shipping-label`, {
        method: "POST",
        body: JSON.stringify(vars.carrier ? { carrier: vars.carrier } : {}),
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: shipmentQueryKey });
      const parts: string[] = [];
      if (data.shipment.trackingNumber) parts.push(t("orders.detailDialog.shipping.toast.tracking", { number: data.shipment.trackingNumber }));
      if (data.isStub) parts.push(t("orders.detailDialog.shipping.toast.stubMode"));
      if (data.labelUrl && !data.isStub) parts.push(t("orders.detailDialog.shipping.toast.labelReady"));
      toast({
        title: data.created ? t("orders.detailDialog.shipping.toast.labelCreated") : t("orders.detailDialog.shipping.toast.labelExists"),
        description: parts.join(" · ") || undefined,
      });
    },
    onError: (err) => {
      toast({
        title: t("orders.detailDialog.shipping.toast.labelGenerateFailed"),
        description: err instanceof Error ? err.message : t("orders.detailDialog.behavior.toast.unknownError"),
        variant: "destructive",
      });
    },
  });

  const labelMutation = useMutation({
    mutationFn: async (vars: {
      label: "confirmed_fraud" | "confirmed_safe" | "retire";
      reason?: string;
    }) => {
      if (!behavioralProfile?.id) throw new Error(t("orders.detailDialog.behavior.toast.missingProfile"));
      // Task #327 — for fraud/safe håndhever UI-en at brukeren skrev en
      // ikke-tom begrunnelse; "retire" sender ingen reason. Vi trimmer for
      // å unngå at "   " sniker seg inn som gyldig tekst.
      const trimmed = vars.reason?.trim();
      if (vars.label !== "retire" && !trimmed) {
        throw new Error(t("orders.detailDialog.behavior.toast.reasonRequired"));
      }
      await apiRequest(`/api/admin/behavioral/profiles/${behavioralProfile.id}/label`, {
        method: "POST",
        body: JSON.stringify({
          label: vars.label,
          ...(trimmed ? { reason: trimmed } : {}),
        }),
      });
      return vars.label;
    },
    onSuccess: (label) => {
      // Oppdater chip-fargen lokalt uten reload — react-query cache holder
      // OrderDetailDialog konsistent når brukeren lukker/åpner ordren igjen.
      queryClient.setQueryData<BehavioralProfileSummary | null>(profileQueryKey, (prev) =>
        prev
          ? {
              ...prev,
              manual_label: label === "retire" ? null : label,
              label_reason: label === "retire" ? null : prev.label_reason,
              labeled_by: label === "retire" ? null : prev.labeled_by,
              labeled_at: label === "retire" ? null : prev.labeled_at,
            }
          : prev,
      );
      // Hent ferske labeled_by/labeled_at fra serveren (vi har ikke admin-eposten lokalt).
      queryClient.invalidateQueries({ queryKey: profileQueryKey });
      // Profil-listen kan vise samme visitor — invalider for å unngå stale data.
      queryClient.invalidateQueries({ queryKey: ["admin", "behavioral", "profiles"] });
      // Lukk popover og nullstill teksten etter en vellykket lagring.
      setReasonPopover(null);
      setReasonText("");
      toast({
        title:
          label === "confirmed_fraud"
            ? t("orders.detailDialog.behavior.toast.markedFraud")
            : label === "confirmed_safe"
              ? t("orders.detailDialog.behavior.toast.markedSafe")
              : t("orders.detailDialog.behavior.toast.labelCleared"),
        description: t("orders.detailDialog.behavior.toast.labelDesc"),
      });
    },
    onError: (err) => {
      toast({
        title: t("orders.detailDialog.behavior.toast.labelFailed"),
        description: err instanceof Error ? err.message : t("orders.detailDialog.behavior.toast.unknownError"),
        variant: "destructive",
      });
    },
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
            {t("orders.detailDialog.titleWithWoo", { id: order.wooOrderId || order.id.slice(0, 8) })}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-stone-50 p-4" data-testid="panel-customer-info">
              <h4 className="font-medium text-stone-800 mb-3 text-sm">{t("orders.detailDialog.customerInfo")}</h4>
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
                {customerLink?.customerId && (
                  <div className="pt-2 mt-2 border-t border-stone-200">
                    <Link
                      href={ t("ordersTabDetail.adminSalgKunderCustomerlinkcustomer", { customerLinkcustomer: customerLink.customerId })}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 hover:text-[#D4AF37]"
                      data-testid="link-customer-hub"
                    >
                      <ExternalLink size={12} /> {t("orders.detailDialog.viewCustomerProfile")}
                    </Link>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-stone-50 p-4" data-testid="panel-attribution-info">
              <h4 className="font-medium text-stone-800 mb-3 text-sm">{t("orders.detailDialog.attribution")}</h4>
              <div className="space-y-1.5 text-sm">
                {order.utmSource && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.source")}</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-source">{order.utmSource}</span>
                  </div>
                )}
                {order.utmMedium && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.medium")}</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-medium">{order.utmMedium}</span>
                  </div>
                )}
                {order.utmCampaign && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.campaign")}</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-campaign">{order.utmCampaign}</span>
                  </div>
                )}
                {order.utmContent && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.content")}</span>
                    <span className="text-stone-700 font-medium" data-testid="text-utm-content">{order.utmContent}</span>
                  </div>
                )}
                {order.landingPage && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.landingPage")}</span>
                    <span className="text-stone-700 font-medium truncate max-w-[150px]" title={order.landingPage} data-testid="text-landing-page">
                      {shortenUrl(order.landingPage)}
                    </span>
                  </div>
                )}
                {order.gclid && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.gclid")}</span>
                    <span className="text-stone-700 font-medium truncate max-w-[120px]" data-testid="text-gclid">{order.gclid}</span>
                  </div>
                )}
                {order.fbclid && (
                  <div className="flex justify-between">
                    <span className="text-stone-500">{t("orders.detailDialog.attr.fbclid")}</span>
                    <span className="text-stone-700 font-medium truncate max-w-[120px]" data-testid="text-fbclid">{order.fbclid}</span>
                  </div>
                )}
                {!order.utmSource && !order.utmMedium && !order.utmCampaign && !order.gclid && !order.fbclid && (
                  <p className="text-stone-500 italic">{t("orders.detailDialog.attr.none")}</p>
                )}
              </div>
            </div>
          </div>

          {(order.compositeFraudScore !== null && order.compositeFraudScore !== undefined) ||
          (order.signatureMatchIds && order.signatureMatchIds.length > 0) ||
          order.visitorId ? (
            <div className="bg-stone-50 p-4" data-testid="panel-behavioral-fraud">
              <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
                <ShieldAlert size={16} className="text-[#D4AF37]" />
                {t("orders.detailDialog.behavior.title")}
              </h4>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {order.compositeFraudScore !== null && order.compositeFraudScore !== undefined && (
                  // Task #324 — chippen åpner en popover med topp-signalene fra
                  // `last_score_breakdown` når vi har en visitor-id å slå opp på.
                  order.visitorId ? (
                    <BehaviorScoreWhyPopover
                      visitorId={order.visitorId}
                      score={order.compositeFraudScore}
                      testIdSuffix={order.id}
                    >
                      <button
                        type="button"
                        className={`inline-flex items-center gap-2 px-3 py-1.5 border text-[12px] font-medium cursor-help hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 ${compositeScoreClass(order.compositeFraudScore)}`}
                        title={t("orders.detailDialog.behavior.whyTooltip")}
                        data-testid="text-composite-fraud-score"
                      >
                        <span className="tabular-nums">{order.compositeFraudScore}</span>
                        <span className="text-[11px] uppercase tracking-wider opacity-80">
                          {compositeScoreLabel(order.compositeFraudScore, t)}
                        </span>
                        <span className="text-[10px] opacity-70">{t("orders.detailDialog.behavior.whyShort")}</span>
                      </button>
                    </BehaviorScoreWhyPopover>
                  ) : (
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1.5 border text-[12px] font-medium ${compositeScoreClass(order.compositeFraudScore)}`}
                      data-testid="text-composite-fraud-score"
                    >
                      <span className="tabular-nums">{order.compositeFraudScore}</span>
                      <span className="text-[11px] uppercase tracking-wider opacity-80">
                        {compositeScoreLabel(order.compositeFraudScore, t)}
                      </span>
                    </div>
                  )
                )}
                {behavioralProfile?.manual_label === "confirmed_fraud" && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 border text-[11px] font-medium bg-rose-50 text-rose-700 border-rose-200"
                    data-testid="chip-manual-label"
                  >
                    <ShieldAlert size={12} /> {t("orders.detailDialog.behavior.confirmedFraud")}
                  </span>
                )}
                {behavioralProfile?.manual_label === "confirmed_safe" && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 border text-[11px] font-medium bg-emerald-50 text-emerald-700 border-emerald-200"
                    data-testid="chip-manual-label"
                  >
                    <ShieldCheck size={12} /> {t("orders.detailDialog.behavior.confirmedSafe")}
                  </span>
                )}
                {order.visitorId && (
                  <Link
                    href={`/admin/fraud/profiles?visitor=${encodeURIComponent(order.visitorId)}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 hover:text-[#D4AF37]"
                    data-testid="link-behavioral-profile"
                  >
                    <Fingerprint size={12} /> {t("orders.detailDialog.behavior.openProfile")}
                  </Link>
                )}
              </div>

              {/* Task #325 — la saksbehandlere merke ordren direkte uten å
                  navigere til adferds-profilene. Skjules om ordren mangler
                  visitor_id (da finnes det ingen profil å oppdatere) eller
                  hvis profilen ennå ikke er materialisert (queue ikke kjørt). */}
              {order.visitorId && behavioralProfile?.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="actions-mark-fraud">
                  {/* Task #327 — popover med begrunnelse-felt for "svindel". */}
                  <Popover
                    open={reasonPopover === "confirmed_fraud"}
                    onOpenChange={(o) => {
                      if (o) {
                        setReasonPopover("confirmed_fraud");
                        setReasonText("");
                      } else if (!labelMutation.isPending) {
                        setReasonPopover(null);
                      }
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        disabled={labelMutation.isPending}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border bg-rose-600 text-white border-rose-600 hover:bg-rose-700 disabled:opacity-50"
                        data-testid="button-mark-fraud"
                      >
                        <ShieldAlert size={12} /> {t("orders.detailDialog.behavior.markFraud")}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-80 p-3" data-testid="popover-reason-fraud">
                      <ReasonForm
                        title={t("orders.detailDialog.behavior.popoverFraud.title")}
                        description={t("orders.detailDialog.behavior.popoverFraud.desc")}
                        placeholder={t("orders.detailDialog.behavior.popoverFraud.placeholder")}
                        confirmLabel={t("orders.detailDialog.behavior.popoverFraud.confirm")}
                        confirmClass="bg-rose-600 hover:bg-rose-700 text-white border-rose-600"
                        value={reasonText}
                        onChange={setReasonText}
                        onCancel={() => setReasonPopover(null)}
                        onConfirm={() => labelMutation.mutate({ label: "confirmed_fraud", reason: reasonText })}
                        pending={labelMutation.isPending}
                        valid={reasonValid}
                      />
                    </PopoverContent>
                  </Popover>

                  {/* Task #327 — samme popover-pattern for "trygg". */}
                  <Popover
                    open={reasonPopover === "confirmed_safe"}
                    onOpenChange={(o) => {
                      if (o) {
                        setReasonPopover("confirmed_safe");
                        setReasonText("");
                      } else if (!labelMutation.isPending) {
                        setReasonPopover(null);
                      }
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        disabled={labelMutation.isPending}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 disabled:opacity-50"
                        data-testid="button-mark-safe"
                      >
                        <ShieldCheck size={12} /> {t("orders.detailDialog.behavior.markSafe")}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-80 p-3" data-testid="popover-reason-safe">
                      <ReasonForm
                        title={t("orders.detailDialog.behavior.popoverSafe.title")}
                        description={t("orders.detailDialog.behavior.popoverSafe.desc")}
                        placeholder={t("orders.detailDialog.behavior.popoverSafe.placeholder")}
                        confirmLabel={t("orders.detailDialog.behavior.popoverSafe.confirm")}
                        confirmClass="bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600"
                        value={reasonText}
                        onChange={setReasonText}
                        onCancel={() => setReasonPopover(null)}
                        onConfirm={() => labelMutation.mutate({ label: "confirmed_safe", reason: reasonText })}
                        pending={labelMutation.isPending}
                        valid={reasonValid}
                      />
                    </PopoverContent>
                  </Popover>

                  {behavioralProfile.manual_label && (
                    <button
                      type="button"
                      disabled={labelMutation.isPending}
                      onClick={() => labelMutation.mutate({ label: "retire" })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border bg-white text-stone-700 border-stone-200 hover:bg-stone-50 disabled:opacity-50"
                      data-testid="button-clear-label"
                    >
                      {t("orders.detailDialog.behavior.clearLabel")}
                    </button>
                  )}
                  {labelMutation.isPending && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-stone-500" data-testid="text-label-saving">
                      <Loader2 size={12} className="animate-spin" /> {t("orders.detailDialog.behavior.saving")}
                    </span>
                  )}
                </div>
              )}
              {/* Task #328 — vis hvem som sist merket ordren + når, slik at
                  saksbehandlere ser at andre allerede har vurdert profilen.
                  Skjules helt når profilen er umarkert (manual_label = null). */}
              {behavioralProfile?.manual_label && (behavioralProfile.labeled_by || behavioralProfile.labeled_at) && (
                <div
                  className="mt-2 text-[11px] text-stone-500"
                  data-testid="text-label-meta"
                >
                  {t("orders.detailDialog.behavior.lastMarked")}
                  {behavioralProfile.labeled_by ? (
                    <>
                      {t("orders.detailDialog.behavior.by")}
                      <span className="font-medium text-stone-700" data-testid="text-label-meta-by">
                        {behavioralProfile.labeled_by}
                      </span>
                    </>
                  ) : null}
                  {behavioralProfile.labeled_at ? (
                    <>
                      {t("orders.detailDialog.behavior.atSep")}
                      <span data-testid="text-label-meta-at">{formatDateTime(behavioralProfile.labeled_at)}</span>
                    </>
                  ) : null}
                </div>
              )}
              {/* Task #343 — vis begrunnelsen analytikeren skrev da ordren ble
                  markert (label_reason). Gir saksbehandleren rask kontekst på
                  *hvorfor* profilen ble vurdert som svindel/trygg. Skjules
                  pent når feltet er tomt. */}
              {behavioralProfile?.manual_label && behavioralProfile.label_reason && (
                <div
                  className="mt-1 text-[11px] italic text-stone-500 whitespace-pre-wrap"
                  data-testid="text-label-reason"
                >
                  «{behavioralProfile.label_reason}»
                </div>
              )}

              {/* Task #344 — disclosure som lister alle tidligere merkinger
                  fra `analyst_labels` (sortert nyeste først). Hjelper
                  saksbehandleren å se om profilen har vippet frem og tilbake
                  mellom svindel/trygg. Skjules helt om historikken er tom. */}
              {behavioralProfile?.labelHistory && behavioralProfile.labelHistory.length > 0 && (
                <div className="mt-2" data-testid="panel-label-history">
                  {/* Task #375 — kompakt visuell tidslinje som viser når
                      profilen vippet mellom svindel/trygg/retire. Kun synlig
                      når historikken har minst to merkinger (én prikk er ikke
                      en tidslinje). Posisjon = (labeled_at - min) / (max - min). */}
                  {(() => {
                    const dated = behavioralProfile.labelHistory.filter(
                      (e): e is LabelHistoryEntry & { labeled_at: string } =>
                        typeof e.labeled_at === "string" && !Number.isNaN(Date.parse(e.labeled_at))
                    );
                    if (dated.length < 2) return null;
                    const times = dated.map((e) => Date.parse(e.labeled_at));
                    const min = Math.min(...times);
                    const max = Math.max(...times);
                    const span = Math.max(max - min, 1);
                    return (
                      <div className="mb-2" data-testid="panel-label-timeline">
                        <div className="flex items-center justify-between text-[10px] text-stone-500 mb-1">
                          <span data-testid="text-timeline-start">{formatDate(new Date(min).toISOString())}</span>
                          <span className="uppercase tracking-wider text-stone-400">
                            {t("orders.detailDialog.behavior.labelTimeline")}
                          </span>
                          <span data-testid="text-timeline-end">{formatDate(new Date(max).toISOString())}</span>
                        </div>
                        <div className="relative h-5 bg-stone-100 border border-stone-200 rounded-full">
                          <div className="absolute top-1/2 left-2 right-2 h-px bg-stone-300 -translate-y-1/2" />
                          {dated.map((entry) => {
                            const ratio = (Date.parse(entry.labeled_at) - min) / span;
                            const tooltip = [
                              formatDateTime(entry.labeled_at),
                              labelChipText(entry.label, t),
                              entry.labeled_by
                                ? `${t("orders.detailDialog.behavior.labelHistoryBy")} ${entry.labeled_by}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" — ");
                            return (
                              <span
                                key={`dot-${entry.id}`}
                                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border ${labelDotClass(entry.label)} hover:scale-150 transition-transform cursor-help`}
                                style={{ left: `calc(8px + (100% - 16px) * ${ratio})` }}
                                title={tooltip}
                                aria-label={tooltip}
                                data-testid={`dot-label-timeline-${entry.id}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => setHistoryOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] text-stone-600 hover:text-stone-900"
                    aria-expanded={historyOpen}
                    data-testid="button-toggle-label-history"
                  >
                    {historyOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <History size={12} />
                    {historyOpen ? t("orders.detailDialog.behavior.labelHistoryHide") : t("orders.detailDialog.behavior.labelHistoryShow")}
                    <span className="text-stone-400">({behavioralProfile.labelHistory.length})</span>
                  </button>
                  {historyOpen && (
                    <ul className="mt-2 space-y-1.5 border-t border-stone-200 pt-2" data-testid="list-label-history">
                      {behavioralProfile.labelHistory.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex flex-wrap items-start gap-2 text-[11px] text-stone-600"
                          data-testid={`row-label-history-${entry.id}`}
                        >
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10px] font-medium ${labelChipClass(entry.label)}`}
                            data-testid={`chip-label-history-${entry.id}`}
                          >
                            {entry.label === "confirmed_fraud" && <ShieldAlert size={10} />}
                            {entry.label === "confirmed_safe" && <ShieldCheck size={10} />}
                            {labelChipText(entry.label, t)}
                          </span>
                          {entry.labeled_at && (
                            <span className="text-stone-500" data-testid={`text-label-history-at-${entry.id}`}>
                              {formatDateTime(entry.labeled_at)}
                            </span>
                          )}
                          {entry.labeled_by && (
                            <span data-testid={`text-label-history-by-${entry.id}`}>
                              {t("orders.detailDialog.behavior.labelHistoryBy")} <span className="font-medium text-stone-700">{entry.labeled_by}</span>
                            </span>
                          )}
                          {entry.reason && (
                            <span
                              className="basis-full text-stone-500 italic pl-0.5"
                              data-testid={`text-label-history-reason-${entry.id}`}
                            >
                              «{entry.reason}»
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {order.signatureMatchIds && order.signatureMatchIds.length > 0 && (
                <div className="mt-3">
                  <div className="text-[11px] uppercase tracking-wider text-stone-500 mb-1.5">
                    {t("orders.detailDialog.behavior.signatureMatches", { count: order.signatureMatchIds.length })}
                  </div>
                  <div className="flex flex-wrap gap-1.5" data-testid="list-signature-matches">
                    {order.signatureMatchIds.map((sigId) => (
                      <Link
                        key={sigId}
                        href={`/admin/fraud/signatures?highlight=${encodeURIComponent(sigId)}`}
                        className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-1 bg-white border border-stone-200 text-stone-700 hover:border-[#D4AF37] hover:text-[#D4AF37]"
                        data-testid={`chip-signature-${sigId}`}
                      >
                        {sigId.slice(0, 12)}…
                      </Link>
                    ))}
                  </div>
                </div>
              )}
              {(!order.signatureMatchIds || order.signatureMatchIds.length === 0) &&
                order.compositeFraudScore !== null &&
                order.compositeFraudScore !== undefined && (
                  <div className="mt-2 text-[12px] text-stone-500" data-testid="text-no-signature-matches">
                    {t("orders.detailDialog.behavior.noSignatures")}
                  </div>
                )}
              {(order.compositeFraudScore === null || order.compositeFraudScore === undefined) &&
                (!order.signatureMatchIds || order.signatureMatchIds.length === 0) &&
                order.visitorId && (
                  <div className="mt-2 text-[12px] text-stone-500" data-testid="text-no-behavior-score">
                    {t("orders.detailDialog.behavior.noScore")}
                  </div>
                )}
            </div>
          ) : null}

          {/* Task #611 — fraktlapp-panel. Viser eksisterende lapp/sporing
              eller "Generer fraktlapp"-knapp når ordren ennå ikke er sendt. */}
          <div className="bg-stone-50 p-4" data-testid="panel-shipping">
            <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
              <Truck size={16} className="text-[#D4AF37]" />
              {t("orders.detailDialog.shipping.title")}
            </h4>
            {shipmentInfo?.shipment && shipmentInfo.shipment.trackingNumber ? (
              <div className="space-y-2 text-sm" data-testid="panel-shipping-existing">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-stone-500 text-xs uppercase tracking-wider">{shipmentInfo.shipment.carrier ?? t("orders.detailDialog.shipping.unknown")}</span>
                  <span className="font-mono text-stone-800" data-testid="text-tracking-number">{shipmentInfo.shipment.trackingNumber}</span>
                  <span className="text-[11px] px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-600">{shipmentInfo.shipment.status}</span>
                  {/* Task #630 — varslingsstatus for fraktlapp-e-posten. */}
                  <EmailNotificationPill
                    notification={shipmentInfo.notification ?? null}
                    testId="pill-shipping-label-notification"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {shipmentInfo.trackingUrl && (
                    <a
                      href={shipmentInfo.trackingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12px] text-[#D4AF37] hover:underline"
                      data-testid="link-tracking"
                    >
                      <ExternalLink size={12} /> {t("orders.detailDialog.shipping.trackOrder")}
                    </a>
                  )}
                  {shipmentInfo.shipment.labelUrl && (
                    <a
                      href={shipmentInfo.shipment.labelUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12px] text-[#D4AF37] hover:underline"
                      data-testid="link-shipping-label"
                    >
                      <Download size={12} /> {t("orders.detailDialog.shipping.downloadLabel")}
                    </a>
                  )}
                  {/* Task #628 — «Send på nytt» når kunden har mistet e-posten. */}
                  <button
                    type="button"
                    onClick={openResendDialog}
                    disabled={resendLabelMutation.isPending}
                    className="inline-flex items-center gap-1.5 text-[12px] text-stone-700 border border-stone-300 px-2 py-1 hover:bg-stone-100 disabled:opacity-50"
                    data-testid="button-resend-shipping-label"
                  >
                    {resendLabelMutation.isPending ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Send size={12} />
                    )}
                    {t("orders.detailDialog.shipping.resend")}
                  </button>
                </div>
                {shipmentInfo.shipment.weightGrams !== null && (
                  <div className="text-[11px] text-stone-500" data-testid="text-shipment-weight">
                    {t("orders.detailDialog.shipping.weight", { grams: shipmentInfo.shipment.weightGrams })}
                    {shipmentInfo.shipment.serviceCode ? ` · ${shipmentInfo.shipment.serviceCode}` : ""}
                  </div>
                )}
                {/* Task #1044 — historikk for re-sendinger av fraktlapp-e-post.
                    Hindrer at flere admin-er sender samme lapp på nytt og lar
                    oss bekrefte overfor kunden at lappen faktisk gikk ut. */}
                {shipmentInfo.resendHistory && shipmentInfo.resendHistory.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-stone-200" data-testid="panel-resend-history">
                    {(() => {
                      const list = shipmentInfo.resendHistory!;
                      const last = list[0];
                      const lastAt = new Date(last.at);
                      const lastAtStr = lastAt.toLocaleString("nb-NO", {
                        day: "2-digit", month: "2-digit", year: "numeric",
                        hour: "2-digit", minute: "2-digit",
                      });
                      return (
                        <>
                          <div className="text-[11px] text-stone-600" data-testid="text-resend-summary">
                            {t("orders.detailDialog.shipping.resendHistory.summary", {
                              count: list.length,
                              admin: last.adminLabel || t("orders.detailDialog.shipping.unknown"),
                              at: lastAtStr,
                              recipient: last.recipient ? t("orders.detailDialog.shipping.resendHistory.to", { email: last.recipient }) : "",
                            })}
                          </div>
                          {list.length > 1 && (
                            <ul className="mt-1 space-y-0.5">
                              {list.slice(1).map((r) => {
                                const at = new Date(r.at).toLocaleString("nb-NO", {
                                  day: "2-digit", month: "2-digit", year: "numeric",
                                  hour: "2-digit", minute: "2-digit",
                                });
                                return (
                                  <li
                                    key={r.id}
                                    className="text-[11px] text-stone-500"
                                    data-testid={`text-resend-entry-${r.id}`}
                                  >
                                    {at} · {r.adminLabel || t("orders.detailDialog.shipping.unknown")}
                                    {r.recipient ? ` → ${r.recipient}` : ""}
                                    {r.dispatchStatus && r.dispatchStatus !== "sent" ? ` (${r.dispatchStatus})` : ""}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
                {/* Task #615 — visuell sporings-tidslinje. */}
                <div className="mt-3 pt-3 border-t border-stone-200">
                  <h5 className="text-xs font-medium text-stone-700 mb-2 uppercase tracking-wider">{t("orders.detailDialog.shipping.trackingLog")}</h5>
                  <TrackingTimeline
                    events={shipmentInfo.events ?? []}
                    testIdPrefix="shipment-tracking-timeline"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2" data-testid="panel-shipping-empty">
                <p className="text-stone-500 text-sm">{t("orders.detailDialog.shipping.noLabelYet")}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => generateLabelMutation.mutate({ carrier: "postnord" })}
                    disabled={generateLabelMutation.isPending}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border bg-[#D4AF37] text-white border-[#D4AF37] hover:brightness-95 disabled:opacity-50"
                    data-testid="button-generate-label-postnord"
                  >
                    {generateLabelMutation.isPending && generateLabelMutation.variables?.carrier === "postnord" ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Download size={12} />
                    )}
                    {t("orders.detailDialog.shipping.generatePostnord")}
                  </button>
                  <button
                    type="button"
                    onClick={() => generateLabelMutation.mutate({ carrier: "bring" })}
                    disabled={generateLabelMutation.isPending}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border bg-white text-stone-700 border-stone-200 hover:bg-stone-50 disabled:opacity-50"
                    data-testid="button-generate-label-bring"
                  >
                    {generateLabelMutation.isPending && generateLabelMutation.variables?.carrier === "bring" ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Truck size={12} />
                    )}
                    {t("orders.detailDialog.shipping.carrierBring")}
                  </button>
                </div>
                {shipmentInfo?.carriers && (
                  <div className="text-[10px] text-stone-400" data-testid="text-carrier-status">
                    {t("orders.detailDialog.shipping.carrierStatusFmt", {
                      postnord: shipmentInfo.carriers.postnord?.configured ? t("orders.detailDialog.shipping.configured") : t("orders.detailDialog.shipping.stub"),
                      bring: shipmentInfo.carriers.bring?.configured ? t("orders.detailDialog.shipping.configured") : t("orders.detailDialog.shipping.stub"),
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="bg-stone-50 p-4" data-testid="panel-customer-journey">
            <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
              <Navigation size={16} className="text-[#D4AF37]" />
              {t("orders.detailDialog.journey.title")}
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
                      <Clock size={12} /> {t("orders.detailDialog.journey.firstSeen", { time: formatDateTime(journey.session.firstSeen) })}
                    </span>
                  </div>
                )}

                {journey.timeToConvert !== null && (
                  <div className="bg-stone-50 border border-stone-200 p-3 text-sm text-stone-800 flex items-center gap-2" data-testid="panel-time-to-convert">
                    <Clock size={16} className="text-[#D4AF37]" />
                    {t("orders.detailDialog.journey.timeToConvert")} <strong>{formatDuration(journey.timeToConvert)}</strong>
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
                              ? "border-[#D4AF37] bg-stone-50"
                              : "border-stone-400 bg-stone-50"
                          }`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-stone-500 whitespace-nowrap">
                              {formatTime(item.timestamp)}
                            </span>
                            {item.type === "funnel" ? (
                              <span className="text-xs font-medium text-[#D4AF37] bg-stone-50 px-1.5 py-0.5 rounded">
                                {item.label}
                              </span>
                            ) : (
                              <span className="text-xs text-stone-600 truncate" title={item.url || undefined}>
                                <Eye size={10} className="inline mr-1 text-stone-400" />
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
                  <p className="text-stone-500 text-sm italic">{t("orders.detailDialog.journey.noJourneyData")}</p>
                )}
              </div>
            ) : (
              <p className="text-stone-500 text-sm italic">{t("orders.detailDialog.journey.loadFailed")}</p>
            )}
          </div>
        </div>
      </DialogContent>
      <Dialog open={resendDialogOpen} onOpenChange={(o) => { if (!resendLabelMutation.isPending) setResendDialogOpen(o); }}>
        <DialogContent className="max-w-md" data-testid="dialog-resend-shipping-label">
          <DialogHeader>
            <DialogTitle>{t("orders.detailDialog.shipping.resendDialog.title")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-stone-600">
              {t("orders.detailDialog.shipping.resendDialog.intro")}
            </p>
            <label className="block text-xs font-medium text-stone-700">
              {t("orders.detailDialog.shipping.resendDialog.recipientLabel")}
              <input
                type="email"
                value={resendRecipient}
                onChange={(e) => { setResendRecipient(e.target.value); if (resendError) setResendError(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") submitResend(); }}
                className="mt-1 w-full border border-stone-300 px-2 py-1.5 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-resend-recipient"
                autoFocus
              />
            </label>
            {resendError && (
              <p className="text-xs text-red-600" data-testid="text-resend-error">{resendError}</p>
            )}
            <div className="text-[11px] text-stone-500">
              {t("orders.detailDialog.shipping.resendDialog.footnote", { email: order.email || t("orders.detailDialog.shipping.resendDialog.footnoteNoEmail") })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setResendDialogOpen(false)}
              disabled={resendLabelMutation.isPending}
              className="px-3 py-1.5 text-sm border border-stone-300 text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              data-testid="button-resend-cancel"
            >
              {t("orders.detailDialog.shipping.resendDialog.cancel")}
            </button>
            <button
              type="button"
              onClick={submitResend}
              disabled={resendLabelMutation.isPending}
              className="px-3 py-1.5 text-sm bg-[#D4AF37] text-white hover:brightness-95 disabled:opacity-50 inline-flex items-center gap-1.5"
              data-testid="button-resend-confirm"
            >
              {resendLabelMutation.isPending && <Loader2 size={12} className="animate-spin" />}
              {t("orders.detailDialog.shipping.resendDialog.send")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
