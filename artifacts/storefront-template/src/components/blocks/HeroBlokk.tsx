import {
  PlaceholderShell,
  PlaceholderField,
  PlaceholderGrid,
} from "./_placeholder";

export type HeroVariant = "placeholder" | "video" | "bilde" | "tekst" | "data";

export interface HeroBlokkProps {
  variant?: HeroVariant;
  /** Når true, rendres feltene med realistiske demo-data. */
  demoData?: boolean;
}

export function HeroBlokk({ variant = "placeholder", demoData = false }: HeroBlokkProps) {
  const demo = demoData || variant === "data";
  const layout: HeroVariant = variant === "data" ? "placeholder" : variant;
  if (layout === "video") {
    return (
      <PlaceholderShell blockName="HeroBlokk" variantLabel="video" minHeight={320} demo={demo}>
        <PlaceholderField label="hero.video" kind="video" minHeight={220} demo={demo} />
        <PlaceholderGrid columns={2}>
          <PlaceholderField label="hero.title" kind="text" demo={demo} />
          <PlaceholderField label="hero.cta" kind="button" demo={demo} />
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  if (layout === "bilde") {
    return (
      <PlaceholderShell blockName="HeroBlokk" variantLabel="bilde" minHeight={300} demo={demo}>
        <PlaceholderGrid columns={2}>
          <PlaceholderField label="hero.image" kind="image" minHeight={200} demo={demo} />
          <div style={{ display: "grid", gap: 8 }}>
            <PlaceholderField label="hero.title" kind="text" demo={demo} />
            <PlaceholderField label="hero.body" kind="text" minHeight={80} demo={demo} />
            <PlaceholderField label="hero.cta" kind="button" demo={demo} />
          </div>
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  if (layout === "tekst") {
    return (
      <PlaceholderShell blockName="HeroBlokk" variantLabel="tekst" minHeight={260} demo={demo}>
        <PlaceholderGrid>
          <PlaceholderField label="hero.eyebrow" kind="text" demo={demo} />
          <PlaceholderField label="hero.title" kind="text" minHeight={64} demo={demo} />
          <PlaceholderField label="hero.body" kind="text" minHeight={100} demo={demo} />
          <PlaceholderField label="hero.cta" kind="button" demo={demo} />
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  return (
    <PlaceholderShell blockName="HeroBlokk" minHeight={260} demo={demo}>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="hero.media" kind="image" minHeight={160} demo={demo} />
        <div style={{ display: "grid", gap: 8 }}>
          <PlaceholderField label="hero.title" kind="text" demo={demo} />
          <PlaceholderField label="hero.cta" kind="button" demo={demo} />
        </div>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
