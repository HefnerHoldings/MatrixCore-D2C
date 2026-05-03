import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface QuizStegProps {
  variant?: "placeholder" | "data";
  demoData?: boolean;
}

export function QuizSteg({ variant = "placeholder", demoData = false }: QuizStegProps = {}) {
  const demo = demoData || variant === "data";
  return (
    <PlaceholderShell blockName="QuizSteg" minHeight={260} demo={demo}>
      <PlaceholderField label="quiz.fremdrift" kind="text" demo={demo} />
      <PlaceholderGrid>
        <PlaceholderField label="quiz.spørsmål" kind="text" minHeight={60} demo={demo} />
        <PlaceholderGrid columns={2}>
          {Array.from({ length: 4 }).map((_, i) => (
            <PlaceholderField
              key={i}
              label={`quiz.svar.${i + 1}`}
              kind="button"
              minHeight={56}
              demo={demo}
            />
          ))}
        </PlaceholderGrid>
        <PlaceholderField label="quiz.neste" kind="button" demo={demo} />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
