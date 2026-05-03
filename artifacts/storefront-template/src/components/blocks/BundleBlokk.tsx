import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface BundleBlokkProps {
  variant?: "placeholder";
}

export function BundleBlokk(_props: BundleBlokkProps = {}) {
  return (
    <PlaceholderShell blockName="BundleBlokk" minHeight={200}>
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="bundle.komp.1" kind="image" minHeight={120} />
        <PlaceholderField label="bundle.komp.2" kind="image" minHeight={120} />
        <PlaceholderField label="bundle.komp.3" kind="image" minHeight={120} />
      </PlaceholderGrid>
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="bundle.pris" kind="text" />
        <PlaceholderField label="bundle.cta" kind="button" />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
