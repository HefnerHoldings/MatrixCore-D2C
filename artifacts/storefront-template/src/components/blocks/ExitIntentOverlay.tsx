// Egen blokk fra components/ExitIntentOverlay.tsx — kun tom-skinn (uten hooks/backend).

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface ExitIntentOverlayProps {
  variant?: "placeholder";
}

export function ExitIntentOverlay(_props: ExitIntentOverlayProps = {}) {
  return (
    <PlaceholderShell blockName="ExitIntentOverlay" minHeight={260}>
      <PlaceholderGrid>
        <PlaceholderField label="exit.title" kind="text" />
        <PlaceholderField label="exit.body" kind="text" minHeight={70} />
        <PlaceholderField label="exit.email-input" kind="text" />
        <PlaceholderGrid columns={2}>
          <PlaceholderField label="exit.cta" kind="button" />
          <PlaceholderField label="exit.dismiss" kind="button" />
        </PlaceholderGrid>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
