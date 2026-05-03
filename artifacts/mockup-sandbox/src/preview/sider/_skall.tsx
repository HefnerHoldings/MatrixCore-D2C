import { Children, cloneElement, isValidElement } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useDemoFlag } from "@/hooks/useDemoFlag";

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

const DEMO_BADGE_STYLE: CSSProperties = {
  background: "#16a34a",
  color: "#f8fafc",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
  letterSpacing: 0.4,
  textTransform: "uppercase",
};

export function SideSkall({ side, beskrivelse, children }: SideSkallProps) {
  const demo = useDemoFlag();
  const decoratedChildren = demo
    ? Children.map(children, (child) =>
        isValidElement(child)
          ? cloneElement(child, { demoData: true } as Record<string, unknown>)
          : child,
      )
    : children;
  return (
    <main
      data-testid={`side-skall-${side}`}
      data-side={side}
      {...(demo ? { "data-demo": "true" } : {})}
      style={PAGE_STYLE}
    >
      <header style={HEADER_STYLE}>
        <span style={TAG_STYLE}>Side</span>
        <strong style={{ fontSize: 16 }}>{side}</strong>
        {beskrivelse && (
          <span style={{ color: "#cbd5f5", fontSize: 13 }}>{beskrivelse}</span>
        )}
        {demo && <span style={DEMO_BADGE_STYLE}>data</span>}
      </header>
      <div style={{ display: "grid", gap: 16 }}>{decoratedChildren}</div>
    </main>
  );
}
