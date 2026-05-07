// Task #1002 / #1010 / #1013 — Topp gjentakende mappinger siste N dager.
//
// Den kronologiske historikk-listen viser én rad pr. friskmelding, men
// drift vil ofte se "topp-syndere" — mappinger som alarmerer gjentatte
// ganger. Denne seksjonen viser de mappingene som har flest historikk-
// rader i et glidende vindu (default 7 dager), med antall alarmer,
// gjennomsnittlig varighet og siste friskmelding. Klikk åpner samme
// mapping-editor som de øvrige listene.

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "./ui";
import {
  api,
  KIND_LABEL,
  type InstalledConnector,
  type RecurringAlertItem,
} from "./types";
import {
  formatDuration,
  formatTriggeredAt,
  csvEscapeNb,
  formatSecondsNb,
  formatTimestampNb,
} from "./formatters";

import { useTranslation } from "react-i18next";
const RECURRING_DAY_PRESETS: Array<{ label: string; days: number }> = [
  { label: "24t", days: 1 },
  { label: "7 dager", days: 7 },
  { label: "30 dager", days: 30 },
  { label: "90 dager", days: 90 },
];

// Task #1012 — Drift overvåker ofte én bestemt connector daglig, og
// ønsker at filteret (og det valgte vinduet) overlever full
// sideoppdatering. Vi bruker samme localStorage-grep som de øvrige
// admin-filtrene (jf. `Ordre.tsx`) med en versjonert nøkkel slik at
// fremtidige feltendringer kan migreres rent. Default-tilstand er
// fortsatt "Alle"/7 dager når ingenting er lagret.
const FILTER_LS_KEY = "admin:integrasjoner:recurring-filter:v1";
const VALID_DAYS = new Set<number>(RECURRING_DAY_PRESETS.map((p) => p.days));

type PersistedFilter = {
  connectorId: string;
  days: number;
};

function loadPersistedFilter(): PersistedFilter {
  if (typeof window === "undefined") return { connectorId: "", days: 7 };
  try {
    const raw = window.localStorage.getItem(FILTER_LS_KEY);
    if (!raw) return { connectorId: "", days: 7 };
    const parsed = JSON.parse(raw) as Partial<PersistedFilter> | null;
    const connectorId =
      typeof parsed?.connectorId === "string" ? parsed.connectorId : "";
    const days =
      typeof parsed?.days === "number" && VALID_DAYS.has(parsed.days)
        ? parsed.days
        : 7;
    return { connectorId, days };
  } catch {
    return { connectorId: "", days: 7 };
  }
}

function savePersistedFilter(value: PersistedFilter): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FILTER_LS_KEY, JSON.stringify(value));
  } catch {
    /* ignore — privacy-mode etc. */
  }
}

// Task #1011 — CSV-eksport for ukerapport. Drift sender ukentlige
// oppsummeringer til leverandører om de mest problematiske mapping-
// reglene, og ønsker å klippe topp-listen rett inn i Excel uten å
// kopiere fra DOM. Vi bygger CSV-en client-side fra dataene som
// allerede er hentet av `recurringQ` slik at eksporten alltid speiler
// det brukeren ser i panelet (samme vindu, samme rangering, samme
// rad-grense).
export function buildRecurringCsv(
  items: RecurringAlertItem[],
  installedById: Map<string, InstalledConnector>,
  options: { includeAcked: boolean } = { includeAcked: false },
): string {
  // Task #1013 — `status`-kolonnen merker hver rad som "friskmeldt"
  // eller "kvittert" når toggle er PÅ. Når toggle er AV inneholder
  // listen kun friskmeldte rader, og status-kolonnen utelates for å
  // beholde bakoverkompatibel CSV-form.
  const includeAcked = options.includeAcked;
  const headers = includeAcked
    ? [
        "connector",
        "source_path",
        "target_event",
        "status",
        "antall_alarmer",
        "antall_friskmeldte",
        "antall_kvitterte",
        "snittvarighet_sekunder",
        "sist_hendelse",
      ]
    : [
        "connector",
        "source_path",
        "target_event",
        "antall_alarmer",
        "snittvarighet_sekunder",
        "sist_friskmeldt",
      ];
  const rows = items.map((r) => {
    const inst = installedById.get(r.connectorId);
    const connectorLabel = inst?.displayName?.trim()
      ? inst.displayName
      : inst
        ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
        : `Slettet connector (${r.connectorId})`;
    if (includeAcked) {
      return [
        connectorLabel,
        r.sourcePath ?? "(slettet regel)",
        r.targetEvent ?? "(ukjent target)",
        r.status,
        String(r.alertCount),
        String(r.resolvedCount),
        String(r.ackedCount),
        formatSecondsNb(r.avgDurationMs),
        formatTimestampNb(r.lastEventAt),
      ].map(csvEscapeNb).join(";");
    }
    return [
      connectorLabel,
      r.sourcePath ?? "(slettet regel)",
      r.targetEvent ?? "(ukjent target)",
      String(r.alertCount),
      formatSecondsNb(r.avgDurationMs),
      formatTimestampNb(r.lastResolvedAt ?? r.lastEventAt),
    ].map(csvEscapeNb).join(";");
  });
  return [headers.join(";"), ...rows].join("\r\n") + "\r\n";
}

function downloadRecurringCsv(
  items: RecurringAlertItem[],
  installedById: Map<string, InstalledConnector>,
  days: number,
  includeAcked: boolean,
): void {
  const csv = buildRecurringCsv(items, installedById, { includeAcked });
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const today = new Date().toISOString().slice(0, 10);
  const variant = includeAcked ? "alle" : "friskmeldt";
  a.download = `mapping-toppliste-${variant}-${days}d-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function RecurringAlertsSection({
  installedById,
  onOpenMapping,
}: {
  installedById: Map<string, InstalledConnector>;
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  // Task #1012 — last persistert filter ved første render (lazy
  // initializer). `includeAcked` lagres bevisst ikke: det er en
  // session-flagg som drift skrur av/på under en feilsøkings-økt og
  // ikke en daglig overvåkings-preferanse.
  const [initialFilter] = useState<PersistedFilter>(() => loadPersistedFilter());
  const [days, setDays] = useState<number>(initialFilter.days);
  const [includeAcked, setIncludeAcked] = useState<boolean>(false);
  const [connectorFilter, setConnectorFilter] = useState<string>(
    initialFilter.connectorId,
  );

  useEffect(() => {
    savePersistedFilter({ connectorId: connectorFilter, days });
  }, [connectorFilter, days]);

  const recurringQ = useQuery<{
    items: RecurringAlertItem[];
    days: number;
    limit: number;
    since: string;
    connectorId: string | null;
    includeAcked: boolean;
  }>({
    queryKey: [
      "/api/admin/connectors/mappings/health-alerts/recurring",
      { days, connectorId: connectorFilter, includeAcked },
    ],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("days", String(days));
      params.set("limit", "10");
      if (connectorFilter) params.set("connectorId", connectorFilter);
      if (includeAcked) params.set("includeAcked", "1");
      return api(`/api/admin/connectors/mappings/health-alerts/recurring?${params.toString()}`);
    },
    refetchInterval: 60_000,
  });
  const items = recurringQ.data?.items ?? [];
  const isLoading = recurringQ.isLoading;
  const isError = recurringQ.isError;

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

  const windowLabel = `siste ${days} ${days === 1 ? "dag" : "dager"}`;
  const selectedConnector = connectorFilter
    ? connectorOptions.find((c) => c.id === connectorFilter)?.label ?? "ukjent connector"
    : null;
  const cardTitle = selectedConnector
    ? `Topp gjentakende mappinger — ${selectedConnector} (${windowLabel})`
    : `Topp gjentakende mappinger ${windowLabel}`;

  return (
    <Card title={cardTitle}>
      <div style={{ display: "grid", gap: 8 }} data-testid="panel-mapping-helse-recurring">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 11, opacity: 0.7 }}>
            {includeAcked ? (
              <>{"Mapping-regler rangert etter antall hendelser i perioden — inkluderer både friskmeldte alarmer og aktive ack-ede alarmer som drift har kvittert ut."}</>

            ) : (
              <>{"Mapping-regler rangert etter antall friskmeldte alarmer i perioden — bruk listen til å finne regler som alarmerer gjentatte ganger."}</>

            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 11 }}>
              <span style={{ opacity: 0.75 }}>Connector:</span>
              <select
                data-testid="select-recurring-connector-filter"
                value={connectorFilter}
                onChange={(e) => setConnectorFilter(e.target.value)}
                style={{ padding: 4, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 3, fontSize: 11 }}
              >
                <option value="">Alle</option>
                {connectorOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {RECURRING_DAY_PRESETS.map((p) => {
                const active = days === p.days;
                return (
                  <button
                    key={p.days}
                    type="button"
                    data-testid={`button-recurring-window-${p.days}`}
                    onClick={() => setDays(p.days)}
                    style={{
                      padding: "3px 8px", fontSize: 11, borderRadius: 3, cursor: "pointer",
                      border: active ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                      background: active ? "#143047" : "#0a1218",
                      color: active ? "#cde3ee" : "#8aa3b3",
                    }}
                  >{p.label}</button>
                );
              })}
            </div>
            <label
              style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                fontSize: 11, color: "#cde3ee", cursor: "pointer",
                padding: "3px 8px", borderRadius: 3,
                border: includeAcked ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                background: includeAcked ? "#143047" : "#0a1218",
              }}
            >
              <input
                type="checkbox"
                data-testid="toggle-recurring-include-acked"
                checked={includeAcked}
                onChange={(e) => setIncludeAcked(e.target.checked)}
                style={{ margin: 0 }}
              />
              Inkluder kvitterte
            </label>
            <button
              type="button"
              data-testid="button-recurring-export-csv"
              disabled={items.length === 0 || isLoading}
              onClick={() => downloadRecurringCsv(items, installedById, days, includeAcked)}
              title={items.length === 0
                ? "Ingen rader å eksportere i valgt vindu"
                : `Last ned topp ${items.length} mapping${items.length === 1 ? "" : "er"} som CSV${includeAcked ? " (inkluderer kvitterte)" : ""}`}
              style={{
                padding: "3px 10px", fontSize: 11, borderRadius: 3,
                marginLeft: 6,
                border: "1px solid #2d4a5e",
                background: items.length === 0 || isLoading ? "#0a1218" : "#143047",
                color: items.length === 0 || isLoading ? "#5a6c7a" : "#cde3ee",
                cursor: items.length === 0 || isLoading ? "not-allowed" : "pointer",
              }}
            >Last ned CSV</button>
          </div>
        </div>

        {isError ? (
          <div data-testid="text-mapping-helse-recurring-error" style={{ padding: 8, color: "#e0a3a3", fontSize: 12 }}>
            {"Klarte ikke å hente topp-listen. Prøver automatisk på nytt."}
          </div>
        ) : null}
        {isLoading && !recurringQ.data ? (
          <div
            data-testid="text-mapping-helse-recurring-loading"
            style={{ padding: 12, fontSize: 12, opacity: 0.6, textAlign: "center" }}
          >
            Henter topp-listen…
          </div>
        ) : null}
        {!isLoading && !isError && items.length === 0 ? (
          <div
            data-testid="text-mapping-helse-recurring-empty"
            style={{ padding: 12, fontSize: 12, opacity: 0.7, textAlign: "center" }}
          >
            {includeAcked
              ? "Ingen friskmeldte eller kvitterte alarmer registrert i perioden."
              : "Ingen friskmeldte alarmer registrert i perioden."}
          </div>
        ) : null}

        <div style={{ display: "grid", gap: 6 }}>
          {items.map((r, idx) => {
            const inst = installedById.get(r.connectorId);
            const connectorLabel = inst?.displayName?.trim()
              ? inst.displayName
              : inst
                ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
                : `Slettet connector (${r.connectorId.slice(0, 8)}…)`;
            const sourceLabel = r.sourcePath ?? "(slettet regel)";
            const targetLabel = r.targetEvent ?? "(ukjent target)";
            const eventLabel = r.sourceEventType && r.sourceEventType !== "*"
              ? r.sourceEventType
              : "alle events";
            const isAcked = r.status === "kvittert";
            const lastTimestamp = r.lastResolvedAt ?? r.lastEventAt;
            const lastLabel = r.lastResolvedAt ? "sist friskmeldt" : "sist kvittert";
            return (
              <button
                key={`${r.connectorId}:${r.mappingId}`}
                data-testid={`row-helse-recurring-${r.mappingId}`}
                onClick={() => onOpenMapping(r.connectorId, r.mappingId)}
                title={"Klikk for å åpne mapping-regelen for redigering"}
                style={{
                  textAlign: "left", cursor: "pointer", font: "inherit", color: "#cde3ee",
                  padding: "10px 12px", borderRadius: 4,
                  border: isAcked ? "1px solid #2d4a5e" : "1px solid #5e4a2d",
                  background: isAcked ? "#0e1a24" : "#1a160e",
                  display: "grid", gap: 4,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span style={{ fontWeight: 600, color: isAcked ? "#a3c7e0" : "#e0c7a3" }}>
                    <span
                      data-testid={`text-helse-recurring-rank-${r.mappingId}`}
                      style={{ display: "inline-block", minWidth: 22, opacity: 0.7 }}
                    >#{idx + 1}</span>
                    <span data-testid={`text-helse-recurring-connector-${r.mappingId}`}>
                      {connectorLabel}
                    </span>
                    <span
                      data-testid={`badge-helse-recurring-status-${r.mappingId}`}
                      style={{
                        marginLeft: 8, fontSize: 10, padding: "1px 6px", borderRadius: 10,
                        background: isAcked ? "#2d4a5e" : "#143a2e",
                        color: isAcked ? "#cde3ee" : "#a3e0c7",
                        fontWeight: 400,
                      }}
                    >{isAcked ? "Kvittert" : "Friskmeldt"}</span>
                  </span>
                  <span
                    data-testid={`text-helse-recurring-count-${r.mappingId}`}
                    style={{
                      fontSize: 11, padding: "2px 8px", borderRadius: 10,
                      background: isAcked ? "#143047" : "#3a2e14",
                      color: isAcked ? "#cde3ee" : "#e0c7a3",
                      fontWeight: 600,
                    }}
                  >
                    {r.alertCount} alarm{r.alertCount === 1 ? "" : "er"}
                  </span>
                </div>
                <div style={{ fontSize: 12, fontFamily: "monospace" }}>
                  <code>{sourceLabel}</code>
                  <span style={{ opacity: 0.6 }}> → </span>
                  <code>{targetLabel}</code>
                </div>
                <div style={{ fontSize: 11, opacity: 0.85 }}>
                  Snittvarighet{" "}
                  <strong data-testid={`text-helse-recurring-avg-${r.mappingId}`}>
                    {formatDuration(r.avgDurationMs)}
                  </strong>
                  {" "}· {lastLabel}{" "}
                  <strong data-testid={`text-helse-recurring-last-${r.mappingId}`}>
                    {formatTriggeredAt(lastTimestamp)}
                  </strong>
                  {" "}· event-type: {eventLabel}
                  {r.isActive === false ? " · regel deaktivert" : ""}
                </div>
                <div style={{ fontSize: 10, opacity: 0.6 }}>
                  {"Klikk for å åpne i mapping-editoren →"}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
