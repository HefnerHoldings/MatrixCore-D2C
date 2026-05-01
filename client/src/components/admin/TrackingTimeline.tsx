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

import { Package, Truck, MapPin, CheckCircle2, AlertTriangle, RefreshCcw, Clock } from "lucide-react";

export interface TrackingTimelineEvent {
  type: string;
  status?: string | null;
  occurredAt: string | Date;
  location?: string | null;
  description?: string | null;
}

interface PhaseMeta {
  label: string;
  Icon: typeof Package;
  className: string; // tailwind for badge/dot
}

const PHASE_BY_TYPE: Record<string, PhaseMeta> = {
  pickup:           { label: "Innlevert",       Icon: Package,       className: "text-amber-700 bg-amber-50 border-amber-200" },
  label_issued:     { label: "Fraktlapp laget", Icon: Package,       className: "text-slate-700 bg-slate-50 border-slate-200" },
  in_transit:       { label: "Underveis",       Icon: Truck,         className: "text-blue-700 bg-blue-50 border-blue-200" },
  out_for_delivery: { label: "Ut til levering", Icon: Truck,         className: "text-indigo-700 bg-indigo-50 border-indigo-200" },
  delivered:        { label: "Levert",          Icon: CheckCircle2,  className: "text-emerald-700 bg-emerald-50 border-emerald-200" },
  returned:         { label: "Returnert",       Icon: RefreshCcw,    className: "text-purple-700 bg-purple-50 border-purple-200" },
  failed:           { label: "Mislyktes",       Icon: AlertTriangle, className: "text-rose-700 bg-rose-50 border-rose-200" },
};

const FALLBACK: PhaseMeta = { label: "Hendelse", Icon: MapPin, className: "text-slate-700 bg-slate-50 border-slate-200" };

function phaseFor(type: string): PhaseMeta {
  return PHASE_BY_TYPE[type] ?? FALLBACK;
}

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
  emptyMessage = "Ingen sporings­hendelser ennå. Vi henter status fra fraktselskapet hver halvtime.",
  testIdPrefix = "tracking-timeline",
}: TrackingTimelineProps) {
  if (!events || events.length === 0) {
    return (
      <div
        className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
        data-testid={`${testIdPrefix}-empty`}
      >
        <Clock size={14} className="shrink-0" />
        <span>{emptyMessage}</span>
      </div>
    );
  }

  // Sortér nyeste øverst for visning.
  const sorted = [...events].sort((a, b) => {
    const ta = new Date(a.occurredAt).getTime();
    const tb = new Date(b.occurredAt).getTime();
    return tb - ta;
  });

  return (
    <ol className="relative ml-3 border-l border-slate-200" data-testid={testIdPrefix}>
      {sorted.map((ev, idx) => {
        const meta = phaseFor(ev.type);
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
                {meta.label}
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
