import { useState, useMemo, Fragment } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import { AiCitationPanel } from "./AiCitationPanel";
import { CannibalizationPanel } from "./CannibalizationPanel";
import {
  BarChart3,
  TrendingUp,
  Eye,
  Bot,
  Target,
  FileText,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import type {
  OverviewData,
  AiTrafficData,
  ScoresOverview,
  CategoryPerf,
  SortKey,
  ContentAnalyticsTabProps,
} from "./ContentAnalyticsTab-types";
import { TRAFFIC_COLORS, PLATFORM_COLORS, scoreColor, scoreBg } from "./ContentAnalyticsTab-types";
import { MiniBarChart, TrafficChart, ExpandedArticleDetail } from "./ContentAnalyticsTab-charts";
import {
  KeywordRevenueSection,
  ContentHealthSection,
  ImprovementCandidatesSection,
  MonthlyReportSection,
  RefreshedArticlesSection,
} from "./ContentAnalyticsTab-sections";

export default function ContentAnalyticsTab({ onBack }: ContentAnalyticsTabProps = {}) {
  const { t } = useTranslation();
  const [days, setDays] = useState(30);
  const [sortKey, setSortKey] = useState<SortKey>("views");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expandedArticle, setExpandedArticle] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: overview, isLoading: loadingOverview } = useQuery<OverviewData>({
    queryKey: ["content-analytics-overview", days],
    queryFn: () => apiRequest<OverviewData>(`/api/content-analytics/overview?days=${days}`),
  });

  const { data: aiTraffic, isLoading: loadingAi } = useQuery<AiTrafficData>({
    queryKey: ["content-analytics-ai", days],
    queryFn: () => apiRequest<AiTrafficData>(`/api/content-analytics/ai-traffic?days=${days}`),
  });

  const { data: scores, isLoading: loadingScores } = useQuery<ScoresOverview>({
    queryKey: ["content-analytics-scores"],
    queryFn: () => apiRequest<ScoresOverview>("/api/content-analytics/scores-overview"),
  });

  const { data: catPerf, isLoading: loadingCat } = useQuery<CategoryPerf>({
    queryKey: ["content-analytics-categories", days],
    queryFn: () => apiRequest<CategoryPerf>(`/api/content-analytics/category-performance?days=${days}`),
  });

  const scoreAllMutation = useMutation({
    mutationFn: () => apiRequest<{ scored: number; total: number }>("/api/content-analytics/score-all", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-analytics-scores"] });
      queryClient.invalidateQueries({ queryKey: ["content-analytics-overview"] });
    },
  });

  const aiSharePercent = parseFloat(aiTraffic?.aiSharePercent || "0");

  const sortedArticles = useMemo(() => {
    if (!scores?.scored) return [];
    const arr = [...scores.scored];
    arr.sort((a, b) => {
      let aVal: number, bVal: number;
      switch (sortKey) {
        case "title": return sortDir === "asc" ? a.title.localeCompare(b.title) : b.title.localeCompare(a.title);
        case "views": aVal = a.views || 0; bVal = b.views || 0; break;
        case "seoScore": aVal = a.seoScore || 0; bVal = b.seoScore || 0; break;
        case "readabilityScore": aVal = a.readabilityScore || 0; bVal = b.readabilityScore || 0; break;
        case "llmScore": aVal = a.llmScore || 0; bVal = b.llmScore || 0; break;
        default: aVal = a.views || 0; bVal = b.views || 0;
      }
      return sortDir === "asc" ? aVal - bVal : bVal - aVal;
    });
    return arr;
  }, [scores?.scored, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(d => d === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const SortHeader = ({ label, field }: { label: string; field: SortKey }) => (
    <button
      className="flex items-center gap-1 text-xs uppercase tracking-wider font-medium text-stone-500 hover:text-stone-800 transition-colors"
      onClick={() => handleSort(field)}
      data-testid={`sort-${field}`}
    >
      {label}
      {sortKey === field && (sortDir === "desc" ? <ChevronDown size={12} /> : <ChevronUp size={12} />)}
    </button>
  );

  const isLoading = loadingOverview || loadingAi || loadingScores || loadingCat;

  if (isLoading && !overview) {
    return (
      <div className="space-y-6 animate-pulse" data-testid="loading-skeleton">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-28 bg-stone-200" />
          ))}
        </div>
        <div className="h-64 bg-stone-200" />
        <div className="h-48 bg-stone-200" />
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="content-analytics-tab">
      {onBack && (
        <FullScreenHeader
          title={t("content.analytics.headerTitle", "Innholdsanalyse")}
          icon={<BarChart3 size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">{t("content.analytics.headerTitle", "Innholdsanalyse")}</h2>
          <p className="text-sm text-stone-500 mt-1">{t("content.analytics.lastDays", "Siste {{days}} dager", { days })}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60">
            {[
              { value: 7, label: t("content.analytics.periods.d7", "7 dager") },
              { value: 30, label: t("content.analytics.periods.d30", "30 dager") },
              { value: 90, label: t("content.analytics.periods.d90", "90 dager") },
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => setDays(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-none transition-all ${
                  days === opt.value
                    ? "bg-[#D4AF37] text-[#1C1C1C]"
                    : "text-stone-500 hover:text-stone-700"
                }`}
                data-testid={`button-period-${opt.value}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="panel-overview-cards">
        <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-published">
          <div className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-stone-100 flex items-center justify-center">
                <FileText size={16} className="text-stone-600" />
              </div>
            </div>
            <p className="text-2xl font-bold text-[#1C1C1C] tabular-nums" data-testid="text-published-count">
              {overview?.published || 0}
            </p>
            <p className="text-[11px] text-stone-500 mt-1">{t("content.analytics.cards.published", "Publiserte artikler")}</p>
            <p className="text-[10px] text-stone-500 mt-0.5">{t("content.analytics.cards.draftsCount", "{{count}} utkast", { count: overview?.drafts || 0 })}</p>
          </div>
        </div>

        <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-blog-views">
          <div className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-stone-100 flex items-center justify-center">
                <Eye size={16} className="text-stone-600" />
              </div>
              {overview?.dailyViews && (
                <MiniBarChart data={overview.dailyViews.map(d => d.views)} color="#78716c" height={28} />
              )}
            </div>
            <p className="text-2xl font-bold text-[#1C1C1C] tabular-nums" data-testid="text-blog-views">
              {(overview?.totalBlogViews || 0).toLocaleString("nb-NO")}
            </p>
            <p className="text-[11px] text-stone-500 mt-1">{t("content.analytics.cards.blogViews", "Bloggvisninger")}</p>
          </div>
        </div>

        <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-seo-score">
          <div className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className={`w-9 h-9 flex items-center justify-center ${scoreBg(overview?.avgSeoScore ?? null)}`}>
                <Target size={16} className={scoreColor(overview?.avgSeoScore ?? null)} />
              </div>
            </div>
            <p className={`text-2xl font-bold tabular-nums ${scoreColor(overview?.avgSeoScore ?? null)}`} data-testid="text-avg-seo">
              {overview?.avgSeoScore || 0}
              <span className="text-sm font-medium text-stone-500">/100</span>
            </p>
            <p className="text-[11px] text-stone-500 mt-1">{t("content.analytics.cards.avgSeo", "Gjennomsnittlig SEO-score")}</p>
          </div>
        </div>

        <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-ai-share">
          <div className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-stone-100 flex items-center justify-center">
                <Bot size={16} className="text-stone-600" />
              </div>
            </div>
            <p className="text-2xl font-bold text-[#1C1C1C] tabular-nums" data-testid="text-ai-share">
              {aiSharePercent.toFixed(1)}
              <span className="text-sm font-medium text-stone-500">%</span>
            </p>
            <p className="text-[11px] text-stone-500 mt-1">{t("content.analytics.cards.aiShare", "AI-trafikkandel")}</p>
            <p className="text-[10px] text-stone-500 mt-0.5">
              {t("content.analytics.cards.aiOf", "{{ai}} av {{total}}", { ai: (aiTraffic?.totalAiViews || 0).toLocaleString("nb-NO"), total: (aiTraffic?.totalViews || 0).toLocaleString("nb-NO") })}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-traffic-chart">
        <div className="px-6 py-4 border-b border-stone-100">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
              <BarChart3 size={16} className="text-[#D4AF37]" />
              {t("content.analytics.charts.trafficOverTime", "Bloggtrafikk over tid")}
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-stone-500">
              {Object.entries(TRAFFIC_COLORS).map(([type, color]) => (
                <span key={type} className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                  {type}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="px-6 py-5">
          <TrafficChart dailyViews={overview?.dailyViews || []} days={days} />
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-ai-traffic">
        <div className="px-6 py-4 border-b border-stone-100">
          <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
            <Bot size={16} className="text-[#D4AF37]" />
            {t("content.analytics.aiTraffic.title", "AI-trafikk")}
          </h3>
        </div>
        <div className="px-6 py-5">
          <div className="grid lg:grid-cols-3 gap-6">
            <div>
              <p className="text-xs font-medium text-stone-500 mb-2">{t("content.analytics.aiTraffic.daily", "Daglig AI-trafikk")}</p>
              <MiniBarChart
                data={(aiTraffic?.dailyAiTraffic || []).map(d => d.views)}
                color="#78716c"
                height={64}
              />
            </div>

            <div>
              <p className="text-xs font-medium text-stone-500 mb-3">{t("content.analytics.aiTraffic.platformDist", "Plattformfordeling")}</p>
              <div className="space-y-2">
                {(aiTraffic?.byPlatform || []).map(p => {
                  const totalP = (aiTraffic?.byPlatform || []).reduce((s, x) => s + x.count, 0) || 1;
                  return (
                    <div key={p.platform} className="space-y-0.5" data-testid={`platform-${p.platform}`}>
                      <div className="flex justify-between text-xs">
                        <span className="text-stone-700 font-medium">{p.platform}</span>
                        <span className="text-stone-500 tabular-nums">{p.count}</span>
                      </div>
                      <div className="bg-stone-100 rounded-full h-2">
                        <div
                          className="h-2 rounded-full transition-all"
                          style={{
                            width: `${(p.count / totalP) * 100}%`,
                            backgroundColor: PLATFORM_COLORS[p.platform] || "#9ca3af",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
                {(!aiTraffic?.byPlatform || aiTraffic.byPlatform.length === 0) && (
                  <p className="text-xs text-stone-500">{t("content.analytics.aiTraffic.noPlatform", "Ingen AI-plattformdata")}</p>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">{t("content.analytics.aiTraffic.conversionRate", "Konverteringsrate")}</p>
                <div className="space-y-2">
                  <div className="flex justify-between items-center" data-testid="text-ai-conversion">
                    <span className="text-xs text-stone-600">{t("content.analytics.aiTraffic.aiTrafficLabel", "AI-trafikk")}</span>
                    <span className="text-sm font-semibold text-stone-700">{aiTraffic?.aiConversionRate || "0"}%</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-stone-600">{t("content.analytics.aiTraffic.totalTraffic", "Total trafikk")}</span>
                    <span className="text-sm font-semibold text-stone-700">
                      {aiTraffic?.totalViews ? ((aiTraffic.totalConversions / aiTraffic.totalViews) * 100).toFixed(2) : "0"}%
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">{t("content.analytics.aiTraffic.topArticles", "Topp AI-artikler")}</p>
                <div className="space-y-1">
                  {(aiTraffic?.topArticles || []).slice(0, 5).map((a, i) => (
                    <div key={a.url} className="flex justify-between text-xs" data-testid={`ai-article-${i}`}>
                      <span className="text-stone-600 truncate max-w-[160px]">{a.url.replace("/blogg/", "")}</span>
                      <span className="text-stone-500 tabular-nums">{a.views}</span>
                    </div>
                  ))}
                  {(!aiTraffic?.topArticles || aiTraffic.topArticles.length === 0) && (
                    <p className="text-xs text-stone-500">{t("content.analytics.aiTraffic.noData", "Ingen data")}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-articles-table">
        <div className="px-6 py-4 border-b border-stone-100">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
              <TrendingUp size={16} className="text-[#D4AF37]" />
              {t("content.analytics.articles.title", "Artikkeloversikt")}
            </h3>
            {scores?.needsScoring && scores.needsScoring.length > 0 && (
              <span className="text-[10px] text-stone-500 bg-stone-50 px-2 py-0.5 rounded">
                {t("content.analytics.articles.notScored", "{{count}} ikke scoret", { count: scores.needsScoring.length })}
              </span>
            )}
          </div>
        </div>
        <div className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-articles" data-orb-id="orb-table-articles">
              <thead>
                <tr className="border-b border-stone-100">
                  <th className="text-left px-4 py-3"><SortHeader label={t("content.analytics.articles.cols.title", "Tittel")} field="title" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label={t("content.analytics.articles.cols.views", "Visninger")} field="views" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label={t("content.analytics.articles.cols.seo", "SEO")} field="seoScore" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label={t("content.analytics.articles.cols.lix", "LIX")} field="readabilityScore" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label={t("content.analytics.articles.cols.llm", "LLM")} field="llmScore" /></th>
                  <th className="text-right px-3 py-3 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {sortedArticles.map(article => (
                  <Fragment key={article.id}>
                    <tr
                      className="border-b border-stone-100 hover:bg-stone-50 cursor-pointer transition-colors"
                      onClick={() => setExpandedArticle(expandedArticle === article.slug ? null : article.slug)}
                      data-testid={`row-article-${article.id}`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[#1C1C1C] font-medium text-xs line-clamp-1">{article.title}</span>
                          {article.refreshedAt && (
                            <span className="inline-flex items-center text-[9px] px-1 py-0.5 rounded bg-[#D4AF37]/10 text-[#D4AF37] shrink-0" data-testid={`badge-refreshed-${article.id}`}>
                              <RotateCcw size={8} className="mr-0.5" />
                              {article.refreshCount || 1}x
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-right px-3 py-3 tabular-nums text-xs text-stone-600">
                        {(article.views || 0).toLocaleString("nb-NO")}
                      </td>
                      <td className="text-right px-3 py-3">
                        <span className={`text-xs font-semibold tabular-nums ${scoreColor(article.seoScore)}`}>
                          {article.seoScore ?? "—"}
                        </span>
                      </td>
                      <td className="text-right px-3 py-3">
                        <span className={`text-xs font-semibold tabular-nums ${scoreColor(article.readabilityScore)}`}>
                          {article.readabilityScore ?? "—"}
                        </span>
                      </td>
                      <td className="text-right px-3 py-3">
                        <span className={`text-xs font-semibold tabular-nums ${scoreColor(article.llmScore)}`}>
                          {article.llmScore ?? "—"}
                        </span>
                      </td>
                      <td className="text-right px-3 py-3">
                        {expandedArticle === article.slug ? (
                          <ChevronUp size={14} className="text-stone-500" />
                        ) : (
                          <ChevronDown size={14} className="text-stone-500" />
                        )}
                      </td>
                    </tr>
                    {expandedArticle === article.slug && (
                      <tr>
                        <td colSpan={6}>
                          <ExpandedArticleDetail slug={article.slug} days={days} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {sortedArticles.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-stone-500 text-xs">
                      {t("content.analytics.articles.empty", "Ingen scorede artikler funnet")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-category-performance">
        <div className="px-6 py-4 border-b border-stone-100">
          <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
            <BarChart3 size={16} className="text-[#D4AF37]" />
            {t("content.analytics.categoryPerf.title", "Kategoriytelse")}
          </h3>
        </div>
        <div className="px-6 py-5">
          <div className="space-y-3">
            {(catPerf?.categories || []).filter(c => c.articleCount > 0).map(cat => {
              const maxArticles = Math.max(...(catPerf?.categories || []).map(c => c.articleCount), 1);
              return (
                <div key={cat.id} className="space-y-1" data-testid={`category-${cat.id}`}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-700 font-medium">{cat.name}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-stone-500">{t("content.analytics.categoryPerf.articlesCount", "{{count}} artikler", { count: cat.articleCount })}</span>
                      <span className={`font-semibold ${scoreColor(cat.avgSeoScore)}`}>{t("content.analytics.categoryPerf.seo", "SEO:")} {cat.avgSeoScore}</span>
                      <span className={`font-semibold ${scoreColor(cat.avgLlmScore)}`}>{t("content.analytics.categoryPerf.llm", "LLM:")} {cat.avgLlmScore}</span>
                    </div>
                  </div>
                  <div className="bg-stone-100 rounded-full h-2.5">
                    <div
                      className="h-2.5 rounded-full bg-[#D4AF37] transition-all"
                      style={{ width: `${(cat.articleCount / maxArticles) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {(!catPerf?.categories || catPerf.categories.filter(c => c.articleCount > 0).length === 0) && (
              <p className="text-xs text-stone-500 text-center py-4">{t("content.analytics.categoryPerf.empty", "Ingen kategorier med publiserte artikler")}</p>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-score-all">
        <div className="py-5 px-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-[#1C1C1C]">{t("content.analytics.scoreAll.title", "Scor alle artikler")}</p>
              <p className="text-xs text-stone-500 mt-0.5">
                {t("content.analytics.scoreAll.subtitle", "Oppdater SEO, LIX og LLM-score for alle publiserte artikler")}
              </p>
            </div>
            <button
              onClick={() => scoreAllMutation.mutate()}
              disabled={scoreAllMutation.isPending}
              className="border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-none px-4 py-2 text-sm font-medium inline-flex items-center disabled:opacity-50"
              data-testid="button-score-all"
            >
              {scoreAllMutation.isPending ? (
                <>
                  <Loader2 size={14} className="animate-spin mr-1.5" />
                  {t("content.analytics.scoreAll.scoring", "Scorer...")}
                </>
              ) : scoreAllMutation.isSuccess ? (
                <>
                  <CheckCircle2 size={14} className="mr-1.5 text-[#D4AF37]" />
                  {t("content.analytics.scoreAll.done", "{{scored}}/{{total}} scoret", { scored: scoreAllMutation.data?.scored, total: scoreAllMutation.data?.total })}
                </>
              ) : (
                <>
                  <RefreshCw size={14} className="mr-1.5" />
                  {t("content.analytics.scoreAll.cta", "Scor alle artikler")}
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <AiCitationPanel />
      <CannibalizationPanel />
      <ContentHealthSection />
      <KeywordRevenueSection />
      <RefreshedArticlesSection />
      <ImprovementCandidatesSection />
      <MonthlyReportSection />
    </div>
  );
}
