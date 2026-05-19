import { Card, type NerveAccent } from "../../shared/_shell";
import type { EditorialBrief } from "@/hooks/useAdminApi";
import { StateNote, ErrorNote } from "./helpers";

export function EditorialBriefCard({
  accent,
  isLoading,
  isError,
  isSuccess,
  error,
  brief,
  goto,
}: {
  accent: NerveAccent;
  isLoading: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  brief: EditorialBrief | undefined;
  goto: (id: string) => () => void;
}) {
  return (
    <Card title="Redaksjonell brief — i dag" subtitle="Generert av AI co-pilot">
      {isLoading && <StateNote testId="state-brief-loading">Henter dagens brief…</StateNote>}
      {isError && (
        <ErrorNote
          testId="state-brief-error"
          message={`Kunne ikke generere brief: ${(error as Error).message}`}
        />
      )}
      {isSuccess && brief && (
        <div data-testid="card-editorial-brief">
          <div className="text-base font-semibold text-slate-900" data-testid="text-brief-headline">
            {brief.headline}
          </div>
          {brief.bullets.length > 0 && (
            <ul className="mt-2 space-y-1">
              {brief.bullets.map((b, i) => (
                <li key={i} className="text-[13px] text-slate-600 flex items-start gap-2">
                  <span className={`${accent.text} mt-0.5`}>·</span>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
          {brief.recommendedAction && (
            <button
              type="button"
              onClick={goto(brief.recommendedAction.href)}
              className={`mt-3 inline-flex items-center gap-1 text-[12px] ${accent.bg} text-white px-3 py-1.5 rounded`}
              data-testid="btn-brief-action"
            >
              {brief.recommendedAction.label} →
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
