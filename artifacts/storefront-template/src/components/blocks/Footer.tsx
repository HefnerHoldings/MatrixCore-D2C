import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface FooterProps {
  variant?: "placeholder";
}

export function Footer(_props: FooterProps = {}) {
  return (
    <PlaceholderShell blockName="Footer" minHeight={220}>
      <PlaceholderGrid columns={4}>
        <PlaceholderField label="footer.kol.1" kind="list" minHeight={120} />
        <PlaceholderField label="footer.kol.2" kind="list" minHeight={120} />
        <PlaceholderField label="footer.kol.3" kind="list" minHeight={120} />
        <PlaceholderField label="footer.nyhetsbrev" kind="text" minHeight={120} />
      </PlaceholderGrid>
      <PlaceholderField label="footer.copyright" kind="text" />
    </PlaceholderShell>
  );
}
