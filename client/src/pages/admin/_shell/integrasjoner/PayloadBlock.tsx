// Task #970 — Trunker store webhook-payloads i UI.
//
// Når admin utvider en innboks-rad (Task #511) og payloaden er flere
// hundre kB / MB, fryser browseren mens hele JSON-en stringify-es og
// rendres som én pre-blokk. Vi viser derfor en trunkert preview med
// byte-størrelse + en "Vis hele payloaden"-knapp som åpner full
// visning i en modal. Kopier-knappen kopierer alltid hele payloaden.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatJson } from "./formatters";

const TRUNCATE_THRESHOLD_BYTES = 50 * 1024;
const PREVIEW_CHARS = 4000;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} kB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function PayloadBlock({
  value,
  testId,
  label,
  maxHeight = 320,
}: {
  value: unknown;
  testId: string;
  label?: string;
  maxHeight?: number;
}) {
  const { t } = useTranslation();
  const [showFull, setShowFull] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  // Stringify én gang, og memoiser. Så lenge payloaden ikke er
  // ekstremt stor (mange MB) er JSON.stringify selv ikke
  // problemet — det er rendringen av en gigantisk pre-blokk i
  // DOM-en som henger browseren.
  const { full, bytes, isLarge, preview } = useMemo(() => {
    const fullStr = formatJson(value);
    const byteLen =
      typeof TextEncoder !== "undefined"
        ? new TextEncoder().encode(fullStr).length
        : fullStr.length;
    const large = byteLen > TRUNCATE_THRESHOLD_BYTES;
    return {
      full: fullStr,
      bytes: byteLen,
      isLarge: large,
      preview: large ? fullStr.slice(0, PREVIEW_CHARS) : fullStr,
    };
  }, [value]);

  async function onCopy() {
    const ok = await copyToClipboard(full);
    setCopyState(ok ? "copied" : "error");
    window.setTimeout(() => setCopyState("idle"), 1500);
  }

  const preStyle: React.CSSProperties = {
    margin: 0,
    padding: 8,
    background: "#0a1218",
    border: "1px solid #1f2d3d",
    color: "#cde3ee",
    borderRadius: 3,
    fontSize: 11,
    whiteSpace: "pre-wrap",
    maxHeight,
    overflow: "auto",
    fontFamily: "monospace",
  };

  return (
    <div data-testid={`payload-block-${testId}`}>
      {label ? (
        <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2, display: "flex", gap: 8, alignItems: "center" }}>
          <span>{label}</span>
          <span data-testid={`payload-bytes-${testId}`} style={{ opacity: 0.8 }}>
            ({formatBytes(bytes)})
          </span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            {isLarge ? (
              <button
                type="button"
                data-testid={`button-payload-show-full-${testId}`}
                onClick={() => setShowFull(true)}
                style={{
                  padding: "2px 8px",
                  border: "1px solid #2d4a5e",
                  background: "#143047",
                  color: "#cde3ee",
                  borderRadius: 3,
                  fontSize: 10,
                  cursor: "pointer",
                }}
              >Vis hele payloaden</button>
            ) : null}
            <button
              type="button"
              data-testid={`button-payload-copy-${testId}`}
              onClick={onCopy}
              title="Kopier hele payloaden til utklippstavla"
              style={{
                padding: "2px 8px",
                border: "1px solid #2d4a5e",
                background: "#0a1218",
                color: "#cde3ee",
                borderRadius: 3,
                fontSize: 10,
                cursor: "pointer",
              }}
            >
              {copyState === "copied" ? "✓ Kopiert" : copyState === "error" ? "✗ Feil" : "Kopier"}
            </button>
          </span>
        </div>
      ) : null}

      <pre data-testid={`pre-${testId}`} style={preStyle}>
        {preview}
        {isLarge ? (
          <span data-testid={`payload-truncated-marker-${testId}`} style={{ display: "block", marginTop: 6, opacity: 0.6, fontStyle: "italic" }}>
            {t("payloadBlock:trunkertVed", { chars: PREVIEW_CHARS.toLocaleString("nb-NO"), bytes: formatBytes(bytes) })}
          </span>
        ) : null}
      </pre>

      {showFull ? (
        <FullPayloadModal
          full={full}
          bytes={bytes}
          label={label}
          onCopy={onCopy}
          copyState={copyState}
          onClose={() => setShowFull(false)}
          testId={testId}
        />
      ) : null}
    </div>
  );
}

function FullPayloadModal({
  full,
  bytes,
  label,
  onClose,
  onCopy,
  copyState,
  testId,
}: {
  full: string;
  bytes: number;
  label?: string;
  onClose: () => void;
  onCopy: () => void;
  copyState: "idle" | "copied" | "error";
  testId: string;
}) {
  return (
    <div
      data-testid={`modal-payload-full-${testId}`}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620",
          border: "1px solid #2d4a5e",
          borderRadius: 6,
          width: "min(960px, 100%)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          color: "#cde3ee",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "10px 14px",
            borderBottom: "1px solid #1f2d3d",
            gap: 12,
          }}
        >
          <div style={{ fontSize: 13 }}>
            {label ?? "Full payload"}{" "}
            <span style={{ opacity: 0.7, fontSize: 12 }}>({formatBytes(bytes)})</span>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              data-testid={`button-payload-modal-copy-${testId}`}
              onClick={onCopy}
              style={{
                padding: "4px 10px",
                border: "1px solid #2d4a5e",
                background: "#143047",
                color: "#cde3ee",
                borderRadius: 3,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {copyState === "copied" ? "✓ Kopiert" : copyState === "error" ? "✗ Feil" : "Kopier hele"}
            </button>
            <button
              type="button"
              data-testid={`button-payload-modal-close-${testId}`}
              onClick={onClose}
              style={{
                padding: "4px 10px",
                border: "1px solid #2d4a5e",
                background: "#0a1218",
                color: "#cde3ee",
                borderRadius: 3,
                fontSize: 12,
                cursor: "pointer",
              }}
            >Lukk</button>
          </div>
        </div>
        <div style={{ padding: 12, overflow: "auto" }}>
          <pre
            data-testid={`pre-payload-modal-${testId}`}
            style={{
              margin: 0,
              padding: 8,
              background: "#0a1218",
              border: "1px solid #1f2d3d",
              color: "#cde3ee",
              borderRadius: 3,
              fontSize: 11,
              whiteSpace: "pre-wrap",
              fontFamily: "monospace",
            }}
          >{full}</pre>
        </div>
      </div>
    </div>
  );
}
