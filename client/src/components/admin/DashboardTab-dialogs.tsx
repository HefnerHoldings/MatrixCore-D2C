import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Sparkles,
  RefreshCw,
  Plus,
  Trash2,
  Target,
  AlertCircle,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { AiGoalSuggestion, AiStrategyPlan, GoalTactic } from "./DashboardTab-types";
import { metricLabels, formatMetricValue } from "./DashboardTab-types";

import { useTranslation } from "react-i18next";
export function ConvSettingsDialog({
  open,
  onOpenChange,
  convSteps,
  onUpdateSteps,
  newStep,
  onNewStepChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  convSteps: string[];
  onUpdateSteps: (steps: string[]) => void;
  newStep: string;
  onNewStepChange: (value: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-white text-stone-900">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-stone-900">Konverteringsdefinisjoner</DialogTitle>
          <DialogDescription className="text-[11px] text-stone-500">
            {t("dashboardTabDialogs:velgHvilkeTrinnITrakten")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-3">
          {convSteps.map((step, idx) => (
            <div key={step} className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded px-3 py-2">
              <span className="text-sm text-stone-700 capitalize">{step.replace(/_/g, " ")}</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0 text-stone-500 hover:text-stone-500"
                onClick={() => {
                  const updated = convSteps.filter((_, i) => i !== idx);
                  onUpdateSteps(updated);
                }}
                data-testid={`button-remove-step-${idx}`}
              >
                <Trash2 size={12} />
              </Button>
            </div>
          ))}
          <div className="flex gap-2 pt-2">
            <Input
              value={newStep}
              onChange={(e) => onNewStepChange(e.target.value)}
              placeholder="f.eks. checkout_start"
              className="text-sm h-8"
              data-testid="input-new-conv-step"
            />
            <Button
              size="sm"
              className="h-8 px-3"
              disabled={!newStep.trim() || convSteps.includes(newStep.trim())}
              onClick={() => {
                onUpdateSteps([...convSteps, newStep.trim()]);
                onNewStepChange("");
              }}
              data-testid="button-add-conv-step"
            >
              <Plus size={12} className="mr-1" />
              Legg til
            </Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} data-testid="button-close-conv-settings">
            Lukk
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GoalDialog({
  open,
  onOpenChange,
  mode,
  onModeChange,
  newGoal,
  onNewGoalChange,
  onCreateGoal,
  createPending,
  aiSuggestions,
  aiSuggestLoading,
  aiSuggestError,
  onFetchAiSuggestions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "choose" | "manual" | "ai";
  onModeChange: (mode: "choose" | "manual" | "ai") => void;
  newGoal: { name: string; metric: string; targetValue: string; deadline: string; description: string; category: string };
  onNewGoalChange: (goal: { name: string; metric: string; targetValue: string; deadline: string; description: string; category: string }) => void;
  onCreateGoal: (data: Record<string, unknown>) => void;
  createPending: boolean;
  aiSuggestions: AiGoalSuggestion[];
  aiSuggestLoading: boolean;
  aiSuggestError: string | null;
  onFetchAiSuggestions: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { onModeChange("choose"); } }}>
      <DialogContent className="max-w-md bg-white text-stone-900">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-stone-900">
            {mode === "choose" ? t("dashboardTabDialogs:nyttMaal") : mode === "ai" ? t("dashboardTabDialogs:aIForeslaatteMaal") : t("dashboardTabDialogs:opprettMaalManuelt")}
          </DialogTitle>
          <DialogDescription className="text-[11px] text-stone-500">
            {mode === "choose" ? t("dashboardTabDialogs:velgHvordanDuVilOpprette") : mode === "ai" ? t("dashboardTabDialogs:basertPaaNaavaerendeDataOg") : t("dashboardTabDialogs:definerMaalMetrikkOgFrist")}
          </DialogDescription>
        </DialogHeader>

        {mode === "choose" && (
          <div className="grid grid-cols-2 gap-3 py-3">
            <button onClick={() => onModeChange("manual")}
              className="border border-stone-200 p-4 text-left hover:border-stone-400 transition-colors"
              data-testid="button-goal-manual">
              <Target size={16} className="text-stone-500 mb-2" />
              <p className="text-[13px] font-medium text-stone-800">{t("dashboardTabDialogs:settMaalSelv")}</p>
              <p className="text-[11px] text-stone-500 mt-1">{t("dashboardTabDialogs:velgMetrikkMaalverdiOgFrist")}</p>
            </button>
            <button onClick={() => { onModeChange("ai"); onFetchAiSuggestions(); }}
              className="border border-stone-200 p-4 text-left hover:border-[#D4AF37] transition-colors"
              data-testid="button-goal-ai">
              <Sparkles size={16} className="text-[#D4AF37] mb-2" />
              <p className="text-[13px] font-medium text-stone-800">AI-forslag</p>
              <p className="text-[11px] text-stone-500 mt-1">{t("dashboardTabDialogs:laAiAnalysereDataOg")}</p>
            </button>
          </div>
        )}

        {mode === "manual" && (
          <div className="space-y-3 py-3">
            <div>
              <label className="text-xs font-medium text-stone-600">Navn</label>
              <Input value={newGoal.name} onChange={(e) => onNewGoalChange({ ...newGoal, name: e.target.value })}
                placeholder="f.eks. Omsetning mars" className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-name" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Kategori</label>
              <select value={newGoal.category} onChange={(e) => onNewGoalChange({ ...newGoal, category: e.target.value })}
                className="w-full h-8 text-sm border border-stone-200 px-2 mt-1 bg-white text-stone-900" data-testid="select-goal-category">
                <option value="revenue">Inntekt</option>
                <option value="traffic">Trafikk</option>
                <option value="conversion">Konvertering</option>
                <option value="content">Innhold</option>
                <option value="growth">Vekst</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">{t("dashboardTabDialogs:maaling")}</label>
              <select value={newGoal.metric} onChange={(e) => onNewGoalChange({ ...newGoal, metric: e.target.value })}
                className="w-full h-8 text-sm border border-stone-200 px-2 mt-1 bg-white text-stone-900" data-testid="select-goal-metric">
                <optgroup label="Inntekt">
                  <option value="revenue">Omsetning (kr)</option>
                  <option value="orders">Antall ordrer</option>
                  <option value="avg_order_value">Snitt ordreverdi (kr)</option>
                </optgroup>
                <optgroup label="Trafikk">
                  <option value="visitors">{t("dashboardTabDialogs:besoekende")}</option>
                  <option value="page_views">Sidevisninger</option>
                  <option value="organic_traffic">Organisk trafikk</option>
                </optgroup>
                <optgroup label="Konvertering">
                  <option value="conversions">Konverteringer</option>
                  <option value="conversion_rate">Konverteringsrate (%)</option>
                </optgroup>
                <optgroup label="Innhold">
                  <option value="articles">Publiserte artikler</option>
                  <option value="seo_score">SEO-score</option>
                  <option value="content_velocity">Innholdstempo</option>
                </optgroup>
                <optgroup label="Vekst">
                  <option value="ltv">Livstidsverdi (kr)</option>
                  <option value="repeat_rate">{t("dashboardTabDialogs:gjenkjoepsrate")}</option>
                </optgroup>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">{t("dashboardTabDialogs:maalverdi")}</label>
              <Input type="number" value={newGoal.targetValue}
                onChange={(e) => onNewGoalChange({ ...newGoal, targetValue: e.target.value })}
                placeholder="f.eks. 50000" className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-target" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Frist (valgfritt)</label>
              <Input type="date" value={newGoal.deadline}
                onChange={(e) => onNewGoalChange({ ...newGoal, deadline: e.target.value })}
                className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-deadline" />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600">Beskrivelse (valgfritt)</label>
              <Input value={newGoal.description}
                onChange={(e) => onNewGoalChange({ ...newGoal, description: e.target.value })}
                placeholder={t("dashboardTabDialogs:kortBeskrivelseAvMaalet")} className="text-sm h-8 mt-1 bg-white text-stone-900" data-testid="input-goal-description" />
            </div>
          </div>
        )}

        {mode === "ai" && (
          <div className="py-3 space-y-3">
            {aiSuggestLoading ? (
              <div className="flex items-center justify-center py-8 gap-2 text-stone-500">
                <RefreshCw size={14} className="animate-spin" />
                <span className="text-sm">Analyserer data...</span>
              </div>
            ) : aiSuggestions.length === 0 ? (
              <div className="text-center py-8">
                {aiSuggestError ? (
                  <>
                    <AlertCircle size={16} className="mx-auto text-stone-400 mb-2" />
                    <p className="text-sm text-stone-500">{aiSuggestError}</p>
                  </>
                ) : (
                  <p className="text-sm text-stone-500">Ingen forslag tilgjengelig</p>
                )}
                <Button variant="outline" size="sm" onClick={onFetchAiSuggestions} className="mt-2 text-xs">
                  {t("dashboardTabDialogs:proevIgjen")}
                </Button>
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {aiSuggestions.map((suggestion, i) => (
                  <div key={i} className="border border-stone-200 p-3 hover:border-stone-300 transition-colors" data-testid={`ai-suggestion-${i}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-stone-800">{suggestion.name}</p>
                        <p className="text-[11px] text-stone-500 mt-0.5">
                          {metricLabels[suggestion.metric] || suggestion.metric}: {formatMetricValue(suggestion.metric, suggestion.targetValue)}
                          {suggestion.deadline && ` · Frist: ${format(new Date(suggestion.deadline), "d. MMM", { locale: nb })}`}
                        </p>
                        {suggestion.description && (
                          <p className="text-[11px] text-stone-500 mt-1">{suggestion.description}</p>
                        )}
                      </div>
                      <Button size="sm" variant="outline" className="shrink-0 h-7 text-[11px] border-stone-200 text-stone-600"
                        disabled={createPending}
                        onClick={() => onCreateGoal({
                          name: suggestion.name, metric: suggestion.metric, targetValue: String(suggestion.targetValue),
                          category: suggestion.category, period: suggestion.period, deadline: suggestion.deadline,
                          description: suggestion.description, aiSuggested: true,
                          tactics: suggestion.tactics, milestones: suggestion.milestones,
                        })}
                        data-testid={`button-accept-suggestion-${i}`}>
                        <Plus size={10} className="mr-1" /> Legg til
                      </Button>
                    </div>
                    {suggestion.tactics && suggestion.tactics.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-stone-100">
                        {suggestion.tactics.slice(0, 2).map((t, j) => (
                          <div key={j} className="flex items-start gap-1.5 text-[10px] text-stone-500">
                            <span className={`mt-0.5 w-1 h-1 rounded-full shrink-0 ${t.priority === "high" ? "bg-stone-400" : t.priority === "medium" ? "bg-stone-300" : "bg-stone-300"}`} />
                            <span>{t.title}</span>
                          </div>
                        ))}
                        {suggestion.tactics.length > 2 && (
                          <p className="text-[10px] text-stone-400 mt-0.5">+{suggestion.tactics.length - 2} flere tiltak</p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {mode !== "choose" && (
            <Button variant="ghost" size="sm" onClick={() => { onModeChange("choose"); }} className="mr-auto text-xs text-stone-500">
              {t("dashboardTabDialogs:tilbake")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {mode === "ai" ? "Lukk" : t("dashboardTabDialogs:avbryt")}
          </Button>
          {mode === "manual" && (
            <Button size="sm" onClick={() => onCreateGoal({
              ...newGoal, deadline: newGoal.deadline || undefined, description: newGoal.description || undefined,
            })}
              disabled={!newGoal.name || !newGoal.targetValue || createPending}
              className="bg-[#D4AF37] hover:bg-[#B4941F] text-white" data-testid="button-create-goal">
              {createPending ? "Oppretter..." : "Opprett"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StrategyDialog({
  open,
  onOpenChange,
  strategyPlan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  strategyPlan: AiStrategyPlan | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-white text-stone-900">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-stone-900">AI Strategiplan</DialogTitle>
          <DialogDescription className="text-[11px] text-stone-500">
            {t("dashboardTabDialogs:helhetligAnalyseOgHandlingsplanBasert")}
          </DialogDescription>
        </DialogHeader>
        {strategyPlan && (
          <div className="space-y-4 py-3 max-h-[60vh] overflow-y-auto">
            <div>
              <p className="text-[12px] text-stone-700 leading-relaxed">{strategyPlan.overallStatus}</p>
            </div>

            {strategyPlan.synergies.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-stone-800 mb-1.5">{t("dashboardTabDialogs:synergierMellomMaal")}</p>
                {strategyPlan.synergies.map((s, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-[11px] text-stone-600 mb-1">
                    <Zap size={10} className="text-[#D4AF37] mt-0.5 shrink-0" />
                    <span>{s}</span>
                  </div>
                ))}
              </div>
            )}

            {strategyPlan.prioritizedActions.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-stone-800 mb-1.5">Prioriterte handlinger</p>
                <div className="space-y-2">
                  {strategyPlan.prioritizedActions.map((action, i) => (
                    <div key={i} className="border border-stone-100 p-2.5">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`w-1.5 h-1.5 rounded-full ${action.priority === "high" ? "bg-stone-400" : action.priority === "medium" ? "bg-stone-300" : "bg-stone-300"}`} />
                        <span className="text-[12px] font-medium text-stone-700">{action.title}</span>
                        <span className="text-[9px] px-1.5 py-0.5 bg-stone-50 text-stone-400 ml-auto">{action.timeframe}</span>
                      </div>
                      <p className="text-[11px] text-stone-500">{action.description}</p>
                      <p className="text-[10px] text-stone-400 mt-1">{t("dashboardTabDialogs:paavirker")}: {action.impact}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {strategyPlan.weeklyPlan.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-stone-800 mb-1.5">Ukesplan</p>
                <div className="space-y-2">
                  {strategyPlan.weeklyPlan.map((week, i) => (
                    <div key={i} className="border-l-2 border-stone-200 pl-3">
                      <p className="text-[11px] font-medium text-stone-700">{week.week}: {week.focus}</p>
                      <div className="mt-1 space-y-0.5">
                        {week.actions.map((a, j) => (
                          <p key={j} className="text-[10px] text-stone-500">• {a}</p>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {strategyPlan.risks.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-stone-800 mb-1">Risikoer</p>
                {strategyPlan.risks.map((r, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-[11px] text-stone-500 mb-1">
                    <AlertCircle size={10} className="text-stone-400 mt-0.5 shrink-0" />
                    <span>{r}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Lukk</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
