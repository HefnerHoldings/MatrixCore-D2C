import { useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  FileText,
  CalendarDays,
  FileCode,
  Plus,
  Sparkles,
  CheckCircle,
  Clock,
  Trash2,
  Edit,
  Eye,
  ImageIcon,
  PenLine,
  AlertTriangle,
  TrendingUp,
  ArrowUpDown,
  Filter,
  Search,
  ChevronDown,
  ShoppingCart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentCalendar } from "@/components/ContentCalendar";
import { PagesTab } from "@/components/admin/PagesTab";
import { apiRequest, getStatusBadgeClass, getStatusLabel } from "@/lib/admin-utils";

interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt?: string;
  views: number;
  categoryId: string | null;
  authorId?: string | null;
  ctaHeadline?: string | null;
  ctaSubheadline?: string | null;
  ctaCallToAction?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
  seoScore?: number | null;
  llmScore?: number | null;
  imageStatus?: string | null;
  readabilityScore?: number | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface ArticleStats {
  revenue: number;
  conversions: number;
  conversionRate: number;
}

interface InnholdTabProps {
  articles: Article[] | undefined;
  selectedArticleIds: Set<string>;
  setSelectedArticleIds: (ids: Set<string>) => void;
  onEditArticle: (article: Article) => void;
  onNewArticle: () => void;
  onReviewArticle: (articleId: string) => void;
  onNavigateToPipeline: () => void;
}

type SubTabKey = "artikler" | "kalender" | "sider";
type SortKey = "title" | "seo" | "views" | "revenue" | "date";
type SortDir = "asc" | "desc";

const SUB_NAV_ITEMS = [
  { key: "artikler", label: "Artikler", icon: <FileText size={14} /> },
  { key: "kalender", label: "Kalender", icon: <CalendarDays size={14} /> },
  { key: "sider", label: "Sider", icon: <FileCode size={14} /> },
];

function SeoScoreBar({ score }: { score: number | null | undefined }) {
  const s = score ?? 0;
  const color = s >= 70 ? "bg-green-500" : s >= 40 ? "bg-amber-500" : "bg-red-500";
  const textColor = s >= 70 ? "text-green-700" : s >= 40 ? "text-amber-700" : "text-red-700";
  return (
    <div className="flex items-center gap-2" data-testid="seo-score-bar">
      <div className="w-16 h-1.5 bg-stone-200 rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${Math.min(s, 100)}%` }} />
      </div>
      <span className={`text-xs font-medium ${textColor}`}>{s}</span>
    </div>
  );
}

function ImageThumbnail({ url, status }: { url?: string | null; status?: string | null }) {
  const statusColor = status === "complete" ? "bg-green-500" : status === "partial" ? "bg-amber-500" : status === "failed" ? "bg-red-500" : "bg-stone-300";
  return (
    <div className="relative w-14 h-14 flex-shrink-0 bg-stone-100 border border-stone-200 overflow-hidden" data-testid="article-thumbnail">
      {url ? (
        <img src={url} alt="" className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <ImageIcon size={18} className="text-stone-400" />
        </div>
      )}
      <div className={`absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full ${statusColor} border border-white`} />
    </div>
  );
}

function getArticleWarnings(article: Article): string[] {
  const warnings: string[] = [];
  if (!article.featuredImageUrl) warnings.push("Mangler bilde");
  if (!article.metaDescription || (article.metaDescription && article.metaDescription.length < 80)) warnings.push("Mangler metabeskrivelse");
  if (!article.keywords || article.keywords.split(",").filter(k => k.trim()).length < 2) warnings.push("Mangler søkeord");
  if ((article.seoScore ?? 0) < 40 && article.seoScore !== null) warnings.push("Lav SEO-score");
  return warnings;
}

function formatCurrency(value: number): string {
  if (value === 0) return "—";
  return `${Math.round(value / 100).toLocaleString("nb-NO")} kr`;
}

export function InnholdTab({
  articles,
  selectedArticleIds,
  setSelectedArticleIds,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
  onNavigateToPipeline,
}: InnholdTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTabKey>("artikler");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [filterStatus, setFilterStatus] = useState<string>("alle");
  const [filterCategory, setFilterCategory] = useState<string>("alle");
  const [filterSeo, setFilterSeo] = useState<string>("alle");
  const [filterImage, setFilterImage] = useState<string>("alle");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const queryClient = useQueryClient();

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => fetch("/api/categories").then(r => r.json()),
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

  const filteredAndSorted = useMemo(() => {
    if (!articles) return [];
    let list = [...articles];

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
    else if (filterSeo === "forbedring") list = list.filter(a => (a.seoScore ?? 0) < 70 && (a.seoScore ?? 0) >= 40);
    else if (filterSeo === "kritisk") list = list.filter(a => (a.seoScore ?? 0) < 40);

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
  }, [articles, searchQuery, filterStatus, filterCategory, filterSeo, filterImage, sortKey, sortDir, articleStats]);

  const summaryStats = useMemo(() => {
    if (!articles) return { missingImages: 0, lowSeo: 0, totalRevenue: 0 };
    return {
      missingImages: articles.filter(a => !a.featuredImageUrl).length,
      lowSeo: articles.filter(a => (a.seoScore ?? 0) < 40).length,
      totalRevenue: Object.values(articleStats || {}).reduce((s, v) => s + v.revenue, 0),
    };
  }, [articles, articleStats]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("desc"); }
  };

  const deleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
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

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-innhold-tab">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-innhold-title">Innhold</h2>
      </div>

      <SubNav
        items={SUB_NAV_ITEMS}
        activeKey={activeSubTab}
        onSelect={(key) => setActiveSubTab(key as SubTabKey)}
        className="mb-6"
      />

      {activeSubTab === "artikler" && (
        <div data-testid="panel-artikler-subtab">
          <div className="grid grid-cols-2 gap-3 mb-6" data-testid="panel-create-actions">
            <button
              onClick={onNewArticle}
              className="flex items-center gap-4 p-4 bg-white border border-stone-200 hover:border-[#D4AF37] transition-colors group cursor-pointer text-left"
              data-testid="button-new-article"
            >
              <div className="w-10 h-10 flex items-center justify-center bg-stone-100 group-hover:bg-[#D4AF37]/10 transition-colors">
                <PenLine size={20} className="text-stone-600 group-hover:text-[#D4AF37]" />
              </div>
              <div>
                <p className="font-medium text-[#1C1C1C] text-sm">Skriv selv</p>
                <p className="text-xs text-stone-500">Åpne editoren og skriv manuelt</p>
              </div>
            </button>
            <button
              onClick={onNavigateToPipeline}
              className="flex items-center gap-4 p-4 bg-white border border-stone-200 hover:border-[#D4AF37] transition-colors group cursor-pointer text-left"
              data-testid="button-ai-generate"
            >
              <div className="w-10 h-10 flex items-center justify-center bg-stone-100 group-hover:bg-[#D4AF37]/10 transition-colors">
                <Sparkles size={20} className="text-stone-600 group-hover:text-[#D4AF37]" />
              </div>
              <div>
                <p className="font-medium text-[#1C1C1C] text-sm">La AI skrive</p>
                <p className="text-xs text-stone-500">Velg tema og la AI generere innholdet</p>
              </div>
            </button>
          </div>

          {(summaryStats.missingImages > 0 || summaryStats.lowSeo > 0) && (
            <div className="flex items-center gap-4 px-4 py-3 bg-amber-50 border border-amber-200 mb-4" data-testid="panel-improvement-summary">
              <AlertTriangle size={16} className="text-amber-600 flex-shrink-0" />
              <div className="flex gap-4 text-xs text-amber-700">
                {summaryStats.missingImages > 0 && (
                  <span data-testid="text-missing-images-count">{summaryStats.missingImages} artikkel{summaryStats.missingImages > 1 ? "er" : ""} mangler bilde</span>
                )}
                {summaryStats.lowSeo > 0 && (
                  <span data-testid="text-low-seo-count">{summaryStats.lowSeo} artikkel{summaryStats.lowSeo > 1 ? "er" : ""} har lav SEO-score</span>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 mb-4">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                placeholder="Søk etter artikler..."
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
              Filter
              <ChevronDown size={12} className={`transition-transform ${showFilters ? 'rotate-180' : ''}`} />
            </Button>
          </div>

          {showFilters && (
            <div className="flex gap-3 mb-4 flex-wrap" data-testid="panel-filters">
              <select
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
                className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
                data-testid="select-filter-status"
              >
                <option value="alle">Alle statuser</option>
                <option value="draft">Utkast</option>
                <option value="published">Publisert</option>
                <option value="archived">Arkivert</option>
              </select>
              <select
                value={filterCategory}
                onChange={e => setFilterCategory(e.target.value)}
                className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
                data-testid="select-filter-category"
              >
                <option value="alle">Alle kategorier</option>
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
                <option value="alle">Alle SEO-nivåer</option>
                <option value="god">God SEO (70+)</option>
                <option value="forbedring">Trenger forbedring (40-69)</option>
                <option value="kritisk">Kritisk (&lt;40)</option>
              </select>
              <select
                value={filterImage}
                onChange={e => setFilterImage(e.target.value)}
                className="text-xs border border-stone-200 px-3 py-1.5 bg-white focus:outline-none focus:border-[#D4AF37]"
                data-testid="select-filter-image"
              >
                <option value="alle">Alle bilder</option>
                <option value="har">Har bilde</option>
                <option value="mangler">Mangler bilde</option>
              </select>
            </div>
          )}

          {selectedArticleIds.size > 0 && (
            <div className="bg-stone-100 border-b border-stone-200 px-6 py-3 flex items-center gap-4 mb-4">
              <span className="text-sm text-stone-600">
                {selectedArticleIds.size} artikkel(er) valgt
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => bulkPublishMutation.mutate(Array.from(selectedArticleIds))}
                  disabled={bulkPublishMutation.isPending}
                  className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 text-white font-medium"
                  data-testid="button-bulk-publish"
                >
                  <CheckCircle className="h-4 w-4" />
                  Publiser
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => bulkArchiveMutation.mutate(Array.from(selectedArticleIds))}
                  disabled={bulkArchiveMutation.isPending}
                  className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-100 font-medium"
                  data-testid="button-bulk-archive"
                >
                  <Clock className="h-4 w-4" />
                  Arkiver
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1.5 border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10 font-medium"
                  onClick={() => bulkImageMutation.mutate({ ids: Array.from(selectedArticleIds) })}
                  disabled={bulkImageMutation.isPending}
                  data-testid="button-bulk-generate-images"
                >
                  <ImageIcon className="h-4 w-4" />
                  {bulkImageMutation.isPending ? "Genererer..." : "Generer bilder"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1.5 border-red-300 text-red-600 hover:text-red-700 hover:bg-red-50 font-medium"
                  onClick={() => {
                    if (confirm(`Er du sikker på at du vil slette ${selectedArticleIds.size} artikkel(er)?`)) {
                      bulkDeleteMutation.mutate(Array.from(selectedArticleIds));
                    }
                  }}
                  disabled={bulkDeleteMutation.isPending}
                  data-testid="button-bulk-delete"
                >
                  <Trash2 className="h-4 w-4" />
                  Slett
                </Button>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="text-stone-500 hover:text-stone-700"
                onClick={() => setSelectedArticleIds(new Set())}
              >
                Avbryt
              </Button>
            </div>
          )}

          <div className="bg-white border border-stone-200 overflow-hidden">
            <table className="w-full">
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
                      className="rounded border-stone-300"
                      data-testid="checkbox-select-all"
                    />
                  </th>
                  <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">Artikkel</th>
                  <th
                    className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none"
                    onClick={() => toggleSort("seo")}
                    data-testid="header-seo"
                  >
                    <span className="flex items-center gap-1">SEO <ArrowUpDown size={10} /></span>
                  </th>
                  <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">Status</th>
                  <th
                    className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none"
                    onClick={() => toggleSort("views")}
                    data-testid="header-views"
                  >
                    <span className="flex items-center gap-1">Visninger <ArrowUpDown size={10} /></span>
                  </th>
                  <th
                    className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none"
                    onClick={() => toggleSort("revenue")}
                    data-testid="header-revenue"
                  >
                    <span className="flex items-center gap-1">Inntekt <ArrowUpDown size={10} /></span>
                  </th>
                  <th
                    className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none"
                    onClick={() => toggleSort("date")}
                    data-testid="header-date"
                  >
                    <span className="flex items-center gap-1">Dato <ArrowUpDown size={10} /></span>
                  </th>
                  <th className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide">Handlinger</th>
                </tr>
              </thead>
              <tbody>
                {filteredAndSorted.map(article => {
                  const stats = articleStats?.[article.id];
                  const warnings = getArticleWarnings(article);
                  const catName = article.categoryId ? categoryMap[article.categoryId] : null;

                  return (
                    <tr
                      key={article.id}
                      className={`border-b border-stone-100 last:border-0 hover:bg-stone-50 transition-colors ${selectedArticleIds.has(article.id) ? 'bg-stone-100' : ''}`}
                      data-testid={`row-article-${article.id}`}
                    >
                      <td className="w-10 px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedArticleIds.has(article.id)}
                          onChange={(e) => {
                            const newSet = new Set(selectedArticleIds);
                            if (e.target.checked) newSet.add(article.id);
                            else newSet.delete(article.id);
                            setSelectedArticleIds(newSet);
                          }}
                          className="rounded border-stone-300"
                          data-testid={`checkbox-article-${article.id}`}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-start gap-3">
                          <ImageThumbnail url={article.featuredImageUrl} status={article.imageStatus} />
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-[#1C1C1C] text-sm leading-tight truncate" data-testid={`text-title-${article.id}`}>{article.title}</p>
                            <p className="text-xs text-stone-400 truncate mt-0.5">/{article.slug}</p>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {catName && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-600 border border-stone-200" data-testid={`badge-category-${article.id}`}>
                                  {catName}
                                </span>
                              )}
                              {warnings.map((w, i) => (
                                <span key={i} className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200" data-testid={`badge-warning-${article.id}-${i}`}>
                                  {w}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <SeoScoreBar score={article.seoScore} />
                      </td>
                      <td className="px-3 py-3">
                        <span className={`px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(article.status)}`} data-testid={`badge-status-${article.id}`}>
                          {getStatusLabel(article.status)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-sm text-stone-600" data-testid={`text-views-${article.id}`}>
                        {article.views.toLocaleString("nb-NO")}
                      </td>
                      <td className="px-3 py-3">
                        {stats && stats.revenue > 0 ? (
                          <div data-testid={`text-revenue-${article.id}`}>
                            <span className="text-sm font-medium text-[#D4AF37]">{formatCurrency(stats.revenue)}</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              <ShoppingCart size={10} className="text-stone-400" />
                              <span className="text-[10px] text-stone-500">{stats.conversions} salg</span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-stone-400" data-testid={`text-revenue-${article.id}`}>—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-stone-500" data-testid={`text-date-${article.id}`}>
                        {new Date(article.createdAt).toLocaleDateString("nb-NO")}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => onEditArticle(article)}
                            className="p-1.5 text-stone-400 hover:text-[#D4AF37] transition-colors"
                            title="Rediger"
                            data-testid={`button-edit-${article.id}`}
                          >
                            <Edit size={14} />
                          </button>
                          <button
                            onClick={() => onReviewArticle(article.id)}
                            className="p-1.5 text-stone-400 hover:text-green-600 transition-colors"
                            title="Gjennomgang"
                            data-testid={`button-review-${article.id}`}
                          >
                            <CheckCircle size={14} />
                          </button>
                          <a
                            href={`/${article.slug}`}
                            target="_blank"
                            className="p-1.5 text-stone-400 hover:text-[#D4AF37] transition-colors"
                            title="Se artikkel"
                            data-testid={`button-view-${article.id}`}
                          >
                            <Eye size={14} />
                          </a>
                          <button
                            onClick={() => generateCtaMutation.mutate(article.id)}
                            disabled={generateCtaMutation.isPending}
                            className="p-1.5 text-stone-400 hover:text-[#D4AF37] transition-colors disabled:opacity-50"
                            title={article.ctaHeadline ? "Regenerer CTA" : "Generer CTA"}
                            data-testid={`button-cta-${article.id}`}
                          >
                            <Sparkles size={14} className={article.ctaHeadline ? "text-[#D4AF37]" : ""} />
                          </button>
                          {article.status === "draft" && (
                            <button
                              onClick={() => publishArticleMutation.mutate(article.id)}
                              className="p-1.5 text-stone-400 hover:text-green-600 transition-colors"
                              title="Publiser"
                              data-testid={`button-publish-${article.id}`}
                            >
                              <TrendingUp size={14} />
                            </button>
                          )}
                          <button
                            onClick={() => deleteArticleMutation.mutate(article.id)}
                            className="p-1.5 text-stone-400 hover:text-red-600 transition-colors"
                            title="Slett"
                            data-testid={`button-delete-${article.id}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredAndSorted.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-stone-400 text-sm">
                      {searchQuery || filterStatus !== "alle" || filterCategory !== "alle" || filterSeo !== "alle" || filterImage !== "alle"
                        ? "Ingen artikler matcher filtrene"
                        : "Ingen artikler ennå — opprett din første artikkel"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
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
    </motion.div>
  );
}
