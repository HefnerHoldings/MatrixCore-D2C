import { useTranslation } from "react-i18next";
import {
  Search,
  Calendar,
  Settings,
  Layers,
  Zap,
  Rocket,
} from "lucide-react";

export interface WizardRecommendations {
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
  current?: {
    promptNoveltyThreshold: number | null;
    articleNoveltyThreshold: number | null;
    // Task #665 — kvalitets-varsel-tersklene som styrer daglig varsling.
    noveltyRedAlertPct: number | null;
    autoRegenSuccessFloor: number | null;
    noveltyAlertCooldownHours: number | null;
  };
}

export interface WizardState {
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
  // Task #637 — novelty-tersklene speiler `pipeline_settings.{prompt,article}_novelty_threshold`.
  promptNoveltyThreshold: number;
  articleNoveltyThreshold: number;
  // Task #665 — kvalitets-varsel-terskler styrer daglig novelty-quality-jobben.
  noveltyRedAlertPct: number;
  autoRegenSuccessFloor: number;
  noveltyAlertCooldownHours: number;
}

export const DAYS_OF_WEEK = [
  { key: "monday", label: "Man", full: "Mandag" },
  { key: "tuesday", label: "Tir", full: "Tirsdag" },
  { key: "wednesday", label: "Ons", full: "Onsdag" },
  { key: "thursday", label: "Tor", full: "Torsdag" },
  { key: "friday", label: "Fre", full: "Fredag" },
  { key: "saturday", label: t("productionWizardTypes:loer"), full: t("productionWizardTypes:loerdag") },
  { key: "sunday", label: t("productionWizardTypes:soen"), full: t("productionWizardTypes:soendag") },
];

export const DAY_LABELS: Record<string, string> = {
  monday: "Mandag",
  tuesday: "Tirsdag",
  wednesday: "Onsdag",
  thursday: "Torsdag",
  friday: "Fredag",
  saturday: t("productionWizardTypes:loerdag"),
  sunday: t("productionWizardTypes:soendag"),
};

export const STEP_LABELS = [
  "Kjerneord",
  "Publisering",
  "Strategi",
  "Kategorier",
  "Automatikk",
  "Oppsummering",
];

export const STEP_DESCRIPTIONS = [
  t("productionWizardTypes:soekeordOgEmner"),
  "Dager og frekvens",
  "Tone og publikum",
  "Fordeling",
  "Automasjon",
  "Aktiver",
];

export const STEP_ICONS = [Search, Calendar, Settings, Layers, Zap, Rocket];

export const PHASE_LABELS: Record<string, string> = {
  cold_start: "Oppstart",
  mofu: "Konverteringsfokus",
  learning: t("productionWizardTypes:laeringsfase"),
  tofu: "Autoritetsfokus",
  optimizing: "Optimaliseringsfase",
  data_driven: "Datadrevet",
};

export const PHASE_DESCRIPTIONS: Record<string, string> = {
  cold_start: t("productionWizardTypes:byggInnholdsindeksRasktPubliserOfte"),
  learning: t("productionWizardTypes:systemetSamlerDataBrukForsiktig"),
  optimizing: t("productionWizardTypes:nokDataTilAaOptimalisere"),
};

export const TONE_OPTIONS = [
  { value: "informativ", label: "Informativ" },
  { value: "autoritativ", label: "Autoritativ" },
  { value: "selgende", label: "Selgende" },
  { value: "empatisk", label: "Empatisk" },
  { value: "vitenskapelig", label: "Vitenskapelig" },
];

export const LENGTH_OPTIONS = [
  { value: "short", label: "Kort (600–800 ord)" },
  { value: "medium", label: "Medium (1200–1600 ord)" },
  { value: "long", label: "Lang (1800–2500 ord)" },
  { value: "extra-long", label: "Ekstra lang (2500+ ord)" },
];

export const BRAND_LEVELS = [
  { value: "ingen", label: t("productionWizardTypes:ingen") },
  { value: "subtil", label: "Subtil" },
  { value: "moderat", label: "Moderat" },
  { value: "fremtredende", label: "Fremtredende" },
];

export const ARTICLE_TYPES = [
  { key: "guide", label: "Guide / Veiledning", desc: t("productionWizardTypes:dyptgaaendeArtiklerMedTrinnFor") },
  { key: "listicle", label: "Listicle / Topp-liste", desc: "«5 beste…», «7 grunner til…»-format" },
  { key: "pillar", label: "Pillar / Hovedartikkel", desc: "Omfattende autoritetssider som dekker et helt emne" },
  { key: "comparison", label: "Sammenligning", desc: "Produkt- eller metode-sammenligninger" },
  { key: "faq", label: t("productionWizardTypes:fAQSpoersmaalOgSvar"), desc: t("productionWizardTypes:artiklerSomBesvarerVanligeSpoersmaal") },
  { key: "news", label: "Nyheter / Aktuelt", desc: "Korte oppdateringer om trender og forskning" },
];

export function getDifficultyBadge(difficulty: number | null) {
  if (difficulty === null) return null;
  if (difficulty <= 30) return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-100 text-stone-600 border border-stone-200">Lett</span>;
  if (difficulty <= 60) return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/20">Middels</span>;
  return <span className="px-1.5 py-0.5 text-[10px] font-medium bg-stone-200 text-stone-700 border border-stone-300">Vanskelig</span>;
}
