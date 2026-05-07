import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Sparkles,
  X,
  RefreshCw,
  Plus,
  Trash2,
  Target,
  AlertCircle,
  CheckCircle2,
  Clock,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DashboardGoal, AiGoalAnalysis, AiRecommendation } from "./DashboardTab-types";
import { metricLabels, categoryLabels, formatMetricValue, paceStatus } from "./DashboardTab-types";

export function GoalsSection({
  goals,
  goalCurrentValues,
  expandedGoalId,
  onExpandGoal,
  onDeleteGoal,
  onAnalyzeGoal,
  analyzingGoalId,
  goalAnalyses,
  aiError,
  onClearAiError,
  onOpenGoalDialog,
  onFetchStrategy,
  strategyLoading,
  isHighlighted,
}: {
  goals: DashboardGoal[];
  goalCurrentValues: Record<string, number>;
  expandedGoalId: string | null;
  onExpandGoal: (id: string | null) => void;
  onDeleteGoal: (id: string) => void;
  onAnalyzeGoal: (goalId: string) => void;
  analyzingGoalId: string | null;
  goalAnalyses: Record<string, AiGoalAnalysis>;
  aiError: string | null;
  onClearAiError: () => void;
  onOpenGoalDialog: () => void;
  onFetchStrategy: () => void;
  strategyLoading: boolean;
  isHighlighted: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.32 }} className="pt-6 pb-6 border-b border-stone-200" data-testid="panel-goals">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.goalsHeading")}</h3>
          <div className="flex items-center gap-2">
            {goals.length >= 2 && (
              <Button variant="ghost" size="sm" onClick={onFetchStrategy} disabled={strategyLoading} className="h-7 text-xs text-stone-500 gap-1" data-testid="button-ai-strategy">
                {strategyLoading ? <RefreshCw size={11} className="animate-spin" /> : <Sparkles size={11} />}
                {t("controlCenter.strategyPlan")}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onOpenGoalDialog} className="h-7 text-xs text-stone-500" data-testid="button-add-goal">
              <Plus size={12} className="mr-1" /> {t("controlCenter.newGoal")}
            </Button>
          </div>
        </div>
        {aiError && (
          <div className="flex items-center justify-between px-3 py-2 mb-3 border border-stone-200 bg-stone-50 text-stone-600 text-[11px]">
            <span>{aiError}</span>
            <button onClick={onClearAiError} className="text-stone-400 hover:text-stone-500"><X size={12} /></button>
          </div>
        )}
        {goals.length === 0 ? (
          <div className="flex items-center justify-between" data-testid="panel-goals-empty">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-stone-100 flex items-center justify-center"><Target size={14} className="text-stone-500" /></div>
              <div>
                <p className="text-sm font-medium text-stone-700">{t("controlCenter.setGoals")}</p>
                <p className="text-[11px] text-stone-500">{t("controlCenter.setGoalsDesc")}</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={onOpenGoalDialog} className="text-xs border-stone-200 text-stone-600 h-8" data-testid="button-add-goal-first">
              <Plus size={12} className="mr-1" /> {t("controlCenter.createGoal")}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {goals.map((goal) => {
              const currentVal = goalCurrentValues[goal.metric] ?? goal.currentValue ?? 0;
              const progress = goal.targetValue > 0 ? Math.min((currentVal / goal.targetValue) * 100, 100) : 0;
              const pace = paceStatus(goal, currentVal);
              const isExpanded = expandedGoalId === goal.id;
              const analysis = goalAnalyses[goal.id];
              const isAnalyzing = analyzingGoalId === goal.id;
              return (
                <div key={goal.id} className="border border-stone-200 bg-white" data-testid={`goal-${goal.id}`}>
                  <div className="p-3 cursor-pointer" onClick={() => onExpandGoal(isExpanded ? null : goal.id)}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Target size={13} className="text-stone-400 shrink-0" />
                        <span className="text-[13px] font-medium text-stone-800 truncate">{goal.name}</span>
                        {goal.aiSuggested && <span className="text-[9px] px-1.5 py-0.5 bg-stone-100 text-stone-500 shrink-0">AI</span>}
                        {goal.category && goal.category !== "custom" && <span className="text-[9px] px-1.5 py-0.5 bg-stone-50 text-stone-400 shrink-0">{categoryLabels[goal.category] || goal.category}</span>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {pace && <span className={`text-[10px] px-1.5 py-0.5 ${pace.bg} ${pace.color} font-medium`}>{pace.label}</span>}
                        {pace && <span className="text-[10px] text-stone-400 tabular-nums">{pace.daysLeft}{t("controlCenter.daysLeftShort", "d igjen")}</span>}
                        <button onClick={(e) => { e.stopPropagation(); onDeleteGoal(goal.id); }} className="text-stone-300 hover:text-stone-500 transition-colors" data-testid={`button-delete-goal-${goal.id}`}><Trash2 size={12} /></button>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mb-1.5">
                      <div className="flex-1 h-2 bg-stone-100 overflow-hidden relative">
                        {goal.milestones && goal.milestones.length > 0 && goal.milestones.map((ms, i) => {
                          const msPos = goal.targetValue > 0 ? (ms.value / goal.targetValue) * 100 : 0;
                          return <div key={i} className="absolute top-0 bottom-0 w-px bg-stone-300" style={{ left: `${msPos}%` }} title={ms.label} />;
                        })}
                        <div className={`h-full transition-all duration-500 ${progress >= 100 ? "bg-[#D4AF37]" : progress >= 50 ? "bg-[#D4AF37]" : "bg-stone-300"}`} style={{ width: `${progress}%` }} />
                      </div>
                      <span className="text-[11px] text-stone-600 tabular-nums font-medium shrink-0 w-10 text-right">{Math.round(progress)}%</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-stone-500">{metricLabels[goal.metric] || goal.metric}: {formatMetricValue(goal.metric, currentVal)} / {formatMetricValue(goal.metric, goal.targetValue)}</span>
                      {goal.deadline && <span className="text-[10px] text-stone-400">{t("controlCenter.deadline", "Frist")}: {format(new Date(goal.deadline), "d. MMM yyyy", { locale: nb })}</span>}
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="border-t border-stone-100 p-3 bg-stone-50/50 space-y-3">
                      {goal.description && <p className="text-[12px] text-stone-600">{goal.description}</p>}
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); onAnalyzeGoal(goal.id); }} disabled={isAnalyzing} className="h-7 text-[11px] border-stone-200 text-stone-600 gap-1" data-testid={`button-analyze-goal-${goal.id}`}>
                          {isAnalyzing ? <RefreshCw size={11} className="animate-spin" /> : <Sparkles size={11} />}
                          {analysis ? t("controlCenter.updateAnalysis") : t("controlCenter.aiAnalysis")}
                        </Button>
                      </div>
                      {analysis && (
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2 mb-2">
                            <span className={`text-[11px] font-medium px-2 py-0.5 ${analysis.status === "ahead" ? "bg-stone-50 text-stone-700" : analysis.status === "on_track" ? "bg-stone-50 text-[#D4AF37]" : analysis.status === "behind" ? "bg-stone-50 text-stone-600" : "bg-stone-50 text-stone-500"}`}>{analysis.statusLabel}</span>
                            {analysis.daysRemaining !== null && <span className="text-[10px] text-stone-400">{t("controlCenter.daysRemaining", { count: analysis.daysRemaining })}</span>}
                          </div>
                          <p className="text-[12px] text-stone-600 leading-relaxed">{analysis.summary}</p>
                          <p className="text-[11px] text-stone-500 italic">{analysis.forecast}</p>
                          {analysis.weeklyTarget && <div className="flex items-center gap-1.5 text-[11px] text-stone-600"><Clock size={11} className="text-stone-400" /><span>{t("controlCenter.weeklyGoal", { value: analysis.weeklyTarget })}</span></div>}
                          {analysis.tactics && analysis.tactics.length > 0 && (
                            <div>
                              <p className="text-[11px] font-medium text-stone-700 mb-1.5">{t("controlCenter.recommendedActions")}</p>
                              <div className="space-y-1.5">
                                {analysis.tactics.map((tactic, i) => (
                                  <div key={i} className="flex items-start gap-2 text-[11px]">
                                    <span className={`shrink-0 mt-0.5 w-1.5 h-1.5 rounded-full ${tactic.priority === "high" ? "bg-stone-400" : tactic.priority === "medium" ? "bg-stone-300" : "bg-stone-300"}`} />
                                    <div className="min-w-0"><span className="font-medium text-stone-700">{tactic.title}</span><span className="text-stone-500 ml-1">{tactic.description}</span></div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {analysis.risks && analysis.risks.length > 0 && (
                            <div>
                              <p className="text-[11px] font-medium text-stone-700 mb-1">{t("controlCenter.risks")}</p>
                              {analysis.risks.map((risk, i) => (<div key={i} className="flex items-start gap-1.5 text-[11px] text-stone-500"><AlertCircle size={10} className="text-stone-400 mt-0.5 shrink-0" /><span>{risk}</span></div>))}
                            </div>
                          )}
                        </div>
                      )}
                      {goal.tactics && goal.tactics.length > 0 && !analysis && (
                        <div>
                          <p className="text-[11px] font-medium text-stone-700 mb-1.5">{t("controlCenter.tactics")}</p>
                          <div className="space-y-1">
                            {goal.tactics.map((tactic, i) => (
                              <div key={i} className="flex items-start gap-2 text-[11px]">
                                <span className={`shrink-0 mt-0.5 w-1.5 h-1.5 rounded-full ${tactic.priority === "high" ? "bg-stone-400" : tactic.priority === "medium" ? "bg-stone-300" : "bg-stone-300"}`} />
                                <div><span className="font-medium text-stone-700">{tactic.title}</span>{tactic.description && <span className="text-stone-500 ml-1">{tactic.description}</span>}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {goal.milestones && goal.milestones.length > 0 && (
                        <div>
                          <p className="text-[11px] font-medium text-stone-700 mb-1">{t("controlCenter.milestones")}</p>
                          <div className="flex items-center gap-3">
                            {goal.milestones.map((ms, i) => {
                              const reached = currentVal >= ms.value;
                              return (<div key={i} className="flex items-center gap-1 text-[10px]">{reached ? <CheckCircle2 size={10} className="text-[#D4AF37]" /> : <div className="w-2.5 h-2.5 border border-stone-300 rounded-full" />}<span className={reached ? "text-[#D4AF37]" : "text-stone-400"}>{ms.label}</span></div>);
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </div>
  );
}

export function AiRecommendationsSection({
  recommendations,
  onGenerateRecs,
  generateRecsPending,
  onDismissRec,
  isHighlighted,
}: {
  recommendations: AiRecommendation[];
  onGenerateRecs: () => void;
  generateRecsPending: boolean;
  onDismissRec: (id: string) => void;
  isHighlighted: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={`transition-all duration-500 ${isHighlighted ? "ring-2 ring-[#D4AF37] ring-offset-2" : ""}`}>
      {recommendations.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="pt-8 pb-6" data-testid="card-ai-recommendations">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 bg-stone-50 flex items-center justify-center">
                <Sparkles size={12} className="text-[#D4AF37]" />
              </div>
              <h3 className="text-sm font-semibold text-stone-900">{t("controlCenter.aiRecommendations")}</h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onGenerateRecs}
              disabled={generateRecsPending}
              className="text-xs text-stone-500 hover:text-stone-700 h-7"
              data-testid="button-generate-recommendations"
            >
              <RefreshCw size={11} className={`mr-1 ${generateRecsPending ? "animate-spin" : ""}`} />
              {t("controlCenter.refresh")}
            </Button>
          </div>
          <div>
            {recommendations.map((rec, idx) => (
              <div key={rec.id} className={`flex items-start gap-3 py-3 group ${idx < recommendations.length - 1 ? "border-b border-stone-100" : ""}`} data-testid={`card-recommendation-${rec.id}`}>
                <div className={`w-2 h-2 mt-1.5 flex-shrink-0 ${
                  rec.priority === "high" ? "bg-stone-500" : rec.priority === "medium" ? "bg-stone-400" : "bg-[#D4AF37]"
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <p className="text-[13px] text-stone-700 font-medium">{rec.title}</p>
                    <span className={`text-[9px] font-medium px-1.5 py-0.5 ${
                      rec.priority === "high" ? "bg-stone-50 text-stone-500 border border-stone-100" : rec.priority === "medium" ? "bg-stone-50 text-stone-500 border border-stone-100" : "bg-stone-50 text-stone-500 border border-stone-200"
                    }`}>
                      {rec.priority === "high" ? t("controlCenter.criticalPriority") : rec.priority === "medium" ? t("controlCenter.importantPriority") : t("controlCenter.improvementPriority")}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500 line-clamp-2">{rec.description}</p>
                </div>
                <button
                  onClick={() => onDismissRec(rec.id)}
                  className="text-stone-500 hover:text-stone-600 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity p-1"
                  data-testid={`button-dismiss-rec-${rec.id}`}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {recommendations.length === 0 && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="pt-8 pb-6" data-testid="card-ai-recommendations">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-stone-50 flex items-center justify-center">
                <Sparkles size={14} className="text-[#D4AF37]" />
              </div>
              <div>
                <p className="text-sm font-medium text-stone-700">{t("controlCenter.aiRecommendations")}</p>
                <p className="text-[11px] text-stone-500">{t("controlCenter.aiRecsDesc")}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={onGenerateRecs}
              disabled={generateRecsPending}
              className="text-xs border-stone-200 text-stone-600 hover:bg-stone-50 h-8"
              data-testid="button-generate-recommendations"
            >
              {generateRecsPending ? (
                <RefreshCw size={11} className="animate-spin mr-1.5" />
              ) : (
                <Zap size={11} className="mr-1.5" />
              )}
              {t("controlCenter.generateSuggestions")}
            </Button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
