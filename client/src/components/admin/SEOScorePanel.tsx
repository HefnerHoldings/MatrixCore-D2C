import { useState, useEffect, useRef, useCallback } from "react";
import {
  ChevronDown, ChevronRight, Search, BarChart3, BookOpen,
  Bot, Eye, Link2, Copy, Check, Loader2, RefreshCw, ShoppingCart
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
interface ScoreDetail {
  name: string;
  score: number;
  maxScore: number;
  status: "good" | "warning" | "bad";
  suggestion?: string;
}

interface ScoreResult {
  seoScore: number;
  seoDetails: ScoreDetail[];
  readabilityScore: number;
  readabilityGrade: string;
  readabilitySuggestion?: string;
  llmScore: number;
  llmDetails: ScoreDetail[];
  articleType?: 'value' | 'conversion' | 'mixed';
  conversionScore?: number;
  conversionDetails?: ScoreDetail[];
}

interface LinkSuggestion {
  title: string;
  slug: string;
  url: string;
  relevance: string;
  anchorText?: string;
}

interface SEOScorePanelProps {
  content: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  keywords?: string;
  featuredImageUrl?: string;
  featuredImageAlt?: string;
  faqSchema?: any;
  shortAnswer?: string;
  definitions?: any;
  howToSteps?: any;
  citations?: any;
  articleId?: string;
  articleTemplate?: string;
}

function getScoreColor(score: number): string {
  if (score >= 80) return "#22c55e";
  if (score >= 50) return "#eab308";
  return "#ef4444";
}

function getStatusDotColor(status: "good" | "warning" | "bad"): string {
  if (status === "good") return "bg-[#D4AF37]";
  if (status === "warning") return "bg-stone-500";
  return "bg-stone-500";
}

function ScoreCircle({ score, label, size = 72 }: { score: number; label: string; size?: number }) {
  const color = getScoreColor(score);
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-1" data-testid={`score-circle-${label.toLowerCase()}`}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e5e7eb" strokeWidth={4} />
          <circle
            cx={size / 2} cy={size / 2} r={radius} fill="none"
            stroke={color} strokeWidth={4} strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={offset}
            className="transition-all duration-700"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-base font-bold" style={{ color }}>{score}</span>
        </div>
      </div>
      <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wide">{label}</span>
    </div>
  );
}

function DetailRow({ detail }: { detail: ScoreDetail }) {
  const pct = detail.maxScore > 0 ? (detail.score / detail.maxScore) * 100 : 0;
  return (
    <div className="py-1.5" data-testid={`detail-row-${detail.name}`}>
      <div className="flex items-center gap-1.5 mb-0.5">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotColor(detail.status)}`} />
        <span className="text-xs text-stone-700 flex-1 truncate">{detail.name}</span>
        <span className="text-[10px] text-stone-500 tabular-nums">{detail.score}/{detail.maxScore}</span>
      </div>
      <div className="w-full h-1 bg-stone-100 rounded-full overflow-hidden ml-3">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: getScoreColor(pct) }}
        />
      </div>
      {detail.suggestion && detail.score < detail.maxScore && (
        <p className="text-[10px] text-stone-500 mt-0.5 ml-3 leading-tight">{detail.suggestion}</p>
      )}
    </div>
  );
}

export function SEOScorePanel({
  content, title, metaTitle, metaDescription, keywords,
  featuredImageUrl, featuredImageAlt, faqSchema, shortAnswer,
  definitions, howToSteps, citations, articleId, articleTemplate,
}: SEOScorePanelProps) {
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [seoOpen, setSeoOpen] = useState(false);
  const [llmOpen, setLlmOpen] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [linkSuggestions, setLinkSuggestions] = useState<LinkSuggestion[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchScore = useCallback(async () => {
    if (!content || !title) return;
    setLoading(true);
    try {
      const data = await apiRequest<ScoreResult>("/api/content/score-preview", {
        method: "POST",
        body: JSON.stringify({
          content, title, metaTitle, metaDescription, keywords,
          featuredImageUrl, featuredImageAlt, faqSchema, shortAnswer,
          definitions, howToSteps, citations, articleTemplate,
        }),
      });
      setResult(data);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [content, title, metaTitle, metaDescription, keywords, featuredImageUrl, featuredImageAlt, faqSchema, shortAnswer, definitions, howToSteps, citations, articleTemplate]);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(fetchScore, 1000);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [fetchScore]);

  const fetchLinks = useCallback(async () => {
    if (!articleId) return;
    setLinksLoading(true);
    try {
      const data = await apiRequest<{ suggestions: LinkSuggestion[] }>(`/api/content/internal-links/${articleId}`);
      setLinkSuggestions(data.suggestions || []);
    } catch {
      // silent
    } finally {
      setLinksLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    if (articleId) fetchLinks();
  }, [articleId, fetchLinks]);

  const copyLink = (suggestion: LinkSuggestion) => {
    const html = `<a href="${suggestion.url}">${suggestion.anchorText || suggestion.title}</a>`;
    navigator.clipboard.writeText(html);
    setCopiedLink(suggestion.slug);
    setTimeout(() => setCopiedLink(null), 2000);
  };

  const serpTitle = (metaTitle || title || "").slice(0, 60);
  const serpDesc = (metaDescription || "").slice(0, 160);
  const serpUrl = `betakaroten.plus/blogg/${title ? title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") : ""}`;

  const lixInTarget = result ? result.readabilityScore >= 30 && result.readabilityScore <= 40 : false;

  return (
    <div className="w-full max-w-[350px] overflow-y-auto text-sm" data-testid="seo-score-panel">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-stone-800 uppercase tracking-wide flex items-center gap-1.5">
          <BarChart3 className="w-3.5 h-3.5" />
          Innholdsscore
        </h3>
        <Button variant="ghost" size="sm" onClick={fetchScore} disabled={loading} className="h-6 w-6 p-0" data-testid="btn-refresh-score">
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
        </Button>
      </div>

      {!result && !loading && (
        <p className="text-xs text-stone-500 text-center py-6">{t("sEOScorePanel:begynnAaSkriveForAa")}</p>
      )}

      {loading && !result && (
        <div className="flex items-center justify-center py-6 gap-2 text-stone-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="text-xs">Beregner score...</span>
        </div>
      )}

      {result && (
        <>
          {/* Score Circles */}
          <div className="flex justify-around mb-4 py-2 bg-stone-50 rounded-none" data-testid="score-circles">
            <ScoreCircle score={result.seoScore} label="SEO" />
            <ScoreCircle score={result.readabilityScore} label="LIX" />
            <ScoreCircle score={result.llmScore} label="LLM" />
            {result.conversionScore !== undefined && (
              <ScoreCircle score={result.conversionScore} label="KONV" />
            )}
          </div>

          {/* SEO Details */}
          <div className="border-t border-stone-100 pt-2 mb-2">
            <button
              onClick={() => setSeoOpen(!seoOpen)}
              className="flex items-center gap-1.5 w-full py-1.5 text-xs font-semibold text-stone-700 hover:text-stone-900"
              data-testid="toggle-seo-details"
            >
              {seoOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <Search className="w-3.5 h-3.5" />
              SEO-detaljer
              <Badge variant="outline" className="ml-auto text-[10px] h-4 px-1.5" style={{ borderColor: getScoreColor(result.seoScore), color: getScoreColor(result.seoScore) }}>
                {result.seoScore}/100
              </Badge>
            </button>
            {seoOpen && (
              <div className="pl-1 pb-2" data-testid="seo-details-list">
                {result.seoDetails.map((d) => (
                  <DetailRow key={d.name} detail={d} />
                ))}
              </div>
            )}
          </div>

          {/* LIX Readability */}
          <div className="border-t border-stone-100 pt-2 mb-2">
            <div className="flex items-center gap-1.5 py-1.5">
              <BookOpen className="w-3.5 h-3.5 text-stone-500" />
              <span className="text-xs font-semibold text-stone-700">Lesbarhet (LIX)</span>
            </div>
            <div className="flex items-center gap-3 pl-5 py-1" data-testid="lix-score-display">
              <span className="text-2xl font-bold" style={{ color: getScoreColor(lixInTarget ? 80 : result.readabilityScore <= 44 ? 60 : 30) }}>
                {result.readabilityScore}
              </span>
              <div className="flex-1">
                <p className="text-xs text-stone-600">{result.readabilityGrade}</p>
                {lixInTarget && (
                  <Badge className="mt-0.5 text-[9px] h-4 bg-stone-100 text-stone-700 border-stone-200">
                    Ideell for blogg
                  </Badge>
                )}
              </div>
            </div>
            <div className="pl-5 mt-1 mb-1">
              <div className="flex items-center gap-1 text-[10px] text-stone-500 mb-0.5">
                <span>20</span>
                <div className="flex-1 h-2 bg-stone-100 rounded-full relative overflow-hidden">
                  <div className="absolute h-full bg-stone-200 rounded-full" style={{ left: "16.7%", width: "16.7%" }} />
                  <div
                    className="absolute h-2 w-1.5 rounded-full bg-stone-700 top-0"
                    style={{ left: `${Math.min(Math.max((result.readabilityScore - 20) / 60, 0), 1) * 100}%` }}
                  />
                </div>
                <span>80</span>
              </div>
              <p className="text-[10px] text-stone-500">{t("sEOScorePanel:maalsone3040")}</p>
            </div>
            {result.readabilitySuggestion && (
              <p className="text-[10px] text-stone-500 pl-5 leading-tight">{result.readabilitySuggestion}</p>
            )}
          </div>

          {/* LLM/GEO Details */}
          <div className="border-t border-stone-100 pt-2 mb-2">
            <button
              onClick={() => setLlmOpen(!llmOpen)}
              className="flex items-center gap-1.5 w-full py-1.5 text-xs font-semibold text-stone-700 hover:text-stone-900"
              data-testid="toggle-llm-details"
            >
              {llmOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <Bot className="w-3.5 h-3.5" />
              LLM/GEO-detaljer
              <Badge variant="outline" className="ml-auto text-[10px] h-4 px-1.5" style={{ borderColor: getScoreColor(result.llmScore), color: getScoreColor(result.llmScore) }}>
                {result.llmScore}/100
              </Badge>
            </button>
            {llmOpen && (
              <div className="pl-1 pb-2" data-testid="llm-details-list">
                {result.llmDetails.map((d) => (
                  <DetailRow key={d.name} detail={d} />
                ))}
              </div>
            )}
          </div>

          {result.conversionScore !== undefined && result.conversionDetails && (
            <div className="border-t border-stone-100 pt-2 mb-2">
              <button
                onClick={() => setConversionOpen(!conversionOpen)}
                className="flex items-center gap-1.5 w-full py-1.5 text-xs font-semibold text-stone-700 hover:text-stone-900"
                data-testid="toggle-conversion-details"
              >
                {conversionOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <ShoppingCart className="w-3.5 h-3.5" />
                Konverteringsklarhet
                <Badge variant="outline" className="ml-auto text-[10px] h-4 px-1.5" style={{ borderColor: getScoreColor(result.conversionScore), color: getScoreColor(result.conversionScore) }}>
                  {result.conversionScore}/100
                </Badge>
              </button>
              {conversionOpen && (
                <div className="pl-1 pb-2" data-testid="conversion-details-list">
                  {result.conversionDetails.map((d) => (
                    <DetailRow key={d.name} detail={d} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SERP Preview */}
          <div className="border-t border-stone-100 pt-2 mb-2">
            <div className="flex items-center gap-1.5 py-1.5 mb-1">
              <Eye className="w-3.5 h-3.5 text-stone-500" />
              <span className="text-xs font-semibold text-stone-700">{t("sEOScorePanel:sERPForhaandsvisning")}</span>
            </div>
            <div className="bg-white border border-stone-200 rounded-none p-3" data-testid="serp-preview">
              <p className="text-sm text-stone-700 font-medium leading-tight truncate" data-testid="serp-title">
                {serpTitle || "Artikkeltittel..."}
              </p>
              <p className="text-xs text-stone-700 mt-0.5 truncate" data-testid="serp-url">
                {serpUrl}
              </p>
              <p className="text-xs text-stone-500 mt-1 line-clamp-2 leading-relaxed" data-testid="serp-description">
                {serpDesc || "Legg til en meta-beskrivelse..."}
              </p>
            </div>
            <div className="flex gap-2 mt-1.5 text-[10px] text-stone-500">
              <span>Tittel: {serpTitle.length}/60</span>
              <span>Beskrivelse: {serpDesc.length}/160</span>
            </div>
          </div>
        </>
      )}

      {/* Internal Link Suggestions */}
      {articleId && (
        <div className="border-t border-stone-100 pt-2">
          <div className="flex items-center gap-1.5 py-1.5 mb-1">
            <Link2 className="w-3.5 h-3.5 text-stone-500" />
            <span className="text-xs font-semibold text-stone-700">Internlenke-forslag</span>
            <Button variant="ghost" size="sm" onClick={fetchLinks} disabled={linksLoading} className="ml-auto h-5 w-5 p-0" data-testid="btn-refresh-links">
              {linksLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            </Button>
          </div>
          {linksLoading && linkSuggestions.length === 0 && (
            <div className="flex items-center justify-center py-3 text-stone-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
              <span className="text-xs">Henter forslag...</span>
            </div>
          )}
          {!linksLoading && linkSuggestions.length === 0 && (
            <p className="text-[10px] text-stone-500 text-center py-2">Ingen forslag tilgjengelig.</p>
          )}
          <div className="space-y-1.5" data-testid="link-suggestions-list">
            {linkSuggestions.map((s) => (
              <div
                key={s.slug}
                className="flex items-start gap-2 p-2 bg-stone-50 rounded-sm hover:bg-stone-100 transition-colors cursor-pointer group"
                onClick={() => copyLink(s)}
                data-testid={`link-suggestion-${s.slug}`}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-stone-700 font-medium truncate">{s.title}</p>
                  {s.anchorText && (
                    <p className="text-[10px] text-stone-500 truncate">Ankertekst: {s.anchorText}</p>
                  )}
                  <Badge variant="outline" className="mt-0.5 text-[9px] h-4 px-1">{s.relevance}</Badge>
                </div>
                <div className="shrink-0 mt-0.5">
                  {copiedLink === s.slug ? (
                    <Check className="w-3.5 h-3.5 text-[#D4AF37]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-stone-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
