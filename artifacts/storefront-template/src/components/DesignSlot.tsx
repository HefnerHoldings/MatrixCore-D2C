// Task #772 — DesignSlot. Standardisert "tom-skinn"-merking for hver
// designblokk på en storefront-side.
//
// I design-modus (`?design=1` i URL eller `import.meta.env.DEV`) tegnes
// en stiplet ramme + label så vibe-coderen umiddelbart ser hva som må
// designes. Ellers rendrer komponenten faktisk innhold (children) eller
// en diskret "tom-skinn"-fallback når slot-en ikke er konfigurert ennå.
//
// Hver instans setter `data-design-slot=<id>` og
// `data-design-status=placeholder|configured` på root-elementet, slik
// at Designer-oversikten (Task C) kan plukke dem opp via en lett
// HTML-parse uten å trenge en egen API-rute.

import { type ReactNode, useEffect, useState } from "react";

const DESIGN_QUERY_FLAG = "design";

export function isDesignMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get(DESIGN_QUERY_FLAG) === "1") return true;
  } catch {
    /* ignore */
  }
  // Vite/dev-modus rendrer alltid skinnet for hjelp under utvikling.
  const env = (import.meta as { env?: { DEV?: boolean } }).env;
  return env?.DEV === true;
}

export interface DesignSlotProps {
  /** Unik nøkkel for slot-en innenfor siden, f.eks. "hero". */
  id: string;
  /** Menneskelig label vist i preview-modus, f.eks. "Hero-banner". */
  label: string;
  /** Kort hint om hva slot-en skal inneholde — vises i overlayet. */
  hint?: string;
  /**
   * Innhold når slot-en er konfigurert (fra `front_conversion_config`
   * eller liknende). Når `undefined`/`null` ansees slot-en som
   * `placeholder` og fronten viser "tom-skinn"-fallback i live-modus.
   */
  children?: ReactNode;
}

export function DesignSlot({ id, label, hint, children }: DesignSlotProps) {
  // Re-evaluer på første render i jsdom-tester der window.location er
  // satt synkront, men `import.meta.env.DEV` kan variere mellom
  // bundlere. useState gjør første render deterministisk per render-tre.
  const [designMode] = useState<boolean>(() => isDesignMode());
  const status: "configured" | "placeholder" = children ? "configured" : "placeholder";

  if (designMode) {
    return (
      <div
        data-design-slot={id}
        data-design-status={status}
        data-testid={`design-slot-${id}`}
        style={{
          border: "2px dashed #b07aff",
          borderRadius: 6,
          padding: "10px 12px",
          margin: "10px 0",
          background: status === "configured" ? "#f7f3ff" : "#faf9fc",
        }}
      >
        <div
          style={{
            fontSize: 11,
            color: "#6b3fc6",
            textTransform: "uppercase",
            letterSpacing: "0.05em",
            marginBottom: 6,
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span>{label}</span>
          <span data-testid={`design-slot-status-${id}`}>
            {status === "configured" ? "konfigurert ✓" : "placeholder"}
          </span>
        </div>
        {hint && (
          <div style={{ fontSize: 12, color: "#555", marginBottom: 6 }}>{hint}</div>
        )}
        <div>
          {children ?? (
            <em data-testid={`design-slot-empty-${id}`} style={{ color: "#888", fontSize: 12 }}>
              (ingen innhold konfigurert ennå)
            </em>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-design-slot={id}
      data-design-status={status}
      data-testid={`design-slot-${id}`}
    >
      {children ?? (
        <div
          data-testid={`design-slot-empty-${id}`}
          style={{
            border: "1px solid #eee",
            borderRadius: 6,
            padding: "12px 14px",
            margin: "8px 0",
            color: "#888",
            fontSize: 13,
            background: "#fafafa",
          }}
        >
          {/* tom-skinn — synlig men diskret */}
          <strong>{label}</strong> kommer snart.
        </div>
      )}
    </div>
  );
}

// Hjelpefunksjon for tester / Designer-oversikten: scanner et DOM-tre
// og returnerer alle slot-er med status. Eksportert så Task C kan kalle
// den fra både klient (admin-iframe) og server (lett HTML-parse).
export function listDesignSlots(root: ParentNode): Array<{ id: string; status: "configured" | "placeholder" }> {
  const out: Array<{ id: string; status: "configured" | "placeholder" }> = [];
  const nodes = root.querySelectorAll<HTMLElement>("[data-design-slot]");
  nodes.forEach((node) => {
    const id = node.getAttribute("data-design-slot");
    const rawStatus = node.getAttribute("data-design-status");
    if (!id) return;
    const status = rawStatus === "configured" ? "configured" : "placeholder";
    out.push({ id, status });
  });
  return out;
}

