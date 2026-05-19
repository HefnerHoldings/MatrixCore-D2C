// Task #2489 — Drift-konsoll → Tenant-feil.
//
// Viser per-tenant 5xx-feil og uptime-hendelser. Kan ack-e enkelt-feil og
// resolve incidenter. Status-page-data leveres separat på /api/public/...
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "../shared/_shell";

const accent = ACCENTS.amber;

interface TenantError {
  id: string;
  tenantId: string | null;
  frontId: string | null;
  method: string | null;
  path: string | null;
  statusCode: number | null;
  errorName: string | null;
  errorMessage: string;
  stackTrace: string | null;
  source: string;
  acknowledgedAt: string | null;
  createdAt: string;
}

interface UptimeIncident {
  id: string;
  tenantId: string;
  component: string;
  status: "investigating" | "identified" | "monitoring" | "resolved";
  severity: "minor" | "major" | "critical";
  title: string;
  description: string | null;
  startedAt: string;
  resolvedAt: string | null;
}

export default function TenantFeil() {
  const qc = useQueryClient();
  const [tenantId, setTenantId] = useState<string>("");
  const [onlyUnacked, setOnlyUnacked] = useState(true);

  const errorsQ = useQuery<{ errors: TenantError[] }>({
    queryKey: ["observability-errors", tenantId, onlyUnacked],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (tenantId) params.set("tenantId", tenantId);
      if (onlyUnacked) params.set("onlyUnacked", "1");
      const r = await fetch(`/api/admin/observability/errors?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error("Feil-liste feilet");
      return r.json();
    },
  });

  const incidentsQ = useQuery<{ incidents: UptimeIncident[] }>({
    queryKey: ["observability-incidents", tenantId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (tenantId) params.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/observability/incidents?${params}`, { credentials: "include" });
      if (!r.ok) throw new Error("Hendelse-liste feilet");
      return r.json();
    },
    enabled: Boolean(tenantId),
  });

  const ackMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/observability/errors/${id}/ack`, { method: "POST", credentials: "include" });
      if (!r.ok) throw new Error("Ack feilet");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["observability-errors"] }),
  });

  const resolveMut = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/observability/incidents/${id}/resolve`, { method: "POST", credentials: "include" });
      if (!r.ok) throw new Error("Resolve feilet");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["observability-incidents"] }),
  });

  const createIncidentMut = useMutation({
    mutationFn: async (body: { component: string; severity: string; title: string; description?: string }) => {
      const r = await fetch(`/api/admin/observability/incidents${tenantId ? `?tenantId=${tenantId}` : ""}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error("Opprett feilet");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["observability-incidents"] }),
  });

  const errors = errorsQ.data?.errors ?? [];
  const incidents = incidentsQ.data?.incidents ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Tenant-feil"]}
      pageTitle="Tenant-feil & hendelser"
      pageSubtitle="5xx-feil og uptime-hendelser per tenant. Status-page leses fra /status/:slug."
      nav={matrixcoreNav("tenant-feil")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card title="Filter">
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-sm">
            <span className="block text-xs opacity-70">Tenant-ID</span>
            <input
              data-testid="input-tenant-id"
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              placeholder="(min tenant)"
              className="border rounded px-2 py-1 text-sm w-72"
            />
          </label>
          <label className="text-sm flex items-center gap-2 mt-5">
            <input type="checkbox" checked={onlyUnacked} onChange={(e) => setOnlyUnacked(e.target.checked)} data-testid="checkbox-only-unacked" />
            <span>Skjul kvitterte</span>
          </label>
        </div>
      </Card>

      <div className="mt-4">
        <Card title={`Feil (${errors.length})`}>
          {errorsQ.isLoading && <div className="text-sm opacity-70">Laster…</div>}
          {!errorsQ.isLoading && !errors.length && <div className="text-sm opacity-60">Ingen feil i vinduet.</div>}
          <ul className="space-y-2">
            {errors.map((e) => (
              <li key={e.id} className="border rounded p-2" data-testid={`row-error-${e.id}`}>
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{e.errorMessage}</div>
                    <div className="text-xs opacity-70 font-mono truncate">
                      {e.statusCode ?? "—"} · {e.method ?? "—"} {e.path ?? "—"} · {e.source}
                    </div>
                    <div className="text-xs opacity-50">{new Date(e.createdAt).toLocaleString("nb-NO")} · tenant {e.tenantId ?? "—"}</div>
                    {e.stackTrace && (
                      <details className="mt-2" data-testid={`details-stacktrace-${e.id}`}>
                        <summary className="text-xs opacity-70 cursor-pointer select-none">
                          Stack trace ({e.stackTrace.split("\n").length} linjer)
                        </summary>
                        <pre
                          data-testid={`pre-stacktrace-${e.id}`}
                          className="text-[11px] font-mono mt-1 p-2 bg-black/5 rounded overflow-x-auto whitespace-pre max-h-72"
                        >{e.stackTrace}</pre>
                      </details>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {e.acknowledgedAt ? (
                      <StatusPill tone="neutral">Kvittert</StatusPill>
                    ) : (
                      <button
                        data-testid={`button-ack-${e.id}`}
                        className="px-2 py-1 text-xs border rounded"
                        onClick={() => ackMut.mutate(e.id)}
                      >Kvitter</button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-4">
        <Card
          title="Uptime-hendelser"
          subtitle={tenantId ? undefined : "Velg en tenant for å se og opprette hendelser."}
          action={
            tenantId ? (
              <button
                data-testid="button-create-incident"
                className="px-2 py-1 text-xs border rounded"
                onClick={() => {
                  const title = prompt("Hendelse-tittel?");
                  if (!title) return;
                  const component = prompt("Komponent (storefront|checkout|admin|ai|email|sms)?", "storefront") || "storefront";
                  const severity = prompt("Alvorlighet (minor|major|critical)?", "minor") || "minor";
                  createIncidentMut.mutate({ component, severity, title });
                }}
              >Ny hendelse</button>
            ) : undefined
          }
        >
          {tenantId && incidentsQ.isLoading && <div className="text-sm opacity-70">Laster…</div>}
          <ul className="space-y-2">
            {incidents.map((i) => (
              <li key={i.id} className="border rounded p-2" data-testid={`row-incident-${i.id}`}>
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{i.title}</div>
                    <div className="text-xs opacity-70">
                      {i.component} · {i.severity} · {i.status} · startet {new Date(i.startedAt).toLocaleString("nb-NO")}
                    </div>
                    {i.description && <div className="text-xs opacity-80 mt-1">{i.description}</div>}
                  </div>
                  {i.resolvedAt ? (
                    <StatusPill tone="ok">Løst</StatusPill>
                  ) : (
                    <button
                      data-testid={`button-resolve-${i.id}`}
                      className="px-2 py-1 text-xs border rounded"
                      onClick={() => resolveMut.mutate(i.id)}
                    >Marker som løst</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
