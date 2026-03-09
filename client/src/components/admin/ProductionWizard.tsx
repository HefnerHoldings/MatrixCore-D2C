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
  TrendingUp,
  BarChart3,
  Clock,
  Target,
  Users,
  Zap,
  Shield,
  AlertTriangle,
  Search,
  Calendar,
  Settings,
  Layers,
  ToggleLeft,
  ToggleRight,
  Plus,
  Info,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

interface WizardRecommendations {
  keywords: {
    recommended: string[];
    topUnused: {
      id: string;
      keyword: string;
      searchVolume: number | null;
      difficulty: number | null;
      relevanceScore: number | null;
      estimatedTraffic: number | null;
      searchIntent: string | null;
    }[];
    rising: {
      keyword: string;
      position: number | null;
      previousPosition: number | null;
      improvement: number;
    }[];
    topConverting: string[];
    topConvertingCategories: string[];
    convertingArticles: {
      page: string | null;
      conversions: number;
      revenue: number;
    }[];
  };
  schedule: {
    recommendedDays: string[];
    recommendedFrequency: number;
    peakHour: number;
    peakHours: { hour: number; views: number }[];
    trafficByDay: {
      day: string;
      dayIndex: number;
      views: number;
    }[];
    conversionsByDay: {
      day: string;
      dayIndex: number;
      conversions: number;
      revenue: number;
    }[];
    recommendedDaysBeforePublish: number;
  };
  strategy: {
    recommendedTone: string;
    recommendedLength: string;
    recommendedAudience: string;
    contentPhase: string;
    weeksActive: number;
    totalArticles: number;
    avgSeoScore: number;
    engagement: {
      avgScrollDepth: number;
      avgTimeOnPageSec: number;
      bounceRate: number;
      avgCtaClicks: string;
    };
    devices: { type: string | null; count: number }[];
    countries: { country: string | null; count: number }[];
    lengthPerformance: Record<string, { count: number; avgSeo: number; totalViews: number }>;
  };
  categories: {
    performance: {
      id: number;
      name: string;
      slug: string;
      articleCount: number;
      avgSeoScore: number;
      totalViews: number;
      conversions: number;
      revenue: number;
    }[];
    recommendedDistribution: Record<string, number>;
  };
  automation: {
    contentPhase: string;
    recommendAutoPublish: boolean;
    recommendResearch: boolean;
    recommendedPillarFrequency: number;
    recommendedResearchFrequency: number;
    avgRecentSeoScore: number;
    missingRequirements: string[];
  };
}

interface WizardState {
  focusKeywords: string;
  focusTopics: string;
  publishDays: string[];
  articlesPerWeek: number;
  generationHour: number;
  daysBeforePublish: number;
  defaultTone: string;
  defaultAudience: string;
  defaultLength: string;
  brandMentionLevel: string;
  styleGuide: string;
  categoryDistribution: Record<string, number>;
  articleTypeDistribution: Record<string, number>;
  autoGenerateProposals: boolean;
  autoPublish: boolean;
  researchEnabled: boolean;
  pillarFrequency: number;
  researchFrequency: number;
}

const DAYS_OF_WEEK = [
  { key: "monday", label: "Man", full: "Mandag" },
  { key: "tuesday", label: "Tir", full: "Tirsdag" },
  { key: "wednesday", label: "Ons", full: "Onsdag" },
  { key: "thursday", label: "Tor", full: "Torsdag" },
  { key: "friday", label: "Fre", full: "Fredag" },
  { key: "saturday", label: "Lør", full: "Lørdag" },
  { key: "sunday", label: "Søn", full: "Søndag" },
];

const DAY_LABELS: Record<string, string> = {
  monday: "Mandag",
  tuesday: "Tirsdag",
  wednesday: "Onsdag",
  thursday: "Torsdag",
  friday: "Fredag",
  saturday: "Lørdag",
  sunday: "Søndag",
};

const STEP_LABELS = [
  "Kjerneord",
  "Publisering",
  "Strategi",
  "Kategorier",
  "Automatikk",
  "Oppsummering",
];

const STEP_DESCRIPTIONS = [
  "Søkeord og emner",
  "Dager og frekvens",
  "Tone og publikum",
  "Fordeling",
  "Automasjon",
  "Aktiver",
];

const STEP_ICONS = [Search, Calendar, Settings, Layers, Zap, Rocket];

const PHASE_LABELS: Record<string, string> = {
  cold_start: "Oppstart",
  mofu: "Konverteringsfokus",
  learning: "Læringsfase",
  tofu: "Autoritetsfokus",
  optimizing: "Optimaliseringsfase",
  data_driven: "Datadrevet",
};

const PHASE_DESCRIPTIONS: Record<string, string> = {
  cold_start: "Bygg innholdsindeks raskt — publiser ofte for å etablere autoritet",
  learning: "Systemet samler data — bruk forsiktig auto-publisering for å sikre kvalitet",
  optimizing: "Nok data til å optimalisere — full automatisering er trygt",
};

const TONE_OPTIONS = [
  { value: "informativ", label: "Informativ" },
  { value: "autoritativ", label: "Autoritativ" },
  { value: "selgende", label: "Selgende" },
  { value: "empatisk", label: "Empatisk" },
  { value: "vitenskapelig", label: "Vitenskapelig" },
];

const LENGTH_OPTIONS = [
  { value: "short", label: "Kort (600–800 ord)" },
  { value: "medium", label: "Medium (1200–1600 ord)" },
  { value: "long", label: "Lang (1800–2500 ord)" },
  { value: "extra-long", label: "Ekstra lang (2500+ ord)" },
];

const BRAND_LEVELS = [
  { value: "ingen", label: "Ingen" },
  { value: "subtil", label: "Subtil" },
  { value: "moderat", label: "Moderat" },
  { value: "fremtredende", label: "Fremtredende" },
];

const ARTICLE_TYPES = [
  { key: "guide", label: "Guide / Veiledning", desc: "Dyptgående artikler med trinn-for-trinn-forklaring" },
  { key: "listicle", label: "Listicle / Topp-liste", desc: "«5 beste…», «7 grunner til…»-format" },
  { key: "pillar", label: "Pillar / Hovedartikkel", desc: "Omfattende autoritetssider som dekker et helt emne" },
  { key: "comparison", label: "Sammenligning", desc: "Produkt- eller metode-sammenligninger" },
  { key: "faq", label: "FAQ / Spørsmål og svar", desc: "Artikler som besvarer vanlige spørsmål" },
  { key: "news", label: "Nyheter / Aktuelt", desc: "Korte oppdateringer om trender og forskning" },
];

function getDifficultyBadge(difficulty: number | null) {
  if (difficulty === null) return null;
  if (difficulty <= 30) return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-600 border border-stone-200">Lett</span>;
  if (difficulty <= 60) return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/20">Middels</span>;
  return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-200 text-stone-700 border border-stone-300">Vanskelig</span>;
}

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
    defaultAudience: "Norske kvinner 25-55 år",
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
  });

  const { data: recs, isLoading: recsLoading } = useQuery<WizardRecommendations>({
    queryKey: ["wizard-recommendations"],
    queryFn: () => apiRequest<WizardRecommendations>("/api/admin/pipeline/wizard/recommendations"),
    enabled: open,
    staleTime: 60000,
  });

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
    toast({ title: "AI fylte inn kjerneord", description: `${keywords.length} søkeord og ${topics.length} emner basert på data.` });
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
    toast({ title: "AI fylte inn strategi", description: "Tone, lengde, målgruppe og artikkelfordeling satt." });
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
    toast({ title: "AI fylte inn automatikk-innstillinger" });
  }, [recs, update, markWand, toast]);

  const applyAllWands = useCallback(() => {
    applyKeywordsWand();
    applyScheduleWand();
    applyStrategyWand();
    applyCategoriesWand();
    applyAutomationWand();
    toast({ title: "AI fylte alle steg", description: "Alle innstillinger er satt basert på data." });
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
                  <p className="text-stone-400 text-xs mt-1">Henter anbefalinger fra analytics, søkeord og konverteringsdata</p>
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
              Tilbake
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

function StepHeader({ title, description, onWand, wandApplied, wandLabel }: {
  title: string;
  description: string;
  onWand: () => void;
  wandApplied: boolean;
  wandLabel?: string;
}) {
  return (
    <div className="flex items-start justify-between mb-5">
      <div>
        <h3 className="text-base font-bold text-stone-900">{title}</h3>
        <p className="text-sm text-stone-500 mt-0.5">{description}</p>
      </div>
      <button
        onClick={onWand}
        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition-all ${
          wandApplied
            ? "bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/30"
            : "bg-[#D4AF37] text-white hover:bg-[#C4A030] shadow-[0_0_12px_rgba(212,175,55,0.15)]"
        }`}
        data-testid="button-magic-wand"
      >
        {wandApplied ? <Check size={13} /> : <Sparkles size={13} />}
        {wandApplied ? "Fylt inn" : (wandLabel || "AI-fyll fra data")}
      </button>
    </div>
  );
}

function RecommendationCard({ title, icon: Icon, highlight, children }: {
  title: string;
  icon?: any;
  highlight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`border bg-white ${highlight ? "border-[#D4AF37]/40 border-l-2 border-l-[#D4AF37]" : "border-stone-200"}`} data-testid="card-recommendation">
      <div className="px-3 py-2 border-b border-stone-100 flex items-center gap-2">
        {Icon && <Icon size={12} className={highlight ? "text-[#D4AF37]" : "text-stone-400"} />}
        <span className="text-[11px] font-semibold text-stone-600 uppercase tracking-wider">{title}</span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

function EmptyRecsPanel({ message }: { message: string }) {
  return (
    <div className="border border-dashed border-stone-200 p-6 text-center">
      <Info size={20} className="mx-auto text-stone-300 mb-2" />
      <p className="text-xs text-stone-400">{message}</p>
    </div>
  );
}

function StepKeywords({
  state,
  recs,
  update,
  addKeyword,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  addKeyword: (kw: string) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const keywordCount = state.focusKeywords.split(",").filter(k => k.trim()).length;

  return (
    <div>
      <StepHeader title="Kjerneord" description="Definer hvilke søkeord og emner innholdet skal fokusere på" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-stone-600">Fokus-søkeord</label>
              {keywordCount > 0 && <span className="text-[10px] text-stone-400">{keywordCount} søkeord</span>}
            </div>
            <Textarea
              value={state.focusKeywords}
              onChange={(e) => update("focusKeywords", e.target.value)}
              placeholder="f.eks. betakaroten, kollagen kosttilskudd, hudpleie innenfra"
              className="border-stone-200 rounded-none text-sm min-h-[80px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-focus-keywords"
            />
            <p className="text-[10px] text-stone-400 mt-1">Separer søkeord med komma. Klikk søkeord i panelet for å legge til.</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Fokus-emner</label>
            <Textarea
              value={state.focusTopics}
              onChange={(e) => update("focusTopics", e.target.value)}
              placeholder="f.eks. kosttilskudd, hud og helse, naturlig skjønnhet"
              className="border-stone-200 rounded-none text-sm min-h-[60px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-focus-topics"
            />
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && recs.keywords.topUnused.length > 0 ? (
            <RecommendationCard title="Søkeord med høyest potensial" icon={Search} highlight>
              <div className="space-y-0.5">
                {recs.keywords.topUnused.slice(0, 6).map((k) => (
                  <button
                    key={k.id}
                    onClick={() => addKeyword(k.keyword)}
                    className="w-full flex items-center justify-between text-xs hover:bg-[#D4AF37]/5 px-2 py-1.5 transition-colors text-left group"
                    data-testid={`button-add-keyword-${k.id}`}
                  >
                    <span className="text-stone-800 font-medium group-hover:text-[#B8965A] transition-colors flex items-center gap-1.5">
                      <Plus size={10} className="text-stone-300 group-hover:text-[#D4AF37]" />
                      {k.keyword}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {k.searchVolume && <span className="text-stone-400">{k.searchVolume}/mnd</span>}
                      {getDifficultyBadge(k.difficulty)}
                      {k.estimatedTraffic && <span className="text-[#B8965A] font-medium">~{k.estimatedTraffic}</span>}
                    </div>
                  </button>
                ))}
              </div>
            </RecommendationCard>
          ) : (
            <EmptyRecsPanel message="Ingen ubrukte søkeord funnet. Kjør keyword research først." />
          )}

          {recs && recs.keywords.convertingArticles.length > 0 && (
            <RecommendationCard title="Best-konverterende innhold" icon={TrendingUp}>
              <div className="space-y-1.5">
                {recs.keywords.convertingArticles.map((a, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="text-stone-600 truncate flex-1 mr-2">{a.page?.split("/").pop()?.replace(/-/g, " ")}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-stone-400">{a.conversions} konv.</span>
                      <span className="font-semibold text-[#B8965A]">{a.revenue} kr</span>
                    </div>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && recs.keywords.rising.length > 0 && (
            <RecommendationCard title="Stiger i ranking" icon={TrendingUp}>
              <div className="space-y-0.5">
                {recs.keywords.rising.slice(0, 4).map((k, i) => (
                  <button
                    key={i}
                    onClick={() => addKeyword(k.keyword)}
                    className="w-full flex items-center justify-between text-xs hover:bg-[#D4AF37]/5 px-2 py-1 transition-colors text-left group"
                    data-testid={`button-add-rising-${i}`}
                  >
                    <span className="text-stone-700 font-medium group-hover:text-[#B8965A] flex items-center gap-1.5">
                      <Plus size={10} className="text-stone-300 group-hover:text-[#D4AF37]" />
                      {k.keyword}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-stone-400">#{k.position}</span>
                      <span className="text-[#D4AF37] font-semibold">+{k.improvement}</span>
                    </div>
                  </button>
                ))}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

function StepSchedule({
  state,
  recs,
  update,
  toggleDay,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  toggleDay: (day: string) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const recommendedDays = recs?.schedule.recommendedDays || [];

  return (
    <div>
      <StepHeader title="Publiseringsplan" description="Velg når og hvor ofte artikler skal publiseres" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-2">Publiseringsdager</label>
            <div className="grid grid-cols-7 gap-1.5">
              {DAYS_OF_WEEK.map(d => {
                const isSelected = state.publishDays.includes(d.key);
                const isRecommended = recommendedDays.includes(d.key);
                return (
                  <button
                    key={d.key}
                    onClick={() => toggleDay(d.key)}
                    className={`relative py-3 text-xs font-medium border transition-all ${
                      isSelected
                        ? "bg-stone-800 text-white border-stone-800"
                        : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                    }`}
                    data-testid={`button-day-${d.key}`}
                  >
                    {d.label}
                    {isRecommended && !isSelected && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-[#D4AF37]" title="Anbefalt av AI" />
                    )}
                  </button>
                );
              })}
            </div>
            {recommendedDays.length > 0 && (
              <p className="text-[10px] text-stone-400 mt-1.5 flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#D4AF37]" />
                Anbefalt basert på trafikkdata
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Artikler per uke</label>
              <Input
                type="number"
                min={1}
                max={14}
                value={state.articlesPerWeek}
                onChange={(e) => update("articlesPerWeek", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-articles-per-week"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Genereringstime</label>
              <Select value={String(state.generationHour)} onValueChange={(v) => update("generationHour", Number(v))}>
                <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-generation-hour">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, i) => (
                    <SelectItem key={i} value={String(i)}>{String(i).padStart(2, "0")}:00</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Dager før publisering</label>
              <Input
                type="number"
                min={0}
                max={14}
                value={state.daysBeforePublish}
                onChange={(e) => update("daysBeforePublish", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-days-before-publish"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && recs.schedule.trafficByDay.length > 0 ? (
            <RecommendationCard title="Trafikk per dag" icon={BarChart3} highlight>
              <div className="space-y-1.5">
                {recs.schedule.trafficByDay.map((d, i) => {
                  const maxViews = recs.schedule.trafficByDay[0]?.views || 1;
                  const isRecommended = recommendedDays.includes(d.day);
                  return (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className={`w-14 ${isRecommended ? "text-[#B8965A] font-semibold" : "text-stone-500"}`}>
                        {DAY_LABELS[d.day] || d.day}
                      </span>
                      <div className="flex-1 h-3.5 bg-stone-100 relative overflow-hidden">
                        <div
                          className={`absolute left-0 top-0 h-full transition-all ${isRecommended ? "bg-[#D4AF37]/60" : "bg-stone-300"}`}
                          style={{ width: `${(d.views / maxViews) * 100}%` }}
                        />
                      </div>
                      <span className="text-stone-400 w-10 text-right font-mono text-[10px]">{d.views}</span>
                    </div>
                  );
                })}
              </div>
            </RecommendationCard>
          ) : (
            <EmptyRecsPanel message="Ingen trafikkdata ennå. Publiser noen artikler først." />
          )}

          {recs && recs.schedule.conversionsByDay.length > 0 && (
            <RecommendationCard title="Konverteringer per dag" icon={Target}>
              <div className="space-y-1">
                {recs.schedule.conversionsByDay.slice(0, 5).map((d, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="text-stone-500">{DAY_LABELS[d.day] || d.day}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-stone-400">{d.conversions} konv.</span>
                      <span className="font-semibold text-[#B8965A]">{d.revenue} kr</span>
                    </div>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="AI-anbefaling" icon={Sparkles}>
              <div className="text-xs text-stone-600 space-y-1.5">
                <p>
                  <span className="font-semibold text-stone-800">{recs.schedule.recommendedFrequency} artikler/uke</span>
                  {" "}— {recs.strategy.contentPhase === "cold_start" ? "oppstartsfase, bygg indeks raskt" : `basert på ${recs.strategy.totalArticles} publiserte artikler`}
                </p>
                {recs.schedule.peakHours.length > 0 && (
                  <p className="text-stone-500">
                    Topptime: {recs.schedule.peakHours.slice(0, 3).map(h => `${String(h.hour).padStart(2, "0")}:00`).join(", ")}
                  </p>
                )}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

function StepStrategy({
  state,
  recs,
  update,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const articleTypeTotal = Object.values(state.articleTypeDistribution).reduce((s, v) => s + v, 0);

  return (
    <div>
      <StepHeader title="Innholdsstrategi" description="Definer tone, publikum og stil for AI-generert innhold" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Tone</label>
              <Select value={state.defaultTone} onValueChange={(v) => update("defaultTone", v)}>
                <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-tone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TONE_OPTIONS.map(t => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Artikkellengde</label>
              <Select value={state.defaultLength} onValueChange={(v) => update("defaultLength", v)}>
                <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-length">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LENGTH_OPTIONS.map(l => (
                    <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Målgruppe</label>
            <Textarea
              value={state.defaultAudience}
              onChange={(e) => update("defaultAudience", e.target.value)}
              placeholder="Beskriv målgruppen din..."
              className="border-stone-200 rounded-none text-sm min-h-[60px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-audience"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Merkevarenivå</label>
            <Select value={state.brandMentionLevel} onValueChange={(v) => update("brandMentionLevel", v)}>
              <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-brand-level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BRAND_LEVELS.map(b => (
                  <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Stilguide (valgfritt)</label>
            <Textarea
              value={state.styleGuide}
              onChange={(e) => update("styleGuide", e.target.value)}
              placeholder="Spesielle retningslinjer for innholdet..."
              className="border-stone-200 rounded-none text-sm min-h-[60px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-style-guide"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-stone-600">Artikkeltype-fordeling</label>
              <span className={`text-[10px] font-medium ${
                articleTypeTotal === 100 ? "text-stone-400" : "text-[#B8965A]"
              }`}>
                {articleTypeTotal}%{articleTypeTotal !== 100 && " (bør være 100%)"}
              </span>
            </div>
            <div className="space-y-1">
              {ARTICLE_TYPES.map(at => {
                const pct = state.articleTypeDistribution[at.key] || 0;
                return (
                  <div key={at.key} className="flex items-center gap-2.5 border border-stone-200 px-3 py-2 hover:bg-stone-50/50 transition-colors" data-testid={`type-row-${at.key}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-stone-800">{at.label}</p>
                      <p className="text-[10px] text-stone-400 truncate">{at.desc}</p>
                    </div>
                    <div className="w-20 h-2 bg-stone-100 relative overflow-hidden shrink-0">
                      <div
                        className="absolute left-0 top-0 h-full bg-[#D4AF37] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={pct}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(100, Number(e.target.value)));
                          update("articleTypeDistribution", { ...state.articleTypeDistribution, [at.key]: val });
                        }}
                        className="w-14 text-center border-stone-200 rounded-none text-sm h-7 text-stone-900 bg-white"
                        data-testid={`input-type-${at.key}`}
                      />
                      <span className="text-[10px] text-stone-400">%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && (
            <RecommendationCard title="Engasjement" icon={BarChart3} highlight>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: `${recs.strategy.engagement.avgScrollDepth}%`, label: "Scroll-dybde" },
                  { value: `${recs.strategy.engagement.avgTimeOnPageSec}s`, label: "Tid på side" },
                  { value: `${recs.strategy.engagement.bounceRate}%`, label: "Fluktrate" },
                  { value: recs.strategy.engagement.avgCtaClicks, label: "CTA-klikk" },
                ].map((metric, i) => (
                  <div key={i} className="text-center p-2 bg-stone-50 border border-stone-100">
                    <p className="text-base font-bold text-stone-800">{metric.value}</p>
                    <p className="text-[10px] text-stone-400">{metric.label}</p>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && Object.keys(recs.strategy.lengthPerformance).length > 0 && (
            <RecommendationCard title="Lengde-ytelse" icon={BarChart3}>
              <div className="space-y-1.5">
                {Object.entries(recs.strategy.lengthPerformance).map(([bucket, stats]) => {
                  const isRecommended = bucket === recs.strategy.recommendedLength;
                  return (
                    <div key={bucket} className={`flex items-center justify-between text-xs px-1.5 py-1 ${isRecommended ? "bg-[#D4AF37]/5 border border-[#D4AF37]/20" : ""}`}>
                      <span className={`font-medium capitalize ${isRecommended ? "text-[#B8965A]" : "text-stone-600"}`}>
                        {bucket}
                        {isRecommended && <span className="ml-1 text-[9px]">ANBEFALT</span>}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-stone-400">{stats.count} art.</span>
                        <span className="text-stone-400">SEO: {stats.avgSeo}</span>
                        <span className="text-[#B8965A] font-medium">{stats.totalViews} visn.</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </RecommendationCard>
          )}

          {recs && (recs.strategy.devices.length > 0 || recs.strategy.countries.length > 0) && (
            <RecommendationCard title="Publikum" icon={Users}>
              <div className="space-y-2.5">
                {recs.strategy.devices.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase mb-1">Enheter</p>
                    <div className="flex flex-wrap gap-1">
                      {recs.strategy.devices.map((d, i) => (
                        <span key={i} className="px-2 py-0.5 text-[10px] bg-stone-50 border border-stone-100 text-stone-600">
                          {d.type || "Ukjent"} ({d.count})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {recs.strategy.countries.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase mb-1">Land</p>
                    <div className="flex flex-wrap gap-1">
                      {recs.strategy.countries.slice(0, 5).map((c, i) => (
                        <span key={i} className="px-2 py-0.5 text-[10px] bg-stone-50 border border-stone-100 text-stone-600">
                          {c.country || "Ukjent"} ({c.count})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="AI-anbefaling" icon={Sparkles}>
              <p className="text-xs text-stone-600">
                Anbefalt tone: <span className="font-semibold text-stone-800">{recs.strategy.recommendedTone}</span>
              </p>
              <p className="text-[10px] text-stone-400 mt-1">Basert på analyse av eksisterende artikler og konverteringsdata.</p>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

function StepCategories({
  state,
  recs,
  update,
  categoryTotal,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  categoryTotal: number;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const updateCat = (slug: string, value: number) => {
    update("categoryDistribution", {
      ...state.categoryDistribution,
      [slug]: Math.max(0, Math.min(100, value)),
    });
  };

  return (
    <div>
      <StepHeader title="Kategorier" description="Fordel innholdsproduksjonen mellom kategorier" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          {recs && recs.categories.performance.length > 0 ? (
            <div className="space-y-1">
              {recs.categories.performance.map(cat => {
                const pct = state.categoryDistribution[cat.slug] || 0;
                return (
                  <div key={cat.id} className="flex items-center gap-3 border border-stone-200 px-3 py-2.5 hover:bg-stone-50/50 transition-colors" data-testid={`cat-row-${cat.slug}`}>
                    <span className="text-sm font-medium text-stone-800 w-36 truncate">{cat.name}</span>
                    <div className="flex-1 h-2.5 bg-stone-100 relative overflow-hidden">
                      <div
                        className="absolute left-0 top-0 h-full bg-[#D4AF37] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={pct}
                        onChange={(e) => updateCat(cat.slug, Number(e.target.value))}
                        className="w-14 text-center border-stone-200 rounded-none text-sm h-7 text-stone-900 bg-white"
                        data-testid={`input-cat-${cat.slug}`}
                      />
                      <span className="text-[10px] text-stone-400">%</span>
                    </div>
                  </div>
                );
              })}

              <div className={`flex items-center justify-between px-3 py-2 border transition-colors ${
                categoryTotal === 100 ? "border-stone-200 bg-stone-50" : "border-[#D4AF37]/40 bg-[#D4AF37]/5"
              }`}>
                <span className="text-xs font-medium text-stone-600">Totalt</span>
                <span className={`text-sm font-bold ${categoryTotal === 100 ? "text-stone-800" : "text-[#B8965A]"}`}>
                  {categoryTotal}%
                  {categoryTotal !== 100 && <span className="text-[10px] font-normal text-stone-400 ml-1">(bør være 100%)</span>}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-sm text-stone-500 py-10 text-center border border-dashed border-stone-200">
              <Layers size={24} className="mx-auto text-stone-300 mb-2" />
              Ingen kategorier funnet. Opprett kategorier i Oppsett-fanen først.
            </div>
          )}
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && recs.categories.performance.filter(c => c.conversions > 0).length > 0 && (
            <RecommendationCard title="Topp-konverterende" icon={TrendingUp} highlight>
              <div className="space-y-1.5">
                {recs.categories.performance
                  .filter(c => c.conversions > 0)
                  .sort((a, b) => b.revenue - a.revenue)
                  .slice(0, 5)
                  .map(c => (
                    <div key={c.id} className="flex items-center justify-between text-xs">
                      <span className="text-stone-700 font-medium">{c.name}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-stone-400">{c.conversions} konv.</span>
                        <span className="text-[#B8965A] font-semibold">{c.revenue} kr</span>
                      </div>
                    </div>
                  ))}
              </div>
            </RecommendationCard>
          )}

          {recs && recs.categories.performance.length > 0 && (
            <RecommendationCard title="Kategori-oversikt" icon={BarChart3}>
              <div className="space-y-1.5">
                {recs.categories.performance.map(c => (
                  <div key={c.id} className="flex items-center justify-between text-xs">
                    <span className="text-stone-600">{c.name}</span>
                    <div className="flex items-center gap-2 text-stone-400">
                      <span>{c.articleCount} art.</span>
                      <span>SEO: {c.avgSeoScore}</span>
                      <span>{c.totalViews} visn.</span>
                    </div>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && recs.categories.performance.filter(c => c.articleCount === 0).length > 0 && (
            <RecommendationCard title="Udekkede kategorier" icon={AlertTriangle}>
              <div className="space-y-1">
                {recs.categories.performance
                  .filter(c => c.articleCount === 0)
                  .map(c => (
                    <p key={c.id} className="text-xs text-stone-500 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 bg-[#D4AF37]" />
                      {c.name} — ingen artikler ennå
                    </p>
                  ))}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

function StepAutomation({
  state,
  recs,
  update,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  return (
    <div>
      <StepHeader title="Automatikk" description="Konfigurer automatisk innholdsgenerering og publisering" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div className="space-y-2">
            {[
              {
                key: "autoGenerateProposals" as const,
                label: "Automatisk forslagsgenerering",
                desc: "AI lager artikkelforslag basert på kjerneord og strategi",
                value: state.autoGenerateProposals,
              },
              {
                key: "autoPublish" as const,
                label: "Automatisk publisering",
                desc: "Artikler publiseres uten manuell godkjenning",
                value: state.autoPublish,
              },
              {
                key: "researchEnabled" as const,
                label: "Research-modus",
                desc: "AI oppdager nye nøkkelord-muligheter automatisk",
                value: state.researchEnabled,
              },
            ].map((toggle) => (
              <div
                key={toggle.key}
                className={`flex items-center justify-between border px-4 py-3.5 transition-colors ${
                  toggle.value ? "border-[#D4AF37]/30 bg-[#D4AF37]/5" : "border-stone-200"
                }`}
                data-testid={`toggle-${toggle.key}`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-6 h-6 flex items-center justify-center ${toggle.value ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-stone-100 text-stone-400"}`}>
                    {toggle.value ? <Check size={12} /> : <X size={12} />}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-stone-800">{toggle.label}</p>
                    <p className="text-[11px] text-stone-400">{toggle.desc}</p>
                  </div>
                </div>
                <Switch
                  checked={toggle.value}
                  onCheckedChange={(v) => update(toggle.key, v)}
                  data-testid={`switch-${toggle.key}`}
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Pillar-frekvens (per uke)</label>
              <Input
                type="number"
                min={0}
                max={7}
                value={state.pillarFrequency}
                onChange={(e) => update("pillarFrequency", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-pillar-frequency"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Research-frekvens (per uke)</label>
              <Input
                type="number"
                min={0}
                max={7}
                value={state.researchFrequency}
                onChange={(e) => update("researchFrequency", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-research-frequency"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && (
            <RecommendationCard title="Innholdsfase" icon={Zap} highlight>
              <div className="text-xs text-stone-600 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/20">
                    {PHASE_LABELS[recs.automation.contentPhase] || recs.automation.contentPhase}
                  </span>
                  <span className="text-stone-400">{recs.strategy.totalArticles} artikler · {recs.strategy.weeksActive} uker</span>
                </div>
                {PHASE_DESCRIPTIONS[recs.automation.contentPhase] && (
                  <p className="text-stone-500 leading-relaxed">{PHASE_DESCRIPTIONS[recs.automation.contentPhase]}</p>
                )}
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="AI-anbefalinger" icon={Sparkles}>
              <div className="text-xs space-y-2">
                {[
                  { label: "Auto-publisering", value: recs.automation.recommendAutoPublish, yes: "Anbefalt", no: "Ikke anbefalt ennå" },
                  { label: "Research", value: recs.automation.recommendResearch, yes: "Anbefalt", no: "Ikke nødvendig" },
                ].map((item, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <span className="text-stone-500">{item.label}</span>
                    <span className={`font-semibold ${item.value ? "text-stone-800" : "text-stone-400"}`}>
                      {item.value ? item.yes : item.no}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-1 border-t border-stone-100">
                  <span className="text-stone-500">Pillar-frekvens</span>
                  <span className="font-semibold text-stone-800">{recs.automation.recommendedPillarFrequency}/uke</span>
                </div>
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="Kvalitets-sjekk" icon={Shield}>
              <div className="text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">SEO-score (30 dager)</span>
                  <span className={`font-bold ${
                    recs.automation.avgRecentSeoScore >= 70 ? "text-stone-800"
                    : recs.automation.avgRecentSeoScore >= 50 ? "text-[#B8965A]"
                    : "text-stone-500"
                  }`}>
                    {recs.automation.avgRecentSeoScore}/100
                  </span>
                </div>
                {recs.automation.avgRecentSeoScore >= 70 && (
                  <p className="text-stone-500">God kvalitet — auto-publisering er trygt.</p>
                )}
                {recs.automation.avgRecentSeoScore > 0 && recs.automation.avgRecentSeoScore < 70 && (
                  <p className="text-[#B8965A]">Kvaliteten bør forbedres før auto-publisering.</p>
                )}
                {recs.automation.missingRequirements.length > 0 && (
                  <div className="mt-1 p-2 bg-stone-50 border border-stone-200">
                    <p className="font-semibold text-stone-600 mb-1">Mangler:</p>
                    {recs.automation.missingRequirements.map((r, i) => (
                      <p key={i} className="text-stone-500">• {r}</p>
                    ))}
                  </div>
                )}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

function StepSummary({
  state,
  recs,
  stepChecks,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  stepChecks: boolean[];
}) {
  const allComplete = stepChecks.slice(0, 5).every(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-base font-bold text-stone-900">Oppsummering</h3>
          <p className="text-sm text-stone-500 mt-0.5">Gjennomgå innstillingene dine før aktivering</p>
        </div>
        {allComplete && (
          <span className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/20">
            <CheckCircle2 size={12} />
            Klar til aktivering
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {STEP_LABELS.slice(0, 5).map((label, i) => (
          <div key={i} className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium border ${
            stepChecks[i]
              ? "bg-stone-50 border-stone-200 text-stone-700"
              : "bg-[#D4AF37]/5 border-[#D4AF37]/30 text-[#B8965A]"
          }`} data-testid={`check-step-${i}`}>
            {stepChecks[i] ? <Check size={10} className="text-[#D4AF37]" /> : <XCircle size={10} />}
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <SummaryCard icon={Search} title="Kjerneord">
          <p className="text-sm text-stone-800">{state.focusKeywords || "—"}</p>
          {state.focusTopics && <p className="text-[11px] text-stone-400 mt-1">Emner: {state.focusTopics}</p>}
        </SummaryCard>

        <SummaryCard icon={Calendar} title="Publiseringsplan">
          <p className="text-sm text-stone-800">
            {state.publishDays.map(d => DAY_LABELS[d] || d).join(", ") || "—"}
          </p>
          <p className="text-[11px] text-stone-400 mt-1">
            {state.articlesPerWeek} artikler/uke · Kl. {String(state.generationHour).padStart(2, "0")}:00 · {state.daysBeforePublish}d buffer
          </p>
        </SummaryCard>

        <SummaryCard icon={Settings} title="Strategi">
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{state.defaultTone}</span>
            <span className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{state.defaultLength}</span>
            <span className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{state.brandMentionLevel}</span>
          </div>
          <p className="text-[11px] text-stone-400 mt-1.5">Målgruppe: {state.defaultAudience}</p>
          {Object.keys(state.articleTypeDistribution).length > 0 && (
            <div className="flex flex-wrap gap-1 text-[10px] mt-1.5">
              {Object.entries(state.articleTypeDistribution)
                .filter(([, v]) => v > 0)
                .sort(([, a], [, b]) => b - a)
                .map(([key, pct]) => {
                  const label = ARTICLE_TYPES.find(t => t.key === key)?.label.split(" / ")[0] || key;
                  return <span key={key} className="px-1.5 py-0.5 bg-[#D4AF37]/5 border border-[#D4AF37]/15 text-[#B8965A]">{label}: {pct}%</span>;
                })}
            </div>
          )}
        </SummaryCard>

        <SummaryCard icon={Layers} title="Kategorier">
          <div className="flex flex-wrap gap-1 text-[11px]">
            {Object.entries(state.categoryDistribution)
              .filter(([, v]) => v > 0)
              .sort(([, a], [, b]) => b - a)
              .map(([slug, pct]) => (
                <span key={slug} className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{slug}: {pct}%</span>
              ))}
            {Object.keys(state.categoryDistribution).length === 0 && <span className="text-stone-400">—</span>}
          </div>
        </SummaryCard>

        <div className="md:col-span-2">
          <SummaryCard icon={Zap} title="Automatikk">
            <div className="flex flex-wrap gap-2 text-[11px]">
              {[
                { label: "Forslag", active: state.autoGenerateProposals },
                { label: "Auto-publisering", active: state.autoPublish },
                { label: "Research", active: state.researchEnabled },
              ].map((toggle, i) => (
                <span key={i} className={`px-2 py-1 border font-medium ${
                  toggle.active
                    ? "bg-[#D4AF37]/10 border-[#D4AF37]/30 text-[#B8965A]"
                    : "bg-stone-50 border-stone-200 text-stone-400"
                }`}>
                  {toggle.active ? "●" : "○"} {toggle.label}: {toggle.active ? "PÅ" : "AV"}
                </span>
              ))}
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600">
                Pillar: {state.pillarFrequency}/uke
              </span>
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600">
                Research: {state.researchFrequency}/uke
              </span>
            </div>
          </SummaryCard>
        </div>
      </div>

      {recs && recs.automation.missingRequirements.length > 0 && (
        <div className="border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-4 flex items-start gap-3" data-testid="panel-warnings">
          <AlertTriangle size={16} className="text-[#B8965A] shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-stone-700">Valgfrie advarsler</p>
            {recs.automation.missingRequirements.map((r, i) => (
              <p key={i} className="text-[11px] text-stone-500 mt-0.5">• {r}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ icon: Icon, title, children }: { icon: any; title: string; children: React.ReactNode }) {
  return (
    <div className="border border-stone-200 p-4">
      <h4 className="text-[10px] font-bold text-stone-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
        <Icon size={11} />
        {title}
      </h4>
      {children}
    </div>
  );
}
