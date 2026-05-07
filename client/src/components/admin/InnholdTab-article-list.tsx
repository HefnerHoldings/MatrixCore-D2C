import { useTranslation } from "react-i18next";
import {
  ImageIcon,
  AlertTriangle,
  ArrowUpDown,
  Filter,
  Search,
  ChevronDown,
  ShoppingCart,
  Clock,
  Send,
  Trash2,
  Wand2,
  X,
  Zap,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStatusBadgeClass, getStatusLabel, formatKr } from "@/lib/admin-utils";
import type { Article, ArticleStats, Category, SortKey } from "./InnholdTab-types";
import {
  SeoScoreBar,
  getArticleOrigin,
  ImageThumbnail,
  getArticleWarnings,
  ActionMenu,
} from "./InnholdTab-helpers";

interface ArticleListSectionProps {
  filteredAndSorted: Article[];
  articleStats: Record<string, ArticleStats> | undefined;
  categoryMap: Record<string, string>;
  selectedArticleIds: Set<string>;
  setSelectedArticleIds: (ids: Set<string>) => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  showFilters: boolean;
  setShowFilters: (v: boolean) => void;
  filterStatus: string;
  setFilterStatus: (v: string) => void;
  filterCategory: string;
  setFilterCategory: (v: string) => void;
  filterSeo: string;
  setFilterSeo: (v: string) => void;
  filterImage: string;
  setFilterImage: (v: string) => void;
  activeFilterCount: number;
  categories: Category[] | undefined;
  toggleSort: (key: SortKey) => void;
  summaryStats: {
    missingImages: number;
    lowSeo: number;
    totalRevenue: number;
    missingImageIds: string[];
    lowSeoIds: string[];
  };
  scoringArticleId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  onEditArticle: (article: Article) => void;
  onReviewArticle: (articleId: string) => void;
  onNavigateToPipeline?: () => void;
  onPublish: (id: string) => void;
  onGenerateCta: (id: string) => void;
  onGenerateImages: (id: string) => void;
  onScoreArticle: (id: string) => void;
  onDeleteArticle: (id: string) => void;
  onRestore: (id: string) => void;
  onPermanentDelete: (article: { id: string; title: string }) => void;
  onBulkPublish: (ids: string[]) => void;
  onBulkArchive: (ids: string[]) => void;
  onBulkDelete: (ids: string[]) => void;
  onBulkImages: (ids: string[]) => void;
  onFixMissingImages: (ids: string[]) => void;
  onScoreAll: () => void;
  isCtaPending: boolean;
  isRestorePending: boolean;
  isBulkPublishPending: boolean;
  isBulkArchivePending: boolean;
  isBulkDeletePending: boolean;
  isBulkImagePending: boolean;
  isScoreAllPending: boolean;
}

export function ArticleListSection({
  filteredAndSorted,
  articleStats,
  categoryMap,
  selectedArticleIds,
  setSelectedArticleIds,
  searchQuery,
  setSearchQuery,
  showFilters,
  setShowFilters,
  filterStatus,
  setFilterStatus,
  filterCategory,
  setFilterCategory,
  filterSeo,
  setFilterSeo,
  filterImage,
  setFilterImage,
  activeFilterCount,
  categories,
  toggleSort,
  summaryStats,
  scoringArticleId,
  canEdit,
  canDelete,
  onEditArticle,
  onReviewArticle,
  onNavigateToPipeline,
  onPublish,
  onGenerateCta,
  onGenerateImages,
  onScoreArticle,
  onDeleteArticle,
  onRestore,
  onPermanentDelete,
  onBulkPublish,
  onBulkArchive,
  onBulkDelete,
  onBulkImages,
  onFixMissingImages,
  onScoreAll,
  isCtaPending,
  isRestorePending,
  isBulkPublishPending,
  isBulkArchivePending,
  isBulkDeletePending,
  isBulkImagePending,
  isScoreAllPending,
}: ArticleListSectionProps) {
  const { t } = useTranslation();
  return (
    <div data-testid="panel-artikler-subtab">
      {(summaryStats.missingImages > 0 || summaryStats.lowSeo > 0) && (
        <div className="bg-stone-100 border border-stone-200 mb-4" data-testid="panel-improvement-summary">
          {summaryStats.missingImages > 0 && (
            <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 last:border-0">
              <div className="flex items-center gap-3">
                <ImageIcon size={15} className="text-stone-500" />
                <span className="text-sm text-stone-700" data-testid="text-missing-images-count">
                  <span className="font-medium">{summaryStats.missingImages}</span> {t("content.articleList.summary.missingImages", { count: summaryStats.missingImages, defaultValue: summaryStats.missingImages > 1 ? "artikler mangler bilde" : "artikkel mangler bilde" })}
                </span>
              </div>
              <button
                onClick={() => onFixMissingImages(summaryStats.missingImageIds)}
                disabled={isBulkImagePending}
                className="text-xs font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors disabled:opacity-50 flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37]/30 hover:border-[#D4AF37]/60 bg-white"
                data-testid="button-fix-missing-images"
              >
                {isBulkImagePending ? (
                  <>
                    <span className="inline-block w-3 h-3 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin rounded-full" />
                    {t("content.articleList.generating", "Genererer...")}
                  </>
                ) : (
                  <>
                    <ImageIcon size={12} />
                    {t("content.articleList.generateAllImages", "Generer alle bilder")}
                  </>
                )}
              </button>
            </div>
          )}
          {summaryStats.lowSeo > 0 && (
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-3">
                <AlertTriangle size={15} className="text-stone-500" />
                <span className="text-sm text-stone-700" data-testid="text-low-seo-count">
                  <span className="font-medium">{summaryStats.lowSeo}</span> {t("content.articleList.summary.lowSeo", { count: summaryStats.lowSeo, defaultValue: summaryStats.lowSeo > 1 ? "publiserte artikler mangler eller har lav SEO-score" : "publisert artikkel mangler eller har lav SEO-score" })}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onScoreAll}
                  disabled={isScoreAllPending}
                  className="text-xs font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors disabled:opacity-50 flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37]/30 hover:border-[#D4AF37]/60 bg-white"
                  data-testid="button-score-all"
                >
                  {isScoreAllPending ? (
                    <>
                      <span className="inline-block w-3 h-3 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin rounded-full" />
                      {t("content.articleList.scoring", "Scorer...")}
                    </>
                  ) : (
                    <>
                      <Wand2 size={12} />
                      {t("content.articleList.scoreAll", "Score alle artikler")}
                    </>
                  )}
                </button>
                <button
                  onClick={() => {
                    setFilterSeo("kritisk");
                    setFilterStatus("published");
                    setShowFilters(true);
                  }}
                  className="text-xs font-medium text-stone-600 hover:text-stone-800 transition-colors flex items-center gap-1.5 px-3 py-1.5 border border-stone-300 hover:border-stone-400 bg-white"
                  data-testid="button-show-low-seo"
                >
                  <Filter size={12} />
                  {t("content.articleList.showArticles", "Vis artikler")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            placeholder={t("content.articleList.searchPlaceholder", t("innholdTabArticleList:soekEtterArtikler"))}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm border border-stone-200 bg-white focus:outline-none focus:border-[#D4AF37]"
            data-testid="input-search-articles"
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowFilters(!showFilters)}
          className={`flex items-center gap-1.5 border-stone-300 ${showFilters ? 'bg-stone-100' : ''}`}
          data-testid="button-toggle-filters"
        >
          <Filter size={14} />
          {t("content.articleList.filter", "Filter")}
          {activeFilterCount > 0 && (
            <span className="ml-0.5 w-4 h-4 flex items-center justify-center text-[10px] font-bold bg-[#D4AF37] text-white">{activeFilterCount}</span>
          )}
          <ChevronDown size={12} className={`transition-transform ${showFilters ? 'rotate-180' : ''}`} />
        </Button>
      </div>

      {showFilters && (
        <div className="flex gap-3 mb-4 flex-wrap items-center" data-testid="panel-filters">
          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
            data-testid="select-filter-status"
          >
            <option value="alle">{t("content.filters.allStatuses", "Alle statuser")}</option>
            <option value="published">{t("content.filters.published", "Publisert")}</option>
            <option value="scheduled">{t("content.filters.scheduled", "Planlagt")}</option>
            <option value="deleted">{t("content.filters.deleted", "Slettet")}</option>
          </select>
          <select
            value={filterCategory}
            onChange={e => setFilterCategory(e.target.value)}
            className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
            data-testid="select-filter-category"
          >
            <option value="alle">{t("content.filters.allCategories", "Alle kategorier")}</option>
            {categories?.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={filterSeo}
            onChange={e => setFilterSeo(e.target.value)}
            className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
            data-testid="select-filter-seo"
          >
            <option value="alle">{t("content.filters.allSeoLevels", t("innholdTabArticleList:alleSeoNivaaer"))}</option>
            <option value="god">{t("content.filters.goodSeo", "God SEO (70+)")}</option>
            <option value="forbedring">{t("content.filters.needsImprovement", "Trenger forbedring (40-69)")}</option>
            <option value="kritisk">{t("content.filters.criticalSeo", "Kritisk (<40)")}</option>
          </select>
          <select
            value={filterImage}
            onChange={e => setFilterImage(e.target.value)}
            className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
            data-testid="select-filter-image"
          >
            <option value="alle">{t("content.filters.allImages", "Alle bilder")}</option>
            <option value="har">{t("content.filters.hasImage", "Har bilde")}</option>
            <option value="mangler">{t("content.filters.missingImage", "Mangler bilde")}</option>
          </select>
          {activeFilterCount > 0 && (
            <button
              onClick={() => { setFilterStatus("alle"); setFilterCategory("alle"); setFilterSeo("alle"); setFilterImage("alle"); }}
              className="text-xs text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors"
              data-testid="button-clear-filters"
            >
              <X size={12} />
              {t("content.articleList.reset", "Nullstill")}
            </button>
          )}
        </div>
      )}

      {selectedArticleIds.size > 0 && (canEdit || canDelete) && (
        <div className="bg-stone-100 border border-stone-200 px-4 py-3 flex items-center gap-4 mb-4">
          <span className="text-sm text-stone-600 font-medium">
            {t("content.articleList.selected", { count: selectedArticleIds.size, defaultValue: "{{count}} valgt" })}
          </span>
          <div className="flex gap-2 flex-1">
            {canEdit && (
              <Button
                size="sm"
                onClick={() => onBulkPublish(Array.from(selectedArticleIds))}
                disabled={isBulkPublishPending}
                className="flex items-center gap-1.5 bg-[#D4AF37] hover:bg-[#b8942e] text-white font-medium text-xs"
                data-testid="button-bulk-publish"
              >
                <Send className="h-3.5 w-3.5" />
                {t("content.actions.publish", "Publiser")}
              </Button>
            )}
            {canEdit && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onBulkArchive(Array.from(selectedArticleIds))}
                disabled={isBulkArchivePending}
                className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-50 font-medium text-xs"
                data-testid="button-bulk-archive"
              >
                <Clock className="h-3.5 w-3.5" />
                {t("content.actions.archive", "Arkiver")}
              </Button>
            )}
            {canEdit && (
              <Button
                size="sm"
                variant="outline"
                className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-50 font-medium text-xs"
                onClick={() => onBulkImages(Array.from(selectedArticleIds))}
                disabled={isBulkImagePending}
                data-testid="button-bulk-generate-images"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {isBulkImagePending ? t("content.articleList.generating", "Genererer...") : t("content.actions.generateImages", "Generer bilder")}
              </Button>
            )}
            {canDelete && (
              <Button
                size="sm"
                variant="outline"
                className="flex items-center gap-1.5 border-stone-300 text-stone-500 hover:text-stone-600 hover:bg-stone-50 font-medium text-xs"
                onClick={() => {
                  if (confirm(t("content.articleList.confirmBulkDelete", { count: selectedArticleIds.size, defaultValue: t("innholdTabArticleList:erDuSikkerPaaAt") }))) {
                    onBulkDelete(Array.from(selectedArticleIds));
                  }
                }}
                disabled={isBulkDeletePending}
                data-testid="button-bulk-delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("content.actions.delete", "Slett")}
              </Button>
            )}
          </div>
          <button
            className="text-xs text-stone-500 hover:text-stone-700 transition-colors"
            onClick={() => setSelectedArticleIds(new Set())}
          >
            {t("common.cancel", "Avbryt")}
          </button>
        </div>
      )}

      <div className="bg-white border border-stone-200 overflow-x-auto">
        <table className="w-full min-w-[800px]">
          <thead className="bg-stone-50 border-b border-stone-200">
            <tr>
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  checked={(filteredAndSorted.length) > 0 && selectedArticleIds.size === filteredAndSorted.length}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedArticleIds(new Set(filteredAndSorted.map(a => a.id)));
                    } else {
                      setSelectedArticleIds(new Set());
                    }
                  }}
                  className="border-stone-300"
                  data-testid="checkbox-select-all"
                />
              </th>
              <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide" style={{ minWidth: 280 }}>{t("content.articleList.columns.article", "Artikkel")}</th>
              <th
                className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                onClick={() => toggleSort("seo")}
                data-testid="header-seo"
              >
                <span className="flex items-center gap-1">{t("content.articleList.columns.seo", "SEO")} <ArrowUpDown size={10} /></span>
              </th>
              <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide whitespace-nowrap">{t("content.articleList.columns.status", "Status")}</th>
              <th
                className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                onClick={() => toggleSort("views")}
                data-testid="header-views"
              >
                <span className="flex items-center justify-end gap-1">{t("content.articleList.columns.views", "Visninger")} <ArrowUpDown size={10} /></span>
              </th>
              <th
                className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                onClick={() => toggleSort("revenue")}
                data-testid="header-revenue"
              >
                <span className="flex items-center justify-end gap-1">{t("content.articleList.columns.revenue", "Inntekt")} <ArrowUpDown size={10} /></span>
              </th>
              <th
                className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                onClick={() => toggleSort("date")}
                data-testid="header-date"
              >
                <span className="flex items-center justify-end gap-1">{t("content.articleList.columns.date", "Dato")} <ArrowUpDown size={10} /></span>
              </th>
              <th className="w-12 px-3 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {filteredAndSorted.map(article => {
              const stats = articleStats?.[article.id];
              const warnings = getArticleWarnings(article);
              const catName = article.categoryId ? categoryMap[article.categoryId] : null;
              const origin = getArticleOrigin(article);
              const OriginIcon = origin.icon;

              return (
                <tr
                  key={article.id}
                  className={`border-b border-stone-100 last:border-0 hover:bg-stone-50/50 transition-colors ${selectedArticleIds.has(article.id) ? 'bg-stone-100' : ''}`}
                  data-testid={`row-article-${article.id}`}
                >
                  <td className="w-10 px-3 py-3 align-top">
                    <input
                      type="checkbox"
                      checked={selectedArticleIds.has(article.id)}
                      onChange={(e) => {
                        const newSet = new Set(selectedArticleIds);
                        if (e.target.checked) newSet.add(article.id);
                        else newSet.delete(article.id);
                        setSelectedArticleIds(newSet);
                      }}
                      className="border-stone-300 mt-1"
                      data-testid={`checkbox-article-${article.id}`}
                    />
                  </td>
                  <td className="px-3 py-3" style={{ minWidth: 280 }}>
                    <div className="flex items-start gap-3">
                      <ImageThumbnail url={article.featuredImageUrl} status={article.imageStatus} />
                      <div className="min-w-0 flex-1">
                        <button
                          onClick={() => onEditArticle(article)}
                          className="font-medium text-[#1C1C1C] text-sm leading-tight text-left hover:text-[#D4AF37] transition-colors line-clamp-2"
                          data-testid={`text-title-${article.id}`}
                        >
                          {article.title}
                        </button>
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border ${
                              origin.label === "AI"
                                ? "bg-[#D4AF37]/5 text-[#D4AF37] border-[#D4AF37]/20"
                                : "bg-stone-50 text-stone-500 border-stone-200"
                            }`}
                            data-testid={`badge-origin-${article.id}`}
                          >
                            <OriginIcon size={9} />
                            {origin.label}
                          </span>
                          {catName && (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-600 border border-stone-200" data-testid={`badge-category-${article.id}`}>
                              {catName}
                            </span>
                          )}
                          {warnings.map((w, i) => (
                            <button
                              key={i}
                              onClick={() => {
                                if (w.type === "image") {
                                  onGenerateImages(article.id);
                                } else {
                                  onEditArticle(article);
                                }
                              }}
                              className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-500 border border-stone-200 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors cursor-pointer"
                              title={w.type === "image" ? t("content.articleList.tooltip.generateImage", t("innholdTabArticleList:klikkForAaGenerereBilde")) : t("content.articleList.tooltip.edit", t("innholdTabArticleList:klikkForAaRedigere"))}
                              data-testid={`badge-warning-${article.id}-${i}`}
                            >
                              {w.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <SeoScoreBar
                      score={article.seoScore}
                      onScore={() => onScoreArticle(article.id)}
                      isScoring={scoringArticleId === article.id}
                    />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <span className={`px-2 py-0.5 text-xs font-medium whitespace-nowrap ${getStatusBadgeClass(article.status)}`} data-testid={`badge-status-${article.id}`}>
                      {getStatusLabel(article.status)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-sm text-stone-600 text-right align-top" data-testid={`text-views-${article.id}`}>
                    {article.views.toLocaleString("nb-NO")}
                  </td>
                  <td className="px-3 py-3 text-right align-top">
                    {stats && stats.revenue > 0 ? (
                      <div data-testid={`text-revenue-${article.id}`}>
                        <span className="text-sm font-medium text-[#D4AF37]">{formatKr(stats.revenue)}</span>
                        <div className="flex items-center justify-end gap-1 mt-0.5">
                          <ShoppingCart size={10} className="text-stone-400" />
                          <span className="text-[10px] text-stone-500">{t("content.articleList.sales", { count: stats.conversions, defaultValue: "{{count}} salg" })}</span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-stone-400" data-testid={`text-revenue-${article.id}`}>—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-stone-500 text-right whitespace-nowrap align-top" data-testid={`text-date-${article.id}`}>
                    {new Date(article.createdAt).toLocaleDateString("nb-NO")}
                  </td>
                  <td className="w-12 px-3 py-3 align-top">
                    {filterStatus === "deleted" ? (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs h-7 px-2 text-stone-700 border-stone-300 hover:bg-stone-50"
                          onClick={() => onRestore(article.id)}
                          disabled={isRestorePending}
                          data-testid={`button-restore-article-${article.id}`}
                        >
                          <RotateCcw size={12} className="mr-1" />
                          {t("content.articleList.restore", "Gjenopprett")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs h-7 px-2 text-stone-500 border-stone-300 hover:bg-stone-50"
                          onClick={() => onPermanentDelete({ id: article.id, title: article.title })}
                          data-testid={`button-permanent-delete-article-${article.id}`}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </div>
                    ) : (
                      <ActionMenu
                        article={article}
                        onEdit={() => onEditArticle(article)}
                        onReview={() => onReviewArticle(article.id)}
                        onPublish={() => onPublish(article.id)}
                        onGenerateCta={() => onGenerateCta(article.id)}
                        onGenerateImages={() => onGenerateImages(article.id)}
                        onScoreArticle={() => onScoreArticle(article.id)}
                        onDelete={() => onDeleteArticle(article.id)}
                        isCtaPending={isCtaPending}
                        isScoring={scoringArticleId === article.id}
                        canEdit={canEdit}
                        canDelete={canDelete}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
            {filteredAndSorted.length === 0 && (
              <tr>
                <td colSpan={8} className="px-6 py-12 text-center text-sm">
                  {filterStatus === "deleted"
                    ? <span className="text-stone-400" data-testid="text-no-deleted-articles">{t("content.articleList.empty.noDeleted", "Ingen slettede artikler")}</span>
                    : searchQuery || filterStatus !== "alle" || filterCategory !== "alle" || filterSeo !== "alle" || filterImage !== "alle"
                    ? <span className="text-stone-400">{t("content.articleList.empty.noMatch", "Ingen artikler matcher filtrene")}</span>
                    : (
                      <div className="space-y-2">
                        <p className="text-stone-400">{t("content.articleList.empty.noPublished", t("innholdTabArticleList:ingenPubliserteArtiklerEnnaa"))}</p>
                        <button
                          onClick={onNavigateToPipeline}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors"
                          data-testid="button-empty-goto-produksjon"
                        >
                          <Zap size={12} />
                          {t("content.articleList.empty.goToProduction", t("innholdTabArticleList:gaaTilProduksjonForAa"))}
                        </button>
                      </div>
                    )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
