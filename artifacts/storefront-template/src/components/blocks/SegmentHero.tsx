// Egen blokk fra components/SegmentHero.tsx — kun tom-skinn (uten useSegment-hook).

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export type SegmentHeroVariant =
  | "placeholder"
  | "anonym"
  | "returnerende"
  | "abonnent"
  | "data";

export interface SegmentHeroProps {
  variant?: SegmentHeroVariant;
  demoData?: boolean;
}

export function SegmentHero({ variant = "placeholder", demoData = false }: SegmentHeroProps) {
  const demo = demoData || variant === "data";
  const layout: SegmentHeroVariant = variant === "data" ? "placeholder" : variant;
  const label = layout === "placeholder" ? undefined : layout;
  return (
    <PlaceholderShell blockName="SegmentHero" variantLabel={label} minHeight={240} demo={demo}>
      <PlaceholderGrid columns={2}>
        <PlaceholderField
          label={`segment.${layout}.image`}
          kind="image"
          minHeight={140}
          demo={demo}
        />
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceholderField label={`segment.${layout}.title`} kind="text" demo={demo} />
          <PlaceholderField
            label={`segment.${layout}.body`}
            kind="text"
            minHeight={80}
            demo={demo}
          />
          <PlaceholderField label={`segment.${layout}.cta`} kind="button" demo={demo} />
        </div>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
