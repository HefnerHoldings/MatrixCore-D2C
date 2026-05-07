// Task #615 — Visuell tracking-tidslinje. Brukes både i admin
// ordredialog (utgående shipments) og i Returbehandling (inngående
// retur-pakker). Tar en flat liste av carrier-events fra
// `shipment_tracking_events` og renderer en tidslinje med ikoner per
// hendelses-type.
//
// Designvalg: Vi mapper alle PostNord/Bring-event-typer ned til 6
// "fase"-buckets så ikoner og farge blir konsekvente uavhengig av
// fraktselskap. Vi viser også raw `description` så admin/kunde kan se
// fraktselskapets egen formulering.

import { useTranslation } from "react-i18next";
import { Package, Truck, MapPin, CheckCircle2, AlertTriangle, RefreshCcw, Clock } from "lucide-react";

export interface TrackingTimelineEvent {
  type: string;
  status?: string | null;
  occurredAt: string | Date;
  location?: string | null;
  description?: string | null;
}

interface PhaseMeta {
  labelKey: string;
  labelFallback: string;
  Icon: typeof Package;
  className: string;
}

const PHASE_BY_TYPE: Record<string, PhaseMeta> = {
  pickup:           { labelKey: "shared.trackingTimeline.phase.pickup",          labelFallback: "Innlevert",       Icon: Package,       className: "text-amber-700 bg-amber-50 border-amber-200" },
  label_issued:     { labelKey: "shared.trackingTimeline.phase.labelIssued",     labelFallback: "Fraktlapp laget", Icon: Package,       className: "text-slate-700 bg-slate-50 border-slate-200" },
  in_transit:       { labelKey: "shared.trackingTimeline.phase.inTransit",       labelFallback: "Underveis",       Icon: Truck,         className: "text-blue-700 bg-blue-50 border-blue-200" },
  out_for_delivery: { labelKey: "shared.trackingTimeline.phase.outForDelivery",  labelFallback: "Ut til levering", Icon: Truck,         className: "text-indigo-700 bg-indigo-50 border-indigo-200" },
  delivered:        { labelKey: "shared.trackingTimeline.phase.delivered",       labelFallback: "Levert",          Icon: CheckCircle2,  className: "text-emerald-700 bg-emerald-50 border-emerald-200" },
  returned:         { labelKey: "shared.trackingTimeline.phase.returned",        labelFallback: "Returnert",       Icon: RefreshCcw,    className: "text-purple-700 bg-purple-50 border-purple-200" },
  failed:           { labelKey: "shared.trackingTimeline.phase.failed",          labelFallback: "Mislyktes",       Icon: AlertTriangle, className: "text-rose-700 bg-rose-50 border-rose-200" },
};

const FALLBACK_META: PhaseMeta = { labelKey: "shared.trackingTimeline.phase.fallback", labelFallback: "Hendelse", Icon: MapPin, className: "text-slate-700 bg-slate-50 border-slate-200" };

function formatDateTime(d: string | Date): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("no-NO", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

interface TrackingTimelineProps {
  events: TrackingTimelineEvent[];
  emptyMessage?: string;
  testIdPrefix?: string;
}

export function TrackingTimeline({
  events,
  emptyMessage,
  testIdPrefix = "tracking-timeline",
}: TrackingTimelineProps) {
  const { t } = useTranslation();
  const resolvedEmptyMessage = emptyMessage ?? t("shared.trackingTimeline.emptyMessage", "Ingen sporings\\u00adhendelser ennå. Vi henter status fra fraktselskapet hver halvtime.");

  if (!events || events.length === 0) {
    return (
      <div
        className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
        data-testid={`${testIdPrefix}-empty`}
      >
        <Clock size={14} className="shrink-0" />
        <span>{resolvedEmptyMessage}</span>
      </div>
    );
  }

  const sorted = [...events].sort((a, b) => {
    const ta = new Date(a.occurredAt).getTime();
    const tb = new Date(b.occurredAt).getTime();
    return tb - ta;
  });

  return (
    <ol className="relative ml-3 border-l border-slate-200" data-testid={testIdPrefix}>
      {sorted.map((ev, idx) => {
        const meta = PHASE_BY_TYPE[ev.type] ?? FALLBACK_META;
        const Icon = meta.Icon;
        return (
          <li
            key={`${ev.type}-${ev.occurredAt}-${idx}`}
            className="mb-4 ml-4 last:mb-0"
            data-testid={`${testIdPrefix}-event-${idx}`}
          >
            <span
              className={`absolute -left-[9px] flex h-4 w-4 items-center justify-center rounded-full border ${meta.className}`}
              aria-hidden="true"
            >
              <Icon size={10} />
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${meta.className}`}
                data-testid={`${testIdPrefix}-event-${idx}-label`}
              >
                {t(meta.labelKey, meta.labelFallback)}
              </span>
              <span className="text-xs text-slate-500" data-testid={`${testIdPrefix}-event-${idx}-time`}>
                {formatDateTime(ev.occurredAt)}
              </span>
              {ev.location && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500" data-testid={`${testIdPrefix}-event-${idx}-location`}>
                  <MapPin size={10} /> {ev.location}
                </span>
              )}
            </div>
            {ev.description && (
              <p className="mt-1 text-sm text-slate-700" data-testid={`${testIdPrefix}-event-${idx}-desc`}>
                {ev.description}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
