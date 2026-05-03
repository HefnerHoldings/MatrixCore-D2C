import type { CSSProperties, ReactNode } from "react";
import { getDemoValue, renderDemoValue } from "./_demoData";

export interface PlaceholderShellProps {
  /** Navn på blokken. Vises som chips øverst i hjørnet. */
  blockName: string;
  /** Variant-etikett (f.eks. "video", "4-opp"). Valgfri. */
  variantLabel?: string;
  /** Min-høyde for blokk-flaten i px. Default 160. */
  minHeight?: number;
  /** Innhold (typisk en grid med PlaceholderField-er). */
  children?: ReactNode;
  /** Ekstra style-overrides på ytterboksen. */
  style?: CSSProperties;
  /** Når true, vises blokken med "data"-styling og demo-badge. */
  demo?: boolean;
}

const SHELL_STYLE: CSSProperties = {
  position: "relative",
  border: "2px dashed #94a3b8",
  borderRadius: 8,
  background: "#f8fafc",
  padding: "1.5rem 1.25rem 1.25rem",
  fontFamily: "system-ui, sans-serif",
  color: "#334155",
};

const SHELL_STYLE_DEMO: CSSProperties = {
  position: "relative",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  background: "#ffffff",
  padding: "1.5rem 1.25rem 1.25rem",
  fontFamily: "system-ui, sans-serif",
  color: "#0f172a",
};

const LABEL_STYLE: CSSProperties = {
  position: "absolute",
  top: -10,
  left: 12,
  background: "#1e293b",
  color: "#f8fafc",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
  letterSpacing: 0.4,
  textTransform: "uppercase",
};

const VARIANT_STYLE: CSSProperties = {
  position: "absolute",
  top: -10,
  right: 12,
  background: "#475569",
  color: "#f8fafc",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
};

const DEMO_BADGE_STYLE: CSSProperties = {
  ...VARIANT_STYLE,
  background: "#16a34a",
  letterSpacing: 0.4,
  textTransform: "uppercase",
};

export function PlaceholderShell({
  blockName,
  variantLabel,
  minHeight = 160,
  children,
  style,
  demo = false,
}: PlaceholderShellProps) {
  const baseStyle = demo ? SHELL_STYLE_DEMO : SHELL_STYLE;
  return (
    <section
      data-testid={`placeholder-${blockName}`}
      data-block={blockName}
      data-variant={variantLabel ?? (demo ? "data" : "placeholder")}
      {...(demo ? { "data-demo": "true" } : {})}
      style={{ ...baseStyle, minHeight, ...style }}
    >
      <span style={LABEL_STYLE}>{blockName}</span>
      {variantLabel && <span style={VARIANT_STYLE}>{variantLabel}</span>}
      {demo && (
        <span
          style={{
            ...DEMO_BADGE_STYLE,
            right: variantLabel ? 70 : 12,
          }}
        >
          data
        </span>
      )}
      {children}
    </section>
  );
}

export interface PlaceholderFieldProps {
  /** Feltnavn — vises etter "Bytt ut: ". */
  label: string;
  /** Min-høyde for feltet i px. Default 48. */
  minHeight?: number;
  /** "image" | "text" | "button" | "video" — bare for ikon-hint. */
  kind?: "image" | "text" | "button" | "video" | "list";
  style?: CSSProperties;
  /** Når true, slås demo-data på for feltet (rendrer realistisk innhold). */
  demo?: boolean;
}

const FIELD_STYLE: CSSProperties = {
  border: "1px dashed #cbd5e1",
  borderRadius: 6,
  background: "#ffffff",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#64748b",
  fontSize: 13,
  padding: "0.5rem",
  textAlign: "center",
};

const FIELD_STYLE_DEMO: CSSProperties = {
  border: "1px solid #e2e8f0",
  borderRadius: 6,
  background: "#ffffff",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#0f172a",
  fontSize: 13,
  padding: "0.5rem",
  textAlign: "center",
  overflow: "hidden",
};

const KIND_HINT: Record<NonNullable<PlaceholderFieldProps["kind"]>, string> = {
  image: "🖼",
  text: "📝",
  button: "🔘",
  video: "🎬",
  list: "📋",
};

export function PlaceholderField({
  label,
  minHeight = 48,
  kind,
  style,
  demo = false,
}: PlaceholderFieldProps) {
  const demoValue = demo ? getDemoValue(label) : undefined;
  if (demoValue !== undefined) {
    const isMedia =
      typeof demoValue === "object" &&
      (demoValue.type === "image" || demoValue.type === "video");
    return (
      <div
        data-testid={`field-${label}`}
        data-demo="true"
        style={{
          ...FIELD_STYLE_DEMO,
          minHeight,
          padding: isMedia ? 0 : FIELD_STYLE_DEMO.padding,
          ...style,
        }}
      >
        {renderDemoValue(demoValue)}
      </div>
    );
  }
  const hint = kind ? KIND_HINT[kind] : null;
  return (
    <div
      data-testid={`field-${label}`}
      style={{ ...FIELD_STYLE, minHeight, ...style }}
    >
      <span>
        {hint ? `${hint} ` : ""}Bytt ut: {label}
      </span>
    </div>
  );
}

export interface PlaceholderGridProps {
  /** Antall kolonner. Default 1. */
  columns?: number;
  /** Mellomrom mellom celler i px. Default 12. */
  gap?: number;
  children?: ReactNode;
}

export function PlaceholderGrid({ columns = 1, gap = 12, children }: PlaceholderGridProps) {
  return (
    <div
      style={{
        marginTop: 16,
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gap,
      }}
    >
      {children}
    </div>
  );
}
