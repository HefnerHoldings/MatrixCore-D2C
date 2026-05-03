import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface USPStripeProps {
  variant?: "placeholder";
}

export function USPStripe(_props: USPStripeProps = {}) {
  return (
    <PlaceholderShell blockName="USPStripe" minHeight={120}>
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="usp.1" kind="text" minHeight={64} />
        <PlaceholderField label="usp.2" kind="text" minHeight={64} />
        <PlaceholderField label="usp.3" kind="text" minHeight={64} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
