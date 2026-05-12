import React from "react";
import { formatKr } from "@/lib/admin-utils";
import {
  AlertTriangle,
  CheckCircle,
  XCircle,
  Phone,
  Sparkles,
  ArrowRight,
  ShoppingCart,
  User,
  MapPin,
  Globe,
  Printer,
  Brain,
  History,
  Mail,
  Timer,
  Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { type HighRiskOrder, type FraudAssessment, riskLevelConfig, recConfig } from "./FraudTab-types";
import {
  getFraudScoreColor,
  parseFraudFlagBreakdown,
  formatShortDate,
  getTimeBetween,
  getStatusLabel,
} from "./FraudTab-utils";
import { DiffCell, WooCustomerHistoryCard } from "./FraudTab-intelligence";

import { useTranslation } from "react-i18next";
interface OrderExpandedDetailProps {
  order: HighRiskOrder;
  customerOrders: HighRiskOrder[];
  isLoadingHistory: boolean;
  assessment: FraudAssessment | undefined;
  isAssessing: boolean;
  scoreColors: { bar: string; text: string; bg: string };
  flags: string[];
  onReview: (params: { orderId: string; action: "approve" | "reject" }) => void;
  reviewPending: boolean;
  onNavigate?: (tab: string, filter?: { search: string }) => void;
  onRequestAiAssessment: (order: HighRiskOrder) => void;
}

export function OrderExpandedDetail({
  order,
  customerOrders,
  isLoadingHistory,
  assessment,
  isAssessing,
  scoreColors,
  flags,
  onReview,
  reviewPending,
  onNavigate,
  onRequestAiAssessment,
}: OrderExpandedDetailProps) {
  const { t } = useTranslation();
  return (
    <div className="px-5 pb-5 pt-0">
      <div className="flex items-center justify-between mb-3 print:hidden">
        <div className="flex items-center gap-3">
          {!order.fraudReviewed && (
            <>
              <Button
                size="sm" variant="outline"
                className="rounded-none h-8 text-xs px-4 bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100"
                onClick={() => onReview({ orderId: order.id, action: "approve" })}
                disabled={reviewPending}
                data-testid={`button-approve-${order.id}`}
              >
                <CheckCircle size={12} className="mr-1" /> Godkjenn & send til Woo
              </Button>
              <Button
                size="sm" variant="outline"
                className="rounded-none h-8 text-xs px-4 bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100"
                onClick={() => onReview({ orderId: order.id, action: "reject" })}
                disabled={reviewPending}
                data-testid={`button-reject-${order.id}`}
              >
                <XCircle size={12} className="mr-1" /> Avvis ordre
              </Button>
            </>
          )}
          {onNavigate && (
            <>
              <button
                onClick={() => onNavigate("customers", { search: order.phone })}
                className="text-xs text-stone-600 hover:text-stone-800 flex items-center gap-1 transition-colors"
                data-testid={`link-customer-${order.id}`}
              >
                <User size={11} /> Vis kundedetaljer
              </button>
              <button
                onClick={() => onNavigate("orders", { search: `${order.firstName} ${order.lastName}` })}
                className="text-xs text-stone-600 hover:text-stone-800 flex items-center gap-1 transition-colors"
                data-testid={`link-orders-${order.id}`}
              >
                <ShoppingCart size={11} /> Vis alle ordrer
              </button>
              <button
                onClick={() => onNavigate("visitors", { search: order.ipAddress || order.phone })}
                className="text-xs text-stone-600 hover:text-stone-800 flex items-center gap-1 transition-colors"
                data-testid={`link-visitors-${order.id}`}
              >
                <Globe size={11} /> {t("fraudTabDetail.visBesoekerprofil")}
              </button>
            </>
          )}
        </div>
        <button
          onClick={() => window.print()}
          className="text-xs text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors print:hidden"
          data-testid={`button-print-${order.id}`}
        >
          <Printer size={11} /> Skriv ut rapport
        </button>
      </div>

      <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3 mt-2">1. Ordresammendrag</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3">
        <div>
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kontaktinfo</p>
          <div className="mt-1 space-y-1">
            <p className="text-sm text-stone-700 flex items-center gap-1"><User size={11} /> {order.firstName} {order.lastName}</p>
            <p className="text-sm text-stone-700 flex items-center gap-1"><Phone size={11} /> {order.phone}</p>
            {order.email && <p className="text-sm text-stone-700 truncate">{order.email}</p>}
          </div>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Adresse</p>
          <div className="mt-1 space-y-0.5">
            {order.address && <p className="text-sm text-stone-700 flex items-center gap-1"><MapPin size={11} /> {order.address}</p>}
            {order.zipCode && order.city && <p className="text-sm text-stone-700 ml-4">{order.zipCode} {order.city}</p>}
          </div>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Teknisk</p>
          <div className="mt-1 space-y-0.5">
            {order.ipAddress && <p className="text-xs text-stone-500 flex items-center gap-1"><Globe size={10} /> {order.ipAddress}</p>}
            {order.userAgent && <p className="text-xs text-stone-500 truncate max-w-xs" title={order.userAgent}>{order.userAgent.slice(0, 60)}...</p>}
          </div>
        </div>
        <div>
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Ordre</p>
          <div className="mt-1 space-y-0.5">
            <p className="text-sm font-medium text-stone-800">{order.orderValue ? formatKr(order.orderValue) : "—"}</p>
            <p className="text-xs text-stone-500">Status: {order.status || "pending"}</p>
            {order.wooOrderId && <p className="text-xs text-stone-500">WooCommerce #{order.wooOrderId}</p>}
          </div>
        </div>
      </div>

      <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3 mt-4">2. Kundehistorikk</h3>
      <div className="py-3 border-t border-stone-100">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
              <History size={11} /> Kundehistorikk — {isLoadingHistory ? "laster..." : `${customerOrders.length} ordrer fra ${order.phone}`}
            </p>
          </div>
          {isLoadingHistory ? (
            <div className="space-y-2" data-testid={`skeleton-history-${order.id}`}>
              {[1, 2, 3].map(i => (
                <div key={i} className="flex gap-3 animate-pulse">
                  <div className="h-4 bg-stone-200 w-20" />
                  <div className="h-4 bg-stone-200 w-28" />
                  <div className="h-4 bg-stone-200 w-32" />
                  <div className="h-4 bg-stone-200 w-24" />
                  <div className="h-4 bg-stone-200 w-16" />
                  <div className="h-4 bg-stone-200 w-12" />
                  <div className="h-4 bg-stone-200 w-16" />
                  <div className="h-4 bg-stone-200 w-14" />
                </div>
              ))}
            </div>
          ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid={`table-customer-history-${order.id}`}>
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Dato</th>
                  <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Δ Tid</th>
                  <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Navn</th>
                  <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">E-post</th>
                  <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Adresse</th>
                  <th className="text-left py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">IP</th>
                  <th className="text-center py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Score</th>
                  <th className="text-center py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                  <th className="text-right py-2 px-2 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Verdi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {customerOrders.map((co: HighRiskOrder, idx: number) => {
                  const allNames = customerOrders.map((o: HighRiskOrder) => `${o.firstName} ${o.lastName}`);
                  const allEmails = customerOrders.map((o: HighRiskOrder) => o.email);
                  const allAddrs = customerOrders.map((o: HighRiskOrder) => `${o.address || ""} ${o.zipCode || ""} ${o.city || ""}`);
                  const allIps = customerOrders.map((o: HighRiskOrder) => o.ipAddress);
                  const coScore = getFraudScoreColor(co.fraudScore || 0);
                  const coStatus = getStatusLabel(co.status);
                  const isCurrent = co.id === order.id;
                  const prevOrder = idx > 0 ? customerOrders[idx - 1] : null;
                  const timeDiff = prevOrder ? getTimeBetween(prevOrder.createdAt, co.createdAt) : null;
                  return (
                    <tr key={co.id} className={isCurrent ? "bg-stone-50/50" : "hover:bg-stone-50"} data-testid={`row-history-${co.id}`}>
                      <td className="py-2 px-2 text-stone-600">{formatShortDate(co.createdAt)}</td>
                      <td className="py-2 px-2">
                        {timeDiff ? (
                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold ${timeDiff.isShort ? "bg-stone-50 text-stone-600 border border-stone-200" : "text-stone-500"}`} data-testid={`time-diff-${co.id}`}>
                            <Timer size={9} /> {timeDiff.label}
                          </span>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <DiffCell value={`${co.firstName} ${co.lastName}`} allValues={allNames} />
                      </td>
                      <td className="py-2 px-2">
                        <DiffCell value={co.email} allValues={allEmails} />
                      </td>
                      <td className="py-2 px-2">
                        <DiffCell value={`${co.address || "—"}, ${co.zipCode || ""} ${co.city || ""}`} allValues={allAddrs} />
                      </td>
                      <td className="py-2 px-2">
                        <DiffCell value={co.ipAddress} allValues={allIps} type="ip" />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span className={`font-bold tabular-nums ${coScore.text}`}>{co.fraudScore || 0}</span>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span className={`px-1.5 py-0.5 text-[10px] font-semibold ${coStatus.bg} ${coStatus.color}`}>{coStatus.label}</span>
                      </td>
                      <td className="py-2 px-2 text-right font-medium text-stone-800">{co.orderValue ? formatKr(co.orderValue) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(() => {
            const allNames = customerOrders.map((o: HighRiskOrder) => `${o.firstName} ${o.lastName}`);
            const allEmails = customerOrders.map((o: HighRiskOrder) => o.email).filter(Boolean);
            const allAddrs = customerOrders.map((o: HighRiskOrder) => `${o.address || ""} ${o.zipCode || ""} ${o.city || ""}`);
            const allIps = customerOrders.map((o: HighRiskOrder) => o.ipAddress).filter(Boolean);
            const nameMismatch = new Set(allNames.map((n) => (n || "").toLowerCase())).size > 1;
            const emailMismatch = new Set(allEmails).size > 1;
            const addrMismatch = new Set(allAddrs).size > 1;
            const ipMismatch = new Set(allIps).size > 1;
            const sortedOrders = [...customerOrders].sort((a: HighRiskOrder, b: HighRiskOrder) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
            const hasShortInterval = sortedOrders.some((o: HighRiskOrder, i: number) => {
              if (i === 0) return false;
              return getTimeBetween(sortedOrders[i - 1].createdAt, o.createdAt).isShort;
            });
            if (!nameMismatch && !emailMismatch && !addrMismatch && !ipMismatch && !hasShortInterval) return null;
            return (
              <div className="mt-2 flex flex-wrap gap-2">
                {nameMismatch && (
                  <span className="text-[10px] font-semibold px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200 flex items-center gap-1">
                    <AlertTriangle size={10} /> Ulike navn brukt
                  </span>
                )}
                {emailMismatch && (
                  <span className="text-[10px] font-semibold px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200 flex items-center gap-1" data-testid="badge-email-mismatch">
                    <Mail size={10} /> Ulike e-poster
                  </span>
                )}
                {addrMismatch && (
                  <span className="text-[10px] font-semibold px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200 flex items-center gap-1">
                    <MapPin size={10} /> Ulike adresser
                  </span>
                )}
                {ipMismatch && (
                  <span className="text-[10px] font-semibold px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200 flex items-center gap-1">
                    <Globe size={10} /> Ulike IP-adresser
                  </span>
                )}
                {hasShortInterval && (
                  <span className="text-[10px] font-semibold px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200 flex items-center gap-1" data-testid="badge-short-interval">
                    <Timer size={10} /> Kort tid mellom ordrer (&lt;48t)
                  </span>
                )}
              </div>
            );
          })()}
          </>
          )}
        </div>

      <WooCustomerHistoryCard phone={order.phone} orderId={order.id} />

      {flags.length > 0 && (
        <div className="py-3 border-t border-stone-100">
          <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3">3. Svindelflagg</h3>
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Svindelflagg – poengfordeling ({flags.length} regler)</p>
          <div className="space-y-1.5">
            {parseFraudFlagBreakdown(order.fraudFlags).map((item, i) => {
              const r = item.rule.toLowerCase();
              const isIp = r.includes('ip') || r.includes('vpn') || r.includes('proxy');
              const isAddr = r.includes('adresse') || r.includes('address');
              const isWoo = r.includes('royaltan') || r.includes('kundehistorikk') || r.includes('abonnementssvindel') || r.includes('kanselleringsrate') || r.includes('refund');
              const isIdentity = r.includes('alias') || r.includes('e-post') || r.includes('telefon');

              const cat = isIp ? { icon: <Globe size={10} className="shrink-0" />, bg: "bg-stone-50", text: "text-stone-700", border: "border-stone-100" }
                : isAddr ? { icon: <MapPin size={10} className="shrink-0" />, bg: "bg-stone-50", text: "text-stone-600", border: "border-stone-100" }
                : isWoo ? { icon: <Database size={10} className="shrink-0" />, bg: "bg-stone-50", text: "text-stone-700", border: "border-stone-100" }
                : isIdentity ? { icon: <User size={10} className="shrink-0" />, bg: "bg-stone-50", text: "text-stone-600", border: "border-stone-100" }
                : { icon: null, bg: "bg-stone-50", text: "text-stone-600", border: "border-stone-100" };

              return (
                <div key={i} className="flex items-center gap-2" data-testid={`tag-flag-${order.id}-${i}`}>
                  <span className={`px-2 py-1 ${cat.bg} ${cat.text} text-xs border ${cat.border} flex-1 flex items-center gap-1.5`}>
                    {cat.icon} {item.rule}
                  </span>
                  {item.points !== null && (
                    <span className={`text-xs font-bold ${cat.text} tabular-nums shrink-0 w-10 text-right`}>+{item.points}p</span>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-2 pt-2 border-t border-stone-100 flex items-center justify-between">
            <span className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold">Total svindelscore</span>
            <span className={`text-sm font-bold ${scoreColors.text}`}>{order.fraudScore}p</span>
          </div>
        </div>
      )}

      <h3 className="hidden print:block text-sm font-bold text-stone-800 border-b border-stone-300 pb-1 mb-3 mt-4">4. AI Risikovurdering</h3>
      <div className="py-3 border-t border-stone-100">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <Brain size={11} /> AI Risikovurdering
          </p>
          {!assessment && (
            <Button
              size="sm" variant="outline"
              className="rounded-none h-7 text-xs px-3 border-stone-200 print:hidden"
              onClick={() => onRequestAiAssessment(order)}
              disabled={isAssessing || isLoadingHistory}
              data-testid={`button-ai-assess-${order.id}`}
            >
              <Sparkles size={11} className="mr-1" />
              {isAssessing ? "Analyserer..." : isLoadingHistory ? "Laster historikk..." : "Hent AI-vurdering"}
            </Button>
          )}
        </div>
        {assessment ? (
          <div className={`border p-4 ${(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).border} ${(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).bg}`} data-testid={`panel-ai-assessment-${order.id}`}>
            <div className="flex items-center justify-between mb-3">
              <span className={`text-sm font-bold ${(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).color}`}>
                {(riskLevelConfig[assessment.riskLevel] || riskLevelConfig.medium).label}
              </span>
              <span className={`text-xs font-semibold px-2 py-0.5 ${(recConfig[assessment.recommendation] || recConfig["undersøk nærmere"]).bg} ${(recConfig[assessment.recommendation] || recConfig["undersøk nærmere"]).color}`}>
                {(recConfig[assessment.recommendation] || recConfig["undersøk nærmere"]).label}
              </span>
            </div>
            <p className="text-sm text-stone-700 mb-3">{assessment.summary}</p>
            {assessment.concerns.length > 0 && (
              <div className="mb-3">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1">Bekymringer</p>
                <ul className="space-y-1">
                  {assessment.concerns.map((c, i) => (
                    <li key={i} className="text-xs text-stone-600 flex items-start gap-1.5">
                      <AlertTriangle size={10} className="text-stone-400 mt-0.5 shrink-0" /> {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="pt-2 border-t border-stone-200/50">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-1">Begrunnelse</p>
              <p className="text-xs text-stone-600 leading-relaxed">{assessment.reasoning}</p>
            </div>
          </div>
        ) : !isAssessing ? (
          <p className="text-xs text-stone-400 italic">Klikk «Hent AI-vurdering» for en detaljert analyse av denne ordren</p>
        ) : (
          <div className="flex items-center gap-2 py-4">
            <div className="w-4 h-4 border-2 border-stone-300 border-t-stone-600 rounded-full animate-spin" />
            <span className="text-xs text-stone-500">Analyserer ordren med AI...</span>
          </div>
        )}
      </div>

      <div className="py-3 border-t border-stone-100 print:hidden">
        <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Hva skjer ved godkjenning/avvisning</p>
        <div className="grid grid-cols-2 gap-4">
          <div className="border border-stone-200 bg-stone-50/50 p-3">
            <p className="text-xs font-semibold text-stone-800 flex items-center gap-1 mb-1.5"><CheckCircle size={12} /> Ved godkjenning</p>
            <ul className="space-y-1 text-xs text-stone-600">
              <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-[#D4AF37] shrink-0" /> Ordre sendes til WooCommerce</li>
              <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-[#D4AF37] shrink-0" /> Ventende FB-konvertering opprettes</li>
              <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-[#D4AF37] shrink-0" /> {"FB Purchase fires når WooCommerce godkjenner"}</li>
            </ul>
          </div>
          <div className="border border-stone-200 bg-stone-50/50 p-3">
            <p className="text-xs font-semibold text-stone-700 flex items-center gap-1 mb-1.5"><XCircle size={12} /> Ved avvisning</p>
            <ul className="space-y-1 text-xs text-stone-600">
              <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-stone-500 shrink-0" /> Ordre kanselleres</li>
              <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-stone-500 shrink-0" /> Svindelprofil opprettes</li>
              <li className="flex items-center gap-1.5"><ArrowRight size={10} className="text-stone-500 shrink-0" /> Ingen FB/WooCommerce-aktivitet</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
