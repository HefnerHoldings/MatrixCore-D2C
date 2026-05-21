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
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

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
                    <th>Test-fyr</th>
                  </tr>
                </thead>
                <tbody>
                  {eventDests.map((d) => (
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
                  ))}
                </tbody>
              </table>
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
