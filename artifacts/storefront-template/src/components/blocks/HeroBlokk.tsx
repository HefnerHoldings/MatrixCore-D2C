import {
  PlaceholderShell,
  PlaceholderField,
  PlaceholderGrid,
} from "./_placeholder";

export type HeroVariant = "placeholder" | "video" | "bilde" | "tekst";

export interface HeroBlokkProps {
  variant?: HeroVariant;
}

export function HeroBlokk({ variant = "placeholder" }: HeroBlokkProps) {
  if (variant === "video") {
    return (
      <PlaceholderShell blockName="HeroBlokk" variantLabel="video" minHeight={320}>
        <PlaceholderField label="hero.video" kind="video" minHeight={220} />
        <PlaceholderGrid columns={2}>
          <PlaceholderField label="hero.title" kind="text" />
          <PlaceholderField label="hero.cta" kind="button" />
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  if (variant === "bilde") {
    return (
      <PlaceholderShell blockName="HeroBlokk" variantLabel="bilde" minHeight={300}>
        <PlaceholderGrid columns={2}>
          <PlaceholderField label="hero.image" kind="image" minHeight={200} />
          <div style={{ display: "grid", gap: 8 }}>
            <PlaceholderField label="hero.title" kind="text" />
            <PlaceholderField label="hero.body" kind="text" minHeight={80} />
            <PlaceholderField label="hero.cta" kind="button" />
          </div>
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  if (variant === "tekst") {
    return (
      <PlaceholderShell blockName="HeroBlokk" variantLabel="tekst" minHeight={260}>
        <PlaceholderGrid>
          <PlaceholderField label="hero.eyebrow" kind="text" />
          <PlaceholderField label="hero.title" kind="text" minHeight={64} />
          <PlaceholderField label="hero.body" kind="text" minHeight={100} />
          <PlaceholderField label="hero.cta" kind="button" />
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  return (
    <PlaceholderShell blockName="HeroBlokk" minHeight={260}>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="hero.media" kind="image" minHeight={160} />
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceholderField label="hero.title" kind="text" />
          <PlaceholderField label="hero.cta" kind="button" />
        </div>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
