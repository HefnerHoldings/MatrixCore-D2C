// Egen blokk fra components/SegmentHero.tsx — kun tom-skinn (uten useSegment-hook).

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export type SegmentHeroVariant = "placeholder" | "anonym" | "returnerende" | "abonnent";

export interface SegmentHeroProps {
  variant?: SegmentHeroVariant;
}

export function SegmentHero({ variant = "placeholder" }: SegmentHeroProps) {
  const label = variant === "placeholder" ? undefined : variant;
  return (
    <PlaceholderShell blockName="SegmentHero" variantLabel={label} minHeight={240}>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label={`segment.${variant}.image`} kind="image" minHeight={140} />
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceholderField label={`segment.${variant}.title`} kind="text" />
          <PlaceholderField label={`segment.${variant}.body`} kind="text" minHeight={80} />
          <PlaceholderField label={`segment.${variant}.cta`} kind="button" />
        </div>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
