// Task #521 — AuditLogDrawer: viser audit-tidslinjen for én connector i
// en modal-overlay. Henter fra GET /api/admin/connectors/:id/audit-log
// (50 rader pr. side) og lar admin bla mellom sider. Brukes f.eks. for
// å se hvem som migrerte hemmeligheter og når, men viser alle livssyklus-
// hendelser (installert, oppdatert, secret rotert, mapping endret, …).

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBanner, LoadingPanel } from "../_states";
import { api, AUDIT_ACTION_LABEL, type AuditLogEntry, type AuditLogPage } from "./types";
import { formatJson } from "./formatters";

import { useTranslation } from "react-i18next";
// Task #962 — grupper audit-actions slik at sikkerhetsrevisor kan zoome inn
// uten å bli oversvømt av f.eks. webhook_received-rader. Verdiene sendes som
// pipe-separert ?action= til serveren.
const AUDIT_FILTER_GROUPS: { value: string; label: string; actions: string[] }[] = [
  { value: "all", label: t("auditLogDrawer:alleHendelser"), actions: [] },
  {
    value: "secrets",
    label: "Hemmeligheter",
    actions: ["secret_set", "secret_rotated", "secret_deleted", "secrets_migrated"],
  },
  {
    value: "mappings",
    label: "Mappinger",
    actions: ["mapping_created", "mapping_updated", "mapping_deleted"],
  },
  {
    value: "webhooks",
    label: "Webhooks",
    actions: ["webhook_received", "webhook_replayed", "webhook_dead_lettered"],
  },
  {
    value: "test_install",
    label: "Test/install",
    actions: ["installed", "updated", "uninstalled", "tested"],
  },
];

export function AuditLogDrawer({ connectorId, connectorLabel, onClose }: {
  connectorId: string;
  connectorLabel: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<string>("all");
  const activeGroup = AUDIT_FILTER_GROUPS.find((g) => g.value === filter) ?? AUDIT_FILTER_GROUPS[0];
  const actionParam = activeGroup.actions.length > 0
    ? `&action=${encodeURIComponent(activeGroup.actions.join("|"))}`
    : "";
  const auditQ = useQuery<AuditLogPage>({
    queryKey: [`/api/admin/connectors/${connectorId}/audit-log`, page, filter],
    queryFn: () => api(`/api/admin/connectors/${connectorId}/audit-log?page=${page}${actionParam}`),
  });

  const items = auditQ.data?.items ?? [];
  const total = auditQ.data?.total ?? 0;
  const pageSize = auditQ.data?.pageSize ?? 50;
  const hasMore = auditQ.data?.hasMore ?? false;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const showFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const showTo = total === 0 ? 0 : Math.min(page * pageSize, (page - 1) * pageSize + items.length);

  return (
    <div
      data-testid={`drawer-audit-log-${connectorId}`}
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
        display: "flex", alignItems: "stretch", justifyContent: "flex-end",
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620", borderLeft: "1px solid #2d4a5e",
          width: "min(640px, 100%)", height: "100%", display: "flex",
          flexDirection: "column", color: "#cde3ee",
        }}
      >
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "flex-start",
          padding: "14px 18px", borderBottom: "1px solid #1f2d3d",
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Historikk</h3>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>
              {connectorLabel}
            </div>
            <div data-testid={`text-audit-summary-${connectorId}`} style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>
              {total === 0
                ? t("auditLogDrawer:ingenAuditHendelserEnnaa")
                : `Viser ${showFrom}–${showTo} av ${total}`}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
            <button
              type="button"
              data-testid={`button-close-audit-log-${connectorId}`}
              onClick={onClose}
              style={{
                padding: "4px 10px", border: "1px solid #2d4a5e", background: "#0a1218",
                color: "#cde3ee", borderRadius: 3, fontSize: 12, cursor: "pointer",
              }}
            >Lukk</button>
            <select
              data-testid={`select-audit-filter-${connectorId}`}
              value={filter}
              onChange={(e) => { setFilter(e.target.value); setPage(1); }}
              style={{
                padding: "4px 8px", border: "1px solid #2d4a5e", background: "#0a1218",
                color: "#cde3ee", borderRadius: 3, fontSize: 12, cursor: "pointer",
              }}
            >
              {AUDIT_FILTER_GROUPS.map((g) => (
                <option key={g.value} value={g.value}>{g.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ flex: 1, overflow: "auto", padding: "12px 18px" }}>
          {auditQ.isLoading ? <LoadingPanel label={t("auditLogDrawer:lasterHistorikk")} /> : null}
          {auditQ.isError ? <ErrorBanner detail="Kunne ikke laste audit-loggen." /> : null}

          {!auditQ.isLoading && items.length === 0 ? (
            <div data-testid={`text-audit-empty-${connectorId}`} style={{ opacity: 0.6, padding: 12, textAlign: "center" }}>
              Ingen hendelser registrert for denne connectoren.
            </div>
          ) : null}

          <div style={{ display: "grid", gap: 10 }}>
            {items.map((entry) => (
              <AuditLogRow key={entry.id} entry={entry} />
            ))}
          </div>
        </div>

        {total > pageSize ? (
          <div style={{
            display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
            padding: "10px 18px", borderTop: "1px solid #1f2d3d",
          }}>
            <button
              type="button"
              data-testid={`button-audit-prev-${connectorId}`}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || auditQ.isLoading}
              style={{
                padding: "6px 12px", border: "1px solid #2d4a5e",
                background: page <= 1 ? "#0a1218" : "#143047", color: "#cde3ee",
                borderRadius: 4, fontSize: 12,
                cursor: page <= 1 ? "not-allowed" : "pointer",
                opacity: page <= 1 ? 0.5 : 1,
              }}
            >← Forrige</button>
            <span data-testid={`text-audit-page-${connectorId}`} style={{ fontSize: 12, opacity: 0.75 }}>
              Side {page} av {totalPages}
            </span>
            <button
              type="button"
              data-testid={`button-audit-next-${connectorId}`}
              onClick={() => setPage((p) => p + 1)}
              disabled={!hasMore || auditQ.isLoading}
              style={{
                padding: "6px 12px", border: "1px solid #2d4a5e",
                background: !hasMore ? "#0a1218" : "#143047", color: "#cde3ee",
                borderRadius: 4, fontSize: 12,
                cursor: !hasMore ? "not-allowed" : "pointer",
                opacity: !hasMore ? 0.5 : 1,
              }}
            >Neste →</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Én rad i audit-tidslinjen. Viser hva som skjedde, hvem som gjorde det,
// når — og en utvidbar JSON-blokk med (sanitisert) details fra serveren.
function AuditLogRow({ entry }: { entry: AuditLogEntry }) {
  const [expanded, setExpanded] = useState(false);
  const label = AUDIT_ACTION_LABEL[entry.action] ?? entry.action;
  const hasDetails = entry.details && Object.keys(entry.details).length > 0;
  const when = new Date(entry.createdAt);
  const whenText = isNaN(when.getTime())
    ? entry.createdAt
    : when.toLocaleString("nb-NO");
  return (
    <div
      data-testid={`row-audit-${entry.id}`}
      style={{
        background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 4,
        padding: "10px 12px", display: "grid", gap: 6,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <div>
          <strong data-testid={`text-audit-action-${entry.id}`} style={{ fontSize: 13 }}>{label}</strong>
          <span style={{ marginLeft: 8, fontSize: 11, opacity: 0.55 }}>
            <code>{entry.action}</code>
          </span>
        </div>
        <span data-testid={`text-audit-when-${entry.id}`} style={{ fontSize: 11, opacity: 0.7, whiteSpace: "nowrap" }}>
          {whenText}
        </span>
      </div>
      <div style={{ fontSize: 12, opacity: 0.85 }}>
        Av:{" "}
        <ActorLabel entry={entry} />
      </div>
      {hasDetails ? (
        <>
          <button
            type="button"
            data-testid={`button-audit-toggle-${entry.id}`}
            onClick={() => setExpanded((v) => !v)}
            style={{
              alignSelf: "flex-start", padding: "2px 8px", fontSize: 11,
              border: "1px solid #2d4a5e", background: "#0e1620", color: "#cde3ee",
              borderRadius: 3, cursor: "pointer",
            }}
          >{expanded ? "Skjul detaljer" : "Vis detaljer"}</button>
          {expanded ? (
            <pre
              data-testid={`pre-audit-details-${entry.id}`}
              style={{
                margin: 0, padding: 8, background: "#0a1218",
                border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 3,
                fontSize: 11, whiteSpace: "pre-wrap", maxHeight: 240,
                overflow: "auto", fontFamily: "monospace",
              }}
            >{formatJson(entry.details)}</pre>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

// Task #961 — viser navn/e-post fra users-JOIN-en i stedet for rå UUID.
// Tre tilstander:
//   - actorUserId == null  → system-event
//   - actorUserId satt, men actorName/Email == null → bruker er slettet
//   - ellers → vis navn (eller e-post hvis displayName mangler)
// I alle "ekte bruker"-tilfeller henger vi rå id på som tooltip slik at
// admins som faktisk vil se id-en kan hovre.
function ActorLabel({ entry }: { entry: AuditLogEntry }) {
  if (!entry.actorUserId) {
    return <code data-testid={`text-audit-actor-${entry.id}`}>system</code>;
  }
  const label = entry.actorName ?? entry.actorEmail;
  if (!label) {
    return (
      <span data-testid={`text-audit-actor-${entry.id}`} title={entry.actorUserId}>
        Slettet bruker{" "}
        <code style={{ fontSize: 11, opacity: 0.6 }}>{entry.actorUserId.slice(0, 8)}…</code>
      </span>
    );
  }
  return (
    <span data-testid={`text-audit-actor-${entry.id}`} title={entry.actorUserId}>
      {label}
      {entry.actorEmail && entry.actorName && entry.actorEmail !== entry.actorName ? (
        <span style={{ marginLeft: 6, fontSize: 11, opacity: 0.6 }}>{entry.actorEmail}</span>
      ) : null}
    </span>
  );
}
