import {
  PlaceholderShell,
  PlaceholderField,
  PlaceholderGrid,
} from "./_placeholder";

export type ProduktGridVariant = "placeholder" | "4-opp" | "3-opp" | "karusell";

export interface ProduktGridProps {
  variant?: ProduktGridVariant;
}

function ProduktKortPlaceholder({ index }: { index: number }) {
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <PlaceholderField label={`produkt.${index}.image`} kind="image" minHeight={120} />
      <PlaceholderField label={`produkt.${index}.title`} kind="text" />
      <PlaceholderField label={`produkt.${index}.pris`} kind="text" />
    </div>
  );
}

export function ProduktGrid({ variant = "placeholder" }: ProduktGridProps) {
  if (variant === "karusell") {
    return (
      <PlaceholderShell blockName="ProduktGrid" variantLabel="karusell" minHeight={220}>
        <div
          style={{
            marginTop: 16,
            display: "flex",
            gap: 12,
            overflowX: "auto",
            paddingBottom: 8,
          }}
        >
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} style={{ minWidth: 180 }}>
              <ProduktKortPlaceholder index={i + 1} />
            </div>
          ))}
        </div>
      </PlaceholderShell>
    );
  }
  const cols = variant === "3-opp" ? 3 : 4;
  return (
    <PlaceholderShell
      blockName="ProduktGrid"
      variantLabel={variant === "placeholder" ? undefined : variant}
      minHeight={240}
    >
      <PlaceholderGrid columns={cols}>
        {Array.from({ length: cols }).map((_, i) => (
          <ProduktKortPlaceholder key={i} index={i + 1} />
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
