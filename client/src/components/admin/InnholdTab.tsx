import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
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
  Zap,
  Plus,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubNav } from "@/components/admin/shared/SubNav";
import { ContentCalendar } from "@/components/ContentCalendar";
import { PagesTab } from "@/components/admin/PagesTab";
import { apiRequest, getStatusBadgeClass, getStatusLabel } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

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
  onNavigateToPipeline?: () => void;
  initialSubTab?: SubTabKey;
  hideSubNav?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

type SubTabKey = "artikler" | "kalender" | "sider";
type SortKey = "title" | "seo" | "views" | "revenue" | "date";
type SortDir = "asc" | "desc";

function getSubNavItems() {
  return [
    { key: "artikler", label: "Artikler", icon: <FileText size={14} /> },
    { key: "kalender", label: "Kalender", icon: <CalendarDays size={14} /> },
    { key: "sider", label: "Sider", icon: <FileCode size={14} /> },
  ];
}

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
  return `${Math.round(value).toLocaleString("nb-NO")} kr`;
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
  canEdit = true,
  canDelete = true,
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
  canEdit?: boolean;
  canDelete?: boolean;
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
          {canEdit && (
            <button onClick={() => { onEdit(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 transition-colors text-left" data-testid={`action-edit-${article.id}`}>
              <Edit size={14} className="text-stone-400" />
              Rediger artikkel
            </button>
          )}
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
          {canEdit && (
            <>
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
            </>
          )}
          {canEdit && article.status === "draft" && (
            <>
              <div className="border-t border-stone-100 my-1" />
              <button onClick={() => { onPublish(); setOpen(false); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-[#D4AF37] hover:bg-stone-50 transition-colors text-left" data-testid={`action-publish-${article.id}`}>
                <Send size={14} />
                Publiser artikkel
              </button>
            </>
          )}
          {canDelete && (
            <>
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
            </>
          )}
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
      toast({ title: "Artikkel gjenopprettet" });
    },
    onError: () => {
      toast({ title: "Feil", description: "Kunne ikke gjenopprette artikkelen. Prøv igjen.", variant: "destructive" });
    },
  });

  const permanentDeleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}/permanent`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["deleted-articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setConfirmPermanentDelete(null);
      toast({ title: "Artikkel permanent slettet" });
    },
    onError: () => {
      toast({ title: "Feil", description: "Kunne ikke slette artikkelen permanent. Prøv igjen.", variant: "destructive" });
    },
  });

  const deleteArticleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/articles/${id}`, { method: "DELETE" }),
    onError: () => {
      toast({ title: "Feil", description: "Kunne ikke slette artikkelen. Prøv igjen.", variant: "destructive" });
    },
    onSuccess: (_data, articleId) => {
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      queryClient.invalidateQueries({ queryKey: ["deleted-articles"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      const deletedArticle = articles?.find(a => a.id === articleId);
      toast({
        title: "Artikkel slettet",
        description: deletedArticle?.title ? `"${deletedArticle.title}" ble slettet.` : "Artikkelen ble slettet.",
        duration: 8000,
        action: (
          <ToastAction
            altText="Angre sletting"
            onClick={() => restoreArticleMutation.mutate(articleId)}
            className="inline-flex items-center gap-1 text-xs font-medium"
            data-testid="button-undo-delete"
          >
            <RotateCcw size={12} />
            Angre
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
      if (!res.ok) throw new Error("Kunne ikke generere forhåndsvisning");
      const data = await res.json();
      setAiPreview(data);
    } catch (err: any) {
      toast({ title: "Feil ved forhåndsvisning", description: err.message, variant: "destructive" });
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
        throw new Error("Generering feilet");
      }
    } catch (err: any) {
      toast({ title: "Feil ved generering", description: err.message, variant: "destructive" });
    } finally {
      setAiFullPreviewLoading(false);
    }
  };

  const handleAiNewArticle = async () => {
    setShowAiNewDialog(false);
    if (aiDraftArticleId) {
      toast({ title: "Utkast opprettet", description: `"${aiFullPreview?.title || aiPreview?.title}" er lagret som utkast.` });
    }
    onNewArticle();
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-full" data-testid="panel-innhold-tab">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-innhold-title">Publisert innhold</h2>
          <p className="text-sm text-stone-500 mt-1">Artikler, sider og kalender for publisert og planlagt innhold</p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              onClick={() => { setShowAiNewDialog(true); setAiPreview(null); setAiNewKeyword(""); }}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#D4AF37] hover:bg-[#C4A030] transition-colors"
              data-testid="button-new-article-ai"
            >
              <Sparkles size={13} />
              Ny artikkel med AI
            </button>
          )}
          <button
            onClick={onNavigateToPipeline}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#D4AF37] border border-[#D4AF37]/30 hover:border-[#D4AF37]/60 hover:bg-[#D4AF37]/5 transition-colors"
            data-testid="button-goto-produksjon"
          >
            <Zap size={13} />
            Gå til Produksjon
          </button>
        </div>
      </div>

      <AnimatePresence>
        {showAiNewDialog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            data-testid="dialog-ai-new-article"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white border border-stone-200 w-full max-w-xl shadow-xl"
            >
              <div className="flex items-center justify-between p-5 border-b border-stone-100">
                <div className="flex items-center gap-2">
                  <Sparkles size={18} className="text-[#D4AF37]" />
                  <h3 className="text-lg font-serif text-[#1C1C1C]">Ny artikkel med AI</h3>
                </div>
                <button
                  onClick={() => setShowAiNewDialog(false)}
                  className="text-stone-400 hover:text-stone-600"
                  data-testid="button-close-ai-dialog"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <label className="text-sm font-medium text-stone-700 block mb-1.5">Søkefrase / emne</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={aiNewKeyword}
                      onChange={(e) => setAiNewKeyword(e.target.value)}
                      placeholder="f.eks. 'betakaroten og hud'"
                      className="flex-1 px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                      onKeyDown={(e) => { if (e.key === "Enter") handleAiPreview(); }}
                      data-testid="input-ai-keyword"
                    />
                    <button
                      onClick={handleAiPreview}
                      disabled={aiPreviewLoading || !aiNewKeyword.trim()}
                      className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50 transition-colors"
                      data-testid="button-ai-preview"
                    >
                      {aiPreviewLoading ? <RefreshCw size={14} className="animate-spin" /> : <Eye size={14} />}
                      Forhåndsvis
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-sm font-medium text-stone-700 block mb-1.5">Spesielle instruksjoner (valgfritt)</label>
                  <input
                    type="text"
                    value={aiNewNotes}
                    onChange={(e) => setAiNewNotes(e.target.value)}
                    placeholder="f.eks. 'fokuser på eldre kvinner' eller 'inkluder studier'"
                    className="w-full px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                    data-testid="input-ai-notes"
                  />
                </div>

                {aiPreviewLoading && (
                  <div className="bg-stone-50 border border-stone-200 p-6 text-center" data-testid="panel-ai-preview-loading">
                    <RefreshCw size={20} className="animate-spin mx-auto text-[#D4AF37] mb-2" />
                    <p className="text-sm text-stone-600">Genererer artikkelskisse...</p>
                  </div>
                )}

                {aiPreview && !aiPreviewLoading && !aiFullPreview && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-stone-50 border border-stone-200 p-4 space-y-3"
                    data-testid="panel-ai-preview"
                  >
                    <div>
                      <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Foreslått tittel</p>
                      <p className="text-sm font-medium text-stone-900" data-testid="text-ai-preview-title">{aiPreview.title}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Ingress</p>
                      <p className="text-sm text-stone-700" data-testid="text-ai-preview-excerpt">{aiPreview.excerpt}</p>
                    </div>
                    {aiPreview.outline.length > 0 && (
                      <div>
                        <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Disposisjon</p>
                        <ul className="space-y-1" data-testid="list-ai-preview-outline">
                          {aiPreview.outline.map((section, i) => (
                            <li key={i} className="text-sm text-stone-600 flex items-center gap-1.5">
                              <span className="w-4 h-4 text-[10px] bg-stone-200 text-stone-600 flex items-center justify-center flex-shrink-0">{i + 1}</span>
                              {section}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </motion.div>
                )}

                {aiFullPreviewLoading && (
                  <div className="bg-stone-50 border border-stone-200 p-6 text-center" data-testid="panel-ai-full-preview-loading">
                    <RefreshCw size={20} className="animate-spin mx-auto text-[#D4AF37] mb-2" />
                    <p className="text-sm text-stone-600">Genererer fullstendig utkast...</p>
                    <p className="text-xs text-stone-400 mt-1">Dette kan ta 30–60 sekunder</p>
                  </div>
                )}

                {aiFullPreview && !aiFullPreviewLoading && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-green-50 border border-green-200 p-4 space-y-3"
                    data-testid="panel-ai-full-preview"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Sparkles size={14} className="text-green-600" />
                      <p className="text-[10px] font-semibold text-green-700 uppercase tracking-wide">Generert utkast</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Tittel</p>
                      <p className="text-sm font-medium text-stone-900" data-testid="text-ai-full-title">{aiFullPreview.title}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Ingress</p>
                      <p className="text-sm text-stone-700 line-clamp-3" data-testid="text-ai-full-excerpt">{aiFullPreview.excerpt}</p>
                    </div>
                    {aiFullPreview.seoScore > 0 && (
                      <div className="flex items-center gap-2 pt-1 border-t border-green-100">
                        <div className={`w-2 h-2 rounded-full ${aiFullPreview.seoScore >= 70 ? "bg-green-500" : aiFullPreview.seoScore >= 40 ? "bg-amber-500" : "bg-red-500"}`} />
                        <span className="text-xs text-stone-600">
                          SEO-score: <span className="font-medium" data-testid="text-ai-seo-score">{aiFullPreview.seoScore}</span>/100
                        </span>
                      </div>
                    )}
                    <p className="text-xs text-green-600">Utkastet er lagret og klart for redigering i ArticleStudio.</p>
                  </motion.div>
                )}
              </div>
              <div className="flex gap-2 p-5 border-t border-stone-100">
                {aiFullPreview ? (
                  <>
                    <button
                      onClick={handleAiNewArticle}
                      className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors"
                      data-testid="button-ai-open-studio"
                    >
                      <Edit size={14} />
                      Rediger i ArticleStudio
                    </button>
                    <button
                      onClick={() => { setAiFullPreview(null); setAiDraftArticleId(null); }}
                      className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                      data-testid="button-ai-back-to-outline"
                    >
                      Tilbake
                    </button>
                  </>
                ) : aiPreview ? (
                  <>
                    <button
                      onClick={handleAiGenerateFullPreview}
                      disabled={aiFullPreviewLoading}
                      className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors disabled:opacity-60"
                      data-testid="button-ai-generate-full"
                    >
                      {aiFullPreviewLoading ? (
                        <>
                          <RefreshCw size={14} className="animate-spin" />
                          Genererer fullt utkast...
                        </>
                      ) : (
                        <>
                          <Sparkles size={14} />
                          Generer fullt utkast
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => { setAiPreview(null); setAiNewKeyword(""); setAiNewNotes(""); }}
                      disabled={aiFullPreviewLoading}
                      className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors disabled:opacity-50"
                      data-testid="button-ai-new-preview"
                    >
                      Ny forhåndsvisning
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setShowAiNewDialog(false)}
                    className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                    data-testid="button-ai-cancel"
                  >
                    Avbryt
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {!hideSubNav && (
        <SubNav
          items={getSubNavItems()}
          activeKey={activeSubTab}
          onSelect={(key) => setActiveSubTab(key as SubTabKey)}
          className="mb-6"
        />
      )}

      {activeSubTab === "artikler" && (
        <div data-testid="panel-artikler-subtab">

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
                <option value="published">Publisert</option>
                <option value="scheduled">Planlagt</option>
                <option value="deleted">Slettet</option>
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

          {selectedArticleIds.size > 0 && (canEdit || canDelete) && (
            <div className="bg-stone-100 border border-stone-200 px-4 py-3 flex items-center gap-4 mb-4">
              <span className="text-sm text-stone-600 font-medium">
                {selectedArticleIds.size} valgt
              </span>
              <div className="flex gap-2 flex-1">
                {canEdit && (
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
                )}
                {canEdit && (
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
                )}
                {canEdit && (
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
                )}
                {canDelete && (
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
                )}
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
                          onScore={() => scoreArticleMutation.mutate(article.id)}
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
                        {filterStatus === "deleted" ? (
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-xs h-7 px-2 text-green-700 border-green-300 hover:bg-green-50"
                              onClick={() => restoreArticleMutation.mutate(article.id)}
                              disabled={restoreArticleMutation.isPending}
                              data-testid={`button-restore-article-${article.id}`}
                            >
                              <RotateCcw size={12} className="mr-1" />
                              Gjenopprett
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-xs h-7 px-2 text-red-600 border-red-300 hover:bg-red-50"
                              onClick={() => setConfirmPermanentDelete({ id: article.id, title: article.title })}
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
                            onPublish={() => publishArticleMutation.mutate(article.id)}
                            onGenerateCta={() => generateCtaMutation.mutate(article.id)}
                            onGenerateImages={() => singleImageMutation.mutate(article.id)}
                            onScoreArticle={() => scoreArticleMutation.mutate(article.id)}
                            onDelete={() => deleteArticleMutation.mutate(article.id)}
                            isCtaPending={generateCtaMutation.isPending}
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
                        ? <span className="text-stone-400" data-testid="text-no-deleted-articles">Ingen slettede artikler</span>
                        : searchQuery || filterStatus !== "alle" || filterCategory !== "alle" || filterSeo !== "alle" || filterImage !== "alle"
                        ? <span className="text-stone-400">Ingen artikler matcher filtrene</span>
                        : (
                          <div className="space-y-2">
                            <p className="text-stone-400">Ingen publiserte artikler ennå</p>
                            <button
                              onClick={onNavigateToPipeline}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D4AF37] hover:text-[#b8942e] transition-colors"
                              data-testid="button-empty-goto-produksjon"
                            >
                              <Zap size={12} />
                              Gå til Produksjon for å lage innhold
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
                <AlertTriangle size={20} className="text-red-500" />
                Slett permanent
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <p className="text-sm text-stone-600" data-testid="text-permanent-delete-message">
                Er du sikker på at du vil slette "{confirmPermanentDelete.title}" permanent? Denne handlingen kan ikke angres.
              </p>
              <div className="flex gap-2 justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmPermanentDelete(null)}
                  data-testid="button-permanent-delete-cancel"
                >
                  Avbryt
                </Button>
                <Button
                  size="sm"
                  className="bg-red-600 hover:bg-red-700 text-white"
                  disabled={permanentDeleteArticleMutation.isPending}
                  onClick={() => permanentDeleteArticleMutation.mutate(confirmPermanentDelete.id)}
                  data-testid="button-permanent-delete-confirm"
                >
                  <Trash2 size={12} className="mr-1" />
                  Slett permanent
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </motion.div>
  );
}
