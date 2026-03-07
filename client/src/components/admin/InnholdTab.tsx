import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  FileText,
  CalendarDays,
  FileCode,
  Sparkles,
  CheckCircle,
  Clock,
  Trash2,
  Edit,
  Eye,
  ImageIcon,
  PenLine,
  AlertTriangle,
  ArrowUpDown,
  Filter,
  Search,
  ChevronDown,
  ShoppingCart,
  MoreHorizontal,
  Send,
  ExternalLink,
  Wand2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentCalendar } from "@/components/ContentCalendar";
import { PagesTab } from "@/components/admin/PagesTab";
import { apiRequest, getStatusBadgeClass, getStatusLabel } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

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
  planItemId?: string | null;
  contentCostTokens?: number | null;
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

function getSeoLabel(score: number): string {
  if (score >= 80) return "Utmerket";
  if (score >= 60) return "Bra";
  if (score >= 40) return "Middels";
  return "Svak";
}

function SeoScoreBar({ score, onScore, isScoring }: { score: number | null | undefined; onScore?: () => void; isScoring?: boolean }) {
  if (score === null || score === undefined) {
    return (
      <div className="flex flex-col gap-1" data-testid="seo-score-bar">
        <span className="text-[10px] text-stone-400 italic">Ikke scoret</span>
        {onScore && (
          <button
            onClick={onScore}
            disabled={isScoring}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors disabled:opacity-50"
            data-testid="button-score-article"
          >
            {isScoring ? (
              <span className="inline-block w-2.5 h-2.5 border border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin rounded-full" />
            ) : (
              <Wand2 size={10} />
            )}
            {isScoring ? "Scorer..." : "Score nå"}
          </button>
        )}
      </div>
    );
  }
  const s = score;
  const color = s >= 70 ? "bg-[#D4AF37]" : s >= 40 ? "bg-stone-500" : "bg-stone-800";
  const label = getSeoLabel(s);
  return (
    <div className="flex flex-col gap-0.5" data-testid="seo-score-bar">
      <div className="flex items-center gap-2">
        <div className="w-16 h-1.5 bg-stone-200 overflow-hidden">
          <div className={`h-full ${color} transition-all`} style={{ width: `${Math.min(s, 100)}%` }} />
        </div>
        <span className={`text-xs font-medium ${s >= 70 ? 'text-[#D4AF37]' : s >= 40 ? 'text-stone-600' : 'text-stone-800'}`}>{s}</span>
      </div>
      <span className={`text-[10px] ${s >= 70 ? 'text-[#D4AF37]/70' : s >= 40 ? 'text-stone-500' : 'text-stone-600'}`}>{label}</span>
    </div>
  );
}

function getArticleOrigin(article: Article): { label: string; icon: typeof Sparkles } {
  if (article.planItemId || (article.contentCostTokens && article.contentCostTokens > 0)) return { label: "AI", icon: Sparkles };
  return { label: "Manuell", icon: PenLine };
}

function ImageThumbnail({ url, status }: { url?: string | null; status?: string | null }) {
  const statusColor = status === "complete" ? "bg-[#D4AF37]" : status === "partial" ? "bg-stone-500" : status === "failed" ? "bg-stone-800" : "bg-stone-300";
  return (
    <div className="relative w-12 h-12 flex-shrink-0 bg-stone-100 border border-stone-200 overflow-hidden" data-testid="article-thumbnail">
      {url ? (
        <img src={url} alt="" className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <ImageIcon size={16} className="text-stone-400" />
        </div>
      )}
      <div className={`absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full ${statusColor} border border-white`} />
    </div>
  );
}

type WarningType = "image" | "meta" | "keywords" | "seo";

interface ArticleWarning {
  type: WarningType;
  label: string;
}

function getArticleWarnings(article: Article): ArticleWarning[] {
  if (article.status === "draft") return [];
  const warnings: ArticleWarning[] = [];
  if (!article.featuredImageUrl) warnings.push({ type: "image", label: "Mangler bilde" });
  if (!article.metaDescription || (article.metaDescription && article.metaDescription.length < 80)) warnings.push({ type: "meta", label: "Mangler metabeskrivelse" });
  if (!article.keywords || article.keywords.split(",").filter(k => k.trim()).length < 2) warnings.push({ type: "keywords", label: "Mangler søkeord" });
  if ((article.seoScore ?? 0) < 40 && article.seoScore !== null) warnings.push({ type: "seo", label: "Lav SEO" });
  return warnings;
}

function formatCurrency(value: number): string {
  if (value === 0) return "—";
  return `${Math.round(value / 100).toLocaleString("nb-NO")} kr`;
}

function ActionMenu({
  article,
  onEdit,
  onReview,
  onPublish,
  onGenerateCta,
  onGenerateImages,
  onScoreArticle,
  onDelete,
  isCtaPending,
  isScoring,
}: {
  article: Article;
  onEdit: () => void;
  onReview: () => void;
  onPublish: () => void;
  onGenerateCta: () => void;
  onGenerateImages: () => void;
  onScoreArticle: () => void;
  onDelete: () => void;
  isCtaPending: boolean;
  isScoring?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        className="p-1.5 text-stone-500 hover:text-[#D4AF37] hover:bg-stone-100 transition-colors"
        data-testid={`button-actions-${article.id}`}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-48 bg-white border border-stone-200 z-50 py-1" data-testid={`menu-actions-${article.id}`}>
          <button onClick={() => { onEdit(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-edit-${article.id}`}>
            <Edit size={14} className="text-stone-400" />
            Rediger artikkel
          </button>
          <button onClick={() => { onReview(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-review-${article.id}`}>
            <CheckCircle size={14} className="text-stone-400" />
            SEO-gjennomgang
          </button>
          <button
            onClick={() => { onScoreArticle(); setOpen(false); }}
            disabled={isScoring}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left disabled:opacity-50"
            data-testid={`action-score-${article.id}`}
          >
            <Wand2 size={14} className="text-stone-400" />
            {article.seoScore != null ? "Oppdater SEO-score" : "Beregn SEO-score"}
          </button>
          <a href={`/${article.slug}`} target="_blank" className="flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors" data-testid={`action-view-${article.id}`}>
            <ExternalLink size={14} className="text-stone-400" />
            Se på nettside
          </a>
          <div className="border-t border-stone-100 my-1" />
          <button onClick={() => { onGenerateImages(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-images-${article.id}`}>
            <ImageIcon size={14} className="text-stone-400" />
            {article.featuredImageUrl ? "Regenerer bilder" : "Generer bilder"}
          </button>
          <button
            onClick={() => { onGenerateCta(); setOpen(false); }}
            disabled={isCtaPending}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left disabled:opacity-50"
            data-testid={`action-cta-${article.id}`}
          >
            <Wand2 size={14} className="text-stone-400" />
            {article.ctaHeadline ? "Regenerer CTA" : "Generer CTA"}
          </button>
          {article.status === "draft" && (
            <>
              <div className="border-t border-stone-100 my-1" />
              <button onClick={() => { onPublish(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[#D4AF37] hover:bg-stone-50 transition-colors text-left" data-testid={`action-publish-${article.id}`}>
                <Send size={14} />
                Publiser artikkel
              </button>
            </>
          )}
          <div className="border-t border-stone-100 my-1" />
          <button
            onClick={() => {
              if (confirm("Er du sikker på at du vil slette denne artikkelen?")) {
                onDelete();
                setOpen(false);
              }
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors text-left"
            data-testid={`action-delete-${article.id}`}
          >
            <Trash2 size={14} />
            Slett artikkel
          </button>
        </div>
      )}
    </div>
  );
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
  const { toast } = useToast();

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
  }, [articles, searchQuery, filterStatus, filterCategory, filterSeo, filterImage, sortKey, sortDir, articleStats]);

  const summaryStats = useMemo(() => {
    if (!articles) return { missingImages: 0, lowSeo: 0, totalRevenue: 0, missingImageIds: [] as string[], lowSeoIds: [] as string[] };
    const nonDrafts = articles.filter(a => a.status !== "draft");
    const missingImageArticles = nonDrafts.filter(a => !a.featuredImageUrl);
    const lowSeoArticles = nonDrafts.filter(a => a.seoScore === null || a.seoScore === undefined || a.seoScore < 40);
    return {
      missingImages: missingImageArticles.length,
      lowSeo: lowSeoArticles.length,
      totalRevenue: Object.values(articleStats || {}).reduce((s, v) => s + v.revenue, 0),
      missingImageIds: missingImageArticles.map(a => a.id),
      lowSeoIds: lowSeoArticles.map(a => a.id),
    };
  }, [articles, articleStats]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("desc"); }
  };

  const activeFilterCount = [filterStatus, filterCategory, filterSeo, filterImage].filter(f => f !== "alle").length;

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
      toast({ title: "Bilder generert", description: "Bildene ble generert for valgte artikler." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved bildegenerering", description: err.message, variant: "destructive" });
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
      toast({ title: "Artikkel scoret", description: "SEO-score er oppdatert." });
    },
    onError: (err: Error) => {
      setScoringArticleId(null);
      toast({ title: "Feil ved scoring", description: err.message, variant: "destructive" });
    },
  });

  const scoreAllMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ scored: number; total: number }>("/api/content-analytics/score-all", { method: "POST" }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: "SEO-scoring fullført", description: `${data.scored} av ${data.total} artikler ble scoret.` });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved SEO-scoring", description: err.message, variant: "destructive" });
    },
  });

  const singleImageMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/articles/${id}/generate-images?force=true`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: "Bilder generert", description: "Bildene ble generert for artikkelen." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved bildegenerering", description: err.message, variant: "destructive" });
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
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-full" data-testid="panel-innhold-tab">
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
            <div className="bg-stone-100 border border-stone-200 mb-4" data-testid="panel-improvement-summary">
              {summaryStats.missingImages > 0 && (
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 last:border-0">
                  <div className="flex items-center gap-3">
                    <ImageIcon size={15} className="text-stone-500" />
                    <span className="text-sm text-stone-700" data-testid="text-missing-images-count">
                      <span className="font-medium">{summaryStats.missingImages}</span> artikkel{summaryStats.missingImages > 1 ? "er" : ""} mangler bilde
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      toast({ title: "Bildegenerering startet", description: `Genererer bilder for ${summaryStats.missingImages} artikler. Dette kan ta noen minutter.` });
                      bulkImageMutation.mutate({ ids: summaryStats.missingImageIds });
                    }}
                    disabled={bulkImageMutation.isPending}
                    className="text-xs font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors disabled:opacity-50 flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37]/30 hover:border-[#D4AF37]/60 bg-white"
                    data-testid="button-fix-missing-images"
                  >
                    {bulkImageMutation.isPending ? (
                      <>
                        <span className="inline-block w-3 h-3 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin rounded-full" />
                        Genererer...
                      </>
                    ) : (
                      <>
                        <ImageIcon size={12} />
                        Generer alle bilder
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
                      <span className="font-medium">{summaryStats.lowSeo}</span> publiserte artikkel{summaryStats.lowSeo > 1 ? "er" : ""} mangler eller har lav SEO-score
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        toast({ title: "SEO-scoring startet", description: "Scorer alle publiserte artikler. Dette kan ta litt tid." });
                        scoreAllMutation.mutate();
                      }}
                      disabled={scoreAllMutation.isPending}
                      className="text-xs font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors disabled:opacity-50 flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37]/30 hover:border-[#D4AF37]/60 bg-white"
                      data-testid="button-score-all"
                    >
                      {scoreAllMutation.isPending ? (
                        <>
                          <span className="inline-block w-3 h-3 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] animate-spin rounded-full" />
                          Scorer...
                        </>
                      ) : (
                        <>
                          <Wand2 size={12} />
                          Score alle artikler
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
                      Vis artikler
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
              {activeFilterCount > 0 && (
                <button
                  onClick={() => { setFilterStatus("alle"); setFilterCategory("alle"); setFilterSeo("alle"); setFilterImage("alle"); }}
                  className="text-xs text-stone-500 hover:text-stone-700 flex items-center gap-1 transition-colors"
                  data-testid="button-clear-filters"
                >
                  <X size={12} />
                  Nullstill
                </button>
              )}
            </div>
          )}

          {selectedArticleIds.size > 0 && (
            <div className="bg-stone-100 border border-stone-200 px-4 py-3 flex items-center gap-4 mb-4">
              <span className="text-sm text-stone-600 font-medium">
                {selectedArticleIds.size} valgt
              </span>
              <div className="flex gap-2 flex-1">
                <Button
                  size="sm"
                  onClick={() => bulkPublishMutation.mutate(Array.from(selectedArticleIds))}
                  disabled={bulkPublishMutation.isPending}
                  className="flex items-center gap-1.5 bg-[#D4AF37] hover:bg-[#b8942e] text-white font-medium text-xs"
                  data-testid="button-bulk-publish"
                >
                  <Send className="h-3.5 w-3.5" />
                  Publiser
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => bulkArchiveMutation.mutate(Array.from(selectedArticleIds))}
                  disabled={bulkArchiveMutation.isPending}
                  className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-50 font-medium text-xs"
                  data-testid="button-bulk-archive"
                >
                  <Clock className="h-3.5 w-3.5" />
                  Arkiver
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1.5 border-stone-300 text-stone-700 hover:bg-stone-50 font-medium text-xs"
                  onClick={() => bulkImageMutation.mutate({ ids: Array.from(selectedArticleIds) })}
                  disabled={bulkImageMutation.isPending}
                  data-testid="button-bulk-generate-images"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  {bulkImageMutation.isPending ? "Genererer..." : "Generer bilder"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex items-center gap-1.5 border-red-300 text-red-600 hover:text-red-700 hover:bg-red-50 font-medium text-xs"
                  onClick={() => {
                    if (confirm(`Er du sikker på at du vil slette ${selectedArticleIds.size} artikkel(er)?`)) {
                      bulkDeleteMutation.mutate(Array.from(selectedArticleIds));
                    }
                  }}
                  disabled={bulkDeleteMutation.isPending}
                  data-testid="button-bulk-delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Slett
                </Button>
              </div>
              <button
                className="text-xs text-stone-500 hover:text-stone-700 transition-colors"
                onClick={() => setSelectedArticleIds(new Set())}
              >
                Avbryt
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
                  <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide" style={{ minWidth: 280 }}>Artikkel</th>
                  <th
                    className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                    onClick={() => toggleSort("seo")}
                    data-testid="header-seo"
                  >
                    <span className="flex items-center gap-1">SEO <ArrowUpDown size={10} /></span>
                  </th>
                  <th className="text-left px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide whitespace-nowrap">Status</th>
                  <th
                    className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                    onClick={() => toggleSort("views")}
                    data-testid="header-views"
                  >
                    <span className="flex items-center justify-end gap-1">Visninger <ArrowUpDown size={10} /></span>
                  </th>
                  <th
                    className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                    onClick={() => toggleSort("revenue")}
                    data-testid="header-revenue"
                  >
                    <span className="flex items-center justify-end gap-1">Inntekt <ArrowUpDown size={10} /></span>
                  </th>
                  <th
                    className="text-right px-3 py-3 text-xs font-medium text-stone-500 uppercase tracking-wide cursor-pointer hover:text-stone-700 select-none whitespace-nowrap"
                    onClick={() => toggleSort("date")}
                    data-testid="header-date"
                  >
                    <span className="flex items-center justify-end gap-1">Dato <ArrowUpDown size={10} /></span>
                  </th>
                  <th className="w-12 px-3 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filteredAndSorted.map(article => {
                  const stats = articleStats?.[article.id];
                  const warnings = getArticleWarnings(article);
                  const catName = article.categoryId ? categoryMap[article.categoryId] : null;
                  const isDraft = article.status === "draft";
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
                                      singleImageMutation.mutate(article.id);
                                    } else {
                                      onEditArticle(article);
                                    }
                                  }}
                                  className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-500 border border-stone-200 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors cursor-pointer"
                                  title={w.type === "image" ? "Klikk for å generere bilde" : "Klikk for å redigere"}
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
                          onScore={!isDraft ? () => scoreArticleMutation.mutate(article.id) : undefined}
                          isScoring={scoringArticleId === article.id}
                        />
                      </td>
                      <td className="px-3 py-3 align-top">
                        {isDraft ? (
                          <div className="flex flex-col gap-1.5">
                            <span className={`inline-block px-2 py-0.5 text-xs font-medium whitespace-nowrap ${getStatusBadgeClass(article.status)}`} data-testid={`badge-status-${article.id}`}>
                              {getStatusLabel(article.status)}
                            </span>
                            <div className="flex gap-1">
                              <button
                                onClick={() => onEditArticle(article)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-stone-600 bg-stone-100 border border-stone-200 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors"
                                data-testid={`button-draft-edit-${article.id}`}
                              >
                                <Edit size={10} />
                                Rediger
                              </button>
                              {article.planItemId ? (
                                <button
                                  onClick={() => onReviewArticle(article.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-[#D4AF37] bg-[#D4AF37]/5 border border-[#D4AF37]/20 hover:border-[#D4AF37]/50 transition-colors"
                                  data-testid={`button-draft-review-${article.id}`}
                                >
                                  <CheckCircle size={10} />
                                  Gjennomgå
                                </button>
                              ) : (
                                <button
                                  onClick={onNavigateToPipeline}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-[#D4AF37] bg-[#D4AF37]/5 border border-[#D4AF37]/20 hover:border-[#D4AF37]/50 transition-colors"
                                  data-testid={`button-draft-pipeline-${article.id}`}
                                >
                                  <Sparkles size={10} />
                                  AI-forbedre
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className={`px-2 py-0.5 text-xs font-medium whitespace-nowrap ${getStatusBadgeClass(article.status)}`} data-testid={`badge-status-${article.id}`}>
                            {getStatusLabel(article.status)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-sm text-stone-600 text-right align-top" data-testid={`text-views-${article.id}`}>
                        {isDraft ? <span className="text-xs text-stone-400">—</span> : article.views.toLocaleString("nb-NO")}
                      </td>
                      <td className="px-3 py-3 text-right align-top">
                        {isDraft ? (
                          <span className="text-xs text-stone-400" data-testid={`text-revenue-${article.id}`}>—</span>
                        ) : stats && stats.revenue > 0 ? (
                          <div data-testid={`text-revenue-${article.id}`}>
                            <span className="text-sm font-medium text-[#D4AF37]">{formatCurrency(stats.revenue)}</span>
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              <ShoppingCart size={10} className="text-stone-400" />
                              <span className="text-[10px] text-stone-500">{stats.conversions} salg</span>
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
                        <ActionMenu
                          article={article}
                          onEdit={() => onEditArticle(article)}
                          onReview={() => onReviewArticle(article.id)}
                          onPublish={() => publishArticleMutation.mutate(article.id)}
                          onGenerateCta={() => generateCtaMutation.mutate(article.id)}
                          onGenerateImages={() => singleImageMutation.mutate(article.id)}
                          onScoreArticle={() => scoreArticleMutation.mutate(article.id)}
                          onDelete={() => deleteArticleMutation.mutate(article.id)}
                          isCtaPending={generateCtaMutation.isPending}
                          isScoring={scoringArticleId === article.id}
                        />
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
