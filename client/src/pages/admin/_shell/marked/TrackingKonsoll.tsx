// Task #3033 — Tracking-konsoll (single-pixel-modell).
//
// Per-front side under Marked → Tracking. Lar admin:
//   1. Velge trackingMode (dual / server_only / legacy) for fronten.
//   2. Se hvilke server-side destinasjoner som er aktive for tenanten.
//   3. Fyre et test-event mot en valgt destinasjon (uten å skitne
//      til ekte conversion-tellere — relay-test gjør ikke faktisk
//      POST til Meta/Google m.fl., bare validerer pipeline).
//   4. Kopiere snippet-koden som skal limes inn på storefronten.
//
// Datakildene som brukes finnes allerede:
//   - GET  /api/admin/fronts             (liste fronter + trackingMode)
//   - PATCH /api/admin/fronts/:id        (lagre trackingMode)
//   - GET  /api/admin/cdp/destinations   (event-destinasjoner)
//   - POST /api/admin/cdp/activation/relay-test (test-fyring)
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

const SNOOZE_DURATIONS: Array<{ hours: number; label: string }> = [
  { hours: 1, label: "1 t" },
  { hours: 4, label: "4 t" },
  { hours: 24, label: "24 t" },
];

function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return "utløpt";
  const totalMin = Math.ceil(msLeft / 60000);
  if (totalMin < 60) return `${totalMin} min igjen`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} t igjen` : `${h} t ${m} min igjen`;
}

const MODES = [
  { value: "dual", label: "Dual — klient + server (default)" },
  { value: "server_only", label: "Server-only — kun MatrixCORE-pixel (anbefalt)" },
  { value: "legacy", label: "Legacy — kun klient-pixels (rollback)" },
] as const;

const TEST_EVENTS = [
  "page_view",
  "product_view",
  "add_to_cart",
  "checkout_started",
  "purchase",
] as const;

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  trackingMode?: string | null;
  domain?: string | null;
}

interface DestinationRow {
  id: string;
  type: string;
  name: string;
  status: string;
}

// Task #3036 — Per-destinasjon leverings-helse fra watchdog-API-et.
interface DeliveryHealthRow {
  destinationId: string;
  destinationName: string;
  destinationType: string;
  eventsSent: number;
  eventsTotal: number;
  deliveryRate: number;
  lastSuccessAt: string | null;
  hoursSinceLastSuccess: number | null;
  silent: boolean;
  criticalDelivery: boolean;
  status: "healthy" | "warning" | "silent" | "critical";
  snoozedUntil: string | null;
}

interface DeliveryHealthResponse {
  windowMinutes: number;
  thresholds: { silentHours: number; deliveryRateCritical: number; minTotalEvents: number };
  destinations: DeliveryHealthRow[];
}

function formatLastSuccess(row: DeliveryHealthRow): string {
  if (row.eventsTotal === 0) return "ingen trafikk siste 24 t";
  if (row.lastSuccessAt === null || row.hoursSinceLastSuccess === null) return "ingen vellykket levering siste 24 t";
  const h = row.hoursSinceLastSuccess;
  if (h < 1) return `for ${Math.max(1, Math.round(h * 60))} min siden`;
  if (h < 24) return `for ${h.toFixed(1)} t siden`;
  return `for ${Math.floor(h / 24)} d siden`;
}

function healthBadgeClass(status: DeliveryHealthRow["status"]): string {
  switch (status) {
    case "silent":
    case "critical":
      return "rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800";
    case "warning":
      return "rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800";
    default:
      return "rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800";
  }
}

function healthLabel(row: DeliveryHealthRow, thresholds: DeliveryHealthResponse["thresholds"]): string {
  if (row.silent) return `Stille >${thresholds.silentHours} t`;
  if (row.criticalDelivery) return `Delivery ${(row.deliveryRate * 100).toFixed(0)}%`;
  if (row.status === "warning") return `Delivery ${(row.deliveryRate * 100).toFixed(0)}%`;
  return "OK";
}

function adminBaseUrl(): string {
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

export default function TrackingKonsoll(): JSX.Element {
  const qc = useQueryClient();
  const [selectedFrontId, setSelectedFrontId] = useState<string>("");
  const [testEvent, setTestEvent] = useState<string>("page_view");
  const [testResult, setTestResult] = useState<string>("");

  const frontsQ = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => apiRequest("/api/admin/fronts", { method: "GET" }) as Promise<FrontRow[]>,
  });

  const destsQ = useQuery<{ destinations: DestinationRow[] }>({
    queryKey: ["/api/admin/cdp/destinations"],
    queryFn: () => apiRequest("/api/admin/cdp/destinations", { method: "GET" }) as Promise<{ destinations: DestinationRow[] }>,
  });

  // Task #3036 — auto-refresh hvert minutt slik at watchdog-status holdes
  // levende uten å treffe DB-en hardt (24t-rollup-spørring).
  const healthQ = useQuery<DeliveryHealthResponse>({
    queryKey: ["/api/admin/cdp/activation/delivery-health"],
    queryFn: () => apiRequest("/api/admin/cdp/activation/delivery-health", { method: "GET" }) as Promise<DeliveryHealthResponse>,
    refetchInterval: 60_000,
  });
  const healthByDest = useMemo(() => {
    const m = new Map<string, DeliveryHealthRow>();
    for (const r of healthQ.data?.destinations ?? []) m.set(r.destinationId, r);
    return m;
  }, [healthQ.data]);
  const thresholds = healthQ.data?.thresholds;

  // Tikker hvert 30. sek slik at nedtellingen oppdaterer seg uten å
  // måtte vente på neste 60-sek health-poll.
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const snoozeMut = useMutation({
    mutationFn: async (input: { destinationId: string; durationHours: number }) =>
      apiRequest("/api/admin/cdp/activation/snooze", {
        method: "PATCH",
        body: JSON.stringify(input),
        headers: { "content-type": "application/json" },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/cdp/activation/delivery-health"] }),
  });

  const fronts = frontsQ.data ?? [];
  const selected = useMemo(
    () => fronts.find((f) => f.id === selectedFrontId) ?? fronts[0] ?? null,
    [fronts, selectedFrontId],
  );

  const eventDests = (destsQ.data?.destinations ?? []).filter((d) =>
    [
      "meta_capi",
      "tiktok_events",
      "google_enhanced_conversions",
      "klaviyo_events",
      "ga4_measurement_protocol",
    ].includes(d.type),
  );

  const setMode = useMutation({
    mutationFn: async (mode: string) => {
      if (!selected) return;
      return apiRequest(`/api/admin/fronts/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({ trackingMode: mode }),
        headers: { "content-type": "application/json" },
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] }),
  });

  // Backend gjør dry-run: validerer consent-gate og lister destinasjoner
  // som VILLE mottatt eventet. Vi filtrerer ned til valgt destinasjon og
  // viser om den ville blitt levert (eller hvorfor ikke).
  type RelayTestResp = {
    ok: boolean;
    dryRun: boolean;
    eventId: string;
    consent: { allowed: boolean; reason: string | null; required: string[] };
    destinations: Array<{
      destinationId: string;
      type: string;
      name: string;
      wouldDeliver: boolean;
    }>;
    error?: string;
  };

  const fireTest = useMutation({
    mutationFn: async (destinationId: string) => {
      const resp = await apiRequest("/api/admin/cdp/activation/relay-test", {
        method: "POST",
        body: JSON.stringify({
          customerId: `tracking-konsoll:${selected?.id ?? "unknown"}`,
          eventName: testEvent,
          payload: { source: "tracking-konsoll", testFireFromAdmin: true, destinationId },
        }),
        headers: { "content-type": "application/json" },
      }) as RelayTestResp;
      return { resp, destinationId };
    },
    onSuccess: ({ resp, destinationId }) => {
      if (!resp.ok) {
        setTestResult(`Feilet — ${destinationId}: ${resp.error ?? "ukjent"}`);
        return;
      }
      const hit = resp.destinations.find((d) => d.destinationId === destinationId);
      if (!hit) {
        setTestResult(`${destinationId} — ikke aktiv for denne tenanten`);
        return;
      }
      if (hit.wouldDeliver) {
        setTestResult(`OK — ${hit.name} ville mottatt ${testEvent} (eventId ${resp.eventId})`);
      } else {
        const why = resp.consent.allowed
          ? "ingen adapter-treff"
          : `consent ${resp.consent.reason ?? "nektet"} (krever: ${resp.consent.required.join(", ") || "ingen"})`;
        setTestResult(`Stoppet — ${hit.name}: ${why}`);
      }
    },
    onError: (err) => setTestResult(`Feilet — ${String(err)}`),
  });

  const snippet = selected
    ? `<script src="${adminBaseUrl()}/sdk/v1/matrixcore-pixel.js"\n        data-front="${selected.slug}"\n        data-api-base="${adminBaseUrl()}"\n        async></script>`
    : "";

  const currentMode = selected?.trackingMode ?? "dual";

  return (
    <div className="p-6 space-y-6" data-testid="page-tracking-konsoll">
      <header>
        <h1 className="text-2xl font-semibold">Tracking-konsoll</h1>
        <p className="text-sm text-muted-foreground">
          Sentralisert pixel-modell. Én MatrixCORE-script-tag per front fanger
          all event-trafikk og server-relayet fan-er ut til Meta CAPI,
          TikTok Events, Google Enhanced, GA4 og Klaviyo.
        </p>
      </header>

      <section className="rounded border p-4 space-y-3">
        <label className="block text-sm font-medium">Front</label>
        <select
          data-testid="select-front"
          className="w-full max-w-md rounded border px-2 py-1"
          value={selected?.id ?? ""}
          onChange={(e) => setSelectedFrontId(e.target.value)}
        >
          {fronts.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} ({f.slug})
            </option>
          ))}
        </select>
      </section>

      {selected && (
        <>
          <section className="rounded border p-4 space-y-3">
            <h2 className="font-semibold">Tracking-modus</h2>
            <div className="space-y-2">
              {MODES.map((m) => (
                <label key={m.value} className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="trackingMode"
                    value={m.value}
                    checked={currentMode === m.value}
                    onChange={() => setMode.mutate(m.value)}
                    data-testid={`radio-mode-${m.value}`}
                  />
                  <span>{m.label}</span>
                </label>
              ))}
            </div>
            {setMode.isPending && <p className="text-xs text-muted-foreground">Lagrer …</p>}
          </section>

          <section className="rounded border p-4 space-y-3">
            <h2 className="font-semibold">Script-tag for storefronten</h2>
            <p className="text-xs text-muted-foreground">
              Lim inn én gang i <code>&lt;head&gt;</code>. All consent-håndtering
              (Google Consent Mode v2) og fan-out til server skjer i pixelen.
            </p>
            <pre
              data-testid="text-snippet"
              className="rounded bg-muted p-3 text-xs whitespace-pre-wrap"
            >
              {snippet}
            </pre>
          </section>

          <section className="rounded border p-4 space-y-3">
            <h2 className="font-semibold">Server-destinasjoner</h2>
            {destsQ.isLoading ? (
              <p className="text-sm text-muted-foreground">Laster …</p>
            ) : eventDests.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="text-no-destinations">
                Ingen event-destinasjoner satt opp. Gå til Marked → CDP-destinasjoner.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1">Navn</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Levering (24 t)</th>
                    <th>Siste OK-levering</th>
                    <th>Varsler</th>
                    <th>Test-fyr</th>
                  </tr>
                </thead>
                <tbody>
                  {eventDests.map((d) => {
                    const h = healthByDest.get(d.id);
                    const snoozedTs = h?.snoozedUntil ? Date.parse(h.snoozedUntil) : NaN;
                    const isSnoozed = Number.isFinite(snoozedTs) && snoozedTs > nowMs;
                    const snoozePending = snoozeMut.isPending && snoozeMut.variables?.destinationId === d.id;
                    return (
                      <tr key={d.id} className="border-t" data-testid={`row-dest-${d.id}`}>
                        <td className="py-2">{d.name}</td>
                        <td>{d.type}</td>
                        <td>
                          <span
                            className={
                              d.status === "active"
                                ? "text-green-600"
                                : "text-muted-foreground"
                            }
                          >
                            {d.status}
                          </span>
                        </td>
                        <td>
                          {h && thresholds ? (
                            <span
                              className={healthBadgeClass(h.status)}
                              data-testid={`badge-health-${d.id}`}
                              title={`${h.eventsSent} sent / ${h.eventsTotal} totalt`}
                            >
                              {healthLabel(h, thresholds)}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">–</span>
                          )}
                        </td>
                        <td className="text-xs text-muted-foreground" data-testid={`text-last-success-${d.id}`}>
                          {h ? formatLastSuccess(h) : "–"}
                        </td>
                        <td>
                          {isSnoozed ? (
                            <div className="flex flex-col gap-1">
                              <span
                                className="rounded bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800"
                                data-testid={`text-snooze-countdown-${d.id}`}
                                title={`Snoozet til ${new Date(snoozedTs).toLocaleString("no-NO")}`}
                              >
                                Snoozet — {formatCountdown(snoozedTs - nowMs)}
                              </span>
                              <button
                                type="button"
                                className="self-start text-xs text-blue-600 underline"
                                data-testid={`button-unsnooze-${d.id}`}
                                onClick={() => snoozeMut.mutate({ destinationId: d.id, durationHours: 0 })}
                                disabled={snoozePending}
                              >
                                Avbryt snooze
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1">
                              <span className="text-xs text-muted-foreground">Snooze:</span>
                              {SNOOZE_DURATIONS.map((opt) => (
                                <button
                                  key={opt.hours}
                                  type="button"
                                  className="rounded border px-2 py-1 text-xs"
                                  data-testid={`button-snooze-${opt.hours}h-${d.id}`}
                                  onClick={() => snoozeMut.mutate({ destinationId: d.id, durationHours: opt.hours })}
                                  disabled={snoozePending}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="rounded border px-2 py-1 text-xs"
                            data-testid={`button-test-${d.id}`}
                            onClick={() => fireTest.mutate(d.id)}
                            disabled={fireTest.isPending}
                          >
                            Send test
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {healthQ.data && thresholds && (
              <p className="text-xs text-muted-foreground" data-testid="text-watchdog-info">
                Watchdog varsler automatisk når en destinasjon er stille i mer enn {thresholds.silentHours} timer eller
                når delivery-rate faller under {(thresholds.deliveryRateCritical * 100).toFixed(0)}% (mens trafikk fortsatt kommer inn).
              </p>
            )}
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground">Test-event:</label>
              <select
                data-testid="select-test-event"
                className="rounded border px-2 py-1 text-xs"
                value={testEvent}
                onChange={(e) => setTestEvent(e.target.value)}
              >
                {TEST_EVENTS.map((ev) => (
                  <option key={ev} value={ev}>{ev}</option>
                ))}
              </select>
            </div>
            {testResult && (
              <p className="text-xs" data-testid="text-test-result">
                {testResult}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
