// Task #576 — Liten debug-banner som viser hvilken admin-instans
// fronten faktisk prater med (`window.__MATRIXCORE__.baseUrl` +
// `frontSlug`). Storefront-prosessen kan bytte admin-URL via env
// (Task #568) uten å bygge bundlen på nytt, så uten en synlig
// indikator har drift ingen måte å se i nettleseren om en staging-
// front er feilkoblet til prod-admin (eller omvendt).
//
// Visnings-regler (med vilje konservative — sluttkunder skal aldri
// se banneret):
//   1. `?debug=1` i URL-en — eksplisitt opt-in for feilsøking, virker
//      uansett miljø.
//   2. Hostname inneholder "staging" eller "preview", eller er
//      localhost/127.0.0.1 — automatisk på i ikke-prod.
// Alt annet (vanlig prod-host uten debug-flag) holder banneret skjult.
//
// Komponenten leser direkte fra `window.__MATRIXCORE__` i stedet for å
// gå via SDK-en, slik at vi kan vise råverdien selv om SDK-en faller
// tilbake til build-tids env.
import { useEffect, useState } from "react";

type RuntimeInfo = {
  baseUrl: string | null;
  frontSlug: string | null;
  adminPreview: boolean;
};

function readRuntime(): RuntimeInfo {
  if (typeof window === "undefined") {
    return { baseUrl: null, frontSlug: null, adminPreview: false };
  }
  const raw = (window as { __MATRIXCORE__?: Record<string, unknown> }).__MATRIXCORE__ ?? {};
  return {
    baseUrl: typeof raw.baseUrl === "string" ? raw.baseUrl : null,
    frontSlug: typeof raw.frontSlug === "string" ? raw.frontSlug : null,
    adminPreview: raw.adminPreview === true,
  };
}

function shouldShowBanner(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const debug = params.get("debug");
    if (debug === "1" || debug === "true") return true;
    // Eksplisitt opt-out for å skjule banneret midlertidig (f.eks. for
    // å ta en ren skjermdump i staging) uten å bytte miljø.
    if (debug === "0" || debug === "false") return false;
  } catch {
    // ignore — URL-parsing skal ikke krasje appen
  }
  const host = window.location.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) return true;
  if (host.includes("staging") || host.includes("preview") || host.includes("replit.dev"))
    return true;
  return false;
}

export default function AdminDebugBanner() {
  const [visible, setVisible] = useState(false);
  const [info, setInfo] = useState<RuntimeInfo>({
    baseUrl: null,
    frontSlug: null,
    adminPreview: false,
  });
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setVisible(shouldShowBanner());
    setInfo(readRuntime());
  }, []);

  if (!visible) return null;

  const baseUrlLabel = info.baseUrl ?? "(ikke satt)";
  const slugLabel = info.frontSlug ?? "(ikke satt)";

  const wrapStyle: React.CSSProperties = {
    position: "fixed",
    bottom: 12,
    right: 12,
    zIndex: 99999,
    fontFamily:
      "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
    fontSize: 11,
    lineHeight: 1.35,
    background: "rgba(20, 20, 24, 0.92)",
    color: "#f6f7f9",
    border: "1px solid rgba(255,255,255,0.18)",
    borderRadius: 8,
    padding: collapsed ? "4px 8px" : "8px 10px",
    maxWidth: 360,
    boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
    pointerEvents: "auto",
  };

  if (collapsed) {
    return (
      <button
        type="button"
        data-testid="button-debug-banner-expand"
        onClick={() => setCollapsed(false)}
        style={{ ...wrapStyle, cursor: "pointer", border: "1px solid rgba(255,255,255,0.18)" }}
        title="Vis admin-debug-info"
      >
        <span data-testid="text-debug-banner-collapsed">⚙ admin: {slugLabel}</span>
      </button>
    );
  }

  return (
    <div role="status" aria-label="Admin debug info" style={wrapStyle} data-testid="banner-admin-debug">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4 }}>
        <strong style={{ letterSpacing: 0.4, fontSize: 10, textTransform: "uppercase", opacity: 0.85 }}>
          Admin-tilkobling
        </strong>
        <button
          type="button"
          data-testid="button-debug-banner-collapse"
          onClick={() => setCollapsed(true)}
          aria-label="Skjul"
          style={{
            background: "transparent",
            color: "inherit",
            border: "1px solid rgba(255,255,255,0.25)",
            borderRadius: 4,
            padding: "0 6px",
            cursor: "pointer",
            fontSize: 11,
          }}
        >
          –
        </button>
      </div>
      <div data-testid="text-debug-base-url">
        <span style={{ opacity: 0.7 }}>baseUrl:</span>{" "}
        <span style={{ wordBreak: "break-all" }}>{baseUrlLabel}</span>
      </div>
      <div data-testid="text-debug-front-slug">
        <span style={{ opacity: 0.7 }}>frontSlug:</span> {slugLabel}
      </div>
      {info.adminPreview ? (
        <div data-testid="text-debug-admin-preview" style={{ marginTop: 2, color: "#ffd66b" }}>
          adminPreview: aktiv
        </div>
      ) : null}
    </div>
  );
}
