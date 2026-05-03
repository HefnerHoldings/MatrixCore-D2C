import {
  PlaceholderShell,
  PlaceholderField,
  PlaceholderGrid,
} from "./_placeholder";

export type ProduktGridVariant =
  | "placeholder"
  | "4-opp"
  | "3-opp"
  | "karusell"
  | "data";

export interface ProduktGridProps {
  variant?: ProduktGridVariant;
  demoData?: boolean;
}

function ProduktKortPlaceholder({ index, demo }: { index: number; demo: boolean }) {
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <PlaceholderField
        label={`produkt.${index}.image`}
        kind="image"
        minHeight={120}
        demo={demo}
      />
      <PlaceholderField label={`produkt.${index}.title`} kind="text" demo={demo} />
      <PlaceholderField label={`produkt.${index}.pris`} kind="text" demo={demo} />
    </div>
  );
}

export function ProduktGrid({ variant = "placeholder", demoData = false }: ProduktGridProps) {
  const demo = demoData || variant === "data";
  const layout: ProduktGridVariant = variant === "data" ? "placeholder" : variant;
  if (layout === "karusell") {
    return (
      <PlaceholderShell
        blockName="ProduktGrid"
        variantLabel="karusell"
        minHeight={220}
        demo={demo}
      >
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
              <ProduktKortPlaceholder index={i + 1} demo={demo} />
            </div>
          ))}
        </div>
      </PlaceholderShell>
    );
  }
  const cols = layout === "3-opp" ? 3 : 4;
  return (
    <PlaceholderShell
      blockName="ProduktGrid"
      variantLabel={layout === "placeholder" ? undefined : layout}
      minHeight={240}
      demo={demo}
    >
      <PlaceholderGrid columns={cols}>
        {Array.from({ length: cols }).map((_, i) => (
          <ProduktKortPlaceholder key={i} index={i + 1} demo={demo} />
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
