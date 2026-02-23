import { useState, useMemo, Fragment } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  BarChart3,
  TrendingUp,
  Eye,
  Bot,
  Target,
  FileText,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface OverviewData {
  published: number;
  drafts: number;
  avgSeoScore: number;
  avgReadabilityScore: number;
  avgLlmScore: number;
  totalBlogViews: number;
  trafficBreakdown: { type: string; count: number }[];
  dailyViews: { date: string; views: number }[];
  topArticles: { url: string; views: number }[];
  publishVelocity: { week: string; count: number }[];
}

interface AiTrafficData {
  dailyAiTraffic: { date: string; views: number }[];
  byPlatform: { platform: string; count: number }[];
  topArticles: { url: string; views: number }[];
  totalAiViews: number;
  totalViews: number;
  aiSharePercent: string;
  aiConversions: number;
  totalConversions: number;
  aiConversionRate: string;
}

interface ScoredArticle {
  id: string;
  title: string;
  slug: string;
  seoScore: number | null;
  readabilityScore: number | null;
  llmScore: number | null;
  lastScoredAt: string | null;
  publishedAt: string | null;
  views: number | null;
}

interface ScoresOverview {
  scored: ScoredArticle[];
  needsScoring: { id: string; title: string; slug: string }[];
}

interface CategoryPerf {
  categories: {
    id: string;
    name: string;
    slug: string;
    articleCount: number;
    avgSeoScore: number;
    avgLlmScore: number;
  }[];
}

interface ArticleDetail {
  dailyViews: { date: string; views: number }[];
  trafficBreakdown: { type: string; count: number }[];
  referrers: { referrer: string; count: number }[];
  totalViews: number;
  previousPeriodViews: number;
  growthPercent: string | null;
}

type SortKey = "title" | "views" | "seoScore" | "readabilityScore" | "llmScore" | "growth";

const TRAFFIC_COLORS: Record<string, string> = {
  ai_search: "#8b5cf6",
  organic: "#22c55e",
  social: "#3b82f6",
  direct: "#f59e0b",
  referral: "#ec4899",
};

const PLATFORM_COLORS: Record<string, string> = {
  ChatGPT: "#10a37f",
  Perplexity: "#1a73e8",
  Claude: "#d97706",
  Gemini: "#4285f4",
  Copilot: "#0078d4",
  "Meta AI": "#0668e1",
  DeepSeek: "#5b6abf",
  Other: "#9ca3af",
};

function scoreColor(score: number | null): string {
  if (score === null) return "text-stone-400";
  if (score >= 80) return "text-emerald-600";
  if (score >= 50) return "text-amber-600";
  return "text-red-500";
}

function scoreBg(score: number | null): string {
  if (score === null) return "bg-stone-100";
  if (score >= 80) return "bg-emerald-50";
  if (score >= 50) return "bg-amber-50";
  return "bg-red-50";
}

function MiniBarChart({ data, color = "#8b5cf6", height = 40 }: { data: number[]; color?: string; height?: number }) {
  if (!data.length) return null;
  const max = Math.max(...data, 1);
  const barWidth = Math.max(2, Math.min(8, 200 / data.length));
  return (
    <div className="flex items-end gap-px" style={{ height }} data-testid="chart-mini-bar">
      {data.map((v, i) => (
        <div
          key={i}
          style={{
            width: barWidth,
            height: `${(v / max) * 100}%`,
            backgroundColor: color,
            minHeight: v > 0 ? 2 : 0,
          }}
          className="rounded-t-sm opacity-80"
        />
      ))}
    </div>
  );
}

function TrafficChart({ dailyViews, days }: { dailyViews: { date: string; views: number }[]; days: number }) {
  const filtered = dailyViews.slice(-days);
  if (!filtered.length) {
    return <div className="text-center text-stone-400 py-8 text-sm">Ingen data for perioden</div>;
  }
  const max = Math.max(...filtered.map(d => d.views), 1);
  const barWidth = Math.max(4, Math.min(24, (100 / filtered.length)));
  return (
    <div className="flex items-end gap-1 h-48 px-2" data-testid="chart-traffic">
      {filtered.map((d, i) => (
        <div key={i} className="flex flex-col items-center flex-1 min-w-0 group relative">
          <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-stone-800 text-white text-[10px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-10">
            {d.date}: {d.views} visninger
          </div>
          <div
            className="w-full rounded-t-sm transition-all bg-violet-500 hover:bg-violet-600"
            style={{ height: `${(d.views / max) * 100}%`, minHeight: d.views > 0 ? 2 : 0 }}
          />
          {filtered.length <= 31 && i % Math.ceil(filtered.length / 7) === 0 && (
            <span className="text-[9px] text-stone-400 mt-1 truncate w-full text-center">
              {d.date.slice(5)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function ExpandedArticleDetail({ slug, days }: { slug: string; days: number }) {
  const { data, isLoading } = useQuery<ArticleDetail>({
    queryKey: ["article-detail", slug, days],
    queryFn: () => apiRequest<ArticleDetail>(`/api/content-analytics/article/${slug}?days=${days}`),
  });

  if (isLoading) return <div className="p-4 text-sm text-stone-400">Laster...</div>;
  if (!data) return null;

  return (
    <div className="p-4 bg-stone-50 border-t border-stone-100 space-y-4" data-testid={`detail-${slug}`}>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Daglig trafikk</p>
          <MiniBarChart data={data.dailyViews.map(d => d.views)} color="#8b5cf6" height={48} />
        </div>
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Trafikkfordeling</p>
          <div className="space-y-1">
            {data.trafficBreakdown.map(t => {
              const total = data.trafficBreakdown.reduce((s, x) => s + x.count, 0) || 1;
              return (
                <div key={t.type} className="flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TRAFFIC_COLORS[t.type] || "#9ca3af" }} />
                  <span className="text-stone-600 w-16">{t.type}</span>
                  <div className="flex-1 bg-stone-200 rounded-full h-1.5">
                    <div className="h-1.5 rounded-full" style={{ width: `${(t.count / total) * 100}%`, backgroundColor: TRAFFIC_COLORS[t.type] || "#9ca3af" }} />
                  </div>
                  <span className="text-stone-500 tabular-nums">{t.count}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {data.referrers.length > 0 && (
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Topp referansesider</p>
          <div className="space-y-1">
            {data.referrers.slice(0, 5).map(r => (
              <div key={r.referrer} className="flex justify-between text-xs">
                <span className="text-stone-600 truncate max-w-[200px]">{r.referrer}</span>
                <span className="text-stone-500 tabular-nums">{r.count}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ContentAnalyticsTab() {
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
      className="flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-800 transition-colors"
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
            <div key={i} className="h-28 bg-stone-200 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-stone-200 rounded-lg" />
        <div className="h-48 bg-stone-200 rounded-lg" />
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="content-analytics-tab">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Innholdsanalyse</h2>
          <p className="text-xs text-stone-400 mt-0.5">Siste {days} dager</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60 rounded">
            {[
              { value: 7, label: "7 dager" },
              { value: 30, label: "30 dager" },
              { value: 90, label: "90 dager" },
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => setDays(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-all ${
                  days === opt.value
                    ? "bg-white text-stone-900 shadow-sm border border-stone-200/80"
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

      {/* Section 1: Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="panel-overview-cards">
        <Card className="shadow-sm" data-testid="card-published">
          <CardContent className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-blue-50 rounded-lg flex items-center justify-center">
                <FileText size={16} className="text-blue-600" />
              </div>
            </div>
            <p className="text-2xl font-bold text-stone-900 tabular-nums" data-testid="text-published-count">
              {overview?.published || 0}
            </p>
            <p className="text-[11px] text-stone-500 mt-1">Publiserte artikler</p>
            <p className="text-[10px] text-stone-400 mt-0.5">{overview?.drafts || 0} utkast</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm" data-testid="card-blog-views">
          <CardContent className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-violet-50 rounded-lg flex items-center justify-center">
                <Eye size={16} className="text-violet-600" />
              </div>
              {overview?.dailyViews && (
                <MiniBarChart data={overview.dailyViews.map(d => d.views)} color="#8b5cf6" height={28} />
              )}
            </div>
            <p className="text-2xl font-bold text-stone-900 tabular-nums" data-testid="text-blog-views">
              {(overview?.totalBlogViews || 0).toLocaleString("nb-NO")}
            </p>
            <p className="text-[11px] text-stone-500 mt-1">Bloggvisninger</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm" data-testid="card-seo-score">
          <CardContent className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${scoreBg(overview?.avgSeoScore ?? null)}`}>
                <Target size={16} className={scoreColor(overview?.avgSeoScore ?? null)} />
              </div>
            </div>
            <p className={`text-2xl font-bold tabular-nums ${scoreColor(overview?.avgSeoScore ?? null)}`} data-testid="text-avg-seo">
              {overview?.avgSeoScore || 0}
              <span className="text-sm font-medium text-stone-400">/100</span>
            </p>
            <p className="text-[11px] text-stone-500 mt-1">Gjennomsnittlig SEO-score</p>
          </CardContent>
        </Card>

        <Card className="shadow-sm" data-testid="card-ai-share">
          <CardContent className="pt-5 pb-4 px-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 bg-purple-50 rounded-lg flex items-center justify-center">
                <Bot size={16} className="text-purple-600" />
              </div>
            </div>
            <p className="text-2xl font-bold text-stone-900 tabular-nums" data-testid="text-ai-share">
              {aiSharePercent.toFixed(1)}
              <span className="text-sm font-medium text-stone-400">%</span>
            </p>
            <p className="text-[11px] text-stone-500 mt-1">AI-trafikkandel</p>
            <p className="text-[10px] text-stone-400 mt-0.5">
              {(aiTraffic?.totalAiViews || 0).toLocaleString("nb-NO")} av {(aiTraffic?.totalViews || 0).toLocaleString("nb-NO")}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Section 2: Traffic Chart */}
      <Card className="shadow-sm" data-testid="panel-traffic-chart">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold text-stone-900 flex items-center gap-2">
              <BarChart3 size={16} className="text-stone-500" />
              Bloggtrafikk over tid
            </CardTitle>
            <div className="flex items-center gap-3 text-[11px] text-stone-500">
              {Object.entries(TRAFFIC_COLORS).map(([type, color]) => (
                <span key={type} className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                  {type}
                </span>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <TrafficChart dailyViews={overview?.dailyViews || []} days={days} />
        </CardContent>
      </Card>

      {/* Section 3: AI Traffic Panel */}
      <Card className="shadow-sm" data-testid="panel-ai-traffic">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-stone-900 flex items-center gap-2">
            <Bot size={16} className="text-purple-600" />
            AI-trafikk
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid lg:grid-cols-3 gap-6">
            <div>
              <p className="text-xs font-medium text-stone-500 mb-2">Daglig AI-trafikk</p>
              <MiniBarChart
                data={(aiTraffic?.dailyAiTraffic || []).map(d => d.views)}
                color="#8b5cf6"
                height={64}
              />
            </div>

            <div>
              <p className="text-xs font-medium text-stone-500 mb-3">Plattformfordeling</p>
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
                  <p className="text-xs text-stone-400">Ingen AI-plattformdata</p>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Konverteringsrate</p>
                <div className="space-y-2">
                  <div className="flex justify-between items-center" data-testid="text-ai-conversion">
                    <span className="text-xs text-stone-600">AI-trafikk</span>
                    <span className="text-sm font-semibold text-purple-600">{aiTraffic?.aiConversionRate || "0"}%</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-stone-600">Total trafikk</span>
                    <span className="text-sm font-semibold text-stone-700">
                      {aiTraffic?.totalViews ? ((aiTraffic.totalConversions / aiTraffic.totalViews) * 100).toFixed(2) : "0"}%
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Topp AI-artikler</p>
                <div className="space-y-1">
                  {(aiTraffic?.topArticles || []).slice(0, 5).map((a, i) => (
                    <div key={a.url} className="flex justify-between text-xs" data-testid={`ai-article-${i}`}>
                      <span className="text-stone-600 truncate max-w-[160px]">{a.url.replace("/blogg/", "")}</span>
                      <span className="text-stone-500 tabular-nums">{a.views}</span>
                    </div>
                  ))}
                  {(!aiTraffic?.topArticles || aiTraffic.topArticles.length === 0) && (
                    <p className="text-xs text-stone-400">Ingen data</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 4: Top Articles Table */}
      <Card className="shadow-sm" data-testid="panel-articles-table">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold text-stone-900 flex items-center gap-2">
              <TrendingUp size={16} className="text-stone-500" />
              Artikkeloversikt
            </CardTitle>
            {scores?.needsScoring && scores.needsScoring.length > 0 && (
              <span className="text-[10px] text-amber-600 bg-amber-50 px-2 py-0.5 rounded">
                {scores.needsScoring.length} ikke scoret
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-articles">
              <thead>
                <tr className="border-b border-stone-100">
                  <th className="text-left px-4 py-3"><SortHeader label="Tittel" field="title" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label="Visninger" field="views" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label="SEO" field="seoScore" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label="LIX" field="readabilityScore" /></th>
                  <th className="text-right px-3 py-3"><SortHeader label="LLM" field="llmScore" /></th>
                  <th className="text-right px-3 py-3 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {sortedArticles.map(article => (
                  <Fragment key={article.id}>
                    <tr
                      className="border-b border-stone-50 hover:bg-stone-50 cursor-pointer transition-colors"
                      onClick={() => setExpandedArticle(expandedArticle === article.slug ? null : article.slug)}
                      data-testid={`row-article-${article.id}`}
                    >
                      <td className="px-4 py-3">
                        <span className="text-stone-800 font-medium text-xs line-clamp-1">{article.title}</span>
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
                          <ChevronUp size={14} className="text-stone-400" />
                        ) : (
                          <ChevronDown size={14} className="text-stone-400" />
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
                    <td colSpan={6} className="text-center py-8 text-stone-400 text-xs">
                      Ingen scorede artikler funnet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Section 5: Category Performance */}
      <Card className="shadow-sm" data-testid="panel-category-performance">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-stone-900 flex items-center gap-2">
            <BarChart3 size={16} className="text-stone-500" />
            Kategoriytelse
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {(catPerf?.categories || []).filter(c => c.articleCount > 0).map(cat => {
              const maxArticles = Math.max(...(catPerf?.categories || []).map(c => c.articleCount), 1);
              return (
                <div key={cat.id} className="space-y-1" data-testid={`category-${cat.id}`}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-700 font-medium">{cat.name}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-stone-500">{cat.articleCount} artikler</span>
                      <span className={`font-semibold ${scoreColor(cat.avgSeoScore)}`}>SEO: {cat.avgSeoScore}</span>
                      <span className={`font-semibold ${scoreColor(cat.avgLlmScore)}`}>LLM: {cat.avgLlmScore}</span>
                    </div>
                  </div>
                  <div className="bg-stone-100 rounded-full h-2.5">
                    <div
                      className="h-2.5 rounded-full bg-blue-500 transition-all"
                      style={{ width: `${(cat.articleCount / maxArticles) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {(!catPerf?.categories || catPerf.categories.filter(c => c.articleCount > 0).length === 0) && (
              <p className="text-xs text-stone-400 text-center py-4">Ingen kategorier med publiserte artikler</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 6: Score All Button */}
      <Card className="shadow-sm" data-testid="panel-score-all">
        <CardContent className="py-5 px-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-stone-900">Scor alle artikler</p>
              <p className="text-xs text-stone-400 mt-0.5">
                Oppdater SEO, LIX og LLM-score for alle publiserte artikler
              </p>
            </div>
            <Button
              onClick={() => scoreAllMutation.mutate()}
              disabled={scoreAllMutation.isPending}
              variant="outline"
              size="sm"
              data-testid="button-score-all"
            >
              {scoreAllMutation.isPending ? (
                <>
                  <Loader2 size={14} className="animate-spin mr-1.5" />
                  Scorer...
                </>
              ) : scoreAllMutation.isSuccess ? (
                <>
                  <CheckCircle2 size={14} className="mr-1.5 text-emerald-600" />
                  {scoreAllMutation.data?.scored}/{scoreAllMutation.data?.total} scoret
                </>
              ) : (
                <>
                  <RefreshCw size={14} className="mr-1.5" />
                  Scor alle artikler
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}