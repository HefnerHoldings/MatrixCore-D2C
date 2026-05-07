import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Lightbulb,
  Check,
  Beaker,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Minus,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

import { useTranslation } from "react-i18next";
interface ArticlePerformance {
  id: string;
  title: string;
  slug: string;
  publishedAt: string | null;
  keyword: string | null;
  views: number;
  seoScore: number;
  readabilityScore: number;
  llmScore: number;
  wordCount: number;
  lix: number;
  featuredImageUrl: string | null;
  categoryId: string | null;
  engagementScore: number;
  internalLinks: number;
  viewsTrend: number;
}

interface AiSuggestion {
  id: string;
  type: string;
  articleId: string;
  articleTitle: string;
  message: string;
  severity: "warning" | "opportunity" | "suggestion";
  action: string;
}

interface ExperimentSettings {
  defaultTone?: string;
  defaultLength?: string;
  articlesPerWeek?: number;
  imagePreference?: string;
  brandMentionLevel?: string;
}

interface ExperimentMetrics {
  avgViews?: number;
  avgSeoScore?: number;
  articleCount?: number;
}

interface ContentExperiment {
  id: string;
  name: string;
  type: string;
  baselineSettings: ExperimentSettings | null;
  experimentSettings: ExperimentSettings | null;
  startDate: string;
  endDate: string;
  status: string;
  baselineMetrics: ExperimentMetrics | null;
  experimentMetrics: ExperimentMetrics | null;
  aiRecommendation: string | null;
  userDecision: string | null;
  createdAt: string;
}

const EXPERIMENT_TYPES = [
  { value: "article_length", label: "Artikkel-lengde" },
  { value: "tone", label: "Tone" },
  { value: "cta_strategy", label: "CTA-strategi" },
  { value: "image_style", label: "Bildestil" },
  { value: "publish_frequency", label: "Publiseringsfrekvens" },
];

type SeverityKey = "warning" | "opportunity" | "suggestion";

const severityConfig: Record<SeverityKey, { bg: string; text: string; icon: typeof AlertTriangle }> = {
  warning: { bg: "bg-amber-50", text: "text-amber-700", icon: AlertTriangle },
  opportunity: { bg: "bg-blue-50", text: "text-blue-700", icon: TrendingUp },
  suggestion: { bg: "bg-stone-50", text: "text-stone-600", icon: Lightbulb },
};

type SortColumn = "views" | "seoScore" | "publishedAt" | "lix" | "wordCount";

function TrendArrow({ current, previous }: { current: number; previous: number }) {
  if (previous === 0) return <span className="text-stone-300">—</span>;
  const diff = ((current - previous) / previous) * 100;
  if (Math.abs(diff) < 2) return <span className="text-stone-400 text-[10px]">→</span>;
  if (diff > 0) return <span className="text-green-600 text-[10px] flex items-center gap-0.5"><TrendingUp size={9} />+{Math.round(diff)}%</span>;
  return <span className="text-red-500 text-[10px] flex items-center gap-0.5"><TrendingDown size={9} />{Math.round(diff)}%</span>;
}

export function PipelineResultsTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showCreateExperiment, setShowCreateExperiment] = useState(false);
  const [sortBy, setSortBy] = useState<SortColumn>("publishedAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(new Set());

  const { data: performance = [], isLoading: loadingPerformance } = useQuery<ArticlePerformance[]>({
    queryKey: ["pipeline-article-performance"],
    queryFn: () => apiRequest<ArticlePerformance[]>("/api/admin/pipeline/article-performance"),
  });

  const { data: suggestions = [] } = useQuery<AiSuggestion[]>({
    queryKey: ["pipeline-ai-suggestions"],
    queryFn: () => apiRequest<AiSuggestion[]>("/api/admin/pipeline/ai-suggestions"),
  });

  const { data: experiments = [] } = useQuery<ContentExperiment[]>({
    queryKey: ["content-experiments"],
    queryFn: () => apiRequest<ContentExperiment[]>("/api/admin/content-experiments"),
  });

  const updateExperimentMutation = useMutation({
    mutationFn: ({ id, ...data }: { id: string; userDecision?: string; status?: string }) =>
      apiRequest(`/api/admin/content-experiments/${id}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-experiments"] });
      toast({ title: "Eksperiment oppdatert" });
    },
  });

  const completeExperimentMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-experiments/${id}/complete`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-experiments"] });
      toast({ title: t("pipelineResultsTab:eksperimentFullfoertSeAnbefalingenNedenf") });
    },
  });

  const revertExperimentMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-experiments/${id}/revert`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-experiments"] });
      toast({ title: t("pipelineResultsTab:innstillingerTilbakestiltTilBaseline") });
    },
  });

  const periodStats = useMemo(() => {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const last7 = performance.filter(a => a.publishedAt && new Date(a.publishedAt) >= sevenDaysAgo);
    const last30 = performance.filter(a => a.publishedAt && new Date(a.publishedAt) >= thirtyDaysAgo);
    const prev30 = performance.filter(a => a.publishedAt && new Date(a.publishedAt) >= sixtyDaysAgo && new Date(a.publishedAt) < thirtyDaysAgo);

    const avgViews7 = last7.length > 0 ? Math.round(last7.reduce((s, a) => s + a.views, 0) / last7.length) : 0;
    const avgViews30 = last30.length > 0 ? Math.round(last30.reduce((s, a) => s + a.views, 0) / last30.length) : 0;
    const avgViewsPrev30 = prev30.length > 0 ? Math.round(prev30.reduce((s, a) => s + a.views, 0) / prev30.length) : 0;
    const avgSeo30 = last30.length > 0 ? Math.round(last30.reduce((s, a) => s + a.seoScore, 0) / last30.length) : 0;
    const avgSeoPrev30 = prev30.length > 0 ? Math.round(prev30.reduce((s, a) => s + a.seoScore, 0) / prev30.length) : 0;
    const totalViews30 = last30.reduce((s, a) => s + a.views, 0);
    const totalViewsPrev30 = prev30.reduce((s, a) => s + a.views, 0);

    return {
      count7: last7.length,
      count30: last30.length,
      avgViews7,
      avgViews30,
      avgViewsPrev30,
      avgSeo30,
      avgSeoPrev30,
      totalViews30,
      totalViewsPrev30,
    };
  }, [performance]);

  const sorted = [...performance].sort((a, b) => {
    let aVal: number;
    let bVal: number;
    if (sortBy === "publishedAt") {
      aVal = new Date(a.publishedAt || 0).getTime();
      bVal = new Date(b.publishedAt || 0).getTime();
    } else {
      aVal = a[sortBy];
      bVal = b[sortBy];
    }
    return sortDir === "desc" ? bVal - aVal : aVal - bVal;
  });

  const toggleSort = (col: SortColumn) => {
    if (sortBy === col) setSortDir(d => d === "desc" ? "asc" : "desc");
    else { setSortBy(col); setSortDir("desc"); }
  };

  const SortIcon = ({ col }: { col: SortColumn }) => {
    if (sortBy !== col) return <Minus size={10} className="text-stone-300" />;
    return sortDir === "desc" ? <ChevronDown size={10} /> : <ChevronUp size={10} />;
  };

  const activeExperiments = experiments.filter(e => e.status === "active");
  const completedExperiments = experiments.filter(e => e.status !== "active");
  const visibleSuggestions = suggestions.filter(s => !dismissedSuggestions.has(s.id));

  function getAiAssessment(article: ArticlePerformance) {
    if (article.seoScore >= 70 && article.views > 50 && article.llmScore >= 60) return { label: "Fungerer bra", color: "text-green-600 bg-green-50" };
    if (article.seoScore >= 70 && article.views > 50) return { label: "God SEO & trafikk", color: "text-green-600 bg-green-50" };
    if (article.seoScore < 40 && article.views < 10) return { label: "Trenger forbedring", color: "text-red-600 bg-red-50" };
    if (article.seoScore < 40) return { label: "Lav SEO", color: "text-amber-600 bg-amber-50" };
    if (article.views < 10) return { label: "Lav trafikk", color: "text-amber-600 bg-amber-50" };
    return { label: t("pipelineResultsTab:undersoek"), color: "text-stone-500 bg-stone-50" };
  }

  function getLixLabel(lix: number): { label: string; color: string } {
    if (lix === 0) return { label: "—", color: "text-stone-400" };
    if (lix < 25) return { label: "Lett", color: "text-green-600" };
    if (lix < 35) return { label: "Middels", color: "text-stone-600" };
    if (lix < 45) return { label: "Vanskelig", color: "text-amber-600" };
    return { label: t("pipelineResultsTab:svaertVanskelig"), color: "text-red-600" };
  }

  const handleDismissSuggestion = (id: string) => {
    setDismissedSuggestions(prev => new Set(prev).add(id));
    toast({ title: "Forslag ignorert" });
  };

  const handleUseSuggestion = (suggestion: AiSuggestion) => {
    toast({ title: t("pipelineResultsTab:forslagRegistrertForSuggestionarticletitAapne", { suggestionarticleTit: suggestion.articleTitle }) });
    setDismissedSuggestions(prev => new Set(prev).add(suggestion.id));
  };

  return (
    <div className="space-y-6" data-testid="pipeline-results-tab">
      {activeExperiments.length > 0 && (
        <div className="space-y-2">
          {activeExperiments.map(exp => {
            const now = new Date();
            const start = new Date(exp.startDate);
            const end = new Date(exp.endDate);
            const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
            const elapsedDays = Math.ceil((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
            const progress = Math.min(100, Math.round((elapsedDays / totalDays) * 100));
            const isExpired = now >= end;

            return (
              <div key={exp.id} className="bg-blue-50 border border-blue-200 p-4" data-testid={`experiment-active-${exp.id}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Beaker size={14} className="text-blue-600" />
                    <span className="text-sm font-semibold text-blue-900">Eksperiment aktiv: {exp.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-blue-600">{elapsedDays} av {totalDays} dager</span>
                    {isExpired && (
                      <Button
                        size="sm"
                        className="h-6 text-[10px] bg-blue-600 hover:bg-blue-700 text-white rounded-none"
                        onClick={() => completeExperimentMutation.mutate(exp.id)}
                        disabled={completeExperimentMutation.isPending}
                        data-testid={`button-complete-experiment-${exp.id}`}
                      >
                        <CheckCircle2 size={10} className="mr-1" />
                        {t("pipelineResultsTab:fullfoerOgEvaluer")}
                      </Button>
                    )}
                  </div>
                </div>
                <div className="w-full bg-blue-100 h-1.5 rounded">
                  <div className="bg-blue-500 h-1.5 rounded transition-all" style={{ width: `${progress}%` }} />
                </div>
                {exp.experimentSettings && Object.keys(exp.experimentSettings).length > 0 && (
                  <div className="mt-2 text-[10px] text-blue-700">
                    Testet innstillinger: {Object.entries(exp.experimentSettings).map(([k, v]) => `${k}: ${v}`).join(", ")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold text-stone-900" data-testid="text-results-title">Resultater & Ytelse</h3>
          <p className="text-sm text-stone-500">{performance.length} publiserte artikler</p>
        </div>
        <Button
          onClick={() => setShowCreateExperiment(true)}
          className="bg-stone-900 hover:bg-stone-800 text-white rounded-none text-xs"
          data-testid="button-create-experiment"
        >
          <Beaker size={13} className="mr-1.5" />
          Lag eksperiment
        </Button>
      </div>

      <div className="grid grid-cols-5 gap-3" data-testid="period-stats">
        <div className="border border-stone-200 bg-white p-3">
          <div className="text-[10px] uppercase font-semibold text-stone-500 mb-1">Siste 7 dager</div>
          <div className="text-lg font-bold text-stone-900">{periodStats.count7}</div>
          <div className="text-[10px] text-stone-500">artikler publisert</div>
        </div>
        <div className="border border-stone-200 bg-white p-3">
          <div className="text-[10px] uppercase font-semibold text-stone-500 mb-1">Siste 30 dager</div>
          <div className="text-lg font-bold text-stone-900">{periodStats.count30}</div>
          <div className="text-[10px] text-stone-500">artikler publisert</div>
        </div>
        <div className="border border-stone-200 bg-white p-3">
          <div className="text-[10px] uppercase font-semibold text-stone-500 mb-1">Snitt visninger (30d)</div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-stone-900">{periodStats.avgViews30}</span>
            <TrendArrow current={periodStats.avgViews30} previous={periodStats.avgViewsPrev30} />
          </div>
          <div className="text-[10px] text-stone-500">vs. forrige 30d: {periodStats.avgViewsPrev30}</div>
        </div>
        <div className="border border-stone-200 bg-white p-3">
          <div className="text-[10px] uppercase font-semibold text-stone-500 mb-1">Total trafikk (30d)</div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-stone-900">{periodStats.totalViews30.toLocaleString("nb-NO")}</span>
            <TrendArrow current={periodStats.totalViews30} previous={periodStats.totalViewsPrev30} />
          </div>
          <div className="text-[10px] text-stone-500">vs. forrige: {periodStats.totalViewsPrev30.toLocaleString("nb-NO")}</div>
        </div>
        <div className="border border-stone-200 bg-white p-3">
          <div className="text-[10px] uppercase font-semibold text-stone-500 mb-1">Snitt SEO (30d)</div>
          <div className="flex items-center gap-2">
            <span className={`text-lg font-bold ${periodStats.avgSeo30 >= 70 ? "text-green-600" : periodStats.avgSeo30 >= 40 ? "text-amber-600" : "text-red-600"}`}>{periodStats.avgSeo30}</span>
            <TrendArrow current={periodStats.avgSeo30} previous={periodStats.avgSeoPrev30} />
          </div>
          <div className="text-[10px] text-stone-500">vs. forrige: {periodStats.avgSeoPrev30}</div>
        </div>
      </div>

      {visibleSuggestions.length > 0 && (
        <div className="border border-stone-200 bg-white" data-testid="ai-suggestions-section">
          <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
            <Sparkles size={14} className="text-amber-500" />
            <span className="text-sm font-semibold text-stone-900">AI-forbedringsforslag</span>
            <span className="text-xs text-stone-500">({visibleSuggestions.length})</span>
          </div>
          <div className="divide-y divide-stone-100">
            {visibleSuggestions.slice(0, 8).map(suggestion => {
              const config = severityConfig[suggestion.severity] || severityConfig.suggestion;
              const Icon = config.icon;
              return (
                <div key={suggestion.id} className="px-4 py-3 flex items-start gap-3" data-testid={`suggestion-${suggestion.id}`}>
                  <div className={`p-1.5 ${config.bg} shrink-0 mt-0.5`}>
                    <Icon size={12} className={config.text} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-stone-700 leading-relaxed">{suggestion.message}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      className="text-[10px] px-2 py-1 bg-stone-900 text-white hover:bg-stone-800 transition-colors"
                      onClick={() => handleUseSuggestion(suggestion)}
                      data-testid={`button-use-suggestion-${suggestion.id}`}
                    >
                      Bruk dette
                    </button>
                    <button
                      className="text-[10px] px-2 py-1 border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors"
                      onClick={() => handleDismissSuggestion(suggestion.id)}
                      data-testid={`button-ignore-suggestion-${suggestion.id}`}
                    >
                      Ignorer
                    </button>
                    <button
                      onClick={() => setShowCreateExperiment(true)}
                      className="text-[10px] px-2 py-1 border border-blue-200 text-blue-600 hover:bg-blue-50 transition-colors"
                      data-testid={`button-experiment-suggestion-${suggestion.id}`}
                    >
                      Lag eksperiment
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="border border-stone-200 bg-white" data-testid="performance-table">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider">Tittel</th>
                <th className="text-left px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider cursor-pointer" onClick={() => toggleSort("publishedAt")}>
                  <span className="flex items-center gap-1">Publisert <SortIcon col="publishedAt" /></span>
                </th>
                <th className="text-left px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider">{t("pipelineResultsTab:soekeord")}</th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider cursor-pointer" onClick={() => toggleSort("views")}>
                  <span className="flex items-center justify-end gap-1">Visninger <SortIcon col="views" /></span>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider cursor-pointer" onClick={() => toggleSort("seoScore")}>
                  <span className="flex items-center justify-end gap-1">SEO <SortIcon col="seoScore" /></span>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider">LLM/GEO</th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider cursor-pointer" onClick={() => toggleSort("wordCount")}>
                  <span className="flex items-center justify-end gap-1">Ord <SortIcon col="wordCount" /></span>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider cursor-pointer" onClick={() => toggleSort("lix")}>
                  <span className="flex items-center justify-end gap-1">LIX <SortIcon col="lix" /></span>
                </th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider">Engasjement</th>
                <th className="text-right px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider">Trend</th>
                <th className="text-center px-3 py-2.5 text-xs font-semibold text-stone-500 uppercase tracking-wider">AI-vurdering</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loadingPerformance ? (
                <tr><td colSpan={11} className="text-center py-8 text-stone-500">Laster ytelsesdata...</td></tr>
              ) : sorted.length === 0 ? (
                <tr><td colSpan={11} className="text-center py-8 text-stone-500">{t("pipelineResultsTab:ingenPubliserteArtiklerEnnaa")}</td></tr>
              ) : (
                sorted.map(article => {
                  const assessment = getAiAssessment(article);
                  const lixInfo = getLixLabel(article.lix);
                  return (
                    <tr key={article.id} className="hover:bg-stone-50/50 transition-colors" data-testid={`row-article-${article.id}`}>
                      <td className="px-4 py-2.5">
                        <a href={`/${article.slug}`} target="_blank" rel="noopener noreferrer" className="text-stone-900 font-medium hover:text-blue-600 transition-colors line-clamp-1">
                          {article.title}
                        </a>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-500">
                        {article.publishedAt ? new Date(article.publishedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short" }) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-500 max-w-[120px] truncate">{article.keyword || "—"}</td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="text-sm font-medium text-stone-900">{article.views}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className={`text-sm font-medium ${article.seoScore >= 70 ? "text-green-600" : article.seoScore >= 40 ? "text-amber-600" : "text-red-600"}`}>
                          {article.seoScore || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="text-sm text-stone-600">{article.llmScore || "—"}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="text-xs text-stone-600">{article.wordCount > 0 ? article.wordCount.toLocaleString("nb-NO") : "—"}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className={`text-xs font-medium ${lixInfo.color}`} title={`LIX ${article.lix}`}>
                          {article.lix > 0 ? `${article.lix}` : "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className={`text-xs font-medium ${article.engagementScore >= 60 ? "text-green-600" : article.engagementScore >= 30 ? "text-amber-600" : "text-stone-400"}`} title={`${article.internalLinks} interne lenker`}>
                          {article.engagementScore}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {article.viewsTrend !== 0 ? (
                          <span className={`text-[10px] flex items-center justify-end gap-0.5 ${article.viewsTrend > 0 ? "text-green-600" : "text-red-500"}`}>
                            {article.viewsTrend > 0 ? <TrendingUp size={9} /> : <TrendingDown size={9} />}
                            {article.viewsTrend > 0 ? "+" : ""}{article.viewsTrend}%
                          </span>
                        ) : (
                          <span className="text-[10px] text-stone-400">→</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className={`text-[10px] font-medium px-2 py-0.5 ${assessment.color}`} data-testid={`badge-assessment-${article.id}`}>
                          {assessment.label}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {completedExperiments.length > 0 && (
        <div className="border border-stone-200 bg-white" data-testid="completed-experiments">
          <div className="px-4 py-3 border-b border-stone-200">
            <span className="text-sm font-semibold text-stone-900">{t("pipelineResultsTab:fullfoerteEksperimenter")}</span>
          </div>
          <div className="divide-y divide-stone-100">
            {completedExperiments.map(exp => (
              <div key={exp.id} className="px-4 py-3" data-testid={`experiment-completed-${exp.id}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-stone-900">{exp.name}</p>
                    <p className="text-xs text-stone-500">
                      {new Date(exp.startDate).toLocaleDateString("nb-NO")} — {new Date(exp.endDate).toLocaleDateString("nb-NO")}
                      {exp.userDecision && <span className="ml-2 px-1.5 py-0.5 bg-stone-100 text-stone-600">{exp.userDecision}</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {exp.status === "completed" && !exp.userDecision && (
                      <>
                        <Button
                          size="sm"
                          className="h-6 text-[10px] bg-green-600 hover:bg-green-700 text-white rounded-none"
                          onClick={() => updateExperimentMutation.mutate({ id: exp.id, userDecision: "kept" })}
                          disabled={updateExperimentMutation.isPending}
                          data-testid={`button-keep-experiment-${exp.id}`}
                        >
                          <Check size={10} className="mr-1" />
                          Behold
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 text-[10px] rounded-none border-stone-300"
                          onClick={() => revertExperimentMutation.mutate(exp.id)}
                          disabled={revertExperimentMutation.isPending}
                          data-testid={`button-revert-experiment-${exp.id}`}
                        >
                          <RotateCcw size={10} className="mr-1" />
                          Tilbakestill
                        </Button>
                      </>
                    )}
                    <span className={`text-xs px-2 py-0.5 ${exp.status === "completed" ? "bg-green-50 text-green-700" : exp.status === "reverted" ? "bg-amber-50 text-amber-700" : "bg-stone-100 text-stone-600"}`}>
                      {exp.status === "completed" ? t("pipelineResultsTab:fullfoert") : exp.status === "reverted" ? "Tilbakestilt" : exp.status}
                    </span>
                  </div>
                </div>
                {exp.aiRecommendation && (
                  <div className="mt-2 px-3 py-2 bg-blue-50 border border-blue-100">
                    <div className="flex items-center gap-1.5 mb-1">
                      <Sparkles size={11} className="text-blue-500" />
                      <span className="text-[10px] font-semibold text-blue-700 uppercase">AI-anbefaling</span>
                    </div>
                    <p className="text-xs text-blue-900">{exp.aiRecommendation}</p>
                  </div>
                )}
                {exp.experimentMetrics && (
                  <div className="mt-2 grid grid-cols-3 gap-3">
                    <div className="text-center p-2 bg-stone-50">
                      <div className="text-xs text-stone-500">Artikler</div>
                      <div className="text-sm font-semibold text-stone-900">{(exp.experimentMetrics as ExperimentMetrics).articleCount ?? 0}</div>
                    </div>
                    <div className="text-center p-2 bg-stone-50">
                      <div className="text-xs text-stone-500">Snitt visninger</div>
                      <div className="text-sm font-semibold text-stone-900">{(exp.experimentMetrics as ExperimentMetrics).avgViews ?? 0}</div>
                    </div>
                    <div className="text-center p-2 bg-stone-50">
                      <div className="text-xs text-stone-500">Snitt SEO</div>
                      <div className="text-sm font-semibold text-stone-900">{(exp.experimentMetrics as ExperimentMetrics).avgSeoScore ?? 0}</div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {showCreateExperiment && (
        <CreateExperimentDialog
          onClose={() => setShowCreateExperiment(false)}
          onCreated={() => {
            queryClient.invalidateQueries({ queryKey: ["content-experiments"] });
            setShowCreateExperiment(false);
          }}
        />
      )}
    </div>
  );
}

function CreateExperimentDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [type, setType] = useState("article_length");
  const [duration, setDuration] = useState(14);
  const [isCreating, setIsCreating] = useState(false);
  const [expTone, setExpTone] = useState("");
  const [expLength, setExpLength] = useState("");
  const [expArticlesPerWeek, setExpArticlesPerWeek] = useState("");
  const [expImagePref, setExpImagePref] = useState("");
  const [expBrandLevel, setExpBrandLevel] = useState("");

  const handleCreate = async () => {
    if (!name.trim()) return;
    setIsCreating(true);
    try {
      const now = new Date();
      const endDate = new Date(now);
      endDate.setDate(endDate.getDate() + duration);

      const experimentSettings: Record<string, string | number> = {};
      if (expTone) experimentSettings.defaultTone = expTone;
      if (expLength) experimentSettings.defaultLength = expLength;
      if (expArticlesPerWeek) experimentSettings.articlesPerWeek = parseInt(expArticlesPerWeek);
      if (expImagePref) experimentSettings.imagePreference = expImagePref;
      if (expBrandLevel) experimentSettings.brandMentionLevel = expBrandLevel;

      await apiRequest("/api/admin/content-experiments", {
        method: "POST",
        body: JSON.stringify({
          name,
          type,
          startDate: now.toISOString(),
          endDate: endDate.toISOString(),
          status: "active",
          baselineSettings: {},
          experimentSettings,
        }),
      });
      toast({ title: t("pipelineResultsTab:eksperimentOpprettetInnstillingerAktiver") });
      onCreated();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Kunne ikke opprette eksperiment";
      toast({ title: message, variant: "destructive" });
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg rounded-none" data-testid="dialog-create-experiment">
        <DialogHeader>
          <DialogTitle className="text-stone-900">{t("pipelineResultsTab:opprettNyttEksperiment")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1 block">Navn</label>
              <Input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder='f.eks. "Test kortere artikler"'
                className="rounded-none border-stone-200"
                data-testid="input-experiment-name"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1 block">Type</label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="rounded-none border-stone-200" data-testid="select-experiment-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPERIMENT_TYPES.map(t => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1 block">Varighet (dager)</label>
            <Input
              type="number"
              value={duration}
              onChange={e => setDuration(parseInt(e.target.value) || 14)}
              min={3}
              max={90}
              className="rounded-none border-stone-200 w-32"
              data-testid="input-experiment-duration"
            />
          </div>

          <div className="border-t border-stone-200 pt-4">
            <p className="text-xs font-semibold text-stone-700 mb-3">Eksperimentinnstillinger (overstyr gjeldende verdier)</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-medium text-stone-500 mb-0.5 block">Tone</label>
                <Select value={expTone} onValueChange={setExpTone}>
                  <SelectTrigger className="rounded-none border-stone-200 h-8 text-xs" data-testid="select-exp-tone">
                    <SelectValue placeholder="Uendret" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="informativ">Informativ</SelectItem>
                    <SelectItem value="personlig">Personlig</SelectItem>
                    <SelectItem value="autoritativ">Autoritativ</SelectItem>
                    <SelectItem value="casual">Casual</SelectItem>
                    <SelectItem value="vitenskapelig">Vitenskapelig</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-[10px] font-medium text-stone-500 mb-0.5 block">Lengde</label>
                <Select value={expLength} onValueChange={setExpLength}>
                  <SelectTrigger className="rounded-none border-stone-200 h-8 text-xs" data-testid="select-exp-length">
                    <SelectValue placeholder="Uendret" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="short">Kort (500-800 ord)</SelectItem>
                    <SelectItem value="medium">Medium (1000-1500 ord)</SelectItem>
                    <SelectItem value="long">Lang (2000+ ord)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-[10px] font-medium text-stone-500 mb-0.5 block">Artikler/uke</label>
                <Input
                  type="number"
                  value={expArticlesPerWeek}
                  onChange={e => setExpArticlesPerWeek(e.target.value)}
                  placeholder="Uendret"
                  min={1}
                  max={14}
                  className="rounded-none border-stone-200 h-8 text-xs"
                  data-testid="input-exp-articles-per-week"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-stone-500 mb-0.5 block">Bildekilde</label>
                <Select value={expImagePref} onValueChange={setExpImagePref}>
                  <SelectTrigger className="rounded-none border-stone-200 h-8 text-xs" data-testid="select-exp-image">
                    <SelectValue placeholder="Uendret" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ai">AI-generert</SelectItem>
                    <SelectItem value="stock">Stock (Pexels)</SelectItem>
                    <SelectItem value="mixed">Blandet</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <label className="text-[10px] font-medium text-stone-500 mb-0.5 block">Merkeomtale</label>
                <Select value={expBrandLevel} onValueChange={setExpBrandLevel}>
                  <SelectTrigger className="rounded-none border-stone-200 h-8 text-xs" data-testid="select-exp-brand">
                    <SelectValue placeholder="Uendret" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="minimal">Minimal</SelectItem>
                    <SelectItem value="subtle">Subtil</SelectItem>
                    <SelectItem value="moderate">Moderat</SelectItem>
                    <SelectItem value="prominent">Fremtredende</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="rounded-none" data-testid="button-cancel-experiment">{t("pipelineResultsTab:avbryt")}<//Button>
          <Button
            onClick={handleCreate}
            disabled={isCreating || !name.trim()}
            className="bg-stone-900 hover:bg-stone-800 text-white rounded-none"
            data-testid="button-submit-experiment"
          >
            {isCreating ? "Oppretter..." : "Opprett eksperiment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
