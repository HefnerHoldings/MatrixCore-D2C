import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface AnmeldelsesStripeProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function AnmeldelsesStripe({
  variant = "placeholder",
  demoData = false,
}: AnmeldelsesStripeProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="AnmeldelsesStripe" minHeight={180} demo={demo}>
      <PlaceholderGrid columns={3}>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} style={{ display: "grid", gap: 6 }}>
            <PlaceholderField
              label={`anmeldelse.${i + 1}.stjerner`}
              kind="text"
              demo={demo}
            />
            <PlaceholderField
              label={`anmeldelse.${i + 1}.tekst`}
              kind="text"
              minHeight={70}
              demo={demo}
            />
            <PlaceholderField
              label={`anmeldelse.${i + 1}.navn`}
              kind="text"
              demo={demo}
            />
          </div>
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
