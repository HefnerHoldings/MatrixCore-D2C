import type { CSSProperties, ReactNode } from "react";

export interface SideSkallProps {
  side: string;
  beskrivelse?: string;
  children: ReactNode;
}

const PAGE_STYLE: CSSProperties = {
  display: "grid",
  gap: 16,
  padding: 16,
  background: "#e2e8f0",
  minHeight: "100vh",
  fontFamily: "system-ui, sans-serif",
  color: "#0f172a",
};

const HEADER_STYLE: CSSProperties = {
  background: "#0f172a",
  color: "#f8fafc",
  padding: "10px 14px",
  borderRadius: 8,
  display: "flex",
  alignItems: "baseline",
  gap: 12,
  flexWrap: "wrap",
};

const TAG_STYLE: CSSProperties = {
  background: "#1e293b",
  color: "#cbd5f5",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
  letterSpacing: 0.4,
  textTransform: "uppercase",
};

export function SideSkall({ side, beskrivelse, children }: SideSkallProps) {
  return (
    <main
      data-testid={`side-skall-${side}`}
      data-side={side}
      style={PAGE_STYLE}
    >
      <header style={HEADER_STYLE}>
        <span style={TAG_STYLE}>Side</span>
        <strong style={{ fontSize: 16 }}>{side}</strong>
        {beskrivelse && (
          <span style={{ color: "#cbd5f5", fontSize: 13 }}>{beskrivelse}</span>
        )}
      </header>
      <div style={{ display: "grid", gap: 16 }}>{children}</div>
    </main>
  );
}
