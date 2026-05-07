// Task #532 — Helse-ikon (grønn/gul/rød) for én connector basert på antall
// aktive alarm-rader fra `connector_mapping_alerts`. Hover gir kort-tekst,
// klikk åpner detaljblokken under raden med listen over mappinger som er
// ute av synk.

import type { ConnectorHealthSummary } from "./types";
import { formatTriggeredAt } from "./formatters";

import { useTranslation } from "react-i18next";
export function healthTone(alertCount: number): "ok" | "warn" | "crit" {
  if (alertCount <= 0) return "ok";
  if (alertCount === 1) return "warn";
  return "crit";
}

const HEALTH_TONE_STYLE: Record<"ok" | "warn" | "crit" | "unknown", { bg: string; border: string; fg: string; emoji: string; label: string }> = {
  ok:      { bg: "#143a2e", border: "#2d5e4a", fg: "#a3e0c7", emoji: "●", label: "Frisk" },
  warn:    { bg: "#3a2e14", border: "#5e4a2d", fg: "#e0c7a3", emoji: "●", label: "Advarsel" },
  crit:    { bg: "#3a1414", border: "#5e2d2d", fg: "#e0a3a3", emoji: "●", label: "Kritisk" },
  unknown: { bg: "#1a1a1a", border: "#3d3d3d", fg: "#a8a8a8", emoji: "?", label: "Ukjent" },
};

export function ConnectorHealthIcon({ connectorId, health, open, onToggle, error }: {
  connectorId: string;
  health: ConnectorHealthSummary | null;
  open: boolean;
  onToggle: () => void;
  error: boolean;
}) {
  if (error) {
    const style = HEALTH_TONE_STYLE.unknown;
    return (
      <span
        data-testid={`badge-mapping-health-${connectorId}`}
        data-health-tone="unknown"
        title={t("connectorHealthIcon:klarteIkkeAaHenteHelse")}
        style={{
          fontSize: 11, padding: "2px 8px", borderRadius: 10,
          border: `1px solid ${style.border}`, background: style.bg, color: style.fg,
          display: "inline-flex", alignItems: "center", gap: 4,
        }}
      >{style.emoji} Helse ukjent</span>
    );
  }
  const alertCount = health?.alertCount ?? 0;
  const tone = healthTone(alertCount);
  const style = HEALTH_TONE_STYLE[tone];

  const summaryText = alertCount === 0
    ? "Alle mappinger treffer over terskel."
    : alertCount === 1
      ? "1 mapping er ute av synk. Klikk for detaljer."
      : `${alertCount} mappinger er ute av synk. Klikk for detaljer.`;

  if (alertCount === 0) {
    return (
      <span
        data-testid={`badge-mapping-health-${connectorId}`}
        data-health-tone={tone}
        title={summaryText}
        style={{
          fontSize: 11, padding: "2px 8px", borderRadius: 10,
          border: `1px solid ${style.border}`, background: style.bg, color: style.fg,
          display: "inline-flex", alignItems: "center", gap: 4,
        }}
      >{style.emoji} Helse OK</span>
    );
  }

  return (
    <button
      data-testid={`button-mapping-health-${connectorId}`}
      data-health-tone={tone}
      aria-expanded={open}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      title={summaryText}
      style={{
        fontSize: 11, padding: "2px 8px", borderRadius: 10,
        border: `1px solid ${style.border}`, background: style.bg, color: style.fg,
        display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer",
      }}
    >{style.emoji} {alertCount} ute av synk{open ? " ▾" : " ▸"}</button>
  );
}

export function ConnectorHealthDetails({ connectorId, health }: {
  connectorId: string;
  health: ConnectorHealthSummary;
}) {
  return (
    <div
      data-testid={`details-mapping-health-${connectorId}`}
      style={{
        padding: "0 12px 10px",
        display: "grid", gap: 6,
      }}
    >
      <div style={{ fontSize: 11, opacity: 0.75 }}>
        {t("connectorHealthIcon:disseMappingRegleneTrefferUnder")}
      </div>
      {health.alerts.map((a) => {
        const sourceLabel = a.sourcePath ?? "(slettet regel)";
        const targetLabel = a.targetEvent ?? "(ukjent target)";
        const eventLabel = a.sourceEventType && a.sourceEventType !== "*"
          ? a.sourceEventType
          : "alle events";
        const triggeredLabel = formatTriggeredAt(a.triggeredAt);
        return (
          <div
            key={a.mappingId}
            data-testid={`row-mapping-health-detail-${connectorId}-${a.mappingId}`}
            style={{
              padding: "6px 8px", borderRadius: 4,
              background: "#1a0e0e", border: "1px solid #3a1414",
              display: "grid", gap: 2,
            }}
          >
            <div style={{ fontSize: 12, fontFamily: "monospace" }}>
              <code>{sourceLabel}</code>
              <span style={{ opacity: 0.6 }}> → </span>
              <code>{targetLabel}</code>
            </div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>
              Treffrate <strong style={{ color: "#e0a3a3" }}>{(a.hitRate * 100).toFixed(0)}%</strong>
              {" "}({a.hits}/{a.evaluated} webhooks) · terskel {(a.threshold * 100).toFixed(0)}% · event-type: {eventLabel}
              {a.isActive === false ? " · regel deaktivert" : ""}
            </div>
            <div style={{ fontSize: 10, opacity: 0.6 }}>{t("connectorHealthIcon:utloest")} {triggeredLabel}</div>
          </div>
        );
      })}
    </div>
  );
}
