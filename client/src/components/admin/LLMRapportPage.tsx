import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Bot, TrendingUp, RefreshCw, Loader2, Search, Globe, Image,
  MessageSquare, BarChart3, ExternalLink, ArrowUpRight, ArrowDownRight,
  CheckCircle2, XCircle, Eye, Sparkles, ChevronDown, ChevronUp,
  Minus, Shield, AlertTriangle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  BarChart, Bar, Cell,
} from "recharts";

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

interface AuditResult {
  overallScore: number;
  checks: Array<{
    id: string;
    category: string;
    name: string;
    status: "pass" | "warning" | "fail";
    score: number;
    maxScore: number;
    description: string;
    details?: string[];
  }>;
}

function ScoreRing({ score, size = 120 }: { score: number; size?: number }) {
  const radius = (size - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = score >= 60 ? "#D4AF37" : score >= 30 ? "#78716c" : "#57534e";

  return (
    <div className="relative" style={{ width: size, height: size }} data-testid="llm-score-ring">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e7e5e4" strokeWidth={6} />
        <circle
          cx={size / 2} cy={size / 2} r={radius} fill="none"
          stroke={color} strokeWidth={6} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={offset}
          className="transition-all duration-1000"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold" style={{ color }}>{score}</span>
        <span className="text-[10px] text-stone-500">/100</span>
      </div>
    </div>
  );
}

function TrendBadge({ value }: { value: number }) {
  if (value > 0) return <span className="inline-flex items-center text-xs text-[#D4AF37] font-medium" data-testid="trend-up"><ArrowUpRight size={12} className="mr-0.5" />+{value}</span>;
  if (value < 0) return <span className="inline-flex items-center text-xs text-stone-500 font-medium" data-testid="trend-down"><ArrowDownRight size={12} className="mr-0.5" />{value}</span>;
  return <span className="inline-flex items-center text-xs text-stone-400 font-medium" data-testid="trend-neutral"><Minus size={12} className="mr-0.5" />0</span>;
}

function ModelBadge({ model, data }: { model: string; data: { cited: boolean; position: number | null } }) {
  const label = model.includes("claude") ? "Claude" : model.includes("gpt") ? "GPT-4o" : model.includes("sonar") ? "Perplexity" : model;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 border ${
        data.cited ? "border-stone-300 text-stone-700 bg-stone-50" : "border-stone-200 text-stone-400"
      }`}
      data-testid={`llm-model-badge-${model}`}
    >
      {data.cited ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
      {label}
      {data.position && <span className="font-semibold">#{data.position}</span>}
    </span>
  );
}

function StatusIcon({ status }: { status: "pass" | "warning" | "fail" }) {
  if (status === "pass") return <CheckCircle2 size={14} className="text-[#D4AF37] shrink-0" />;
  if (status === "warning") return <AlertTriangle size={14} className="text-stone-400 shrink-0" />;
  return <XCircle size={14} className="text-stone-500 shrink-0" />;
}

export function LLMRapportPage() {
  const queryClient = useQueryClient();
  const [kwSort, setKwSort] = useState<"keyword" | "sov">("sov");
  const [kwSortDir, setKwSortDir] = useState<"asc" | "desc">("desc");
  const [expandedSection, setExpandedSection] = useState<Record<string, boolean>>({
    trend: true,
    models: true,
    keywords: true,
    competitors: true,
    geo: true,
    images: false,
    mentions: false,
    summary: true,
  });

  const { data, isLoading } = useQuery<DashboardData>({
    queryKey: ["ai-visibility"],
    queryFn: () => apiRequest("/api/admin/ai-visibility"),
  });

  const { data: audit } = useQuery<AuditResult>({
    queryKey: ["seo-audit"],
    queryFn: () => apiRequest<AuditResult>("/api/admin/seo-audit"),
    staleTime: 5 * 60_000,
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
  const geoChecks = audit?.checks?.filter(c => c.category === "llm-geo") || [];
  const geoScore = geoChecks.length > 0 ? Math.round(geoChecks.reduce((s, c) => s + c.score, 0) / geoChecks.reduce((s, c) => s + c.maxScore, 0) * 100) : 0;

  const allModels = new Set<string>();
  data?.keywordResults?.forEach(kw => Object.keys(kw.models).forEach(m => allModels.add(m)));
  const modelCoverage = Array.from(allModels).map(model => {
    const total = data?.keywordResults?.length || 0;
    const cited = data?.keywordResults?.filter(kw => kw.models[model]?.cited).length || 0;
    return { model, cited, total, rate: total > 0 ? Math.round(cited / total * 100) : 0 };
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-stone-400" data-testid="loading-llm-rapport">
        <Loader2 size={20} className="animate-spin mr-3" />
        <span>{t("lLMRapportPage:lasterLlmRapport")}</span>
      </div>
    );
  }

  const hasData = data && data.currentScore !== null;

  return (
    <div className="space-y-6" data-testid="panel-llm-rapport">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2">
            <Bot size={20} className="text-stone-600" />
            {t("lLMRapportPage:lLMRapport")}
          </h2>
          <p className="text-sm text-stone-500 mt-0.5">{t("lLMRapportPage:aISynlighetSiteringsrateOgGeo")}</p>
        </div>
        <div className="flex items-center gap-2">
          {data?.lastCheckedAt && (
            <span className="text-xs text-stone-400">Sist: {new Date(data.lastCheckedAt).toLocaleDateString("nb-NO")}</span>
          )}
          <Button
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="bg-stone-900 text-white hover:bg-stone-800 text-sm px-4 py-2"
            data-testid="button-run-llm-check"
          >
            {runMutation.isPending ? <><Loader2 size={14} className="animate-spin mr-2" />{t("lLMRapportPage:kjoerer")}</> : <><RefreshCw size={14} className="mr-2" />{t("lLMRapportPage:kjoerFullSjekk")}</>}
          </Button>
        </div>
      </div>

      {!hasData ? (
        <div className="bg-white border border-stone-200 p-12 text-center" data-testid="llm-empty-state">
          <Bot size={40} className="mx-auto text-stone-300 mb-4" />
          <p className="text-stone-600 font-medium">{t("lLMRapportPage:ingenAiSynlighetsdataEnnaa")}</p>
          <p className="text-sm text-stone-500 mt-2">{t("lLMRapportPage:kjoerEnFullSjekkFor")}</p>
          <Button onClick={() => runMutation.mutate()} disabled={runMutation.isPending} className="mt-4 bg-stone-900 text-white hover:bg-stone-800 text-sm px-6 py-2.5" data-testid="button-first-llm-check">
            {runMutation.isPending ? <Loader2 size={14} className="animate-spin mr-2" /> : <Search size={14} className="mr-2" />}
            {t("lLMRapportPage:kjoerFoersteSjekk")}
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4" data-testid="llm-kpi-cards">
            <div className="bg-white border border-stone-200 p-5 col-span-2 lg:col-span-1 flex flex-col items-center justify-center" data-testid="card-llm-score">
              <ScoreRing score={data.currentScore ?? 0} />
              <div className="mt-2 flex items-center gap-2">
                <span className="text-xs font-medium text-stone-700">AI Visibility</span>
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

            <div className="bg-white border border-stone-200 p-5" data-testid="card-visibility-gap">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><TrendingUp size={14} className="text-stone-600" /></div>
              </div>
              <p className="text-2xl font-bold text-stone-900 tabular-nums">{data.visibilityGap !== null ? (data.visibilityGap > 0 ? `+${data.visibilityGap.toFixed(1)}` : data.visibilityGap.toFixed(1)) : "—"}</p>
              <p className="text-xs text-stone-500 mt-1">Visibility Gap</p>
              <p className="text-[10px] text-stone-400 mt-0.5">LLM vs SERP</p>
            </div>

            <div className="bg-white border border-stone-200 p-5" data-testid="card-geo-score">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><Shield size={14} className="text-stone-600" /></div>
              </div>
              <p className="text-2xl font-bold tabular-nums" style={{ color: geoScore >= 80 ? "#D4AF37" : geoScore >= 50 ? "#78716c" : "#57534e" }}>{geoScore}%</p>
              <p className="text-xs text-stone-500 mt-1">GEO-score</p>
              <p className="text-[10px] text-stone-400 mt-0.5">{geoChecks.length} sjekker</p>
            </div>
          </div>

          {(data.serpFeatures.featuredSnippetCount > 0 || data.serpFeatures.paaCount > 0) && (
            <div className="grid grid-cols-3 gap-4" data-testid="llm-serp-features">
              <div className="bg-white border border-stone-200 p-4">
                <p className="text-xs text-stone-500 mb-1">Featured Snippets</p>
                <p className="text-xl font-bold text-stone-900 tabular-nums">{data.serpFeatures.featuredSnippetCount}</p>
              </div>
              <div className="bg-white border border-stone-200 p-4">
                <p className="text-xs text-stone-500 mb-1">Egne Snippets</p>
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
            <div className="bg-white border border-stone-200" data-testid="panel-llm-trend">
              <button onClick={() => toggle("trend")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-trend">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <TrendingUp size={16} className="text-stone-500" />
                  Score-utvikling over tid
                </h3>
                {expandedSection.trend ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
              </button>
              {expandedSection.trend && (
                <div className="border-t border-stone-100 px-4 py-5">
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={data.history.map(h => ({ name: `Uke ${h.weekNumber}`, score: h.score, citation: h.citationRate, sov: h.avgShareOfVoice }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#a8a29e" }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#a8a29e" }} />
                      <Tooltip
                        contentStyle={{ border: "1px solid #e7e5e4", boxShadow: "none", fontSize: 12 }}
                        formatter={(value: number, name: string) => {
                          const labels: Record<string, string> = { score: "Synlighetsscore", citation: "Siteringsrate", sov: "Share of Voice" };
                          return [`${value}%`, labels[name] || name];
                        }}
                      />
                      <Line type="monotone" dataKey="score" stroke="#D4AF37" strokeWidth={2} dot={{ fill: "#D4AF37", r: 3 }} />
                      <Line type="monotone" dataKey="citation" stroke="#78716c" strokeWidth={1.5} dot={{ fill: "#78716c", r: 2 }} strokeDasharray="4 4" />
                      <Line type="monotone" dataKey="sov" stroke="#a8a29e" strokeWidth={1.5} dot={{ fill: "#a8a29e", r: 2 }} strokeDasharray="2 2" />
                    </LineChart>
                  </ResponsiveContainer>
                  <div className="flex items-center justify-center gap-6 mt-3 text-xs text-stone-500">
                    <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-[#D4AF37] inline-block" />Score</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-[#78716c] inline-block" style={{ borderTop: "1px dashed" }} />Sitering</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-[#a8a29e] inline-block" style={{ borderTop: "1px dotted" }} />SoV</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {modelCoverage.length > 0 && (
            <div className="bg-white border border-stone-200" data-testid="panel-model-coverage">
              <button onClick={() => toggle("models")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-models">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <Bot size={16} className="text-stone-500" />
                  Modelldekning
                </h3>
                {expandedSection.models ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
              </button>
              {expandedSection.models && (
                <div className="border-t border-stone-100 p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {modelCoverage.map(mc => {
                      const label = mc.model.includes("claude") ? "Claude" : mc.model.includes("gpt") ? "GPT-4o" : mc.model.includes("sonar") ? "Perplexity" : mc.model;
                      return (
                        <div key={mc.model} className="border border-stone-200 p-4" data-testid={`model-card-${mc.model}`}>
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-sm font-medium text-stone-900">{label}</span>
                            <span className="text-sm font-bold tabular-nums" style={{ color: mc.rate >= 60 ? "#D4AF37" : mc.rate >= 30 ? "#78716c" : "#57534e" }}>{mc.rate}%</span>
                          </div>
                          <div className="w-full h-2 bg-stone-100 overflow-hidden">
                            <div className="h-full transition-all duration-700" style={{ width: `${mc.rate}%`, backgroundColor: mc.rate >= 60 ? "#D4AF37" : mc.rate >= 30 ? "#78716c" : "#57534e" }} />
                          </div>
                          <p className="text-[10px] text-stone-400 mt-1.5">{t("lLMRapportPage:mcCitedAvMcTotalSoekeordSitert", { cited: mc.cited, total: mc.total })}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="bg-white border border-stone-200" data-testid="panel-llm-keywords">
            <button onClick={() => toggle("keywords")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-llm-keywords">
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Search size={16} className="text-stone-500" />
                Keyword-resultater ({sortedKeywords.length})
              </h3>
              {expandedSection.keywords ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>
            {expandedSection.keywords && (
              <div className="border-t border-stone-100">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-llm-keywords">
                    <thead>
                      <tr className="border-b border-stone-100">
                        <th className="text-left px-4 py-3">
                          <button onClick={() => handleKwSort("keyword")} className="flex items-center gap-1 text-xs uppercase tracking-wider font-medium text-stone-500 hover:text-stone-800" data-testid="llm-sort-keyword">
                            Keyword {kwSort === "keyword" && (kwSortDir === "desc" ? <ChevronDown size={12} /> : <ChevronUp size={12} />)}
                          </button>
                        </th>
                        <th className="text-left px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">LLM-modeller</th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">SERP</th>
                        <th className="text-right px-3 py-3">
                          <button onClick={() => handleKwSort("sov")} className="flex items-center gap-1 text-xs uppercase tracking-wider font-medium text-stone-500 hover:text-stone-800 ml-auto" data-testid="llm-sort-sov">
                            SoV {kwSort === "sov" && (kwSortDir === "desc" ? <ChevronDown size={12} /> : <ChevronUp size={12} />)}
                          </button>
                        </th>
                        <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Endring</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedKeywords.map(kw => (
                        <tr key={kw.keyword} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`llm-row-${kw.keyword}`}>
                          <td className="px-4 py-3 text-stone-900 font-medium text-xs">{kw.keyword}</td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(kw.models).map(([model, modelData]) => (
                                <ModelBadge key={model} model={model} data={modelData} />
                              ))}
                              {Object.keys(kw.models).length === 0 && <span className="text-xs text-stone-400">Ingen data</span>}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center">
                            {kw.serpPosition ? <span className="text-xs font-semibold text-stone-700">#{kw.serpPosition}</span> : <span className="text-xs text-stone-400">—</span>}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <span className={`text-xs font-semibold tabular-nums ${kw.shareOfVoice > 0 ? "text-stone-700" : "text-stone-400"}`}>{kw.shareOfVoice}%</span>
                          </td>
                          <td className="px-3 py-3 text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              {kw.sovDelta !== null && kw.sovDelta !== 0 && (
                                <span className={`text-[10px] font-semibold inline-flex items-center gap-0.5 ${kw.sovDelta > 0 ? "text-[#D4AF37]" : "text-stone-500"}`}>
                                  {kw.sovDelta > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                                  {kw.sovDelta > 0 ? "+" : ""}{kw.sovDelta}% SoV
                                </span>
                              )}
                              {kw.positionDelta !== null && kw.positionDelta !== 0 && (
                                <span className={`text-[10px] font-medium inline-flex items-center gap-0.5 ${kw.positionDelta > 0 ? "text-[#D4AF37]" : "text-stone-500"}`}>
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

          <div className="bg-white border border-stone-200" data-testid="panel-llm-competitors">
            <button onClick={() => toggle("competitors")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-llm-competitors">
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Eye size={16} className="text-stone-500" />
                Konkurrentanalyse ({data.topCompetitors.length})
              </h3>
              {expandedSection.competitors ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>
            {expandedSection.competitors && data.topCompetitors.length > 0 && (
              <div className="border-t border-stone-100 overflow-x-auto">
                <table className="w-full text-sm" data-testid="table-llm-competitors">
                  <thead>
                    <tr className="border-b border-stone-100">
                      <th className="text-left px-4 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Konkurrent</th>
                      <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">AI-nevnelser</th>
                      <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Snitt AI-pos</th>
                      <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Snitt SERP-pos</th>
                      <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">{t("lLMRapportPage:soekeord")}</th>
                      <th className="text-center px-3 py-3 text-xs uppercase tracking-wider font-medium text-stone-500">Trend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topCompetitors.map((comp, i) => (
                      <tr key={comp.name} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`llm-competitor-${i}`}>
                        <td className="px-4 py-3 text-stone-900 font-medium text-xs capitalize">{comp.name}</td>
                        <td className="px-3 py-3 text-center text-xs text-stone-700 tabular-nums">{comp.aiMentions}</td>
                        <td className="px-3 py-3 text-center text-xs text-stone-700 tabular-nums">{comp.avgAiPosition !== null ? `#${comp.avgAiPosition}` : "—"}</td>
                        <td className="px-3 py-3 text-center text-xs text-stone-700 tabular-nums">{comp.avgSerpPosition !== null ? `#${comp.avgSerpPosition}` : "—"}</td>
                        <td className="px-3 py-3 text-center text-xs text-stone-500 tabular-nums">{comp.keywordsTracked}</td>
                        <td className="px-3 py-3 text-center">
                          {comp.trend !== null && comp.trend !== 0 ? (
                            <span className={`text-[10px] font-semibold inline-flex items-center gap-0.5 ${comp.trend > 0 ? "text-stone-500" : "text-[#D4AF37]"}`}>
                              {comp.trend > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                              {comp.trend > 0 ? "+" : ""}{comp.trend}
                            </span>
                          ) : <span className="text-[10px] text-stone-400">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {expandedSection.competitors && data.topCompetitors.length === 0 && (
              <div className="border-t border-stone-100 px-6 py-6 text-center text-stone-500 text-xs">Ingen konkurrentdata</div>
            )}
          </div>

          {geoChecks.length > 0 && (
            <div className="bg-white border border-stone-200" data-testid="panel-geo-checks">
              <button onClick={() => toggle("geo")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-geo">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <Shield size={16} className="text-stone-500" />
                  GEO-optimalisering
                  <span className="text-xs font-bold tabular-nums" style={{ color: geoScore >= 80 ? "#D4AF37" : geoScore >= 50 ? "#78716c" : "#57534e" }}>{geoScore}%</span>
                </h3>
                {expandedSection.geo ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
              </button>
              {expandedSection.geo && (
                <div className="border-t border-stone-100 divide-y divide-stone-50">
                  {geoChecks.map(check => (
                    <div key={check.id} className="flex items-start gap-3 px-6 py-3" data-testid={`geo-check-${check.id}`}>
                      <StatusIcon status={check.status} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-stone-900">{check.name}</span>
                          <span className="text-xs text-stone-400">{check.score}/{check.maxScore}</span>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">{check.description}</p>
                        {check.details && check.details.length > 0 && (
                          <ul className="mt-1 space-y-0.5">
                            {check.details.map((d, i) => (
                              <li key={i} className="text-xs text-stone-400 pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-stone-300">{d}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {data.imageSearchData && data.imageSearchData.length > 0 && (
            <div className="bg-white border border-stone-200" data-testid="panel-llm-images">
              <button onClick={() => toggle("images")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-llm-images">
                <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                  <Image size={16} className="text-stone-500" />
                  {t("lLMRapportPage:bildesokSynlighet", { count: data.imageSearchData.length })}
                </h3>
                {expandedSection.images ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
              </button>
              {expandedSection.images && (
                <div className="border-t border-stone-100 divide-y divide-stone-50">
                  {data.imageSearchData.map(item => (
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

          <div className="bg-white border border-stone-200" data-testid="panel-llm-mentions">
            <button onClick={() => toggle("mentions")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-llm-mentions">
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <MessageSquare size={16} className="text-stone-500" />
                Tredjeparts-nevnelser ({externalMentions.length})
              </h3>
              {expandedSection.mentions ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>
            {expandedSection.mentions && (
              <div className="border-t border-stone-100">
                {externalMentions.length > 0 ? (
                  <div className="divide-y divide-stone-50">
                    {externalMentions.map(m => (
                      <div key={m.id} className="px-6 py-3 flex items-start gap-3" data-testid={`llm-mention-${m.id}`}>
                        <Globe size={14} className="text-stone-400 mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <a href={m.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-stone-700 hover:text-stone-900 truncate">
                              {m.pageTitle || m.domain || m.url}
                            </a>
                            {m.sentiment && (
                              <Badge className={`text-[10px] px-1.5 py-0 ${m.sentiment === "positive" ? "bg-stone-100 text-[#D4AF37]" : m.sentiment === "negative" ? "bg-stone-100 text-stone-600" : "bg-stone-100 text-stone-500"}`}>
                                {m.sentiment === "positive" ? "Positiv" : m.sentiment === "negative" ? "Negativ" : t("lLMRapportPage:noeytral")}
                              </Badge>
                            )}
                          </div>
                          {m.snippet && <p className="text-xs text-stone-500 mt-0.5 line-clamp-2">{m.snippet}</p>}
                          <div className="flex items-center gap-3 mt-1 text-[10px] text-stone-400">
                            {m.domain && <span>{m.domain}</span>}
                            {m.brandVariant && <span>{t("lLMRapportPage:soekeord")}: {m.brandVariant}</span>}
                            <span>{new Date(m.checkedAt).toLocaleDateString("nb-NO")}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="px-6 py-6 text-center text-stone-500 text-xs">Ingen tredjeparts-nevnelser funnet</div>
                )}
              </div>
            )}
          </div>

          <div className="bg-white border border-stone-200" data-testid="panel-llm-summary">
            <button onClick={() => toggle("summary")} className="w-full flex items-center justify-between px-6 py-4 hover:bg-stone-50 transition-colors" data-testid="button-toggle-llm-summary">
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Sparkles size={16} className="text-[#D4AF37]" />
                AI-oppsummering
              </h3>
              {expandedSection.summary ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
            </button>
            {expandedSection.summary && (
              <div className="border-t border-stone-100 px-6 py-5">
                {data.aiSummary ? (
                  <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-line" data-testid="text-llm-summary">{data.aiSummary}</p>
                ) : (
                  <p className="text-sm text-stone-400">{t("lLMRapportPage:ingenOppsummeringGenerertEnnaa")}</p>
                )}
                <Button
                  onClick={() => summaryMutation.mutate()}
                  disabled={summaryMutation.isPending}
                  className="mt-4 bg-stone-900 text-white hover:bg-stone-800 text-sm px-4 py-2"
                  data-testid="button-generate-summary"
                >
                  {summaryMutation.isPending ? <><Loader2 size={14} className="animate-spin mr-2" />Genererer...</> : <><Sparkles size={14} className="mr-2" />Generer oppsummering</>}
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
