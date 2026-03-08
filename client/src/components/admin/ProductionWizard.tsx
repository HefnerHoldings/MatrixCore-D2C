import { useState, useEffect, useMemo } from "react";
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
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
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
    trafficByDay: { day: string; dayIndex: number; views: number }[];
    conversionsByDay: { day: string; dayIndex: number; conversions: number; revenue: number }[];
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
      id: string;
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
  "Publiseringsplan",
  "Innholdsstrategi",
  "Kategorier",
  "Automatikk",
  "Oppsummering",
];

const STEP_ICONS = [Search, Calendar, Settings, Layers, Zap, Rocket];

const PHASE_LABELS: Record<string, string> = {
  cold_start: "Oppstart (Cold Start)",
  mofu: "MOFU — Konverteringsfokus",
  learning: "Læringsfase",
  tofu: "TOFU — Autoritetsfokus",
  optimizing: "Optimaliseringsfase",
  data_driven: "Datadrevet",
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

function getDifficultyBadge(difficulty: number | null) {
  if (difficulty === null) return null;
  if (difficulty <= 30) return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-emerald-100 text-emerald-700">Lett</span>;
  if (difficulty <= 60) return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-700">Middels</span>;
  return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-red-100 text-red-700">Vanskelig</span>;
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
        toast({ title: "Autopilot aktivert!", description: "Innstillingene er lagret og produksjonen starter." });
      }, 2000);
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved aktivering", description: err.message, variant: "destructive" });
    },
  });

  const update = <K extends keyof WizardState>(key: K, value: WizardState[K]) => {
    setState(prev => ({ ...prev, [key]: value }));
  };

  const toggleDay = (day: string) => {
    setState(prev => ({
      ...prev,
      publishDays: prev.publishDays.includes(day)
        ? prev.publishDays.filter(d => d !== day)
        : [...prev.publishDays, day],
    }));
  };

  const addKeyword = (kw: string) => {
    const current = state.focusKeywords
      .split(",")
      .map(k => k.trim())
      .filter(k => k.length > 0);
    if (!current.includes(kw.trim())) {
      update("focusKeywords", [...current, kw.trim()].join(", "));
    }
  };

  const applyKeywordsWand = () => {
    if (!recs) return;
    const keywords = recs.keywords.recommended.slice(0, 8);
    update("focusKeywords", keywords.join(", "));
    const topics = recs.keywords.topConvertingCategories.slice(0, 4);
    if (topics.length > 0) update("focusTopics", topics.join(", "));
    toast({ title: "AI fylte inn kjerneord", description: `${keywords.length} kjerneord lagt til basert på data.` });
  };

  const applyScheduleWand = () => {
    if (!recs) return;
    update("publishDays", recs.schedule.recommendedDays);
    update("articlesPerWeek", recs.schedule.recommendedFrequency);
    update("generationHour", recs.schedule.peakHour);
    update("daysBeforePublish", recs.schedule.recommendedDaysBeforePublish);
    toast({ title: "AI fylte inn publiseringsplan" });
  };

  const applyStrategyWand = () => {
    if (!recs) return;
    update("defaultTone", recs.strategy.recommendedTone);
    update("defaultLength", recs.strategy.recommendedLength);
    update("defaultAudience", recs.strategy.recommendedAudience);
    toast({ title: "AI fylte inn strategi" });
  };

  const applyCategoriesWand = () => {
    if (!recs) return;
    update("categoryDistribution", { ...recs.categories.recommendedDistribution });
    toast({ title: "AI fylte inn kategorifordeling" });
  };

  const applyAutomationWand = () => {
    if (!recs) return;
    update("autoGenerateProposals", true);
    update("autoPublish", recs.automation.recommendAutoPublish);
    update("researchEnabled", recs.automation.recommendResearch);
    update("pillarFrequency", recs.automation.recommendedPillarFrequency);
    update("researchFrequency", recs.automation.recommendedResearchFrequency);
    toast({ title: "AI fylte inn automatikk-innstillinger" });
  };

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

  const canProceed = stepChecks[step];

  if (showSuccess) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg p-0 border-0 rounded-none overflow-hidden" data-testid="dialog-wizard-success">
          <div className="flex flex-col items-center justify-center py-20 bg-[#1C1C1C] text-white">
            <div className="w-16 h-16 flex items-center justify-center bg-[#D4AF37] mb-6 animate-bounce">
              <Rocket size={32} />
            </div>
            <h2 className="text-2xl font-bold mb-2">Autopilot aktivert!</h2>
            <p className="text-stone-400 text-sm">Innholdsproduksjonen er i gang...</p>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] p-0 border-0 rounded-none overflow-hidden" data-testid="dialog-production-wizard">
        <div className="bg-[#1C1C1C] px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-[#D4AF37] flex items-center justify-center">
              <Rocket size={18} className="text-[#1C1C1C]" />
            </div>
            <div>
              <h2 className="text-white font-bold text-lg">Produksjonsveiviser</h2>
              <p className="text-stone-400 text-xs">Steg {step + 1} av {STEP_LABELS.length} — {STEP_LABELS[step]}</p>
            </div>
          </div>
          <button
            onClick={() => onOpenChange(false)}
            className="text-stone-400 hover:text-white transition-colors"
            data-testid="button-close-wizard"
          >
            <X size={20} />
          </button>
        </div>

        <div className="px-6 py-3 bg-stone-50 border-b border-stone-200">
          <div className="flex items-center justify-between">
            {STEP_LABELS.map((label, i) => {
              const Icon = STEP_ICONS[i];
              const isActive = i === step;
              const isDone = i < step;
              return (
                <button
                  key={i}
                  onClick={() => { if (i <= step || stepChecks[step]) setStep(i); }}
                  className="flex flex-col items-center gap-1 group"
                  data-testid={`button-step-${i}`}
                >
                  <div className={`w-8 h-8 flex items-center justify-center border-2 transition-all ${
                    isActive
                      ? "bg-[#D4AF37] border-[#D4AF37] text-[#1C1C1C]"
                      : isDone
                      ? "bg-[#1C1C1C] border-[#1C1C1C] text-white"
                      : "bg-white border-stone-300 text-stone-400"
                  }`}>
                    {isDone ? <Check size={14} /> : <Icon size={14} />}
                  </div>
                  <span className={`text-[10px] font-medium ${
                    isActive ? "text-[#D4AF37]" : isDone ? "text-stone-900" : "text-stone-400"
                  }`}>
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 h-1 bg-stone-200 relative">
            <div
              className="absolute left-0 top-0 h-full bg-[#D4AF37] transition-all duration-300"
              style={{ width: `${((step + 1) / STEP_LABELS.length) * 100}%` }}
            />
          </div>
        </div>

        <div className="overflow-y-auto max-h-[calc(90vh-220px)] p-6">
          {recsLoading ? (
            <div className="flex items-center justify-center py-20" data-testid="wizard-loading">
              <div className="text-center">
                <div className="w-12 h-12 border-2 border-[#D4AF37] border-t-transparent animate-spin mx-auto mb-4" />
                <p className="text-stone-500 text-sm">Henter anbefalinger fra systemdata...</p>
              </div>
            </div>
          ) : (
            <>
              {step === 0 && <StepKeywords state={state} recs={recs} update={update} addKeyword={addKeyword} onWand={applyKeywordsWand} />}
              {step === 1 && <StepSchedule state={state} recs={recs} update={update} toggleDay={toggleDay} onWand={applyScheduleWand} />}
              {step === 2 && <StepStrategy state={state} recs={recs} update={update} onWand={applyStrategyWand} />}
              {step === 3 && <StepCategories state={state} recs={recs} update={update} categoryTotal={categoryTotal} onWand={applyCategoriesWand} />}
              {step === 4 && <StepAutomation state={state} recs={recs} update={update} onWand={applyAutomationWand} />}
              {step === 5 && <StepSummary state={state} recs={recs} stepChecks={stepChecks} />}
            </>
          )}
        </div>

        <div className="px-6 py-4 bg-white border-t border-stone-200 flex items-center justify-between">
          <button
            onClick={() => setStep(s => Math.max(0, s - 1))}
            disabled={step === 0}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-stone-600 border border-stone-200 hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            data-testid="button-wizard-back"
          >
            <ChevronLeft size={16} />
            Tilbake
          </button>
          {step < 5 ? (
            <button
              onClick={() => setStep(s => Math.min(5, s + 1))}
              disabled={!canProceed}
              className="flex items-center gap-1.5 px-6 py-2 text-sm font-medium bg-[#1C1C1C] text-white hover:bg-stone-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              data-testid="button-wizard-next"
            >
              Neste
              <ChevronRight size={16} />
            </button>
          ) : (
            <button
              onClick={() => completeMutation.mutate(state)}
              disabled={completeMutation.isPending}
              className="flex items-center gap-2 px-8 py-2.5 text-sm font-bold bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
              data-testid="button-activate-autopilot"
            >
              {completeMutation.isPending ? (
                <div className="w-4 h-4 border-2 border-[#1C1C1C] border-t-transparent animate-spin" />
              ) : (
                <Rocket size={16} />
              )}
              Aktiver Autopilot
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MagicWandButton({ onClick, label }: { onClick: () => void; label?: string }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30 hover:bg-[#D4AF37]/20 transition-colors"
      data-testid="button-magic-wand"
    >
      <Sparkles size={14} />
      {label || "AI-fyll"}
    </button>
  );
}

function RecommendationCard({ title, icon: Icon, children }: { title: string; icon?: any; children: React.ReactNode }) {
  return (
    <div className="border border-stone-200 border-l-2 border-l-[#D4AF37] bg-white" data-testid="card-recommendation">
      <div className="px-3 py-2 bg-stone-50 border-b border-stone-200 flex items-center gap-2">
        {Icon && <Icon size={13} className="text-[#D4AF37]" />}
        <span className="text-xs font-semibold text-stone-700">{title}</span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

function StepKeywords({
  state,
  recs,
  update,
  addKeyword,
  onWand,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  addKeyword: (kw: string) => void;
  onWand: () => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-stone-900">Kjerneord</h3>
            <p className="text-sm text-stone-500 mt-0.5">Definer hvilke søkeord og emner innholdet skal fokusere på</p>
          </div>
          <MagicWandButton onClick={onWand} />
        </div>

        <div>
          <label className="block text-xs font-semibold text-stone-600 mb-1.5">Fokus-søkeord (kommaseparert)</label>
          <Textarea
            value={state.focusKeywords}
            onChange={(e) => update("focusKeywords", e.target.value)}
            placeholder="f.eks. betakaroten, kollagen kosttilskudd, hudpleie innenfra"
            className="border-stone-200 rounded-none text-sm min-h-[80px]"
            data-testid="input-focus-keywords"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-stone-600 mb-1.5">Fokus-emner</label>
          <Textarea
            value={state.focusTopics}
            onChange={(e) => update("focusTopics", e.target.value)}
            placeholder="f.eks. kosttilskudd, hud og helse, naturlig skjønnhet"
            className="border-stone-200 rounded-none text-sm min-h-[60px]"
            data-testid="input-focus-topics"
          />
        </div>
      </div>

      <div className="lg:col-span-2 space-y-3">
        {recs && recs.keywords.convertingArticles.length > 0 && (
          <RecommendationCard title="Dine best-konverterende emner" icon={TrendingUp}>
            <div className="space-y-1.5">
              {recs.keywords.convertingArticles.map((a, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <span className="text-stone-700 truncate flex-1 mr-2">{a.page?.split("/").pop()}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-stone-500">{a.conversions} konv.</span>
                    <span className="font-medium text-emerald-700">{a.revenue} kr</span>
                  </div>
                </div>
              ))}
            </div>
          </RecommendationCard>
        )}

        {recs && recs.keywords.topUnused.length > 0 && (
          <RecommendationCard title="Ubrukte søkeord med høyest potensial" icon={Search}>
            <div className="space-y-1.5">
              {recs.keywords.topUnused.slice(0, 6).map((k) => (
                <button
                  key={k.id}
                  onClick={() => addKeyword(k.keyword)}
                  className="w-full flex items-center justify-between text-xs hover:bg-stone-50 px-1 py-0.5 transition-colors text-left"
                  data-testid={`button-add-keyword-${k.id}`}
                >
                  <span className="text-stone-800 font-medium">{k.keyword}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {k.searchVolume && <span className="text-stone-500">{k.searchVolume}/mnd</span>}
                    {getDifficultyBadge(k.difficulty)}
                    {k.estimatedTraffic && <span className="text-emerald-600">~{k.estimatedTraffic}</span>}
                  </div>
                </button>
              ))}
            </div>
          </RecommendationCard>
        )}

        {recs && recs.keywords.rising.length > 0 && (
          <RecommendationCard title="Søkeord som stiger i ranking" icon={TrendingUp}>
            <div className="space-y-1.5">
              {recs.keywords.rising.slice(0, 5).map((k, i) => (
                <button
                  key={i}
                  onClick={() => addKeyword(k.keyword)}
                  className="w-full flex items-center justify-between text-xs hover:bg-stone-50 px-1 py-0.5 transition-colors text-left"
                  data-testid={`button-add-rising-${i}`}
                >
                  <span className="text-stone-800 font-medium">{k.keyword}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-stone-500">#{k.position}</span>
                    <span className="text-emerald-600 font-medium">↑{k.improvement}</span>
                  </div>
                </button>
              ))}
            </div>
          </RecommendationCard>
        )}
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
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  toggleDay: (day: string) => void;
  onWand: () => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-stone-900">Publiseringsplan</h3>
            <p className="text-sm text-stone-500 mt-0.5">Velg når og hvor ofte artikler skal publiseres</p>
          </div>
          <MagicWandButton onClick={onWand} />
        </div>

        <div>
          <label className="block text-xs font-semibold text-stone-600 mb-2">Publiseringsdager</label>
          <div className="flex gap-1.5">
            {DAYS_OF_WEEK.map(d => (
              <button
                key={d.key}
                onClick={() => toggleDay(d.key)}
                className={`flex-1 py-2.5 text-xs font-medium border transition-colors ${
                  state.publishDays.includes(d.key)
                    ? "bg-[#1C1C1C] text-white border-[#1C1C1C]"
                    : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"
                }`}
                data-testid={`button-day-${d.key}`}
              >
                {d.label}
              </button>
            ))}
          </div>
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
              className="border-stone-200 rounded-none"
              data-testid="input-articles-per-week"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Genereringstime</label>
            <Select value={String(state.generationHour)} onValueChange={(v) => update("generationHour", Number(v))}>
              <SelectTrigger className="border-stone-200 rounded-none" data-testid="select-generation-hour">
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
              className="border-stone-200 rounded-none"
              data-testid="input-days-before-publish"
            />
          </div>
        </div>
      </div>

      <div className="lg:col-span-2 space-y-3">
        {recs && recs.schedule.trafficByDay.length > 0 && (
          <RecommendationCard title="Dine mest besøkte dager" icon={BarChart3}>
            <div className="space-y-1">
              {recs.schedule.trafficByDay.map((d, i) => {
                const maxViews = recs.schedule.trafficByDay[0]?.views || 1;
                return (
                  <div key={i} className="flex items-center gap-2 text-xs">
                    <span className="w-16 text-stone-600">{DAY_LABELS[d.day] || d.day}</span>
                    <div className="flex-1 h-4 bg-stone-100 relative">
                      <div className="absolute left-0 top-0 h-full bg-stone-300" style={{ width: `${(d.views / maxViews) * 100}%` }} />
                    </div>
                    <span className="text-stone-500 w-12 text-right">{d.views}</span>
                  </div>
                );
              })}
            </div>
          </RecommendationCard>
        )}

        {recs && recs.schedule.conversionsByDay.length > 0 && (
          <RecommendationCard title="Dine beste konverteringsdager" icon={Target}>
            <div className="space-y-1">
              {recs.schedule.conversionsByDay.slice(0, 5).map((d, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <span className="text-stone-600">{DAY_LABELS[d.day] || d.day}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-stone-500">{d.conversions} konv.</span>
                    <span className="font-medium text-emerald-700">{d.revenue} kr</span>
                  </div>
                </div>
              ))}
            </div>
          </RecommendationCard>
        )}

        {recs && (
          <RecommendationCard title="Anbefalt frekvens" icon={Clock}>
            <div className="text-xs text-stone-600 space-y-1">
              <p>
                <span className="font-semibold text-stone-800">{recs.schedule.recommendedFrequency} artikler/uke</span>
                {" "}basert på {recs.strategy.contentPhase === "cold_start" ? "oppstartsfase" : `${recs.strategy.totalArticles} eksisterende artikler`}
              </p>
              <p className="text-stone-500">Fase: {PHASE_LABELS[recs.strategy.contentPhase] || recs.strategy.contentPhase}</p>
            </div>
          </RecommendationCard>
        )}

        {recs && recs.schedule.peakHours.length > 0 && (
          <RecommendationCard title="Topptime for trafikk" icon={Clock}>
            <div className="flex flex-wrap gap-1.5">
              {recs.schedule.peakHours.slice(0, 5).map((h, i) => (
                <span key={i} className="px-2 py-1 text-xs bg-stone-100 text-stone-700 border border-stone-200">
                  {String(h.hour).padStart(2, "0")}:00 ({h.views})
                </span>
              ))}
            </div>
          </RecommendationCard>
        )}
      </div>
    </div>
  );
}

function StepStrategy({
  state,
  recs,
  update,
  onWand,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  onWand: () => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-stone-900">Innholdsstrategi</h3>
            <p className="text-sm text-stone-500 mt-0.5">Definer tone, publikum og stil for AI-generert innhold</p>
          </div>
          <MagicWandButton onClick={onWand} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Tone</label>
            <Select value={state.defaultTone} onValueChange={(v) => update("defaultTone", v)}>
              <SelectTrigger className="border-stone-200 rounded-none" data-testid="select-tone">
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
              <SelectTrigger className="border-stone-200 rounded-none" data-testid="select-length">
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
            className="border-stone-200 rounded-none text-sm min-h-[60px]"
            data-testid="input-audience"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-stone-600 mb-1.5">Merkevarenivå</label>
          <Select value={state.brandMentionLevel} onValueChange={(v) => update("brandMentionLevel", v)}>
            <SelectTrigger className="border-stone-200 rounded-none" data-testid="select-brand-level">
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
            className="border-stone-200 rounded-none text-sm min-h-[60px]"
            data-testid="input-style-guide"
          />
        </div>
      </div>

      <div className="lg:col-span-2 space-y-3">
        {recs && (
          <RecommendationCard title="Tone som konverterer best" icon={Target}>
            <p className="text-xs text-stone-600">
              Anbefalt: <span className="font-semibold text-stone-800">{recs.strategy.recommendedTone}</span>
            </p>
            <p className="text-xs text-stone-500 mt-1">Basert på analyse av eksisterende artikler og konverteringsdata.</p>
          </RecommendationCard>
        )}

        {recs && Object.keys(recs.strategy.lengthPerformance).length > 0 && (
          <RecommendationCard title="Optimal artikkellengde" icon={BarChart3}>
            <div className="space-y-1.5">
              {Object.entries(recs.strategy.lengthPerformance).map(([bucket, stats]) => (
                <div key={bucket} className="flex items-center justify-between text-xs">
                  <span className="text-stone-700 font-medium capitalize">{bucket}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-stone-500">{stats.count} artikler</span>
                    <span className="text-stone-500">SEO: {stats.avgSeo}</span>
                    <span className="text-emerald-600">{stats.totalViews} visn.</span>
                  </div>
                </div>
              ))}
            </div>
          </RecommendationCard>
        )}

        {recs && (recs.strategy.devices.length > 0 || recs.strategy.countries.length > 0) && (
          <RecommendationCard title="Ditt publikum" icon={Users}>
            <div className="space-y-2">
              {recs.strategy.devices.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold text-stone-500 uppercase mb-1">Enheter</p>
                  <div className="flex flex-wrap gap-1">
                    {recs.strategy.devices.map((d, i) => (
                      <span key={i} className="px-2 py-0.5 text-xs bg-stone-100 border border-stone-200 text-stone-700">
                        {d.type || "Ukjent"} ({d.count})
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {recs.strategy.countries.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold text-stone-500 uppercase mb-1">Land</p>
                  <div className="flex flex-wrap gap-1">
                    {recs.strategy.countries.slice(0, 5).map((c, i) => (
                      <span key={i} className="px-2 py-0.5 text-xs bg-stone-100 border border-stone-200 text-stone-700">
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
          <RecommendationCard title="Engasjement-analyse" icon={BarChart3}>
            <div className="grid grid-cols-2 gap-2">
              <div className="text-center p-2 bg-stone-50 border border-stone-200">
                <p className="text-lg font-bold text-stone-900">{recs.strategy.engagement.avgScrollDepth}%</p>
                <p className="text-[10px] text-stone-500">Scroll-dybde</p>
              </div>
              <div className="text-center p-2 bg-stone-50 border border-stone-200">
                <p className="text-lg font-bold text-stone-900">{recs.strategy.engagement.avgTimeOnPageSec}s</p>
                <p className="text-[10px] text-stone-500">Tid på side</p>
              </div>
              <div className="text-center p-2 bg-stone-50 border border-stone-200">
                <p className="text-lg font-bold text-stone-900">{recs.strategy.engagement.bounceRate}%</p>
                <p className="text-[10px] text-stone-500">Fluktrate</p>
              </div>
              <div className="text-center p-2 bg-stone-50 border border-stone-200">
                <p className="text-lg font-bold text-stone-900">{recs.strategy.engagement.avgCtaClicks}</p>
                <p className="text-[10px] text-stone-500">CTA-klikk</p>
              </div>
            </div>
          </RecommendationCard>
        )}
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
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  categoryTotal: number;
  onWand: () => void;
}) {
  const updateCat = (slug: string, value: number) => {
    update("categoryDistribution", {
      ...state.categoryDistribution,
      [slug]: Math.max(0, Math.min(100, value)),
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-stone-900">Kategorier</h3>
            <p className="text-sm text-stone-500 mt-0.5">Fordel innholdsproduksjonen mellom kategorier</p>
          </div>
          <MagicWandButton onClick={onWand} />
        </div>

        {recs && recs.categories.performance.length > 0 ? (
          <div className="space-y-2">
            {recs.categories.performance.map(cat => (
              <div key={cat.id} className="flex items-center gap-3 border border-stone-200 px-3 py-2" data-testid={`cat-row-${cat.slug}`}>
                <span className="text-sm font-medium text-stone-800 w-36 truncate">{cat.name}</span>
                <div className="flex-1 h-2 bg-stone-100 relative">
                  <div
                    className="absolute left-0 top-0 h-full bg-[#D4AF37]"
                    style={{ width: `${state.categoryDistribution[cat.slug] || 0}%` }}
                  />
                </div>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={state.categoryDistribution[cat.slug] || 0}
                  onChange={(e) => updateCat(cat.slug, Number(e.target.value))}
                  className="w-16 text-center border-stone-200 rounded-none text-sm h-8"
                  data-testid={`input-cat-${cat.slug}`}
                />
                <span className="text-xs text-stone-500">%</span>
              </div>
            ))}
            <div className={`text-xs font-medium text-right ${categoryTotal === 100 ? "text-emerald-600" : "text-amber-600"}`}>
              Totalt: {categoryTotal}%{categoryTotal !== 100 && " (bør være 100%)"}
            </div>
          </div>
        ) : (
          <div className="text-sm text-stone-500 py-8 text-center border border-stone-200">
            Ingen kategorier funnet. Opprett kategorier i Oppsett-fanen først.
          </div>
        )}
      </div>

      <div className="lg:col-span-2 space-y-3">
        {recs && recs.categories.performance.filter(c => c.conversions > 0).length > 0 && (
          <RecommendationCard title="Topp-konverterende kategorier" icon={TrendingUp}>
            <div className="space-y-1.5">
              {recs.categories.performance
                .filter(c => c.conversions > 0)
                .sort((a, b) => b.revenue - a.revenue)
                .slice(0, 5)
                .map(c => (
                  <div key={c.id} className="flex items-center justify-between text-xs">
                    <span className="text-stone-700 font-medium">{c.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-stone-500">{c.conversions} konv.</span>
                      <span className="text-emerald-700 font-medium">{c.revenue} kr</span>
                    </div>
                  </div>
                ))}
            </div>
          </RecommendationCard>
        )}

        {recs && recs.categories.performance.length > 0 && (
          <RecommendationCard title="Kategori-ytelse" icon={BarChart3}>
            <div className="space-y-1.5">
              {recs.categories.performance.map(c => (
                <div key={c.id} className="flex items-center justify-between text-xs">
                  <span className="text-stone-700">{c.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-stone-500">{c.articleCount} art.</span>
                    <span className="text-stone-500">SEO: {c.avgSeoScore}</span>
                    <span className="text-stone-500">{c.totalViews} visn.</span>
                  </div>
                </div>
              ))}
            </div>
          </RecommendationCard>
        )}

        {recs && recs.categories.performance.filter(c => c.articleCount === 0).length > 0 && (
          <RecommendationCard title="Underdekkede kategorier" icon={AlertTriangle}>
            <div className="space-y-1">
              {recs.categories.performance
                .filter(c => c.articleCount === 0)
                .map(c => (
                  <p key={c.id} className="text-xs text-amber-700">
                    {c.name} — ingen artikler ennå
                  </p>
                ))}
            </div>
          </RecommendationCard>
        )}
      </div>
    </div>
  );
}

function StepAutomation({
  state,
  recs,
  update,
  onWand,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  onWand: () => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-stone-900">Automatikk</h3>
            <p className="text-sm text-stone-500 mt-0.5">Konfigurer automatisk innholdsgenerering og publisering</p>
          </div>
          <MagicWandButton onClick={onWand} />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between border border-stone-200 px-4 py-3" data-testid="toggle-auto-generate">
            <div>
              <p className="text-sm font-medium text-stone-800">Automatisk forslagsgenerering</p>
              <p className="text-xs text-stone-500">AI lager artikkelforslag basert på kjerneord og strategi</p>
            </div>
            <Switch
              checked={state.autoGenerateProposals}
              onCheckedChange={(v) => update("autoGenerateProposals", v)}
              data-testid="switch-auto-generate"
            />
          </div>

          <div className="flex items-center justify-between border border-stone-200 px-4 py-3" data-testid="toggle-auto-publish">
            <div>
              <p className="text-sm font-medium text-stone-800">Automatisk publisering</p>
              <p className="text-xs text-stone-500">Artikler publiseres uten manuell godkjenning</p>
            </div>
            <Switch
              checked={state.autoPublish}
              onCheckedChange={(v) => update("autoPublish", v)}
              data-testid="switch-auto-publish"
            />
          </div>

          <div className="flex items-center justify-between border border-stone-200 px-4 py-3" data-testid="toggle-research">
            <div>
              <p className="text-sm font-medium text-stone-800">Research-modus</p>
              <p className="text-xs text-stone-500">AI oppdager nye nøkkelord-muligheter automatisk</p>
            </div>
            <Switch
              checked={state.researchEnabled}
              onCheckedChange={(v) => update("researchEnabled", v)}
              data-testid="switch-research"
            />
          </div>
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
              className="border-stone-200 rounded-none"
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
              className="border-stone-200 rounded-none"
              data-testid="input-research-frequency"
            />
          </div>
        </div>
      </div>

      <div className="lg:col-span-2 space-y-3">
        {recs && (
          <RecommendationCard title="Din innholdsfase" icon={Zap}>
            <div className="text-xs text-stone-600 space-y-1.5">
              <p className="font-semibold text-stone-800">{PHASE_LABELS[recs.automation.contentPhase] || recs.automation.contentPhase}</p>
              <p>{recs.strategy.totalArticles} artikler publisert over {recs.strategy.weeksActive} uker</p>
              {recs.automation.contentPhase === "cold_start" && (
                <p className="text-amber-700">I oppstartsfasen anbefales det å aktivere auto-publisering for å bygge indeks raskere.</p>
              )}
              {recs.automation.contentPhase === "learning" && (
                <p>Systemet samler data. Hold auto-publisering av for å sikre kvalitet.</p>
              )}
              {recs.automation.contentPhase === "optimizing" && (
                <p className="text-emerald-700">Nok data til å optimalisere. Auto-tuning er tilgjengelig.</p>
              )}
            </div>
          </RecommendationCard>
        )}

        {recs && (
          <RecommendationCard title="Anbefalinger" icon={Sparkles}>
            <div className="text-xs space-y-1.5">
              <p className="text-stone-600">
                Auto-publisering: <span className={`font-semibold ${recs.automation.recommendAutoPublish ? "text-emerald-700" : "text-amber-700"}`}>
                  {recs.automation.recommendAutoPublish ? "Anbefalt" : "Ikke anbefalt ennå"}
                </span>
              </p>
              <p className="text-stone-600">
                Research: <span className="font-semibold text-emerald-700">{recs.automation.recommendResearch ? "Anbefalt" : "Ikke nødvendig"}</span>
              </p>
              <p className="text-stone-600">
                Pillar-frekvens: <span className="font-semibold text-stone-800">{recs.automation.recommendedPillarFrequency}/uke</span>
              </p>
            </div>
          </RecommendationCard>
        )}

        {recs && (
          <RecommendationCard title="Kvalitets-sjekk" icon={Shield}>
            <div className="text-xs space-y-1.5">
              <p className="text-stone-600">
                Gj.snitt SEO-score (siste 30 dager): <span className={`font-bold ${recs.automation.avgRecentSeoScore >= 70 ? "text-emerald-700" : recs.automation.avgRecentSeoScore >= 50 ? "text-amber-700" : "text-red-700"}`}>
                  {recs.automation.avgRecentSeoScore}/100
                </span>
              </p>
              {recs.automation.avgRecentSeoScore >= 70 && (
                <p className="text-emerald-600">God kvalitet — auto-publisering er trygt.</p>
              )}
              {recs.automation.avgRecentSeoScore > 0 && recs.automation.avgRecentSeoScore < 70 && (
                <p className="text-amber-600">Kvaliteten bør forbedres før auto-publisering aktiveres.</p>
              )}
              {recs.automation.missingRequirements.length > 0 && (
                <div className="mt-2 p-2 bg-amber-50 border border-amber-200">
                  <p className="font-semibold text-amber-800 mb-1">Manglende krav:</p>
                  {recs.automation.missingRequirements.map((r, i) => (
                    <p key={i} className="text-amber-700">• {r}</p>
                  ))}
                </div>
              )}
            </div>
          </RecommendationCard>
        )}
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
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-bold text-stone-900">Oppsummering & Aktiver</h3>
        <p className="text-sm text-stone-500 mt-0.5">Gjennomgå innstillingene dine før du aktiverer autopiloten</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-2">
        {STEP_LABELS.slice(0, 5).map((label, i) => (
          <div key={i} className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border ${
            stepChecks[i]
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-red-50 border-red-200 text-red-700"
          }`} data-testid={`check-step-${i}`}>
            {stepChecks[i] ? <Check size={12} /> : <X size={12} />}
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-stone-200 p-4 space-y-2" data-testid="summary-keywords">
          <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
            <Search size={12} />
            Kjerneord
          </h4>
          <p className="text-sm text-stone-800">{state.focusKeywords || "—"}</p>
          {state.focusTopics && <p className="text-xs text-stone-500">Emner: {state.focusTopics}</p>}
        </div>

        <div className="border border-stone-200 p-4 space-y-2" data-testid="summary-schedule">
          <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
            <Calendar size={12} />
            Publiseringsplan
          </h4>
          <p className="text-sm text-stone-800">
            {state.publishDays.map(d => DAY_LABELS[d] || d).join(", ") || "—"}
          </p>
          <p className="text-xs text-stone-500">
            {state.articlesPerWeek} artikler/uke · Kl. {String(state.generationHour).padStart(2, "0")}:00 · {state.daysBeforePublish}d buffer
          </p>
        </div>

        <div className="border border-stone-200 p-4 space-y-2" data-testid="summary-strategy">
          <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
            <Settings size={12} />
            Strategi
          </h4>
          <p className="text-sm text-stone-800">
            Tone: {state.defaultTone} · Lengde: {state.defaultLength} · Merkevare: {state.brandMentionLevel}
          </p>
          <p className="text-xs text-stone-500">Målgruppe: {state.defaultAudience}</p>
        </div>

        <div className="border border-stone-200 p-4 space-y-2" data-testid="summary-categories">
          <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
            <Layers size={12} />
            Kategorier
          </h4>
          <div className="text-sm text-stone-800">
            {Object.entries(state.categoryDistribution)
              .filter(([, v]) => v > 0)
              .map(([slug, pct]) => (
                <span key={slug} className="inline-block mr-2 text-xs">{slug}: {pct}%</span>
              ))}
            {Object.keys(state.categoryDistribution).length === 0 && "—"}
          </div>
        </div>

        <div className="border border-stone-200 p-4 space-y-2 md:col-span-2" data-testid="summary-automation">
          <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
            <Zap size={12} />
            Automatikk
          </h4>
          <div className="flex flex-wrap gap-3 text-xs">
            <span className={`px-2 py-1 border ${state.autoGenerateProposals ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-stone-50 border-stone-200 text-stone-500"}`}>
              Forslag: {state.autoGenerateProposals ? "PÅ" : "AV"}
            </span>
            <span className={`px-2 py-1 border ${state.autoPublish ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-stone-50 border-stone-200 text-stone-500"}`}>
              Auto-publisering: {state.autoPublish ? "PÅ" : "AV"}
            </span>
            <span className={`px-2 py-1 border ${state.researchEnabled ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-stone-50 border-stone-200 text-stone-500"}`}>
              Research: {state.researchEnabled ? "PÅ" : "AV"}
            </span>
            <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600">
              Pillar: {state.pillarFrequency}/uke
            </span>
            <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600">
              Research: {state.researchFrequency}/uke
            </span>
          </div>
        </div>
      </div>

      {recs && recs.automation.missingRequirements.length > 0 && (
        <div className="border border-amber-200 bg-amber-50 p-4 flex items-start gap-3" data-testid="panel-warnings">
          <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-amber-800">Advarsler</p>
            {recs.automation.missingRequirements.map((r, i) => (
              <p key={i} className="text-xs text-amber-700 mt-0.5">• {r}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
