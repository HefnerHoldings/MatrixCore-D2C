// Task #531 — global mapping-helse-oversikt for drift. Speiler responsen
// fra `GET /api/admin/connectors/mappings/health-alerts` og viser
// alarm-listen, ack-handlinger, recurring-toppliste og friskmeldt-historikk.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "./ui";
import {
  api,
  KIND_LABEL,
  type ConnectorHealthAlert,
  type ConnectorHealthSummary,
  type InstalledConnector,
  type MonitorConfig,
  type MonitorRunSummary,
  type RawHealthAlert,
} from "./types";
import { formatTriggeredAt } from "./formatters";
import { AckDialog } from "./AckDialog";
import { RecurringAlertsSection } from "./RecurringAlertsSection";
import { ResolvedAlertsHistorySection } from "./ResolvedAlertsHistorySection";
import { WeeklyReportSettingsCard } from "./WeeklyReportSettingsCard";

import { useTranslation } from "react-i18next";
export function MappingHealthAlertsPanel({
  installedById,
  healthSummaryQ,
  onOpenMapping,
}: {
  installedById: Map<string, InstalledConnector>;
  healthSummaryQ: ReturnType<typeof useQuery<{ summaries: ConnectorHealthSummary[] }>>;
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  const qc = useQueryClient();
  const [lastRun, setLastRun] = useState<{ ok: boolean; summary?: MonitorRunSummary; error?: string; at: string } | null>(null);

  // Task #988 — toggle for å vise alarmer drift har kvittert ut. Når
  // toggle er PÅ ber vi både `health-alerts` og `health-summary` om alle
  // rader (inkl. ack'ede), ellers bruker vi default som ekskluderer dem.
  const [showAcked, setShowAcked] = useState(false);
  const [ackDialog, setAckDialog] = useState<{
    alertId: string;
    connectorLabel: string;
    sourcePath: string;
    targetEvent: string;
  } | null>(null);

  const alertsQ = useQuery<{ config: MonitorConfig; alerts: RawHealthAlert[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-alerts", { showAcked }],
    queryFn: () => api(
      showAcked
        ? "/api/admin/connectors/mappings/health-alerts?includeAcked=true"
        : "/api/admin/connectors/mappings/health-alerts",
    ),
    refetchInterval: 30_000,
  });

  // Task #988 — egen "showAcked"-versjon av health-summary brukes inni
  // panelet slik at alarm-listen viser kvitterte rader når toggle er PÅ.
  // Default-spørringen (uten ack) deles fortsatt med admin-listen for
  // helse-badgen pr. connector.
  const summaryWithAckedQ = useQuery<{ summaries: ConnectorHealthSummary[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-summary", { includeAcked: true }],
    queryFn: () => api("/api/admin/connectors/mappings/health-summary?includeAcked=true"),
    refetchInterval: 30_000,
    enabled: showAcked,
  });
  const activeSummaryQ = showAcked ? summaryWithAckedQ : healthSummaryQ;

  const runM = useMutation({
    mutationFn: () => api<{ ok: boolean; summary?: MonitorRunSummary; error?: string }>(
      "/api/admin/connectors/mappings/health-alerts/run",
      { method: "POST" },
    ),
    onSuccess: (r) => {
      setLastRun({
        ok: r.ok,
        summary: r.summary,
        error: r.error,
        at: new Date().toISOString(),
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-summary"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts/history"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts/recurring"] });
    },
    onError: (err) => {
      setLastRun({
        ok: false,
        error: String((err as Error)?.message ?? err),
        at: new Date().toISOString(),
      });
    },
  });

  const ackM = useMutation({
    mutationFn: (vars: { alertId: string; comment: string; snoozeHours: number | null }) =>
      api(`/api/admin/connectors/mappings/health-alerts/${vars.alertId}/ack`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ comment: vars.comment || undefined, snoozeHours: vars.snoozeHours }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-summary"] });
      setAckDialog(null);
    },
  });
  const unackM = useMutation({
    mutationFn: (alertId: string) =>
      api(`/api/admin/connectors/mappings/health-alerts/${alertId}/ack`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-summary"] });
    },
  });

  const flatAlerts = useMemo(() => {
    const rows: Array<{
      connectorId: string;
      connectorLabel: string;
      alert: ConnectorHealthAlert;
    }> = [];
    for (const s of activeSummaryQ.data?.summaries ?? []) {
      const inst = installedById.get(s.connectorId);
      const label = inst?.displayName?.trim()
        ? inst.displayName
        : inst
          ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
          : `Slettet connector (${s.connectorId.slice(0, 8)}…)`;
      for (const a of s.alerts) {
        rows.push({ connectorId: s.connectorId, connectorLabel: label, alert: a });
      }
    }
    rows.sort((a, b) => b.alert.triggeredAt.localeCompare(a.alert.triggeredAt));
    return rows;
  }, [activeSummaryQ.data, installedById]);

  const ackedCount = useMemo(
    () => flatAlerts.filter((r) => r.alert.ackedAt).length,
    [flatAlerts],
  );
  const totalAlerts = flatAlerts.length;
  const config = alertsQ.data?.config;
  const anyError = alertsQ.isError || activeSummaryQ.isError;
  const stillLoading = alertsQ.isLoading || activeSummaryQ.isLoading;
  const hasAuthoritativeEmpty = totalAlerts === 0 && !anyError && !stillLoading;

  return (
    <div style={{ display: "grid", gap: 12 }} data-testid="panel-mapping-helse">
      <Card title="Mapping-helse (drift)">
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, fontSize: 12, opacity: 0.85 }}>
              {totalAlerts > 0 ? (
                <span data-testid="text-mapping-helse-count">
                  <strong style={{ color: "#e0a3a3" }}>{totalAlerts}</strong> aktiv{totalAlerts === 1 ? "" : "e"} alarm{totalAlerts === 1 ? "" : "er"}
                  {" "}— mapping-regler hvor treffraten har falt under terskel.
                </span>
              ) : hasAuthoritativeEmpty ? (
                <span data-testid="text-mapping-helse-empty">
                  Ingen aktive alarmer. Alle aktive mapping-regler treffer over terskel.
                </span>
              ) : (
                <span data-testid="text-mapping-helse-loading" style={{ opacity: 0.6 }}>
                  Henter alarmstatus…
                </span>
              )}
            </div>
            <button
              data-testid="button-run-health-check"
              onClick={() => runM.mutate()}
              disabled={runM.isPending}
              style={{
                padding: "6px 14px", borderRadius: 4, fontSize: 12,
                border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee",
                cursor: runM.isPending ? "wait" : "pointer",
              }}
            >{runM.isPending ? t("mappingHealthAlertsPanel:kjoererHelseSjekk") : t("mappingHealthAlertsPanel:kjoerHelseSjekkNaa")}</button>
          </div>

          {config ? (
            <div data-testid="text-monitor-config" style={{ fontSize: 11, opacity: 0.7 }}>
              Terskel: {(config.threshold * 100).toFixed(0)}% · friskmeldes ved ≥{" "}
              {((config.threshold + config.recoveryBuffer) * 100).toFixed(0)}% · krever minst{" "}
              {config.minEvaluated} {t("mappingHealthAlertsPanel:evaluertWebhooksFoerAlarmVurderes")}
            </div>
          ) : null}

          {lastRun ? (
            <div
              data-testid="text-last-run-summary"
              style={{
                padding: "8px 10px", borderRadius: 4, fontSize: 12,
                border: lastRun.ok ? "1px solid #2d5e4a" : "1px solid #5e2d2d",
                background: lastRun.ok ? "#0e2a1e" : "#1a0e0e",
                color: lastRun.ok ? "#a3e0c7" : "#e0a3a3",
              }}
            >
              {lastRun.ok && lastRun.summary ? (
                <>
                  ✓ {t("mappingHealthAlertsPanel:helseSjekkFullfoert")} {formatTriggeredAt(lastRun.at)}: {t("mappingHealthAlertsPanel:skannet")}{" "}
                  <strong>{lastRun.summary.scannedConnectors}</strong> connectors og{" "}
                  <strong>{lastRun.summary.scannedMappings}</strong> mappinger.{" "}
                  <strong>{lastRun.summary.newAlerts}</strong> ny{lastRun.summary.newAlerts === 1 ? "" : "e"} alarm{lastRun.summary.newAlerts === 1 ? "" : "er"},{" "}
                  <strong>{lastRun.summary.recoveries}</strong> friskmelding{lastRun.summary.recoveries === 1 ? "" : "er"},{" "}
                  <strong>{lastRun.summary.stillAlerting}</strong> fortsatt under terskel.
                </>
              ) : (
                <>✗ Helse-sjekk feilet: {lastRun.error ?? "ukjent feil"}</>
              )}
            </div>
          ) : null}
        </div>
      </Card>

      <Card title={`${showAcked ? "Alle alarmer" : "Aktive alarmer"} (${totalAlerts})`}>
        {/* Task #988 — toggle "Vis kvitterte" */}
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 0 8px" }}>
          <label
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, opacity: 0.85, cursor: "pointer" }}
          >
            <input
              type="checkbox"
              data-testid="toggle-show-acked"
              checked={showAcked}
              onChange={(e) => setShowAcked(e.target.checked)}
            />
            Vis kvitterte
            {ackedCount > 0 ? (
              <span
                data-testid="badge-acked-count"
                style={{
                  fontSize: 10, padding: "1px 6px", borderRadius: 10,
                  background: "#2d4a5e", color: "#cde3ee",
                }}
              >{ackedCount}</span>
            ) : null}
          </label>
        </div>
        {anyError ? (
          <div data-testid="text-mapping-helse-error" style={{ padding: 8, color: "#e0a3a3", fontSize: 12 }}>
            {t("mappingHealthAlertsPanel:klarteIkkeAaHenteAlarmer")}
          </div>
        ) : null}
        {hasAuthoritativeEmpty ? (
          <div
            data-testid="text-no-alerts"
            style={{ padding: 12, fontSize: 12, opacity: 0.7, textAlign: "center" }}
          >
            {showAcked
              ? t("mappingHealthAlertsPanel:ingenAlarmerAaViseVerken")
              : t("mappingHealthAlertsPanel:ingentingAaRapportereAlleMappinger")}
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 6 }}>
          {flatAlerts.map((row) => {
            const a = row.alert;
            const sourceLabel = a.sourcePath ?? "(slettet regel)";
            const targetLabel = a.targetEvent ?? "(ukjent target)";
            const eventLabel = a.sourceEventType && a.sourceEventType !== "*"
              ? a.sourceEventType
              : "alle events";
            const isAcked = !!a.ackedAt;
            const snoozeActive = a.snoozeUntil && new Date(a.snoozeUntil).getTime() > Date.now();
            return (
              <div
                key={`${row.connectorId}:${a.alertId}`}
                data-testid={`row-helse-alert-${a.mappingId}`}
                style={{
                  textAlign: "left", color: "#cde3ee",
                  padding: "10px 12px", borderRadius: 4,
                  border: isAcked ? "1px solid #2d4a5e" : "1px solid #5e2d2d",
                  background: isAcked ? "#0e1a24" : "#1a0e0e",
                  display: "grid", gap: 4,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span data-testid={`text-helse-alert-connector-${a.mappingId}`} style={{ fontWeight: 600, color: isAcked ? "#a3c7e0" : "#e0a3a3" }}>
                    {row.connectorLabel}
                    {isAcked ? (
                      <span
                        data-testid={`badge-acked-${a.mappingId}`}
                        style={{
                          marginLeft: 8, fontSize: 10, padding: "1px 6px", borderRadius: 10,
                          background: "#2d4a5e", color: "#cde3ee", fontWeight: 400,
                        }}
                      >Kvittert</span>
                    ) : null}
                  </span>
                  <span style={{ fontSize: 11, opacity: 0.7 }}>
                    {t("mappingHealthAlertsPanel:utloest")} {formatTriggeredAt(a.triggeredAt)}
                  </span>
                </div>
                <div style={{ fontSize: 12, fontFamily: "monospace" }}>
                  <code>{sourceLabel}</code>
                  <span style={{ opacity: 0.6 }}> → </span>
                  <code>{targetLabel}</code>
                </div>
                <div style={{ fontSize: 11, opacity: 0.85 }}>
                  Treffrate{" "}
                  <strong data-testid={`text-helse-alert-hitrate-${a.mappingId}`} style={{ color: isAcked ? "#a3c7e0" : "#e0a3a3" }}>
                    {(a.hitRate * 100).toFixed(0)}%
                  </strong>
                  {" "}({a.hits}/{a.evaluated} webhooks) · terskel {(a.threshold * 100).toFixed(0)}% · event-type: {eventLabel}
                  {a.isActive === false ? " · regel deaktivert" : ""}
                </div>
                {isAcked ? (
                  <div
                    data-testid={`text-ack-info-${a.mappingId}`}
                    style={{
                      marginTop: 4, padding: "6px 8px", borderRadius: 3,
                      background: "#0a1218", border: "1px solid #1f2d3d",
                      fontSize: 11, color: "#cde3ee", display: "grid", gap: 2,
                    }}
                  >
                    <div>
                      Kvittert ut av{" "}
                      <code
                        data-testid={`text-ack-by-${a.mappingId}`}
                        title={a.ackedByName && a.ackedBy ? a.ackedBy : undefined}
                      >{a.ackedByName ?? a.ackedBy ?? "ukjent"}</code>{" "}
                      {formatTriggeredAt(a.ackedAt!)}
                      {snoozeActive ? <> · skjult til {formatTriggeredAt(a.snoozeUntil!)}</> : null}
                      {a.ackedAt && !snoozeActive && a.snoozeUntil ? <> {t("mappingHealthAlertsPanel:snoozeUtloept")}</> : null}
                    </div>
                    {a.ackComment ? (
                      <div data-testid={`text-ack-comment-${a.mappingId}`} style={{ opacity: 0.85, fontStyle: "italic" }}>
                        “{a.ackComment}”
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div style={{ display: "flex", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid={`button-open-mapping-${a.mappingId}`}
                    onClick={() => onOpenMapping(row.connectorId, a.mappingId)}
                    style={{
                      padding: "4px 10px", fontSize: 11, borderRadius: 3,
                      border: "1px solid #2d4a5e", background: "#0e1620", color: "#cde3ee",
                      cursor: "pointer",
                    }}
                  >{t("mappingHealthAlertsPanel:aapneMappingEditor")}</button>
                  {isAcked ? (
                    <button
                      type="button"
                      data-testid={`button-unack-${a.mappingId}`}
                      onClick={() => unackM.mutate(a.alertId)}
                      disabled={unackM.isPending}
                      style={{
                        padding: "4px 10px", fontSize: 11, borderRadius: 3,
                        border: "1px solid #5e4a2d", background: "#3a2e14", color: "#e0c7a3",
                        cursor: unackM.isPending ? "wait" : "pointer",
                      }}
                    >Fjern kvittering</button>
                  ) : (
                    <button
                      type="button"
                      data-testid={`button-ack-${a.mappingId}`}
                      onClick={() => setAckDialog({
                        alertId: a.alertId,
                        connectorLabel: row.connectorLabel,
                        sourcePath: sourceLabel,
                        targetEvent: targetLabel,
                      })}
                      style={{
                        padding: "4px 10px", fontSize: 11, borderRadius: 3,
                        border: "1px solid #2d5e4a", background: "#143a2e", color: "#a3e0c7",
                        cursor: "pointer",
                      }}
                    >Kvitter ut</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Task #988 — Ack-dialog. Holdes i panel-state slik at vi kan
          åpne den fra hvilken som helst alarm-rad uten å mounte én pr.
          rad. Skjules ved suksess via mutasjonens onSuccess. */}
      {ackDialog ? (
        <AckDialog
          dialog={ackDialog}
          onClose={() => setAckDialog(null)}
          onSubmit={(comment, snoozeHours) =>
            ackM.mutate({ alertId: ackDialog.alertId, comment, snoozeHours })
          }
          isPending={ackM.isPending}
          error={ackM.error ? String((ackM.error as Error).message ?? ackM.error) : null}
        />
      ) : null}

      {/* ---------- Task #1002 / #1010 / #1013: Topp gjentakende mappinger siste N dager ---------- */}
      <RecurringAlertsSection
        installedById={installedById}
        onOpenMapping={onOpenMapping}
      />

      {/* ---------- Task #1014: Ukentlig CSV-rapport på e-post ---------- */}
      <WeeklyReportSettingsCard />

      {/* ---------- Task #989: Historikk over friskmeldte alarmer ---------- */}
      <ResolvedAlertsHistorySection
        installedById={installedById}
        onOpenMapping={onOpenMapping}
      />
    </div>
  );
}
