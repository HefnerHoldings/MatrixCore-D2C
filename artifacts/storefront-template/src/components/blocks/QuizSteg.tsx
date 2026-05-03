import { PlaceholderShell, PlaceholderField, PlaceholderGrid } from "./_placeholder";

export interface QuizStegProps {
  variant?: "placeholder";
}

export function QuizSteg(_props: QuizStegProps = {}) {
  return (
    <PlaceholderShell blockName="QuizSteg" minHeight={260}>
      <PlaceholderField label="quiz.fremdrift" kind="text" />
      <PlaceholderGrid>
        <PlaceholderField label="quiz.spørsmål" kind="text" minHeight={60} />
        <PlaceholderGrid columns={2}>
          {Array.from({ length: 4 }).map((_, i) => (
            <PlaceholderField key={i} label={`quiz.svar.${i + 1}`} kind="button" minHeight={56} />
          ))}
        </PlaceholderGrid>
        <PlaceholderField label="quiz.neste" kind="button" />
      </PlaceholderGrid>
    </PlaceholderShell>
  );
}
