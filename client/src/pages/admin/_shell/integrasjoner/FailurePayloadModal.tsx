// Task #514 — Modal som viser hele payloaden bak en feilet mapping. Lar
// admin klikke i JSON-treet for å plukke ny sourcePath, kopiere stien,
// oppdatere eksisterende mapping, eller lagre den som en ny mapping ved
// siden av den gamle (nyttig hvis leverandøren støtter to varianter).

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBanner, LoadingPanel } from "../_states";
import { api, type InboxItem, type WebhookMapping } from "./types";
import { JsonTreeNode } from "./JsonTreeNode";

import { useTranslation } from "react-i18next";
export function FailurePayloadModal({
  connectorId,
  mapping,
  inboxId,
  onClose,
}: {
  connectorId: string;
  mapping: WebhookMapping;
  inboxId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [pickedPath, setPickedPath] = useState<string>(mapping.sourcePath);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [actionError, setActionError] = useState<string | null>(null);

  const inboxQ = useQuery<{ inbox: InboxItem }>({
    queryKey: [`/api/admin/connectors/inbox/${inboxId}`],
    queryFn: () => api(`/api/admin/connectors/inbox/${inboxId}`),
  });
  const inbox = inboxQ.data?.inbox;
  const payload = inbox?.rawPayload ?? null;

  const liveQ = useQuery<{ ok: boolean; raw?: unknown; value?: unknown; error?: string }>({
    queryKey: ["mapping-evaluate", pickedPath, mapping.transform, inboxId],
    queryFn: () => api("/api/admin/connectors/mappings/evaluate-path", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload, path: pickedPath, transform: mapping.transform }),
    }),
    enabled: payload !== null && pickedPath.length > 0 && pickedPath !== "$",
    staleTime: 0,
    retry: false,
  });

  const updateM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/mappings/${mapping.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourcePath: pickedPath }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings/health`] });
      onClose();
    },
    onError: (err) => setActionError(`Kunne ikke oppdatere: ${(err as Error).message}`),
  });

  const createM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connectorId}/mappings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceEventType: mapping.sourceEventType,
        sourcePath: pickedPath,
        targetEvent: mapping.targetEvent,
        transform: mapping.transform,
        isActive: true,
      }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings/health`] });
      onClose();
    },
    onError: (err) => setActionError( t("failurePayloadModal:kunneIkkeLagreErraserrormessage", { errasErrormessage: (err as Error).message })),
  });

  async function copyPath() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pickedPath);
      } else {
        const ta = document.createElement("textarea");
        ta.value = pickedPath;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1500);
    } catch {
      setCopyState("error");
      window.setTimeout(() => setCopyState("idle"), 1500);
    }
  }

  const liveValueText = (() => {
    if (payload === null) return "— ingen payload —";
    if (pickedPath === "$" || pickedPath.length === 0) return "— velg felt i treet —";
    if (liveQ.isLoading) return "evaluerer…";
    if (!liveQ.data) return "";
    if (!liveQ.data.ok) return  t("failurePayloadModal:feilLiveqdataerrorUkje", { liveQdataerror__ukje: liveQ.data.error ?? "ukjent" });
    const v = liveQ.data.value;
    if (v === undefined) return "undefined";
    if (v === null) return "null";
    if (typeof v === "string") return JSON.stringify(v);
    if (Array.isArray(v) || typeof v === "object") return JSON.stringify(v);
    return String(v);
  })();

  const pathChanged = pickedPath !== mapping.sourcePath && pickedPath !== "$" && pickedPath.length > 0;
  const liveValueOk = liveQ.data?.ok && liveQ.data.value !== undefined && liveQ.data.value !== null;

  return (
    <div
      data-testid="modal-failure-payload"
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620", border: "1px solid #2d4a5e", borderRadius: 6,
          width: "min(960px, 100%)", maxHeight: "90vh", display: "flex",
          flexDirection: "column", color: "#cde3ee",
        }}
      >
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "flex-start",
          padding: "12px 16px", borderBottom: "1px solid #1f2d3d",
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Debug feilet mapping</h3>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>
              <code>{mapping.sourceEventType}</code> →{" "}
              <code>{mapping.targetEvent}</code> · transform:{" "}
              <code>{mapping.transform}</code>
            </div>
            <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>
              Inbox-id: <code>{inboxId}</code>
              {inbox?.eventType ? <> · event-type: <code>{inbox.eventType}</code></> : null}
              {inbox?.createdAt ? <> · mottatt: {new Date(inbox.createdAt).toLocaleString("nb-NO")}</> : null}
            </div>
          </div>
          <button
            type="button"
            data-testid="button-close-failure-payload"
            onClick={onClose}
            style={{
              padding: "4px 10px", border: "1px solid #2d4a5e", background: "#0a1218",
              color: "#cde3ee", borderRadius: 3, fontSize: 12, cursor: "pointer",
            }}
          >Lukk</button>
        </div>

        <div style={{ padding: 16, overflow: "auto", display: "grid", gap: 12 }}>
          {inboxQ.isLoading ? <LoadingPanel label={t("failurePayloadModal:henterFullPayload")} /> : null}
          {inboxQ.isError ? <ErrorBanner detail="Kunne ikke laste inbox-rad." /> : null}

          {payload !== null ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 8, alignItems: "start" }}>
                <div style={{ fontSize: 12, opacity: 0.7 }}>{t("failurePayloadModal:naavaerendeSourcepath")}</div>
                <code data-testid="text-current-source-path" style={{ fontSize: 12 }}>{mapping.sourcePath}</code>

                <div style={{ fontSize: 12, opacity: 0.7 }}>Valgt ny sourcePath</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    data-testid="input-picked-source-path"
                    value={pickedPath}
                    onChange={(e) => setPickedPath(e.target.value)}
                    style={{
                      flex: 1, padding: 6, background: "#0a1218", border: "1px solid #1f2d3d",
                      color: "#cde3ee", borderRadius: 4, fontFamily: "monospace", fontSize: 12,
                    }}
                  />
                  <button
                    type="button"
                    data-testid="button-copy-source-path"
                    onClick={copyPath}
                    title="Kopier valgt sti til utklippstavla"
                    style={{
                      padding: "6px 10px", border: "1px solid #2d4a5e", background: "#143047",
                      color: "#cde3ee", borderRadius: 4, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap",
                    }}
                  >
                    {copyState === "copied" ? "✓ Kopiert" : copyState === "error" ? "✗ Feil" : "Kopier sti"}
                  </button>
                </div>

                <div style={{ fontSize: 12, opacity: 0.7 }}>Live verdi</div>
                <code data-testid="text-failure-live-value" style={{ fontSize: 12, color: liveValueOk ? "#7be07b" : "#e0c97b" }}>
                  {liveValueText}
                </code>
              </div>

              <div>
                <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>
                  {t("failurePayloadModal:fullPayloadKlikkITreet")}
                </div>
                <div
                  data-testid="failure-json-tree"
                  style={{
                    padding: 8, background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 4,
                    fontFamily: "monospace", fontSize: 12, maxHeight: 360, overflow: "auto",
                  }}
                >
                  <JsonTreeNode
                    value={payload}
                    path="$"
                    selectedPath={pickedPath}
                    onSelect={(p) => setPickedPath(p)}
                  />
                </div>
              </div>
            </>
          ) : null}

          {actionError ? (
            <div data-testid="text-failure-action-error" style={{ color: "#ef9c9c", fontSize: 12 }}>
              {actionError}
            </div>
          ) : null}
        </div>

        <div style={{
          display: "flex", justifyContent: "flex-end", gap: 8,
          padding: "10px 16px", borderTop: "1px solid #1f2d3d",
        }}>
          <button
            type="button"
            data-testid="button-update-mapping-from-debug"
            onClick={() => { setActionError(null); updateM.mutate(); }}
            disabled={!pathChanged || updateM.isPending || createM.isPending}
            style={{
              padding: "6px 12px", border: "1px solid #2d4a5e",
              background: pathChanged ? "#143047" : "#0a1218",
              color: "#cde3ee", borderRadius: 4, fontSize: 12,
              cursor: pathChanged ? "pointer" : "not-allowed", opacity: pathChanged ? 1 : 0.5,
            }}
          >
            {updateM.isPending ? "Oppdaterer…" : "Oppdater eksisterende mapping"}
          </button>
          <button
            type="button"
            data-testid="button-create-mapping-from-debug"
            onClick={() => { setActionError(null); createM.mutate(); }}
            disabled={!pathChanged || updateM.isPending || createM.isPending}
            style={{
              padding: "6px 12px", border: "1px solid #2d5e3a",
              background: pathChanged ? "#10241a" : "#0a1218",
              color: "#cde3ee", borderRadius: 4, fontSize: 12,
              cursor: pathChanged ? "pointer" : "not-allowed", opacity: pathChanged ? 1 : 0.5,
            }}
          >
            {createM.isPending ? t("failurePayloadModal:lagrer") : t("failurePayloadModal:lagreSomNyMapping")}
          </button>
        </div>
      </div>
    </div>
  );
}
