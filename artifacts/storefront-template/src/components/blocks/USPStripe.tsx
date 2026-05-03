import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface USPStripeProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function USPStripe({ variant = "placeholder", demoData = false }: USPStripeProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="USPStripe" minHeight={120} demo={demo}>
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="usp.1" kind="text" minHeight={64} demo={demo} />
        <PlaceholderField label="usp.2" kind="text" minHeight={64} demo={demo} />
        <PlaceholderField label="usp.3" kind="text" minHeight={64} demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
