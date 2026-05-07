import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sparkles, AlertTriangle, CheckCircle2, Wand2, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";

export interface CriticResult {
  overallScore: number;
  hookStrength: number;
  genericityScore: number;
  clarityScore: number;
  funnelFitScore: number;
  weaknessReport: string[];
  improvementSuggestions: string[];
  verdict: "excellent" | "good" | "needs_work" | "weak";
}

interface QualityReportProps {
  articleId: string;
  result: CriticResult | null;
  isRunning: boolean;
  onRun: () => void;
  onFixed: () => void;
}

const VERDICT_STYLES: Record<CriticResult["verdict"], string> = {
  excellent: "text-emerald-700 bg-emerald-50 border-emerald-200",
  good: "text-stone-700 bg-stone-50 border-stone-200",
  needs_work: "text-amber-700 bg-amber-50 border-amber-200",
  weak: "text-red-700 bg-red-50 border-red-200",
};

function ScoreCircle({ score, label }: { score: number; label: string }) {
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = score < 40 ? "#dc2626" : score < 65 ? "#ca8a04" : "#15803d";
  return (
    <div className="flex flex-col items-center gap-1" data-testid={`critic-score-${label}`}>
      <div className="relative w-12 h-12">
        <svg width="48" height="48" className="-rotate-90">
          <circle cx="24" cy="24" r={radius} fill="none" stroke="#e7e5e4" strokeWidth="3" />
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="3"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center text-xs font-bold"
          style={{ color }}
        >
          {score}
        </span>
      </div>
      <span className="text-[10px] uppercase tracking-wider text-stone-500">{label}</span>
    </div>
  );
}

function inferTargetFromWeakness(weakness: string): "title" | "excerpt" | "shortAnswer" | "metaDescription" | "section" {
  const w = weakness.toLowerCase();
  if (/hook|oppmerksomhetsfanger|tittel/.test(w)) return "title";
  if (/generisk|klisj|kommunikasjon/.test(w)) return "excerpt";
  if (/funnel|cta|kjøp|bestill/.test(w)) return "shortAnswer";
  if (/meta/.test(w)) return "metaDescription";
  return "excerpt";
}

export function QualityReport({ articleId, result, isRunning, onRun, onFixed }: QualityReportProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [fixingIndex, setFixingIndex] = useState<number | null>(null);

  const verdictLabels: Record<CriticResult["verdict"], string> = {
    excellent: t("articleHub.qualityReport.verdict.excellent", "Utmerket"),
    good: t("articleHub.qualityReport.verdict.good", "Bra"),
    needs_work: t("articleHub.qualityReport.verdict.needs_work", "Trenger arbeid"),
    weak: t("articleHub.qualityReport.verdict.weak", "Svak"),
  };

  const handleFix = async (idx: number, weakness: string) => {
    setFixingIndex(idx);
    try {
      const target = inferTargetFromWeakness(weakness);
      const res = await apiRequest<{ success: boolean; revised?: string }>(
        `/api/admin/article-hub/${articleId}/fix-segment`,
        {
          method: "POST",
          body: JSON.stringify({ weakness, target, instruction: t("articleHub.qualityReport.fixInstruction", t("qualityReport:fiksFoelgendeSvakhetWeakness"), { weakness }) }),
          headers: { "Content-Type": "application/json" },
        }
      );
      if (res.success) {
        toast({ title: t("articleHub.qualityReport.fixApplied", "AI-fix anvendt"), description: weakness.slice(0, 80) });
        onFixed();
      } else {
        toast({ title: t("articleHub.qualityReport.fixFailed", "Kunne ikke fikse"), variant: "destructive" });
      }
    } catch (err) {
      toast({ title: t("articleHub.qualityReport.fixError", "Feil ved AI-fix"), description: String(err), variant: "destructive" });
    } finally {
      setFixingIndex(null);
    }
  };

  return (
    <div className="border border-stone-200 bg-white" data-testid="quality-report">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-[#D4AF37]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.qualityReport.heading", "Kvalitets-AI")}</span>
        </div>
        <button
          onClick={onRun}
          disabled={isRunning}
          className="text-[11px] px-2.5 py-1 bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors"
          data-testid="button-run-critic"
        >
          {isRunning ? t("articleHub.qualityReport.running", t("qualityReport:kjoerer")) : result ? t("articleHub.qualityReport.rerun", t("qualityReport:kjoerPaaNytt")) : t("articleHub.qualityReport.run", t("qualityReport:kjoerAnalyse"))}
        </button>
      </div>

      {!result && !isRunning && (
        <div className="px-4 py-6 text-center text-stone-400 text-xs" data-testid="text-critic-empty">
          {t("articleHub.qualityReport.empty", t("qualityReport:klikkKjoerAnalyseForAa"))}
        </div>
      )}

      {isRunning && (
        <div className="px-4 py-6 flex items-center justify-center gap-2 text-stone-500 text-xs">
          <Loader2 size={14} className="animate-spin" />
          {t("articleHub.qualityReport.analyzing", "Analyserer artikkel...")}
        </div>
      )}

      {result && (
        <div className="px-4 py-3 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400">{t("articleHub.qualityReport.total", "Totalt")}</div>
              <div className="text-2xl font-bold text-stone-900" data-testid="text-critic-overall">{result.overallScore}</div>
            </div>
            <span
              className={`text-[10px] uppercase tracking-wider px-2 py-1 border ${VERDICT_STYLES[result.verdict]}`}
              data-testid="text-critic-verdict"
            >
              {verdictLabels[result.verdict]}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <ScoreCircle score={result.hookStrength} label={t("articleHub.qualityReport.scoreHook", "Hook")} />
            <ScoreCircle score={Math.max(0, 100 - result.genericityScore)} label={t("articleHub.qualityReport.scoreUnique", "Unik")} />
            <ScoreCircle score={result.clarityScore} label={t("articleHub.qualityReport.scoreClarity", "Klar")} />
            <ScoreCircle score={result.funnelFitScore} label={t("articleHub.qualityReport.scoreFunnel", "Funnel")} />
          </div>

          {result.weaknessReport.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-stone-500 flex items-center gap-1">
                <AlertTriangle size={10} /> {t("articleHub.qualityReport.weaknesses", "Svakheter")}
              </div>
              {result.weaknessReport.map((w, idx) => (
                <div
                  key={idx}
                  className="border border-stone-200 px-2.5 py-1.5 flex items-start justify-between gap-2"
                  data-testid={`critic-weakness-${idx}`}
                >
                  <span className="text-[11px] text-stone-700 leading-tight">{w}</span>
                  <button
                    onClick={() => handleFix(idx, w)}
                    disabled={fixingIndex === idx}
                    className="shrink-0 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 border border-[#D4AF37] text-stone-900 hover:bg-[#D4AF37] disabled:opacity-50 transition-colors"
                    data-testid={`button-fix-weakness-${idx}`}
                  >
                    {fixingIndex === idx ? <Loader2 size={9} className="animate-spin" /> : <Wand2 size={9} />}
                    {fixingIndex === idx ? t("articleHub.qualityReport.fixing", "Fikser...") : t("articleHub.qualityReport.fixWithAi", "Fiks med AI")}
                  </button>
                </div>
              ))}
            </div>
          )}

          {result.weaknessReport.length === 0 && (
            <div className="text-[11px] text-emerald-700 flex items-center gap-1.5">
              <CheckCircle2 size={12} /> {t("articleHub.qualityReport.noWeaknesses", "Ingen kritiske svakheter funnet")}
            </div>
          )}

          {result.improvementSuggestions.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-stone-500">{t("articleHub.qualityReport.improvements", "Forbedringsforslag")}</div>
              <ul className="space-y-1">
                {result.improvementSuggestions.map((s, idx) => (
                  <li
                    key={idx}
                    className="text-[11px] text-stone-600 leading-snug pl-2 border-l-2 border-stone-200"
                    data-testid={`critic-suggestion-${idx}`}
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
