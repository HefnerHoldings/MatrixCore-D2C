// Kombinert tom-skinn for desktop-mega-meny og mobil-meny.

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export type MegaMenyVariant = "placeholder" | "desktop" | "mobil" | "data";

export interface MegaMenyProps {
  variant?: MegaMenyVariant;
  demoData?: boolean;
}

export function MegaMeny({ variant = "placeholder", demoData = false }: MegaMenyProps) {
  const demo = demoData || variant === "data";
  const layout: MegaMenyVariant = variant === "data" ? "placeholder" : variant;
  if (layout === "mobil") {
    return (
      <PlaceholderShell blockName="MegaMeny" variantLabel="mobil" minHeight={260} demo={demo}>
        <PlaceholderGrid>
          <PlaceholderField label="mobil.toppbar" kind="text" demo={demo} />
          {Array.from({ length: 5 }).map((_, i) => (
            <PlaceholderField
              key={i}
              label={`mobil.lenke.${i + 1}`}
              kind="text"
              demo={demo}
            />
          ))}
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  if (layout === "desktop") {
    return (
      <PlaceholderShell blockName="MegaMeny" variantLabel="desktop" minHeight={220} demo={demo}>
        <PlaceholderGrid columns={4}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} style={{ display: "grid", gap: 6 }}>
              <PlaceholderField
                label={`mega.kol.${i + 1}.tittel`}
                kind="text"
                demo={demo}
              />
              <PlaceholderField
                label={`mega.kol.${i + 1}.lenker`}
                kind="list"
                minHeight={90}
                demo={demo}
              />
            </div>
          ))}
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <MegaMeny variant="desktop" demoData={demo} />
      <MegaMeny variant="mobil" demoData={demo} />
    </div>
  );
}
