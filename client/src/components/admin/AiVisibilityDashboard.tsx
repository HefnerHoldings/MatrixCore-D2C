import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Bot, TrendingUp, TrendingDown, Minus, RefreshCw, Loader2,
  Search, Globe, Image, MessageSquare, BarChart3, ExternalLink,
  ArrowUpRight, ArrowDownRight, CheckCircle2, AlertTriangle, XCircle,
  Eye, Sparkles, ChevronDown, ChevronUp,
} from "lucide-react";

import { useTranslation } from "react-i18next";
interface DashboardData {
  currentScore: number | null;
  scoreTrend: number;
  citationRate: number;
  avgShareOfVoice: number;
  keywordsChecked: number;
  keywordsCited: number;
  serpAvgPosition: number | null;
  visibilityGap: number | null;
  aiSummary: string | null;
  history: Array<{
    score: number;
    citationRate: number;
    avgShareOfVoice: number;
    weekNumber: number;
    createdAt: string;
  }>;
  keywordResults: Array<{
    keyword: string;
    models: Record<string, { cited: boolean; position: number | null; responseType: string | null }>;
    serpPosition: number | null;
    shareOfVoice: number;
    sovDelta: number | null;
    positionDelta: number | null;
    previousSoV: number | null;
    previousCited: boolean | null;
    citedModels: number;
  }>;
  mentions: Array<{
    id: string;
    url: string;
    pageTitle: string | null;
    snippet: string | null;
    domain: string | null;
    sentiment: string | null;
    brandVariant: string | null;
    isOwnSite: boolean;
    checkedAt: string;
  }>;
  topCompetitors: Array<{
    name: string;
    aiMentions: number;
    avgAiPosition: number | null;
    avgSerpPosition: number | null;
    keywordsTracked: number;
    trend: number | null;
  }>;
  serpFeatures: {
    featuredSnippetCount: number;
    featuredSnippetOwnCount: number;
    paaCount: number;
  };
  imageSearchData: Array<{ keyword: string; images: Array<{ url: string; sourceUrl: string; position: number }> }>;
  lastCheckedAt: string | null;
}

function ScoreRing({ score, size = 140 }: { score: number; size?: number }) {
  const radius = (size - 12) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = score >= 60 ? "#22c55e" : score >= 30 ? "#eab308" : "#ef4444";

  return (
    <div className="relative" style={{ width: size, height: size }} data-testid="score-ring">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e7e5e4" strokeWidth={8} />
        <circle
          cx={size / 2} cy={size / 2} r={radius} fill="none"
          stroke={color} strokeWidth={8} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={offset}
          className="transition-all duration-1000"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold" style={{ color }}>{score}</span>
        <span className="text-xs text-stone-500">/100</span>
      </div>
    </div>
  );
}

function TrendLine({ data, width = 200, height = 60 }: { data: number[]; width?: number; height?: number }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 8) - 4;
    return `${x},${y}`;
  }).join(" ");

  return (
    <svg width={width} height={height} className="overflow-visible" data-testid="trend-line">
      <polyline
        points={points}
        fill="none"
        stroke="#78716c"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {data.map((v, i) => {
        const x = (i / (data.length - 1)) * width;
        const y = height - ((v - min) / range) * (height - 8) - 4;
        return <circle key={i} cx={x} cy={y} r={3} fill="#78716c" />;
      })}
    </svg>
  );
}

function TrendBadge({ value }: { value: number }) {
  if (value > 0) return <span className="inline-flex items-center text-xs text-green-600 font-medium" data-testid="trend-badge-up"><ArrowUpRight size={12} className="mr-0.5" />+{value}</span>;
  if (value < 0) return <span className="inline-flex items-center text-xs text-red-500 font-medium" data-testid="trend-badge-down"><ArrowDownRight size={12} className="mr-0.5" />{value}</span>;
  return <span className="inline-flex items-center text-xs text-stone-400 font-medium" data-testid="trend-badge-neutral"><Minus size={12} className="mr-0.5" />0</span>;
}

function ModelBadge({ model, data }: { model: string; data: { cited: boolean; position: number | null; responseType: string | null } }) {
  const label = model.includes("claude") ? "Claude" : model.includes("gpt") ? "GPT-4o" : model;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 border ${
        data.cited
          ? "border-stone-300 text-stone-700 bg-stone-50"
          : "border-stone-200 text-stone-400"
      }`}
      data-testid={`model-badge-${model}`}
    >
      {data.cited ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
      {label}
      {data.position && <span className="font-semibold">#{data.position}</span>}
    </span>
  );
}

export default function AiVisibilityDashboard({ onBack }: { onBack?: () => void }) {
  const queryClient = useQueryClient();
  const [kwSort, setKwSort] = useState<"keyword" | "sov">("sov");
  const [kwSortDir, setKwSortDir] = useState<"asc" | "desc">("desc");
  const [expandedSection, setExpandedSection] = useState<Record<string, boolean>>({
    keywords: true,
    competitors: true,
    images: true,
    mentions: true,
    summary: true,
  });

  const { data, isLoading } = useQuery<DashboardData>({
    queryKey: ["ai-visibility"],
    queryFn: () => apiRequest("/api/admin/ai-visibility"),
  });

  const runMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/ai-visibility/run", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-visibility"] }),
  });

  const summaryMutation = useMutation({
    mutationFn: () => apiRequest<{ summary: string }>("/api/admin/ai-visibility/summary", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-visibility"] }),
  });

  const toggle = (section: string) => setExpandedSection(prev => ({ ...prev, [section]: !prev[section] }));

  const handleKwSort = (key: "keyword" | "sov") => {
    if (kwSort === key) setKwSortDir(d => d === "asc" ? "desc" : "asc");
    else { setKwSort(key); setKwSortDir("desc"); }
  };

  const sortedKeywords = [...(data?.keywordResults || [])].sort((a, b) => {
    if (kwSort === "keyword") return kwSortDir === "asc" ? a.keyword.localeCompare(b.keyword) : b.keyword.localeCompare(a.keyword);
    return kwSortDir === "asc" ? a.shareOfVoice - b.shareOfVoice : b.shareOfVoice - a.shareOfVoice;
  });

  const externalMentions = (data?.mentions || []).filter(m => !m.isOwnSite);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-stone-400" data-testid="loading-ai-visibility">
        <Loader2 size={20} className="animate-spin mr-3" />
        <span>Laster AI-synlighetsdata...</span>
      </div>
    );
  }

  const hasData = data && data.currentScore !== null;

  return (
    <div className="space-y-6" data-testid="ai-visibility-dashboard">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {onBack && (
            <button onClick={onBack} className="text-stone-500 hover:text-stone-700 transition-colors" data-testid="button-back">
              <ChevronDown size={16} className="rotate-90" />
            </button>
          )}
          <div>
            <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <Bot size={20} className="text-stone-600" />
              AI-synlighet
            </h2>
            <p className="text-sm text-stone-500 mt-0.5">{t("aiVisibilityDashboard:soekesynlighetsovervaakningPaaTversAvAi")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {data?.lastCheckedAt && (
            <span className="text-xs text-stone-400">
              Sist: {new Date(data.lastCheckedAt).toLocaleDateString("nb-NO")}
            </span>
          )}
          <button
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="bg-stone-900 text-white hover:bg-stone-800 px-4 py-2 text-sm font-medium inline-flex items-center disabled:opacity-50"
            data-testid="button-run-visibility-check"
          >
            {runMutation.isPending ? (
              <><Loader2 size={14} className="animate-spin mr-2" />{t("aiVisibilityDashboard:kjoerer")}</>
            ) : (
              <><RefreshCw size={14} className="mr-2" />{t("aiVisibilityDashboard:kjoerFullSjekk")}</>
            )}
          </button>
        </div>
      </div>

      {!hasData ? (
        <div className="bg-white border border-stone-200 p-12 text-center">
          <Bot size={40} className="mx-auto text-stone-300 mb-4" />
          <p className="text-stone-600 font-medium">{t("aiVisibilityDashboard:ingenAiSynlighetsdataEnnaa")}</p>
          <p className="text-sm text-stone-500 mt-2">{t("aiVisibilityDashboard:kjoerEnFullSjekkFor")}</p>
          <button
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="mt-4 bg-stone-900 text-white hover:bg-stone-800 px-6 py-2.5 text-sm font-medium inline-flex items-center"
            data-testid="button-run-first-check"
          >
            {runMutation.isPending ? <Loader2 size={14} className="animate-spin mr-2" /> : <Search size={14} className="mr-2" />}
            {t("aiVisibilityDashboard:kjoerFoersteSjekk")}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4" data-testid="score-cards">
            <div className="bg-white border border-stone-200 p-5 col-span-2 lg:col-span-1 flex flex-col items-center justify-center" data-testid="card-score">
              <ScoreRing score={data.currentScore ?? 0} size={120} />
              <div className="mt-2 flex items-center gap-2">
                <span className="text-sm font-medium text-stone-700">AI Visibility Score</span>
                <TrendBadge value={data.scoreTrend} />
              </div>
            </div>

            <div className="bg-white border border-stone-200 p-5" data-testid="card-citation-rate">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><CheckCircle2 size={14} className="text-stone-600" /></div>
              </div>
              <p className="text-2xl font-bold text-stone-900 tabular-nums">{data.citationRate}%</p>
              <p className="text-xs text-stone-500 mt-1">Siteringsrate</p>
              <p className="text-[10px] text-stone-400 mt-0.5">{data.keywordsCited}/{data.keywordsChecked} keywords</p>
            </div>

            <div className="bg-white border border-stone-200 p-5" data-testid="card-sov">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><BarChart3 size={14} className="text-stone-600" /></div>
              </div>
              <p className="text-2xl font-bold text-stone-900 tabular-nums">{data.avgShareOfVoice}%</p>
              <p className="text-xs text-stone-500 mt-1">Share of Voice</p>
            </div>

            <div className="bg-white border border-stone-200 p-5" data-testid="card-serp">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><Globe size={14} className="text-stone-600" /></div>
              </div>
              <p className="text-2xl font-bold text-stone-900 tabular-nums">{data.serpAvgPosition ? `#${data.serpAvgPosition.toFixed(1)}` : "—"}</p>
              <p className="text-xs text-stone-500 mt-1">SERP gj.snitt</p>
            </div>

            <div className="bg-white border border-stone-200 p-5" data-testid="card-gap">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><TrendingUp size={14} className="text-stone-600" /></div>
              </div>
              <p className="text-2xl font-bold text-stone-900 tabular-nums">{data.visibilityGap !== null ? (data.visibilityGap > 0 ? `+${data.visibilityGap.toFixed(1)}` : data.visibilityGap.toFixed(1)) : "—"}</p>
              <p className="text-xs text-stone-500 mt-1">Visibility Gap</p>
              <p className="text-[10px] text-stone-400 mt-0.5">LLM vs SERP posisjon</p>
            </div>
          </div>

          {(data.serpFeatures.featuredSnippetCount > 0 || data.serpFeatures.paaCount > 0) && (
            <div className="grid grid-cols-3 gap-4" data-testid="serp-features">
              <div className="bg-white border border-stone-200 p-4">
                <p className="text-xs text-stone-500 mb-1">Featured Snippets funnet</p>
                <p className="text-xl font-bold text-stone-900 tabular-nums">{data.serpFeatures.featuredSnippetCount}</p>
              </div>
              <div className="bg-white border border-stone-200 p-4">
                <p className="text-xs text-stone-500 mb-1">Egne Featured Snippets</p>
                <p className="text-xl font-bold text-stone-900 tabular-nums">{data.serpFeatures.featuredSnippetOwnCount}</p>
                {data.serpFeatures.featuredSnippetCount > 0 && (
                  <p className="text-[10px] text-stone-400 mt-0.5">{Math.round(data.serpFeatures.featuredSnippetOwnCount / data.serpFeatures.featuredSnippetCount * 100)}% av totalt</p>
                )}
              </div>
              <div className="bg-white border border-stone-200 p-4">
                <p className="text-xs text-stone-500 mb-1">People Also Ask</p>
                <p className="text-xl font-bold text-stone-900 tabular-nums">{data.serpFeatures.paaCount}</p>
              </div>
            </div>
          )}

          {data.history.length > 1 && (
            <div className="bg-white border border-stone-200" data-testid="panel-trend">
              <div className="px-6 py-4 border-b border-stone-100">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <TrendingUp size={16} className="text-stone-500" />
                  Score-utvikling over tid
                </h3>
              </div>
              <div className="px-6 py-5 flex items-center justify-center">
                <TrendLine data={data.history.map(h => h.score)} width={Math.min(600, (data.history.length - 1) * 80)} height={80} />
              </div>
              <div className="px-6 pb-4 flex justify-between text-[10px] text-stone-400">
                {data.history.map((h, i) => (
                  <span key={i}>Uke {h.weekNumber}</span>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-stone-200" data-testid="panel-keywords">
            <button
              onClick={() => toggle("keywords")}
              className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors"
              data-testid="button-toggle-keywords"
            >
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Search size={16} className="text-stone-500" />
                Keyword-resultater ({sortedKeywords.length})
              </h3>
              {expandedSection.keywords ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>

            {expandedSection.keywords && (
              <div className="border-t border-stone-100">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-keywords">
                    <thead>
                      <tr className="border-b border-stone-100">
                        <th className="text-left px-4 py-3">
                          <button onClick={() => handleKwSort("keyword")} className="flex items-center gap-1 text-xs uppercase tracking-wider font-medium text-stone-500 hover:text-stone-800" data-testid="sort-keyword">
                            Keyword {kwSort === "keyword" && (kwSortDir === "desc" ? <ChevronDown size={12} /> : <ChevronUp size={12} />)}
                          </button>
                        </th>
                        <th className="text-left px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">LLM-modeller</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">SERP</th>
                        <th className="text-right px-3 py-3">
                          <button onClick={() => handleKwSort("sov")} className="flex items-center gap-1 text-xs uppercase tracking-wider font-medium text-stone-500 hover:text-stone-800 ml-auto" data-testid="sort-sov">
                            SoV {kwSort === "sov" && (kwSortDir === "desc" ? <ChevronDown size={12} /> : <ChevronUp size={12} />)}
                          </button>
                        </th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Endring</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedKeywords.map((kw) => (
                        <tr key={kw.keyword} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`row-keyword-${kw.keyword}`}>
                          <td className="px-4 py-3 text-stone-900 font-medium text-xs">{kw.keyword}</td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(kw.models).map(([model, modelData]) => (
                                <ModelBadge key={model} model={model} data={modelData} />
                              ))}
                              {Object.keys(kw.models).length === 0 && (
                                <span className="text-xs text-stone-400">Ingen data</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center">
                            {kw.serpPosition ? (
                              <span className="text-xs font-semibold text-stone-700">#{kw.serpPosition}</span>
                            ) : (
                              <span className="text-xs text-stone-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <span className={`text-xs font-semibold tabular-nums ${kw.shareOfVoice > 0 ? "text-stone-700" : "text-stone-400"}`}>
                              {kw.shareOfVoice}%
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              {kw.sovDelta !== null && kw.sovDelta !== 0 && (
                                <span className={`text-[10px] font-semibold inline-flex items-center gap-0.5 ${kw.sovDelta > 0 ? "text-green-600" : "text-red-500"}`}>
                                  {kw.sovDelta > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                                  {kw.sovDelta > 0 ? "+" : ""}{kw.sovDelta}% SoV
                                </span>
                              )}
                              {kw.positionDelta !== null && kw.positionDelta !== 0 && (
                                <span className={`text-[10px] font-medium inline-flex items-center gap-0.5 ${kw.positionDelta > 0 ? "text-green-600" : "text-red-500"}`}>
                                  {kw.positionDelta > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                                  {kw.positionDelta > 0 ? "+" : ""}{kw.positionDelta} pos
                                </span>
                              )}
                              {(kw.sovDelta === null || kw.sovDelta === 0) && (kw.positionDelta === null || kw.positionDelta === 0) && (
                                <span className="text-[10px] text-stone-400">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {sortedKeywords.length === 0 && (
                        <tr><td colSpan={5} className="px-4 py-8 text-center text-stone-500 text-xs">Ingen keyword-data</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white border border-stone-200" data-testid="panel-competitors">
            <button
              onClick={() => toggle("competitors")}
              className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors"
              data-testid="button-toggle-competitors"
            >
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Eye size={16} className="text-stone-500" />
                Topp-konkurrenter ({data.topCompetitors.length})
              </h3>
              {expandedSection.competitors ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>

            {expandedSection.competitors && data.topCompetitors.length > 0 && (
              <div className="border-t border-stone-100">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-competitors">
                    <thead>
                      <tr className="border-b border-stone-100">
                        <th className="text-left px-4 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Konkurrent</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">AI-nevnelser</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Snitt AI-pos</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Snitt SERP-pos</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">{t("aiVisibilityDashboard:soekeord")}</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Trend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topCompetitors.map((comp, i) => (
                        <tr key={comp.name} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`competitor-${i}`}>
                          <td className="px-4 py-3 text-stone-900 font-medium text-xs capitalize">{comp.name}</td>
                          <td className="px-3 py-3 text-center text-xs text-stone-700 tabular-nums">{comp.aiMentions}</td>
                          <td className="px-3 py-3 text-center text-xs text-stone-700 tabular-nums">{comp.avgAiPosition !== null ? `#${comp.avgAiPosition}` : "—"}</td>
                          <td className="px-3 py-3 text-center text-xs text-stone-700 tabular-nums">{comp.avgSerpPosition !== null ? `#${comp.avgSerpPosition}` : "—"}</td>
                          <td className="px-3 py-3 text-center text-xs text-stone-500 tabular-nums">{comp.keywordsTracked}</td>
                          <td className="px-3 py-3 text-center">
                            {comp.trend !== null && comp.trend !== 0 ? (
                              <span className={`text-[10px] font-semibold inline-flex items-center gap-0.5 ${comp.trend > 0 ? "text-red-500" : "text-green-600"}`}>
                                {comp.trend > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                                {comp.trend > 0 ? "+" : ""}{comp.trend}
                              </span>
                            ) : (
                              <span className="text-[10px] text-stone-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {expandedSection.competitors && data.topCompetitors.length === 0 && (
              <div className="border-t border-stone-100 px-6 py-6 text-center text-stone-500 text-xs">
                Ingen konkurrentdata
              </div>
            )}
          </div>

          {data.imageSearchData && data.imageSearchData.length > 0 && (
            <div className="bg-white border border-stone-200" data-testid="panel-image-search">
              <button
                onClick={() => toggle("images")}
                className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors"
                data-testid="button-toggle-images"
              >
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <Image size={16} className="text-stone-500" />
                  Bildesøk-synlighet ({data.imageSearchData.length} søkeord)
                </h3>
                {expandedSection.images ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
              </button>

              {expandedSection.images && (
                <div className="border-t border-stone-100 divide-y divide-stone-50">
                  {data.imageSearchData.map((item) => (
                    <div key={item.keyword} className="px-6 py-3">
                      <p className="text-xs font-medium text-stone-700 mb-1">{item.keyword}</p>
                      <div className="flex flex-wrap gap-2">
                        {item.images.map((img, i) => (
                          <div key={i} className="flex items-center gap-1.5">
                            <span className="text-[10px] text-stone-400">#{img.position}</span>
                            <a href={img.sourceUrl || img.url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-stone-500 hover:text-stone-700 inline-flex items-center gap-0.5 truncate max-w-[200px]">
                              <ExternalLink size={9} />
                              {new URL(img.sourceUrl || img.url).hostname.replace("www.", "")}
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="bg-white border border-stone-200" data-testid="panel-mentions">
            <button
              onClick={() => toggle("mentions")}
              className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors"
              data-testid="button-toggle-mentions"
            >
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <MessageSquare size={16} className="text-stone-500" />
                Tredjeparts-nevnelser ({externalMentions.length})
              </h3>
              {expandedSection.mentions ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>

            {expandedSection.mentions && externalMentions.length > 0 && (
              <div className="border-t border-stone-100 divide-y divide-stone-50">
                {externalMentions.slice(0, 20).map((mention) => (
                  <div key={mention.id} className="px-6 py-3" data-testid={`mention-${mention.id}`}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-medium text-stone-700 truncate">{mention.pageTitle || mention.url}</span>
                          <span className={`text-[10px] px-1.5 py-0 border ${
                            mention.sentiment === "positive" ? "border-green-200 text-green-700 bg-green-50" :
                            mention.sentiment === "negative" ? "border-red-200 text-red-600 bg-red-50" :
                            "border-stone-200 text-stone-500"
                          }`}>
                            {mention.sentiment === "positive" ? "Positiv" : mention.sentiment === "negative" ? "Negativ" : t("aiVisibilityDashboard:noeytral")}
                          </span>
                        </div>
                        {mention.snippet && (
                          <p className="text-xs text-stone-500 line-clamp-2">{mention.snippet}</p>
                        )}
                        <div className="flex items-center gap-3 mt-1.5">
                          <span className="text-[10px] text-stone-400">{mention.domain}</span>
                          <span className="text-[10px] text-stone-400">{t("aiVisibilityDashboard:soek")}: &ldquo;{mention.brandVariant}&rdquo;</span>
                          <a href={mention.url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-stone-400 hover:text-stone-600 inline-flex items-center gap-0.5">
                            <ExternalLink size={9} /> {t("aiVisibilityDashboard:aapne")}
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {expandedSection.mentions && externalMentions.length === 0 && (
              <div className="border-t border-stone-100 px-6 py-6 text-center text-stone-500 text-xs">
                Ingen tredjeparts-nevnelser funnet
              </div>
            )}
          </div>

          <div className="bg-white border border-stone-200" data-testid="panel-summary">
            <button
              onClick={() => toggle("summary")}
              className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors"
              data-testid="button-toggle-summary"
            >
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Sparkles size={16} className="text-stone-500" />
                AI-oppsummering
              </h3>
              {expandedSection.summary ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>

            {expandedSection.summary && (
              <div className="border-t border-stone-100 px-6 py-4">
                {data.aiSummary ? (
                  <div className="prose prose-sm prose-stone max-w-none text-xs text-stone-600 whitespace-pre-wrap" data-testid="text-ai-summary">
                    {data.aiSummary}
                  </div>
                ) : (
                  <div className="text-center py-4">
                    <p className="text-xs text-stone-500 mb-3">{t("aiVisibilityDashboard:ingenOppsummeringGenerertEnnaa")}</p>
                    <button
                      onClick={() => summaryMutation.mutate()}
                      disabled={summaryMutation.isPending}
                      className="border border-stone-200 text-stone-700 hover:bg-stone-50 px-4 py-2 text-xs font-medium inline-flex items-center disabled:opacity-50"
                      data-testid="button-generate-summary"
                    >
                      {summaryMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1.5" /> : <Sparkles size={12} className="mr-1.5" />}
                      Generer oppsummering
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
