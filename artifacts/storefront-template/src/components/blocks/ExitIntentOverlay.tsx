// Egen blokk fra components/ExitIntentOverlay.tsx — kun tom-skinn (uten hooks/backend).

import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface ExitIntentOverlayProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function ExitIntentOverlay({
  variant = "placeholder",
  demoData = false,
}: ExitIntentOverlayProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="ExitIntentOverlay" minHeight={260} demo={demo}>
      <PlaceholderGrid>
        <PlaceholderField label="exit.title" kind="text" demo={demo} />
        <PlaceholderField label="exit.body" kind="text" minHeight={70} demo={demo} />
        <PlaceholderField label="exit.email-input" kind="text" demo={demo} />
        <PlaceholderGrid columns={2}>
          <PlaceholderField label="exit.cta" kind="button" demo={demo} />
          <PlaceholderField label="exit.dismiss" kind="button" demo={demo} />
        </PlaceholderGrid>
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
