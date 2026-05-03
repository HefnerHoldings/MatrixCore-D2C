import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface AnmeldelsesStripeProps {
  variant?: "placeholder";
}

export function AnmeldelsesStripe(_props: AnmeldelsesStripeProps = {}) {
  return (
    <PlaceholderShell blockName="AnmeldelsesStripe" minHeight={180}>
      <PlaceholderGrid columns={3}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} style={{ display: "grid", gap: 6 }}>
            <PlaceholderField label={`anmeldelse.${i + 1}.stjerner`} kind="text" />
            <PlaceholderField label={`anmeldelse.${i + 1}.tekst`} kind="text" minHeight={70} />
            <PlaceholderField label={`anmeldelse.${i + 1}.navn`} kind="text" />
          </div>
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
