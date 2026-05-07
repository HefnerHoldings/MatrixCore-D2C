// Rekursiv tre-render for JSON. Klikk på en node setter sourcePath på utkastet.

import { useState, type CSSProperties } from "react";

import { useTranslation } from "react-i18next";
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Bygg JSONPath-segment for en property-key. Bruker dot-notasjon hvis
// nøkkelen er en gyldig identifier, ellers bracket-notasjon.
export function pathSegmentForKey(key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return `.${key}`;
  return `["${key.replace(/"/g, '\\"')}"]`;
}

export function JsonTreeNode({
  value,
  path,
  selectedPath,
  onSelect,
  defaultOpen = true,
}: {
  value: unknown;
  path: string;
  selectedPath: string;
  onSelect: (path: string) => void;
  defaultOpen?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const isSelected = path === selectedPath;
  const isLeaf = !isPlainObject(value) && !Array.isArray(value);

  const baseRowStyle: CSSProperties = {
    padding: "1px 4px",
    borderRadius: 3,
    cursor: "pointer",
    background: isSelected ? "#1a3a4a" : "transparent",
    display: "inline-block",
  };

  if (isLeaf) {
    return (
      <span
        data-testid={`tree-leaf-${path}`}
        onClick={() => onSelect(path)}
        title={t("jsonTreeNode:velgPath", { path: path })}
        style={baseRowStyle}
      >
        <span style={{ color: typeof value === "string" ? "#a0d0a0" : typeof value === "number" ? "#d0c080" : "#c0a0d0" }}>
          {value === null ? "null" : typeof value === "string" ? `"${value}"` : String(value)}
        </span>
      </span>
    );
  }

  if (Array.isArray(value)) {
    return (
      <span>
        <span
          data-testid={`tree-node-${path}`}
          onClick={(e) => { e.stopPropagation(); onSelect(path); setOpen((o) => !o); }}
          style={baseRowStyle}
        >
          [{open ? "" : `${value.length}`}]
        </span>
        {value.length > 0 ? (
          <span
            data-testid={`tree-wildcard-${path}`}
            onClick={(e) => { e.stopPropagation(); onSelect(`${path}[*]`); }}
            style={{ marginLeft: 6, padding: "1px 4px", fontSize: 10, background: selectedPath === `${path}[*]` ? "#1a3a4a" : "#142028", border: "1px solid #2d4a5e", borderRadius: 3, cursor: "pointer", color: "#9bd0e0" }}
            title={t("jsonTreeNode:brukPathAlleElementer", { path: path })}
          >
            [*]
          </span>
        ) : null}
        {open ? (
          <div style={{ marginLeft: 16 }}>
            {value.map((item, i) => {
              const childPath = `${path}[${i}]`;
              return (
                <div key={i}>
                  <span style={{ opacity: 0.6 }}>{i}: </span>
                  <JsonTreeNode value={item} path={childPath} selectedPath={selectedPath} onSelect={onSelect} defaultOpen={false} />
                </div>
              );
            })}
          </div>
        ) : null}
      </span>
    );
  }

  // Plain object
  const entries = Object.entries(value as Record<string, unknown>);
  return (
    <span>
      <span
        data-testid={`tree-node-${path}`}
        onClick={(e) => { e.stopPropagation(); onSelect(path); setOpen((o) => !o); }}
        style={baseRowStyle}
      >
        {`{${open ? "" : `${entries.length}`}}`}
      </span>
      {open ? (
        <div style={{ marginLeft: 16 }}>
          {entries.map(([k, v]) => {
            const childPath = `${path}${pathSegmentForKey(k)}`;
            return (
              <div key={k}>
                <span
                  data-testid={`tree-key-${childPath}`}
                  onClick={(e) => { e.stopPropagation(); onSelect(childPath); }}
                  style={{ color: "#9bd0e0", cursor: "pointer", padding: "1px 2px", borderRadius: 2, background: selectedPath === childPath ? "#1a3a4a" : "transparent" }}
                  title={t("jsonTreeNode:velgChildpath", { childPath: childPath })}
                >
                  {k}
                </span>
                <span style={{ opacity: 0.5 }}>: </span>
                <JsonTreeNode value={v} path={childPath} selectedPath={selectedPath} onSelect={onSelect} defaultOpen={typeof v !== "object" || v === null} />
              </div>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}
