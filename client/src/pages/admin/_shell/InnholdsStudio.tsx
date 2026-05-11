import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  NerveShell,
  AiInsightRow,
  ACCENTS,
  innholdNav,
  useNerveNavSelect,
} from "./_shell";
import {
  useContentStats,
  useArticles,
  useContentVolume,
  useContentTypes,
  useContentPublishedThisWeek,
  useContentTopPerformers,
  useEditorialBrief,
  useContentAiActivity,
  useContentTopicGaps,
  useContentAiQueueAnomaly,
  useContentJobStatus,
  useContentAutoFillToday,
  useContentAutoFillRecent,
  useContentUpcoming,
  useDashboardLive,
  formatRelative,
  type ContentUpcomingItem,
  type ContentWindowKey,
} from "@/hooks/useAdminApi";

import { StateNote, ErrorNote } from "./innholds-studio/helpers";
import { AiTodayStripe } from "./innholds-studio/AiTodayStripe";
import { Next24Timeline } from "./innholds-studio/Next24Timeline";
import { KpiStrip } from "./innholds-studio/KpiStrip";
import { TopicGapsCard } from "./innholds-studio/TopicGapsCard";
import { ReviewTable } from "./innholds-studio/ReviewTable";
import { GenerateContentModal } from "./innholds-studio/GenerateContentModal";
import { PromptsLibraryDrawer } from "./innholds-studio/PromptsLibraryDrawer";
import { EditorialBriefCard } from "./innholds-studio/EditorialBriefCard";
import { PipelineStages } from "./innholds-studio/PipelineStages";
import { ChartsWindowSelector, VolumeAndTypesRow } from "./innholds-studio/AnalyticsCharts";
import { BottomRow } from "./innholds-studio/BottomRow";
import { StudioHeader, UndoToast } from "./innholds-studio/StudioHeader";
import { useStudioMutations } from "./innholds-studio/use-studio-mutations";
import { buildAiInsights } from "./innholds-studio/build-ai-insights";

const accent = ACCENTS.violet;

export default function InnholdsStudio() {
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const [, navigate] = useLocation();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const queryClient = useQueryClient();

  const [chartsWindow, setChartsWindow] = useState<ContentWindowKey>("12mnd");
  const [showGenerate, setShowGenerate] = useState(false);
  const [showPrompts, setShowPrompts] = useState(false);

  const statsQ = useContentStats();
  const reviewQ = useArticles({ status: "draft", limit: 6 });
  const volumeQ = useContentVolume(chartsWindow);
  const typesQ = useContentTypes();
  const publishedWeekQ = useContentPublishedThisWeek(chartsWindow);
  const topPerformersQ = useContentTopPerformers(5, chartsWindow);
  const briefQ = useEditorialBrief();
  const aiActivityQ = useContentAiActivity();
  const topicGapsQ = useContentTopicGaps();
  const anomalyQ = useContentAiQueueAnomaly();
  const jobStatusQ = useContentJobStatus();
  const autoFillTodayQ = useContentAutoFillToday();
  const autoFillRecentQ = useContentAutoFillRecent();
  const upcomingQ = useContentUpcoming(24);

  useDashboardLive(() => {
    void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/stats"] });
  });

  const stats = statsQ.data;
  const reviewArticles = useMemo(() => reviewQ.data ?? [], [reviewQ.data]);
  const aiActivity = aiActivityQ.data?.items ?? [];
  const topicGaps = topicGapsQ.data?.gaps ?? [];
  const anomaly = anomalyQ.data;

  const {
    upcomingRescheduleMut,
    upcomingActionMut,
    upcomingAutoFillMut,
    revertMut,
    pendingRevertId,
    revertError,
    pendingUpcomingAction,
    upcomingError,
    upcomingAutoFillPending,
    rescheduleError,
    undoToast,
    setUndoToast,
  } = useStudioMutations();

  const handleUpcomingClick = (it: ContentUpcomingItem) => {
    if (it.articleId) navigate(`/admin/artikkel/${it.articleId}`);
    else if (it.planItemId) onNavSelect?.("kalender", "innhold");
  };

  const aiInsights =
    statsQ.isSuccess && reviewQ.isSuccess
      ? buildAiInsights({ stats, anomaly, goto, t })
      : [];

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innholds-studio", "Hovedoversikt"]}
      pageTitle="Innholds-studio"
      pageSubtitle="AI-generering, redaksjonell flyt og publisering — sanntid"
      nav={innholdNav("studio")}
      accent={accent}
      headerActions={
        <>
          <button
            type="button"
            onClick={() => setShowPrompts(true)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-prompts"
          >
            ◎ Prompt-bibliotek
          </button>
          <button
            type="button"
            onClick={() => setShowGenerate(true)}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-new"
          >
            + Generer innhold
          </button>
        </>
      }
    >
      <StudioHeader
        stats={stats}
        isStatsSuccess={statsQ.isSuccess}
        autoFillToday={autoFillTodayQ.isSuccess ? autoFillTodayQ.data : undefined}
      />

      <EditorialBriefCard
        accent={accent}
        isLoading={briefQ.isLoading}
        isError={briefQ.isError}
        isSuccess={briefQ.isSuccess}
        error={briefQ.error}
        brief={briefQ.data}
        goto={goto}
      />

      <KpiStrip
        accent={accent}
        stats={stats}
        isSuccess={statsQ.isSuccess}
        anomaly={anomaly}
        goto={goto}
      />

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      {upcomingQ.isLoading && (
        <StateNote testId="state-upcoming-loading">Henter tidslinje for neste 24 timer…</StateNote>
      )}
      {upcomingQ.isError && (
        <ErrorNote
          testId="state-upcoming-error"
          message={`Kunne ikke hente tidslinje: ${(upcomingQ.error as Error).message}`}
        />
      )}
      {upcomingQ.isSuccess && upcomingQ.data && (
        <Next24Timeline
          items={upcomingQ.data.items}
          windowHours={upcomingQ.data.windowHours}
          nowIso={upcomingQ.data.now}
          horizonIso={upcomingQ.data.horizon}
          onItemClick={handleUpcomingClick}
          onAction={(articleId, action) => upcomingActionMut.mutate({ articleId, action })}
          pendingAction={pendingUpcomingAction}
          onAutoFill={() => upcomingAutoFillMut.mutate()}
          pendingAutoFill={upcomingAutoFillPending}
          onReschedule={(target, scheduledAt) =>
            upcomingRescheduleMut.mutate({ target, scheduledAt })
          }
          rescheduleError={rescheduleError}
        />
      )}
      {upcomingError && (
        <ErrorNote
          testId="state-upcoming-action-error"
          message={t("innholdsStudio.handlingFeiletUpcomingerror", { upcomingError })}
        />
      )}

      {aiActivityQ.isError && (
        <ErrorNote
          testId="state-ai-today-error"
          message={`Kunne ikke hente AI-aktivitet: ${(aiActivityQ.error as Error).message}`}
        />
      )}
      {aiActivityQ.isSuccess && (
        <AiTodayStripe
          items={aiActivity}
          onRevert={(it) => revertMut.mutate(it)}
          pendingRevertId={pendingRevertId}
        />
      )}
      {revertError && (
        <ErrorNote
          testId="state-revert-error"
          message={t("innholdsStudio.tilbakerullingFeiletReverterror", { revertError })}
        />
      )}

      <PipelineStages
        accent={accent}
        isLoading={statsQ.isLoading}
        isError={statsQ.isError}
        isSuccess={statsQ.isSuccess}
        error={statsQ.error}
        stats={stats}
        jobs={jobStatusQ.data?.jobs ?? null}
      />

      <TopicGapsCard
        isLoading={topicGapsQ.isLoading}
        isError={topicGapsQ.isError}
        isSuccess={topicGapsQ.isSuccess}
        error={topicGapsQ.error}
        topicGaps={topicGaps}
      />

      <ChartsWindowSelector accent={accent} value={chartsWindow} onChange={setChartsWindow} />

      <VolumeAndTypesRow
        accent={accent}
        chartsWindow={chartsWindow}
        volumeQ={volumeQ}
        typesQ={typesQ}
      />

      <ReviewTable
        accent={accent}
        articles={reviewArticles}
        isLoading={reviewQ.isLoading}
        isError={reviewQ.isError}
        isSuccess={reviewQ.isSuccess}
        error={reviewQ.error}
        autoFillRecent={autoFillRecentQ.data}
        goto={goto}
      />

      <BottomRow
        accent={accent}
        chartsWindow={chartsWindow}
        publishedWeekQ={publishedWeekQ}
        topPerformersQ={topPerformersQ}
        stats={stats}
        goto={goto}
      />

      {undoToast && (
        <UndoToast
          newScheduledAt={undoToast.newScheduledAt}
          formatRel={formatRelative}
          onUndo={() => {
            const u = undoToast;
            setUndoToast(null);
            upcomingRescheduleMut.mutate({
              target: { kind: "article", articleId: u.articleId },
              scheduledAt: u.previousScheduledAt,
              isUndo: true,
            });
          }}
        />
      )}

      {showGenerate && <GenerateContentModal onClose={() => setShowGenerate(false)} />}
      {showPrompts && <PromptsLibraryDrawer onClose={() => setShowPrompts(false)} />}
    </NerveShell>
  );
}
