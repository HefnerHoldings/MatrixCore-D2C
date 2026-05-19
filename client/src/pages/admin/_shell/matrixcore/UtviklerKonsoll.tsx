// Task #2295 — BaaS utvikler-konsoll. Selvstendig admin-side som dekker
// API-nøkler (mck_*), webhook-endepunkter, leveringer (med replay), audit-
// logg og 24t-statistikk. All data hentes fra /api/admin/developer/*.
import { useEffect, useState } from "react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip as RTooltip, Legend,
} from "recharts";
import { ACCENTS, Card, KpiCard } from "../shared/_shell";

const API = "/api/admin/developer";

type Scope = string;
type Manifest = { scopes: Scope[]; eventTypes: string[] };
type ApiKey = {
  id: string; name: string; keyPrefix: string; scopes: Scope[]; environment: "live" | "test";
  rateLimitPerMin: number | null; lastUsedAt: string | null; revokedAt: string | null;
  expiresAt: string | null; createdAt: string;
};
type Endpoint = {
  id: string; url: string; eventTypes: string[]; description?: string | null;
  enabled: boolean; consecutiveFailures?: number; disabledReason?: string | null; createdAt: string;
  notifyOnFailure?: boolean;
  notifiedNearThresholdAt?: string | null;
  notifiedDisabledAt?: string | null;
};
type Delivery = {
  id: string; endpoint_id: string; event_id: string; event_type: string; status: string;
  attempt: number; response_code: number | null; error_message: string | null;
  next_retry_at: string | null; delivered_at: string | null; created_at: string;
};
type Audit = {
  id: string; api_key_id: string | null; method: string; route: string; status: number;
  latency_ms: number; ip: string | null; request_id: string; error_code: string | null; created_at: string;
};
type Stats = {
  last24h: { calls?: number; avg_latency_ms?: number; errors_5xx?: number; errors_4xx?: number; rate_limited?: number };
  byRoute: Array<{ route: string; method: string; calls: number; avg_latency_ms: number; errors: number }>;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  if (res.status === 204) return undefined as T;
  return res.json();
}

const accent = ACCENTS.emerald;
type Tab = "oversikt" | "noekler" | "oauth" | "webhooks" | "leveringer" | "audit";

type OauthClient = {
  id: string; clientId: string; name: string; description: string | null;
  type: "public" | "confidential"; redirectUris: string[]; scopes: string[];
  grantTypes: string[]; revokedAt: string | null; createdAt: string;
};
type OauthToken = {
  id: string; client_id: string; client_name: string; client_public_id: string;
  user_id: string | null; scopes: string[]; grant_type: string;
  expires_at: string | null; revoked_at: string | null; last_used_at: string | null; created_at: string;
};

export default function UtviklerKonsoll() {
  const [tab, setTab] = useState<Tab>("oversikt");
  const [manifest, setManifest] = useState<Manifest | null>(null);

  useEffect(() => {
    api<Manifest>("/manifest").then(setManifest).catch(() => setManifest({ scopes: [], eventTypes: [] }));
  }, []);

  return (
    <div className="admin-nerve-scope p-6 space-y-6" data-testid="page-utvikler-konsoll">
      <header className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Utvikler-konsoll</h1>
          <p className="text-sm opacity-70">Backend-as-a-Service: nøkler, webhooks, leveringer og audit.</p>
        </div>
        <a href="/api/v1/docs" target="_blank" rel="noreferrer"
          className="rounded-md border px-3 py-1.5 text-sm hover:bg-white/5"
          data-testid="link-api-docs">API-dokumentasjon →</a>
      </header>

      <nav className="flex gap-2 border-b border-white/10">
        {(["oversikt","noekler","oauth","webhooks","leveringer","audit"] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-3 py-2 text-sm border-b-2 ${tab === t ? "border-emerald-400 text-white" : "border-transparent opacity-60 hover:opacity-100"}`}
            data-testid={`tab-${t}`}>{labelFor(t)}</button>
        ))}
      </nav>

      {tab === "oversikt" && <OversiktTab />}
      {tab === "noekler" && <ApiKeysTab manifest={manifest} />}
      {tab === "oauth" && <OauthTab manifest={manifest} />}
      {tab === "webhooks" && <WebhooksTab manifest={manifest} />}
      {tab === "leveringer" && <DeliveriesTab />}
      {tab === "audit" && <AuditTab />}
    </div>
  );
}

function labelFor(t: Tab) {
  return { oversikt: "Oversikt", noekler: "API-nøkler", oauth: "OAuth-apper", webhooks: "Webhooks", leveringer: "Leveringer", audit: "Audit-logg" }[t];
}

type DeadLetterByEndpoint = {
  endpoint_id: string;
  endpoint_url: string;
  endpoint_enabled: boolean;
  dead_letter_count: number;
  last_failed_at: string | null;
};

function OversiktTab() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [delStats, setDelStats] = useState<DeliveryStats | null>(null);
  const [deadByEp, setDeadByEp] = useState<DeadLetterByEndpoint[] | null>(null);
  const [replayBusy, setReplayBusy] = useState<string | null>(null);
  const [replayNote, setReplayNote] = useState<string | null>(null);
  const [discardBusy, setDiscardBusy] = useState<string | null>(null);

  const loadDeadByEp = () =>
    api<{ data: DeadLetterByEndpoint[] }>("/deliveries/dead-letter-by-endpoint")
      .then((r) => setDeadByEp(r.data))
      .catch(() => setDeadByEp([]));

  useEffect(() => {
    api<{ data: Stats }>("/stats").then((r) => setStats(r.data)).catch(() => {});
    api<{ data: DeliveryStats }>("/deliveries/stats").then((r) => setDelStats(r.data)).catch(() => {});
    loadDeadByEp();
  }, []);

  const replayAll = async (endpointId: string) => {
    if (!confirm("Sett alle dead-letter-leveringer for dette endpointet i kø på nytt?")) return;
    setReplayBusy(endpointId);
    setReplayNote(null);
    try {
      const r = await api<{ data: { replayed: number } }>(`/webhooks/${endpointId}/replay-dead-letter`, { method: "POST" });
      setReplayNote(`Satte ${r.data.replayed} leveringer i kø på nytt.`);
      await loadDeadByEp();
      api<{ data: DeliveryStats }>("/deliveries/stats").then((rr) => setDelStats(rr.data)).catch(() => {});
    } catch (e) {
      setReplayNote(`Feilet: ${String(e)}`);
    } finally {
      setReplayBusy(null);
    }
  };

  const discardAll = async (endpointId: string, count: number) => {
    if (!confirm(`Forkast ${count} dead-letter-leveringer for dette endpointet? Disse vil IKKE bli spilt av — radene markeres som forkastet og forsvinner fra køen.`)) return;
    setDiscardBusy(endpointId);
    setReplayNote(null);
    try {
      const r = await api<{ data: { discarded: number } }>(`/webhooks/${endpointId}/discard-dead-letter`, { method: "POST" });
      setReplayNote(`Forkastet ${r.data.discarded} leveringer.`);
      await loadDeadByEp();
      api<{ data: DeliveryStats }>("/deliveries/stats").then((rr) => setDelStats(rr.data)).catch(() => {});
    } catch (e) {
      setReplayNote(`Feilet: ${String(e)}`);
    } finally {
      setDiscardBusy(null);
    }
  };

  const s = stats?.last24h ?? {};
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KpiCard accent={accent} label="API-kall (24t)" value={String(s.calls ?? 0)} testId="kpi-calls" />
        <KpiCard accent={accent} label="Snitt-latens" value={`${s.avg_latency_ms ?? 0} ms`} testId="kpi-latency" />
        <KpiCard accent={accent} label="4xx" value={String(s.errors_4xx ?? 0)} testId="kpi-4xx" />
        <KpiCard accent={accent} label="5xx" value={String(s.errors_5xx ?? 0)} testId="kpi-5xx" />
        <KpiCard accent={accent} label="Rate-limited" value={String(s.rate_limited ?? 0)} testId="kpi-429" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KpiCard accent={accent} label="Webhook-leveringer (24t)" value={String((delStats?.pending ?? 0) + (delStats?.delivered ?? 0) + (delStats?.failed ?? 0) + (delStats?.dead_letter ?? 0))} testId="kpi-overview-deliveries-total" />
        <KpiCard accent={accent} label="Vellykket (24t)" value={String(delStats?.delivered ?? 0)} testId="kpi-overview-deliveries-delivered" />
        <KpiCard accent={accent} label="Feilet (24t)" value={String(delStats?.failed ?? 0)} testId="kpi-overview-deliveries-failed" />
        <KpiCard accent={accent} label="Dead-letter (24t)" value={String(delStats?.dead_letter ?? 0)} testId="kpi-overview-deliveries-dead-letter" />
        <KpiCard accent={accent} label="Endepunkter nær auto-disable" value={String(delStats?.endpoints_near_broken ?? 0)} testId="kpi-overview-endpoints-near-broken" />
      </div>
      <Card title="Dead-letter-kø per endpoint">
        {replayNote && (
          <p className="text-xs opacity-80 mb-2" data-testid="text-replay-note">{replayNote}</p>
        )}
        <table className="w-full text-sm" data-testid="table-dead-letter-by-endpoint">
          <thead className="opacity-60 text-left">
            <tr><th className="py-2">Endpoint</th><th>Status</th><th>Antall</th><th>Sist feilet</th><th></th></tr>
          </thead>
          <tbody>
            {(deadByEp ?? []).map((d) => (
              <tr key={d.endpoint_id} className="border-t border-white/5" data-testid={`row-dead-letter-${d.endpoint_id}`}>
                <td className="py-2 font-mono break-all">{d.endpoint_url}</td>
                <td>{d.endpoint_enabled ? "aktiv" : "av"}</td>
                <td data-testid={`text-dead-letter-count-${d.endpoint_id}`}>{d.dead_letter_count}</td>
                <td>{d.last_failed_at ? new Date(d.last_failed_at).toLocaleString("nb-NO") : "—"}</td>
                <td className="space-x-2 whitespace-nowrap">
                  <button
                    onClick={() => replayAll(d.endpoint_id)}
                    disabled={replayBusy === d.endpoint_id || discardBusy === d.endpoint_id}
                    className="text-sm rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 hover:bg-emerald-500/25 disabled:opacity-50"
                    data-testid={`button-replay-all-${d.endpoint_id}`}
                  >{replayBusy === d.endpoint_id ? "Spiller av…" : "Replay alle"}</button>
                  <button
                    onClick={() => discardAll(d.endpoint_id, d.dead_letter_count)}
                    disabled={discardBusy === d.endpoint_id || replayBusy === d.endpoint_id}
                    className="text-sm rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 hover:bg-rose-500/25 disabled:opacity-50"
                    data-testid={`button-discard-all-${d.endpoint_id}`}
                  >{discardBusy === d.endpoint_id ? "Forkaster…" : "Forkast alle"}</button>
                </td>
              </tr>
            ))}
            {deadByEp && deadByEp.length === 0 && (
              <tr><td colSpan={5} className="py-4 opacity-60" data-testid="text-dead-letter-empty">Ingen leveringer i dead-letter-kø.</td></tr>
            )}
          </tbody>
        </table>
      </Card>
      <Card title="Topp-endepunkter siste 24 timer">
        <table className="w-full text-sm" data-testid="table-route-stats">
          <thead className="opacity-60 text-left">
            <tr><th className="py-2">Rute</th><th>Kall</th><th>Snitt-latens</th><th>Feil</th></tr>
          </thead>
          <tbody>
            {(stats?.byRoute ?? []).map((r) => (
              <tr key={`${r.method}-${r.route}`} className="border-t border-white/5">
                <td className="py-2 font-mono">{r.method} {r.route}</td>
                <td>{r.calls}</td><td>{r.avg_latency_ms} ms</td><td>{r.errors}</td>
              </tr>
            ))}
            {(!stats?.byRoute || stats.byRoute.length === 0) && (
              <tr><td colSpan={4} className="py-4 opacity-60">Ingen kall registrert ennå.</td></tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function ApiKeysTab({ manifest }: { manifest: Manifest | null }) {
  const [rows, setRows] = useState<ApiKey[] | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  const load = () => api<{ data: ApiKey[] }>("/api-keys").then((r) => setRows(r.data));
  useEffect(() => { load().catch(() => setRows([])); }, []);

  const revoke = async (id: string) => {
    if (!confirm("Trekke tilbake denne nøkkelen?")) return;
    await api(`/api-keys/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm opacity-70">Nøkler vises bare én gang ved opprettelse. Lagre dem trygt.</p>
        <button onClick={() => setShowCreate(true)}
          className="rounded-md bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-sm hover:bg-emerald-500/30"
          data-testid="button-create-key">Opprett ny nøkkel</button>
      </div>
      {createdKey && (
        <Card title="Ny nøkkel — kopier nå">
          <div className="space-y-2">
            <code className="block bg-black/40 p-3 rounded font-mono text-sm break-all" data-testid="text-new-key">{createdKey}</code>
            <button onClick={() => { navigator.clipboard.writeText(createdKey); }} className="text-sm underline">Kopier</button>
            <button onClick={() => setCreatedKey(null)} className="text-sm underline ml-3">Lukk</button>
          </div>
        </Card>
      )}
      <Card title="Aktive og tilbaketrukne nøkler">
        <table className="w-full text-sm" data-testid="table-api-keys">
          <thead className="opacity-60 text-left">
            <tr><th className="py-2">Navn</th><th>Prefiks</th><th>Miljø</th><th>Scopes</th><th>Sist brukt</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {(rows ?? []).map((k) => (
              <tr key={k.id} className="border-t border-white/5" data-testid={`row-key-${k.id}`}>
                <td className="py-2">{k.name}</td>
                <td className="font-mono">{k.keyPrefix}…</td>
                <td>{k.environment}</td>
                <td className="text-xs opacity-70">{k.scopes.join(", ")}</td>
                <td>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString("nb-NO") : "—"}</td>
                <td>{k.revokedAt ? "tilbaketrukket" : "aktiv"}</td>
                <td>{!k.revokedAt && (
                  <button onClick={() => revoke(k.id)} className="text-sm text-red-400 hover:underline" data-testid={`button-revoke-${k.id}`}>Trekk tilbake</button>
                )}</td>
              </tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={7} className="py-4 opacity-60">Ingen API-nøkler.</td></tr>}
          </tbody>
        </table>
      </Card>
      {showCreate && manifest && (
        <CreateKeyModal scopes={manifest.scopes}
          onClose={() => setShowCreate(false)}
          onCreated={(raw) => { setCreatedKey(raw); setShowCreate(false); load(); }} />
      )}
    </div>
  );
}

function CreateKeyModal({ scopes, onClose, onCreated }: { scopes: Scope[]; onClose: () => void; onCreated: (raw: string) => void }) {
  const [name, setName] = useState("");
  const [env, setEnv] = useState<"live" | "test">("test");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const res = await api<{ data: { key: string } }>("/api-keys", {
        method: "POST",
        body: JSON.stringify({ name, environment: env, scopes: Array.from(picked) }),
      });
      onCreated(res.data.key);
    } catch (e) { setErr(String(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-zinc-900 border border-white/10 rounded-lg p-6 w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold mb-4">Ny API-nøkkel</h2>
        <div className="space-y-3">
          <label className="block text-sm">Navn
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5"
              data-testid="input-key-name" />
          </label>
          <label className="block text-sm">Miljø
            <select value={env} onChange={(e) => setEnv(e.target.value as "live" | "test")} className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5"
              data-testid="select-key-env">
              <option value="test">test</option>
              <option value="live">live</option>
            </select>
          </label>
          <fieldset className="text-sm">
            <legend className="mb-2">Scopes</legend>
            <div className="grid grid-cols-2 gap-1 max-h-64 overflow-auto p-2 bg-black/20 rounded">
              {scopes.map((s) => (
                <label key={s} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={picked.has(s)} onChange={(e) => {
                    const next = new Set(picked); e.target.checked ? next.add(s) : next.delete(s); setPicked(next);
                  }} data-testid={`checkbox-scope-${s}`} />
                  <span className="font-mono">{s}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {err && <p className="text-red-400 text-sm">{err}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={onClose} className="px-3 py-1.5 text-sm">Avbryt</button>
            <button onClick={submit} disabled={busy || !name || picked.size === 0}
              className="px-3 py-1.5 text-sm bg-emerald-500/20 border border-emerald-500/40 rounded disabled:opacity-50"
              data-testid="button-submit-key">{busy ? "Oppretter…" : "Opprett"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function WebhooksTab({ manifest }: { manifest: Manifest | null }) {
  const [rows, setRows] = useState<Endpoint[] | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const load = () => api<{ data: Endpoint[] }>("/webhooks").then((r) => setRows(r.data));
  useEffect(() => { load().catch(() => setRows([])); }, []);

  const toggle = async (id: string, enabled: boolean) => {
    await api(`/webhooks/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
    load();
  };
  const toggleNotify = async (id: string, notifyOnFailure: boolean) => {
    await api(`/webhooks/${id}`, { method: "PATCH", body: JSON.stringify({ notifyOnFailure }) });
    load();
  };
  const remove = async (id: string) => {
    if (!confirm("Slette webhook?")) return;
    await api(`/webhooks/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm opacity-70">Webhook-secrets vises bare ved opprettelse. Hver leveranse signeres med HMAC-SHA256 i header <code>X-MatrixCORE-Signature</code>.</p>
        <button onClick={() => setShowCreate(true)}
          className="rounded-md bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-sm"
          data-testid="button-create-webhook">Nytt endepunkt</button>
      </div>
      {revealedSecret && (
        <Card title="Webhook-secret — kopier nå">
          <code className="block bg-black/40 p-3 rounded font-mono text-sm break-all" data-testid="text-new-secret">{revealedSecret}</code>
          <button onClick={() => setRevealedSecret(null)} className="text-sm underline mt-2">Lukk</button>
        </Card>
      )}
      <Card title="Webhook-endepunkter">
        <table className="w-full text-sm" data-testid="table-webhooks">
          <thead className="opacity-60 text-left">
            <tr><th className="py-2">URL</th><th>Events</th><th>Status</th><th>Feilet</th><th></th></tr>
          </thead>
          <tbody>
            {(rows ?? []).map((e) => {
              const fails = e.consecutiveFailures ?? 0;
              const warn = fails > 5;
              const nearTs = e.notifiedNearThresholdAt ? new Date(e.notifiedNearThresholdAt) : null;
              const disabledTs = e.notifiedDisabledAt ? new Date(e.notifiedDisabledAt) : null;
              const lastNotified =
                nearTs && disabledTs
                  ? (disabledTs.getTime() >= nearTs.getTime()
                      ? { ts: disabledTs, kind: "auto_disabled" as const }
                      : { ts: nearTs, kind: "near_threshold" as const })
                  : disabledTs
                    ? { ts: disabledTs, kind: "auto_disabled" as const }
                    : nearTs
                      ? { ts: nearTs, kind: "near_threshold" as const }
                      : null;
              const lastNotifiedLabel = lastNotified
                ? lastNotified.ts.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })
                : null;
              const lastNotifiedTitle = lastNotified
                ? (lastNotified.kind === "auto_disabled"
                    ? `Auto-deaktivert varsel sendt ${lastNotified.ts.toLocaleString("nb-NO")}`
                    : `Nær-grense varsel sendt ${lastNotified.ts.toLocaleString("nb-NO")}`)
                : undefined;
              return (
              <tr key={e.id} className="border-t border-white/5" data-testid={`row-webhook-${e.id}`}>
                <td className="py-2 font-mono break-all">{e.url}</td>
                <td className="text-xs opacity-70">{e.eventTypes.join(", ")}</td>
                <td>
                  <div>{e.enabled ? "aktiv" : (e.disabledReason ?? "av")}</div>
                  {lastNotified && (
                    <div
                      className="text-[11px] opacity-60 mt-0.5"
                      title={lastNotifiedTitle}
                      data-testid={`text-last-notified-${e.id}`}
                    >
                      sist varslet: {lastNotifiedLabel}
                    </div>
                  )}
                </td>
                <td>
                  <span className={warn ? "text-amber-400 font-semibold" : ""} data-testid={`text-failures-${e.id}`}>{fails}</span>
                  {warn && (
                    <span
                      className="ml-2 text-xs rounded px-1.5 py-0.5 bg-amber-500/15 border border-amber-500/40 text-amber-300"
                      title={`Nær auto-deaktivering ved 10 påfølgende feil (nå ${fails}).`}
                      data-testid={`badge-warn-${e.id}`}
                    >nær broken</span>
                  )}
                </td>
                <td className="space-x-3">
                  <button onClick={() => toggle(e.id, !e.enabled)} className="text-sm underline" data-testid={`button-toggle-${e.id}`}>
                    {e.enabled ? "Deaktiver" : "Aktiver"}
                  </button>
                  <button
                    onClick={() => toggleNotify(e.id, !(e.notifyOnFailure ?? true))}
                    className="text-sm underline"
                    title="Varsel sendes når påfølgende feil passerer 5 og når endpoint auto-deaktiveres ved 10."
                    data-testid={`button-toggle-notify-${e.id}`}
                  >
                    {(e.notifyOnFailure ?? true) ? "Slå av varsel" : "Slå på varsel"}
                  </button>
                  <button onClick={() => remove(e.id)} className="text-sm text-red-400 underline" data-testid={`button-delete-${e.id}`}>Slett</button>
                </td>
              </tr>
              );
            })}
            {rows && rows.length === 0 && <tr><td colSpan={5} className="py-4 opacity-60">Ingen webhook-endepunkter.</td></tr>}
          </tbody>
        </table>
      </Card>
      {showCreate && manifest && (
        <CreateWebhookModal eventTypes={manifest.eventTypes}
          onClose={() => setShowCreate(false)}
          onCreated={(secret) => { setRevealedSecret(secret); setShowCreate(false); load(); }} />
      )}
    </div>
  );
}

function CreateWebhookModal({ eventTypes, onClose, onCreated }: { eventTypes: string[]; onClose: () => void; onCreated: (secret: string) => void }) {
  const [url, setUrl] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const res = await api<{ data: { secret: string } }>("/webhooks", {
        method: "POST",
        body: JSON.stringify({ url, eventTypes: Array.from(picked) }),
      });
      onCreated(res.data.secret);
    } catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-zinc-900 border border-white/10 rounded-lg p-6 w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold mb-4">Nytt webhook-endepunkt</h2>
        <div className="space-y-3">
          <label className="block text-sm">URL
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..."
              className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5 font-mono" data-testid="input-webhook-url" />
          </label>
          <fieldset className="text-sm">
            <legend className="mb-2">Event-typer</legend>
            <div className="grid grid-cols-2 gap-1 max-h-64 overflow-auto p-2 bg-black/20 rounded">
              {eventTypes.map((s) => (
                <label key={s} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={picked.has(s)} onChange={(e) => {
                    const next = new Set(picked); e.target.checked ? next.add(s) : next.delete(s); setPicked(next);
                  }} data-testid={`checkbox-event-${s}`} />
                  <span className="font-mono">{s}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {err && <p className="text-red-400 text-sm">{err}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={onClose} className="px-3 py-1.5 text-sm">Avbryt</button>
            <button onClick={submit} disabled={busy || !url || picked.size === 0}
              className="px-3 py-1.5 text-sm bg-emerald-500/20 border border-emerald-500/40 rounded disabled:opacity-50"
              data-testid="button-submit-webhook">{busy ? "Oppretter…" : "Opprett"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

type DeliveryStats = {
  pending: number; delivered: number; failed: number; dead_letter: number;
  endpoints_near_broken: number;
};

type DeliveryTimeseriesPoint = {
  bucket: string;
  pending: number; delivered: number; failed: number; dead_letter: number;
};

function DeliveriesTab() {
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [stats, setStats] = useState<DeliveryStats | null>(null);
  const [series, setSeries] = useState<DeliveryTimeseriesPoint[] | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const loadStats = () => api<{ data: DeliveryStats }>("/deliveries/stats")
    .then((r) => setStats(r.data)).catch(() => {});
  const loadSeries = () => api<{ data: DeliveryTimeseriesPoint[] }>("/deliveries/stats/timeseries")
    .then((r) => setSeries(r.data)).catch(() => setSeries([]));
  const load = () => {
    const q = statusFilter ? `?status=${statusFilter}` : "";
    return api<{ data: Delivery[] }>(`/deliveries${q}`).then((r) => setRows(r.data));
  };
  useEffect(() => { load().catch(() => setRows([])); }, [statusFilter]);
  // Sanntids-tellere + trend: hent ved mount og poll hvert 15. sekund.
  useEffect(() => {
    loadStats();
    loadSeries();
    const id = setInterval(() => { loadStats(); loadSeries(); }, 15_000);
    return () => clearInterval(id);
  }, []);

  const replay = async (id: string) => {
    await api(`/deliveries/${id}/replay`, { method: "POST" });
    load();
    loadStats();
  };
  const processNow = async () => {
    await api(`/deliveries/process-due`, { method: "POST" });
    load();
    loadStats();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KpiCard accent={accent} label="Pending (24t)" value={String(stats?.pending ?? 0)} testId="kpi-deliveries-pending" />
        <KpiCard accent={accent} label="Levert (24t)" value={String(stats?.delivered ?? 0)} testId="kpi-deliveries-delivered" />
        <KpiCard accent={accent} label="Feilet (24t)" value={String(stats?.failed ?? 0)} testId="kpi-deliveries-failed" />
        <KpiCard accent={accent} label="Dead-letter (24t)" value={String(stats?.dead_letter ?? 0)} testId="kpi-deliveries-dead-letter" />
        <KpiCard accent={accent} label="Endepunkter nær broken" value={String(stats?.endpoints_near_broken ?? 0)} testId="kpi-endpoints-near-broken" />
      </div>
      <div className="flex justify-between items-center gap-3">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="bg-black/40 border border-white/10 rounded px-2 py-1.5 text-sm" data-testid="select-status-filter">
          <option value="">Alle status</option>
          <option value="pending">pending</option>
          <option value="delivered">delivered</option>
          <option value="failed">failed</option>
          <option value="dead_letter">dead_letter</option>
          <option value="discarded">discarded</option>
        </select>
        <button onClick={processNow} className="text-sm rounded border border-white/10 px-3 py-1.5" data-testid="button-process-due">Prosesser køen nå</button>
      </div>
      <Card title="Trend siste 24 timer (pr. time)">
        <div className="h-64 w-full" data-testid="chart-deliveries-timeseries">
          {series && series.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series.map((p) => ({
                ...p,
                label: new Date(p.bucket).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }),
              }))} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="label" stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} stroke="rgba(255,255,255,0.5)" tick={{ fontSize: 11 }} width={36} />
                <RTooltip
                  contentStyle={{ background: "#18181b", border: "1px solid rgba(255,255,255,0.1)", fontSize: 12 }}
                  labelFormatter={(_label, payload) => {
                    const p = payload?.[0]?.payload as DeliveryTimeseriesPoint | undefined;
                    return p ? new Date(p.bucket).toLocaleString("nb-NO") : "";
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="delivered" name="levert" stroke="#34d399" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="pending" name="pending" stroke="#60a5fa" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="failed" name="feilet" stroke="#fbbf24" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="dead_letter" name="dead-letter" stroke="#f87171" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-sm opacity-60">
              {series === null ? "Laster…" : "Ingen leveringer siste 24 timer."}
            </div>
          )}
        </div>
      </Card>
      <Card title="Siste leveringer">
        <table className="w-full text-sm" data-testid="table-deliveries">
          <thead className="opacity-60 text-left">
            <tr><th className="py-2">Tid</th><th>Event</th><th>Status</th><th>Forsøk</th><th>HTTP</th><th>Neste retry</th><th></th></tr>
          </thead>
          <tbody>
            {(rows ?? []).map((d) => (
              <tr key={d.id} className="border-t border-white/5" data-testid={`row-delivery-${d.id}`}>
                <td className="py-2">{new Date(d.created_at).toLocaleString("nb-NO")}</td>
                <td className="font-mono text-xs">{d.event_type}</td>
                <td>{d.status}</td>
                <td>{d.attempt}</td>
                <td>{d.response_code ?? "—"}</td>
                <td>{d.next_retry_at ? new Date(d.next_retry_at).toLocaleString("nb-NO") : "—"}</td>
                <td><button onClick={() => replay(d.id)} className="text-sm underline" data-testid={`button-replay-${d.id}`}>Spill av igjen</button></td>
              </tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={7} className="py-4 opacity-60">Ingen leveringer.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function AuditTab() {
  const [rows, setRows] = useState<Audit[] | null>(null);
  useEffect(() => { api<{ data: Audit[] }>("/audit").then((r) => setRows(r.data)).catch(() => setRows([])); }, []);
  return (
    <Card title="API-audit (siste 100 kall)">
      <table className="w-full text-sm" data-testid="table-audit">
        <thead className="opacity-60 text-left">
          <tr><th className="py-2">Tid</th><th>Metode</th><th>Rute</th><th>Status</th><th>Latens</th><th>IP</th><th>Request-ID</th></tr>
        </thead>
        <tbody>
          {(rows ?? []).map((a) => (
            <tr key={a.id} className="border-t border-white/5" data-testid={`row-audit-${a.id}`}>
              <td className="py-2">{new Date(a.created_at).toLocaleString("nb-NO")}</td>
              <td className="font-mono">{a.method}</td>
              <td className="font-mono text-xs">{a.route}</td>
              <td>{a.status}</td>
              <td>{a.latency_ms} ms</td>
              <td className="text-xs opacity-70">{a.ip ?? "—"}</td>
              <td className="text-xs opacity-70 font-mono">{a.request_id}</td>
            </tr>
          ))}
          {rows && rows.length === 0 && <tr><td colSpan={7} className="py-4 opacity-60">Ingen kall registrert.</td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

function OauthTab({ manifest }: { manifest: Manifest | null }) {
  const [clients, setClients] = useState<OauthClient[] | null>(null);
  const [tokens, setTokens] = useState<OauthToken[] | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [revealed, setRevealed] = useState<{ clientId: string; secret: string | null } | null>(null);

  const loadClients = () => api<{ data: OauthClient[] }>("/oauth-clients").then((r) => setClients(r.data));
  const loadTokens = () => api<{ data: OauthToken[] }>("/oauth-tokens").then((r) => setTokens(r.data));
  useEffect(() => {
    loadClients().catch(() => setClients([]));
    loadTokens().catch(() => setTokens([]));
  }, []);

  const rotate = async (id: string) => {
    if (!confirm("Rotere client_secret? Eksisterende client_credentials-tokens revokeres.")) return;
    const res = await api<{ data: { client_secret: string } }>(`/oauth-clients/${id}/rotate-secret`, { method: "POST" });
    const c = (clients ?? []).find((x) => x.id === id);
    setRevealed({ clientId: c?.clientId ?? "", secret: res.data.client_secret });
    loadClients();
    loadTokens();
  };
  const revoke = async (id: string) => {
    if (!confirm("Revokere OAuth-app? Alle utstedte tokens revokeres.")) return;
    await api(`/oauth-clients/${id}`, { method: "DELETE" });
    loadClients();
    loadTokens();
  };
  const revokeToken = async (id: string) => {
    if (!confirm("Revokere dette token-et?")) return;
    await api(`/oauth-tokens/${id}`, { method: "DELETE" });
    loadTokens();
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm opacity-70">
          OAuth 2.0-apper med authorization_code (+ PKCE), refresh_token og client_credentials.
          Token-prefiks: <code>mco_at_</code>/<code>mco_rt_</code>.
        </p>
        <button onClick={() => setShowCreate(true)}
          className="rounded-md bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-sm"
          data-testid="button-create-oauth-client">Ny OAuth-app</button>
      </div>

      {revealed && (
        <Card title="Hemmelighet — kopier nå (vises ikke igjen)">
          <p className="text-xs opacity-70 mb-2">client_id: <code>{revealed.clientId}</code></p>
          {revealed.secret && (
            <code className="block bg-black/40 p-3 rounded font-mono text-sm break-all" data-testid="text-oauth-secret">
              {revealed.secret}
            </code>
          )}
          <button onClick={() => setRevealed(null)} className="text-sm underline mt-2">Lukk</button>
        </Card>
      )}

      <Card title="Tilkoblede apper">
        <table className="w-full text-sm" data-testid="table-oauth-clients">
          <thead className="opacity-60 text-left">
            <tr>
              <th className="py-2">Navn</th><th>client_id</th><th>Type</th>
              <th>Scopes</th><th>Grants</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {(clients ?? []).map((c) => (
              <tr key={c.id} className="border-t border-white/5" data-testid={`row-oauth-client-${c.id}`}>
                <td className="py-2">{c.name}</td>
                <td className="font-mono text-xs">{c.clientId}</td>
                <td>{c.type}</td>
                <td className="text-xs opacity-70">{c.scopes.join(", ")}</td>
                <td className="text-xs opacity-70">{c.grantTypes.join(", ")}</td>
                <td>{c.revokedAt ? "revokert" : "aktiv"}</td>
                <td className="space-x-3">
                  {!c.revokedAt && c.type === "confidential" && (
                    <button onClick={() => rotate(c.id)} className="text-sm underline"
                      data-testid={`button-rotate-${c.id}`}>Roter secret</button>
                  )}
                  {!c.revokedAt && (
                    <button onClick={() => revoke(c.id)} className="text-sm text-red-400 underline"
                      data-testid={`button-revoke-${c.id}`}>Revoker</button>
                  )}
                </td>
              </tr>
            ))}
            {clients && clients.length === 0 && (
              <tr><td colSpan={7} className="py-4 opacity-60">Ingen OAuth-apper opprettet.</td></tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card title="Aktive tokens (siste 200)">
        <table className="w-full text-sm" data-testid="table-oauth-tokens">
          <thead className="opacity-60 text-left">
            <tr>
              <th className="py-2">App</th><th>Grant</th><th>Scopes</th>
              <th>Utstedt</th><th>Utløper</th><th>Sist brukt</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {(tokens ?? []).map((t) => (
              <tr key={t.id} className="border-t border-white/5" data-testid={`row-oauth-token-${t.id}`}>
                <td className="py-2">{t.client_name}</td>
                <td className="text-xs">{t.grant_type}</td>
                <td className="text-xs opacity-70">{(t.scopes ?? []).join(", ")}</td>
                <td className="text-xs">{new Date(t.created_at).toLocaleString("nb-NO")}</td>
                <td className="text-xs">{t.expires_at ? new Date(t.expires_at).toLocaleString("nb-NO") : "—"}</td>
                <td className="text-xs">{t.last_used_at ? new Date(t.last_used_at).toLocaleString("nb-NO") : "—"}</td>
                <td>{t.revoked_at ? "revokert" : "aktiv"}</td>
                <td>
                  {!t.revoked_at && (
                    <button onClick={() => revokeToken(t.id)} className="text-sm text-red-400 underline"
                      data-testid={`button-revoke-token-${t.id}`}>Revoker</button>
                  )}
                </td>
              </tr>
            ))}
            {tokens && tokens.length === 0 && (
              <tr><td colSpan={8} className="py-4 opacity-60">Ingen tokens utstedt.</td></tr>
            )}
          </tbody>
        </table>
      </Card>

      {showCreate && manifest && (
        <CreateOauthClientModal scopes={manifest.scopes}
          onClose={() => setShowCreate(false)}
          onCreated={(clientId, secret) => { setRevealed({ clientId, secret }); setShowCreate(false); loadClients(); }} />
      )}
    </div>
  );
}

function CreateOauthClientModal({ scopes, onClose, onCreated }:
  { scopes: string[]; onClose: () => void; onCreated: (clientId: string, secret: string | null) => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<"public" | "confidential">("confidential");
  const [redirectUris, setRedirectUris] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [grants, setGrants] = useState<Set<string>>(new Set(["authorization_code", "refresh_token"]));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const body = {
        name, description: description || undefined, type,
        redirectUris: redirectUris.split(/\s+/).map((s) => s.trim()).filter(Boolean),
        scopes: Array.from(picked),
        grantTypes: Array.from(grants),
      };
      const res = await api<{ data: { client_id: string; client_secret: string | null } }>("/oauth-clients", {
        method: "POST", body: JSON.stringify(body),
      });
      onCreated(res.data.client_id, res.data.client_secret);
    } catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };

  const toggleSet = (s: Set<string>, v: string, on: boolean, setter: (n: Set<string>) => void) => {
    const next = new Set(s); on ? next.add(v) : next.delete(v); setter(next);
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-zinc-900 border border-white/10 rounded-lg p-6 w-full max-w-xl max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold mb-4">Ny OAuth-app</h2>
        <div className="space-y-3">
          <label className="block text-sm">Navn
            <input value={name} onChange={(e) => setName(e.target.value)}
              className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5"
              data-testid="input-oauth-name" />
          </label>
          <label className="block text-sm">Beskrivelse
            <input value={description} onChange={(e) => setDescription(e.target.value)}
              className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5"
              data-testid="input-oauth-description" />
          </label>
          <label className="block text-sm">Type
            <select value={type} onChange={(e) => setType(e.target.value as "public" | "confidential")}
              className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5"
              data-testid="select-oauth-type">
              <option value="confidential">confidential (server-til-server, har secret)</option>
              <option value="public">public (mobil/SPA, kun PKCE)</option>
            </select>
          </label>
          <label className="block text-sm">Redirect-URI-er (whitespace-separert)
            <textarea value={redirectUris} onChange={(e) => setRedirectUris(e.target.value)}
              className="w-full mt-1 bg-black/40 border border-white/10 rounded px-2 py-1.5 font-mono text-xs"
              rows={3} placeholder="https://app.example.com/oauth/callback"
              data-testid="input-oauth-redirect" />
          </label>
          <fieldset className="text-sm">
            <legend className="mb-2">Grant-typer</legend>
            <div className="flex flex-wrap gap-3">
              {(["authorization_code", "refresh_token", "client_credentials"]).map((g) => (
                <label key={g} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={grants.has(g)}
                    onChange={(e) => toggleSet(grants, g, e.target.checked, setGrants)}
                    data-testid={`checkbox-grant-${g}`} />
                  <span className="font-mono">{g}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="text-sm">
            <legend className="mb-2">Scopes</legend>
            <div className="grid grid-cols-2 gap-1 max-h-48 overflow-auto p-2 bg-black/20 rounded">
              {scopes.map((s) => (
                <label key={s} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={picked.has(s)}
                    onChange={(e) => toggleSet(picked, s, e.target.checked, setPicked)}
                    data-testid={`checkbox-scope-${s}`} />
                  <span className="font-mono">{s}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {err && <p className="text-red-400 text-sm">{err}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={onClose} className="px-3 py-1.5 text-sm">Avbryt</button>
            <button onClick={submit} disabled={busy || !name || picked.size === 0 || grants.size === 0}
              className="px-3 py-1.5 text-sm bg-emerald-500/20 border border-emerald-500/40 rounded disabled:opacity-50"
              data-testid="button-submit-oauth">{busy ? "Oppretter…" : "Opprett"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
