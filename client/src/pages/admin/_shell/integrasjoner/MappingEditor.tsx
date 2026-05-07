// MappingEditor — visuell editor for webhook-mappinger.
//
// Admin limer inn en eksempel-payload (eller bruker en av de innebygde
// presetene), klikker i payload-treet for å plukke et felt, og UI
// foreslår JSONPath + viser uttrukket verdi via backend-evaluatoren
// (`/api/admin/connectors/mappings/evaluate-path`). Knappen "Test alle"
// kjører hele settet (lagrede + utkast) mot test-payloaden og rendrer
// per-regel-rapport pluss det sammenslåtte event-objektet.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  type InboxItem,
  type MappingHealthRow,
  type WebhookMapping,
} from "./types";
import { formatValue } from "./formatters";
import { JsonTreeNode } from "./JsonTreeNode";
import { MappingHealthBadge } from "./MappingHealthBadge";
import { FailurePayloadModal } from "./FailurePayloadModal";

import { useTranslation } from "react-i18next";
export const TRANSFORM_OPTIONS = ["identity", "uppercase", "lowercase", "trim", "to_int", "to_bool", "iso_date"] as const;
export type TransformName = typeof TRANSFORM_OPTIONS[number];

export interface DraftRule {
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: TransformName;
}

export interface PerRuleResult {
  id?: string;
  source: "stored" | "draft";
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: TransformName;
  raw?: unknown;
  value?: unknown;
  skipped?: boolean;
  reason?: string;
  error?: string;
}

export const SAMPLE_PAYLOADS: Array<{ label: string; value: string }> = [
  {
    label: "Resend e-post",
    value: JSON.stringify(
      {
        type: "email.delivered",
        created_at: "2026-04-30T10:00:00Z",
        data: { email_id: "em_abc123", to: ["kunde@matrixcore.no"], subject: "Velkommen" },
      },
      null,
      2,
    ),
  },
  {
    label: "Shopify ordre",
    value: JSON.stringify(
      {
        id: 4711,
        email: "Kunde@Eksempel.NO",
        total_price: "1499.00",
        line_items: [
          { sku: "MX-001", quantity: 2 },
          { sku: "MX-002", quantity: 1 },
        ],
      },
      null,
      2,
    ),
  },
];

export function MappingEditor({
  connectorId,
  mappings,
  health,
  totalInbox,
  inbox,
}: {
  connectorId: string;
  mappings: WebhookMapping[];
  health: MappingHealthRow[];
  totalInbox: number;
  inbox: InboxItem[];
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<DraftRule>({ sourceEventType: "*", sourcePath: "$", targetEvent: "", transform: "identity" });
  const [payloadText, setPayloadText] = useState<string>(SAMPLE_PAYLOADS[0].value);
  const [parsedPayload, setParsedPayload] = useState<unknown>(() => {
    try { return JSON.parse(SAMPLE_PAYLOADS[0].value); } catch { return null; }
  });
  const [parseError, setParseError] = useState<string | null>(null);
  const [eventTypeForTest, setEventTypeForTest] = useState<string>("*");
  const [testReport, setTestReport] = useState<{ result: Record<string, unknown>; perRule: PerRuleResult[] } | null>(null);
  // Task #514 — admin åpner full payload-debugger fra helse-merkelappen.
  const [debugTarget, setDebugTarget] = useState<{ mapping: WebhookMapping; inboxId: string } | null>(null);

  function applyPayloadText(text: string) {
    setPayloadText(text);
    try {
      const obj = JSON.parse(text);
      setParsedPayload(obj);
      setParseError(null);
    } catch (err) {
      setParseError(String((err as Error).message));
      setParsedPayload(null);
    }
  }

  function loadInboxItem(item: InboxItem) {
    const text = JSON.stringify(item.rawPayload, null, 2);
    applyPayloadText(text);
    // Sett event-type fra raden om vi har en, ellers tilbakestill til "*"
    // så vi ikke arver et stale filter fra forrige valg.
    setEventTypeForTest(item.eventType ?? "*");
  }

  // Begrens til de 10 nyeste innboks-radene som faktisk har en payload
  // — admin kan da spille av en ekte hendelse og bygge mappinger mot den
  // istedenfor å lime inn syntetisk JSON.
  const recentInbox = useMemo(
    () => inbox.filter((i) => i.rawPayload !== null && i.rawPayload !== undefined).slice(0, 10),
    [inbox],
  );

  // Live evaluator: kall backend hver gang sti / payload / transform endres.
  const liveQ = useQuery<{ ok: boolean; raw?: unknown; value?: unknown; error?: string }>({
    queryKey: ["mapping-evaluate", draft.sourcePath, draft.transform, payloadText],
    queryFn: () => api("/api/admin/connectors/mappings/evaluate-path", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: parsedPayload, path: draft.sourcePath, transform: draft.transform }),
    }),
    enabled: parsedPayload !== null && draft.sourcePath.length > 0 && draft.sourcePath !== "$",
    staleTime: 0,
    retry: false,
  });

  const createM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connectorId}/mappings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, isActive: true }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      setDraft({ sourceEventType: "*", sourcePath: "$", targetEvent: "", transform: "identity" });
    },
  });
  const deleteM = useMutation({
    mutationFn: (id: string) => api(`/api/admin/connectors/mappings/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] }),
  });
  const testAllM = useMutation({
    mutationFn: (body: { payload: unknown; eventType: string; draftRules?: DraftRule[] }) =>
      api<{ ok: boolean; result: Record<string, unknown>; perRule: PerRuleResult[] }>(
        `/api/admin/connectors/${connectorId}/mappings/test`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: (r) => setTestReport({ result: r.result, perRule: r.perRule }),
  });

  const liveValueText = useMemo(() => {
    if (parsedPayload === null) return "— lim inn gyldig JSON-payload først —";
    if (draft.sourcePath === "$" || draft.sourcePath.length === 0) return "— velg felt i treet —";
    if (liveQ.isLoading) return "evaluerer…";
    if (!liveQ.data) return "";
    if (!liveQ.data.ok) return  t("mappingEditor:feilLiveqdataerrorUkje", { liveQdataerror__ukje: liveQ.data.error ?? "ukjent" });
    const v = liveQ.data.value;
    if (v === undefined) return "undefined";
    if (v === null) return "null";
    if (typeof v === "string") return JSON.stringify(v);
    if (Array.isArray(v) || typeof v === "object") return JSON.stringify(v);
    return String(v);
  }, [parsedPayload, draft.sourcePath, liveQ.isLoading, liveQ.data]);

  return (
    <div data-testid="section-mapping-editor">
      <h4 style={{ margin: "0 0 8px" }}>Webhook-mappinger (visuell editor)</h4>

      {/* ------ Last fra innboks ------ */}
      <div
        data-testid="section-inbox-replay"
        style={{ padding: 8, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 4, marginBottom: 12 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <strong style={{ fontSize: 13 }}>Last fra innboks (siste 10 med payload)</strong>
          <span style={{ fontSize: 11, opacity: 0.6 }}>
            {"Klikk en rad for å laste rå payload + event-type inn i test-feltet"}
          </span>
        </div>
        {recentInbox.length === 0 ? (
          <span style={{ fontSize: 12, opacity: 0.6 }} data-testid="text-inbox-empty">
            {"Ingen mottatte webhooks ennå — bruk presetene under inntil ekte trafikk kommer inn."}
          </span>
        ) : (
          <div style={{ display: "grid", gap: 4 }}>
            {recentInbox.map((it) => (
              <button
                key={it.id}
                type="button"
                data-testid={`button-load-inbox-${it.id}`}
                onClick={() => loadInboxItem(it)}
                style={{
                  textAlign: "left", display: "grid",
                  gridTemplateColumns: "180px 90px 1fr 130px", gap: 8,
                  padding: "4px 6px", fontSize: 12,
                  background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 3,
                  color: "#cde3ee", cursor: "pointer", fontFamily: "inherit",
                }}
                title={`Last payload fra ${it.id}`}
              >
                <span style={{ opacity: 0.85 }}>{it.eventType ?? "—"}</span>
                <span style={{ opacity: 0.7 }}>{it.status}</span>
                <span style={{ opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {it.externalEventId ?? it.id}
                </span>
                <span style={{ opacity: 0.6, fontSize: 11 }}>
                  {new Date(it.createdAt).toLocaleString("nb-NO")}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ------ Test-payload ------ */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <strong style={{ fontSize: 13 }}>Test-payload (JSON)</strong>
            <select
              data-testid="select-sample-payload"
              onChange={(e) => { if (e.target.value) applyPayloadText(e.target.value); }}
              defaultValue=""
              style={{ padding: 4, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 11 }}
            >
              <option value="">Last preset…</option>
              {SAMPLE_PAYLOADS.map((p) => (
                <option key={p.label} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
          <textarea
            data-testid="textarea-test-payload"
            value={payloadText}
            onChange={(e) => applyPayloadText(e.target.value)}
            rows={12}
            spellCheck={false}
            style={{ width: "100%", padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontFamily: "monospace", fontSize: 12 }}
          />
          {parseError ? (
            <span data-testid="text-payload-parse-error" style={{ color: "#ef9c9c", fontSize: 11 }}>JSON-feil: {parseError}</span>
          ) : null}
        </div>

        {/* ------ Klikkbart tre ------ */}
        <div>
          <strong style={{ fontSize: 13, display: "block", marginBottom: 4 }}>
            {"Klikk i treet for å bygge sti"}
          </strong>
          <div
            data-testid="json-tree"
            style={{ padding: 8, background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 4, fontFamily: "monospace", fontSize: 12, maxHeight: 280, overflow: "auto" }}
          >
            {parsedPayload === null ? (
              <span style={{ opacity: 0.5 }}>— ingen gyldig payload —</span>
            ) : (
              <JsonTreeNode
                value={parsedPayload}
                path="$"
                selectedPath={draft.sourcePath}
                onSelect={(p) => setDraft((d) => ({ ...d, sourcePath: p }))}
              />
            )}
          </div>
        </div>
      </div>

      {/* ------ Utkast: bygg én mapping ------ */}
      <div style={{ padding: 10, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 4, marginBottom: 12 }}>
        <strong style={{ fontSize: 13, display: "block", marginBottom: 6 }}>Ny mapping</strong>
        <div style={{ display: "grid", gridTemplateColumns: "180px 1fr 1fr 120px auto", gap: 8, marginBottom: 6 }}>
          <input data-testid="input-mapping-source-event" placeholder="event-type (* = alle)" value={draft.sourceEventType} onChange={(e) => setDraft((d) => ({ ...d, sourceEventType: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
          <input data-testid="input-mapping-source-path" placeholder="$.data.email_id" value={draft.sourcePath} onChange={(e) => setDraft((d) => ({ ...d, sourcePath: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontFamily: "monospace" }} />
          <input data-testid="input-mapping-target" placeholder="order.created.id" value={draft.targetEvent} onChange={(e) => setDraft((d) => ({ ...d, targetEvent: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
          <select data-testid="select-mapping-transform" value={draft.transform} onChange={(e) => setDraft((d) => ({ ...d, transform: e.target.value as TransformName }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}>
            {TRANSFORM_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button data-testid="button-add-mapping" onClick={() => createM.mutate()} disabled={!draft.targetEvent || draft.sourcePath === "$" || draft.sourcePath.length === 0} style={{ padding: "6px 12px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 4 }}>Legg til</button>
        </div>
        <div style={{ fontSize: 12, opacity: 0.85 }}>
          <span style={{ opacity: 0.6 }}>Live verdi: </span>
          <code data-testid="text-live-value" style={{ color: "#7be07b" }}>{liveValueText}</code>
        </div>
      </div>

      {/* ------ Lagrede mappinger ------ */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
        <strong style={{ fontSize: 13 }}>
          Lagrede mappinger ({mappings.length})
        </strong>
        <span data-testid="text-mapping-health-summary" style={{ fontSize: 11, opacity: 0.7 }}>
          {t("mappingEditor:driftHelseBasertPaaSiste", { count: totalInbox })}
        </span>
      </div>
      <div style={{ display: "grid", gap: 4, marginBottom: 12 }}>
        {mappings.length === 0 ? (
          <span style={{ opacity: 0.6, fontSize: 12 }}>{"Ingen mappinger lagret ennå."}</span>
        ) : null}
        {mappings.map((m) => {
          const report = testReport?.perRule.find((r) => r.id === m.id);
          const h = health.find((row) => row.mappingId === m.id);
          return (
            <div key={m.id} data-testid={`row-mapping-${m.id}`} style={{ display: "grid", gridTemplateColumns: "180px 1fr 1fr 110px 140px 1fr auto", gap: 8, fontSize: 12, padding: 6, background: "#0e1620", borderRadius: 4, alignItems: "center" }}>
              <span>{m.sourceEventType}</span>
              <code>{m.sourcePath}</code>
              <code>→ {m.targetEvent}</code>
              <span>{m.transform}</span>
              <MappingHealthBadge
                mappingId={m.id}
                health={h}
                onOpenDebug={(inboxId) => setDebugTarget({ mapping: m, inboxId })}
              />
              <span data-testid={`text-mapping-result-${m.id}`} style={{ fontFamily: "monospace", fontSize: 11, color: report?.error ? "#ef9c9c" : report?.skipped ? "#c0c0a0" : "#7be07b" }}>
                {report?.error ? `feil: ${report.error}` : report?.skipped ? `skip: ${report.reason}` : report ? formatValue(report.value) : ""}
              </span>
              <button data-testid={`button-delete-mapping-${m.id}`} onClick={() => deleteM.mutate(m.id)} style={{ padding: "2px 8px", border: "1px solid #5e2d2d", background: "#3a1414", color: "#eecdcd", borderRadius: 3 }}>{"Slett"}</button>
            </div>
          );
        })}
      </div>

      {/* ------ Test alle mappinger ------ */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <label style={{ fontSize: 12, opacity: 0.8 }}>Innkommende event-type:</label>
        <input
          data-testid="input-test-event-type"
          value={eventTypeForTest}
          onChange={(e) => setEventTypeForTest(e.target.value)}
          placeholder="* eller f.eks. order.created"
          style={{ padding: 4, width: 220, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 12 }}
        />
        <button
          data-testid="button-test-all-mappings"
          disabled={parsedPayload === null || testAllM.isPending}
          onClick={() => testAllM.mutate({
            payload: parsedPayload,
            eventType: eventTypeForTest || "*",
            // Inkluder utkastet hvis det har en sti satt og target — så
            // admin kan teste regelen før den lagres.
            draftRules: draft.targetEvent && draft.sourcePath !== "$" ? [draft] : undefined,
          })}
          style={{ padding: "6px 12px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 4 }}
        >Test alle mappinger</button>
        {testAllM.isPending ? <span style={{ opacity: 0.6, fontSize: 12 }}>{"kjører…"}</span> : null}
      </div>

      {/* ------ Resultat: sammenslått event-objekt ------ */}
      {testReport ? (
        <div data-testid="test-result-panel" style={{ padding: 8, background: "#0a1218", border: "1px solid #2d4a5e", borderRadius: 4 }}>
          <strong style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
            {"Sammenslått event-objekt (det dispatcher ville fått)"}
          </strong>
          <pre data-testid="text-test-result-json" style={{ margin: 0, fontSize: 11, color: "#cde3ee", maxHeight: 200, overflow: "auto" }}>
            {JSON.stringify(testReport.result, null, 2)}
          </pre>
          {testReport.perRule.some((r) => r.source === "draft") ? (
            <div style={{ marginTop: 6, fontSize: 11, opacity: 0.8 }}>
              {t("mappingEditor:inkludererUtkastRegelen", { count: testReport.perRule.filter((r) => r.source === "draft").length })}
            </div>
          ) : null}
        </div>
      ) : null}

      {debugTarget ? (
        <FailurePayloadModal
          connectorId={connectorId}
          mapping={debugTarget.mapping}
          inboxId={debugTarget.inboxId}
          onClose={() => setDebugTarget(null)}
        />
      ) : null}
    </div>
  );
}
