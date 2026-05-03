// Placeholder-blokk for AR-lett "Se på meg"-overlay i mockup-sandkassen.
// Viser opplastings-felt, fargevelger og før-/etter-flate så designere
// kan se layout før vi har en ekte generering.
import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface TryOnBlokkProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function TryOnBlokk({ variant = "placeholder", demoData = false }: TryOnBlokkProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="TryOnBlokk" minHeight={360} demo={demo}>
      <PlaceholderField label="tryon.tittel" kind="text" demo={demo} />
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="tryon.original" kind="image" minHeight={220} demo={demo} />
        <PlaceholderField label="tryon.resultat" kind="image" minHeight={220} demo={demo} />
      </PlaceholderGrid>
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="tryon.fargenyanse.lys" kind="button" minHeight={48} demo={demo} />
        <PlaceholderField label="tryon.fargenyanse.medium" kind="button" minHeight={48} demo={demo} />
        <PlaceholderField label="tryon.fargenyanse.mørk" kind="button" minHeight={48} demo={demo} />
      </PlaceholderGrid>
      <PlaceholderGrid>
        <PlaceholderField label="tryon.last.opp.bilde" kind="button" demo={demo} />
        <PlaceholderField label="tryon.gdpr.samtykke" kind="text" demo={demo} />
        <PlaceholderField label="tryon.legg.i.kurv" kind="button" demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
