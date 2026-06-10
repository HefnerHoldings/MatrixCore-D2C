import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  NerveShell,
  AiInsightRow,
  ACCENTS,
  innholdNav,
  useNerveNavSelect,
} from "../shared/_shell";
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
  type TopicGap,
} from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { StateNote, ErrorNote } from "./innholds-studio/helpers";
import { AiTodayStripe } from "./innholds-studio/AiTodayStripe";
import { LivePulseBand } from "./innholds-studio/LivePulseBand";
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
import { AiCacheHitRateCard } from "./innholds-studio/AiCacheHitRateCard";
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
  const upcomingItems = upcomingQ.data?.items ?? [];
  const { toast } = useToast();
  const [pendingSeedGapId, setPendingSeedGapId] = useState<string | null>(null);

  // Task #2189 — primær-handling for "Godkjenn topp 3" review-anbefaling.
  // Bruker per-artikkel-endepunktet (autopilot/review/bulk forventer
  // autopilot_review_items.id, ikke article-ID — så vi kjører tre parallelle
  // article-approve-kall isteden).
  const approveTopMut = useMutation({
    mutationFn: async (articleIds: string[]) => {
      const results = await Promise.allSettled(
        articleIds.map((id) => apiRequest("POST", `/api/admin/review/${id}/approve`)),
      );
      const ok = results.filter((r) => r.status === "fulfilled").length;
      const failed = results.length - ok;
      return { ok, failed };
    },
    onSuccess: ({ ok, failed }) => {
      if (ok > 0) {
        toast({
          title: "Godkjent",
          description:
            failed > 0
              ? `${ok} artikler godkjent, ${failed} feilet.`
              : `${ok} artikler godkjent og publisert.`,
          variant: failed > 0 ? "destructive" : "default",
        });
      } else {
        toast({
          title: "Kunne ikke godkjenne",
          description: "Ingen artikler ble godkjent. Sjekk review-køen.",
          variant: "destructive",
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/stats"] });
      // useArticles bruker query-key `/api/articles?...` (ikke `/api/admin/articles`).
      void queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/articles");
        },
      });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/ai-activity"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke godkjenne", description: err.message, variant: "destructive" });
    },
  });

  // Task #2189 — seed ny artikkel fra et tema-hull. Genererer artikkel som
  // utkast (saveAsDraft=true) og lar redaktøren ta over.
  const seedFromGapMut = useMutation({
    mutationFn: async (gap: TopicGap) => {
      const keyword = gap.suggestedKeyword || gap.categoryName;
      const res = await apiRequest("POST", "/api/ai/generate-article", {
        keyword,
        saveAsDraft: true,
      });
      return (await res.json()) as { id?: string };
    },
    onMutate: (gap) => setPendingSeedGapId(gap.categoryId),
    onSettled: () => setPendingSeedGapId(null),
    onSuccess: () => {
      toast({ title: "Artikkel-utkast lagt i kø", description: "AI genererer nå utkast for tema-hullet." });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/stats"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/topic-gaps"] });
      void queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return typeof k === "string" && k.startsWith("/api/articles");
        },
      });
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke lage artikkel", description: err.message, variant: "destructive" });
    },
  });

  const onApproveTopReview = useMemo(() => {
    const ids = reviewArticles.slice(0, 3).map((a) => a.id);
    if (ids.length === 0) return undefined;
    return () => approveTopMut.mutate(ids);
  }, [reviewArticles, approveTopMut]);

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
      ? buildAiInsights({
          stats,
          anomaly,
          topicGaps,
          goto,
          t,
          onApproveTopReview,
          onSeedFromGap: (gap) => seedFromGapMut.mutate(gap),
          pendingApprove: approveTopMut.isPending,
          pendingSeedGapId,
        })
      : [];

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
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
      <LivePulseBand aiActivity={aiActivity} upcoming={upcomingItems} />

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
          message={t("innholdsStudio.upcomingActionFailed", { error: upcomingError })}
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
          message={t("innholdsStudio.tilbakerullingFeilet", { revertError })}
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

      <AiCacheHitRateCard />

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
      <div data-testid="container-hub-innhold" className="hidden" aria-hidden="true" />
    </NerveShell>
  );
}
