import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

interface AutopilotStatus {
  active: boolean;
  articlesThisWeek: number;
  targetPerWeek: number;
  nextPublishDate: string | null;
  publishDays: string[];
  generationHour: number;
  missingRequirements: string[];
  hasImageKey: boolean;
  researchEnabled?: boolean;
  researchArticlesThisWeek?: number;
  researchTargetPerWeek?: number;
  lastResearchRunAt?: string | null;
  discoveredKeywordsCount?: number;
  pillarArticlesThisWeek?: number;
  pillarTargetPerWeek?: number;
}

interface PipelineSettings {
  id: string;
  articlesPerWeek: number;
  focusKeywords: string | null;
  focusTopics: string | null;
  defaultTone: string;
  defaultAudience: string;
  defaultLength: string;
  autoGenerateProposals: boolean;
  styleGuide: string | null;
  publishDays: string | null;
  categoryDistribution: string | null;
  reviewerEmail: string | null;
  reviewerName: string | null;
  brandMentionLevel: string;
  imagePreference: string;
  imageStyleDirective: string | null;
  maxRevisionRounds: number;
  generationHour: number;
  daysBeforePublish: number;
  researchEnabled: boolean;
  researchFrequency: number;
  pillarFrequency: number;
  lastResearchRunAt: string | null;
  contentPhase: string;
  autoApproveProposals: boolean;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface ContentIntelligence {
  phase: string;
  weeksActive: number;
  publishedCount: number;
  totalArticles: number;
  structureInsights: {
    pattern: string;
    avgConversionRate: number;
    articleCount: number;
    recommendation: string;
  }[];
  topicInsights: {
    category: string;
    avgSeoScore: number;
    avgLlmScore: number;
    avgReadability: number;
    articleCount: number;
    totalViews: number;
    avgConversion: number;
  }[];
  weaknesses: {
    type: string;
    severity: "critical" | "high" | "medium" | "low";
    description: string;
    affectedArticles: number;
    affectedArticleIds: string[];
    suggestion: string;
  }[];
}

interface TuningLogEntry {
  id: string;
  phase: string;
  adjustmentType: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  confidence: number | null;
  dataPoints: number;
  appliedAt: string;
}

const DAYS_OF_WEEK = [
  { key: "monday", label: "Mandag" },
  { key: "tuesday", label: "Tirsdag" },
  { key: "wednesday", label: "Onsdag" },
  { key: "thursday", label: "Torsdag" },
  { key: "friday", label: "Fredag" },
  { key: "saturday", label: "Lørdag" },
  { key: "sunday", label: "Søndag" },
];

const PHASE_INFO: Record<string, { name: string; description: string; color: string; bgColor: string; borderColor: string; icon: string }> = {
  mofu: {
    name: "Fase 1: MOFU",
    description: "Konverteringsfokus — Bygg kommersielle artikler som fanger kjøpsklare søk",
    color: "text-amber-800",
    bgColor: "bg-amber-50",
    borderColor: "border-amber-200",
    icon: "🎯",
  },
  cold_start: {
    name: "Fase 1: Cold Start",
    description: "Oppstartsfase — Bygger grunnleggende innhold og autoritet",
    color: "text-stone-800",
    bgColor: "bg-stone-50",
    borderColor: "border-stone-200",
    icon: "🚀",
  },
  tofu: {
    name: "Fase 2: TOFU",
    description: "Autoritet og trafikk — Bygg tematisk autoritet med dybdeguider",
    color: "text-stone-800",
    bgColor: "bg-stone-50",
    borderColor: "border-stone-200",
    icon: "📚",
  },
  learning: {
    name: "Fase 2: Læring",
    description: "Samler data — Analyserer hva som fungerer for din nisje",
    color: "text-stone-800",
    bgColor: "bg-stone-50",
    borderColor: "border-stone-200",
    icon: "🔬",
  },
  data_driven: {
    name: "Fase 3: Datadrevet",
    description: "Auto-tuning — Systemet optimaliserer basert på ytelsesdata",
    color: "text-emerald-800",
    bgColor: "bg-emerald-50",
    borderColor: "border-emerald-200",
    icon: "⚡",
  },
  optimizing: {
    name: "Fase 3: Optimalisering",
    description: "Full auto-tuning basert på akkumulerte ytelsesdata",
    color: "text-emerald-800",
    bgColor: "bg-emerald-50",
    borderColor: "border-emerald-200",
    icon: "⚡",
  },
};

const ARTICLE_TEMPLATES = [
  {
    id: "informational_deep_guide",
    name: "Informasjonell dybdeguide",
    intent: "Informasjonell",
    wordRange: "1800–2500 ord",
    h2Count: "7–8 H2",
    elements: ["FAQ-seksjon (5+ spørsmål)", "Sammenlignings-/fakta-tabeller", "Definisjoner", "Callout-bokser"],
    ctaStyle: "Subtil",
    color: "bg-stone-50 border-stone-200",
    iconColor: "text-stone-600",
  },
  {
    id: "commercial_comparison",
    name: "Kommersiell sammenligning",
    intent: "Kommersiell",
    wordRange: "1200–1600 ord",
    h2Count: "5–6 H2",
    elements: ["Obligatorisk sammenligningstabell", "Fordeler/ulemper", "Kjøpskriterier", "Tydelig anbefaling"],
    ctaStyle: "Direkte",
    color: "bg-amber-50 border-amber-200",
    iconColor: "text-amber-600",
  },
  {
    id: "problem_solution",
    name: "Problem → Løsning",
    intent: "Transaksjonell",
    wordRange: "1400–1800 ord",
    h2Count: "5–7 H2",
    elements: ["Storytelling-åpning", "Konsekvenser", "Vitenskap", "Steg-for-steg"],
    ctaStyle: "Empatisk",
    color: "bg-purple-50 border-purple-200",
    iconColor: "text-purple-600",
  },
  {
    id: "eeat_trust",
    name: "E-E-A-T tillit",
    intent: "Navigasjonell",
    wordRange: "1600–2000 ord",
    h2Count: "6–7 H2",
    elements: ["8+ kildehenvisninger", "Ekspertsitater", "Forfatterinfo", "Balansert fremstilling"],
    ctaStyle: "Tillitsbasert",
    color: "bg-emerald-50 border-emerald-200",
    iconColor: "text-emerald-600",
  },
];

const PRESETS: Record<string, { label: string; description: string; values: Record<string, any> }> = {
  aggressive: {
    label: "Aggressiv vekst",
    description: "Høy frekvens, bred dekning, direkte merkevareplassering",
    values: {
      articlesPerWeek: 7,
      defaultTone: "selgende",
      defaultLength: "medium",
      brandMentionLevel: "fremtredende",
      researchEnabled: true,
      researchFrequency: 3,
      pillarFrequency: 4,
      daysBeforePublish: 1,
    },
  },
  balanced: {
    label: "Balansert",
    description: "Jevn produksjon med kvalitetsfokus og subtil merkevare",
    values: {
      articlesPerWeek: 3,
      defaultTone: "informativ",
      defaultLength: "medium",
      brandMentionLevel: "subtil",
      researchEnabled: true,
      researchFrequency: 1,
      pillarFrequency: 2,
      daysBeforePublish: 3,
    },
  },
  quality: {
    label: "Kvalitetsfokus",
    description: "Færre, dypere artikler med høy E-E-A-T og kildebruk",
    values: {
      articlesPerWeek: 2,
      defaultTone: "autoritativ",
      defaultLength: "long",
      brandMentionLevel: "ingen",
      researchEnabled: false,
      researchFrequency: 0,
      pillarFrequency: 2,
      daysBeforePublish: 5,
    },
  },
};

export function ContentSettingsTab({ onNavigate, onOpenWizard }: { onNavigate?: (tab: string) => void; onOpenWizard?: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeSection, setActiveSection] = useState("overview");
  const [fixingType, setFixingType] = useState<string | null>(null);

  const [articlesPerWeek, setArticlesPerWeek] = useState(3);
  const [publishDays, setPublishDays] = useState<string[]>([]);
  const [daysBeforePublish, setDaysBeforePublish] = useState(3);
  const [generationHour, setGenerationHour] = useState(6);

  const [defaultTone, setDefaultTone] = useState("informativ");
  const [defaultAudience, setDefaultAudience] = useState("Norske kvinner 25-55 år");
  const [defaultLength, setDefaultLength] = useState("medium");
  const [brandMentionLevel, setBrandMentionLevel] = useState("subtil");
  const [imagePreference, setImagePreference] = useState("stock");
  const [imageStyleDirective, setImageStyleDirective] = useState("Nordisk utseende: Personene i bildene skal ha typisk nordisk/skandinavisk utseende med lyst hår, lys hud og naturlige trekk. Miljøet skal reflektere skandinavisk estetikk — rent, minimalistisk, naturlig lys.");

  const [categoryDistribution, setCategoryDistribution] = useState<Record<string, number>>({});

  const [reviewerEmail, setReviewerEmail] = useState("");
  const [reviewerName, setReviewerName] = useState("");
  const [maxRevisionRounds, setMaxRevisionRounds] = useState(3);

  const [styleGuide, setStyleGuide] = useState("");

  const [focusKeywords, setFocusKeywords] = useState("");
  const [focusTopics, setFocusTopics] = useState("");

  const [researchEnabled, setResearchEnabled] = useState(false);
  const [researchFrequency, setResearchFrequency] = useState(1);
  const [pillarFrequency, setPillarFrequency] = useState(2);
  const [autoApproveProposals, setAutoApproveProposals] = useState(false);

  const { data: settings, isLoading } = useQuery<PipelineSettings>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettings>("/api/admin/pipeline-settings"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const { data: intelligence } = useQuery<ContentIntelligence>({
    queryKey: ["content-intelligence"],
    queryFn: () => apiRequest<ContentIntelligence>("/api/admin/pipeline/content-intelligence"),
    refetchInterval: 60000,
  });

  const { data: tuningLog = [] } = useQuery<TuningLogEntry[]>({
    queryKey: ["content-tuning-log"],
    queryFn: () => apiRequest<TuningLogEntry[]>("/api/admin/content-tuning-log?limit=20"),
  });

  useEffect(() => {
    if (settings) {
      setArticlesPerWeek(settings.articlesPerWeek);
      setPublishDays(settings.publishDays ? JSON.parse(settings.publishDays) : []);
      setDaysBeforePublish(settings.daysBeforePublish);
      setGenerationHour(settings.generationHour);
      setDefaultTone(settings.defaultTone);
      setDefaultAudience(settings.defaultAudience);
      setDefaultLength(settings.defaultLength);
      setBrandMentionLevel(settings.brandMentionLevel);
      setImagePreference(settings.imagePreference);
      setImageStyleDirective(settings.imageStyleDirective || "");
      setCategoryDistribution(settings.categoryDistribution ? JSON.parse(settings.categoryDistribution) : {});
      setReviewerEmail(settings.reviewerEmail || "");
      setReviewerName(settings.reviewerName || "");
      setMaxRevisionRounds(settings.maxRevisionRounds);
      setStyleGuide(settings.styleGuide || "");
      setFocusKeywords(settings.focusKeywords || "");
      setFocusTopics(settings.focusTopics || "");
      setResearchEnabled(settings.researchEnabled ?? false);
      setResearchFrequency(settings.researchFrequency ?? 1);
      setPillarFrequency(settings.pillarFrequency ?? 2);
      setAutoApproveProposals(settings.autoApproveProposals ?? false);
    }
  }, [settings]);

  const { data: autopilotStatus, isLoading: autopilotLoading } = useQuery<AutopilotStatus>({
    queryKey: ["autopilot-status"],
    queryFn: () => apiRequest<AutopilotStatus>("/api/admin/pipeline/autopilot-status"),
    refetchInterval: 30000,
  });

  const toggleAutopilotMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/autopilot/toggle", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({ title: "Autopilot oppdatert" });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/autopilot/run-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      toast({ title: "Autopilot kjørt", description: "Sjekk plan-elementer for resultater." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil", description: err.message, variant: "destructive" });
    },
  });

  const runResearchMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/research/discover", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      toast({ title: "Research fullført", description: "Nye nøkkelord-muligheter er oppdaget." });
    },
    onError: (err: Error) => {
      toast({ title: "Research feilet", description: err.message, variant: "destructive" });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (data: any) =>
      apiRequest("/api/admin/pipeline-settings", {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({ title: "Innstillinger lagret", description: "Endringene er oppdatert." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved lagring", description: err.message, variant: "destructive" });
    },
  });

  const batchFixMutation = useMutation({
    mutationFn: (data: { type: string; articleIds: string[] }) =>
      apiRequest("/api/admin/pipeline/batch-fix", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: (result: any) => {
      queryClient.invalidateQueries({ queryKey: ["content-intelligence"] });
      setFixingType(null);
      toast({
        title: "Fiks fullført",
        description: `${result.succeeded} av ${result.total} artikler ble fikset${result.failed > 0 ? ` (${result.failed} feilet)` : ""}`,
      });
    },
    onError: (err: Error) => {
      setFixingType(null);
      toast({ title: "Feil", description: err.message, variant: "destructive" });
    },
  });

  const handleBatchFix = (type: string, articleIds: string[]) => {
    setFixingType(type);
    batchFixMutation.mutate({ type, articleIds });
  };

  const handleSave = () => {
    saveMutation.mutate({
      articlesPerWeek,
      publishDays: JSON.stringify(publishDays),
      daysBeforePublish,
      generationHour,
      defaultTone,
      defaultAudience,
      defaultLength,
      brandMentionLevel,
      imagePreference,
      imageStyleDirective: imageStyleDirective || null,
      categoryDistribution: JSON.stringify(categoryDistribution),
      reviewerEmail: reviewerEmail || null,
      reviewerName: reviewerName || null,
      maxRevisionRounds,
      styleGuide: styleGuide || null,
      focusKeywords: focusKeywords || null,
      focusTopics: focusTopics || null,
      researchEnabled,
      researchFrequency,
      pillarFrequency,
      autoApproveProposals,
    });
  };

  const applyPreset = (presetKey: string) => {
    const preset = PRESETS[presetKey];
    if (!preset) return;
    const v = preset.values;
    setArticlesPerWeek(v.articlesPerWeek);
    setDefaultTone(v.defaultTone);
    setDefaultLength(v.defaultLength);
    setBrandMentionLevel(v.brandMentionLevel);
    setResearchEnabled(v.researchEnabled);
    setResearchFrequency(v.researchFrequency);
    setPillarFrequency(v.pillarFrequency);
    setDaysBeforePublish(v.daysBeforePublish);
    toast({ title: `Preset «${preset.label}» brukt`, description: "Husk å lagre innstillingene." });
  };

  const toggleDay = (day: string) => {
    setPublishDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const categoryTotal = useMemo(
    () => Object.values(categoryDistribution).reduce((sum, v) => sum + v, 0),
    [categoryDistribution]
  );

  const updateCategoryPct = (slug: string, value: number) => {
    setCategoryDistribution((prev) => ({ ...prev, [slug]: Math.max(0, Math.min(100, value)) }));
  };

  const sections = [
    { id: "overview", label: "Oversikt" },
    { id: "templates", label: "Artikkelmaler" },
    { id: "schedule", label: "Publiseringsplan" },
    { id: "content", label: "Innholdsinnstillinger" },
    { id: "categories", label: "Kategorifordeling" },
    { id: "review", label: "Gjennomgang" },
    { id: "styleguide", label: "Stilguide" },
    { id: "focus", label: "Fokusområder" },
    { id: "research", label: "Research & Strategi" },
    { id: "autotuning", label: "Auto-tuning" },
  ];

  if (isLoading) {
    return (
      <div className="bg-white border border-stone-200 p-6" data-testid="panel-content-settings-loading">
        <div className="animate-pulse space-y-4">
          <div className="h-7 w-48 bg-stone-200 rounded" />
          <div className="h-4 w-72 bg-stone-100 rounded" />
          <div className="h-64 bg-stone-50 rounded" />
        </div>
      </div>
    );
  }

  const autopilotActive = autopilotStatus?.active ?? false;
  const criticalMissing = (autopilotStatus?.missingRequirements ?? []).filter(r => !r.includes("valgfritt"));
  const isReady = autopilotActive && criticalMissing.length === 0;

  const currentPhase = intelligence?.phase || settings?.contentPhase || "mofu";
  const phaseInfo = PHASE_INFO[currentPhase] || PHASE_INFO.mofu;

  const sevColors: Record<string, string> = {
    critical: "bg-red-100 text-red-800 border-red-200",
    high: "bg-orange-100 text-orange-800 border-orange-200",
    medium: "bg-amber-100 text-amber-800 border-amber-200",
    low: "bg-stone-100 text-stone-600 border-stone-200",
  };

  return (
    <div data-testid="panel-content-settings">
      {!autopilotLoading && autopilotStatus && (
        <div
          className={`border p-4 mb-6 ${
            isReady
              ? "bg-emerald-50 border-emerald-200"
              : autopilotActive
              ? "bg-amber-50 border-amber-200"
              : "bg-stone-50 border-stone-200"
          }`}
          data-testid="panel-autopilot-status"
        >
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-3 h-3 rounded-full ${
                  isReady ? "bg-emerald-500 animate-pulse" : autopilotActive ? "bg-amber-500" : "bg-stone-400"
                }`}
              />
              <div>
                <p className={`font-medium text-sm ${isReady ? "text-emerald-800" : autopilotActive ? "text-amber-800" : "text-stone-700"}`}>
                  {isReady
                    ? `Automatisk produksjon er aktiv`
                    : autopilotActive
                    ? "Automatikken er på, men ikke klar"
                    : "Automatisk produksjon er deaktivert"}
                </p>
                <p className="text-xs text-stone-500 mt-0.5" data-testid="text-autopilot-track-info">
                  {isReady && (
                    <>
                      Kjerneord: {autopilotStatus.pillarArticlesThisWeek ?? autopilotStatus.articlesThisWeek}/{autopilotStatus.pillarTargetPerWeek ?? autopilotStatus.targetPerWeek}/uke
                      {autopilotStatus.researchEnabled
                        ? <> · Research: {autopilotStatus.researchArticlesThisWeek ?? 0}/{autopilotStatus.researchTargetPerWeek ?? 0}/uke</>
                        : <> · Research deaktivert</>
                      }
                      {autopilotStatus.nextPublishDate && (
                        <> · Neste: {new Date(autopilotStatus.nextPublishDate).toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" })}</>
                      )}
                      {autopilotStatus.hasImageKey && <> · Bilder aktivert</>}
                    </>
                  )}
                  {autopilotActive && criticalMissing.length > 0 && (
                    <>Mangler: {criticalMissing.join(", ")}</>
                  )}
                  {!autopilotActive && "Konfigurer innstillingene nedenfor og aktiver automatikken"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {autopilotActive && (
                <button
                  onClick={() => runNowMutation.mutate()}
                  disabled={runNowMutation.isPending || criticalMissing.length > 0}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-stone-200 rounded-lg hover:bg-stone-50 disabled:opacity-50 transition-colors"
                  data-testid="button-run-now"
                >
                  {runNowMutation.isPending ? "Kjører..." : "Kjør nå"}
                </button>
              )}
              <button
                onClick={() => toggleAutopilotMutation.mutate()}
                disabled={toggleAutopilotMutation.isPending}
                className={`px-4 py-1.5 text-xs font-medium rounded-lg transition-colors disabled:opacity-50 ${
                  autopilotActive
                    ? "bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
                    : "bg-emerald-600 text-white hover:bg-emerald-700"
                }`}
                data-testid="button-toggle-autopilot"
              >
                {toggleAutopilotMutation.isPending
                  ? "..."
                  : autopilotActive
                  ? "Stopp automatikken"
                  : "Start automatikken"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 p-3 mb-6 bg-stone-50 border border-stone-200 text-sm" data-testid="panel-settings-crosslinks">
        <span className="text-stone-500">Relatert:</span>
        <button
          onClick={() => onNavigate?.("content-plans")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-plans"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          Planer & Søkeord
        </button>
        <button
          onClick={() => onNavigate?.("pipeline")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-pipeline"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.287 1.288L3 12l5.8 1.9a2 2 0 0 1 1.288 1.287L12 21l1.9-5.8a2 2 0 0 1 1.287-1.288L21 12l-5.8-1.9a2 2 0 0 1-1.288-1.287Z"/></svg>
          Innholdsproduksjon
        </button>
        <button
          onClick={() => onNavigate?.("content-analytics")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-analytics"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>
          Innholdsanalyse
        </button>
      </div>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">Innholdsproduksjon – Innstillinger</h2>
          <p className="text-sm text-stone-500 mt-1">Konfigurer pipeline for automatisert innholdsproduksjon</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50 transition-colors"
          data-testid="button-save-settings"
        >
          {saveMutation.isPending ? "Lagrer..." : "Lagre innstillinger"}
        </button>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => setActiveSection(s.id)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              activeSection === s.id
                ? "bg-[#D4AF37] text-[#1C1C1C]"
                : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid={`button-section-${s.id}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-stone-200 p-6">
        {activeSection === "overview" && (
          <div data-testid="section-overview" className="space-y-6">
            {onOpenWizard && (
              <div className="border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-4" data-testid="wizard-strategy-cta">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-stone-900">Produksjonsveiviser</h4>
                    <p className="text-xs text-stone-500 mt-0.5">Konfigurer alle innstillinger med AI-anbefalinger basert på dine data</p>
                  </div>
                  <button
                    onClick={onOpenWizard}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-white text-xs font-semibold hover:bg-[#C4A030] transition-colors"
                    data-testid="button-strategy-wizard"
                  >
                    Åpne veiviser
                  </button>
                </div>
              </div>
            )}
            <div className={`border p-5 ${phaseInfo.bgColor} ${phaseInfo.borderColor}`} data-testid="panel-phase-indicator">
              <div className="flex items-start gap-4">
                <span className="text-3xl">{phaseInfo.icon}</span>
                <div className="flex-1">
                  <h3 className={`text-lg font-serif font-semibold ${phaseInfo.color}`} data-testid="text-current-phase">{phaseInfo.name}</h3>
                  <p className={`text-sm mt-1 ${phaseInfo.color} opacity-80`}>{phaseInfo.description}</p>
                  <div className="flex items-center gap-6 mt-3 text-sm">
                    <span className={phaseInfo.color}>
                      <strong>{intelligence?.publishedCount ?? 0}</strong> publiserte artikler
                    </span>
                    <span className={phaseInfo.color}>
                      <strong>{intelligence?.weeksActive ?? 0}</strong> uker aktiv
                    </span>
                    <span className={phaseInfo.color}>
                      <strong>{intelligence?.totalArticles ?? 0}</strong> totalt
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                {["mofu", "tofu", "data_driven"].map((p, i) => {
                  const isActive = currentPhase === p || (currentPhase === "cold_start" && p === "mofu") || (currentPhase === "learning" && p === "tofu") || (currentPhase === "optimizing" && p === "data_driven");
                  const isPast = (p === "mofu" && (["tofu", "data_driven", "learning", "optimizing"].includes(currentPhase))) ||
                    (p === "tofu" && (["data_driven", "optimizing"].includes(currentPhase)));
                  return (
                    <div key={p} className="flex-1 flex items-center gap-2">
                      <div className={`w-full h-2 ${isActive ? "bg-[#D4AF37]" : isPast ? "bg-[#D4AF37]/40" : "bg-stone-200"}`} />
                      <span className={`text-xs whitespace-nowrap ${isActive ? "font-semibold text-stone-800" : "text-stone-400"}`}>
                        {i + 1}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div data-testid="panel-presets">
              <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">Hurtig-presets</h3>
              <div className="grid md:grid-cols-3 gap-4">
                {Object.entries(PRESETS).map(([key, preset]) => (
                  <button
                    key={key}
                    onClick={() => applyPreset(key)}
                    className="text-left p-4 border border-stone-200 hover:border-[#D4AF37] hover:bg-amber-50/30 transition-all group"
                    data-testid={`button-preset-${key}`}
                  >
                    <h4 className="text-sm font-semibold text-stone-800 group-hover:text-[#D4AF37] transition-colors">{preset.label}</h4>
                    <p className="text-xs text-stone-500 mt-1">{preset.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <span className="text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600">{preset.values.articlesPerWeek}/uke</span>
                      <span className="text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600">{preset.values.defaultTone}</span>
                      <span className="text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600">{preset.values.brandMentionLevel}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {intelligence && intelligence.weaknesses.length > 0 && (
              <div data-testid="panel-ai-insights">
                <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">AI-innsikt</h3>
                <div className="space-y-3">
                  {intelligence.weaknesses.map((w, i) => (
                    <div key={i} className={`p-4 border ${sevColors[w.severity]}`} data-testid={`insight-weakness-${i}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-bold uppercase tracking-wide">
                              {w.severity === "critical" ? "Kritisk" : w.severity === "high" ? "Viktig" : w.severity === "medium" ? "Moderat" : "Lav"}
                            </span>
                            <span className="text-xs opacity-60">· {w.affectedArticles} artikler</span>
                          </div>
                          <p className="text-sm font-medium">{w.description}</p>
                          <p className="text-xs mt-1 opacity-75">{w.suggestion}</p>
                        </div>
                        <button
                          onClick={() => handleBatchFix(w.type, w.affectedArticleIds || [])}
                          disabled={fixingType !== null}
                          className="shrink-0 px-3 py-1.5 text-xs font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-50"
                          data-testid={`button-fix-${w.type}`}
                        >
                          {fixingType === w.type ? `Fikser ${w.affectedArticles} artikler...` : "Fiks nå"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {intelligence && intelligence.topicInsights.length > 0 && (
              <div data-testid="panel-topic-insights">
                <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">Ytelse per kategori</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 text-left">
                        <th className="pb-2 font-medium text-stone-500">Kategori</th>
                        <th className="pb-2 font-medium text-stone-500 text-center">Artikler</th>
                        <th className="pb-2 font-medium text-stone-500 text-center">SEO</th>
                        <th className="pb-2 font-medium text-stone-500 text-center">LLM</th>
                        <th className="pb-2 font-medium text-stone-500 text-center">Visninger</th>
                        <th className="pb-2 font-medium text-stone-500 text-center">Konv. %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {intelligence.topicInsights.map((t, i) => (
                        <tr key={i} className="border-b border-stone-50" data-testid={`row-topic-${i}`}>
                          <td className="py-2.5 font-medium text-stone-800">{t.category}</td>
                          <td className="py-2.5 text-center text-stone-600">{t.articleCount}</td>
                          <td className="py-2.5 text-center">
                            <span className={`text-xs font-medium px-2 py-0.5 ${t.avgSeoScore >= 70 ? "bg-emerald-100 text-emerald-700" : t.avgSeoScore >= 50 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                              {t.avgSeoScore}
                            </span>
                          </td>
                          <td className="py-2.5 text-center">
                            <span className={`text-xs font-medium px-2 py-0.5 ${t.avgLlmScore >= 70 ? "bg-emerald-100 text-emerald-700" : t.avgLlmScore >= 50 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                              {t.avgLlmScore}
                            </span>
                          </td>
                          <td className="py-2.5 text-center text-stone-600">{t.totalViews.toLocaleString("nb-NO")}</td>
                          <td className="py-2.5 text-center font-medium text-stone-800">{t.avgConversion}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {intelligence && intelligence.structureInsights.length > 0 && (
              <div data-testid="panel-structure-insights">
                <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">Strukturanalyse</h3>
                <div className="grid md:grid-cols-2 gap-3">
                  {intelligence.structureInsights.map((s, i) => (
                    <div key={i} className="p-4 border border-stone-200 bg-stone-50" data-testid={`structure-insight-${i}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-medium text-stone-800">{s.pattern}</span>
                        <span className="text-xs font-semibold text-[#D4AF37]">{s.avgConversionRate}% konv.</span>
                      </div>
                      <p className="text-xs text-stone-500">{s.articleCount} artikler</p>
                      <p className="text-xs text-stone-600 mt-2">{s.recommendation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeSection === "templates" && (
          <div data-testid="section-templates" className="space-y-6">
            <div>
              <h3 className="text-lg font-serif text-[#1C1C1C] mb-1">Intent-baserte artikkelmaler</h3>
              <p className="text-sm text-stone-500 mb-4">
                Systemet velger automatisk mal basert på søkeintensjon og gjeldende fase. Malene sikrer konsistent kvalitet og optimal CTA-plassering.
              </p>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {ARTICLE_TEMPLATES.map((tpl) => (
                <div key={tpl.id} className={`border p-5 ${tpl.color}`} data-testid={`template-card-${tpl.id}`}>
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <h4 className="text-sm font-semibold text-stone-800">{tpl.name}</h4>
                      <span className={`text-xs font-medium ${tpl.iconColor}`}>{tpl.intent} intent</span>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-medium text-stone-600">{tpl.wordRange}</p>
                      <p className="text-xs text-stone-500">{tpl.h2Count}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 mb-3">
                    {tpl.elements.map((el, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-stone-600">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={tpl.iconColor}><polyline points="20 6 9 17 4 12"/></svg>
                        {el}
                      </div>
                    ))}
                  </div>
                  <div className="border-t border-stone-200/50 pt-2">
                    <p className="text-xs text-stone-500">CTA-stil: <strong>{tpl.ctaStyle}</strong></p>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 border border-stone-200 bg-stone-50">
              <h4 className="text-sm font-medium text-stone-700 mb-2">Malfordeling per fase</h4>
              <div className="grid md:grid-cols-3 gap-4 text-xs">
                <div>
                  <p className="font-semibold text-amber-700 mb-1">MOFU (Fase 1)</p>
                  <p className="text-stone-600">Sammenligning: 40% · Problem→Løsning: 40%</p>
                  <p className="text-stone-600">Dybdeguide: 10% · E-E-A-T: 10%</p>
                </div>
                <div>
                  <p className="font-semibold text-stone-700 mb-1">TOFU (Fase 2)</p>
                  <p className="text-stone-600">Dybdeguide: 40% · E-E-A-T: 25%</p>
                  <p className="text-stone-600">Problem→Løsning: 20% · Sammenligning: 15%</p>
                </div>
                <div>
                  <p className="font-semibold text-emerald-700 mb-1">Datadrevet (Fase 3)</p>
                  <p className="text-stone-600">Jevnt fordelt: 25% per mal</p>
                  <p className="text-stone-600">Justeres automatisk av auto-tuning</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeSection === "schedule" && (
          <div data-testid="section-schedule">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Publiseringsplan</h3>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Artikler per uke</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={articlesPerWeek}
                  onChange={(e) => setArticlesPerWeek(Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-articles-per-week"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Dager før publisering for generering</label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={daysBeforePublish}
                  onChange={(e) => setDaysBeforePublish(Math.max(1, Math.min(7, parseInt(e.target.value) || 3)))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-days-before-publish"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Generer artikler klokken</label>
                <select
                  value={generationHour}
                  onChange={(e) => setGenerationHour(parseInt(e.target.value))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-generation-hour"
                >
                  {[5, 6, 7, 8, 9].map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-t border-stone-100 pt-6 mt-6">
              <label className="text-sm font-medium text-stone-700 block mb-3">Publiseringsdager</label>
              <div className="flex flex-wrap gap-3">
                {DAYS_OF_WEEK.map((day) => (
                  <label
                    key={day.key}
                    className="flex items-center gap-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={publishDays.includes(day.key)}
                      onChange={() => toggleDay(day.key)}
                      className="rounded border-stone-300 text-[#D4AF37] focus:ring-[#D4AF37]"
                      data-testid={`checkbox-day-${day.key}`}
                    />
                    <span className="text-sm text-stone-700">{day.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="border-t border-stone-100 pt-6 mt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-stone-700">Auto-godkjenn nye planforslag</p>
                  <p className="text-xs text-stone-500 mt-0.5">Nye plan-elementer opprettes direkte som godkjent og går rett til generering</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoApproveProposals}
                  onClick={() => setAutoApproveProposals(!autoApproveProposals)}
                  data-testid="toggle-auto-approve-proposals"
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:ring-offset-2 ${autoApproveProposals ? "bg-amber-500" : "bg-stone-300"}`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${autoApproveProposals ? "translate-x-6" : "translate-x-1"}`}
                  />
                </button>
              </div>
              {autoApproveProposals && (
                <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3 flex gap-2" data-testid="warning-auto-approve">
                  <span className="text-amber-500 text-sm">⚠</span>
                  <p className="text-xs text-amber-800">
                    <strong>Advarsel:</strong> Når denne toggle er på, publiseres AI-generert innhold uten manuell gjennomgang. Pass på at fokus-nøkkelord og innholdsinnstillinger er korrekt konfigurert.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeSection === "content" && (
          <div data-testid="section-content">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Innholdsinnstillinger</h3>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard tone</label>
                <input
                  type="text"
                  value={defaultTone}
                  onChange={(e) => setDefaultTone(e.target.value)}
                  placeholder="informativ"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-default-tone"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard målgruppe</label>
                <input
                  type="text"
                  value={defaultAudience}
                  onChange={(e) => setDefaultAudience(e.target.value)}
                  placeholder="Norske kvinner 25-55 år"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-default-audience"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard lengde</label>
                <select
                  value={defaultLength}
                  onChange={(e) => setDefaultLength(e.target.value)}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-default-length"
                >
                  <option value="short">Kort</option>
                  <option value="medium">Medium</option>
                  <option value="long">Lang</option>
                </select>
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Merkevarenivå</label>
                <select
                  value={brandMentionLevel}
                  onChange={(e) => setBrandMentionLevel(e.target.value)}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-brand-mention-level"
                >
                  <option value="ingen">Ingen</option>
                  <option value="subtil">Subtil</option>
                  <option value="moderat">Moderat</option>
                  <option value="fremtredende">Fremtredende</option>
                </select>
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Bildepreferanse</label>
                <select
                  value={imagePreference}
                  onChange={(e) => setImagePreference(e.target.value)}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="select-image-preference"
                >
                  <option value="stock">Stockbilder</option>
                  <option value="ai">AI-genererte</option>
                  <option value="none">Ingen</option>
                </select>
              </div>
            </div>

            <div className="mt-6">
              <label className="text-sm font-medium text-stone-700 block mb-1.5">Bildestil-direktiv</label>
              <p className="text-xs text-stone-500 mb-2">Dette direktivet legges til alle AI-bildeprompts. Bruk det til å styre utseende, stil og estetikk for genererte bilder.</p>
              <textarea
                value={imageStyleDirective}
                onChange={(e) => setImageStyleDirective(e.target.value)}
                rows={4}
                placeholder="F.eks: Nordisk utseende med lyst hår, lys hud. Skandinavisk estetikk."
                className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full resize-y"
                data-testid="textarea-image-style-directive"
              />
            </div>
          </div>
        )}

        {activeSection === "categories" && (
          <div data-testid="section-categories">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">Kategorifordeling</h3>
            <p className="text-sm text-stone-500 mb-4">Angi hvor stor andel av artiklene som skal fordeles til hver kategori.</p>

            {categories.length === 0 ? (
              <p className="text-sm text-stone-500 italic">Ingen kategorier funnet. Opprett kategorier først.</p>
            ) : (
              <div className="space-y-4">
                {categories.map((cat) => (
                  <div key={cat.id} className="flex items-center gap-4">
                    <span className="text-sm text-stone-700 w-40 truncate">{cat.name}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={categoryDistribution[cat.slug] || 0}
                      onChange={(e) => updateCategoryPct(cat.slug, parseInt(e.target.value))}
                      className="flex-1 accent-[#D4AF37]"
                      data-testid={`slider-category-${cat.slug}`}
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={categoryDistribution[cat.slug] || 0}
                      onChange={(e) => updateCategoryPct(cat.slug, parseInt(e.target.value) || 0)}
                      className="border border-stone-200 rounded-lg px-2 py-1 text-sm w-16 text-center"
                      data-testid={`input-category-${cat.slug}`}
                    />
                    <span className="text-sm text-stone-500">%</span>
                  </div>
                ))}

                <div className="border-t border-stone-100 pt-4 mt-4 flex items-center justify-between">
                  <span className="text-sm font-medium text-stone-700">Totalt</span>
                  <span
                    className={`text-sm font-bold ${categoryTotal === 100 ? "text-green-600" : "text-red-500"}`}
                    data-testid="text-category-total"
                  >
                    {categoryTotal}%
                  </span>
                </div>
                {categoryTotal !== 100 && categoryTotal > 0 && (
                  <p className="text-xs text-red-500" data-testid="text-category-warning">
                    Summen bør være 100%. Nåværende sum er {categoryTotal}%.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeSection === "review" && (
          <div data-testid="section-review">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Gjennomgangsinnstillinger</h3>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Anmelders e-post</label>
                <input
                  type="email"
                  value={reviewerEmail}
                  onChange={(e) => setReviewerEmail(e.target.value)}
                  placeholder="redaktor@eksempel.no"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-reviewer-email"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Anmelders navn</label>
                <input
                  type="text"
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder="Navn Navnesen"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-reviewer-name"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Maks revisjonsrunder</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxRevisionRounds}
                  onChange={(e) => setMaxRevisionRounds(Math.max(1, Math.min(10, parseInt(e.target.value) || 3)))}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-max-revision-rounds"
                />
              </div>
            </div>
          </div>
        )}

        {activeSection === "styleguide" && (
          <div data-testid="section-styleguide">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Redaksjonell stilguide</h3>

            <textarea
              value={styleGuide}
              onChange={(e) => setStyleGuide(e.target.value)}
              rows={10}
              placeholder="Skriv din redaksjonelle stilguide her. Inkluder: Tone of voice, ordvalg, merkevareregler, EFSA-kompatible helsepåstander, strukturkrav..."
              className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full resize-y"
              data-testid="textarea-style-guide"
            />
            <p className="text-xs text-stone-500 mt-2">
              Denne guiden inkluderes i alle AI-genererte artikler som kontekst
            </p>
          </div>
        )}

        {activeSection === "focus" && (
          <div data-testid="section-focus">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">Fokusområder</h3>
            <p className="text-sm text-stone-500 mb-4">
              Definer kjerneord her. For detaljert søkeordadministrasjon, bruk{" "}
              <button
                onClick={() => onNavigate?.("content-plans")}
                className="text-[#D4AF37] hover:underline font-medium"
                data-testid="link-focus-to-plans"
              >
                Planer & Søkeord
              </button>.
            </p>

            <div className="space-y-6">
              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Kjerneord (Pillar) — kommaseparert</label>
                <p className="text-xs text-stone-500 mb-2">Disse er dine viktigste søkeord som systemet kontinuerlig produserer innhold for</p>
                <input
                  type="text"
                  value={focusKeywords}
                  onChange={(e) => setFocusKeywords(e.target.value)}
                  placeholder="betakaroten, hudpleie, solbeskyttelse, kosttilskudd"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-focus-keywords"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-stone-700 block mb-1.5">Fokus-temaer (kommaseparert)</label>
                <input
                  type="text"
                  value={focusTopics}
                  onChange={(e) => setFocusTopics(e.target.value)}
                  placeholder="naturlig brunfarge, hudpleierutiner, sunn livsstil"
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                  data-testid="input-focus-topics"
                />
              </div>
            </div>
          </div>
        )}

        {activeSection === "research" && (
          <div data-testid="section-research">
            <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">Research & Nøkkelord-strategi</h3>
            <p className="text-sm text-stone-500 mb-6">
              Systemet har to spor for innholdsproduksjon: <strong>Kjerneord (Pillar)</strong> produserer artikler for dine viktigste søkeord, mens <strong>Research</strong> automatisk oppdager nye muligheter med høyt potensial og lav konkurranse.
              {" "}Se oppdagede søkeord i{" "}
              <button
                onClick={() => onNavigate?.("content-plans")}
                className="text-[#D4AF37] hover:underline font-medium"
                data-testid="link-research-to-plans"
              >
                Planer & Søkeord
              </button>.
            </p>

            <div className="space-y-6">
              <div className="flex items-center justify-between p-4 bg-stone-50 rounded-lg border border-stone-200">
                <div>
                  <label className="text-sm font-medium text-stone-700 block">Aktiver automatisk nøkkelord-research</label>
                  <p className="text-xs text-stone-500 mt-0.5">Systemet vil automatisk oppdage nye søkeord-muligheter og lage artikler basert på dem</p>
                </div>
                <button
                  onClick={() => setResearchEnabled(!researchEnabled)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    researchEnabled ? "bg-emerald-500" : "bg-stone-300"
                  }`}
                  data-testid="toggle-research-enabled"
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      researchEnabled ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="grid md:grid-cols-2 gap-6">
                <div>
                  <label className="text-sm font-medium text-stone-700 block mb-1.5">Kjerneord-artikler per uke</label>
                  <p className="text-xs text-stone-500 mb-2">Antall artikler basert på dine kjerneord (pillar-søkeord)</p>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={pillarFrequency}
                    onChange={(e) => setPillarFrequency(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
                    className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full"
                    data-testid="input-pillar-frequency"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-stone-700 block mb-1.5">Research-artikler per uke</label>
                  <p className="text-xs text-stone-500 mb-2">Antall artikler basert på automatisk oppdagede søkeord</p>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={researchFrequency}
                    onChange={(e) => setResearchFrequency(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
                    disabled={!researchEnabled}
                    className="border border-stone-200 rounded-lg px-3 py-2 text-sm w-full disabled:opacity-50 disabled:bg-stone-50"
                    data-testid="input-research-frequency"
                  />
                </div>
              </div>

              <div className="border-t border-stone-100 pt-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-medium text-stone-700">Manuell research</h4>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {settings?.lastResearchRunAt
                        ? `Siste research: ${new Date(settings.lastResearchRunAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
                        : "Ingen research kjørt ennå"}
                      {autopilotStatus?.discoveredKeywordsCount != null && (
                        <> · {autopilotStatus.discoveredKeywordsCount} oppdagede nøkkelord</>
                      )}
                    </p>
                  </div>
                  <button
                    onClick={() => runResearchMutation.mutate()}
                    disabled={runResearchMutation.isPending || !focusKeywords}
                    className="px-4 py-2 text-sm font-medium bg-[#1C1C1C] text-white rounded-lg hover:bg-stone-800 disabled:opacity-50 transition-colors"
                    data-testid="button-run-research"
                  >
                    {runResearchMutation.isPending ? "Søker..." : "Kjør research nå"}
                  </button>
                </div>
                {!focusKeywords && (
                  <p className="text-xs text-amber-600 mt-2">Legg inn kjerneord under «Fokusområder» for å kunne kjøre research</p>
                )}
              </div>
            </div>
          </div>
        )}

        {activeSection === "autotuning" && (
          <div data-testid="section-autotuning" className="space-y-6">
            <div>
              <h3 className="text-lg font-serif text-[#1C1C1C] mb-1">Auto-tuning</h3>
              <p className="text-sm text-stone-500 mb-4">
                Ukentlig automatisk justering av innholdsstrategi basert på ytelsesdata. Aktiveres i Fase 3 (datadrevet) eller manuelt.
              </p>
            </div>

            <div className="p-4 border border-stone-200 bg-stone-50">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-stone-800">Auto-tuning status</p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {currentPhase === "data_driven" || currentPhase === "optimizing"
                      ? "Aktiv — systemet justerer automatisk basert på data"
                      : `Tilgjengelig i Fase 3. Nåværende fase: ${phaseInfo.name}`}
                  </p>
                </div>
                <div className={`px-3 py-1 text-xs font-medium ${
                  currentPhase === "data_driven" || currentPhase === "optimizing"
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-stone-200 text-stone-600"
                }`} data-testid="badge-autotuning-status">
                  {currentPhase === "data_driven" || currentPhase === "optimizing" ? "Aktiv" : "Venter"}
                </div>
              </div>
            </div>

            <div data-testid="panel-tuning-history">
              <h4 className="text-sm font-medium text-stone-700 mb-3">Justeringshistorikk</h4>
              {tuningLog.length === 0 ? (
                <div className="text-center py-8 text-stone-400">
                  <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="mx-auto mb-2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                  <p className="text-sm">Ingen justeringer ennå</p>
                  <p className="text-xs mt-1">Auto-tuning-loggen vises her når systemet gjør justeringer</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {tuningLog.map((entry) => (
                    <div key={entry.id} className="p-4 border border-stone-200 bg-white" data-testid={`tuning-log-${entry.id}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">{entry.adjustmentType}</span>
                            <span className="text-xs text-stone-400">·</span>
                            <span className="text-xs text-stone-500">{entry.field}</span>
                            {entry.confidence != null && (
                              <>
                                <span className="text-xs text-stone-400">·</span>
                                <span className={`text-xs font-medium ${entry.confidence >= 0.7 ? "text-emerald-600" : entry.confidence >= 0.4 ? "text-amber-600" : "text-stone-500"}`}>
                                  {Math.round(entry.confidence * 100)}% konfidens
                                </span>
                              </>
                            )}
                          </div>
                          {entry.reason && (
                            <p className="text-xs text-stone-600">{entry.reason}</p>
                          )}
                          <div className="flex items-center gap-2 mt-2 text-xs text-stone-500">
                            {entry.oldValue && <span className="line-through">{entry.oldValue}</span>}
                            {entry.oldValue && entry.newValue && <span>→</span>}
                            {entry.newValue && <span className="font-medium text-stone-700">{entry.newValue}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs text-stone-400">
                            {new Date(entry.appliedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                          </p>
                          <p className="text-[10px] text-stone-400 mt-0.5">
                            {entry.dataPoints} datapunkter
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 flex justify-end">
        <button
          onClick={handleSave}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-lg px-6 py-2.5 text-sm font-medium disabled:opacity-50 transition-colors"
          data-testid="button-save-settings-bottom"
        >
          {saveMutation.isPending ? "Lagrer..." : "Lagre alle innstillinger"}
        </button>
      </div>
    </div>
  );
}
