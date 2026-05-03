// Kombinert tom-skinn for desktop-mega-meny og mobil-meny.

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export type MegaMenyVariant = "placeholder" | "desktop" | "mobil";

export interface MegaMenyProps {
  variant?: MegaMenyVariant;
}

export function MegaMeny({ variant = "placeholder" }: MegaMenyProps) {
  if (variant === "mobil") {
    return (
      <PlaceholderShell blockName="MegaMeny" variantLabel="mobil" minHeight={260}>
        <PlaceholderGrid>
          <PlaceholderField label="mobil.toppbar" kind="text" />
          {Array.from({ length: 5 }).map((_, i) => (
            <PlaceholderField key={i} label={`mobil.lenke.${i + 1}`} kind="text" />
          ))}
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  if (variant === "desktop") {
    return (
      <PlaceholderShell blockName="MegaMeny" variantLabel="desktop" minHeight={220}>
        <PlaceholderGrid columns={4}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} style={{ display: "grid", gap: 6 }}>
              <PlaceholderField label={`mega.kol.${i + 1}.tittel`} kind="text" />
              <PlaceholderField label={`mega.kol.${i + 1}.lenker`} kind="list" minHeight={90} />
            </div>
          ))}
        </PlaceholderGrid>
      </PlaceholderShell>
    );
  }
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <MegaMeny variant="desktop" />
      <MegaMeny variant="mobil" />
    </div>
  );
}
