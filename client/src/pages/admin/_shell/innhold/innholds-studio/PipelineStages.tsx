import { Card, type NerveAccent } from "../../shared/_shell";
import type { ContentStats, JobStatus } from "@/hooks/useAdminApi";
import { StateNote, ErrorNote } from "./helpers";
import { AutoPublishPill } from "./AutoPublishPill";
import i18n from "@/i18n";

export function PipelineStages({
  accent,
  isLoading,
  isError,
  isSuccess,
  error,
  stats,
  jobs,
}: {
  accent: NerveAccent;
  isLoading: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  stats: ContentStats | undefined;
  jobs: JobStatus[] | null;
}) {
  return (
    <Card
      title="Innholds-pipeline"
      subtitle={i18n.t("adminI18n.pipelineStages.subtitle", "Status nå — fra databasen")}
      action={<AutoPublishPill jobs={jobs} />}
    >
      {isLoading && <StateNote testId="state-pipeline-loading">Henter pipeline-tall…</StateNote>}
      {isError && (
        <ErrorNote
          testId="state-pipeline-error"
          message={`Kunne ikke hente innholds-statistikk: ${(error as Error).message}`}
        />
      )}
      {isSuccess && stats && (
        <div className="grid grid-cols-5 gap-2">
          {[
            { stage: i18n.t("adminI18n.pipelineStages.stageIAiKo", "I AI-kø"), n: stats.queued, c: "bg-slate-200", txt: "text-slate-700" },
            { stage: "Utkast", n: stats.drafts, c: accent.soft, txt: accent.text },
            { stage: "Til review", n: stats.needsReview, c: "bg-amber-50", txt: "text-amber-700" },
            {
              stage: "Klar publisering",
              n: Math.max(
                0,
                stats.totalArticles - stats.published - stats.drafts - stats.needsReview - stats.queued,
              ),
              c: "bg-blue-50",
              txt: "text-blue-700",
            },
            { stage: "Publisert", n: stats.published, c: "bg-emerald-50", txt: "text-emerald-700" },
          ].map((s, i, a) => (
            <div key={i} className={`relative p-4 rounded-md ${s.c}`}>
              <div className={`text-[10px] tracking-wider uppercase ${s.txt} font-semibold`}>
                {s.stage}
              </div>
              <div className={`text-3xl font-bold ${s.txt} mt-1`}>{s.n}</div>
              {i < a.length - 1 && (
                <div className="absolute -right-3 top-1/2 -translate-y-1/2 text-slate-400 z-10">→</div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
