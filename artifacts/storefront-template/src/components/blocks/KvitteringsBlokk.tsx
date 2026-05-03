import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface KvitteringsBlokkProps {
  variant?: "placeholder";
}

export function KvitteringsBlokk(_props: KvitteringsBlokkProps = {}) {
  return (
    <PlaceholderShell blockName="KvitteringsBlokk" minHeight={260}>
      <PlaceholderField label="kvittering.takk" kind="text" />
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="kvittering.ordrenr" kind="text" />
        <PlaceholderField label="kvittering.status" kind="text" />
      </PlaceholderGrid>
      <PlaceholderField label="kvittering.linjer" kind="list" minHeight={100} />
      <PlaceholderField label="kvittering.cta" kind="button" />
    </PlaceholderShell>
  );
}
