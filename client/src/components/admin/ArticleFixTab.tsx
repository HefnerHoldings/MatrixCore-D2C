import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  Wrench,
  Zap,
  RotateCcw,
} from "lucide-react";

interface Fix {
  id: string;
  fixType: string;
  category: string;
  description: string;
  severity: "critical" | "warning";
  detailName: string;
}

interface ArticleFixOpportunity {
  id: string;
  title: string;
  slug: string;
  status: string;
  seoScore: number | null;
  llmScore: number | null;
  readabilityScore: number | null;
  conversionScore: number | null;
  fixes: Fix[];
  fixCount: number;
  criticalCount: number;
  improvementPotential: number;
}

type FixStatus = "idle" | "running" | "done" | "failed";

interface FixProgress {
  [fixId: string]: FixStatus;
}

function scoreChip(score: number | null, label: string) {
  if (score === null) return null;
  const color =
    score >= 75
      ? "bg-stone-100 text-stone-700"
      : score >= 50
      ? "bg-stone-100 text-stone-600"
      : "bg-stone-100 text-stone-600";
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold ${color}`}
      title={`${label}: ${score}`}
    >
      {label} {score}
    </span>
  );
}

const FIX_TYPE_LABELS: Record<string, string> = {
  meta_title: "Meta-tittel",
  meta_description: "Meta-beskrivelse",
  headings: "Overskriftsstruktur",
  internal_links: "Internlenker",
  faq: "FAQ-schema",
  short_answer: "Kort svar",
  definitions: "Definisjoner",
  citations: "Kildehenvisninger",
  fact_density: "Faktatetthet",
};

const CATEGORY_COLORS: Record<string, string> = {
  SEO: "bg-stone-50 text-stone-700 border border-stone-200",
  LLM: "bg-stone-50 text-stone-700 border border-stone-200",
};

function ArticleRow({
  article,
  selected,
  onToggleFix,
  fixProgress,
  updatedScores,
}: {
  article: ArticleFixOpportunity;
  selected: Set<string>;
  onToggleFix: (fixId: string) => void;
  fixProgress: FixProgress;
  updatedScores: Record<string, { seoScore?: number; llmScore?: number; readabilityScore?: number }>;
}) {
  const [expanded, setExpanded] = useState(false);

  const scores = updatedScores[article.id] || {};
  const seoScore = scores.seoScore ?? article.seoScore;
  const llmScore = scores.llmScore ?? article.llmScore;
  const lix = scores.readabilityScore ?? article.readabilityScore;

  const hasProgress = article.fixes.some((f) => fixProgress[f.id] && fixProgress[f.id] !== "idle");

  return (
    <div
      className="border border-stone-200 rounded overflow-hidden"
      data-testid={`card-article-fix-${article.id}`}
    >
      <button
        className="w-full flex items-center gap-3 px-4 py-3 bg-white hover:bg-stone-50 text-left"
        onClick={() => setExpanded(!expanded)}
        data-testid={`button-expand-article-${article.id}`}
      >
        <span className="text-stone-400">
          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="text-sm font-medium text-[#1C1C1C] truncate block">{article.title}</span>
          <span className="text-xs text-stone-400">{article.slug}</span>
        </span>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {scoreChip(seoScore, "SEO")}
          {scoreChip(llmScore, "LLM")}
          {scoreChip(lix, "LIX")}
          {article.conversionScore !== null && scoreChip(article.conversionScore, "Konv")}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0 ml-2">
          {article.criticalCount > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs bg-stone-50 text-stone-500 border border-stone-200">
              <AlertCircle size={11} /> {article.criticalCount} krit.
            </span>
          )}
          {article.fixCount > 0 && (
            <span className="text-xs text-stone-500">{article.fixCount} fikser</span>
          )}
          {article.fixCount === 0 && (
            <span className="text-xs text-[#D4AF37] flex items-center gap-1">
              <CheckCircle2 size={12} /> OK
            </span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-stone-100 bg-stone-50 px-4 py-3 space-y-2">
          {article.fixes.length === 0 ? (
            <p className="text-sm text-stone-500 flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#D4AF37]" />
              {t("articleFixTab:ingenFikserNoedvendigArtikkelenEr")}
            </p>
          ) : (
            <>
              <p className="text-xs text-stone-500 mb-2">{t("articleFixTab:velgFikserDuVilAi")}</p>
              {["SEO", "LLM"].map((cat) => {
                const catFixes = article.fixes.filter((f) => f.category === cat);
                if (catFixes.length === 0) return null;
                return (
                  <div key={cat} className="space-y-1">
                    <p className="text-xs font-semibold text-stone-400 uppercase tracking-wide">{cat}</p>
                    {catFixes.map((fix) => {
                      const status = fixProgress[fix.id] || "idle";
                      return (
                        <label
                          key={fix.id}
                          className={`flex items-start gap-2.5 p-2 rounded cursor-pointer transition-colors ${
                            status !== "idle" ? "opacity-80" : "hover:bg-white"
                          }`}
                          data-testid={`label-fix-${fix.id}`}
                        >
                          <input
                            type="checkbox"
                            checked={selected.has(fix.id)}
                            onChange={() => status === "idle" && onToggleFix(fix.id)}
                            disabled={status !== "idle"}
                            className="mt-0.5 accent-[#D4AF37]"
                            data-testid={`checkbox-fix-${fix.id}`}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${CATEGORY_COLORS[fix.category] || "bg-stone-100 text-stone-600"}`}>
                                {FIX_TYPE_LABELS[fix.fixType] || fix.fixType}
                              </span>
                              {fix.severity === "critical" ? (
                                <span className="text-xs text-stone-500 flex items-center gap-0.5">
                                  <AlertCircle size={11} /> Kritisk
                                </span>
                              ) : (
                                <span className="text-xs text-stone-400 flex items-center gap-0.5">
                                  <AlertTriangle size={11} /> Advarsel
                                </span>
                              )}
                              {status === "running" && (
                                <span className="text-xs text-stone-500 flex items-center gap-1">
                                  <Loader2 size={11} className="animate-spin" /> {t("articleFixTab:kjoerer")}
                                </span>
                              )}
                              {status === "done" && (
                                <span className="text-xs text-[#D4AF37] flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Ferdig
                                </span>
                              )}
                              {status === "failed" && (
                                <span className="text-xs text-stone-500 flex items-center gap-1">
                                  <XCircle size={11} /> Feilet
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-stone-600 mt-0.5 leading-snug">{fix.description}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ArticleFixTab() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { data: articles, isLoading, error, refetch } = useQuery<ArticleFixOpportunity[]>({
    queryKey: ["article-fix-opportunities"],
    queryFn: () => apiRequest<ArticleFixOpportunity[]>("/api/admin/articles/fix-opportunities"),
    staleTime: 60_000,
  });

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fixProgress, setFixProgress] = useState<FixProgress>({});
  const [updatedScores, setUpdatedScores] = useState<
    Record<string, { seoScore?: number; llmScore?: number; readabilityScore?: number }>
  >({});
  const [isExecuting, setIsExecuting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [summary, setSummary] = useState<{ applied: number; failed: number } | null>(null);

  const toggleFix = useCallback((fixId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(fixId)) next.delete(fixId);
      else next.add(fixId);
      return next;
    });
  }, []);

  const selectedCount = selected.size;

  // Group selected fixes by articleId
  const fixesByArticle = (): Record<string, Fix[]> => {
    if (!articles) return {};
    const map: Record<string, Fix[]> = {};
    for (const article of articles) {
      for (const fix of article.fixes) {
        if (selected.has(fix.id)) {
          if (!map[article.id]) map[article.id] = [];
          map[article.id].push(fix);
        }
      }
    }
    return map;
  };

  const executeFixes = async () => {
    setShowConfirm(false);
    setIsExecuting(true);
    setSummary(null);

    const byArticle = fixesByArticle();
    let totalApplied = 0;
    let totalFailed = 0;

    for (const [articleId, fixes] of Object.entries(byArticle)) {
      // Mark all fixes as running
      setFixProgress((prev) => {
        const next = { ...prev };
        for (const fix of fixes) next[fix.id] = "running";
        return next;
      });

      try {
        const suggestions = fixes.map((fix) => ({
          id: fix.id,
          description: fix.description,
          action: { type: fix.fixType, payload: {} },
        }));

        const result = await apiRequest<{
          results: { suggestionId: string; success: boolean }[];
          updatedScores?: { seoScore?: number; llmScore?: number; readabilityScore?: number };
          applied: number;
          failed: number;
        }>("/api/ai/batch-optimize", {
          method: "POST",
          body: JSON.stringify({ articleId, suggestions }),
        });

        totalApplied += result.applied;
        totalFailed += result.failed;

        // Update progress per fix
        setFixProgress((prev) => {
          const next = { ...prev };
          for (const r of result.results) {
            next[r.suggestionId] = r.success ? "done" : "failed";
          }
          return next;
        });

        // Update scores in UI
        if (result.updatedScores) {
          setUpdatedScores((prev) => ({
            ...prev,
            [articleId]: result.updatedScores!,
          }));
        }
      } catch (err) {
        // Mark all as failed
        setFixProgress((prev) => {
          const next = { ...prev };
          for (const fix of fixes) next[fix.id] = "failed";
          return next;
        });
        totalFailed += fixes.length;
      }
    }

    setSummary({ applied: totalApplied, failed: totalFailed });
    setIsExecuting(false);

    // Invalidate data to refresh the table with new scores
    queryClient.invalidateQueries({ queryKey: ["article-fix-opportunities"] });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16" data-testid="status-fix-loading">
        <Loader2 className="animate-spin text-stone-400" size={28} />
        <span className="ml-3 text-stone-500 text-sm">{t("articleHub.fixTab.analyzing", "Analyserer alle artikler…")}</span>
      </div>
    );
  }

  if (error || !articles) {
    return (
      <div className="text-center py-16 text-stone-500 text-sm" data-testid="status-fix-error">
        {t("articleHub.fixTab.errorLoad", t("articleFixTab:kunneIkkeLasteAnalyseProev"))}
      </div>
    );
  }

  const totalFixes = articles.reduce((s, a) => s + a.fixCount, 0);
  const totalCritical = articles.reduce((s, a) => s + a.criticalCount, 0);
  const articlesWithFixes = articles.filter((a) => a.fixCount > 0).length;

  return (
    <div className="space-y-4" data-testid="panel-article-fix-tab">
      {/* Header Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white border border-stone-200 rounded p-3 text-center" data-testid="card-fix-stat-articles">
          <p className="text-2xl font-black text-[#1C1C1C]">{articles.length}</p>
          <p className="text-xs text-stone-500 mt-0.5">{t("articleHub.fixTab.totalArticles", "Totalt artikler")}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded p-3 text-center" data-testid="card-fix-stat-fixes">
          <p className="text-2xl font-black text-stone-500">{totalFixes}</p>
          <p className="text-xs text-stone-500 mt-0.5">{t("articleHub.fixTab.possibleFixes", "Mulige fikser")}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded p-3 text-center" data-testid="card-fix-stat-critical">
          <p className="text-2xl font-black text-stone-500">{totalCritical}</p>
          <p className="text-xs text-stone-500 mt-0.5">{t("articleHub.fixTab.criticalIssues", "Kritiske problemer")}</p>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex items-center justify-between bg-white border border-stone-200 rounded px-4 py-3">
        <div className="flex items-center gap-2">
          {selectedCount > 0 ? (
            <span className="text-sm text-stone-700">
              <span className="font-semibold text-[#D4AF37]">{selectedCount}</span> {t("articleHub.fixTab.fixesSelected", "fikser valgt")}
            </span>
          ) : (
            <span className="text-sm text-stone-400">{t("articleHub.fixTab.selectFixes", "Velg fikser i tabellen under")}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-600 border border-stone-300 rounded hover:bg-stone-50"
            onClick={() => refetch()}
            data-testid="button-refresh-analysis"
          >
            <RotateCcw size={13} />
            {t("articleHub.fixTab.refreshAnalysis", "Oppdater analyse")}
          </button>
          <button
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded text-sm font-medium transition-colors ${
              selectedCount > 0 && !isExecuting
                ? "bg-[#D4AF37] text-white hover:bg-[#B8960C]"
                : "bg-stone-200 text-stone-400 cursor-not-allowed"
            }`}
            disabled={selectedCount === 0 || isExecuting}
            onClick={() => setShowConfirm(true)}
            data-testid="button-execute-fixes"
          >
            {isExecuting ? (
              <><Loader2 size={14} className="animate-spin" /> {t("articleHub.fixTab.executing", t("articleFixTab:utfoerer"))}</>
            ) : (
              <><Zap size={14} /> {t("articleHub.fixTab.executeFixes", t("articleFixTab:utfoerCountFikser"), { count: selectedCount })}</>
            )}
          </button>
        </div>
      </div>

      {/* Confirmation Dialog */}
      {showConfirm && (
        <div className="bg-stone-50 border border-stone-200 rounded px-4 py-3 flex items-center justify-between" data-testid="panel-confirm-fixes">
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="text-stone-500 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-stone-700">{t("articleHub.fixTab.confirmTitle", t("articleFixTab:bekreftAiUtfoerelse"))}</p>
              <p className="text-xs text-stone-600 mt-0.5">
                {t("articleHub.fixTab.confirmDesc", t("articleFixTab:aIVilUtfoereFixesFikser"), { fixes: selectedCount, articles: Object.keys(fixesByArticle()).length })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 ml-4 flex-shrink-0">
            <button
              className="px-3 py-1.5 text-xs border border-stone-300 rounded hover:bg-stone-50"
              onClick={() => setShowConfirm(false)}
              data-testid="button-cancel-fixes"
            >
              {t("articleHub.fixTab.cancel", "Avbryt")}
            </button>
            <button
              className="px-3 py-1.5 text-xs bg-stone-500 text-white rounded hover:bg-stone-600"
              onClick={executeFixes}
              data-testid="button-confirm-fixes"
            >
              {t("articleHub.fixTab.confirm", t("articleFixTab:jaUtfoer"))}
            </button>
          </div>
        </div>
      )}

      {/* Summary */}
      {summary && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded border ${
            summary.failed === 0
              ? "bg-stone-50 border-stone-200 text-stone-700"
              : "bg-stone-50 border-stone-200 text-stone-600"
          }`}
          data-testid="panel-fix-summary"
        >
          {summary.failed === 0 ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span className="text-sm">
            <span className="font-semibold">{t("articleHub.fixTab.summaryApplied", t("articleFixTab:countFikserFullfoert"), { count: summary.applied })}</span>
            {summary.failed > 0 && <>{t("articleHub.fixTab.summaryFailed", ", {{count}} feilet", { count: summary.failed })}</>}{t("articleHub.fixTab.summaryScores", ". Scores er oppdatert.")}
          </span>
        </div>
      )}

      {/* Article List */}
      <div className="space-y-2">
        {articles.map((article) => (
          <ArticleRow
            key={article.id}
            article={article}
            selected={selected}
            onToggleFix={toggleFix}
            fixProgress={fixProgress}
            updatedScores={updatedScores}
          />
        ))}
        {articles.length === 0 && (
          <div className="text-center py-12 text-stone-400 text-sm" data-testid="status-no-articles">
            {t("articleHub.fixTab.noArticles", "Ingen artikler funnet.")}
          </div>
        )}
      </div>

      {totalFixes === 0 && articles.length > 0 && (
        <div className="text-center py-4 text-[#D4AF37] text-sm flex items-center justify-center gap-2" data-testid="status-all-good">
          <CheckCircle2 size={16} />
          {t("articleHub.fixTab.allGood", t("articleFixTab:alleArtiklerErIGod"))}
        </div>
      )}
    </div>
  );
}
