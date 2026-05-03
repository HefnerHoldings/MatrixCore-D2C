import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface BundleBlokkProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function BundleBlokk({ variant = "placeholder", demoData = false }: BundleBlokkProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="BundleBlokk" minHeight={200} demo={demo}>
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="bundle.komp.1" kind="image" minHeight={120} demo={demo} />
        <PlaceholderField label="bundle.komp.2" kind="image" minHeight={120} demo={demo} />
        <PlaceholderField label="bundle.komp.3" kind="image" minHeight={120} demo={demo} />
      </PlaceholderGrid>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="bundle.pris" kind="text" demo={demo} />
        <PlaceholderField label="bundle.cta" kind="button" demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
