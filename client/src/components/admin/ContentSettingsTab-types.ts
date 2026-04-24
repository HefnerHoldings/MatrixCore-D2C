export interface AutopilotStatus {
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

export interface PipelineSettings {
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
  useVisualEngineV2: boolean;
  visualEngineV2Variants: number;
  visualEngineV2SimilarityThreshold: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
}

export interface ContentIntelligence {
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

export interface TuningLogEntry {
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

export const DAYS_OF_WEEK = [
  { key: "monday", label: "Mandag" },
  { key: "tuesday", label: "Tirsdag" },
  { key: "wednesday", label: "Onsdag" },
  { key: "thursday", label: "Torsdag" },
  { key: "friday", label: "Fredag" },
  { key: "saturday", label: "Lørdag" },
  { key: "sunday", label: "Søndag" },
];

export const PHASE_INFO: Record<string, { name: string; description: string; color: string; bgColor: string; borderColor: string; icon: string }> = {
  mofu: {
    name: "Fase 1: MOFU",
    description: "Konverteringsfokus — Bygg kommersielle artikler som fanger kjøpsklare søk",
    color: "text-stone-700",
    bgColor: "bg-stone-50",
    borderColor: "border-stone-200",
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
    color: "text-stone-800",
    bgColor: "bg-stone-50",
    borderColor: "border-stone-200",
    icon: "⚡",
  },
  optimizing: {
    name: "Fase 3: Optimalisering",
    description: "Full auto-tuning basert på akkumulerte ytelsesdata",
    color: "text-stone-800",
    bgColor: "bg-stone-50",
    borderColor: "border-stone-200",
    icon: "⚡",
  },
};

export const ARTICLE_TEMPLATES = [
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
    color: "bg-stone-50 border-stone-200",
    iconColor: "text-stone-500",
  },
  {
    id: "problem_solution",
    name: "Problem → Løsning",
    intent: "Transaksjonell",
    wordRange: "1400–1800 ord",
    h2Count: "5–7 H2",
    elements: ["Storytelling-åpning", "Konsekvenser", "Vitenskap", "Steg-for-steg"],
    ctaStyle: "Empatisk",
    color: "bg-stone-50 border-stone-200",
    iconColor: "text-stone-600",
  },
  {
    id: "eeat_trust",
    name: "E-E-A-T tillit",
    intent: "Navigasjonell",
    wordRange: "1600–2000 ord",
    h2Count: "6–7 H2",
    elements: ["8+ kildehenvisninger", "Ekspertsitater", "Forfatterinfo", "Balansert fremstilling"],
    ctaStyle: "Tillitsbasert",
    color: "bg-stone-50 border-stone-200",
    iconColor: "text-[#D4AF37]",
  },
];

export const PRESETS: Record<string, { label: string; description: string; values: Record<string, any> }> = {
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

export const SEV_COLORS: Record<string, string> = {
  critical: "bg-stone-100 text-stone-700 border-stone-200",
  high: "bg-stone-100 text-stone-700 border-stone-200",
  medium: "bg-stone-100 text-stone-700 border-stone-200",
  low: "bg-stone-100 text-stone-600 border-stone-200",
};
