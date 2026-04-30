// Task #481 — Integrasjoner. Universell admin-flate for connector-fundamentet.
// Lister alle registrerte connectors fra base-registry-en, viser installerte
// instanser, lar admin lagre konfig + secrets (kryptert via SecretStore),
// kjøre "Test tilkobling" og redigere webhook-mappinger (JSONPath → intern
// event-type/feltsti).

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, StatusPill, koblingerNav } from "./_shell";
import { ErrorBanner, LoadingPanel } from "./_states";

const accent = ACCENTS.cyan;

// ---------- Backend-typer (speil av server/services/connectors/) ----------
type ConnectorKind =
  | "accounting" | "payment" | "email" | "sms" | "crm"
  | "shipping" | "email_marketing" | "notification" | "data" | "esign" | "storage";

interface ConnectorField {
  key: string;
  label: string;
  type: "text" | "password" | "secret" | "select" | "boolean" | "number" | "json";
  required: boolean;
  helpText?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  isSecret?: boolean;
}

interface AvailableConnector {
  kind: ConnectorKind;
  provider: string;
  displayName: string;
  description: string;
  category?: string;
  supportsWebhooks: boolean;
  supportsTest: boolean;
  requiredConfigFields: ConnectorField[];
}

interface InstalledConnector {
  id: string;
  frontId: string | null;
  kind: ConnectorKind;
  provider: string;
  displayName: string | null;
  status: "inactive" | "active" | "error" | "pending_test";
  config: Record<string, unknown>;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
}

interface SecretSummary { key: string; lastRotatedAt: string; preview: string; }

interface WebhookMapping {
  id: string;
  connectorId: string;
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: string;
  isActive: boolean;
}

interface InboxItem {
  id: string;
  status: string;
  retries: number;
  eventType: string | null;
  externalEventId: string | null;
  lastError: string | null;
  createdAt: string;
}

const KIND_LABEL: Record<ConnectorKind, string> = {
  accounting: "Regnskap",
  payment: "Betaling",
  email: "E-post (transaksjon)",
  sms: "SMS",
  crm: "CRM",
  shipping: "Frakt",
  email_marketing: "E-post-marketing",
  notification: "Varsler",
  data: "Data / analyse",
  esign: "E-signering",
  storage: "Lagring",
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export function Integrasjoner() {
  const qc = useQueryClient();
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);

  const availableQ = useQuery<{ connectors: AvailableConnector[] }>({
    queryKey: ["/api/admin/connectors/available"],
    queryFn: () => api("/api/admin/connectors/available"),
  });
  const installedQ = useQuery<{ installed: InstalledConnector[] }>({
    queryKey: ["/api/admin/connectors/installed"],
    queryFn: () => api("/api/admin/connectors/installed"),
  });

  const installM = useMutation({
    mutationFn: (body: { kind: string; provider: string; displayName: string }) =>
      api("/api/admin/connectors/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  const grouped = useMemo(() => {
    const out = new Map<string, AvailableConnector[]>();
    for (const c of availableQ.data?.connectors ?? []) {
      const key = c.category ?? KIND_LABEL[c.kind];
      const arr = out.get(key) ?? [];
      arr.push(c);
      out.set(key, arr);
    }
    return Array.from(out.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [availableQ.data]);

  const selectedRow = installedQ.data?.installed.find((i) => i.id === selectedConnectorId) ?? null;
  const selectedAvailable = selectedRow
    ? availableQ.data?.connectors.find((c) => c.kind === selectedRow.kind && c.provider === selectedRow.provider) ?? null
    : null;

  return (
    <NerveShell title="Integrasjoner" hub="koblinger" nav={koblingerNav("integrasjoner")} accent={accent}>
      <div style={{ display: "grid", gap: 16 }} data-testid="page-integrasjoner">
        {availableQ.isError ? <ErrorBanner message="Kunne ikke laste connector-katalog." /> : null}
        {availableQ.isLoading ? <LoadingPanel label="Laster connectors…" /> : null}

        {/* ---------- Installerte ---------- */}
        <Card title="Installerte" accent={accent}>
          <div style={{ display: "grid", gap: 8 }}>
            {(installedQ.data?.installed ?? []).map((row) => (
              <button
                key={row.id}
                onClick={() => setSelectedConnectorId(row.id)}
                data-testid={`row-installed-${row.id}`}
                style={{
                  textAlign: "left", display: "flex", justifyContent: "space-between",
                  padding: "10px 12px", borderRadius: 6,
                  background: row.id === selectedConnectorId ? "#1a2a35" : "#0e1620",
                  border: "1px solid #1f2d3d", color: "#cde3ee", cursor: "pointer",
                }}
              >
                <span>
                  <strong>{row.displayName ?? row.provider}</strong>
                  <span style={{ marginLeft: 8, opacity: 0.7 }}>{KIND_LABEL[row.kind]} · {row.provider}</span>
                </span>
                <StatusPill tone={row.status === "active" ? "ok" : row.status === "error" ? "crit" : "warn"}>
                  {row.status}
                </StatusPill>
              </button>
            ))}
            {(installedQ.data?.installed ?? []).length === 0 ? (
              <span style={{ opacity: 0.6 }}>Ingen connectors installert ennå.</span>
            ) : null}
          </div>
        </Card>

        {/* ---------- Detalj-panel ---------- */}
        {selectedRow && selectedAvailable ? (
          <ConnectorDetail key={selectedRow.id} connector={selectedRow} schema={selectedAvailable} />
        ) : null}

        {/* ---------- Katalog ---------- */}
        {grouped.map(([category, items]) => (
          <Card key={category} title={category} accent={accent}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
              {items.map((c) => (
                <div
                  key={`${c.kind}:${c.provider}`}
                  data-testid={`card-available-${c.kind}-${c.provider}`}
                  style={{ padding: 12, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 6 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{c.displayName}</strong>
                    {c.supportsWebhooks ? <StatusPill tone="ok">webhooks</StatusPill> : null}
                  </div>
                  <p style={{ margin: "8px 0 12px", opacity: 0.75, fontSize: 13 }}>{c.description}</p>
                  <button
                    data-testid={`button-install-${c.kind}-${c.provider}`}
                    onClick={() => installM.mutate({ kind: c.kind, provider: c.provider, displayName: c.displayName })}
                    disabled={installM.isPending}
                    style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", cursor: "pointer" }}
                  >Installer</button>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </NerveShell>
  );
}

// ------------------------------------------------------------------
// ConnectorDetail — konfig-form (fra requiredConfigFields), secrets,
// test-knapp, og mapping-editor.
// ------------------------------------------------------------------
function ConnectorDetail({ connector, schema }: { connector: InstalledConnector; schema: AvailableConnector }) {
  const qc = useQueryClient();
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, unknown>>(connector.config);
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});

  const secretsQ = useQuery<{ secrets: SecretSummary[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/secrets`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/secrets`),
  });
  const mappingsQ = useQuery<{ mappings: WebhookMapping[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/mappings`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/mappings`),
  });
  const inboxQ = useQuery<{ inbox: InboxItem[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/inbox`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/inbox`),
  });

  const saveConfigM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connector.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: configDraft }),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  const saveSecretM = useMutation({
    mutationFn: ({ key, value }: { key: string; value: string }) =>
      api(`/api/admin/connectors/${connector.id}/secrets/${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connector.id}/secrets`] }),
  });

  const testM = useMutation({
    mutationFn: () => api<{ ok: boolean; message: string }>(`/api/admin/connectors/${connector.id}/test`, { method: "POST" }),
    onSuccess: (r) => { setTestResult(r); qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }); },
    onError: () => setTestResult({ ok: false, message: "Test feilet (uventet)" }),
  });

  const uninstallM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connector.id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  return (
    <Card title={`Detaljer · ${connector.displayName ?? connector.provider}`} accent={accent}>
      <div style={{ display: "grid", gap: 12 }} data-testid={`detail-connector-${connector.id}`}>
        {/* Konfig-form */}
        <div>
          <h4 style={{ margin: "0 0 8px" }}>Konfig</h4>
          {schema.requiredConfigFields.filter((f) => !f.isSecret).map((f) => (
            <ConfigFieldInput
              key={f.key}
              field={f}
              value={configDraft[f.key]}
              onChange={(v) => setConfigDraft((d) => ({ ...d, [f.key]: v }))}
            />
          ))}
          <button
            data-testid="button-save-config"
            onClick={() => saveConfigM.mutate()}
            disabled={saveConfigM.isPending}
            style={{ marginTop: 8, padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee" }}
          >Lagre konfig</button>
        </div>

        {/* Secrets */}
        <div>
          <h4 style={{ margin: "0 0 8px" }}>Hemmeligheter (krypteres)</h4>
          {schema.requiredConfigFields.filter((f) => f.isSecret).map((f) => {
            const existing = secretsQ.data?.secrets.find((s) => s.key === f.key);
            return (
              <div key={f.key} style={{ display: "grid", gridTemplateColumns: "200px 1fr auto", gap: 8, alignItems: "center", marginBottom: 6 }}>
                <label>{f.label}</label>
                <input
                  type="password"
                  data-testid={`input-secret-${f.key}`}
                  placeholder={existing ? existing.preview : "skriv inn ny verdi"}
                  value={secretDrafts[f.key] ?? ""}
                  onChange={(e) => setSecretDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                  style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}
                />
                <button
                  data-testid={`button-save-secret-${f.key}`}
                  onClick={() => {
                    const v = secretDrafts[f.key];
                    if (v) saveSecretM.mutate({ key: f.key, value: v }, { onSuccess: () => setSecretDrafts((d) => ({ ...d, [f.key]: "" })) });
                  }}
                  style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee" }}
                >Lagre</button>
              </div>
            );
          })}
        </div>

        {/* Test + uninstall */}
        <div style={{ display: "flex", gap: 8 }}>
          {schema.supportsTest ? (
            <button
              data-testid="button-test-connection"
              onClick={() => testM.mutate()}
              disabled={testM.isPending}
              style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee" }}
            >Test tilkobling</button>
          ) : null}
          <button
            data-testid="button-uninstall"
            onClick={() => { if (confirm("Avinstaller denne connectoren?")) uninstallM.mutate(); }}
            style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #5e2d2d", background: "#3a1414", color: "#eecdcd" }}
          >Avinstaller</button>
          {testResult ? (
            <span data-testid="text-test-result" style={{ color: testResult.ok ? "#7be07b" : "#ef9c9c" }}>
              {testResult.ok ? "✓" : "✗"} {testResult.message}
            </span>
          ) : null}
        </div>

        {/* Mapping-editor (kun for connectors med webhooks) */}
        {schema.supportsWebhooks ? (
          <MappingEditor connectorId={connector.id} mappings={mappingsQ.data?.mappings ?? []} />
        ) : null}

        {/* Inbox */}
        {schema.supportsWebhooks ? (
          <div>
            <h4 style={{ margin: "0 0 8px" }}>Webhook-innboks (siste 100)</h4>
            <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
              {(inboxQ.data?.inbox ?? []).map((it) => (
                <div key={it.id} data-testid={`row-inbox-${it.id}`} style={{ display: "flex", gap: 12, padding: 6, background: "#0e1620", borderRadius: 4 }}>
                  <span style={{ width: 90 }}>{it.status}</span>
                  <span style={{ width: 200, opacity: 0.8 }}>{it.eventType ?? "—"}</span>
                  <span style={{ flex: 1, opacity: 0.6 }}>{it.lastError ?? ""}</span>
                  <span>retries: {it.retries}</span>
                </div>
              ))}
              {(inboxQ.data?.inbox ?? []).length === 0 ? <span style={{ opacity: 0.6 }}>Ingen mottatte events ennå.</span> : null}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function ConfigFieldInput({ field, value, onChange }: {
  field: ConnectorField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const inputStyle = { padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, width: "100%" } as const;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 8, alignItems: "center", marginBottom: 6 }}>
      <label title={field.helpText}>{field.label}{field.required ? " *" : ""}</label>
      {field.type === "select" && field.options ? (
        <select
          data-testid={`select-config-${field.key}`}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        >
          <option value="">— velg —</option>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === "boolean" ? (
        <input
          type="checkbox"
          data-testid={`checkbox-config-${field.key}`}
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
      ) : field.type === "json" ? (
        <textarea
          data-testid={`textarea-config-${field.key}`}
          value={typeof value === "string" ? value : value ? JSON.stringify(value, null, 2) : ""}
          onChange={(e) => onChange(e.target.value)}
          rows={5}
          style={{ ...inputStyle, fontFamily: "monospace" }}
        />
      ) : (
        <input
          type="text"
          data-testid={`input-config-${field.key}`}
          value={String(value ?? "")}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        />
      )}
    </div>
  );
}

function MappingEditor({ connectorId, mappings }: { connectorId: string; mappings: WebhookMapping[] }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState({ sourceEventType: "*", sourcePath: "$.", targetEvent: "", transform: "identity" });

  const createM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connectorId}/mappings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, isActive: true }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      setDraft({ sourceEventType: "*", sourcePath: "$.", targetEvent: "", transform: "identity" });
    },
  });
  const deleteM = useMutation({
    mutationFn: (id: string) => api(`/api/admin/connectors/mappings/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] }),
  });

  return (
    <div>
      <h4 style={{ margin: "0 0 8px" }}>Webhook-mappinger (JSONPath → intern event)</h4>
      <div style={{ display: "grid", gap: 4, marginBottom: 8 }}>
        {mappings.map((m) => (
          <div key={m.id} data-testid={`row-mapping-${m.id}`} style={{ display: "grid", gridTemplateColumns: "180px 1fr 1fr 120px auto", gap: 8, fontSize: 12, padding: 6, background: "#0e1620", borderRadius: 4 }}>
            <span>{m.sourceEventType}</span>
            <code>{m.sourcePath}</code>
            <code>→ {m.targetEvent}</code>
            <span>{m.transform}</span>
            <button data-testid={`button-delete-mapping-${m.id}`} onClick={() => deleteM.mutate(m.id)} style={{ padding: "2px 8px", border: "1px solid #5e2d2d", background: "#3a1414", color: "#eecdcd", borderRadius: 3 }}>Slett</button>
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "180px 1fr 1fr 120px auto", gap: 8 }}>
        <input data-testid="input-mapping-source-event" placeholder="event-type (* = alle)" value={draft.sourceEventType} onChange={(e) => setDraft((d) => ({ ...d, sourceEventType: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
        <input data-testid="input-mapping-source-path" placeholder="$.data.email_id" value={draft.sourcePath} onChange={(e) => setDraft((d) => ({ ...d, sourcePath: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
        <input data-testid="input-mapping-target" placeholder="order.created.id" value={draft.targetEvent} onChange={(e) => setDraft((d) => ({ ...d, targetEvent: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
        <select data-testid="select-mapping-transform" value={draft.transform} onChange={(e) => setDraft((d) => ({ ...d, transform: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}>
          <option value="identity">identity</option>
          <option value="uppercase">uppercase</option>
          <option value="lowercase">lowercase</option>
          <option value="trim">trim</option>
          <option value="to_int">to_int</option>
          <option value="to_bool">to_bool</option>
          <option value="iso_date">iso_date</option>
        </select>
        <button data-testid="button-add-mapping" onClick={() => createM.mutate()} disabled={!draft.targetEvent} style={{ padding: "6px 12px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 4 }}>Legg til</button>
      </div>
    </div>
  );
}

export default Integrasjoner;
