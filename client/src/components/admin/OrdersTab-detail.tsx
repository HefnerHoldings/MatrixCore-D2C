import { useQuery } from "@tanstack/react-query";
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
  Fingerprint,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

// Task #301 — adferds-score farger samkjørt med /admin/fraud/profiles.
function compositeScoreClass(score: number): string {
  if (score >= 85) return "text-rose-700 bg-rose-50 border-rose-200";
  if (score >= 60) return "text-amber-700 bg-amber-50 border-amber-200";
  if (score >= 30) return "text-yellow-700 bg-yellow-50 border-yellow-200";
  return "text-emerald-700 bg-emerald-50 border-emerald-200";
}

function compositeScoreLabel(score: number): string {
  if (score >= 85) return "Høy risiko";
  if (score >= 60) return "Til vurdering";
  if (score >= 30) return "Lett mistanke";
  return "Trygg";
}

export function OrderDetailDialog({ order, open, onOpenChange }: { order: Order; open: boolean; onOpenChange: (open: boolean) => void }) {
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
            <div className="bg-stone-50 p-4" data-testid="panel-customer-info">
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
                {customerLink?.customerId && (
                  <div className="pt-2 mt-2 border-t border-stone-200">
                    <Link
                      href={`/admin/salg/kunder/${customerLink.customerId}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 hover:text-[#D4AF37]"
                      data-testid="link-customer-hub"
                    >
                      <ExternalLink size={12} /> Se kundeprofil
                    </Link>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-stone-50 p-4" data-testid="panel-attribution-info">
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

          {(order.compositeFraudScore !== null && order.compositeFraudScore !== undefined) ||
          (order.signatureMatchIds && order.signatureMatchIds.length > 0) ||
          order.visitorId ? (
            <div className="bg-stone-50 p-4" data-testid="panel-behavioral-fraud">
              <h4 className="font-medium text-stone-800 mb-3 text-sm flex items-center gap-2">
                <ShieldAlert size={16} className="text-[#D4AF37]" />
                Adferds-analyse
              </h4>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {order.compositeFraudScore !== null && order.compositeFraudScore !== undefined && (
                  <div
                    className={`inline-flex items-center gap-2 px-3 py-1.5 border text-[12px] font-medium ${compositeScoreClass(order.compositeFraudScore)}`}
                    data-testid="text-composite-fraud-score"
                  >
                    <span className="tabular-nums">{order.compositeFraudScore}</span>
                    <span className="text-[11px] uppercase tracking-wider opacity-80">
                      {compositeScoreLabel(order.compositeFraudScore)}
                    </span>
                  </div>
                )}
                {order.visitorId && (
                  <Link
                    href={`/admin/fraud/profiles?visitor=${encodeURIComponent(order.visitorId)}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 hover:text-[#D4AF37]"
                    data-testid="link-behavioral-profile"
                  >
                    <Fingerprint size={12} /> Åpne adferds-profil
                  </Link>
                )}
              </div>
              {order.signatureMatchIds && order.signatureMatchIds.length > 0 && (
                <div className="mt-3">
                  <div className="text-[11px] uppercase tracking-wider text-stone-500 mb-1.5">
                    Signatur-treff ({order.signatureMatchIds.length})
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
                    Ingen signaturer slo til på denne ordren.
                  </div>
                )}
              {(order.compositeFraudScore === null || order.compositeFraudScore === undefined) &&
                (!order.signatureMatchIds || order.signatureMatchIds.length === 0) &&
                order.visitorId && (
                  <div className="mt-2 text-[12px] text-stone-500" data-testid="text-no-behavior-score">
                    Ingen adferds-score er beregnet for denne ordren ennå.
                  </div>
                )}
            </div>
          ) : null}

          <div className="bg-stone-50 p-4" data-testid="panel-customer-journey">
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
                  <div className="bg-stone-50 border border-stone-200 p-3 text-sm text-stone-800 flex items-center gap-2" data-testid="panel-time-to-convert">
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
