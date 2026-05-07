import { useState, useEffect, useMemo, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Sparkles,
  X,
  ChevronLeft,
  ChevronRight,
  Check,
  Rocket,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

import type { WizardRecommendations, WizardState } from "./ProductionWizard-types";
import { STEP_LABELS, STEP_DESCRIPTIONS, STEP_ICONS } from "./ProductionWizard-types";

import {
  StepKeywords,
  StepSchedule,
  StepStrategy,
  StepCategories,
  StepAutomation,
  StepSummary,
} from "./ProductionWizard-steps";

import { useTranslation } from "react-i18next";
export function ProductionWizard({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [showSuccess, setShowSuccess] = useState(false);
  const [wandApplied, setWandApplied] = useState<Record<number, boolean>>({});

  const [state, setState] = useState<WizardState>({
    focusKeywords: "",
    focusTopics: "",
    publishDays: [],
    articlesPerWeek: 3,
    generationHour: 6,
    daysBeforePublish: 3,
    defaultTone: "informativ",
    defaultAudience: t("productionWizard:norskeKvinner2555Aar"),
    defaultLength: "medium",
    brandMentionLevel: "subtil",
    styleGuide: "",
    categoryDistribution: {},
    articleTypeDistribution: { guide: 30, listicle: 25, pillar: 20, comparison: 10, faq: 10, news: 5 },
    autoGenerateProposals: true,
    autoPublish: false,
    researchEnabled: true,
    pillarFrequency: 2,
    researchFrequency: 1,
    promptNoveltyThreshold: 0.85,
    articleNoveltyThreshold: 0.82,
    noveltyRedAlertPct: 0.30,
    autoRegenSuccessFloor: 0.50,
    noveltyAlertCooldownHours: 24,
  });

  const { data: recs, isLoading: recsLoading } = useQuery<WizardRecommendations>({
    queryKey: ["wizard-recommendations"],
    queryFn: () => apiRequest<WizardRecommendations>("/api/admin/pipeline/wizard/recommendations"),
    enabled: open,
    staleTime: 60000,
  });

  // Task #637 — hydrer novelty-tersklene fra lagrede pipeline_settings når
  // wizard åpnes, slik at "Lagre" ikke uforvarende overskriver eksisterende
  // verdier med default-verdiene 0.85/0.82.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    if (!open) {
      setHydrated(false);
      return;
    }
    if (hydrated || !recs?.current) return;
    setState(prev => ({
      ...prev,
      promptNoveltyThreshold: typeof recs.current!.promptNoveltyThreshold === "number"
        ? recs.current!.promptNoveltyThreshold
        : prev.promptNoveltyThreshold,
      articleNoveltyThreshold: typeof recs.current!.articleNoveltyThreshold === "number"
        ? recs.current!.articleNoveltyThreshold
        : prev.articleNoveltyThreshold,
      // Task #665 — hydrer kvalitets-varsel-tersklene fra lagrede settings
      // for ikke å overskrive verdier redaktøren har justert.
      noveltyRedAlertPct: typeof recs.current!.noveltyRedAlertPct === "number"
        ? recs.current!.noveltyRedAlertPct
        : prev.noveltyRedAlertPct,
      autoRegenSuccessFloor: typeof recs.current!.autoRegenSuccessFloor === "number"
        ? recs.current!.autoRegenSuccessFloor
        : prev.autoRegenSuccessFloor,
      noveltyAlertCooldownHours: typeof recs.current!.noveltyAlertCooldownHours === "number"
        ? recs.current!.noveltyAlertCooldownHours
        : prev.noveltyAlertCooldownHours,
    }));
    setHydrated(true);
  }, [open, recs, hydrated]);

  const completeMutation = useMutation({
    mutationFn: (data: WizardState) =>
      apiRequest("/api/admin/pipeline/wizard/complete", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      setShowSuccess(true);
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/pipeline/autopilot-status"] });
      setTimeout(() => {
        setShowSuccess(false);
        onOpenChange(false);
        setStep(0);
        setWandApplied({});
        toast({ title: "Autopilot aktivert!", description: "Innstillingene er lagret og produksjonen starter." });
      }, 2500);
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved aktivering", description: err.message, variant: "destructive" });
    },
  });

  const update = useCallback(<K extends keyof WizardState>(key: K, value: WizardState[K]) => {
    setState(prev => ({ ...prev, [key]: value }));
  }, []);

  const toggleDay = useCallback((day: string) => {
    setState(prev => ({
      ...prev,
      publishDays: prev.publishDays.includes(day)
        ? prev.publishDays.filter(d => d !== day)
        : [...prev.publishDays, day],
    }));
  }, []);

  const addKeyword = useCallback((kw: string) => {
    setState(prev => {
      const current = prev.focusKeywords
        .split(",")
        .map(k => k.trim())
        .filter(k => k.length > 0);
      if (!current.includes(kw.trim())) {
        return { ...prev, focusKeywords: [...current, kw.trim()].join(", ") };
      }
      return prev;
    });
  }, []);

  const markWand = useCallback((stepIndex: number) => {
    setWandApplied(prev => ({ ...prev, [stepIndex]: true }));
  }, []);

  const applyKeywordsWand = useCallback(() => {
    if (!recs) return;
    const keywords = recs.keywords.recommended.slice(0, 8);
    update("focusKeywords", keywords.join(", "));
    const topics = recs.keywords.topConvertingCategories.length > 0
      ? recs.keywords.topConvertingCategories.slice(0, 4)
      : recs.categories?.performance?.slice(0, 4).map(c => c.name) || [];
    if (topics.length > 0) update("focusTopics", topics.join(", "));
    markWand(0);
    toast({ title: "AI fylte inn kjerneord", description: t("productionWizard:keywordsLengthSoekeordOgTopicslength", { topicslength: topics.length }) });
  }, [recs, update, markWand, toast]);

  const applyScheduleWand = useCallback(() => {
    if (!recs) return;
    update("publishDays", recs.schedule.recommendedDays);
    update("articlesPerWeek", recs.schedule.recommendedFrequency);
    update("generationHour", recs.schedule.peakHour);
    update("daysBeforePublish", recs.schedule.recommendedDaysBeforePublish);
    markWand(1);
    toast({ title: "AI fylte inn publiseringsplan" });
  }, [recs, update, markWand, toast]);

  const applyStrategyWand = useCallback(() => {
    if (!recs) return;
    update("defaultTone", recs.strategy.recommendedTone);
    update("defaultLength", recs.strategy.recommendedLength);
    update("defaultAudience", recs.strategy.recommendedAudience);
    const phase = recs.strategy.contentPhase;
    if (phase === "cold_start") {
      update("articleTypeDistribution", { guide: 35, listicle: 25, pillar: 15, faq: 15, comparison: 5, news: 5 });
    } else {
      update("articleTypeDistribution", { guide: 25, listicle: 20, pillar: 25, comparison: 15, faq: 10, news: 5 });
    }
    markWand(2);
    toast({ title: "AI fylte inn strategi", description: t("productionWizard:toneLengdeMaalgruppeOgArtikkelfordeling") });
  }, [recs, update, markWand, toast]);

  const applyCategoriesWand = useCallback(() => {
    if (!recs) return;
    update("categoryDistribution", { ...recs.categories.recommendedDistribution });
    markWand(3);
    toast({ title: "AI fylte inn kategorifordeling" });
  }, [recs, update, markWand, toast]);

  const applyAutomationWand = useCallback(() => {
    if (!recs) return;
    update("autoGenerateProposals", true);
    update("autoPublish", recs.automation.recommendAutoPublish);
    update("researchEnabled", recs.automation.recommendResearch);
    update("pillarFrequency", recs.automation.recommendedPillarFrequency);
    update("researchFrequency", recs.automation.recommendedResearchFrequency);
    markWand(4);
    toast({ title: t("productionWizard:aIFylteInnAutomatikkInnstillinger") });
  }, [recs, update, markWand, toast]);

  const applyAllWands = useCallback(() => {
    applyKeywordsWand();
    applyScheduleWand();
    applyStrategyWand();
    applyCategoriesWand();
    applyAutomationWand();
    toast({ title: "AI fylte alle steg", description: t("productionWizard:alleInnstillingerErSattBasert") });
  }, [applyKeywordsWand, applyScheduleWand, applyStrategyWand, applyCategoriesWand, applyAutomationWand, toast]);

  const categoryTotal = useMemo(
    () => Object.values(state.categoryDistribution).reduce((s, v) => s + v, 0),
    [state.categoryDistribution]
  );

  const stepChecks = useMemo(() => [
    state.focusKeywords.trim().length > 0,
    state.publishDays.length > 0 && state.articlesPerWeek > 0,
    state.defaultTone.length > 0 && state.defaultLength.length > 0,
    Object.keys(state.categoryDistribution).length > 0,
    true,
    true,
  ], [state]);

  const completedSteps = stepChecks.filter(Boolean).length;
  const canProceed = stepChecks[step];

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open) return;
      if (e.key === "ArrowRight" && step < 5 && canProceed) {
        e.preventDefault();
        setStep(s => s + 1);
      } else if (e.key === "ArrowLeft" && step > 0) {
        e.preventDefault();
        setStep(s => s - 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, step, canProceed]);

  if (showSuccess) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md p-0 border-0 rounded-none overflow-hidden" data-testid="dialog-wizard-success" aria-describedby={undefined}>
          <VisuallyHidden><DialogTitle>Autopilot aktivert</DialogTitle></VisuallyHidden>
          <div className="flex flex-col items-center justify-center py-16 px-8 bg-white">
            <div className="w-20 h-20 flex items-center justify-center bg-[#D4AF37]/10 border-2 border-[#D4AF37] mb-6" style={{ animation: "successPulse 0.8s ease-out" }}>
              <Check size={40} className="text-[#D4AF37]" />
            </div>
            <h2 className="text-xl font-bold mb-2 text-center text-stone-900">Autopilot aktivert!</h2>
            <p className="text-stone-500 text-sm text-center mb-4">Innholdsproduksjonen er i gang</p>
            <div className="flex items-center gap-2 text-xs text-stone-400">
              <div className="w-1.5 h-1.5 bg-[#D4AF37] rounded-full animate-pulse" />
              Lukker automatisk...
            </div>
          </div>
          <style>{`
            @keyframes successPulse {
              0% { transform: scale(0.5); opacity: 0; }
              60% { transform: scale(1.1); }
              100% { transform: scale(1); opacity: 1; }
            }
          `}</style>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[92vh] p-0 border-0 rounded-none overflow-hidden bg-[#ffffff] flex flex-col" data-testid="dialog-production-wizard" aria-describedby={undefined}>
        <VisuallyHidden><DialogTitle>Produksjonsveiviser</DialogTitle></VisuallyHidden>
        <div className="bg-white border-b border-stone-200 px-6 py-4 shrink-0">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-[#D4AF37]/10 border border-[#D4AF37]/20 flex items-center justify-center">
                <Rocket size={18} className="text-[#D4AF37]" />
              </div>
              <div>
                <h2 className="text-stone-900 font-bold text-base tracking-tight">Produksjonsveiviser</h2>
                <p className="text-stone-400 text-[11px]">Konfigurer innholdsproduksjon med AI-drevne anbefalinger</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {step < 5 && recs && (
                <button
                  onClick={applyAllWands}
                  className="hidden md:flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-[#D4AF37] border border-[#D4AF37]/30 hover:bg-[#D4AF37]/5 transition-colors"
                  data-testid="button-fill-all"
                >
                  <Sparkles size={12} />
                  Fyll alle steg
                </button>
              )}
              <button
                onClick={() => onOpenChange(false)}
                className="text-stone-400 hover:text-stone-700 transition-colors p-1"
                data-testid="button-close-wizard"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-0">
            {STEP_LABELS.map((label, i) => {
              const Icon = STEP_ICONS[i];
              const isActive = i === step;
              const isDone = i < step;
              const isAccessible = i <= step || stepChecks[step];
              return (
                <div key={i} className="flex items-center flex-1">
                  <button
                    onClick={() => { if (isAccessible) setStep(i); }}
                    className={`flex items-center gap-2 px-2 py-2 transition-all w-full group ${
                      isAccessible ? "cursor-pointer" : "cursor-not-allowed"
                    }`}
                    disabled={!isAccessible}
                    data-testid={`button-step-${i}`}
                  >
                    <div className={`w-7 h-7 flex items-center justify-center shrink-0 transition-all ${
                      isActive
                        ? "bg-[#D4AF37] text-white"
                        : isDone
                        ? "bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20"
                        : "bg-stone-100 text-stone-400 group-hover:text-stone-500"
                    }`}>
                      {isDone ? <Check size={12} /> : <Icon size={12} />}
                    </div>
                    <div className="hidden lg:block min-w-0">
                      <p className={`text-[10px] font-semibold truncate ${
                        isActive ? "text-[#D4AF37]" : isDone ? "text-stone-800" : "text-stone-400"
                      }`}>
                        {label}
                      </p>
                      <p className="text-[9px] text-stone-400 truncate">{STEP_DESCRIPTIONS[i]}</p>
                    </div>
                  </button>
                  {i < STEP_LABELS.length - 1 && (
                    <div className={`w-4 h-px shrink-0 ${isDone ? "bg-[#D4AF37]/40" : "bg-stone-200"}`} />
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-2 h-0.5 bg-stone-100 relative overflow-hidden">
            <div
              className="absolute left-0 top-0 h-full bg-[#D4AF37] transition-all duration-500 ease-out"
              style={{ width: `${((step + 1) / STEP_LABELS.length) * 100}%` }}
            />
          </div>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0">
          <div className="p-6">
            {recsLoading ? (
              <div className="flex items-center justify-center py-24" data-testid="wizard-loading">
                <div className="text-center">
                  <div className="w-10 h-10 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                  <p className="text-stone-700 text-sm font-medium">Analyserer systemdata...</p>
                  <p className="text-stone-400 text-xs mt-1">{t("productionWizard:henterAnbefalingerFraAnalyticsSoekeord")}</p>
                </div>
              </div>
            ) : (
              <div key={step} style={{ animation: "fadeSlideIn 0.25s ease-out" }}>
                {step === 0 && <StepKeywords state={state} recs={recs} update={update} addKeyword={addKeyword} onWand={applyKeywordsWand} wandApplied={!!wandApplied[0]} />}
                {step === 1 && <StepSchedule state={state} recs={recs} update={update} toggleDay={toggleDay} onWand={applyScheduleWand} wandApplied={!!wandApplied[1]} />}
                {step === 2 && <StepStrategy state={state} recs={recs} update={update} onWand={applyStrategyWand} wandApplied={!!wandApplied[2]} />}
                {step === 3 && <StepCategories state={state} recs={recs} update={update} categoryTotal={categoryTotal} onWand={applyCategoriesWand} wandApplied={!!wandApplied[3]} />}
                {step === 4 && <StepAutomation state={state} recs={recs} update={update} onWand={applyAutomationWand} wandApplied={!!wandApplied[4]} />}
                {step === 5 && <StepSummary state={state} recs={recs} stepChecks={stepChecks} />}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setStep(s => Math.max(0, s - 1))}
              disabled={step === 0}
              className="flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-stone-600 border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              data-testid="button-wizard-back"
            >
              <ChevronLeft size={14} />
              {t("productionWizard:tilbake")}
            </button>
            <span className="text-[11px] text-stone-400 hidden sm:inline">
              Steg {step + 1} av {STEP_LABELS.length}
              {step < 5 && !canProceed && " · Fyll ut obligatoriske felt"}
            </span>
          </div>

          {step < 5 ? (
            <button
              onClick={() => setStep(s => Math.min(5, s + 1))}
              disabled={!canProceed}
              className="flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-stone-800 text-white hover:bg-stone-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              data-testid="button-wizard-next"
            >
              Neste
              <ChevronRight size={14} />
            </button>
          ) : (
            <button
              onClick={() => completeMutation.mutate(state)}
              disabled={completeMutation.isPending}
              className="flex items-center gap-2 px-7 py-2.5 text-sm font-bold bg-[#D4AF37] text-white hover:bg-[#C4A030] disabled:opacity-50 transition-all hover:shadow-[0_0_20px_rgba(212,175,55,0.3)]"
              data-testid="button-activate-autopilot"
            >
              {completeMutation.isPending ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent animate-spin" />
              ) : (
                <Rocket size={15} />
              )}
              Aktiver Autopilot
            </button>
          )}
        </div>

        <style>{`
          @keyframes fadeSlideIn {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
        `}</style>
      </DialogContent>
    </Dialog>
  );
}
