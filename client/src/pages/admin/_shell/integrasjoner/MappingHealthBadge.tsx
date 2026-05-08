// Task #495 — Drift-helse-merkelapp pr. mapping. Viser hits/total + prosent
// og fargelegger basert på terskler. Tooltip (title-attribute) gir et
// klipp av en payload hvor regelen feilet.

import type { CSSProperties } from "react";
import type { MappingHealthRow } from "./types";

import { useTranslation } from "react-i18next";
export function MappingHealthBadge({
  mappingId,
  health,
  onOpenDebug,
}: {
  mappingId: string;
  health: MappingHealthRow | undefined;
  // Task #514 — kalles når admin klikker på en feilet helse-merkelapp
  // for å åpne full payload-debugger.
  onOpenDebug?: (inboxId: string) => void;
}) {
  const { t } = useTranslation();
  const baseStyle: CSSProperties = {
    fontSize: 11,
    fontFamily: "monospace",
    padding: "2px 6px",
    borderRadius: 3,
    border: "1px solid",
    cursor: "help",
    whiteSpace: "nowrap",
    textAlign: "center",
  };
  if (!health) {
    return (
      <span
        data-testid={`text-mapping-health-${mappingId}`}
        style={{ ...baseStyle, color: "#7d8a96", borderColor: "#1f2d3d", background: "#0a1218" }}
        title="Drift-helse lastes…"
      >
        …
      </span>
    );
  }
  if (health.evaluated === 0) {
    return (
      <span
        data-testid={`text-mapping-health-${mappingId}`}
        style={{ ...baseStyle, color: "#9bb0c0", borderColor: "#2d3d4f", background: "#101820" }}
        title={"Ingen webhooks med matchende event-type i utvalget — ikke nok data til å vurdere drift-helse."}
      >
        ingen data
      </span>
    );
  }
  const pct = Math.round((health.hitRate ?? 0) * 100);
  const isWarn = pct < 50;
  const isPerfect = pct === 100;
  const color = isWarn ? "#ef9c9c" : isPerfect ? "#7be07b" : "#e0c97b";
  const border = isWarn ? "#5e2d2d" : isPerfect ? "#2d5e3a" : "#5e4f2d";
  const bg = isWarn ? "#3a1414" : isPerfect ? "#10241a" : "#2a2210";

  const tooltipParts: string[] = [
    `${health.hits} av ${health.evaluated} webhooks ga en verdi (${pct}%).`,
  ];
  if (isWarn) tooltipParts.push("⚠ Under 50% — sjekk om sourcePath er ute av synk med leverandørens payload.");
  if (health.failureExample) {
    const fe = health.failureExample;
    tooltipParts.push("");
    tooltipParts.push( t("mappingHealthBadge.eksempelPaaWebhookSomFeilet", { fecreatedAt: fe.createdAt }));
    if (fe.eventType) tooltipParts.push(`  event-type: ${fe.eventType}`);
    tooltipParts.push(
      fe.reason === "error"
        ? t("mappingHealthBadge.feilFeerrormessageUkje", { feerrorMessage__ukje: fe.errorMessage ?? "ukjent" })
        : "  regelen returnerte undefined for denne payloaden",
    );
    tooltipParts.push(`  payload: ${fe.payloadPreview}`);
    tooltipParts.push("");
    tooltipParts.push("Klikk for å åpne full payload-debugger.");
  }

  const inboxId = health.failureExample?.inboxId;
  if (inboxId && onOpenDebug) {
    return (
      <button
        type="button"
        data-testid={`button-mapping-health-${mappingId}`}
        data-warn={isWarn ? "true" : "false"}
        onClick={() => onOpenDebug(inboxId)}
        style={{
          ...baseStyle,
          color,
          borderColor: border,
          background: bg,
          cursor: "pointer",
          font: "inherit",
          fontSize: 11,
          fontFamily: "monospace",
        }}
        title={tooltipParts.join("\n")}
      >
        {isWarn ? "⚠ " : ""}{pct}% ({health.hits}/{health.evaluated})
      </button>
    );
  }

  return (
    <span
      data-testid={`text-mapping-health-${mappingId}`}
      data-warn={isWarn ? "true" : "false"}
      style={{ ...baseStyle, color, borderColor: border, background: bg }}
      title={tooltipParts.join("\n")}
    >
      {isWarn ? "⚠ " : ""}{pct}% ({health.hits}/{health.evaluated})
    </span>
  );
}
