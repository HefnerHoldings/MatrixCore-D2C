import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface FooterProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function Footer({ variant = "placeholder", demoData = false }: FooterProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="Footer" minHeight={220} demo={demo}>
      <PlaceholderGrid columns={4}>
        <PlaceholderField label="footer.kol.1" kind="list" minHeight={120} demo={demo} />
        <PlaceholderField label="footer.kol.2" kind="list" minHeight={120} demo={demo} />
        <PlaceholderField label="footer.kol.3" kind="list" minHeight={120} demo={demo} />
        <PlaceholderField label="footer.nyhetsbrev" kind="text" minHeight={120} demo={demo} />
      </PlaceholderGrid>
      <PlaceholderField label="footer.copyright" kind="text" demo={demo} />
    </PlaceholderShell>
  );
}
