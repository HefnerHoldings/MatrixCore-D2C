import { useState, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles, RefreshCw, Check, ChevronDown, ChevronRight,
  Undo, Loader2, Zap, AlertCircle, Clock
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { ArticleVersion } from "@shared/schema";

interface AuditSuggestion {
  id: string;
  type: string;
  description: string;
  priority: "high" | "medium" | "low";
  action: {
    type: string;
    payload: Record<string, unknown>;
  };
}

interface AuditCategory {
  id: string;
  label: string;
  score: number;
  maxScore: number;
  status: "good" | "warning" | "bad";
  suggestions: AuditSuggestion[];
}

interface AuditResult {
  categories: AuditCategory[];
  overallScore: number;
}

interface ArticleAIPanelProps {
  articleId?: string;
  content: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  keywords?: string;
  featuredImageUrl?: string;
  featuredImageAlt?: string;
  excerpt?: string;
  onContentUpdate: (content: string) => void;
  onMetaTitleUpdate?: (metaTitle: string) => void;
  onMetaDescriptionUpdate?: (metaDescription: string) => void;
  onRestoreVersion: (versionId: string) => void;
}

function getScoreColor(score: number): string {
  if (score >= 70) return "#22c55e";
  if (score >= 40) return "#eab308";
  return "#ef4444";
}

function getScoreBg(status: "good" | "warning" | "bad"): string {
  if (status === "good") return "bg-stone-50 border-stone-200";
  if (status === "warning") return "bg-stone-50 border-stone-200";
  return "bg-stone-50 border-stone-200";
}

function getScoreDot(status: "good" | "warning" | "bad"): string {
  if (status === "good") return "bg-[#D4AF37]";
  if (status === "warning") return "bg-stone-500";
  return "bg-stone-500";
}

function getPriorityBadge(priority: "high" | "medium" | "low") {
  const styles = {
    high: "bg-stone-100 text-stone-600 border-stone-200",
    medium: "bg-stone-100 text-stone-600 border-stone-200",
    low: "bg-stone-100 text-stone-700 border-stone-200",
  };
  return (
    <Badge variant="outline" className={`text-[9px] h-4 px-1 ${styles[priority]}`}>
      <PriorityLabel priority={priority} />
    </Badge>
  );
}

function PriorityLabel({ priority }: { priority: "high" | "medium" | "low" }) {
  const { t } = useTranslation();
  const labels: Record<string, string> = {
    high: t("articleHub.aiPanel.priority.high", t("articleAIPanel:hoey")),
    medium: t("articleHub.aiPanel.priority.medium", "Middels"),
    low: t("articleHub.aiPanel.priority.low", "Lav"),
  };
  return <>{labels[priority]}</>;
}

function OverallScoreCircle({ score }: { score: number }) {
  const { t } = useTranslation();
  const color = getScoreColor(score);
  const size = 80;
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-1" data-testid="ai-overall-score">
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
          <span className="text-lg font-bold" style={{ color }}>{score}</span>
        </div>
      </div>
      <span className="text-[10px] font-medium text-stone-500 uppercase tracking-wide">{t("articleHub.aiPanel.totalScore", "Total score")}</span>
    </div>
  );
}

export function ArticleAIPanel({
  articleId,
  content,
  title,
  metaTitle,
  metaDescription,
  keywords,
  featuredImageUrl,
  featuredImageAlt,
  excerpt,
  onContentUpdate,
  onMetaTitleUpdate,
  onMetaDescriptionUpdate,
  onRestoreVersion,
}: ArticleAIPanelProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [appliedSuggestions, setAppliedSuggestions] = useState<Set<string>>(new Set());
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [isBatchOptimizing, setIsBatchOptimizing] = useState(false);
  const { data: versions = [] } = useQuery<ArticleVersion[]>({
    queryKey: [`/api/articles/${articleId}/versions`],
    enabled: !!articleId,
  });

  const { data: aiChangesData } = useQuery<{ changes: Array<{ id: string; description: string; actionType: string; versionId: string | null; createdAt: string }> }>({
    queryKey: [`/api/ai/article-changes/${articleId}`],
    enabled: !!articleId,
  });
  const aiChanges = aiChangesData?.changes || [];

  const hasAutoAnalyzed = useRef(false);

  const handleAnalyze = useCallback(async () => {
    if (!content || !title) {
      toast({ title: t("articleHub.aiPanel.missingContent", "Mangler innhold"), description: t("articleHub.aiPanel.missingContentDesc", "Artikkelen trenger tittel og innhold for analyse."), variant: "destructive" });
      return;
    }

    setIsAnalyzing(true);
    setAppliedSuggestions(new Set());
    try {
      const response = await apiRequest("POST", "/api/ai/article-audit", {
        content, title, metaTitle, metaDescription, keywords, featuredImageUrl, featuredImageAlt, excerpt,
      });
      const result = await response.json();
      setAuditResult(result);

      const allExpanded: Record<string, boolean> = {};
      result.categories?.forEach((cat: AuditCategory) => {
        if (cat.status !== "good") allExpanded[cat.id] = true;
      });
      setExpandedCategories(allExpanded);
    } catch {
      toast({ title: t("articleHub.aiPanel.analysisError", "Analysefeil"), description: t("articleHub.aiPanel.analysisErrorDesc", "Kunne ikke analysere artikkelen."), variant: "destructive" });
    } finally {
      setIsAnalyzing(false);
    }
  }, [content, title, metaTitle, metaDescription, keywords, featuredImageUrl, featuredImageAlt, excerpt, toast, t]);

  useEffect(() => {
    if (!hasAutoAnalyzed.current && content && title && !auditResult && !isAnalyzing) {
      hasAutoAnalyzed.current = true;
      handleAnalyze();
    }
  }, [content, title, handleAnalyze, auditResult, isAnalyzing]);

  const handleApplySuggestion = async (suggestion: AuditSuggestion) => {
    if (!articleId) {
      toast({ title: t("articleHub.aiPanel.saveFirst", t("articleAIPanel:lagreFoerst")), description: t("articleHub.aiPanel.saveFirstDesc", t("articleAIPanel:artikkelenMaaLagresFoerAi")), variant: "destructive" });
      return;
    }

    setApplyingId(suggestion.id);
    try {
      const response = await apiRequest("POST", "/api/ai/apply-suggestion", {
        articleId,
        suggestion,
      });
      const result = await response.json();

      if (result.content) onContentUpdate(result.content);
      if (result.metaTitle && onMetaTitleUpdate) onMetaTitleUpdate(result.metaTitle);
      if (result.metaDescription && onMetaDescriptionUpdate) onMetaDescriptionUpdate(result.metaDescription);

      setAppliedSuggestions(prev => new Set(prev).add(suggestion.id));

      queryClient.invalidateQueries({ queryKey: [`/api/articles/${articleId}/versions`] });
      queryClient.invalidateQueries({ queryKey: [`/api/ai/article-changes/${articleId}`] });

      toast({ title: t("articleHub.aiPanel.suggestionApplied", t("articleAIPanel:forslagUtfoert")), description: suggestion.description });
    } catch {
      toast({ title: t("articleHub.aiPanel.applyError", "Feil"), description: t("articleHub.aiPanel.applyErrorDesc", t("articleAIPanel:kunneIkkeUtfoereForslaget")), variant: "destructive" });
    } finally {
      setApplyingId(null);
    }
  };

  const handleBatchOptimize = async () => {
    if (!articleId || !auditResult) return;

    const pendingSuggestions = auditResult.categories
      .flatMap(cat => cat.suggestions)
      .filter(s => !appliedSuggestions.has(s.id));

    if (pendingSuggestions.length === 0) {
      toast({ title: t("articleHub.aiPanel.noSuggestions", "Ingen forslag"), description: t("articleHub.aiPanel.noSuggestionsDesc", t("articleAIPanel:alleForslagErAlleredeUtfoert")) });
      return;
    }

    setIsBatchOptimizing(true);
    try {
      const response = await apiRequest("POST", "/api/ai/batch-optimize", {
        articleId,
        suggestions: pendingSuggestions,
      });
      const result = await response.json();

      if (result.article?.content) onContentUpdate(result.article.content);
      if (result.article?.metaTitle && onMetaTitleUpdate) onMetaTitleUpdate(result.article.metaTitle);
      if (result.article?.metaDescription && onMetaDescriptionUpdate) onMetaDescriptionUpdate(result.article.metaDescription);

      const successIds = result.results?.filter((r: { suggestionId: string; success: boolean; error?: string }) => r.success).map((r: { suggestionId: string; success: boolean; error?: string }) => r.suggestionId) || [];
      setAppliedSuggestions(prev => {
        const next = new Set(prev);
        successIds.forEach((id: string) => next.add(id));
        return next;
      });

      queryClient.invalidateQueries({ queryKey: [`/api/articles/${articleId}/versions`] });
      queryClient.invalidateQueries({ queryKey: [`/api/ai/article-changes/${articleId}`] });

      toast({
        title: t("articleHub.aiPanel.batchDone", "Batch-optimalisering ferdig"),
        description: t("articleHub.aiPanel.batchDoneDesc", t("articleAIPanel:appliedForbedringerUtfoertFailedFeilet"), { applied: result.applied || 0, failed: result.failed || 0 }),
      });
    } catch {
      toast({ title: t("articleHub.aiPanel.applyError", "Feil"), description: t("articleHub.aiPanel.batchError", "Batch-optimalisering feilet."), variant: "destructive" });
    } finally {
      setIsBatchOptimizing(false);
    }
  };

  const toggleCategory = (id: string) => {
    setExpandedCategories(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const pendingCount = auditResult
    ? auditResult.categories.flatMap(c => c.suggestions).filter(s => !appliedSuggestions.has(s.id)).length
    : 0;

  return (
    <div className="w-full overflow-y-auto text-sm" data-testid="article-ai-panel">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-stone-800 uppercase tracking-wide flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
          {t("articleHub.aiPanel.heading", "AI Optimalisering")}
        </h3>
      </div>

      <div className="space-y-2 mb-3">
        <Button
          size="sm"
          className="w-full bg-[#D4AF37] hover:bg-[#C4A030] text-black text-xs h-8"
          onClick={handleAnalyze}
          disabled={isAnalyzing || !content || !title}
          data-testid="button-ai-analyze"
        >
          {isAnalyzing ? (
            <><Loader2 size={12} className="mr-1.5 animate-spin" /> {t("articleHub.aiPanel.analyzing", "Analyserer...")}</>
          ) : (
            <><Sparkles size={12} className="mr-1.5" /> {t("articleHub.aiPanel.analyze", "Analyser artikkel")}</>
          )}
        </Button>

        {auditResult && pendingCount > 0 && articleId && (
          <Button
            size="sm"
            variant="outline"
            className="w-full text-xs h-7 border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10"
            onClick={handleBatchOptimize}
            disabled={isBatchOptimizing}
            data-testid="button-ai-batch-optimize"
          >
            {isBatchOptimizing ? (
              <><Loader2 size={11} className="mr-1.5 animate-spin" /> {t("articleHub.aiPanel.optimizing", "Optimaliserer...")}</>
            ) : (
              <><Zap size={11} className="mr-1.5" /> {t("articleHub.aiPanel.optimizeAll", "Optimaliser alt ({{count}})", { count: pendingCount })}</>
            )}
          </Button>
        )}
      </div>

      {isAnalyzing && !auditResult && (
        <div className="flex items-center justify-center py-8 gap-2 text-stone-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="text-xs">{t("articleHub.aiPanel.analyzingArticle", "AI analyserer artikkelen...")}</span>
        </div>
      )}

      {!auditResult && !isAnalyzing && (
        <p className="text-xs text-stone-500 text-center py-6">
          {t("articleHub.aiPanel.noResultHint", t("articleAIPanel:klikkAnalyserArtikkelForAa"))}
        </p>
      )}

      {auditResult && (
        <>
          <div className="flex justify-center mb-4 py-2 bg-stone-50 rounded-none">
            <OverallScoreCircle score={auditResult.overallScore} />
          </div>

          <div className="space-y-2 mb-4">
            {auditResult.categories.map(cat => {
              const isExpanded = expandedCategories[cat.id] || false;
              const pct = cat.maxScore > 0 ? Math.round((cat.score / cat.maxScore) * 100) : 0;
              const appliedCount = cat.suggestions.filter(s => appliedSuggestions.has(s.id)).length;

              return (
                <div key={cat.id} className={`border rounded-none overflow-hidden ${getScoreBg(cat.status)}`} data-testid={`ai-category-${cat.id}`}>
                  <button
                    onClick={() => toggleCategory(cat.id)}
                    className="flex items-center gap-1.5 w-full px-2.5 py-2 text-xs font-medium text-stone-700 hover:text-stone-900"
                    data-testid={`toggle-ai-category-${cat.id}`}
                  >
                    {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                    <span className={`w-2 h-2 rounded-full shrink-0 ${getScoreDot(cat.status)}`} />
                    <span className="flex-1 text-left truncate">{cat.label}</span>
                    {appliedCount > 0 && appliedCount === cat.suggestions.length && (
                      <Check className="w-3 h-3 text-[#D4AF37]" />
                    )}
                    <Badge
                      variant="outline"
                      className="text-[10px] h-4 px-1.5 ml-1"
                      style={{ borderColor: getScoreColor(pct), color: getScoreColor(pct) }}
                    >
                      {cat.score}/{cat.maxScore}
                    </Badge>
                  </button>

                  {isExpanded && cat.suggestions.length > 0 && (
                    <div className="px-2.5 pb-2 space-y-1.5">
                      {cat.suggestions.map(suggestion => {
                        const isApplied = appliedSuggestions.has(suggestion.id);
                        const isApplying = applyingId === suggestion.id;

                        return (
                          <div
                            key={suggestion.id}
                            className={`p-2 rounded text-xs ${isApplied ? "bg-stone-50/50 border border-stone-200" : "bg-white/70 border border-stone-200"}`}
                            data-testid={`ai-suggestion-${suggestion.id}`}
                          >
                            <div className="flex items-start gap-1.5 mb-1">
                              {getPriorityBadge(suggestion.priority)}
                              <p className="text-stone-700 flex-1 leading-relaxed">{suggestion.description}</p>
                            </div>
                            {!isApplied && articleId && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 text-[10px] mt-1 border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10"
                                onClick={() => handleApplySuggestion(suggestion)}
                                disabled={isApplying || isBatchOptimizing}
                                data-testid={`button-accept-suggestion-${suggestion.id}`}
                              >
                                {isApplying ? (
                                  <><Loader2 size={10} className="mr-1 animate-spin" /> {t("articleHub.aiPanel.applying", t("articleAIPanel:utfoerer"))}</>
                                ) : (
                                  <><Check size={10} className="mr-1" /> {t("articleHub.aiPanel.accept", "Aksepter")}</>
                                )}
                              </Button>
                            )}
                            {isApplied && (
                              <div className="flex items-center gap-1 text-[10px] text-[#D4AF37] mt-1">
                                <Check size={10} />
                                {t("articleHub.aiPanel.done", t("articleAIPanel:utfoert"))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isExpanded && cat.suggestions.length === 0 && (
                    <p className="px-2.5 pb-2 text-[10px] text-stone-500">{t("articleHub.aiPanel.noSuggestionsCat", "Ingen forbedringsforslag.")}</p>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {articleId && (aiChanges.length > 0 || versions.length > 0) && (
        <div className="border-t border-stone-200 pt-3">
          <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5 mb-2">
            <Clock className="w-3 h-3" />
            {t("articleHub.aiPanel.changeLog", "AI-endringslogg")}
          </h4>

          {aiChanges.length > 0 && (
            <div className="space-y-1 mb-3">
              {aiChanges.slice(0, 10).map((change, i) => (
                <div
                  key={change.id}
                  className="flex items-start gap-2 p-1.5 bg-stone-50 rounded text-xs"
                  data-testid={`ai-change-${i}`}
                >
                  <Sparkles className="w-3 h-3 text-[#D4AF37] mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-stone-700 leading-tight truncate">{change.description}</p>
                    <p className="text-[10px] text-stone-400 mt-0.5">
                      <span className="text-stone-500 font-medium">{change.actionType}</span>
                      {" · "}
                      {new Date(change.createdAt).toLocaleDateString("nb-NO")} {new Date(change.createdAt).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                  {change.versionId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-5 w-5 p-0 shrink-0"
                      onClick={() => onRestoreVersion(change.versionId!)}
                      data-testid={`button-ai-undo-change-${i}`}
                    >
                      <Undo size={10} />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {versions.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] text-stone-500 mb-1">{t("articleHub.aiPanel.versionHistory", t("articleAIPanel:versjonshistorikkKlikkForAaGjenopprette"))}</p>
              {versions.slice(0, 10).map(version => (
                <div
                  key={version.id}
                  className="flex items-center justify-between text-xs p-1.5 bg-stone-50 rounded"
                  data-testid={`ai-version-${version.id}`}
                >
                  <div>
                    <p className="text-stone-700">v{version.versionNumber}</p>
                    <p className="text-[10px] text-stone-500">
                      {new Date(version.createdAt).toLocaleDateString("nb-NO")} {new Date(version.createdAt).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={() => onRestoreVersion(version.id)}
                    data-testid={`button-ai-restore-version-${version.id}`}
                  >
                    <Undo size={12} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
