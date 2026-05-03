import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface LojalitetsWidgetProps {
  variant?: "placeholder";
}

export function LojalitetsWidget(_props: LojalitetsWidgetProps = {}) {
  return (
    <PlaceholderShell blockName="LojalitetsWidget" minHeight={170}>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="lojalitet.poeng" kind="text" minHeight={80} />
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceholderField label="lojalitet.nivå" kind="text" />
          <PlaceholderField label="lojalitet.cta" kind="button" />
        </div>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
