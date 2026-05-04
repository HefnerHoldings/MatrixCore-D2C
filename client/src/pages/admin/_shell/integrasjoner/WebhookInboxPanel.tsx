// Task #490 — WebhookInboxPanel: global oversikt over alle innkomne
// webhooks på tvers av connectors. Filter på connector og status,
// utvidbar rad for rå payload + last_error, "Prøv igjen"-knapp.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, StatusPill } from "./ui";
import { ErrorBanner, LoadingPanel } from "../_states";
import {
  api,
  type InboxItem,
  type InboxStatusFilter,
  type InstalledConnector,
} from "./types";
import { formatJson } from "./formatters";

export function WebhookInboxPanel({ installed, installedById }: {
  installed: InstalledConnector[];
  installedById: Map<string, InstalledConnector>;
}) {
  const qc = useQueryClient();
  const [connectorFilter, setConnectorFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<InboxStatusFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replayResult, setReplayResult] = useState<Record<string, { ok: boolean; message: string }>>({});

  const queryKey = ["/api/admin/connectors/inbox", { connectorId: connectorFilter, status: statusFilter }];
  const inboxQ = useQuery<{ inbox: InboxItem[] }>({
    queryKey,
    queryFn: () => {
      const params = new URLSearchParams();
      if (connectorFilter) params.set("connectorId", connectorFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      const qs = params.toString();
      return api(`/api/admin/connectors/inbox${qs ? `?${qs}` : ""}`);
    },
  });

  const replayM = useMutation({
    mutationFn: (inboxId: string) =>
      api<{ status: "processed" | "failed" | "dead" }>(`/api/admin/connectors/inbox/${inboxId}/replay`, { method: "POST" }),
    onSuccess: (res, inboxId) => {
      setReplayResult((prev) => ({
        ...prev,
        [inboxId]: { ok: res.status === "processed", message: `Resultat: ${res.status}` },
      }));
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/inbox"] });
    },
    onError: (_err, inboxId) => {
      setReplayResult((prev) => ({ ...prev, [inboxId]: { ok: false, message: "Replay feilet" } }));
    },
  });

  const rows = inboxQ.data?.inbox ?? [];
  const counts = useMemo(() => {
    const byStatus: Record<string, number> = {};
    for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    return byStatus;
  }, [rows]);

  return (
    <Card title="Webhook-innboks (på tvers av connectors)">
      <div style={{ display: "grid", gap: 12 }} data-testid="panel-webhook-inbox">
        {/* Filter-rad */}
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            <span style={{ opacity: 0.75 }}>Connector:</span>
            <select
              data-testid="select-inbox-connector-filter"
              value={connectorFilter}
              onChange={(e) => setConnectorFilter(e.target.value)}
              style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}
            >
              <option value="">Alle</option>
              {installed.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.displayName ?? i.provider} ({i.provider})
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            <span style={{ opacity: 0.75 }}>Status:</span>
            <select
              data-testid="select-inbox-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as InboxStatusFilter)}
              style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}
            >
              <option value="all">Alle</option>
              <option value="pending">pending</option>
              <option value="processing">processing</option>
              <option value="processed">processed</option>
              <option value="failed">failed</option>
              <option value="dead">dead</option>
            </select>
          </label>
          <button
            data-testid="button-inbox-refresh"
            onClick={() => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/inbox"] })}
            style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", cursor: "pointer" }}
          >Oppdater</button>
          <span data-testid="text-inbox-summary" style={{ marginLeft: "auto", fontSize: 12, opacity: 0.75 }}>
            {rows.length} rader
            {Object.keys(counts).length > 0 ? (
              <> · {Object.entries(counts).map(([s, n]) => `${s}: ${n}`).join(" · ")}</>
            ) : null}
          </span>
        </div>

        {inboxQ.isLoading ? <LoadingPanel label="Laster webhook-innboks…" /> : null}
        {inboxQ.isError ? <ErrorBanner detail="Kunne ikke laste webhook-innboks." /> : null}

        {/* Rad-liste */}
        <div style={{ display: "grid", gap: 4 }}>
          {/* Header */}
          <div style={{
            display: "grid",
            gridTemplateColumns: "100px 180px 200px 1fr 60px 140px 110px",
            gap: 8, padding: "6px 8px", fontSize: 11, textTransform: "uppercase",
            opacity: 0.6, borderBottom: "1px solid #1f2d3d",
          }}>
            <span>Status</span>
            <span>Connector</span>
            <span>Event-type</span>
            <span>Last error</span>
            <span>Retries</span>
            <span>Mottatt</span>
            <span></span>
          </div>

          {rows.map((it) => {
            const conn = installedById.get(it.connectorId);
            const isExpanded = expandedId === it.id;
            const isFailed = it.status === "failed" || it.status === "dead";
            const replayState = replayResult[it.id];
            return (
              <div key={it.id} data-testid={`row-inbox-${it.id}`} style={{ background: "#0e1620", borderRadius: 4 }}>
                <div style={{
                  display: "grid",
                  gridTemplateColumns: "100px 180px 200px 1fr 60px 140px 110px",
                  gap: 8, padding: "8px", fontSize: 12, alignItems: "center",
                }}>
                  <StatusPill tone={it.status === "processed" ? "ok" : isFailed ? "crit" : "warn"}>
                    {it.status}
                  </StatusPill>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {conn?.displayName ?? conn?.provider ?? it.provider}
                    <span style={{ opacity: 0.6 }}> · {it.kind}</span>
                  </span>
                  <span style={{ opacity: 0.85, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {it.eventType ?? "—"}
                  </span>
                  <span
                    style={{ color: isFailed ? "#ef9c9c" : "#cde3ee", opacity: it.lastError ? 0.9 : 0.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    title={it.lastError ?? undefined}
                    data-testid={`text-inbox-error-${it.id}`}
                  >
                    {it.lastError ?? "—"}
                  </span>
                  <span data-testid={`text-inbox-retries-${it.id}`}>{it.retries}</span>
                  <span style={{ opacity: 0.7 }}>{new Date(it.createdAt).toLocaleString("nb-NO")}</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      data-testid={`button-inbox-toggle-${it.id}`}
                      onClick={() => setExpandedId(isExpanded ? null : it.id)}
                      style={{ padding: "4px 8px", border: "1px solid #2d4a5e", background: "#0a1218", color: "#cde3ee", borderRadius: 3, fontSize: 11, cursor: "pointer" }}
                    >{isExpanded ? "Skjul" : "Vis"}</button>
                    {it.status !== "processed" ? (
                      <button
                        data-testid={`button-inbox-retry-${it.id}`}
                        onClick={() => replayM.mutate(it.id)}
                        disabled={replayM.isPending && replayM.variables === it.id}
                        style={{ padding: "4px 8px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 3, fontSize: 11, cursor: "pointer" }}
                      >Prøv igjen</button>
                    ) : null}
                  </div>
                </div>

                {replayState ? (
                  <div
                    data-testid={`text-inbox-replay-result-${it.id}`}
                    style={{ padding: "0 8px 6px", fontSize: 11, color: replayState.ok ? "#7be07b" : "#ef9c9c" }}
                  >
                    {replayState.ok ? "✓" : "✗"} {replayState.message}
                  </div>
                ) : null}

                {isExpanded ? (
                  <div style={{ padding: "8px 8px 12px", display: "grid", gap: 8, borderTop: "1px solid #1f2d3d" }}>
                    {it.lastError ? (
                      <div>
                        <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Feilmelding</div>
                        <pre style={{
                          margin: 0, padding: 8, background: "#1a0e0e", border: "1px solid #3a1414",
                          color: "#eecdcd", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap", maxHeight: 160, overflow: "auto",
                        }} data-testid={`pre-inbox-error-${it.id}`}>{it.lastError}</pre>
                      </div>
                    ) : null}
                    <div>
                      <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>
                        Rå payload {it.externalEventId ? `(external_event_id: ${it.externalEventId})` : ""}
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
                    {it.rawHeaders && Object.keys(it.rawHeaders).length > 0 ? (
                      <div>
                        <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Headers</div>
                        <pre style={{
                          margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                          color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                          maxHeight: 160, overflow: "auto", fontFamily: "monospace",
                        }}>{formatJson(it.rawHeaders)}</pre>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}

          {!inboxQ.isLoading && rows.length === 0 ? (
            <span style={{ opacity: 0.6, padding: 12, textAlign: "center" }} data-testid="text-inbox-empty">
              Ingen webhook-events {connectorFilter || statusFilter !== "all" ? "med valgte filter" : "mottatt ennå"}.
            </span>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
