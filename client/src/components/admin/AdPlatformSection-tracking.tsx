import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  CheckCircle,
  AlertCircle,
  Activity,
  Monitor,
  Server,
} from "lucide-react";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import type { TrackingEvent, TrackingHealthData } from "./AdPlatformSection-types";

function StatusDot({ status }: { status: TrackingEvent["status"] }) {
  const colors = {
    active: "bg-[#D4AF37]",
    idle: "bg-stone-400",
    inactive: "bg-stone-600",
    configured: "bg-stone-600",
  };
  return (
    <span className={`inline-block w-2 h-2 rounded-full ${colors[status]}`} />
  );
}

function statusLabel(status: TrackingEvent["status"]) {
  switch (status) {
    case "active": return "Aktiv";
    case "idle": return "Inaktiv 24t";
    case "inactive": return "Ikke fyrt";
    case "configured": return "Klient";
  }
}

function formatEventTime(ts: string | null) {
  if (!ts) return "—";
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    return format(d, "dd.MM HH:mm", { locale: nb });
  } catch {
    return "—";
  }
}

const eventTooltips: Record<string, Record<string, string>> = {
  facebook: {
    "PageView": "Fyres ved hvert sidebesøk. Grunnleggende for retargeting og publikumsbygging i Meta",
    "ViewContent": "Fyres når bruker ser produktinnhold. Brukes til å bygge interessebaserte publikum",
    "InitiateCheckout": "Fyres når bestillingsskjema vises. Signal for kjøpsintensjon",
    "AddPaymentInfo": "Fyres når betalingsinfo sendes. Sterkt kjøpsintensjon-signal",
    "Purchase": "Konverteringsevent. Fyres etter bekreftet ordre fra WooCommerce",
    "Lead": "Fyres ved nyhetsbrev-registrering. Brukes for lead-optimering",
    "Subscribe": "Abonnement-event. Fyres ved abonnementsbekreftelse",
  },
  google: {
    "conversion (Purchase)": "Server-side konvertering via Enhanced Conversions. Sendes med brukerdata etter WooCommerce-bekreftelse",
    "view_item": "Fyres på produktsider (/, /teknologi, /virkestoffer) — ikke på /bestill. Gir Google informasjon om produktinteresse",
    "begin_checkout": "Fyres når bestillingsskjemaet vises. Viktig funnel-signal for Google Ads Smart Bidding",
    "add_payment_info": "Fyres når bruker sender betalingsinfo. Sterkt kjøpssignal for budoptimering",
    "generate_lead": "Fyres ved nyhetsbrev-påmelding. Brukes for lead-baserte kampanjer",
    "scroll (>25%)": "Engagement-signal. Fyres når bruker scroller mer enn 25% av siden",
    "cta_click": "Fyres når bruker klikker en CTA-knapp. Engagement-signal for annonsekvalitet",
    "page_view (GA4)": "Standard GA4 sidevisning med page_type parameter for segmentering",
  },
};

function EventTable({ events, platform }: { events: TrackingEvent[]; platform: "facebook" | "google" }) {
  const tooltips = eventTooltips[platform] || {};
  return (
    <div className="border border-stone-200 bg-white overflow-hidden" data-testid={`tracking-table-${platform}`}>
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-stone-50 border-b border-stone-200">
            <th className="text-left px-3 py-2 font-semibold text-stone-600 cursor-help" title="Navnet på tracking-eventet som sendes til plattformen">Event</th>
            <th className="text-center px-2 py-2 font-semibold text-stone-600 w-14 cursor-help" title="Grønn = fyrt siste 24 timer. Gul = fyrt siste 7 dager men ikke siste 24t. Rød = aldri fyrt. Blå = klient-side event (logges ikke server-side)">Status</th>
            <th className="text-right px-2 py-2 font-semibold text-stone-600 w-12 cursor-help" title="Antall vellykkede events sendt de siste 24 timene">24t</th>
            <th className="text-right px-2 py-2 font-semibold text-stone-600 w-12 cursor-help" title="Antall vellykkede events sendt de siste 7 dagene">7d</th>
            <th className="text-right px-2 py-2 font-semibold text-stone-600 w-12 cursor-help" title="Antall feilede eller blokkerte events siste 24 timer (inkl. svindelblokkering)">Feil</th>
            <th className="text-right px-3 py-2 font-semibold text-stone-600 w-24 cursor-help" title="Tidspunkt for sist vellykkede sending av dette eventet">Sist</th>
          </tr>
        </thead>
        <tbody>
          {events.map((ev, i) => (
            <tr
              key={ev.event}
              className={`border-b border-stone-100 ${i % 2 === 1 ? "bg-stone-50/50" : ""}`}
              data-testid={`tracking-row-${platform}-${ev.event.replace(/[\s()]/g, "-").toLowerCase()}`}
            >
              <td className="px-3 py-2 cursor-help" title={tooltips[ev.event] || ev.description || ""}>
                <div className="flex items-center gap-1.5">
                  {ev.type === "server" ? (
                    <Server className="w-3 h-3 text-stone-400 flex-shrink-0" aria-label="Server-side" />
                  ) : (
                    <Monitor className="w-3 h-3 text-stone-400 flex-shrink-0" aria-label="Klient-side" />
                  )}
                  <span className="font-medium text-stone-900">{ev.event}</span>
                </div>
                {ev.description && (
                  <p className="text-[10px] text-stone-400 mt-0.5 ml-4.5">{ev.description}</p>
                )}
              </td>
              <td className="text-center px-2 py-2">
                <div className="flex items-center justify-center gap-1" title={`${statusLabel(ev.status)}: ${ev.status === "active" ? "Fyrt minst én gang siste 24 timer" : ev.status === "idle" ? "Fyrt siste 7 dager, men ikke siste 24 timer" : ev.status === "inactive" ? "Aldri fyrt eller kun feilet" : "Klient-side event — logges ikke server-side"}`}>
                  <StatusDot status={ev.status} />
                  <span className="text-[10px] text-stone-500 hidden md:inline">{statusLabel(ev.status)}</span>
                </div>
              </td>
              <td className="text-right px-2 py-2 font-mono text-stone-700" title={ev.last24h !== null ? `${ev.last24h} vellykkede events siste 24 timer` : "Klient-side event — telles ikke server-side"}>
                {ev.last24h !== null ? ev.last24h : "—"}
              </td>
              <td className="text-right px-2 py-2 font-mono text-stone-700" title={ev.last7d !== null ? `${ev.last7d} vellykkede events siste 7 dager` : "Klient-side event — telles ikke server-side"}>
                {ev.last7d !== null ? ev.last7d : "—"}
              </td>
              <td className="text-right px-2 py-2" title={`${ev.errors24h} feil/blokkerte events siste 24 timer`}>
                <span className={`font-mono ${ev.errors24h > 0 ? "text-stone-500 font-semibold" : "text-stone-400"}`}>
                  {ev.errors24h}
                </span>
              </td>
              <td className="text-right px-3 py-2 text-stone-500">
                {ev.status === "configured" ? (
                  <span className="text-[10px] bg-stone-50 text-stone-700 px-1.5 py-0.5 border border-stone-200" title="Fyres fra brukerens nettleser — ingen server-side logging tilgjengelig">Klient-side</span>
                ) : (
                  <span title={ev.lastFired ? `Sist vellykket: ${ev.lastFired}` : "Ingen vellykkede events registrert"}>{formatEventTime(ev.lastFired)}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const healthScoreTooltips: Record<string, string> = {
  "Meta Helse": "Prosentandel vellykkede Facebook CAPI-events av totalt sendte (ekskl. feil). 100% = ingen feil siste 7 dager",
  "Google Helse": "Prosentandel godkjente konverteringer vs. svindelblokkerte. 100% = ingen konverteringer blokkert siste 7 dager",
};

function HealthScore({ score, label }: { score: number; label: string }) {
  const color = score >= 90 ? "text-stone-700" : score >= 70 ? "text-stone-600" : "text-stone-500";
  const bg = score >= 90 ? "bg-stone-50 border-stone-200" : score >= 70 ? "bg-stone-50 border-stone-200" : "bg-stone-100 border-stone-300";
  return (
    <div className={`border px-3 py-2 cursor-help ${bg}`} data-testid={`health-score-${label.toLowerCase().replace(/\s/g, "-")}`} title={healthScoreTooltips[label] || ""}>
      <p className="text-[10px] uppercase tracking-wider text-stone-500">{label}</p>
      <p className={`text-lg font-bold ${color}`}>{score}%</p>
    </div>
  );
}

export function TrackingHealthSection() {
  const { data, isLoading } = useQuery<TrackingHealthData>({
    queryKey: ["/api/marketing/tracking-health"],
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  if (!data) return null;

  const config = data.config;
  const summary = data.summary;

  return (
    <div className="space-y-4" data-testid="tracking-health-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#D4AF37]" />
          Tracking Health
        </h3>
        <div className="flex items-center gap-3 text-[10px] text-stone-500">
          <span className="flex items-center gap-1 cursor-help" title="Eventet har fyrt minst én gang de siste 24 timene"><span className="w-2 h-2 rounded-full bg-[#D4AF37] inline-block" /> Aktiv (24t)</span>
          <span className="flex items-center gap-1 cursor-help" title="Eventet har fyrt siste 7 dager, men ikke siste 24 timer"><span className="w-2 h-2 rounded-full bg-stone-400 inline-block" /> Inaktiv 24t</span>
          <span className="flex items-center gap-1 cursor-help" title="Eventet har aldri fyrt, eller har kun feilet"><span className="w-2 h-2 rounded-full bg-stone-500 inline-block" /> Ikke fyrt</span>
          <span className="flex items-center gap-1 cursor-help" title="Eventet fyres fra brukerens nettleser via JavaScript — logges ikke server-side"><span className="w-2 h-2 rounded-full bg-stone-600 inline-block" /> Klient-side</span>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-3 cursor-help" title="Google Analytics 4 måle-ID. Brukes for GA4 page_view, scroll og engagement-events fra nettleseren">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google Tag</p>
          <div className="flex items-center gap-1 mt-1">
            {config.googleTagId ? <CheckCircle className="w-3 h-3 text-[#D4AF37]" /> : <AlertCircle className="w-3 h-3 text-stone-400" />}
            <span className="text-xs font-medium text-stone-900">{config.googleTagId || "Ikke satt"}</span>
          </div>
        </div>
        <div className="bg-white p-3 cursor-help" title="Google Ads konto-ID. Brukes for Enhanced Conversions og konverteringssporing med server-side brukerdata">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google Ads</p>
          <div className="flex items-center gap-1 mt-1">
            {config.googleAdsConnected ? <CheckCircle className="w-3 h-3 text-[#D4AF37]" /> : <AlertCircle className="w-3 h-3 text-stone-400" />}
            <span className="text-xs font-medium text-stone-900">{config.googleAdsId || "Ikke konfigurert"}</span>
          </div>
        </div>
        <div className="bg-white p-3 cursor-help" title="Facebook Pixel ID. Brukes for server-side Conversions API (CAPI) events som PageView, Purchase, Lead m.fl.">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">FB Pixel</p>
          <div className="flex items-center gap-1 mt-1">
            {config.fbPixelId ? <CheckCircle className="w-3 h-3 text-[#D4AF37]" /> : <AlertCircle className="w-3 h-3 text-stone-400" />}
            <span className="text-xs font-medium text-stone-900">{config.fbPixelId || "Ikke satt"}</span>
          </div>
        </div>
        <div className="bg-white p-3 cursor-help" title="Server-side Enhanced Conversions sender hashed brukerdata (e-post, telefon, navn) direkte til Google for bedre matching av konverteringer">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Enhanced Conv.</p>
          <div className="flex items-center gap-1 mt-1">
            <CheckCircle className="w-3 h-3 text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-900">Aktiv (server)</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-stone-700 inline-block" />
              Meta / Facebook CAPI
            </h4>
            <span className="text-[10px] text-stone-400">{summary.fbTotalSent7d} events (7d)</span>
          </div>
          <EventTable events={data.facebook} platform="facebook" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-stone-600 inline-block" />
              Google Ads / GA4
            </h4>
            <span className="text-[10px] text-stone-400">{summary.gTotalFired7d} konverteringer (7d)</span>
          </div>
          <EventTable events={data.google} platform="google" />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <HealthScore score={summary.fbHealthScore} label="Meta Helse" />
        <HealthScore score={summary.gHealthScore} label="Google Helse" />
        <div className="border border-stone-200 bg-white px-3 py-2 cursor-help" title="Totalt antall vellykkede Facebook CAPI-events de siste 7 dagene (alle event-typer sammenlagt)">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">FB sendt 7d</p>
          <p className="text-lg font-bold text-stone-900">{summary.fbTotalSent7d}</p>
        </div>
        <div className="border border-stone-200 bg-white px-3 py-2 cursor-help" title="Totalt antall godkjente Google-konverteringer (Purchase) de siste 7 dagene — ekskluderer svindelblokkerte">
          <p className="text-[10px] uppercase tracking-wider text-stone-500">Google fyrt 7d</p>
          <p className="text-lg font-bold text-stone-900">{summary.gTotalFired7d}</p>
        </div>
      </div>

      <div className="p-3 bg-stone-50 border border-stone-200">
        <p className="text-xs text-stone-600">
          <strong>Server-side events</strong> (ikon: <Server className="w-3 h-3 inline text-stone-500" />) sendes via CAPI og Enhanced Conversions med brukerdata. 
          <strong> Klient-side events</strong> (ikon: <Monitor className="w-3 h-3 inline text-stone-500" />) fyres fra brukerens nettleser via gtag.js — disse logges ikke server-side og vises som "Konfigurert".
          Konverteringer blokkert av svindelfilter telles som feil.
        </p>
      </div>
    </div>
  );
}
