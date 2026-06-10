// Task #615 — Visuell sporings-tidslinje for Ditt Produkt storefront.
// Kunden ser denne på "Min side" når en ordre har fått carrier-events
// fra PostNord/Bring (poller henter status hver halvtime). Komponenten
// er uavhengig av admin-shellet og bruker Ditt Produkts egne `rt-*`-klasser
// så stylen passer resten av storefront-en.

export interface TrackingTimelineEvent {
  type: string;
  status?: string | null;
  occurredAt: string;
  location?: string | null;
  description?: string | null;
}

interface PhaseMeta {
  label: string;
  symbol: string; // unicode-glyf — ingen lucide-avhengighet i storefront
  className: string;
}

const PHASE_BY_TYPE: Record<string, PhaseMeta> = {
  pickup:           { label: "Innlevert",       symbol: "▣", className: "rt-track-amber" },
  label_issued:     { label: "Fraktlapp laget", symbol: "□", className: "rt-track-grey" },
  in_transit:       { label: "Underveis",       symbol: "→", className: "rt-track-blue" },
  out_for_delivery: { label: "Ut til levering", symbol: "↗", className: "rt-track-indigo" },
  delivered:        { label: "Levert",          symbol: "✓", className: "rt-track-green" },
  returned:         { label: "Returnert",       symbol: "↺", className: "rt-track-purple" },
  failed:           { label: "Mislyktes",       symbol: "!", className: "rt-track-red" },
};

const FALLBACK: PhaseMeta = { label: "Hendelse", symbol: "•", className: "rt-track-grey" };

function phaseFor(type: string): PhaseMeta {
  return PHASE_BY_TYPE[type] ?? FALLBACK;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("no-NO", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

interface Props {
  events: TrackingTimelineEvent[];
  emptyMessage?: string;
  testId?: string;
}

export function TrackingTimeline({
  events,
  emptyMessage = "Ingen sporings-hendelser registrert ennå. Vi henter status fra fraktselskapet hver halvtime.",
  testId = "tracking-timeline",
}: Props) {
  if (!events || events.length === 0) {
    return (
      <div className="rt-tracking-empty" data-testid={`${testId}-empty`}>
        {emptyMessage}
      </div>
    );
  }
  const sorted = [...events].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  return (
    <ol className="rt-tracking-list" data-testid={testId}>
      {sorted.map((ev, idx) => {
        const meta = phaseFor(ev.type);
        return (
          <li className="rt-tracking-item" key={`${ev.type}-${ev.occurredAt}-${idx}`} data-testid={`${testId}-event-${idx}`}>
            <span className={`rt-tracking-dot ${meta.className}`} aria-hidden="true">{meta.symbol}</span>
            <div className="rt-tracking-body">
              <div className="rt-tracking-row">
                <span className={`rt-tracking-label ${meta.className}`}>{meta.label}</span>
                <span className="rt-tracking-time">{formatDateTime(ev.occurredAt)}</span>
                {ev.location && <span className="rt-tracking-loc">@ {ev.location}</span>}
              </div>
              {ev.description && <p className="rt-tracking-desc">{ev.description}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
