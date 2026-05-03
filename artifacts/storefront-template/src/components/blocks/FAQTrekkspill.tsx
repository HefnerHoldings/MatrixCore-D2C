import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface FAQTrekkspillProps {
  variant?: "placeholder";
}

export function FAQTrekkspill(_props: FAQTrekkspillProps = {}) {
  return (
    <PlaceholderShell blockName="FAQTrekkspill" minHeight={220}>
      <PlaceholderGrid>
        {Array.from({ length: 4 }).map((_, i) => (
          <PlaceholderField
            key={i}
            label={`faq.${i + 1}.spørsmål`}
            kind="text"
            minHeight={44}
          />
        ))}
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
