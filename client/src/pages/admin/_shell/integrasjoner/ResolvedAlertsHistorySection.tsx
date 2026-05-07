// Task #989 — Historikk-seksjon under den aktive alarm-listen.
//
// Drift trenger innsyn i hvilke mapping-regler som tidligere har vært
// i alarm-status og siden er friskmeldt, for å oppdage mønstre ("denne
// mappingen har alarmert tre ganger denne uken"). Hver rad viser hvor
// lenge alarmen var aktiv samt treffraten ved utløsning vs. friskmelding,
// og er klikkbar slik at admin åpner samme mapping-editor som for de
// aktive alarmene.

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "./ui";
import {
  api,
  KIND_LABEL,
  type InstalledConnector,
  type ResolvedAlertHistoryItem,
} from "./types";
import { formatDuration, formatTriggeredAt } from "./formatters";

import { useTranslation } from "react-i18next";
// Task #1001 — preset-valg for tidsrom-filter på historikken. "all" lar
// drift se hele backloggen (begrenset av endepunktets max-limit).
type HistorySinceOption = "24h" | "7d" | "30d" | "all";
const HISTORY_SINCE_PRESETS: Array<{ value: HistorySinceOption; label: string }> = [
  { value: "24h", label: "Siste 24t" },
  { value: "7d", label: "Siste 7d" },
  { value: "30d", label: "Siste 30d" },
  { value: "all", label: "Alt" },
];

export function ResolvedAlertsHistorySection({
  installedById,
  onOpenMapping,
}: {
  installedById: Map<string, InstalledConnector>;
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  const [connectorFilter, setConnectorFilter] = useState<string>("");
  const [sinceFilter, setSinceFilter] = useState<HistorySinceOption>("7d");
  const [searchInput, setSearchInput] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  useEffect(() => {
    const t = window.setTimeout(() => setSearchTerm(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const historyQ = useQuery<{ items: ResolvedAlertHistoryItem[]; limit: number }>({
    queryKey: [
      "/api/admin/connectors/mappings/health-alerts/history",
      { connectorId: connectorFilter, since: sinceFilter, q: searchTerm },
    ],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("limit", "25");
      if (connectorFilter) params.set("connectorId", connectorFilter);
      if (sinceFilter && sinceFilter !== "all") params.set("since", sinceFilter);
      if (searchTerm) params.set("q", searchTerm);
      return api(`/api/admin/connectors/mappings/health-alerts/history?${params.toString()}`);
    },
    refetchInterval: 60_000,
  });

  const items = historyQ.data?.items ?? [];
  const isLoading = historyQ.isLoading;
  const isError = historyQ.isError;
  const hasActiveFilters = !!connectorFilter || sinceFilter !== "all" || !!searchTerm;

  const connectorOptions = useMemo(() => {
    const opts = Array.from(installedById.values()).map((inst) => ({
      id: inst.id,
      label: inst.displayName?.trim()
        ? inst.displayName
        : `${KIND_LABEL[inst.kind]} · ${inst.provider}`,
    }));
    opts.sort((a, b) => a.label.localeCompare(b.label));
    return opts;
  }, [installedById]);

  return (
    <Card title={`Friskmeldte alarmer (${items.length}${hasActiveFilters ? " m/ filter" : ""})`}>
      <div
        data-testid="filters-mapping-helse-history"
        style={{
          display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap",
          padding: "0 0 10px",
        }}
      >
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <span style={{ opacity: 0.75 }}>Connector:</span>
          <select
            data-testid="select-history-connector-filter"
            value={connectorFilter}
            onChange={(e) => setConnectorFilter(e.target.value)}
            style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 12 }}
          >
            <option value="">Alle</option>
            {connectorOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </label>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          {HISTORY_SINCE_PRESETS.map((p) => {
            const active = sinceFilter === p.value;
            return (
              <button
                key={p.value}
                type="button"
                data-testid={`button-history-since-${p.value}`}
                onClick={() => setSinceFilter(p.value)}
                style={{
                  padding: "4px 10px", fontSize: 11, borderRadius: 3, cursor: "pointer",
                  border: active ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                  background: active ? "#143047" : "#0a1218",
                  color: active ? "#cde3ee" : "#8aa3b3",
                }}
              >{p.label}</button>
            );
          })}
        </div>
        <input
          type="search"
          data-testid="input-history-search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder={t("resolvedAlertsHistorySection:soekISourcepathTargetevent")}
          style={{
            padding: 6, background: "#0a1218", border: "1px solid #1f2d3d",
            color: "#cde3ee", borderRadius: 4, fontSize: 12, minWidth: 220, flex: 1,
          }}
        />
        {hasActiveFilters ? (
          <button
            type="button"
            data-testid="button-history-clear-filters"
            onClick={() => {
              setConnectorFilter("");
              setSinceFilter("all");
              setSearchInput("");
            }}
            style={{
              padding: "4px 10px", fontSize: 11, borderRadius: 3, cursor: "pointer",
              border: "1px solid #2d4a5e", background: "transparent", color: "#8aa3b3",
            }}
          >Nullstill</button>
        ) : null}
      </div>

      {isError ? (
        <div data-testid="text-mapping-helse-history-error" style={{ padding: 8, color: "#e0a3a3", fontSize: 12 }}>
          {t("resolvedAlertsHistorySection:klarteIkkeAaHenteHistorikk")}
        </div>
      ) : null}
      {isLoading && !historyQ.data ? (
        <div
          data-testid="text-mapping-helse-history-loading"
          style={{ padding: 12, fontSize: 12, opacity: 0.6, textAlign: "center" }}
        >
          Henter historikk…
        </div>
      ) : null}
      {!isLoading && !isError && items.length === 0 ? (
        <div
          data-testid="text-mapping-helse-history-empty"
          style={{ padding: 12, fontSize: 12, opacity: 0.7, textAlign: "center" }}
        >
          {hasActiveFilters
            ? "Ingen friskmeldte alarmer matcher filteret."
            : t("resolvedAlertsHistorySection:ingenFriskmeldteAlarmerRegistrertEnnaa")}
        </div>
      ) : null}
      <div style={{ display: "grid", gap: 6 }}>
        {items.map((h) => {
          const inst = installedById.get(h.connectorId);
          const connectorLabel = inst?.displayName?.trim()
            ? inst.displayName
            : inst
              ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
              : `Slettet connector (${h.connectorId.slice(0, 8)}…)`;
          const sourceLabel = h.sourcePath ?? "(slettet regel)";
          const targetLabel = h.targetEvent ?? "(ukjent target)";
          const eventLabel = h.sourceEventType && h.sourceEventType !== "*"
            ? h.sourceEventType
            : "alle events";
          return (
            <button
              key={h.id}
              data-testid={`row-helse-history-${h.id}`}
              onClick={() => onOpenMapping(h.connectorId, h.mappingId)}
              title={t("resolvedAlertsHistorySection:klikkForAaAapneMapping")}
              style={{
                textAlign: "left", cursor: "pointer", font: "inherit", color: "#cde3ee",
                padding: "10px 12px", borderRadius: 4,
                border: "1px solid #2d5e4a", background: "#0e2a1e",
                display: "grid", gap: 4,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <span data-testid={`text-helse-history-connector-${h.id}`} style={{ fontWeight: 600, color: "#a3e0c7" }}>
                  {connectorLabel}
                </span>
                <span style={{ fontSize: 11, opacity: 0.7 }}>
                  Friskmeldt {formatTriggeredAt(h.resolvedAt)}
                </span>
              </div>
              <div style={{ fontSize: 12, fontFamily: "monospace" }}>
                <code>{sourceLabel}</code>
                <span style={{ opacity: 0.6 }}> → </span>
                <code>{targetLabel}</code>
              </div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>
                Aktiv i{" "}
                <strong data-testid={`text-helse-history-duration-${h.id}`}>{formatDuration(h.durationMs)}</strong>
                {" "}· treffrate{" "}
                <strong data-testid={`text-helse-history-trigger-${h.id}`} style={{ color: "#e0a3a3" }}>
                  {(h.hitRateAtTrigger * 100).toFixed(0)}%
                </strong>
                {" t("resolvedAlertsHistorySection:hHitsattriggerHEvaluatedattriggerVed") "}
                <strong data-testid={`text-helse-history-recovery-${h.id}`} style={{ color: "#a3e0c7" }}>
                  {(h.hitRateAtRecovery * 100).toFixed(0)}%
                </strong>
                {" "}({h.hitsAtRecovery}/{h.evaluatedAtRecovery}) ved friskmelding · terskel {(h.threshold * 100).toFixed(0)}% · event-type: {eventLabel}
                {h.isActive === false ? " · regel deaktivert" : ""}
              </div>
              <div style={{ fontSize: 10, opacity: 0.6 }}>
                {t("resolvedAlertsHistorySection:utloest")} {formatTriggeredAt(h.triggeredAt)} · {t("resolvedAlertsHistorySection:klikkForAaAapne")}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
