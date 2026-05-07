import type { ConnectorField } from "./types";

import { useTranslation } from "react-i18next";
export function ConfigFieldInput({ field, value, onChange }: {
  field: ConnectorField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const inputStyle = { padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, width: "100%" } as const;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 8, alignItems: "center", marginBottom: 6 }}>
      <label title={field.helpText}>{field.label}{field.required ? " *" : ""}</label>
      {field.type === "select" && field.options ? (
        <select
          data-testid={`select-config-${field.key}`}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        >
          <option value="">{t("configFieldInput:velg")}</option>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === "boolean" ? (
        <input
          type="checkbox"
          data-testid={`checkbox-config-${field.key}`}
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
      ) : field.type === "json" ? (
        <textarea
          data-testid={`textarea-config-${field.key}`}
          value={typeof value === "string" ? value : value ? JSON.stringify(value, null, 2) : ""}
          onChange={(e) => onChange(e.target.value)}
          rows={5}
          style={{ ...inputStyle, fontFamily: "monospace" }}
        />
      ) : (
        <input
          type="text"
          data-testid={`input-config-${field.key}`}
          value={String(value ?? "")}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        />
      )}
    </div>
  );
}
