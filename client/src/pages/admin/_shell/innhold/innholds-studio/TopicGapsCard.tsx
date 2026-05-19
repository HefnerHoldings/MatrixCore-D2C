import { Card, StatusPill } from "../../shared/_shell";
import type { TopicGap } from "@/hooks/useAdminApi";
import { StateNote, ErrorNote } from "./helpers";
import i18n from "@/i18n";

export function TopicGapsCard({
  isLoading,
  isError,
  isSuccess,
  error,
  topicGaps,
}: {
  isLoading: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  topicGaps: TopicGap[];
}) {
  return (
    <Card
      title="Tema-hull — underdekkede kategorier"
      subtitle={i18n.t("adminI18n.topicGapsCard.subtitle", "AI peker på områder med få artikler eller lav trafikk")}
    >
      {isLoading && <StateNote testId="state-gaps-loading">Henter tema-hull…</StateNote>}
      {isError && (
        <ErrorNote
          testId="state-gaps-error"
          message={`Kunne ikke hente tema-hull: ${(error as Error).message}`}
        />
      )}
      {isSuccess && topicGaps.length === 0 && (
        <StateNote testId="state-gaps-empty">
          {i18n.t("adminI18n.topicGapsCard.ingenHull", "Alle kategorier har god dekning og trafikk — ingen åpenbare hull akkurat nå.")}
        </StateNote>
      )}
      {isSuccess && topicGaps.length > 0 && (
        <ul className="grid grid-cols-2 gap-2" data-testid="list-topic-gaps">
          {topicGaps.map((g) => (
            <li
              key={g.categoryId}
              className="border border-slate-100 rounded-md p-3 hover:border-slate-300"
              data-testid={`row-topic-gap-${g.categoryId}`}
            >
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-slate-800">{g.categoryName}</div>
                <StatusPill tone={g.articleCount < 3 ? "crit" : "warn"}>
                  {g.articleCount} artikler
                </StatusPill>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {g.views30d} visninger siste 30 d
                {g.suggestedKeyword ? ` · forslag: «${g.suggestedKeyword}»` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
