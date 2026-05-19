import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Network, Sparkles, Send, History } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";
import { CrossFrontPublishDialog, CrossFrontSyncIndicator } from "@/components/admin/CrossFrontPublishDialog";
import { RepushAuditLogPanel, type RepushAuditLogEntry } from "@/components/admin/RepushAuditLogPanel";
import { ContentReviewPage } from "@/components/admin/ContentReviewPage";
import { ToolsSidepanel, type HubOverrides } from "@/components/admin/article-hub/ToolsSidepanel";
import {
  TAB_CONFIG,
  type HubTab,
  ContentTab,
  type BlueprintOutlineSection,
  ImagesTab,
  SeoTab,
  SourcesTab,
  LinksTab,
  PerformanceTab,
  AiHistoryTab,
  VariantsTab,
  useApplyVariant,
} from "@/components/admin/article-hub/HubTabs";
import { QualityDashboardTab } from "@/components/admin/article-hub/QualityDashboardTab";
import { NoveltyAutoRegenBanner } from "@/components/admin/article-hub/NoveltyAutoRegenBanner";
import {
  QualityScorePersistedBanner,
  QualityTrendPanel,
  LinkedCampaignsPanel,
  ClusterSuggestionsCard,
  WidgetRecommendationsCard,
  EditLockBanner,
} from "@/components/admin/article-hub/HubExtras";
import type { CriticResult } from "@/components/admin/article-hub/QualityReport";

interface HubData {
  article: any;
  planItem: any | null;
  sections: any[];
  comments: any[];
  auditLogs: any[];
  versions: any[];
  repushAuditLog?: RepushAuditLogEntry[];
  blueprintOutline?: BlueprintOutlineSection[] | null;
  effective: {
    tone: string | null;
    targetAudience: string | null;
    articleLength: string;
    imageCount: number | null;
    internalLinkCount: number | null;
    widgetSet: string | null;
    externalSources: string | null;
    variantsCount: number;
  };
  defaults: { tone: string | null; targetAudience: string | null; articleLength: string };
  cluster: { id: string; name: string; primaryKeyword: string; pillarArticleId: string | null; pillarTitle: string | null } | null;
  availableClusters: Array<{ id: string; name: string; primaryKeyword: string; pillarArticleId: string | null }>;
}

interface Variant {
  index: number;
  title: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  shortAnswer: string;
  angle: string;
}

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-700 border-stone-200",
  in_review: "bg-amber-50 text-amber-700 border-amber-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  scheduled: "bg-blue-50 text-blue-700 border-blue-200",
  published: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
};

interface RescheduleLogEntry {
  id: string;
  oldScheduledAt: string | null;
  newScheduledAt: string;
  source: string;
  createdAt: string;
  userId: string | null;
  userName: string | null;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function RescheduleHistoryPanel({ articleId }: { articleId: string | undefined }) {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery<{ entries: RescheduleLogEntry[] }>({
    queryKey: ["article-reschedule-log", articleId],
    queryFn: () => apiRequest(`/api/admin/articles/${articleId}/reschedule-log`),
    enabled: !!articleId,
  });

  const entries = data?.entries ?? [];

  return (
    <div className="border border-stone-200 bg-white p-3 w-[280px]" data-testid="panel-reschedule-history">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-500 mb-2">
        <History size={11} />
        {t("articleHub.rescheduleHistory.title", "Omplanleggings-historikk")}
      </div>
      {isLoading ? (
        <div className="text-[11px] text-stone-400">
          {t("articleHub.rescheduleHistory.loading", "Laster…")}
        </div>
      ) : entries.length === 0 ? (
        <div className="text-[11px] text-stone-400" data-testid="text-reschedule-empty">
          {t("articleHub.rescheduleHistory.empty", "Artikkelen har aldri vært omplanlagt.")}
        </div>
      ) : (
        <ul className="space-y-2">
          {entries.map((e) => (
            <li
              key={e.id}
              className="text-[11px] text-stone-700 border-b border-stone-100 last:border-b-0 pb-2 last:pb-0"
              data-testid={`item-reschedule-${e.id}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-stone-900">
                  {e.userName ||
                    t("articleHub.rescheduleHistory.unknownUser", "Ukjent bruker")}
                </span>
                <span className="text-[10px] uppercase tracking-wider text-stone-400">
                  {e.source === "postpone"
                    ? t("articleHub.rescheduleHistory.sourcePostpone", "Utsatt")
                    : t("articleHub.rescheduleHistory.sourceReschedule", "Flyttet")}
                </span>
              </div>
              <div className="text-stone-500 mt-0.5">
                {formatDateTime(e.oldScheduledAt)}
                <span className="mx-1 text-stone-400">→</span>
                {formatDateTime(e.newScheduledAt)}
              </div>
              <div className="text-[10px] text-stone-400 mt-0.5">
                {formatDateTime(e.createdAt)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ArticleHub() {
  const { t } = useTranslation();
  const params = useParams<{ articleId: string }>();
  const articleId = params.articleId;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<HubTab>("innhold");
  // Task #2431 — Når human-pass-banneret i Innholds-fanen klikker "Vis diff",
  // bytter vi til AI-historie-fanen og forteller den hvilken logg som skal
  // utvides og scrolles inn i view.
  const [historyTargetLogId, setHistoryTargetLogId] = useState<string | null>(null);
  const [criticResult, setCriticResult] = useState<CriticResult | null>(null);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [applyingIndex, setApplyingIndex] = useState<number | null>(null);
  const [crossFrontDialogOpen, setCrossFrontDialogOpen] = useState(false);

  // Task #740 — fronter brukeren har skrivetilgang til (default + egen).
  // Brukes både i CrossFrontSyncIndicator (front-navn-mapping) og når
  // dialogen åpnes.
  const { data: accessibleFronts } = useQuery<Array<{ id: string; name: string; slug: string; isDefault: boolean | null; isActive: boolean | null }>>({
    queryKey: ["/api/admin/cross-front/fronts"],
    queryFn: () => apiRequest("/api/admin/cross-front/fronts"),
  });

  const { data: hub, isLoading, error } = useQuery<HubData & { latestQualityReport?: { id: string; overallScore: number; hookStrength: number; genericityScore: number; clarityScore: number; funnelFitScore: number; verdict: string; createdAt: string } | null }>({
    queryKey: ["article-hub", articleId],
    queryFn: () => apiRequest<HubData>(`/api/admin/article-hub/${articleId}`),
    enabled: !!articleId,
  });

  const { data: blueprint } = useQuery<{
    id: string;
    contentPlanItemId: string;
    angleTitle: string | null;
    variantLabel: string | null;
    parentBlueprintId: string | null;
  } | null>({
    queryKey: ["article-blueprint", articleId],
    queryFn: async () => {
      try {
        return await apiRequest(`/api/admin/blueprints/by-article/${articleId}`);
      } catch {
        return null;
      }
    },
    enabled: !!articleId,
  });

  const { data: blueprintSiblings = [] } = useQuery<Array<{ id: string; articleId: string | null; angleTitle: string | null; variantLabel: string | null; status: string }>>({
    queryKey: ["article-blueprint-siblings", blueprint?.id],
    queryFn: () => apiRequest(`/api/admin/blueprints/${blueprint!.id}/siblings`),
    enabled: !!blueprint?.id,
  });

  const initialOverrides = useMemo<HubOverrides>(() => {
    const pi = hub?.planItem;
    return {
      toneOverride: pi?.toneOverride ?? null,
      targetAudienceOverride: pi?.targetAudienceOverride ?? null,
      articleLengthOverride: pi?.articleLengthOverride ?? null,
      imageCountOverride: pi?.imageCountOverride ?? null,
      internalLinkCountOverride: pi?.internalLinkCountOverride ?? null,
      widgetSetOverride: pi?.widgetSetOverride ?? null,
      externalSourcesOverride: pi?.externalSourcesOverride ?? null,
      variantsCount: pi?.variantsCount ?? 1,
    };
  }, [hub?.planItem]);

  const criticMutation = useMutation({
    mutationFn: async () =>
      apiRequest<CriticResult>(`/api/admin/article-hub/${articleId}/critic`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    onSuccess: data => {
      setCriticResult(data);
      toast({ title: t("articleHub.toasts.qualityReportReady", "Kvalitetsrapport klar"), description: t("articleHub.toasts.qualityScore", "Score: {{score}}/100", { score: data.overallScore }) });
    },
    onError: err => toast({ title: t("articleHub.toasts.qualityFailed", "Kvalitets-AI feilet"), description: String(err), variant: "destructive" }),
  });

  const variantsMutation = useMutation({
    mutationFn: async () =>
      apiRequest<{ success: boolean; variants: Variant[] }>(`/api/admin/article-hub/${articleId}/variants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    onSuccess: data => {
      if (data.success) {
        setVariants(data.variants);
        toast({ title: t("articleHub.toasts.variantsGenerated", "Varianter generert"), description: t("articleHub.toasts.variantsCount", "{{count}} varianter klare", { count: data.variants.length }) });
        setActiveTab("varianter");
      }
    },
    onError: err => toast({ title: t("articleHub.toasts.variantGenFailed", "Variantgenerering feilet"), description: String(err), variant: "destructive" }),
  });

  const regenerateMutation = useMutation({
    mutationFn: async () => {
      return apiRequest(`/api/admin/article-hub/${articleId}/regenerate`, {
        method: "POST",
        body: JSON.stringify({
          weaknesses: criticResult?.weaknessReport ?? [],
          improvementSuggestions: criticResult?.improvementSuggestions ?? [],
        }),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: () => {
      toast({ title: t("articleHub.toasts.articleRefreshed", "Artikkel fornyet"), description: t("articleHub.toasts.contentRegenerated", "Innhold er regenerert") });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
      // Task #661 — regenerering kan endre novelty/widget-tall i dashbordet.
      queryClient.invalidateQueries({ queryKey: ["article-hub-quality-stats"] });
    },
    onError: err => toast({ title: t("articleHub.toasts.refreshFailed", "Forny feilet"), description: String(err), variant: "destructive" }),
  });

  const applyVariantMutation = useApplyVariant(articleId, () => {
    setApplyingIndex(null);
    setVariants([]);
    setActiveTab("innhold");
  });

  const assignClusterMutation = useMutation({
    mutationFn: async (payload: { clusterRole: "pillar" | "spoke" | "standalone"; pillarArticleId: string | null }) =>
      apiRequest(`/api/admin/articles/${articleId}/cluster`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({ title: t("articleHub.toasts.clusterUpdated", "Cluster oppdatert") });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/topic-clusters"] });
    },
    onError: (e: Error) => toast({ title: t("articleHub.toasts.clusterUpdateFailed", "Kunne ikke oppdatere cluster"), description: e.message, variant: "destructive" }),
  });

  const handleApplyVariant = (variant: Variant) => {
    setApplyingIndex(variant.index);
    applyVariantMutation.mutate(variant);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="flex items-center gap-2 text-stone-500">
          <Loader2 size={16} className="animate-spin" />
          <span className="text-sm">{t("articleHub.loading", "Laster artikkel-hub...")}</span>
        </div>
      </div>
    );
  }

  if (error || !hub) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="text-center" data-testid="hub-error">
          <p className="text-sm text-stone-700">{t("articleHub.errorLoad", "Kunne ikke laste artikkel")}</p>
          <button
            onClick={() => setLocation("/admin/innhold/studio")}
            className="mt-3 text-xs px-3 py-1.5 border border-stone-300 hover:border-stone-500"
          >
            {t("articleHub.back", "Tilbake")}
          </button>
        </div>
      </div>
    );
  }

  const article = hub.article;
  const statusColor = STATUS_COLORS[article.status] || "bg-stone-100 text-stone-700 border-stone-200";
  const statusLabel = t(`articleHub.status.${article.status}`, article.status);

  return (
    <div className="min-h-screen bg-stone-50" data-testid="article-hub">
      <header className="sticky top-0 z-30 bg-white border-b border-stone-200">
        <div className="px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              onClick={() => setLocation("/admin/innhold/studio")}
              className="text-stone-500 hover:text-stone-900 transition-colors"
              data-testid="button-hub-back"
              title={t("articleHub.backToContent", "Tilbake til innhold")}
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-serif text-stone-900 truncate" data-testid="text-hub-title">{article.title}</h1>
              <div className="flex items-center gap-3 text-[10px] text-stone-400 mt-0.5">
                <span className="uppercase tracking-wider">/{article.slug}</span>
                {hub.planItem && <span className="uppercase tracking-wider">{t("articleHub.fromPlan", "Fra plan")}</span>}
                {blueprint && (
                  <button
                    onClick={() => setLocation(`/admin/blueprint/${blueprint.contentPlanItemId}`)}
                    className="inline-flex items-center gap-1 uppercase tracking-wider text-[10px] text-amber-700 hover:text-amber-900"
                    data-testid="link-used-blueprint"
                    title={t("articleHub.openBlueprint", "Åpne blueprintet som ble brukt")}
                  >
                    <Sparkles size={10} />
                    {t("articleHub.usedBlueprint", "Brukt blueprint")}
                    {blueprint.variantLabel && <span className="text-stone-400">· {blueprint.variantLabel}</span>}
                  </button>
                )}
                {blueprintSiblings.length > 0 && (
                  <span className="uppercase tracking-wider text-stone-500" data-testid="text-blueprint-siblings-count">
                    {t("articleHub.siblingVariant", { count: blueprintSiblings.length, defaultValue: t("articleHub.soeskenVariant", { blueprintSiblingslength: blueprintSiblings.length, blueprintSiblingslen: blueprintSiblings.length === 1 ? "" : "er" }) })}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setCrossFrontDialogOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 border border-stone-300 hover:border-stone-500 text-stone-800"
              data-testid="button-open-cross-front-publish"
              title={t("articleHub.publishToFrontsTitle", "Publiser denne artikkelen til andre fronter samtidig")}
            >
              <Send size={11} /> {t("articleHub.publishToFronts", "Publiser til flere fronter")}
            </button>
            <div className="flex items-center gap-1 text-[10px] text-stone-600 px-2 py-1 border border-stone-200 bg-stone-50" data-testid="hub-cluster-controls">
              <Network size={11} className="text-stone-400" />
              <select
                value={article.clusterRole || "standalone"}
                onChange={(e) => {
                  const role = e.target.value as "pillar" | "spoke" | "standalone";
                  if (role === "spoke") {
                    assignClusterMutation.mutate({ clusterRole: "spoke", pillarArticleId: article.pillarArticleId || null });
                  } else {
                    assignClusterMutation.mutate({ clusterRole: role, pillarArticleId: null });
                  }
                }}
                className="bg-transparent text-[10px] uppercase tracking-wider border-none focus:outline-none cursor-pointer"
                data-testid="select-cluster-role"
              >
                <option value="standalone">{t("articleHub.cluster.standalone", "Standalone")}</option>
                <option value="pillar">{t("articleHub.cluster.pillar", "Pillar")}</option>
                <option value="spoke">{t("articleHub.cluster.spoke", "Spoke")}</option>
              </select>
              {article.clusterRole === "spoke" && (
                <select
                  value={article.pillarArticleId || ""}
                  onChange={(e) => assignClusterMutation.mutate({ clusterRole: "spoke", pillarArticleId: e.target.value || null })}
                  className="bg-transparent text-[10px] border-l border-stone-200 pl-2 ml-1 max-w-[180px] truncate focus:outline-none cursor-pointer"
                  data-testid="select-cluster-pillar"
                >
                  <option value="">{"{t(\"articleHub.cluster.selectPillar\", \"Velg pillar…\")}"}</option>
                  {hub.availableClusters.filter(c => c.pillarArticleId).map(c => (
                    <option key={c.id} value={c.pillarArticleId!}>{c.name}</option>
                  ))}
                </select>
              )}
              {hub.cluster && (
                <span className="text-stone-500 ml-2 truncate max-w-[160px]" data-testid="text-cluster-name">{hub.cluster.name}</span>
              )}
            </div>
            <span
              className={`shrink-0 text-[10px] uppercase tracking-wider px-2 py-1 border ${statusColor}`}
              data-testid="text-hub-status"
            >
              {statusLabel}
            </span>
          </div>
        </div>
        <nav className="px-6 flex items-center gap-1 overflow-x-auto" data-testid="hub-tabs">
          {TAB_CONFIG.map(t => {
            const Icon = t.icon;
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 transition-colors ${isActive
                    ? "border-[#D4AF37] text-stone-900 font-semibold"
                    : "border-transparent text-stone-500 hover:text-stone-900"
                  }`}
                data-testid={`tab-${t.key}`}
              >
                <Icon size={12} />
                {t.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Task #1291 — banner for AI auto-rewrite intro/conclusion with before/after score, diff, and rollback. */}
      <NoveltyAutoRegenBanner articleId={articleId} auditLogs={hub.auditLogs || []} />

      {/* Task #2382 (sub-step 2) — edit-lock varsel hvis Studio redigerer samtidig. */}
      {articleId && <EditLockBanner articleId={articleId} surface="hub" />}

      {/* Task #2382 (sub-step 1) — vis siste lagrede critic-rapport uten å re-kjøre AI. */}
      <div className="px-6 pt-3 space-y-2">
        <QualityScorePersistedBanner
          report={hub.latestQualityReport ?? null}
          onRunFresh={() => criticMutation.mutate()}
          isRunning={criticMutation.isPending}
        />
        {/* Task #2413 — sparkline med score-historikk; klikk åpner full rapport. */}
        <QualityTrendPanel articleId={articleId} />
      </div>

      <div className="flex">
        <main className="flex-1 p-6 min-w-0">
          {activeTab === "innhold" && (
            <ContentTab
              article={article}
              blueprintOutline={hub.blueprintOutline ?? null}
              onSectionRewritten={() => {
                queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
              }}
              auditLogs={hub.auditLogs}
              onJumpToHistory={(logId) => {
                setHistoryTargetLogId(logId);
                setActiveTab("ai-historie");
              }}
            />
          )}
          {activeTab === "bilder" && <ImagesTab article={article} />}
          {activeTab === "seo" && <SeoTab article={article} />}
          {activeTab === "kilder" && <SourcesTab article={article} />}
          {activeTab === "lenker" && <LinksTab article={article} />}
          {activeTab === "ytelse" && <PerformanceTab article={article} viewCount={article.views || 0} />}
          {activeTab === "kvalitet" && (
            <QualityDashboardTab
              articleId={article.id}
              articleClusterId={hub.cluster?.id ?? null}
              articleCategoryId={article.categoryId ?? null}
              articleNoveltyReport={article.noveltyReport ?? null}
            />
          )}
          {activeTab === "ai-historie" && (
            <AiHistoryTab
              logs={hub.auditLogs}
              articleId={articleId}
              initialExpandedLogId={historyTargetLogId}
              onInitialExpandConsumed={() => setHistoryTargetLogId(null)}
            />
          )}
          {activeTab === "varianter" && (
            <VariantsTab
              variants={variants}
              isGenerating={variantsMutation.isPending}
              onGenerate={() => variantsMutation.mutate()}
              onApply={handleApplyVariant}
              applyingIndex={applyingIndex}
            />
          )}
          {activeTab === "review" && (
            <div className="-m-6">
              <ContentReviewPage articleId={articleId} onBack={() => setActiveTab("innhold")} />
            </div>
          )}
        </main>

        <div className="space-y-3">
          {/* Task #740 — Cross-front-publisering: «Synket fra»-merke,
              kopi-liste og re-push-knapp. */}
          <CrossFrontSyncIndicator
            entityType="article"
            entityId={articleId}
            currentFrontId={(article as { frontId?: string | null }).frontId ?? null}
            fronts={accessibleFronts}
            onOpenPublishDialog={() => setCrossFrontDialogOpen(true)}
          />
          {/* Task #1526 — Sporings-logg for auto-sync pause/resume og
              auto-paused-skip-hendelser, slik at editoren ser hvorfor en
              re-push ble hoppet over. */}
          <RepushAuditLogPanel entries={hub.repushAuditLog ?? []} />
          {/* Task #1192 — siste 5 omplanleggingene for artikkelen. */}
          <RescheduleHistoryPanel articleId={articleId} />
          {/* Task #2382 (sub-step 3/4/5) — kampanjer, klynge-forslag, widget-forslag. */}
          {articleId && <LinkedCampaignsPanel articleId={articleId} />}
          {articleId && (
            <ClusterSuggestionsCard
              articleId={articleId}
              onAssign={(payload) => assignClusterMutation.mutate(payload)}
            />
          )}
          {articleId && <WidgetRecommendationsCard articleId={articleId} />}
          <ToolsSidepanel
            articleId={articleId}
            hasPlanItem={!!hub.planItem}
            defaults={hub.defaults}
            effective={hub.effective}
            initialOverrides={initialOverrides}
            onGenerateVariants={() => variantsMutation.mutate()}
            isGeneratingVariants={variantsMutation.isPending}
            onRegenerate={() => regenerateMutation.mutate()}
            isRegenerating={regenerateMutation.isPending}
            criticResult={criticResult}
            isCriticRunning={criticMutation.isPending}
            onRunCritic={() => criticMutation.mutate()}
            onAfterFix={() => {
              queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
              // Task #661 — fix-segment kan endre kvalitets-aggregatene.
              queryClient.invalidateQueries({ queryKey: ["article-hub-quality-stats"] });
              criticMutation.mutate();
            }}
          />
        </div>
      </div>

      {/* Task #740 — modal for å velge målfronter + per-front overrides. */}
      <CrossFrontPublishDialog
        open={crossFrontDialogOpen}
        onClose={() => setCrossFrontDialogOpen(false)}
        entityType="article"
        entityId={articleId}
        currentFrontId={(article as { frontId?: string | null }).frontId ?? null}
        defaults={{
          title: article.title,
          slug: article.slug,
          featuredImageUrl: (article as { featuredImageUrl?: string | null }).featuredImageUrl ?? null,
        }}
      />
    </div>
  );
}
