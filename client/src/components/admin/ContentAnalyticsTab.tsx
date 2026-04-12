import { useState, useMemo, Fragment } from "react";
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
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  AlertTriangle,
  Calendar,
  Lightbulb,
  Trophy,
  ArrowRight,
  ThumbsUp,
  Wrench,
  Flag,
  RotateCcw,
  Clock,
} from "lucide-react";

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
  refreshedAt: string | null;
  refreshCount: number | null;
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
  ai_search: "#78716c",
  organic: "#22c55e",
  social: "#a8a29e",
  direct: "#D4AF37",
  referral: "#57534e",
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
  if (score === null) return "text-stone-500";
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

function MiniBarChart({ data, color = "#78716c", height = 40 }: { data: number[]; color?: string; height?: number }) {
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
    return <div className="text-center text-stone-500 py-8 text-sm">Ingen data for perioden</div>;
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
            className="w-full rounded-t-sm transition-all bg-stone-500 hover:bg-stone-600"
            style={{ height: `${(d.views / max) * 100}%`, minHeight: d.views > 0 ? 2 : 0 }}
          />
          {filtered.length <= 31 && i % Math.ceil(filtered.length / 7) === 0 && (
            <span className="text-[9px] text-stone-500 mt-1 truncate w-full text-center">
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

  if (isLoading) return <div className="p-4 text-sm text-stone-500">Laster...</div>;
  if (!data) return null;

  return (
    <div className="p-4 bg-stone-50 border-t border-stone-100 space-y-4" data-testid={`detail-${slug}`}>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-medium text-stone-500 mb-2">Daglig trafikk</p>
          <MiniBarChart data={data.dailyViews.map(d => d.views)} color="#78716c" height={48} />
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

interface KeywordRevenue {
  keyword: string;
  position: number | null;
  searchVolume: number | null;
  url: string | null;
  articleTitle: string | null;
  traffic: number;
  conversions: number;
  revenue: number;
  roi: number | null;
}

function KeywordRevenueSection() {
  const { data: keywords, isLoading } = useQuery<KeywordRevenue[]>({
    queryKey: ["keyword-revenue"],
    queryFn: () => apiRequest("/api/content-analytics/keyword-revenue?days=90"),
  });

  if (isLoading) return <div className="bg-white border border-stone-200 overflow-hidden"><div className="px-6 py-5"><Loader2 className="animate-spin mx-auto" /></div></div>;
  if (!keywords || keywords.length === 0) return null;

  const totalRevenue = keywords.reduce((s, k) => s + k.revenue, 0);
  const topConverting = keywords.filter(k => k.conversions > 0);

  return (
    <div className="bg-white border border-stone-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-stone-100">
        <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
          <Trophy size={18} className="text-[#D4AF37]" />
          Søkeord → Inntekt
        </h3>
      </div>
      <div className="px-6 py-5 space-y-4">
        <div className="flex gap-4 text-sm">
          <div className="bg-white border border-stone-200 px-4 py-2">
            <p className="text-xs text-stone-500">Sporede søkeord</p>
            <p className="text-lg font-bold text-[#1C1C1C]" data-testid="text-tracked-keywords">{keywords.length}</p>
          </div>
          <div className="bg-white border border-stone-200 px-4 py-2">
            <p className="text-xs text-stone-500">Konverterende søkeord</p>
            <p className="text-lg font-bold text-[#1C1C1C]" data-testid="text-converting-keywords">{topConverting.length}</p>
          </div>
          <div className="bg-white border border-stone-200 px-4 py-2">
            <p className="text-xs text-stone-500">Total inntekt (90d)</p>
            <p className="text-lg font-bold text-[#1C1C1C]" data-testid="text-keyword-total-revenue">{totalRevenue.toLocaleString("nb-NO")} kr</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-100 text-left">
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium">Søkeord</th>
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium text-center">Posisjon</th>
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium text-right">Volum</th>
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium text-right">Trafikk</th>
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium text-right">Konv.</th>
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium text-right">Inntekt</th>
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium text-right">Konv.%</th>
              </tr>
            </thead>
            <tbody>
              {keywords.slice(0, 20).map((kw, i) => (
                <tr key={i} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-keyword-revenue-${i}`}>
                  <td className="py-2">
                    <div>
                      <span className="font-medium text-[#1C1C1C]">{kw.keyword}</span>
                      {kw.articleTitle && (
                        <p className="text-xs text-stone-400 truncate max-w-[250px]">{kw.articleTitle}</p>
                      )}
                    </div>
                  </td>
                  <td className="py-2 text-center">
                    {kw.position ? (
                      <span className={`inline-flex items-center justify-center w-8 h-6 rounded text-xs font-bold ${
                        kw.position <= 3 ? "bg-green-100 text-green-800" :
                        kw.position <= 10 ? "bg-green-50 text-green-700" :
                        kw.position <= 30 ? "bg-yellow-50 text-yellow-700" :
                        "bg-red-50 text-red-700"
                      }`}>
                        {kw.position}
                      </span>
                    ) : (
                      <span className="text-stone-300">—</span>
                    )}
                  </td>
                  <td className="py-2 text-right text-stone-600">{kw.searchVolume?.toLocaleString("nb-NO") || "—"}</td>
                  <td className="py-2 text-right text-stone-600">{kw.traffic || "—"}</td>
                  <td className="py-2 text-right">
                    {kw.conversions > 0 ? (
                      <span className="text-green-700 font-medium">{kw.conversions}</span>
                    ) : (
                      <span className="text-stone-300">0</span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {kw.revenue > 0 ? (
                      <span className="text-green-700 font-bold">{kw.revenue.toLocaleString("nb-NO")} kr</span>
                    ) : (
                      <span className="text-stone-300">0</span>
                    )}
                  </td>
                  <td className="py-2 text-right text-stone-600">
                    {kw.roi !== null ? `${kw.roi}%` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {keywords.length > 20 && (
          <p className="text-xs text-stone-400 text-center">Viser topp 20 av {keywords.length} søkeord</p>
        )}
      </div>
    </div>
  );
}

interface HealthMetric {
  label: string;
  value: number;
  max: number;
  unit: string;
  color: string;
}

function ContentHealthSection() {
  const { data: overview } = useQuery<OverviewData>({
    queryKey: ["content-analytics-overview", 30],
    queryFn: () => apiRequest("/api/content-analytics/overview?days=30"),
  });

  const { data: scores } = useQuery<ScoresOverview>({
    queryKey: ["content-analytics-scores"],
    queryFn: () => apiRequest("/api/content-analytics/scores-overview"),
  });

  const { data: aiTraffic } = useQuery<AiTrafficData>({
    queryKey: ["content-analytics-ai", 30],
    queryFn: () => apiRequest("/api/content-analytics/ai-traffic?days=30"),
  });

  const { data: keywords } = useQuery<KeywordRevenue[]>({
    queryKey: ["content-analytics-keyword-revenue"],
    queryFn: () => apiRequest("/api/content-analytics/keyword-revenue?days=90"),
  });

  if (!overview) return null;

  const published = overview.published || 0;
  const scored = scores?.scored || [];
  const avgSeo = overview.avgSeoScore || 0;

  const top10Count = scored.filter(a => a.seoScore && a.seoScore >= 70).length;
  const top10Pct = published > 0 ? Math.round((top10Count / published) * 100) : 0;

  const organicViews = overview.trafficBreakdown?.find(t => t.type === "organic")?.count || 0;
  const totalViews = overview.totalBlogViews || 1;
  const organicPct = Math.round((organicViews / totalViews) * 100);

  const aiPct = aiTraffic ? parseFloat(aiTraffic.aiSharePercent) : 0;
  const aiConvRate = aiTraffic ? parseFloat(aiTraffic.aiConversionRate) : 0;

  const convertingKeywords = keywords?.filter(k => k.conversions > 0).length || 0;
  const trackedKeywords = keywords?.length || 1;
  const kwConvPct = Math.round((convertingKeywords / trackedKeywords) * 100);

  const healthScore = Math.round(
    (avgSeo * 0.25) +
    (top10Pct * 0.2) +
    (organicPct * 0.2) +
    (kwConvPct * 0.15) +
    (Math.min(aiPct * 5, 100) * 0.1) +
    (Math.min(published * 5, 100) * 0.1)
  );

  const metrics: HealthMetric[] = [
    { label: "Gjennomsnitt SEO-score", value: Math.round(avgSeo), max: 100, unit: "/100", color: avgSeo >= 70 ? "text-green-700" : avgSeo >= 50 ? "text-yellow-700" : "text-red-700" },
    { label: "Artikler med sterk SEO (≥70)", value: top10Pct, max: 100, unit: "%", color: top10Pct >= 60 ? "text-green-700" : top10Pct >= 30 ? "text-yellow-700" : "text-red-700" },
    { label: "Organisk trafikk", value: organicPct, max: 100, unit: "%", color: organicPct >= 40 ? "text-green-700" : organicPct >= 20 ? "text-yellow-700" : "text-red-700" },
    { label: "Konverterende søkeord", value: kwConvPct, max: 100, unit: "%", color: kwConvPct >= 20 ? "text-green-700" : kwConvPct >= 5 ? "text-yellow-700" : "text-red-700" },
    { label: "AI-søk synlighet", value: Math.round(aiPct), max: 100, unit: "%", color: aiPct >= 5 ? "text-green-700" : aiPct >= 1 ? "text-yellow-700" : "text-red-700" },
    { label: "Publiserte artikler", value: published, max: 50, unit: "", color: published >= 20 ? "text-green-700" : published >= 10 ? "text-yellow-700" : "text-red-700" },
  ];

  const hsScoreColor = healthScore >= 70 ? "text-green-600" : healthScore >= 40 ? "text-yellow-600" : "text-red-600";
  const hsScoreBg = healthScore >= 70 ? "bg-green-50" : healthScore >= 40 ? "bg-yellow-50" : "bg-red-50";

  return (
    <div className="bg-white border border-stone-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-stone-100">
        <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
          <Target size={18} className="text-[#D4AF37]" />
          Innholdssirkelens helse
        </h3>
      </div>
      <div className="px-6 py-5 space-y-4">
        <div className="flex items-center gap-6">
          <div className={`${hsScoreBg} p-4 text-center min-w-[100px]`}>
            <p className={`text-3xl font-black ${hsScoreColor}`} data-testid="text-health-score">{healthScore}</p>
            <p className="text-xs text-stone-500 mt-1">Helsescore</p>
          </div>
          <div className="flex-1 grid grid-cols-2 md:grid-cols-3 gap-3">
            {metrics.map((m, i) => (
              <div key={i} className="bg-stone-50 p-3" data-testid={`card-health-metric-${i}`}>
                <p className="text-xs text-stone-500">{m.label}</p>
                <p className={`text-lg font-bold ${m.color}`}>
                  {m.value}{m.unit}
                </p>
                <div className="w-full bg-stone-200 rounded-full h-1.5 mt-1">
                  <div
                    className={`h-1.5 rounded-full ${
                      m.color.includes("green") ? "bg-green-500" :
                      m.color.includes("yellow") ? "bg-yellow-500" : "bg-red-500"
                    }`}
                    style={{ width: `${Math.min((m.value / m.max) * 100, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {aiPct > 0 && (
          <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 p-3 flex items-center gap-3">
            <Bot size={18} className="text-[#D4AF37]" />
            <div className="text-sm">
              <span className="font-medium text-[#1C1C1C]">{aiPct.toFixed(1)}%</span>
              <span className="text-stone-600"> av trafikken kommer fra AI-søkemotorer</span>
              {aiConvRate > 0 && (
                <span className="text-stone-600"> med {aiConvRate.toFixed(1)}% konverteringsrate</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ImprovementCandidatesSection() {
  const [selectedArticle, setSelectedArticle] = useState<string | null>(null);

  const { data: candidates, isLoading, error: candidatesError } = useQuery<any[]>({
    queryKey: ["/api/content-analytics/improvement-candidates", 30],
    queryFn: () => apiRequest<any[]>("/api/content-analytics/improvement-candidates?days=30"),
  });

  const improveMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest<any>("/api/content-analytics/ai-improve", {
        method: "POST",
        body: JSON.stringify({ articleId }),
      }),
  });

  const priorityColor = (p: string) =>
    p === "Høy" ? "text-red-600 bg-red-50" : p === "Medium" ? "text-amber-600 bg-amber-50" : "text-stone-500 bg-stone-50";

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-improvement-candidates">
      <div className="px-6 py-4 border-b border-stone-100">
        <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
          <Sparkles size={16} className="text-[#D4AF37]" />
          AI-forbedringsmotor
        </h3>
      </div>
      <div className="px-6 py-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={20} className="animate-spin text-stone-500" />
          </div>
        ) : candidatesError ? (
          <p className="text-sm text-red-500 py-4 text-center" data-testid="text-improvement-error">Kunne ikke hente forbedringskandidater</p>
        ) : !candidates || candidates.length === 0 ? (
          <p className="text-sm text-stone-500 py-4 text-center">Ingen forbedringskandidater funnet. Alle artikler scorer bra!</p>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-stone-500 mb-3">
              Artikler som trenger forbedring, sortert etter prioritet ({candidates.length} funnet)
            </p>
            {candidates.slice(0, 10).map((article: any) => (
              <div key={article.id} className="border border-stone-100 overflow-hidden">
                <button
                  className="w-full text-left p-3 hover:bg-stone-50 transition-colors"
                  onClick={() => setSelectedArticle(selectedArticle === article.id ? null : article.id)}
                  data-testid={`button-improvement-${article.id}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-medium text-[#1C1C1C] truncate">{article.title}</h4>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {article.issues?.map((issue: string, i: number) => (
                          <span key={i} className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                            <AlertTriangle size={10} className="mr-0.5" />
                            {issue}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex gap-1.5 text-[10px]">
                        <span className={`px-1.5 py-0.5 rounded ${(article.seoScore || 0) >= 80 ? "bg-emerald-50 text-emerald-700" : (article.seoScore || 0) >= 50 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                          SEO {article.seoScore || 0}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded ${(article.llmScore || 0) >= 80 ? "bg-emerald-50 text-emerald-700" : (article.llmScore || 0) >= 50 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                          LLM {article.llmScore || 0}
                        </span>
                      </div>
                      {selectedArticle === article.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </div>
                  </div>
                </button>

                {selectedArticle === article.id && (
                  <div className="border-t border-stone-100 p-3 bg-stone-50/50">
                    {improveMutation.isPending && improveMutation.variables === article.id ? (
                      <div className="flex items-center justify-center py-6">
                        <Loader2 size={16} className="animate-spin text-[#D4AF37] mr-2" />
                        <span className="text-sm text-stone-500">Analyserer med AI...</span>
                      </div>
                    ) : improveMutation.isSuccess && improveMutation.variables === article.id ? (
                      <div className="space-y-3">
                        {improveMutation.data?.summary && (
                          <p className="text-xs text-stone-600 bg-white p-2 rounded border border-stone-100">{improveMutation.data.summary}</p>
                        )}
                        <div className="space-y-2">
                          {improveMutation.data?.suggestions?.map((s: any, i: number) => (
                            <div key={i} className="bg-white border border-stone-100 p-2.5">
                              <div className="flex items-center gap-2 mb-1">
                                <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${priorityColor(s.priority)}`}>
                                  {s.priority}
                                </span>
                                <span className="text-[10px] text-stone-500">{s.category}</span>
                              </div>
                              <h5 className="text-xs font-medium text-[#1C1C1C]">{s.title}</h5>
                              <p className="text-[11px] text-stone-500 mt-0.5">{s.description}</p>
                              {s.expectedImpact && (
                                <p className="text-[10px] text-emerald-600 mt-1 flex items-center gap-1">
                                  <TrendingUp size={10} /> {s.expectedImpact}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-3">
                        {improveMutation.isError && improveMutation.variables === article.id && (
                          <p className="text-xs text-red-500 mb-2">Kunne ikke generere forslag. Prøv igjen.</p>
                        )}
                        <p className="text-xs text-stone-500 mb-2">Bruk AI til å generere forbedringsforslag</p>
                        <button
                          onClick={() => improveMutation.mutate(article.id)}
                          className="border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-lg px-4 py-2 text-sm font-medium inline-flex items-center"
                          data-testid={`button-ai-improve-${article.id}`}
                        >
                          <Sparkles size={12} className="mr-1.5" />
                          Generer forbedringsforslag
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MonthlyReportSection() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());

  const { data: report, isLoading, error: reportError } = useQuery<any>({
    queryKey: ["/api/content-analytics/monthly-report", month, year],
    queryFn: () => apiRequest<any>(`/api/content-analytics/monthly-report?month=${month}&year=${year}`),
  });

  const summaryMutation = useMutation({
    mutationFn: () =>
      apiRequest<any>("/api/content-analytics/monthly-report/ai-summary", {
        method: "POST",
        body: JSON.stringify({ reportData: report }),
      }),
  });

  const monthNames = ["Januar", "Februar", "Mars", "April", "Mai", "Juni",
    "Juli", "August", "September", "Oktober", "November", "Desember"];

  const prevMonth = () => {
    if (month === 1) { setMonth(12); setYear(year - 1); }
    else setMonth(month - 1);
  };

  const nextMonth = () => {
    if (month === 12) { setMonth(1); setYear(year + 1); }
    else setMonth(month + 1);
  };

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-monthly-report">
      <div className="px-6 py-4 border-b border-stone-100">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
            <Calendar size={16} className="text-[#D4AF37]" />
            Månedlig rapport
          </h3>
          <div className="flex items-center gap-2">
            <button onClick={prevMonth} className="h-7 w-7 p-0 flex items-center justify-center rounded-lg hover:bg-stone-50 text-stone-500" data-testid="button-prev-month">
              <ChevronDown size={14} className="rotate-90" />
            </button>
            <span className="text-sm font-medium text-stone-700 min-w-[120px] text-center">
              {monthNames[month - 1]} {year}
            </span>
            <button onClick={nextMonth} className="h-7 w-7 p-0 flex items-center justify-center rounded-lg hover:bg-stone-50 text-stone-500" data-testid="button-next-month">
              <ChevronUp size={14} className="rotate-90" />
            </button>
          </div>
        </div>
      </div>
      <div className="px-6 py-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={20} className="animate-spin text-stone-500" />
          </div>
        ) : reportError ? (
          <p className="text-sm text-red-500 text-center py-4" data-testid="text-report-error">Kunne ikke hente rapporten</p>
        ) : !report ? (
          <p className="text-sm text-stone-500 text-center py-4">Ingen data for denne perioden</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-stone-50 p-3">
                <p className="text-[10px] text-stone-500 uppercase tracking-wide">Visninger</p>
                <p className="text-lg font-bold text-[#1C1C1C]">{report.overview?.totalViews?.toLocaleString() || 0}</p>
                <p className={`text-xs flex items-center gap-0.5 ${(report.overview?.viewsChange || 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                  {(report.overview?.viewsChange || 0) >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                  {Math.abs(report.overview?.viewsChange || 0)}% fra forrige
                </p>
              </div>
              <div className="bg-stone-50 p-3">
                <p className="text-[10px] text-stone-500 uppercase tracking-wide">AI-trafikk</p>
                <p className="text-lg font-bold text-[#1C1C1C]">{report.overview?.aiViews?.toLocaleString() || 0}</p>
                <p className="text-xs text-stone-500">{report.overview?.aiTrafficShare || 0}% av total</p>
              </div>
              <div className="bg-stone-50 p-3">
                <p className="text-[10px] text-stone-500 uppercase tracking-wide">Nye artikler</p>
                <p className="text-lg font-bold text-[#1C1C1C]">{report.overview?.publishedCount || 0}</p>
                <p className="text-xs text-stone-500">{report.overview?.totalPublished || 0} totalt</p>
              </div>
              <div className="bg-stone-50 p-3">
                <p className="text-[10px] text-stone-500 uppercase tracking-wide">Snitt-score</p>
                <div className="flex gap-2 mt-1">
                  <span className={`text-xs px-1.5 py-0.5 rounded ${(report.scores?.avgSeo || 0) >= 70 ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                    SEO {report.scores?.avgSeo || 0}
                  </span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${(report.scores?.avgLlm || 0) >= 70 ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                    LLM {report.scores?.avgLlm || 0}
                  </span>
                </div>
              </div>
            </div>

            {report.topArticles && report.topArticles.length > 0 && (
              <div>
                <h4 className="text-xs font-medium text-stone-500 mb-2">Topp artikler denne måneden</h4>
                <div className="space-y-1">
                  {report.topArticles.slice(0, 5).map((a: any, i: number) => (
                    <div key={a.slug} className="flex items-center justify-between text-xs py-1.5 px-2 rounded hover:bg-stone-50">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-stone-500 w-4 text-right">{i + 1}.</span>
                        <span className="text-stone-700 truncate">{a.title}</span>
                      </div>
                      <span className="text-stone-500 tabular-nums shrink-0 ml-2">{a.views} vis.</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-stone-100 pt-3">
              {summaryMutation.isPending ? (
                <div className="flex items-center justify-center py-6">
                  <Loader2 size={16} className="animate-spin text-[#D4AF37] mr-2" />
                  <span className="text-sm text-stone-500">Genererer AI-oppsummering...</span>
                </div>
              ) : summaryMutation.isSuccess && summaryMutation.data ? (
                <div className="space-y-3">
                  <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 p-3">
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Sparkles size={12} className="text-[#D4AF37]" />
                      <span className="text-xs font-medium text-[#1C1C1C]">AI-oppsummering</span>
                    </div>
                    <p className="text-xs text-stone-600 leading-relaxed">{summaryMutation.data.summary}</p>
                  </div>

                  {summaryMutation.data.positives?.length > 0 && (
                    <div>
                      <h5 className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1">
                        <ThumbsUp size={11} className="text-emerald-500" /> Positive trender
                      </h5>
                      <div className="space-y-1">
                        {summaryMutation.data.positives.map((p: string, i: number) => (
                          <div key={i} className="flex items-start gap-1.5 text-xs text-stone-600">
                            <Trophy size={10} className="text-emerald-500 mt-0.5 shrink-0" />
                            <span>{p}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {summaryMutation.data.improvements?.length > 0 && (
                    <div>
                      <h5 className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1">
                        <Wrench size={11} className="text-amber-500" /> Forbedringsområder
                      </h5>
                      <div className="space-y-1.5">
                        {summaryMutation.data.improvements.map((imp: any, i: number) => (
                          <div key={i} className="bg-amber-50/50 border border-amber-100 rounded p-2">
                            <p className="text-xs font-medium text-amber-800">{imp.area}</p>
                            <p className="text-[11px] text-amber-700 mt-0.5">{imp.action}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {summaryMutation.data.goals?.length > 0 && (
                    <div>
                      <h5 className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1">
                        <Flag size={11} className="text-[#D4AF37]" /> Mål for neste måned
                      </h5>
                      <div className="space-y-1">
                        {summaryMutation.data.goals.map((g: string, i: number) => (
                          <div key={i} className="flex items-start gap-1.5 text-xs text-stone-600">
                            <ArrowRight size={10} className="text-[#D4AF37] mt-0.5 shrink-0" />
                            <span>{g}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center">
                  <button
                    onClick={() => summaryMutation.mutate()}
                    disabled={!report}
                    className="border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-lg px-4 py-2 text-sm font-medium inline-flex items-center disabled:opacity-50"
                    data-testid="button-ai-summary"
                  >
                    <Sparkles size={12} className="mr-1.5" />
                    Generer AI-oppsummering
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface RefreshedArticle {
  id: string;
  title: string;
  slug: string;
  refreshedAt: string | null;
  refreshCount: number | null;
  seoScore: number | null;
  llmScore: number | null;
  readabilityScore: number | null;
  status: string;
  reviewStatus: string | null;
  publishedAt: string | null;
}

function RefreshedArticlesSection() {
  const { data: refreshedArticles, isLoading } = useQuery<RefreshedArticle[]>({
    queryKey: ["content-analytics-refreshed"],
    queryFn: () => apiRequest<RefreshedArticle[]>("/api/content-analytics/refreshed-articles"),
  });

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "—";
    return new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  };

  const statusBadge = (status: string, reviewStatus: string | null) => {
    if (reviewStatus === "pending_review") {
      return <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">Venter på godkjenning</span>;
    }
    if (status === "published") {
      return <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Publisert</span>;
    }
    return <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">{status}</span>;
  };

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="card-refreshed-articles">
      <div className="px-6 py-4 border-b border-stone-100">
        <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
          <RotateCcw size={16} className="text-[#D4AF37]" />
          Artikkelfornyelse
        </h3>
      </div>
      <div className="px-6 py-5">
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={20} className="animate-spin text-stone-500" />
          </div>
        ) : !refreshedArticles || refreshedArticles.length === 0 ? (
          <div className="text-center py-6">
            <RotateCcw size={24} className="mx-auto text-stone-400 mb-2" />
            <p className="text-sm text-stone-500">Ingen artikler er oppdatert ennå</p>
            <p className="text-xs text-stone-400 mt-1">Systemet oppdaterer automatisk svake artikler ukentlig</p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-stone-500 mb-3">
              {refreshedArticles.length} artikkel(er) oppdatert automatisk
            </p>
            {refreshedArticles.map(article => (
              <div
                key={article.id}
                className="border border-stone-100 p-3 hover:bg-stone-50 transition-colors"
                data-testid={`refreshed-article-${article.id}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h4 className="text-sm font-medium text-[#1C1C1C] truncate">{article.title}</h4>
                      <span className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-[#D4AF37]/10 text-[#D4AF37] shrink-0">
                        <RotateCcw size={9} className="mr-0.5" />
                        {article.refreshCount || 1}x oppdatert
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-stone-500">
                      <span className="flex items-center gap-1">
                        <Clock size={10} />
                        Sist oppdatert: {formatDate(article.refreshedAt)}
                      </span>
                      {statusBadge(article.status, article.reviewStatus)}
                    </div>
                  </div>
                  <div className="flex gap-1.5 text-[10px] shrink-0">
                    <span className={`px-1.5 py-0.5 rounded ${(article.seoScore || 0) >= 80 ? "bg-emerald-50 text-emerald-700" : (article.seoScore || 0) >= 50 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                      SEO {article.seoScore || 0}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded ${(article.llmScore || 0) >= 80 ? "bg-emerald-50 text-emerald-700" : (article.llmScore || 0) >= 50 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                      LLM {article.llmScore || 0}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface ContentAnalyticsTabProps {
  onBack?: () => void;
}

export default function ContentAnalyticsTab({ onBack }: ContentAnalyticsTabProps = {}) {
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
          title="Innholdsanalyse"
          icon={<BarChart3 size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">Innholdsanalyse</h2>
          <p className="text-sm text-stone-500 mt-1">Siste {days} dager</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60">
            {[
              { value: 7, label: "7 dager" },
              { value: 30, label: "30 dager" },
              { value: 90, label: "90 dager" },
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => setDays(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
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
            <p className="text-[11px] text-stone-500 mt-1">Publiserte artikler</p>
            <p className="text-[10px] text-stone-500 mt-0.5">{overview?.drafts || 0} utkast</p>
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
            <p className="text-[11px] text-stone-500 mt-1">Bloggvisninger</p>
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
            <p className="text-[11px] text-stone-500 mt-1">Gjennomsnittlig SEO-score</p>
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
            <p className="text-[11px] text-stone-500 mt-1">AI-trafikkandel</p>
            <p className="text-[10px] text-stone-500 mt-0.5">
              {(aiTraffic?.totalAiViews || 0).toLocaleString("nb-NO")} av {(aiTraffic?.totalViews || 0).toLocaleString("nb-NO")}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-traffic-chart">
        <div className="px-6 py-4 border-b border-stone-100">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1C1C1C] flex items-center gap-2">
              <BarChart3 size={16} className="text-[#D4AF37]" />
              Bloggtrafikk over tid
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
            AI-trafikk
          </h3>
        </div>
        <div className="px-6 py-5">
          <div className="grid lg:grid-cols-3 gap-6">
            <div>
              <p className="text-xs font-medium text-stone-500 mb-2">Daglig AI-trafikk</p>
              <MiniBarChart
                data={(aiTraffic?.dailyAiTraffic || []).map(d => d.views)}
                color="#78716c"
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
                  <p className="text-xs text-stone-500">Ingen AI-plattformdata</p>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Konverteringsrate</p>
                <div className="space-y-2">
                  <div className="flex justify-between items-center" data-testid="text-ai-conversion">
                    <span className="text-xs text-stone-600">AI-trafikk</span>
                    <span className="text-sm font-semibold text-stone-700">{aiTraffic?.aiConversionRate || "0"}%</span>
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
                    <p className="text-xs text-stone-500">Ingen data</p>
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
              Artikkeloversikt
            </h3>
            {scores?.needsScoring && scores.needsScoring.length > 0 && (
              <span className="text-[10px] text-amber-600 bg-amber-50 px-2 py-0.5 rounded">
                {scores.needsScoring.length} ikke scoret
              </span>
            )}
          </div>
        </div>
        <div className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-articles" data-orb-id="orb-table-articles">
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
                      Ingen scorede artikler funnet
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
            Kategoriytelse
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
                      <span className="text-stone-500">{cat.articleCount} artikler</span>
                      <span className={`font-semibold ${scoreColor(cat.avgSeoScore)}`}>SEO: {cat.avgSeoScore}</span>
                      <span className={`font-semibold ${scoreColor(cat.avgLlmScore)}`}>LLM: {cat.avgLlmScore}</span>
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
              <p className="text-xs text-stone-500 text-center py-4">Ingen kategorier med publiserte artikler</p>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-score-all">
        <div className="py-5 px-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-[#1C1C1C]">Scor alle artikler</p>
              <p className="text-xs text-stone-500 mt-0.5">
                Oppdater SEO, LIX og LLM-score for alle publiserte artikler
              </p>
            </div>
            <button
              onClick={() => scoreAllMutation.mutate()}
              disabled={scoreAllMutation.isPending}
              className="border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-lg px-4 py-2 text-sm font-medium inline-flex items-center disabled:opacity-50"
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
