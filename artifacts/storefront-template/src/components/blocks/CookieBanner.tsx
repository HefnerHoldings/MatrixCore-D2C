// Egen blokk fra components/CookieBanner.tsx — kun tom-skinn (uten SDK-kall).

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface CookieBannerProps {
  variant?: "placeholder";
}

export function CookieBanner(_props: CookieBannerProps = {}) {
  return (
    <PlaceholderShell blockName="CookieBanner" minHeight={150}>
      <PlaceholderField label="cookie.tekst" kind="text" minHeight={70} />
      <PlaceholderGrid columns={3}>
        <PlaceholderField label="cookie.accepter" kind="button" />
        <PlaceholderField label="cookie.tilpass" kind="button" />
        <PlaceholderField label="cookie.avvis" kind="button" />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
