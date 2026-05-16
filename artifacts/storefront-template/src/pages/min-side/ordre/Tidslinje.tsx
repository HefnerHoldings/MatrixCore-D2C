import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { portalFetch } from "@/lib/portalFetch";
import { RecommendationBlock } from "@/components/RecommendationBlock";

type EventType =
  | "label_issued"
  | "pickup"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "returned"
  | "failed"
  | "event";

interface TrackingEvent {
  id: string;
  shipmentId: string;
  carrier: string | null;
  type: EventType | string;
  status: string | null;
  occurredAt: string;
  location: string | null;
  description: string | null;
}

interface TrackingResponse {
  orderId: string;
  orderedAt: string;
  shipments: Array<{ id: string; carrier: string | null; trackingNumber: string | null }>;
  events: TrackingEvent[];
}

type StepKey = "ordered" | "packed" | "shipped" | "out_for_delivery" | "delivered";

const STEPS: { key: StepKey; label: string; icon: string }[] = [
  { key: "ordered", label: "Bestilt", icon: "🛒" },
  { key: "packed", label: "Pakket", icon: "📦" },
  { key: "shipped", label: "Sendt", icon: "🚚" },
  { key: "out_for_delivery", label: "Ute for levering", icon: "🛵" },
  { key: "delivered", label: "Levert", icon: "✅" },
];

const EVENT_ICON: Record<string, string> = {
  label_issued: "🏷️",
  pickup: "📦",
  in_transit: "🚚",
  out_for_delivery: "🛵",
  delivered: "✅",
  returned: "↩️",
  failed: "⚠️",
  event: "•",
};

const EVENT_LABEL: Record<string, string> = {
  label_issued: "Etikett opprettet",
  pickup: "Pakket og plukket",
  in_transit: "Underveis",
  out_for_delivery: "Ute for levering",
  delivered: "Levert",
  returned: "Returnert",
  failed: "Levering mislyktes",
  event: "Oppdatering",
};

function eventToStep(type: string): StepKey | null {
  switch (type) {
    case "label_issued":
    case "pickup":
      return "packed";
    case "in_transit":
      return "shipped";
    case "out_for_delivery":
      return "out_for_delivery";
    case "delivered":
      return "delivered";
    default:
      return null;
  }
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function OrdreTidslinje() {
  const params = useParams<{ orderId: string }>();
  const orderId = params.orderId;
  const [data, setData] = useState<TrackingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    portalFetch(`/api/customer-portal/orders/${encodeURIComponent(orderId)}/tracking`)
      .then(async (r) => {
        if (r.status === 401) { if (!cancelled) setError("not_logged_in"); return null; }
        if (r.status === 403) { if (!cancelled) setError("forbidden"); return null; }
        if (r.status === 404) { if (!cancelled) setError("not_found"); return null; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<TrackingResponse>;
      })
      .then((d) => { if (!cancelled && d) setData(d); })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, [orderId]);

  if (!orderId) return <p data-testid="text-tracking-missing-id">Mangler ordre-ID.</p>;
  if (error === "not_logged_in") {
    return <p data-testid="text-tracking-need-login">Logg inn på Min side for å se sporing.</p>;
  }
  if (error === "forbidden") {
    return <p data-testid="text-tracking-forbidden">Du har ikke tilgang til denne ordren.</p>;
  }
  if (error === "not_found") {
    return <p data-testid="text-tracking-not-found">Vi fant ikke denne ordren.</p>;
  }
  if (error) {
    return <p data-testid="text-tracking-error">Klarte ikke å hente sporing ({error}).</p>;
  }
  if (!data) return <p data-testid="text-tracking-loading">Laster sporing …</p>;

  const reachedSteps = new Set<StepKey>(["ordered"]);
  for (const ev of data.events) {
    const s = eventToStep(ev.type);
    if (s) reachedSteps.add(s);
  }
  const currentIndex = STEPS.reduce((acc, s, i) => (reachedSteps.has(s.key) ? i : acc), 0);

  return (
    <section data-testid="page-ordre-tidslinje" style={{ maxWidth: 720, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 4 }}>Leverings-tidslinje</h1>
      <p data-testid="text-order-ref" style={{ fontSize: 13, color: "#666", marginTop: 0 }}>
        Ordre #{data.orderId.slice(0, 8)}
      </p>

      <ol
        data-testid="list-tracking-steps"
        style={{
          display: "flex",
          justifyContent: "space-between",
          listStyle: "none",
          padding: 0,
          margin: "24px 0",
          gap: 8,
          position: "relative",
        }}
      >
        {STEPS.map((step, i) => {
          const reached = reachedSteps.has(step.key);
          const isCurrent = i === currentIndex;
          return (
            <li
              key={step.key}
              data-testid={`step-${step.key}`}
              data-state={reached ? (isCurrent ? "current" : "done") : "pending"}
              style={{
                flex: 1,
                textAlign: "center",
                position: "relative",
                color: reached ? "#1c4f3a" : "#bbb",
              }}
            >
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  margin: "0 auto",
                  background: reached ? "#1c4f3a" : "#eee",
                  color: reached ? "white" : "#888",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 18,
                  border: isCurrent ? "3px solid #c9a55b" : "0",
                }}
                aria-hidden="true"
              >
                {step.icon}
              </div>
              <div style={{ fontSize: 12, marginTop: 6, fontWeight: isCurrent ? 600 : 400 }}>
                {step.label}
              </div>
              {i < STEPS.length - 1 && (
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    top: 19,
                    left: "calc(50% + 24px)",
                    right: "calc(-50% + 24px)",
                    height: 2,
                    background: reachedSteps.has(STEPS[i + 1].key) ? "#1c4f3a" : "#eee",
                    zIndex: -1,
                  }}
                />
              )}
            </li>
          );
        })}
      </ol>

      <h2 style={{ fontSize: 16, marginTop: 24 }}>Detaljer</h2>
      {data.events.length === 0 ? (
        <p data-testid="text-tracking-empty" style={{ color: "#666", fontStyle: "italic" }}>
          Vi har ikke sporings-info ennå. Du får oppdatering så snart pakken er
          plukket og scannet av transportøren.
        </p>
      ) : (
        <ul data-testid="list-tracking-events" style={{ listStyle: "none", padding: 0 }}>
          {data.events.map((ev) => (
            <li
              key={ev.id}
              data-testid={`event-${ev.id}`}
              style={{
                display: "flex",
                gap: 12,
                padding: "10px 0",
                borderBottom: "1px solid #f0ece6",
                alignItems: "flex-start",
              }}
            >
              <div
                aria-hidden="true"
                data-testid={`event-icon-${ev.id}`}
                style={{
                  width: 28,
                  height: 28,
                  flexShrink: 0,
                  borderRadius: "50%",
                  background: "#f5f1ea",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 14,
                }}
              >
                {EVENT_ICON[ev.type] ?? "•"}
              </div>
              <div style={{ flex: 1, fontSize: 13 }}>
                <div style={{ fontWeight: 600 }} data-testid={`event-label-${ev.id}`}>
                  {EVENT_LABEL[ev.type] ?? ev.status ?? ev.type}
                </div>
                <div style={{ color: "#666", fontSize: 12 }} data-testid={`event-meta-${ev.id}`}>
                  {formatDateTime(ev.occurredAt)}
                  {ev.location ? ` · ${ev.location}` : ""}
                  {ev.carrier ? ` · ${ev.carrier}` : ""}
                </div>
                {ev.description && (
                  <div style={{ color: "#444", fontSize: 12, marginTop: 2 }} data-testid={`event-description-${ev.id}`}>
                    {ev.description}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Task #2499 — Personlige anbefalinger nederst på sporings-siden.
          Bruker storefront-session-cookien som er felles med portal-auth. */}
      <RecommendationBlock kind="personalized" limit={4} testId="recommendation-block-tidslinje-personalized" />
    </section>
  );
}
