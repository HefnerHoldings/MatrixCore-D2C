import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface FAQTrekkspillProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function FAQTrekkspill({
  variant = "placeholder",
  demoData = false,
}: FAQTrekkspillProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="FAQTrekkspill" minHeight={220} demo={demo}>
      <PlaceholderGrid>
        {Array.from({ length: 4 }).map((_, i) => (
          <PlaceholderField
            key={i}
            label={`faq.${i + 1}.spørsmål`}
            kind="text"
            minHeight={44}
            demo={demo}
          />
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
