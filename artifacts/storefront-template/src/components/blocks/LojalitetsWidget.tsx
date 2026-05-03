import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface LojalitetsWidgetProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function LojalitetsWidget({
  variant = "placeholder",
  demoData = false,
}: LojalitetsWidgetProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="LojalitetsWidget" minHeight={170} demo={demo}>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="lojalitet.poeng" kind="text" minHeight={80} demo={demo} />
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceholderField label="lojalitet.nivå" kind="text" demo={demo} />
          <PlaceholderField label="lojalitet.cta" kind="button" demo={demo} />
        </div>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
