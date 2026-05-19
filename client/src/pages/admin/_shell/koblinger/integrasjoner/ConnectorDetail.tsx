import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "./ui";
import {
  api,
  type AvailableConnector,
  type InboxItem,
  type InboxPage,
  type InboxStatusFilter,
  type InstalledConnector,
  type MappingHealthRow,
  type SecretSummary,
  type WebhookMapping,
} from "./types";
import { formatJson } from "./formatters";
import { ConfigFieldInput } from "./ConfigFieldInput";
import { MappingEditor } from "./MappingEditor";
import { EntityActivityHistory } from "@/components/admin/EntityActivityHistory";

import { useTranslation } from "react-i18next";
export function ConnectorDetail({ connector, schema }: { connector: InstalledConnector; schema: AvailableConnector }) {
  const qc = useQueryClient();
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, unknown>>(connector.config);
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  // Task #511 — utvidet inbox-rad viser rå JSON-payload + headers, og en
  // copy-knapp slik at admin kan diagnostisere webhook-feil uten å gå via
  // databasen.
  const [expandedInboxId, setExpandedInboxId] = useState<string | null>(null);
  const [inboxCopyState, setInboxCopyState] = useState<Record<string, "copied" | "error">>({});
  // Task #969 / #1630 — filtre på status og event-type i per-connector inbox-listen.
  // Filtrene sendes som query-parametre til serveren slik at vi finner
  // historiske rader, ikke bare de 100 nyeste. "Last flere" blar bakover
  // i tid via createdAt-cursor.
  const [inboxStatusFilter, setInboxStatusFilter] = useState<InboxStatusFilter>("all");
  const [inboxEventTypeFilter, setInboxEventTypeFilter] = useState<string>("");
  // Debounce event-type-filteret slik at vi ikke trigger en ny kall pr.
  // tastetrykk. Vi venter 300ms på inaktivitet før vi sender det til
  // serveren — statusfilteret går rett gjennom siden det er en select.
  const debouncedEventType = useDebouncedValue(inboxEventTypeFilter.trim(), 300);

  async function copyInboxPayload(item: InboxItem) {
    const text = formatJson(item.rawPayload);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setInboxCopyState((s) => ({ ...s, [item.id]: "copied" }));
    } catch {
      setInboxCopyState((s) => ({ ...s, [item.id]: "error" }));
    }
    window.setTimeout(() => {
      setInboxCopyState((s) => {
        const next = { ...s };
        delete next[item.id];
        return next;
      });
    }, 1500);
  }

  const secretsQ = useQuery<{ secrets: SecretSummary[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/secrets`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/secrets`),
  });
  const mappingsQ = useQuery<{ mappings: WebhookMapping[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/mappings`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/mappings`),
  });
  const mappingHealthQ = useQuery<{ totalInbox: number; health: MappingHealthRow[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/mappings/health`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/mappings/health`),
    // Drift-tall — refresh hvert 30s slik at admin ser nye webhooks "live".
    refetchInterval: 30_000,
  });
  const inboxPageSize = 100;
  const inboxQ = useInfiniteQuery<InboxPage>({
    queryKey: [
      `/api/admin/connectors/${connector.id}/inbox`,
      { status: inboxStatusFilter, eventType: debouncedEventType },
    ],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set("limit", String(inboxPageSize));
      if (inboxStatusFilter !== "all") params.set("status", inboxStatusFilter);
      if (debouncedEventType) params.set("eventType", debouncedEventType);
      if (pageParam) params.set("before", pageParam as string);
      return api<InboxPage>(`/api/admin/connectors/${connector.id}/inbox?${params.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
  const inboxRows = useMemo<InboxItem[]>(
    () => inboxQ.data?.pages.flatMap((p) => p.inbox) ?? [],
    [inboxQ.data],
  );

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
    <Card title={`Detaljer · ${connector.displayName ?? connector.provider}`}>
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
          >{"Lagre konfig"}</button>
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
                >{"Lagre"}</button>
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
          <MappingEditor
            connectorId={connector.id}
            mappings={mappingsQ.data?.mappings ?? []}
            health={mappingHealthQ.data?.health ?? []}
            totalInbox={mappingHealthQ.data?.totalInbox ?? 0}
            inbox={inboxRows}
          />
        ) : null}

        {/* Inbox */}
        {schema.supportsWebhooks ? (
          <ConnectorInboxSection
            inbox={inboxRows}
            statusFilter={inboxStatusFilter}
            setStatusFilter={setInboxStatusFilter}
            eventTypeFilter={inboxEventTypeFilter}
            setEventTypeFilter={setInboxEventTypeFilter}
            expandedInboxId={expandedInboxId}
            setExpandedInboxId={setExpandedInboxId}
            inboxCopyState={inboxCopyState}
            copyInboxPayload={copyInboxPayload}
            isLoading={inboxQ.isLoading}
            isFetching={inboxQ.isFetching}
            hasNextPage={!!inboxQ.hasNextPage}
            fetchNextPage={() => inboxQ.fetchNextPage()}
            isFetchingNextPage={inboxQ.isFetchingNextPage}
          />
        ) : null}

        {/* Task #2285 — innebygd "Historikk" som henter samlet
            hendelses-strøm fra /api/admin/activity for denne connectoren. */}
        <div style={{ marginTop: 8, paddingTop: 12, borderTop: "1px solid #1f2d3d" }} data-testid="panel-connector-historikk">
          <h4 style={{ margin: "0 0 8px" }}>Historikk</h4>
          <div style={{ background: "#fff", color: "#1e293b", borderRadius: 6, padding: 12 }}>
            <EntityActivityHistory
              entityType="connector"
              entityId={connector.id}
              testIdPrefix="connector-historikk"
            />
          </div>
        </div>
      </div>
    </Card>
  );
}

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

function ConnectorInboxSection({
  inbox,
  statusFilter,
  setStatusFilter,
  eventTypeFilter,
  setEventTypeFilter,
  expandedInboxId,
  setExpandedInboxId,
  inboxCopyState,
  copyInboxPayload,
  isLoading,
  isFetching,
  hasNextPage,
  fetchNextPage,
  isFetchingNextPage,
}: {
  inbox: InboxItem[];
  statusFilter: InboxStatusFilter;
  setStatusFilter: (v: InboxStatusFilter) => void;
  eventTypeFilter: string;
  setEventTypeFilter: (v: string) => void;
  expandedInboxId: string | null;
  setExpandedInboxId: (id: string | null) => void;
  inboxCopyState: Record<string, "copied" | "error">;
  copyInboxPayload: (item: InboxItem) => void;
  isLoading: boolean;
  isFetching: boolean;
  hasNextPage: boolean;
  fetchNextPage: () => void;
  isFetchingNextPage: boolean;
}) {
  // Task #1630 — server-side filtrering: vi viser radene serveren
  // returnerer (allerede status/event-type-filtrert) uten å re-filtrere
  // klient-side. Det betyr at "Last flere" kan dra historiske rader for
  // valgt filter, ikke bare innenfor de 100 nyeste.
  const eventTypeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const it of inbox) {
      if (it.eventType) set.add(it.eventType);
    }
    return Array.from(set).sort();
  }, [inbox]);

  const counts = useMemo(() => {
    const byStatus: Record<string, number> = {};
    for (const r of inbox) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    return byStatus;
  }, [inbox]);

  const hasActiveFilter = statusFilter !== "all" || eventTypeFilter.trim() !== "";

  return (
    <div>
      <h4 style={{ margin: "0 0 8px" }}>Webhook-innboks</h4>
      <div
        data-testid="filters-connector-inbox"
        style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}
      >
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <span style={{ opacity: 0.75 }}>Status:</span>
          <select
            data-testid="select-connector-inbox-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as InboxStatusFilter)}
            style={{ padding: 4, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 12 }}
          >
            <option value="all">Alle</option>
            <option value="pending">pending</option>
            <option value="processing">processing</option>
            <option value="processed">processed</option>
            <option value="failed">failed</option>
            <option value="dead">dead</option>
          </select>
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <span style={{ opacity: 0.75 }}>Event-type:</span>
          <input
            data-testid="input-connector-inbox-event-type-filter"
            type="text"
            list="connector-inbox-event-type-options"
            value={eventTypeFilter}
            onChange={(e) => setEventTypeFilter(e.target.value)}
            placeholder="alle"
            style={{ padding: 4, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 12, minWidth: 200 }}
          />
          <datalist id="connector-inbox-event-type-options">
            {eventTypeOptions.map((ev) => (
              <option key={ev} value={ev} />
            ))}
          </datalist>
        </label>
        {hasActiveFilter ? (
          <button
            type="button"
            data-testid="button-connector-inbox-clear-filters"
            onClick={() => {
              setStatusFilter("all");
              setEventTypeFilter("");
            }}
            style={{ padding: "4px 8px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#0a1218", color: "#cde3ee", fontSize: 11, cursor: "pointer" }}
          >Nullstill</button>
        ) : null}
        <span
          data-testid="text-connector-inbox-summary"
          style={{ marginLeft: "auto", fontSize: 12, opacity: 0.75 }}
        >
          {inbox.length} rader{hasNextPage ? "+" : ""}
          {Object.keys(counts).length > 0 ? (
            <> · {Object.entries(counts).map(([s, n]) => `${s}: ${n}`).join(" · ")}</>
          ) : null}
          {isFetching && !isFetchingNextPage ? <> · oppdaterer…</> : null}
        </span>
      </div>
      <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
        {inbox.map((it) => {
                const isExpanded = expandedInboxId === it.id;
                const copyState = inboxCopyState[it.id];
                const hasHeaders = it.rawHeaders && Object.keys(it.rawHeaders).length > 0;
                return (
                  <div key={it.id} data-testid={`row-inbox-${it.id}`} style={{ background: "#0e1620", borderRadius: 4 }}>
                    <div style={{ display: "flex", gap: 12, padding: 6, alignItems: "center" }}>
                      <button
                        type="button"
                        data-testid={`button-inbox-toggle-${it.id}`}
                        onClick={() => setExpandedInboxId(isExpanded ? null : it.id)}
                        title={isExpanded ? "Skjul detaljer" : "Vis detaljer"}
                        style={{
                          width: 22, height: 22, padding: 0,
                          border: "1px solid #2d4a5e", background: "#0a1218",
                          color: "#cde3ee", borderRadius: 3, cursor: "pointer",
                          fontSize: 11, lineHeight: "20px", textAlign: "center",
                        }}
                      >{isExpanded ? "▾" : "▸"}</button>
                      <span style={{ width: 90 }}>{it.status}</span>
                      <span style={{ width: 200, opacity: 0.8 }}>{it.eventType ?? "—"}</span>
                      <span style={{ flex: 1, opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.lastError ?? undefined}>{it.lastError ?? ""}</span>
                      <span>retries: {it.retries}</span>
                    </div>
                    {isExpanded ? (
                      <div
                        data-testid={`detail-inbox-${it.id}`}
                        style={{ padding: "8px 8px 12px", display: "grid", gap: 8, borderTop: "1px solid #1f2d3d" }}
                      >
                        {it.lastError ? (
                          <div>
                            <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Feilmelding</div>
                            <pre
                              data-testid={`pre-inbox-error-${it.id}`}
                              style={{
                                margin: 0, padding: 8, background: "#1a0e0e", border: "1px solid #3a1414",
                                color: "#eecdcd", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                                maxHeight: 160, overflow: "auto",
                              }}
                            >{it.lastError}</pre>
                          </div>
                        ) : null}
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
                            <div style={{ fontSize: 11, opacity: 0.6 }}>
                              {"Rå payload"} {it.externalEventId ? `(external_event_id: ${it.externalEventId})` : ""}
                            </div>
                            <button
                              type="button"
                              data-testid={`button-copy-inbox-payload-${it.id}`}
                              onClick={() => copyInboxPayload(it)}
                              disabled={it.rawPayload === undefined || it.rawPayload === null}
                              style={{
                                padding: "3px 8px", border: "1px solid #2d4a5e",
                                background: copyState === "copied" ? "#143a14" : copyState === "error" ? "#3a1414" : "#143047",
                                color: "#cde3ee", borderRadius: 3, fontSize: 11, cursor: "pointer",
                              }}
                            >
                              {copyState === "copied" ? "Kopiert ✓" : copyState === "error" ? "Feil ✗" : "Kopier payload"}
                            </button>
                          </div>
                          <pre
                            data-testid={`pre-inbox-payload-${it.id}`}
                            style={{
                              margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                              color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                              maxHeight: 320, overflow: "auto", fontFamily: "monospace",
                            }}
                          >{formatJson(it.rawPayload)}</pre>
                        </div>
                        <div>
                          <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Headers</div>
                          {hasHeaders ? (
                            <pre
                              data-testid={`pre-inbox-headers-${it.id}`}
                              style={{
                                margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                                color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                                maxHeight: 160, overflow: "auto", fontFamily: "monospace",
                              }}
                            >{formatJson(it.rawHeaders)}</pre>
                          ) : (
                            <span data-testid={`text-inbox-headers-empty-${it.id}`} style={{ fontSize: 11, opacity: 0.5 }}>
                              Ingen headers lagret for denne hendelsen.
                            </span>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
        })}
        {isLoading ? (
          <span data-testid="text-connector-inbox-loading" style={{ opacity: 0.6 }}>Laster…</span>
        ) : inbox.length === 0 ? (
          hasActiveFilter ? (
            <span data-testid="text-connector-inbox-no-match" style={{ opacity: 0.6 }}>Ingen rader matcher valgte filter.</span>
          ) : (
            <span data-testid="text-connector-inbox-empty" style={{ opacity: 0.6 }}>{"Ingen mottatte events ennå."}</span>
          )
        ) : null}
        {hasNextPage ? (
          <button
            type="button"
            data-testid="button-connector-inbox-load-more"
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            style={{
              marginTop: 6,
              padding: "6px 12px",
              borderRadius: 4,
              border: "1px solid #2d4a5e",
              background: "#143047",
              color: "#cde3ee",
              fontSize: 12,
              cursor: isFetchingNextPage ? "default" : "pointer",
              alignSelf: "start",
            }}
          >
            {isFetchingNextPage ? "Laster flere…" : "Last flere"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
