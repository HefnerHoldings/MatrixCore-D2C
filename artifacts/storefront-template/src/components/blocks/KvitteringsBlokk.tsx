import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface KvitteringsBlokkProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function KvitteringsBlokk({
  variant = "placeholder",
  demoData = false,
}: KvitteringsBlokkProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="KvitteringsBlokk" minHeight={260} demo={demo}>
      <PlaceholderField label="kvittering.takk" kind="text" demo={demo} />
      <PlaceholderGrid columns={2}>
        <PlaceholderField label="kvittering.ordrenr" kind="text" demo={demo} />
        <PlaceholderField label="kvittering.status" kind="text" demo={demo} />
      </PlaceholderGrid>
      <PlaceholderField label="kvittering.linjer" kind="list" minHeight={100} demo={demo} />
      <PlaceholderField label="kvittering.cta" kind="button" demo={demo} />
    </PlaceholderShell>
  );
}
