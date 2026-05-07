import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Sparkles,
  Trash2,
  AlertTriangle,
  Zap,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentCalendar } from "@/components/ContentCalendar";
import { PagesTab } from "@/components/admin/PagesTab";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Article, Category, ArticleStats, InnholdTabProps, SubTabKey, SortKey, SortDir } from "./InnholdTab-types";
import { getSubNavItems, AiNewArticleDialog } from "./InnholdTab-helpers";
import { ArticleListSection } from "./InnholdTab-article-list";

export function InnholdTab({
  articles,
  selectedArticleIds,
  setSelectedArticleIds,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
  onNavigateToPipeline,
  initialSubTab,
  hideSubNav,
  canEdit = true,
  canDelete = true,
}: InnholdTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTabKey>(initialSubTab ?? "artikler");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [filterStatus, setFilterStatus] = useState<string>("alle");
  const [filterCategory, setFilterCategory] = useState<string>("alle");
  const [filterSeo, setFilterSeo] = useState<string>("alle");
  const [filterImage, setFilterImage] = useState<string>("alle");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [showAiNewDialog, setShowAiNewDialog] = useState(false);
  const [aiNewKeyword, setAiNewKeyword] = useState("");
  const [aiNewNotes, setAiNewNotes] = useState("");
  const [aiPreview, setAiPreview] = useState<{ title: string; excerpt: string; outline: string[] } | null>(null);
  const [aiPreviewLoading, setAiPreviewLoading] = useState(false);
  const [aiFullPreview, setAiFullPreview] = useState<{ title: string; excerpt: string; seoScore: number; keyword: string } | null>(null);
  const [aiFullPreviewLoading, setAiFullPreviewLoading] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useTranslation();

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const { data: articleStats } = useQuery<Record<string, ArticleStats>>({
    queryKey: ["article-stats"],
    queryFn: () => apiRequest<Record<string, ArticleStats>>("/api/content-analytics/article-stats"),
  });

  const categoryMap = useMemo(() => {
    const m: Record<string, string> = {};
    categories?.forEach(c => { m[c.id] = c.name; });
    return m;
  }, [categories]);

  const { data: deletedArticles } = useQuery<Article[]>({
    queryKey: ["deleted-articles"],
    queryFn: () => apiRequest<Article[]>("/api/articles/deleted"),
    enabled: filterStatus === "deleted",
  });

  const publishedArticles = useMemo(() => {
    if (!articles) return [];
    return articles.filter(a => a.status === "published" || a.status === "scheduled");
  }, [articles]);

  const filteredAndSorted = useMemo(() => {
    if (filterStatus === "deleted") {
      let list = [...(deletedArticles || [])];
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        list = list.filter(a => a.title.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q));
      }
      return list;
    }

    let list = [...publishedArticles];

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter(a => a.title.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q));
    }
    if (filterStatus !== "alle") {
      list = list.filter(a => a.status === filterStatus);
    }
    if (filterCategory !== "alle") {
      list = list.filter(a => a.categoryId === filterCategory);
    }
    if (filterSeo === "god") list = list.filter(a => (a.seoScore ?? 0) >= 70);
    else if (filterSeo === "forbedring") list = list.filter(a => a.seoScore !== null && a.seoScore !== undefined && a.seoScore < 70 && a.seoScore >= 40);
    else if (filterSeo === "kritisk") list = list.filter(a => a.seoScore === null || a.seoScore === undefined || a.seoScore < 40);

    if (filterImage === "har") list = list.filter(a => a.featuredImageUrl);
    else if (filterImage === "mangler") list = list.filter(a => !a.featuredImageUrl);

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "title": cmp = a.title.localeCompare(b.title, "nb"); break;
        case "seo": cmp = (a.seoScore ?? 0) - (b.seoScore ?? 0); break;
        case "views": cmp = a.views - b.views; break;
        case "revenue": cmp = (articleStats?.[a.id]?.revenue ?? 0) - (articleStats?.[b.id]?.revenue ?? 0); break;
        case "date": cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(); break;
      }
      return sortDir === "desc" ? -cmp : cmp;
    });

    return list;
  }, [articles, deletedArticles, searchQuery, filterStatus, filterCategory, filterSeo, filterImage, sortKey, sortDir, articleStats]);

  const summaryStats = useMemo(() => {
    if (!publishedArticles.length) return { missingImages: 0, lowSeo: 0, totalRevenue: 0, missingImageIds: [] as string[], lowSeoIds: [] as string[] };
    const missingImageArticles = publishedArticles.filter(a => !a.featuredImageUrl);
    const lowSeoArticles = publishedArticles.filter(a => a.seoScore === null || a.seoScore === undefined || a.seoScore < 40);
    return {
      missingImages: missingImageArticles.length,
      lowSeo: lowSeoArticles.length,
      totalRevenue: Object.values(articleStats || {}).reduce((s, v) => s + v.revenue, 0),
      missingImageIds: missingImageArticles.map(a => a.id),
      lowSeoIds: lowSeoArticles.map(a => a.id),
    };
  }, [publishedArticles, articleStats]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("desc"); }
  };

  const activeFilterCount = [filterStatus, filterCategory, filterSeo, filterImage].filter(f => f !== "alle").length;

  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState<{ id: string; title: string } | null>(null);

  const restoreArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/restore`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["deleted-articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      toast({ title: t("content.articleList.toasts.restored", "Artikkel gjenopprettet") });
    },
    onError: () => {
      toast({ title: t("common.error", "Feil"), description: t("content.articleList.toasts.restoreFailed", t("innholdTab:kunneIkkeGjenoppretteArtikkelenProev")), variant: "destructive" });
    },
  });

  const permanentDeleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/permanent`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["deleted-articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setConfirmPermanentDelete(null);
      toast({ title: t("content.articleList.toasts.permDeleted", "Artikkel permanent slettet") });
    },
    onError: () => {
      toast({ title: t("common.error", "Feil"), description: t("content.articleList.toasts.permDeleteFailed", t("innholdTab:kunneIkkeSletteArtikkelenPermanent")), variant: "destructive" });
    },
  });

  const deleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}`, { method: "DELETE" }),
    onError: () => {
      toast({ title: t("common.error", "Feil"), description: t("content.articleList.toasts.deleteFailed", t("innholdTab:kunneIkkeSletteArtikkelenProev")), variant: "destructive" });
    },
    onSuccess: (_data, articleId) => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["deleted-articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      const deletedArticle = articles?.find(a => a.id === articleId);
      toast({
        title: t("content.articleList.toasts.deleted", "Artikkel slettet"),
        description: deletedArticle?.title ? t("content.articleList.toasts.deletedDescription", { title: deletedArticle.title, defaultValue: "\"{{title}}\" ble slettet." }) : t("content.articleList.toasts.deletedFallback", "Artikkelen ble slettet."),
        duration: 8000,
        action: (
          <ToastAction
            altText={t("content.articleList.toasts.undoDelete", "Angre sletting")}
            onClick={() => restoreArticleMutation.mutate(articleId)}
            className="inline-flex items-center gap-1 text-xs font-medium"
            data-testid="button-undo-delete"
          >
            <RotateCcw size={12} />
            {t("common.undo", "Angre")}
          </ToastAction>
        ),
      });
    },
  });

  const bulkPublishMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/publish", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkArchiveMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/archive", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => apiRequest("/api/articles/bulk/delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
    },
  });

  const bulkImageMutation = useMutation({
    mutationFn: ({ ids, force }: { ids: string[]; force?: boolean }) =>
      apiRequest("/api/articles/bulk/generate-images", {
        method: "POST",
        body: JSON.stringify({ ids, force }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setSelectedArticleIds(new Set());
      toast({ title: t("content.articleList.toasts.imagesGenerated", "Bilder generert"), description: t("content.articleList.toasts.imagesGeneratedDesc", "Bildene ble generert for valgte artikler.") });
    },
    onError: (err: Error) => {
      toast({ title: t("content.articleList.toasts.imagesGenerateFailed", "Feil ved bildegenerering"), description: err.message, variant: "destructive" });
    },
  });

  const [scoringArticleId, setScoringArticleId] = useState<string | null>(null);
  const scoreArticleMutation = useMutation({
    mutationFn: (articleId: string) => {
      setScoringArticleId(articleId);
      return apiRequest("/api/content/score", { method: "POST", body: JSON.stringify({ articleId }) });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      setScoringArticleId(null);
      toast({ title: t("content.articleList.toasts.scored", "Artikkel scoret"), description: t("content.articleList.toasts.scoredDesc", "SEO-score er oppdatert.") });
    },
    onError: (err: Error) => {
      setScoringArticleId(null);
      toast({ title: t("content.articleList.toasts.scoreFailed", "Feil ved scoring"), description: err.message, variant: "destructive" });
    },
  });

  const scoreAllMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ scored: number; total: number }>("/api/content-analytics/score-all", { method: "POST" }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: t("content.articleList.toasts.seoCompleted", t("innholdTab:sEOScoringFullfoert")), description: t("content.articleList.toasts.seoCompletedDesc", { scored: data.scored, total: data.total, defaultValue: "{{scored}} av {{total}} artikler ble scoret." }) });
    },
    onError: (err: Error) => {
      toast({ title: t("content.articleList.toasts.seoFailed", "Feil ved SEO-scoring"), description: err.message, variant: "destructive" });
    },
  });

  const singleImageMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/articles/${id}/generate-images?force=true`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: t("content.articleList.toasts.imagesGenerated", "Bilder generert"), description: t("content.articleList.toasts.singleImageDesc", "Bildene ble generert for artikkelen.") });
    },
    onError: (err: Error) => {
      toast({ title: t("content.articleList.toasts.imagesGenerateFailed", "Feil ved bildegenerering"), description: err.message, variant: "destructive" });
    },
  });

  const publishArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const generateCtaMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/ai/generate-cta/${id}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  const handleAiPreview = async () => {
    if (!aiNewKeyword.trim()) return;
    setAiPreviewLoading(true);
    setAiPreview(null);
    setAiFullPreview(null);
    try {
      const res = await fetch("/api/content/preview-outline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ keyword: aiNewKeyword.trim() }),
      });
      if (!res.ok) throw new Error(t("content.articleList.toasts.previewError", t("innholdTab:kunneIkkeGenerereForhaandsvisning")));
      const data = await res.json();
      setAiPreview(data);
    } catch (err: any) {
      toast({ title: t("content.articleList.toasts.previewFailed", t("innholdTab:feilVedForhaandsvisning")), description: err.message, variant: "destructive" });
    } finally {
      setAiPreviewLoading(false);
    }
  };

  const [aiDraftArticleId, setAiDraftArticleId] = useState<string | null>(null);

  const handleAiGenerateFullPreview = async () => {
    if (!aiPreview) return;
    setAiFullPreviewLoading(true);
    setAiFullPreview(null);
    setAiDraftArticleId(null);
    try {
      const res = await fetch("/api/content/generate-from-outline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ keyword: aiNewKeyword.trim(), outline: aiPreview.outline, title: aiPreview.title, notes: aiNewNotes.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        setAiDraftArticleId(data.articleId);
        setAiFullPreview({
          title: data.title || aiPreview.title,
          excerpt: data.excerpt || aiPreview.excerpt,
          seoScore: data.seoScore ?? 0,
          keyword: aiNewKeyword.trim(),
        });
        queryClient.invalidateQueries({ queryKey: ["articles"] });
      } else {
        throw new Error(t("content.articleList.toasts.generationFailed", "Generering feilet"));
      }
    } catch (err: any) {
      toast({ title: t("content.articleList.toasts.generateFailed", "Feil ved generering"), description: err.message, variant: "destructive" });
    } finally {
      setAiFullPreviewLoading(false);
    }
  };

  const handleAiNewArticle = async () => {
    setShowAiNewDialog(false);
    if (aiDraftArticleId) {
      toast({ title: t("content.articleList.toasts.draftCreated", "Utkast opprettet"), description: t("content.articleList.toasts.draftCreatedDesc", { title: aiFullPreview?.title || aiPreview?.title, defaultValue: "\"{{title}}\" er lagret som utkast." }) });
    }
    onNewArticle();
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-full" data-testid="panel-innhold-tab">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-innhold-title">{t("content.title", "Publisert innhold")}</h2>
          <p className="text-sm text-stone-500 mt-1">{t("content.subtitle", "Artikler, sider og kalender for publisert og planlagt innhold")}</p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              onClick={() => { setShowAiNewDialog(true); setAiPreview(null); setAiNewKeyword(""); }}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#D4AF37] hover:bg-[#C4A030] transition-colors"
              data-testid="button-new-article-ai"
            >
              <Sparkles size={13} />
              {t("content.actions.newArticleAi", "Ny artikkel med AI")}
            </button>
          )}
          <button
            onClick={onNavigateToPipeline}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#D4AF37] border border-[#D4AF37]/30 hover:border-[#D4AF37]/60 hover:bg-[#D4AF37]/5 transition-colors"
            data-testid="button-goto-produksjon"
          >
            <Zap size={13} />
            {t("content.actions.goToProduction", t("innholdTab:gaaTilProduksjon"))}
          </button>
        </div>
      </div>

      <AiNewArticleDialog
        show={showAiNewDialog}
        onClose={() => setShowAiNewDialog(false)}
        keyword={aiNewKeyword}
        setKeyword={setAiNewKeyword}
        notes={aiNewNotes}
        setNotes={setAiNewNotes}
        preview={aiPreview}
        previewLoading={aiPreviewLoading}
        fullPreview={aiFullPreview}
        fullPreviewLoading={aiFullPreviewLoading}
        onPreview={handleAiPreview}
        onGenerateFull={handleAiGenerateFullPreview}
        onOpenStudio={handleAiNewArticle}
        onResetFullPreview={() => { setAiFullPreview(null); setAiDraftArticleId(null); }}
        onResetAll={() => { setAiPreview(null); setAiNewKeyword(""); setAiNewNotes(""); }}
      />

      {!hideSubNav && (
        <SubNav
          items={getSubNavItems()}
          activeKey={activeSubTab}
          onSelect={(key) => setActiveSubTab(key as SubTabKey)}
          className="mb-6"
        />
      )}

      {activeSubTab === "artikler" && (
        <ArticleListSection
          filteredAndSorted={filteredAndSorted}
          articleStats={articleStats}
          categoryMap={categoryMap}
          selectedArticleIds={selectedArticleIds}
          setSelectedArticleIds={setSelectedArticleIds}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          showFilters={showFilters}
          setShowFilters={setShowFilters}
          filterStatus={filterStatus}
          setFilterStatus={setFilterStatus}
          filterCategory={filterCategory}
          setFilterCategory={setFilterCategory}
          filterSeo={filterSeo}
          setFilterSeo={setFilterSeo}
          filterImage={filterImage}
          setFilterImage={setFilterImage}
          activeFilterCount={activeFilterCount}
          categories={categories}
          toggleSort={toggleSort}
          summaryStats={summaryStats}
          scoringArticleId={scoringArticleId}
          canEdit={canEdit}
          canDelete={canDelete}
          onEditArticle={onEditArticle}
          onReviewArticle={onReviewArticle}
          onNavigateToPipeline={onNavigateToPipeline}
          onPublish={(id) => publishArticleMutation.mutate(id)}
          onGenerateCta={(id) => generateCtaMutation.mutate(id)}
          onGenerateImages={(id) => singleImageMutation.mutate(id)}
          onScoreArticle={(id) => scoreArticleMutation.mutate(id)}
          onDeleteArticle={(id) => deleteArticleMutation.mutate(id)}
          onRestore={(id) => restoreArticleMutation.mutate(id)}
          onPermanentDelete={(article) => setConfirmPermanentDelete(article)}
          onBulkPublish={(ids) => bulkPublishMutation.mutate(ids)}
          onBulkArchive={(ids) => bulkArchiveMutation.mutate(ids)}
          onBulkDelete={(ids) => bulkDeleteMutation.mutate(ids)}
          onBulkImages={(ids) => bulkImageMutation.mutate({ ids })}
          onFixMissingImages={(ids) => {
            toast({ title: t("content.articleList.toasts.imageGenStarted", "Bildegenerering startet"), description: t("content.articleList.toasts.imageGenStartedDesc", { count: summaryStats.missingImages, defaultValue: "Genererer bilder for {{count}} artikler. Dette kan ta noen minutter." }) });
            bulkImageMutation.mutate({ ids });
          }}
          onScoreAll={() => {
            toast({ title: t("content.articleList.toasts.seoScoringStarted", "SEO-scoring startet"), description: t("content.articleList.toasts.seoScoringStartedDesc", "Scorer alle publiserte artikler. Dette kan ta litt tid.") });
            scoreAllMutation.mutate();
          }}
          isCtaPending={generateCtaMutation.isPending}
          isRestorePending={restoreArticleMutation.isPending}
          isBulkPublishPending={bulkPublishMutation.isPending}
          isBulkArchivePending={bulkArchiveMutation.isPending}
          isBulkDeletePending={bulkDeleteMutation.isPending}
          isBulkImagePending={bulkImageMutation.isPending}
          isScoreAllPending={scoreAllMutation.isPending}
        />
      )}

      {activeSubTab === "kalender" && (
        <div data-testid="panel-kalender-subtab">
          <ContentCalendar
            onArticleClick={(articleId) => {
              const article = articles?.find(a => a.id === articleId);
              if (article) {
                onEditArticle(article);
              }
            }}
          />
        </div>
      )}

      {activeSubTab === "sider" && (
        <div data-testid="panel-sider-subtab">
          <PagesTab />
        </div>
      )}
      {confirmPermanentDelete && (
        <Dialog open={true} onOpenChange={() => setConfirmPermanentDelete(null)}>
          <DialogContent className="max-w-md" data-testid="dialog-permanent-delete">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2" data-testid="text-permanent-delete-title">
                <AlertTriangle size={20} className="text-stone-500" />
                {t("content.permanentDelete.title", "Slett permanent")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <p className="text-sm text-stone-600" data-testid="text-permanent-delete-message">
                {t("content.permanentDelete.message", { title: confirmPermanentDelete.title, defaultValue: t("innholdTab:erDuSikkerPaaAt"){{title}}\" permanent? Denne handlingen kan ikke angres." })}
              </p>
              <div className="flex gap-2 justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmPermanentDelete(null)}
                  data-testid="button-permanent-delete-cancel"
                >
                  {t("common.cancel", "Avbryt")}
                </Button>
                <Button
                  size="sm"
                  className="bg-stone-600 hover:bg-stone-600 text-white"
                  disabled={permanentDeleteArticleMutation.isPending}
                  onClick={() => permanentDeleteArticleMutation.mutate(confirmPermanentDelete.id)}
                  data-testid="button-permanent-delete-confirm"
                >
                  <Trash2 size={12} className="mr-1" />
                  {t("content.permanentDelete.title", "Slett permanent")}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </motion.div>
  );
}
