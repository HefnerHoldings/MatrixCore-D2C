import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatDateShort } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Check,
  Trash2,
  Edit,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronUp,
  Calendar,
  Sparkles,
  X,
  FileText,
  Clock,
  Zap,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  BarChart3,
  ImageIcon,
  TrendingUp,
  Eye,
} from "lucide-react";

interface ActionItemsData {
  pendingReviewArticles: { id: string; title: string; slug: string; createdAt: string; updatedAt: string; categoryId: string; }[];
  fraudHeldOrders: { id: string; firstName: string; lastName: string; email: string; phone: string; fraudScore: number; orderValue: number; createdAt: string; }[];
}

interface KeywordSuggestion {
  id: string;
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  relevanceScore: number | null;
  searchIntent: string | null;
  estimatedTraffic: number | null;
  isLongTail: boolean;
  approved: boolean;
  categoryId: string | null;
  source: string;
}

interface ContentPlan {
  id: string;
  month: number;
  year: number;
  status: string;
  totalArticles: number;
  approvedBy: string | null;
  approvedAt: string | null;
  notes: string | null;
  createdAt: string;
}

interface GeneratingItemState {
  stage: string | null;
}

interface ContentPlanItem {
  id: string;
  planId: string;
  searchPhrase: string;
  categoryId: string | null;
  publishDate: string;
  dayOfWeek: string | null;
  status: string;
  articleId: string | null;
  estimatedVolume: number | null;
  estimatedTraffic: number | null;
  competition: string | null;
  relevanceScore: number | null;
  estimatedValue: number | null;
  notes: string | null;
  lastError: string | null;
  generationStage: string | null;
  contentBrief: string | null;
  llmFocus: string | null;
  plannedInternalLinks: string | null;
  similarityWarning: string | null;
  searchIntent: string | null;
}

interface ProductionStats {
  generatedToday: number;
  generatedThisWeek: number;
  failedItems: { id: string; searchPhrase: string; publishDate: string; lastError: string | null; generationStage: string | null; status: string }[];
  generatingCount: number;
  generatingItems: { id: string; searchPhrase: string; generationStage: string | null }[];
  approvedCount: number;
  plannedCount: number;
  generatedCount: number;
  totalItems: number;
  imageStats: { ok: number; failed: number; rate: number; total: number; pexels?: number; ai?: number };
  seoStats: { avg: number; good: number; mid: number; low: number; total: number };
  nextScheduledRun: string;
  schedulerIntervalMinutes: number;
  weeklyProgress?: number;
  weeklyTarget?: number;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

const dayNames: Record<string, string> = {
  monday: "Mandag",
  tuesday: "Tirsdag",
  wednesday: "Onsdag",
  thursday: "Torsdag",
  friday: "Fredag",
  saturday: "Lørdag",
  sunday: "Søndag",
};

const monthNames = [
  "Januar", "Februar", "Mars", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Desember",
];

const intentLabels: Record<string, string> = {
  informational: "Informasjon",
  transactional: "Transaksjon",
  navigational: "Navigasjon",
  commercial: "Kommersiell",
};

function getDifficultyColor(d: number | null) {
  if (d == null) return "bg-stone-200";
  if (d < 30) return "bg-green-500";
  if (d <= 60) return "bg-yellow-500";
  return "bg-red-500";
}

function getRelevanceBg(r: number | null) {
  if (r == null) return "bg-stone-100 text-stone-600";
  if (r >= 8) return "bg-amber-100 text-amber-800";
  if (r >= 5) return "bg-stone-100 text-stone-700";
  return "bg-stone-50 text-stone-500";
}

function getPlanItemStatusBadge(status: string) {
  switch (status) {
    case "approved":
      return "bg-green-100 text-green-700";
    case "generating":
      return "bg-amber-100 text-amber-700 animate-pulse";
    case "generated":
      return "bg-blue-100 text-blue-700";
    case "published":
      return "bg-green-100 text-green-700";
    case "failed":
      return "bg-red-100 text-red-700";
    case "planned":
    default:
      return "bg-stone-100 text-stone-600";
  }
}

function getPlanItemStatusLabel(status: string) {
  switch (status) {
    case "planned": return "Planlagt";
    case "approved": return "Godkjent";
    case "generating": return "Genererer...";
    case "generated": return "Generert";
    case "published": return "Publisert";
    case "failed": return "Feilet";
    default: return status;
  }
}

function getPlanStatusBadge(status: string) {
  switch (status) {
    case "approved":
      return "bg-green-100 text-green-700";
    case "active":
      return "bg-stone-100 text-stone-700";
    case "completed":
      return "bg-green-100 text-green-700";
    default:
      return "bg-stone-100 text-stone-600";
  }
}

export function ContentPlanTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const [subTab, setSubTab] = useState<"keywords" | "plans" | "helse">("keywords");

  return (
    <div data-testid="panel-content-plan-tab">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">Planer & Søkeord</h2>
          <p className="text-sm text-stone-500 mt-1">Administrer søkeord og publiseringsplaner for innholdsproduksjon</p>
        </div>
      </div>

      <div className="flex items-center gap-3 p-3 mb-6 bg-stone-50 border border-stone-200 text-sm" data-testid="panel-plan-crosslinks">
        <span className="text-stone-500">Relatert:</span>
        <button
          onClick={() => onNavigate?.("content-settings")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-settings"
        >
          <FileText size={14} />
          Innstillinger
        </button>
        <button
          onClick={() => onNavigate?.("pipeline")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-pipeline"
        >
          <Sparkles size={14} />
          Innholdsproduksjon
        </button>
        <button
          onClick={() => onNavigate?.("content-analytics")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-analytics"
        >
          <Search size={14} />
          Innholdsanalyse
        </button>
      </div>

      <div className="flex gap-2 mb-6">
        <button
          onClick={() => setSubTab("keywords")}
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            subTab === "keywords"
              ? "bg-[#D4AF37] text-[#1C1C1C]"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
          data-testid="button-subtab-keywords"
        >
          Søkeord
        </button>
        <button
          onClick={() => setSubTab("plans")}
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            subTab === "plans"
              ? "bg-[#D4AF37] text-[#1C1C1C]"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
          data-testid="button-subtab-plans"
        >
          Publiseringsplaner
        </button>
        <button
          onClick={() => setSubTab("helse")}
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
            subTab === "helse"
              ? "bg-[#D4AF37] text-[#1C1C1C]"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
          data-testid="button-subtab-helse"
        >
          <BarChart3 size={14} />
          Pipeline-helse
        </button>
      </div>

      {subTab === "keywords" && <KeywordsSubTab />}
      {subTab === "plans" && <PlansSubTab />}
      {subTab === "helse" && <ProductionHealthDashboard />}
    </div>
  );
}

function ProductionHealthDashboard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: stats, isLoading, refetch } = useQuery<ProductionStats>({
    queryKey: ["admin-production-stats"],
    queryFn: () => apiRequest<ProductionStats>("/api/admin/production-stats"),
    refetchInterval: 30000,
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-plan-items/${id}/retry`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-production-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      toast({ title: "Generering startet på nytt" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved ny generering", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="text-center py-12 text-stone-500">
        <RefreshCw size={20} className="animate-spin mx-auto mb-2" />
        Laster produksjonsstatistikk...
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="space-y-6" data-testid="panel-production-health">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-serif text-[#1C1C1C]">Pipeline-helse</h3>
        <button
          onClick={() => refetch()}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-600 border border-stone-300 hover:border-stone-400 bg-white transition-colors"
          data-testid="button-refresh-stats"
        >
          <RefreshCw size={12} />
          Oppdater
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="panel-stats-grid">
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-generated-today">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles size={16} className="text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">I dag</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{stats.generatedToday}</p>
          <p className="text-xs text-stone-500 mt-0.5">artikler generert</p>
        </div>
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-generated-week">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp size={16} className="text-blue-500" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">Denne uka</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">
            {stats.weeklyProgress ?? stats.generatedThisWeek}
            {stats.weeklyTarget ? <span className="text-base font-normal text-stone-400"> / {stats.weeklyTarget}</span> : null}
          </p>
          <p className="text-xs text-stone-500 mt-0.5">
            {stats.weeklyTarget ? `av ukemål ${stats.weeklyTarget}` : "artikler generert"}
          </p>
          {stats.weeklyTarget && (stats.weeklyProgress ?? stats.generatedThisWeek) >= stats.weeklyTarget && (
            <span className="inline-block mt-1 text-[10px] font-medium text-green-600 bg-green-50 px-1.5 py-0.5">Mål nådd</span>
          )}
        </div>
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-image-rate">
          <div className="flex items-center gap-2 mb-2">
            <ImageIcon size={16} className="text-purple-500" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">Bilder OK</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{stats.imageStats.rate}%</p>
          <p className="text-xs text-stone-500 mt-0.5">{stats.imageStats.ok} av {stats.imageStats.total} publiserte</p>
        </div>
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-seo-avg">
          <div className="flex items-center gap-2 mb-2">
            <BarChart3 size={16} className="text-green-500" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">Snitt SEO</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{stats.seoStats.avg}</p>
          <p className="text-xs text-stone-500 mt-0.5">{stats.seoStats.total} scorede artikler</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 p-5" data-testid="panel-pipeline-status">
          <h4 className="text-sm font-semibold text-stone-800 mb-4 flex items-center gap-2">
            <Zap size={14} className="text-[#D4AF37]" />
            Pipeline-status
          </h4>
          <div className="space-y-2.5">
            {[
              { label: "Planlagt", count: stats.plannedCount, color: "bg-stone-300" },
              { label: "Godkjent", count: stats.approvedCount, color: "bg-green-400" },
              { label: "Generert", count: stats.generatedCount, color: "bg-blue-400" },
              { label: "Feilet", count: stats.failedItems.length, color: "bg-red-400" },
              { label: "Genererer nå", count: stats.generatingCount, color: "bg-amber-400" },
            ].map(({ label, count, color }) => (
              <div key={label} className="flex items-center gap-3">
                <span className="text-xs text-stone-600 w-24 flex-shrink-0">{label}</span>
                <div className="flex-1 bg-stone-100 h-2 overflow-hidden">
                  <div
                    className={`h-full ${color} transition-all`}
                    style={{ width: stats.totalItems > 0 ? `${Math.min((count / stats.totalItems) * 100, 100)}%` : "0%" }}
                  />
                </div>
                <span className="text-xs font-medium text-stone-700 w-8 text-right">{count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-stone-200 p-5" data-testid="panel-seo-distribution">
          <h4 className="text-sm font-semibold text-stone-800 mb-4 flex items-center gap-2">
            <BarChart3 size={14} className="text-green-500" />
            SEO-score fordeling
          </h4>
          <div className="space-y-2.5">
            {[
              { label: "God (70+)", count: stats.seoStats.good, color: "bg-[#D4AF37]" },
              { label: "Middels (40–69)", count: stats.seoStats.mid, color: "bg-stone-400" },
              { label: "Lav (<40)", count: stats.seoStats.low, color: "bg-stone-700" },
            ].map(({ label, count, color }) => (
              <div key={label} className="flex items-center gap-3">
                <span className="text-xs text-stone-600 w-28 flex-shrink-0">{label}</span>
                <div className="flex-1 bg-stone-100 h-2 overflow-hidden">
                  <div
                    className={`h-full ${color} transition-all`}
                    style={{ width: stats.seoStats.total > 0 ? `${Math.min((count / stats.seoStats.total) * 100, 100)}%` : "0%" }}
                  />
                </div>
                <span className="text-xs font-medium text-stone-700 w-8 text-right">{count}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-4 border-t border-stone-100 space-y-2">
            <div className="flex items-center gap-2">
              <div className={`w-3 h-3 rounded-full ${stats.imageStats.rate >= 80 ? "bg-green-400" : stats.imageStats.rate >= 50 ? "bg-amber-400" : "bg-red-400"}`} />
              <span className="text-xs text-stone-600">
                Bildedekning: {stats.imageStats.rate}%
                {stats.imageStats.failed > 0 && (
                  <span className="text-red-600 ml-1">({stats.imageStats.failed} feilet)</span>
                )}
              </span>
            </div>
            {(stats.imageStats.pexels !== undefined || stats.imageStats.ai !== undefined) && (
              <div className="text-xs text-stone-500 flex items-center gap-3" data-testid="panel-image-source-split">
                <span>Bildekilde:</span>
                {stats.imageStats.pexels !== undefined && (
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-blue-400 inline-block" />
                    Pexels: {stats.imageStats.pexels}
                  </span>
                )}
                {stats.imageStats.ai !== undefined && stats.imageStats.ai > 0 && (
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
                    AI: {stats.imageStats.ai}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {stats.failedItems.length > 0 && (
        <div className="bg-white border border-red-200 p-5" data-testid="panel-failed-items">
          <h4 className="text-sm font-semibold text-red-800 mb-4 flex items-center gap-2">
            <AlertCircle size={14} className="text-red-500" />
            Feilede genereringer ({stats.failedItems.length})
          </h4>
          <div className="space-y-2">
            {stats.failedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-3 p-3 bg-red-50 border border-red-100"
                data-testid={`row-failed-item-${item.id}`}
              >
                <AlertCircle size={14} className="text-red-500 flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-stone-800 truncate">{item.searchPhrase}</p>
                  {item.publishDate && (
                    <p className="text-xs text-stone-500 mt-0.5">Planlagt: {formatDateShort(item.publishDate)}</p>
                  )}
                  {item.lastError && (
                    <p className="text-xs text-red-600 mt-1 line-clamp-2" data-testid={`text-last-error-${item.id}`}>{item.lastError}</p>
                  )}
                </div>
                <button
                  onClick={() => retryMutation.mutate(item.id)}
                  disabled={retryMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 transition-colors disabled:opacity-50 flex-shrink-0"
                  data-testid={`button-retry-failed-${item.id}`}
                >
                  {retryMutation.isPending ? (
                    <RefreshCw size={12} className="animate-spin" />
                  ) : (
                    <RotateCcw size={12} />
                  )}
                  Prøv igjen
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {stats.generatingItems && stats.generatingItems.length > 0 && (
        <div className="bg-white border border-amber-200 p-5" data-testid="panel-generating-items">
          <h4 className="text-sm font-semibold text-amber-800 mb-4 flex items-center gap-2">
            <RefreshCw size={14} className="text-amber-500 animate-spin" />
            Pågående genereringer ({stats.generatingItems.length})
          </h4>
          <div className="space-y-2">
            {stats.generatingItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 p-3 bg-amber-50 border border-amber-100"
                data-testid={`row-generating-item-${item.id}`}
              >
                <RefreshCw size={14} className="text-amber-500 animate-spin flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-stone-800 truncate">{item.searchPhrase}</p>
                  <p className="text-xs text-amber-700 mt-0.5" data-testid={`text-generating-stage-${item.id}`}>{item.generationStage || "Genererer..."}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200 p-4 flex items-center justify-between" data-testid="panel-scheduler-info">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-stone-400" />
          <span className="text-sm text-stone-600">Neste planlagte pipeline-kjøring</span>
        </div>
        <span className="text-sm font-medium text-stone-800" data-testid="text-next-scheduled-run">
          {stats.nextScheduledRun ? new Date(stats.nextScheduledRun).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }) : "–"}
        </span>
      </div>

      {stats.failedItems.length === 0 && stats.generatingCount === 0 && (
        <div className="bg-white border border-green-200 p-4 flex items-center gap-3" data-testid="panel-pipeline-healthy">
          <CheckCircle2 size={18} className="text-green-500 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-green-800">Pipen kjører normalt</p>
            <p className="text-xs text-green-600">Ingen feil eller aktive genereringer</p>
          </div>
        </div>
      )}
    </div>
  );
}

function KeywordsSubTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showGenerate, setShowGenerate] = useState(false);
  const [genCategoryId, setGenCategoryId] = useState("");
  const [genCount, setGenCount] = useState(20);
  const [filterApproved, setFilterApproved] = useState<"all" | "approved" | "pending">("all");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterIntent, setFilterIntent] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKeyword, setEditKeyword] = useState("");

  const { data: keywords = [], isLoading } = useQuery<KeywordSuggestion[]>({
    queryKey: ["admin-search-terms"],
    queryFn: () => apiRequest<KeywordSuggestion[]>("/api/admin/search-terms"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/search-terms/generate", {
        method: "POST",
        body: JSON.stringify({ categoryId: genCategoryId || null, count: genCount }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      setShowGenerate(false);
      toast({ title: "Søkeord generert" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved generering", description: err.message, variant: "destructive" });
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/search-terms/${id}`, {
        method: "PUT",
        body: JSON.stringify({ approved: true }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      toast({ title: "Søkeord godkjent" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, keyword }: { id: string; keyword: string }) =>
      apiRequest(`/api/admin/search-terms/${id}`, {
        method: "PUT",
        body: JSON.stringify({ keyword }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      setEditingId(null);
      toast({ title: "Søkeord oppdatert" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/search-terms/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-search-terms"] });
      toast({ title: "Søkeord slettet" });
    },
  });

  const filtered = keywords.filter((kw) => {
    if (filterApproved === "approved" && !kw.approved) return false;
    if (filterApproved === "pending" && kw.approved) return false;
    if (filterCategory && kw.categoryId !== filterCategory) return false;
    if (filterIntent && kw.searchIntent !== filterIntent) return false;
    if (searchQuery && !kw.keyword.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="bg-white border border-stone-200 p-6" data-testid="panel-keywords">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <h3 className="text-lg font-serif text-[#1C1C1C]">Søkeord</h3>
        <div className="relative">
          <button
            onClick={() => setShowGenerate(!showGenerate)}
            className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2"
            data-testid="button-generate-keywords"
          >
            <Sparkles size={16} />
            Generer nye søkeord
          </button>
          {showGenerate && (
            <div className="absolute right-0 top-full mt-2 bg-white border border-stone-200 rounded-lg shadow-lg p-4 z-20 w-72">
              <div className="mb-3">
                <label className="text-sm font-medium text-stone-700 block mb-1">Kategori</label>
                <select
                  value={genCategoryId}
                  onChange={(e) => setGenCategoryId(e.target.value)}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                  data-testid="select-gen-category"
                >
                  <option value="">Alle kategorier</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="mb-4">
                <label className="text-sm font-medium text-stone-700 block mb-1">Antall</label>
                <input
                  type="number"
                  value={genCount}
                  onChange={(e) => setGenCount(parseInt(e.target.value) || 20)}
                  min={1}
                  max={100}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                  data-testid="input-gen-count"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => generateMutation.mutate()}
                  disabled={generateMutation.isPending}
                  className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 flex-1"
                  data-testid="button-confirm-generate"
                >
                  {generateMutation.isPending ? (
                    <RefreshCw size={14} className="animate-spin" />
                  ) : (
                    <Sparkles size={14} />
                  )}
                  Generer
                </button>
                <button
                  onClick={() => setShowGenerate(false)}
                  className="bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-lg px-3 py-2 text-sm font-medium"
                  data-testid="button-cancel-generate"
                >
                  Avbryt
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input
            type="text"
            placeholder="Søk i søkeord..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full border border-stone-200 rounded-lg pl-9 pr-3 py-2 text-sm"
            data-testid="input-keyword-search"
          />
        </div>
        <select
          value={filterApproved}
          onChange={(e) => setFilterApproved(e.target.value as "all" | "approved" | "pending")}
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm"
          data-testid="select-filter-approved"
        >
          <option value="all">Alle statuser</option>
          <option value="approved">Godkjent</option>
          <option value="pending">Venter</option>
        </select>
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm"
          data-testid="select-filter-category"
        >
          <option value="">Alle kategorier</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filterIntent}
          onChange={(e) => setFilterIntent(e.target.value)}
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm"
          data-testid="select-filter-intent"
        >
          <option value="">Alle intensjoner</option>
          <option value="informational">Informasjon</option>
          <option value="transactional">Transaksjon</option>
          <option value="navigational">Navigasjon</option>
          <option value="commercial">Kommersiell</option>
        </select>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-stone-500">Laster søkeord...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <Search size={32} className="mx-auto text-stone-500 mb-3" />
          <p className="text-sm text-stone-500">Ingen søkeord funnet</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="table-keywords">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Søkeord</th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Volum</th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Vanskelighet</th>
                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Relevans</th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Intensjon</th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Trafikk</th>
                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kategori</th>
                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((kw) => {
                const cat = categories.find((c) => c.id === kw.categoryId);
                const isEditing = editingId === kw.id;
                return (
                  <tr key={kw.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-keyword-${kw.id}`}>
                    <td className="py-3 px-3">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editKeyword}
                            onChange={(e) => setEditKeyword(e.target.value)}
                            className="border border-stone-300 rounded px-2 py-1 text-sm w-full"
                            data-testid={`input-edit-keyword-${kw.id}`}
                          />
                          <button
                            onClick={() => updateMutation.mutate({ id: kw.id, keyword: editKeyword })}
                            className="text-green-600 hover:text-green-700"
                            data-testid={`button-save-edit-${kw.id}`}
                          >
                            <Check size={16} />
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="text-stone-500 hover:text-stone-600"
                            data-testid={`button-cancel-edit-${kw.id}`}
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ) : (
                        <span className="font-medium text-stone-800">{kw.keyword}</span>
                      )}
                      {kw.isLongTail && (
                        <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] bg-purple-100 text-purple-700">long-tail</span>
                      )}
                    </td>
                    <td className="text-right py-3 px-3 tabular-nums text-stone-600">
                      {kw.searchVolume != null ? kw.searchVolume.toLocaleString("nb-NO") : "–"}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-2 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${getDifficultyColor(kw.difficulty)}`}
                            style={{ width: `${Math.min(kw.difficulty ?? 0, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-stone-500 tabular-nums">{kw.difficulty ?? "–"}</span>
                      </div>
                    </td>
                    <td className="text-center py-3 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getRelevanceBg(kw.relevanceScore)}`}>
                        {kw.relevanceScore ?? "–"}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-stone-600">
                      {kw.searchIntent ? intentLabels[kw.searchIntent] || kw.searchIntent : "–"}
                    </td>
                    <td className="text-right py-3 px-3 tabular-nums text-stone-600">
                      {kw.estimatedTraffic != null ? kw.estimatedTraffic.toLocaleString("nb-NO") : "–"}
                    </td>
                    <td className="py-3 px-3 text-stone-600">{cat?.name || "–"}</td>
                    <td className="text-center py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          kw.approved ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"
                        }`}
                        data-testid={`badge-status-${kw.id}`}
                      >
                        {kw.approved ? "Godkjent" : "Venter"}
                      </span>
                    </td>
                    <td className="text-right py-3 px-3">
                      <div className="flex items-center justify-end gap-1">
                        {!kw.approved && (
                          <button
                            onClick={() => approveMutation.mutate(kw.id)}
                            className="p-1.5 text-green-600 hover:bg-green-50 rounded"
                            title="Godkjenn"
                            data-testid={`button-approve-${kw.id}`}
                          >
                            <Check size={15} />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setEditingId(kw.id);
                            setEditKeyword(kw.keyword);
                          }}
                          className="p-1.5 text-stone-500 hover:bg-stone-100 rounded"
                          title="Rediger"
                          data-testid={`button-edit-${kw.id}`}
                        >
                          <Edit size={15} />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm("Slette dette søkeordet?")) deleteMutation.mutate(kw.id);
                          }}
                          className="p-1.5 text-red-500 hover:bg-red-50 rounded"
                          title="Slett"
                          data-testid={`button-delete-${kw.id}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

interface BulkPlanSlot {
  date: string;
  searchPhrase: string;
  estimatedVolume?: number;
  estimatedTraffic?: number;
  relevanceScore?: number;
  searchIntent?: string;
  contentBrief?: string;
  llmFocus?: string;
  plannedInternalLinks?: { slug: string; title: string }[];
  similarityWarning?: string | null;
}

function PlansSubTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showGeneratePlan, setShowGeneratePlan] = useState(false);
  const [genMonth, setGenMonth] = useState(new Date().getMonth() + 1);
  const [genYear, setGenYear] = useState(new Date().getFullYear());
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<ContentPlanItem | null>(null);
  const [editForm, setEditForm] = useState({ searchPhrase: "", publishDate: "", categoryId: "", notes: "" });
  const [generatingItemIds, setGeneratingItemIds] = useState<Set<string>>(new Set());
  const pollingRef = useRef<NodeJS.Timeout | null>(null);

  const today = new Date().toISOString().split("T")[0];
  const threeMonthsLater = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const [showBulkPlan, setShowBulkPlan] = useState(false);
  const [bulkStartDate, setBulkStartDate] = useState(today);
  const [bulkEndDate, setBulkEndDate] = useState(threeMonthsLater);
  const [bulkPreviewSlots, setBulkPreviewSlots] = useState<BulkPlanSlot[] | null>(null);
  const [bulkPreviewLoading, setBulkPreviewLoading] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkExpandedSlot, setBulkExpandedSlot] = useState<string | null>(null);

  const handleBulkPreview = async () => {
    if (!bulkStartDate || !bulkEndDate) return;
    setBulkPreviewLoading(true);
    setBulkPreviewSlots(null);
    try {
      const res = await fetch("/api/admin/content-plans/bulk-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ startDate: bulkStartDate, endDate: bulkEndDate, preview: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ukjent feil");
      setBulkPreviewSlots(data.slots || []);
    } catch (err: any) {
      toast({ title: "Feil ved forhåndsvisning", description: err.message, variant: "destructive" });
    } finally {
      setBulkPreviewLoading(false);
    }
  };

  const handleBulkSave = async () => {
    if (!bulkPreviewSlots?.length) return;
    setBulkSaving(true);
    try {
      const res = await fetch("/api/admin/content-plans/bulk-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ startDate: bulkStartDate, endDate: bulkEndDate, preview: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ukjent feil");
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      setShowBulkPlan(false);
      setBulkPreviewSlots(null);
      toast({ title: "Kalender fylt", description: `${data.totalSlots} artikkelslots er planlagt og klar for godkjenning.` });
    } catch (err: any) {
      toast({ title: "Feil ved lagring", description: err.message, variant: "destructive" });
    } finally {
      setBulkSaving(false);
    }
  };

  const { data: plans = [], isLoading } = useQuery<ContentPlan[]>({
    queryKey: ["admin-content-plans"],
    queryFn: () => apiRequest<ContentPlan[]>("/api/admin/content-plans"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const { data: planDetail } = useQuery<{ plan: ContentPlan; items: ContentPlanItem[] }>({
    queryKey: ["admin-content-plan", expandedPlanId],
    queryFn: () => apiRequest<{ plan: ContentPlan; items: ContentPlanItem[] }>(`/api/admin/content-plans/${expandedPlanId}`),
    enabled: !!expandedPlanId,
  });

  const generatePlanMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/content-plans/generate", {
        method: "POST",
        body: JSON.stringify({ month: genMonth, year: genYear }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      setShowGeneratePlan(false);
      toast({ title: "Plan generert" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved generering", description: err.message, variant: "destructive" });
    },
  });

  const generateNowMutation = useMutation({
    mutationFn: (itemId: string) =>
      apiRequest(`/api/admin/content-plan-items/${itemId}/generate-now`, { method: "POST" }),
    onMutate: (itemId: string) => {
      setGeneratingItemIds(prev => new Set([...prev, itemId]));
    },
    onSuccess: (_data, itemId) => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Generering startet", description: "Artikkelen genereres i bakgrunnen. Status oppdateres automatisk." });
    },
    onError: (err: Error, itemId: string) => {
      setGeneratingItemIds(prev => { const s = new Set(prev); s.delete(itemId); return s; });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Kunne ikke starte generering", description: err.message, variant: "destructive" });
    },
  });

  const retryItemMutation = useMutation({
    mutationFn: (itemId: string) =>
      apiRequest(`/api/admin/content-plan-items/${itemId}/retry`, { method: "POST" }),
    onMutate: (itemId: string) => {
      setGeneratingItemIds(prev => new Set([...prev, itemId]));
    },
    onSuccess: (_data, itemId) => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Ny generering startet", description: "Artikkelen genereres på nytt i bakgrunnen." });
    },
    onError: (err: Error, itemId: string) => {
      setGeneratingItemIds(prev => { const s = new Set(prev); s.delete(itemId); return s; });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Kunne ikke starte ny generering", description: err.message, variant: "destructive" });
    },
  });

  useEffect(() => {
    const hasGenerating = planDetail?.items?.some(i => i.status === "generating" || generatingItemIds.has(i.id));
    if (hasGenerating && expandedPlanId) {
      if (!pollingRef.current) {
        pollingRef.current = setInterval(() => {
          queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
        }, 5000);
      }
    } else {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    }
    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [planDetail?.items, generatingItemIds, expandedPlanId, queryClient]);

  const approvePlanMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-plans/${id}/approve`, { method: "PUT" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      toast({ title: "Plan godkjent" });
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-plan-items/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      toast({ title: "Element fjernet" });
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ContentPlanItem> }) =>
      apiRequest(`/api/admin/content-plan-items/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-content-plan", expandedPlanId] });
      setEditingItem(null);
      toast({ title: "Element oppdatert" });
    },
  });

  const openEditItem = (item: ContentPlanItem) => {
    setEditingItem(item);
    setEditForm({
      searchPhrase: item.searchPhrase,
      publishDate: item.publishDate?.split("T")[0] || "",
      categoryId: item.categoryId || "",
      notes: item.notes || "",
    });
  };

  const { data: actionItems } = useQuery<ActionItemsData>({
    queryKey: ["/api/admin/action-items"],
    queryFn: () => apiRequest<ActionItemsData>("/api/admin/action-items"),
    refetchInterval: 30000,
  });
  const pendingArticles = actionItems?.pendingReviewArticles || [];

  const approveMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest(`/api/admin/review/${articleId}/approve`, { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: "Artikkel godkjent" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved godkjenning", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-6" data-testid="panel-plans">
      {pendingArticles.length > 0 && (
        <div className="bg-white border border-amber-200 p-5" data-testid="panel-pending-reviews">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-5 h-5 bg-amber-100 flex items-center justify-center flex-shrink-0">
              <Clock size={12} className="text-amber-600" />
            </span>
            <h3 className="text-sm font-semibold text-stone-900">Venter på godkjenning</h3>
            <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5">{pendingArticles.length}</span>
          </div>
          <div className="space-y-1.5">
            {pendingArticles.map((article) => (
              <div key={article.id}
                className="flex items-center gap-3 px-3 py-2.5 border border-stone-100 hover:border-stone-200 transition-colors"
                data-testid={`row-pending-review-${article.id}`}
              >
                <FileText size={14} className="text-amber-500 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-stone-800 truncate">{article.title || "Uten tittel"}</p>
                  <p className="text-[11px] text-stone-500">
                    {article.categoryId && categories.length > 0 && (
                      <span className="mr-2">{categories.find(c => c.id === article.categoryId)?.name || ""}</span>
                    )}
                    {article.createdAt && <span>Opprettet {formatDateShort(article.createdAt)}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    onClick={() => approveMutation.mutate(article.id)}
                    disabled={approveMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors"
                    data-testid={`button-approve-article-${article.id}`}
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showBulkPlan && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center overflow-y-auto py-8" data-testid="modal-bulk-plan">
          <div className="bg-white w-full max-w-3xl mx-4 shadow-xl">
            <div className="flex items-center justify-between p-5 border-b border-stone-200">
              <div>
                <h3 className="text-lg font-serif text-[#1C1C1C]">Fyll kalender med AI</h3>
                <p className="text-sm text-stone-500 mt-0.5">AI planlegger innhold, brief og interne lenker for hele perioden</p>
              </div>
              <button onClick={() => { setShowBulkPlan(false); setBulkPreviewSlots(null); }} className="text-stone-400 hover:text-stone-600" data-testid="button-close-bulk-plan">
                <X size={20} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-stone-700 block mb-1.5">Startdato</label>
                  <input
                    type="date"
                    value={bulkStartDate}
                    onChange={(e) => { setBulkStartDate(e.target.value); setBulkPreviewSlots(null); }}
                    className="w-full px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                    data-testid="input-bulk-start-date"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-stone-700 block mb-1.5">Sluttdato</label>
                  <input
                    type="date"
                    value={bulkEndDate}
                    onChange={(e) => { setBulkEndDate(e.target.value); setBulkPreviewSlots(null); }}
                    className="w-full px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                    data-testid="input-bulk-end-date"
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={handleBulkPreview}
                  disabled={bulkPreviewLoading || !bulkStartDate || !bulkEndDate}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 disabled:opacity-50 transition-colors"
                  data-testid="button-bulk-preview"
                >
                  {bulkPreviewLoading ? <RefreshCw size={14} className="animate-spin" /> : <Eye size={14} />}
                  {bulkPreviewLoading ? "Genererer plan..." : "Forhåndsvis plan"}
                </button>
                {bulkPreviewLoading && (
                  <p className="text-xs text-stone-500 self-center">AI planlegger alle slots — dette tar 30–60 sekunder...</p>
                )}
              </div>

              {bulkPreviewSlots && bulkPreviewSlots.length > 0 && (
                <div data-testid="panel-bulk-preview-slots">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-semibold text-stone-800">
                      {bulkPreviewSlots.length} planlagte artikler
                    </h4>
                    <span className="text-xs text-stone-500">{bulkPreviewSlots.filter(s => s.similarityWarning).length} advarsel(er)</span>
                  </div>
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {bulkPreviewSlots.map((slot, i) => (
                      <div
                        key={slot.date}
                        className={`border ${slot.similarityWarning ? "border-amber-200 bg-amber-50" : "border-stone-200 bg-stone-50"} p-3`}
                        data-testid={`slot-bulk-${i}`}
                      >
                        <button
                          className="w-full flex items-center justify-between text-left"
                          onClick={() => setBulkExpandedSlot(bulkExpandedSlot === slot.date ? null : slot.date)}
                          data-testid={`button-expand-slot-${i}`}
                        >
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <span className="text-xs font-mono text-stone-500 flex-shrink-0">{slot.date}</span>
                            <span className="text-sm font-medium text-stone-900 truncate">{slot.searchPhrase}</span>
                            {slot.searchIntent && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-stone-200 text-stone-600 flex-shrink-0">{intentLabels[slot.searchIntent] || slot.searchIntent}</span>
                            )}
                            {slot.similarityWarning && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-amber-200 text-amber-700 flex-shrink-0 flex items-center gap-1">
                                <AlertCircle size={10} />
                                Ligner eksisterende
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            {slot.estimatedVolume && <span className="text-xs text-stone-500">{slot.estimatedVolume.toLocaleString("nb-NO")} søk/mnd</span>}
                            {bulkExpandedSlot === slot.date ? <ChevronUp size={14} className="text-stone-400" /> : <ChevronDown size={14} className="text-stone-400" />}
                          </div>
                        </button>
                        {bulkExpandedSlot === slot.date && (
                          <div className="mt-3 space-y-2 pt-3 border-t border-stone-200">
                            {slot.contentBrief && (
                              <div>
                                <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Innholdsbrief</p>
                                <p className="text-xs text-stone-700">{slot.contentBrief}</p>
                              </div>
                            )}
                            {slot.llmFocus && (
                              <div>
                                <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">LLM-fokus</p>
                                <p className="text-xs text-stone-600 italic">{slot.llmFocus}</p>
                              </div>
                            )}
                            {slot.plannedInternalLinks && slot.plannedInternalLinks.length > 0 && (
                              <div>
                                <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Planlagte interne lenker</p>
                                <ul className="space-y-0.5">
                                  {slot.plannedInternalLinks.map((l, li) => (
                                    <li key={li} className="text-xs text-blue-700 flex items-center gap-1">
                                      <span className="w-1 h-1 rounded-full bg-blue-400 flex-shrink-0" />
                                      {l.title} <span className="text-stone-400">({l.slug})</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {slot.similarityWarning && (
                              <div className="bg-amber-100 text-amber-800 text-xs p-2 flex items-start gap-1.5">
                                <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
                                <span>{slot.similarityWarning}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 p-5 border-t border-stone-100">
              {bulkPreviewSlots && bulkPreviewSlots.length > 0 ? (
                <>
                  <button
                    onClick={handleBulkSave}
                    disabled={bulkSaving}
                    className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors disabled:opacity-60"
                    data-testid="button-bulk-save"
                  >
                    {bulkSaving ? <RefreshCw size={14} className="animate-spin" /> : <Calendar size={14} />}
                    {bulkSaving ? "Lagrer plan..." : `Lagre ${bulkPreviewSlots.length} artikkelslots`}
                  </button>
                  <button
                    onClick={() => setBulkPreviewSlots(null)}
                    disabled={bulkSaving}
                    className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                    data-testid="button-bulk-repreview"
                  >
                    Endre periode
                  </button>
                </>
              ) : (
                <button
                  onClick={() => { setShowBulkPlan(false); setBulkPreviewSlots(null); }}
                  className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                  data-testid="button-bulk-cancel"
                >
                  Avbryt
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200 p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <h3 className="text-lg font-serif text-[#1C1C1C]">Publiseringsplaner</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowBulkPlan(true)}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-amber-50 transition-colors"
              data-testid="button-fill-calendar"
            >
              <Calendar size={16} />
              Fyll kalender
            </button>
          <div className="relative">
            <button
              onClick={() => setShowGeneratePlan(!showGeneratePlan)}
              className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2"
              data-testid="button-generate-plan"
            >
              <Plus size={16} />
              Generer ny plan
            </button>
            {showGeneratePlan && (
              <div className="absolute right-0 top-full mt-2 bg-white border border-stone-200 rounded-lg shadow-lg p-4 z-20 w-72">
                <div className="mb-3">
                  <label className="text-sm font-medium text-stone-700 block mb-1">Måned</label>
                  <select
                    value={genMonth}
                    onChange={(e) => setGenMonth(parseInt(e.target.value))}
                    className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                    data-testid="select-gen-month"
                  >
                    {monthNames.map((m, i) => (
                      <option key={i} value={i + 1}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="mb-4">
                  <label className="text-sm font-medium text-stone-700 block mb-1">År</label>
                  <input
                    type="number"
                    value={genYear}
                    onChange={(e) => setGenYear(parseInt(e.target.value))}
                    className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                    data-testid="input-gen-year"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => generatePlanMutation.mutate()}
                    disabled={generatePlanMutation.isPending}
                    className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2 flex-1"
                    data-testid="button-confirm-generate-plan"
                  >
                    {generatePlanMutation.isPending ? (
                      <RefreshCw size={14} className="animate-spin" />
                    ) : (
                      <Calendar size={14} />
                    )}
                    Generer
                  </button>
                  <button
                    onClick={() => setShowGeneratePlan(false)}
                    className="bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-lg px-3 py-2 text-sm font-medium"
                    data-testid="button-cancel-generate-plan"
                  >
                    Avbryt
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-12 text-stone-500">Laster planer...</div>
        ) : plans.length === 0 ? (
          <div className="text-center py-12">
            <Calendar size={32} className="mx-auto text-stone-500 mb-3" />
            <p className="text-sm text-stone-500">Ingen publiseringsplaner opprettet</p>
            <p className="text-xs text-stone-500 mt-1">Generer en ny plan for å komme i gang</p>
          </div>
        ) : (
          <div className="space-y-3">
            {plans.map((plan) => {
              const isExpanded = expandedPlanId === plan.id;
              return (
                <div key={plan.id} className="border border-stone-200 rounded-lg overflow-hidden" data-testid={`card-plan-${plan.id}`}>
                  <button
                    onClick={() => setExpandedPlanId(isExpanded ? null : plan.id)}
                    className="w-full flex items-center justify-between p-4 hover:bg-stone-50 transition-colors text-left"
                    data-testid={`button-expand-plan-${plan.id}`}
                  >
                    <div className="flex items-center gap-4">
                      <div>
                        <h4 className="font-medium text-stone-900">
                          {monthNames[plan.month - 1]} {plan.year}
                        </h4>
                        <div className="flex items-center gap-3 mt-1 text-xs text-stone-500">
                          <span>{plan.totalArticles} artikler</span>
                          <span>Opprettet {formatDateShort(plan.createdAt)}</span>
                          {plan.approvedAt && (
                            <span className="text-green-600">Godkjent {formatDateShort(plan.approvedAt)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getPlanStatusBadge(plan.status)}`}>
                        {plan.status === "approved" ? "Godkjent" : plan.status === "active" ? "Aktiv" : plan.status === "completed" ? "Fullført" : plan.status}
                      </span>
                      {isExpanded ? <ChevronUp size={16} className="text-stone-500" /> : <ChevronDown size={16} className="text-stone-500" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-stone-200 p-4">
                      {plan.status !== "approved" && (
                        <div className="mb-4">
                          <button
                            onClick={() => approvePlanMutation.mutate(plan.id)}
                            disabled={approvePlanMutation.isPending}
                            className="bg-green-600 text-white hover:bg-green-700 rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2"
                            data-testid={`button-approve-plan-${plan.id}`}
                          >
                            {approvePlanMutation.isPending ? (
                              <RefreshCw size={14} className="animate-spin" />
                            ) : (
                              <Check size={14} />
                            )}
                            Godkjenn plan
                          </button>
                        </div>
                      )}

                      {plan.notes && (
                        <p className="text-sm text-stone-500 mb-4 italic">{plan.notes}</p>
                      )}

                      {planDetail?.items ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm" data-testid={`table-plan-items-${plan.id}`}>
                            <thead>
                              <tr className="border-b border-stone-200">
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Publiseringsdato</th>
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Søkeord</th>
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Kategori</th>
                                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Volum</th>
                                <th className="text-left py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Konkurranse</th>
                                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Relevans</th>
                                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Est. verdi</th>
                                <th className="text-center py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                                <th className="text-right py-3 px-3 text-xs font-semibold text-stone-500 uppercase tracking-wider">Handlinger</th>
                              </tr>
                            </thead>
                            <tbody>
                              {planDetail.items.map((item) => {
                                const cat = categories.find((c) => c.id === item.categoryId);
                                return (
                                  <tr key={item.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-plan-item-${item.id}`}>
                                    <td className="py-3 px-3 text-stone-700">
                                      <div>{formatDateShort(item.publishDate)}</div>
                                      {item.dayOfWeek && (
                                        <div className="text-xs text-stone-500">{dayNames[item.dayOfWeek] || item.dayOfWeek}</div>
                                      )}
                                    </td>
                                    <td className="py-3 px-3 max-w-xs">
                                      <div className="font-medium text-stone-800 flex items-center gap-1.5 flex-wrap">
                                        {item.searchPhrase}
                                        {item.articleId && (
                                          <span className="text-[10px] text-green-600">
                                            <FileText size={10} className="inline" /> Artikkel
                                          </span>
                                        )}
                                        {item.similarityWarning && (
                                          <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 flex items-center gap-0.5 flex-shrink-0" title={item.similarityWarning}>
                                            <AlertCircle size={9} />
                                            Ligner
                                          </span>
                                        )}
                                      </div>
                                      {item.contentBrief && (
                                        <p className="text-xs text-stone-500 mt-1 line-clamp-2" title={item.contentBrief} data-testid={`text-content-brief-${item.id}`}>{item.contentBrief}</p>
                                      )}
                                      {item.llmFocus && (
                                        <p className="text-[10px] text-blue-600 mt-0.5 italic line-clamp-1" title={item.llmFocus} data-testid={`text-llm-focus-${item.id}`}>{item.llmFocus}</p>
                                      )}
                                    </td>
                                    <td className="py-3 px-3 text-stone-600">{cat?.name || "–"}</td>
                                    <td className="text-right py-3 px-3 tabular-nums text-stone-600">
                                      {item.estimatedVolume?.toLocaleString("nb-NO") ?? "–"}
                                    </td>
                                    <td className="py-3 px-3 text-stone-600">{item.competition || "–"}</td>
                                    <td className="text-center py-3 px-3">
                                      {item.relevanceScore != null ? (
                                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getRelevanceBg(item.relevanceScore)}`}>
                                          {item.relevanceScore}
                                        </span>
                                      ) : "–"}
                                    </td>
                                    <td className="text-right py-3 px-3 tabular-nums text-stone-600" data-testid={`text-estimated-value-${item.id}`}>
                                      {item.estimatedValue != null ? (
                                        <span className={`font-medium ${item.estimatedValue >= 500 ? "text-green-700" : item.estimatedValue >= 100 ? "text-amber-700" : "text-stone-600"}`}>
                                          {item.estimatedValue.toLocaleString("nb-NO")} kr
                                        </span>
                                      ) : "–"}
                                    </td>
                                    <td className="text-center py-3 px-3">
                                      <div className="flex flex-col items-center gap-1">
                                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getPlanItemStatusBadge(item.status)}`} data-testid={`badge-item-status-${item.id}`}>
                                          {generatingItemIds.has(item.id) ? "Genererer..." : getPlanItemStatusLabel(item.status)}
                                        </span>
                                        {item.lastError && !generatingItemIds.has(item.id) && (
                                          <span className="text-[10px] text-red-500 max-w-[100px] text-center line-clamp-1" title={item.lastError} data-testid={`text-item-error-${item.id}`}>
                                            Feil
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="text-right py-3 px-3">
                                      <div className="flex items-center justify-end gap-1">
                                        {(item.status === "failed") && !generatingItemIds.has(item.id) && (
                                          <button
                                            onClick={() => retryItemMutation.mutate(item.id)}
                                            disabled={retryItemMutation.isPending}
                                            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 transition-colors disabled:opacity-50"
                                            title="Prøv igjen"
                                            data-testid={`button-retry-item-${item.id}`}
                                          >
                                            <RotateCcw size={11} />
                                            Prøv igjen
                                          </button>
                                        )}
                                        {(item.status === "approved" || item.status === "planned") && !item.articleId && !generatingItemIds.has(item.id) && (
                                          <button
                                            onClick={() => generateNowMutation.mutate(item.id)}
                                            disabled={generateNowMutation.isPending}
                                            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-[#D4AF37] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
                                            title="Generer nå"
                                            data-testid={`button-generate-now-${item.id}`}
                                          >
                                            <Zap size={11} />
                                            Generer nå
                                          </button>
                                        )}
                                        {(item.status === "generating" || generatingItemIds.has(item.id)) && (
                                          <span className="flex items-center gap-1 px-2 py-1 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 max-w-[130px]" title={item.generationStage || "Genererer..."}>
                                            <RefreshCw size={11} className="animate-spin flex-shrink-0" />
                                            <span className="truncate">{item.generationStage || "Genererer..."}</span>
                                          </span>
                                        )}
                                        <button
                                          onClick={() => openEditItem(item)}
                                          className="p-1.5 text-stone-500 hover:bg-stone-100 rounded"
                                          title="Rediger"
                                          data-testid={`button-edit-item-${item.id}`}
                                        >
                                          <Edit size={15} />
                                        </button>
                                        <button
                                          onClick={() => {
                                            if (confirm("Fjerne dette elementet fra planen?")) deleteItemMutation.mutate(item.id);
                                          }}
                                          className="p-1.5 text-red-500 hover:bg-red-50 rounded"
                                          title="Fjern"
                                          data-testid={`button-delete-item-${item.id}`}
                                        >
                                          <Trash2 size={15} />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="text-center py-8 text-stone-500">
                          <RefreshCw size={16} className="animate-spin mx-auto mb-2" />
                          Laster plandetaljer...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editingItem && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" data-testid="dialog-edit-item">
          <div className="bg-white border border-stone-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-serif text-[#1C1C1C]">Rediger element</h3>
              <button
                onClick={() => setEditingItem(null)}
                className="text-stone-500 hover:text-stone-600"
                data-testid="button-close-edit-dialog"
              >
                <X size={20} />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1">Søkeord</label>
                <input
                  type="text"
                  value={editForm.searchPhrase}
                  onChange={(e) => setEditForm({ ...editForm, searchPhrase: e.target.value })}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                  data-testid="input-edit-search-phrase"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1">Publiseringsdato</label>
                <input
                  type="date"
                  value={editForm.publishDate}
                  onChange={(e) => setEditForm({ ...editForm, publishDate: e.target.value })}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                  data-testid="input-edit-publish-date"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1">Kategori</label>
                <select
                  value={editForm.categoryId}
                  onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                  data-testid="select-edit-category"
                >
                  <option value="">Ingen kategori</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1">Notater</label>
                <textarea
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  rows={3}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm"
                  data-testid="textarea-edit-notes"
                />
              </div>
            </div>
            <div className="flex gap-2 mt-6">
              <button
                onClick={() =>
                  updateItemMutation.mutate({
                    id: editingItem.id,
                    data: {
                      searchPhrase: editForm.searchPhrase,
                      publishDate: editForm.publishDate,
                      categoryId: editForm.categoryId || null,
                      notes: editForm.notes || null,
                    },
                  })
                }
                disabled={updateItemMutation.isPending}
                className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium flex items-center gap-2"
                data-testid="button-save-edit-item"
              >
                {updateItemMutation.isPending && <RefreshCw size={14} className="animate-spin" />}
                Lagre
              </button>
              <button
                onClick={() => setEditingItem(null)}
                className="bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-lg px-4 py-2 text-sm font-medium"
                data-testid="button-cancel-edit-item"
              >
                Avbryt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
