// Egen blokk fra components/CookieBanner.tsx — kun tom-skinn (uten SDK-kall).

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface CookieBannerProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function CookieBanner({
  variant = "placeholder",
  demoData = false,
}: CookieBannerProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="CookieBanner" minHeight={150} demo={demo}>
      <PlaceholderField label="cookie.tekst" kind="text" minHeight={70} demo={demo} />
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="cookie.accepter" kind="button" demo={demo} />
        <PlaceholderField label="cookie.tilpass" kind="button" demo={demo} />
        <PlaceholderField label="cookie.avvis" kind="button" demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
