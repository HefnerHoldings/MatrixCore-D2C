import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  TrendingUp,
  Bot,
  Target,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  Sparkles,
  AlertTriangle,
  Calendar,
  Trophy,
  ArrowRight,
  ThumbsUp,
  Wrench,
  Flag,
} from "lucide-react";
import type {
  OverviewData,
  AiTrafficData,
  ScoresOverview,
  KeywordRevenue,
  HealthMetric,
} from "./ContentAnalyticsTab-types";

import { useTranslation } from "react-i18next";
export function KeywordRevenueSection() {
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
          {t("contentAnalyticsTabSections:soekeordInntekt")}
        </h3>
      </div>
      <div className="px-6 py-5 space-y-4">
        <div className="flex gap-4 text-sm">
          <div className="bg-white border border-stone-200 px-4 py-2">
            <p className="text-xs text-stone-500">{t("contentAnalyticsTabSections:sporedeSoekeord")}</p>
            <p className="text-lg font-bold text-[#1C1C1C]" data-testid="text-tracked-keywords">{keywords.length}</p>
          </div>
          <div className="bg-white border border-stone-200 px-4 py-2">
            <p className="text-xs text-stone-500">{t("contentAnalyticsTabSections:konverterendeSoekeord")}</p>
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
                <th className="pb-2 text-xs uppercase tracking-wider text-stone-500 font-medium">{t("contentAnalyticsTabSections:soekeord")}</th>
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
                        kw.position <= 3 ? "bg-stone-100 text-stone-800" :
                        kw.position <= 10 ? "bg-stone-50 text-stone-700" :
                        kw.position <= 30 ? "bg-stone-50 text-stone-600" :
                        "bg-stone-50 text-stone-600"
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
                      <span className="text-stone-700 font-medium">{kw.conversions}</span>
                    ) : (
                      <span className="text-stone-300">0</span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {kw.revenue > 0 ? (
                      <span className="text-stone-700 font-bold">{kw.revenue.toLocaleString("nb-NO")} kr</span>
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
          <p className="text-xs text-stone-400 text-center">{t("contentAnalyticsTabSections:viserTopp20Av", { count: keywords.length })}</p>
        )}
      </div>
    </div>
  );
}

export function ContentHealthSection() {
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
    { label: "Gjennomsnitt SEO-score", value: Math.round(avgSeo), max: 100, unit: "/100", color: avgSeo >= 70 ? "text-stone-700" : avgSeo >= 50 ? "text-stone-600" : "text-stone-600" },
    { label: "Artikler med sterk SEO (≥70)", value: top10Pct, max: 100, unit: "%", color: top10Pct >= 60 ? "text-stone-700" : top10Pct >= 30 ? "text-stone-600" : "text-stone-600" },
    { label: "Organisk trafikk", value: organicPct, max: 100, unit: "%", color: organicPct >= 40 ? "text-stone-700" : organicPct >= 20 ? "text-stone-600" : "text-stone-600" },
    { label: t("contentAnalyticsTabSections:konverterendeSoekeord"), value: kwConvPct, max: 100, unit: "%", color: kwConvPct >= 20 ? "text-stone-700" : kwConvPct >= 5 ? "text-stone-600" : "text-stone-600" },
    { label: t("contentAnalyticsTabSections:aISoekSynlighet"), value: Math.round(aiPct), max: 100, unit: "%", color: aiPct >= 5 ? "text-stone-700" : aiPct >= 1 ? "text-stone-600" : "text-stone-600" },
    { label: "Publiserte artikler", value: published, max: 50, unit: "", color: published >= 20 ? "text-stone-700" : published >= 10 ? "text-stone-600" : "text-stone-600" },
  ];

  const hsScoreColor = healthScore >= 70 ? "text-[#D4AF37]" : healthScore >= 40 ? "text-stone-500" : "text-stone-500";
  const hsScoreBg = healthScore >= 70 ? "bg-stone-50" : healthScore >= 40 ? "bg-stone-50" : "bg-stone-50";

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
                      m.color.includes("green") ? "bg-[#D4AF37]" :
                      m.color.includes("yellow") ? "bg-stone-500" : "bg-stone-500"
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
              <span className="text-stone-600"> {t("contentAnalyticsTabSections:avTrafikkenKommerFraAi")}</span>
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

export function ImprovementCandidatesSection() {
  const [selectedArticle, setSelectedArticle] = useState<string | null>(null);

  const { data: candidates, isLoading, error: candidatesError } = useQuery<Array<{ id: string; title: string; seoScore: number; llmScore: number; issues: string[]; priority: string }>>({
    queryKey: ["/api/content-analytics/improvement-candidates", 30],
    queryFn: () => apiRequest<Array<{ id: string; title: string; seoScore: number; llmScore: number; issues: string[]; priority: string }>>("/api/content-analytics/improvement-candidates?days=30"),
  });

  const improveMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest<{ summary: string; suggestions: Array<{ priority: string; category: string; title: string; description: string; expectedImpact?: string }> }>("/api/content-analytics/ai-improve", {
        method: "POST",
        body: JSON.stringify({ articleId }),
      }),
  });

  const priorityColor = (p: string) =>
    p === t("contentAnalyticsTabSections:hoey") ? "text-stone-500 bg-stone-50" : p === "Medium" ? "text-stone-500 bg-stone-50" : "text-stone-500 bg-stone-50";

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
          <p className="text-sm text-stone-500 py-4 text-center" data-testid="text-improvement-error">Kunne ikke hente forbedringskandidater</p>
        ) : !candidates || candidates.length === 0 ? (
          <p className="text-sm text-stone-500 py-4 text-center">Ingen forbedringskandidater funnet. Alle artikler scorer bra!</p>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-stone-500 mb-3">
              Artikler som trenger forbedring, sortert etter prioritet ({candidates.length} funnet)
            </p>
            {candidates.slice(0, 10).map((article) => (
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
                          <span key={i} className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-stone-50 text-stone-600">
                            <AlertTriangle size={10} className="mr-0.5" />
                            {issue}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex gap-1.5 text-[10px]">
                        <span className={`px-1.5 py-0.5 rounded ${(article.seoScore || 0) >= 80 ? "bg-stone-50 text-stone-700" : (article.seoScore || 0) >= 50 ? "bg-stone-50 text-stone-600" : "bg-stone-50 text-stone-600"}`}>
                          SEO {article.seoScore || 0}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded ${(article.llmScore || 0) >= 80 ? "bg-stone-50 text-stone-700" : (article.llmScore || 0) >= 50 ? "bg-stone-50 text-stone-600" : "bg-stone-50 text-stone-600"}`}>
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
                          {improveMutation.data?.suggestions?.map((s, i) => (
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
                                <p className="text-[10px] text-[#D4AF37] mt-1 flex items-center gap-1">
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
                          <p className="text-xs text-stone-500 mb-2">{t("contentAnalyticsTabSections:kunneIkkeGenerereForslagProev")}</p>
                        )}
                        <p className="text-xs text-stone-500 mb-2">{t("contentAnalyticsTabSections:brukAiTilAaGenerere")}</p>
                        <button
                          onClick={() => improveMutation.mutate(article.id)}
                          className="border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-none px-4 py-2 text-sm font-medium inline-flex items-center"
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

export function MonthlyReportSection() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());

  const { data: report, isLoading, error: reportError } = useQuery<{
    overview?: { totalViews: number; viewsChange: number; aiViews: number; aiTrafficShare: number; publishedCount: number; totalPublished: number };
    scores?: { avgSeo: number; avgLlm: number };
    topArticles?: Array<{ slug: string; title: string; views: number }>;
  }>({
    queryKey: ["/api/content-analytics/monthly-report", month, year],
    queryFn: () => apiRequest(`/api/content-analytics/monthly-report?month=${month}&year=${year}`),
  });

  const summaryMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ summary: string; improvements: Array<{ area: string; action: string }> }>("/api/content-analytics/monthly-report/ai-summary", {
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
            {t("contentAnalyticsTabSections:maanedligRapport")}
          </h3>
          <div className="flex items-center gap-2">
            <button onClick={prevMonth} className="h-7 w-7 p-0 flex items-center justify-center rounded-none hover:bg-stone-50 text-stone-500" data-testid="button-prev-month">
              <ChevronDown size={14} className="rotate-90" />
            </button>
            <span className="text-sm font-medium text-stone-700 min-w-[120px] text-center">
              {monthNames[month - 1]} {year}
            </span>
            <button onClick={nextMonth} className="h-7 w-7 p-0 flex items-center justify-center rounded-none hover:bg-stone-50 text-stone-500" data-testid="button-next-month">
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
          <p className="text-sm text-stone-500 text-center py-4" data-testid="text-report-error">Kunne ikke hente rapporten</p>
        ) : !report ? (
          <p className="text-sm text-stone-500 text-center py-4">Ingen data for denne perioden</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-stone-50 p-3">
                <p className="text-[10px] text-stone-500 uppercase tracking-wide">Visninger</p>
                <p className="text-lg font-bold text-[#1C1C1C]">{report.overview?.totalViews?.toLocaleString() || 0}</p>
                <p className={`text-xs flex items-center gap-0.5 ${(report.overview?.viewsChange || 0) >= 0 ? "text-[#D4AF37]" : "text-stone-500"}`}>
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
                  <span className={`text-xs px-1.5 py-0.5 rounded ${(report.scores?.avgSeo || 0) >= 70 ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"}`}>
                    SEO {report.scores?.avgSeo || 0}
                  </span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${(report.scores?.avgLlm || 0) >= 70 ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"}`}>
                    LLM {report.scores?.avgLlm || 0}
                  </span>
                </div>
              </div>
            </div>

            {report.topArticles && report.topArticles.length > 0 && (
              <div>
                <h4 className="text-xs font-medium text-stone-500 mb-2">{t("contentAnalyticsTabSections:toppArtiklerDenneMaaneden")}</h4>
                <div className="space-y-1">
                  {report.topArticles.slice(0, 5).map((a, i) => (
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
                        <ThumbsUp size={11} className="text-[#D4AF37]" /> Positive trender
                      </h5>
                      <div className="space-y-1">
                        {summaryMutation.data.positives.map((p: string, i: number) => (
                          <div key={i} className="flex items-start gap-1.5 text-xs text-stone-600">
                            <Trophy size={10} className="text-[#D4AF37] mt-0.5 shrink-0" />
                            <span>{p}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {summaryMutation.data.improvements?.length > 0 && (
                    <div>
                      <h5 className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1">
                        <Wrench size={11} className="text-stone-400" /> {t("contentAnalyticsTabSections:forbedringsomraader")}
                      </h5>
                      <div className="space-y-1.5">
                        {summaryMutation.data.improvements.map((imp, i) => (
                          <div key={i} className="bg-stone-50/50 border border-stone-100 rounded p-2">
                            <p className="text-xs font-medium text-stone-700">{imp.area}</p>
                            <p className="text-[11px] text-stone-600 mt-0.5">{imp.action}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {summaryMutation.data.goals?.length > 0 && (
                    <div>
                      <h5 className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1">
                        <Flag size={11} className="text-[#D4AF37]" /> {t("contentAnalyticsTabSections:maalForNesteMaaned")}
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
                    className="border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-none px-4 py-2 text-sm font-medium inline-flex items-center disabled:opacity-50"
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

export { RefreshedArticlesSection } from "./ContentAnalyticsTab-charts";
