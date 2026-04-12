import type { LucideIcon } from "lucide-react";

export interface Rule {
  field: string;
  operator: string;
  value: string;
}

export interface SegmentRules {
  match: "all" | "any";
  conditions: Rule[];
}

export interface Segment {
  id: string;
  name: string;
  description: string | null;
  rules: SegmentRules;
  estimatedSize: number;
  platforms: string[];
  syncFrequency: string;
  isActive: boolean;
  segmentType: string;
  lookalikePercentage: number;
  includeCustomerValue: boolean;
  lastSyncAt: string | null;
  createdAt: string;
}

export interface SyncRun {
  id: string;
  segmentId: string;
  platform: string;
  status: string;
  audienceName: string | null;
  matchedUsers: number;
  exportedUsers: number;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface AudiencesTabProps {
  prefillSegment?: {
    name?: string;
    description?: string;
    conditions?: Rule[];
    segmentType?: "custom_audience" | "lookalike_seed";
    includeCustomerValue?: boolean;
  };
  onBack?: () => void;
}

export interface PreviewItem {
  phoneMasked: string;
  phoneHash: string;
  orders: number;
}

export interface PreviewData {
  totalMatched: number;
  preview: PreviewItem[];
}

export interface ModelStatus {
  version: number;
  accuracy: number;
  samplesTrained: number;
  trainedAt: string;
}

export interface FeatureImportanceData {
  featureImportance: Record<string, number>;
}

export interface ClusterData {
  id?: number;
  clusterId: number;
  clusterName: string;
  description?: string;
  size: number;
  conversionRate: number;
  avgConversionProbability: number;
  dominantHypothesis: string;
  bestTreatment?: string;
  bestPlatform?: string;
}

export interface HypothesisPerformance {
  hypothesisCategory: string;
  totalHypotheses: number;
  treatmentsDelivered: number;
  returned: number;
  converted: number;
  conversionRate: number;
  confirmed: number;
  bestTreatment?: string;
}

export interface HypothesisMatrixCell {
  conversionRate: number;
  converted: number;
  treated: number;
}

export interface HypothesisMatrixCluster {
  id: number;
  name: string;
}

export interface HypothesisMatrix {
  categories: string[];
  clusters: HypothesisMatrixCluster[];
  cells: Record<string, HypothesisMatrixCell>;
}

export interface TriggerData {
  hypothesisCategory: string;
  funnelStage: string;
  deviceType: string;
  exitPage: string;
  total: number;
  treated: number;
  converted: number;
  conversionRate: number;
  avgScroll: number;
}

export interface TimelineEntry {
  day: string;
  hypothesisCategory: string;
  total: number;
  treated: number;
  converted: number;
  conversionRate: number;
}

export interface ChatStats {
  total_chats: string;
  converted_chats: string;
  checkout_chats: string;
  continued_chats: string;
  closed_chats: string;
  avg_messages: string;
  engaged_chats: string;
}

export interface ClusterDistribution {
  category: string;
  total: number;
  treated: number;
  returned: number;
  converted: number;
  confirmed: number;
}

export interface ClusterDetail {
  cluster: { clusterName?: string };
  distribution: ClusterDistribution[];
}

export interface StatCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  testId: string;
}

export interface MiniStatProps {
  label: string;
  value: string;
}

export interface ConversionBadgeProps {
  rate: number;
}

export interface EmptyStateProps {
  icon: LucideIcon;
  text: string;
  subtext?: string;
}

export const fieldGroups = [
  {
    label: "Ordre",
    fields: [
      { value: "city", label: "By" },
      { value: "utm_source", label: "UTM-kilde" },
      { value: "utm_medium", label: "UTM-medium" },
      { value: "utm_campaign", label: "UTM-kampanje" },
      { value: "order_value", label: "Ordreverdi (kr)" },
      { value: "created_at", label: "Bestillingsdato" },
      { value: "status", label: "Ordrestatus" },
      { value: "fraud_score", label: "Svindelscore" },
    ],
  },
  {
    label: "Abonnement",
    fields: [
      { value: "subscription_status", label: "Abo-status" },
      { value: "subscription_duration_days", label: "Varighet (dager)" },
      { value: "total_renewals", label: "Antall fornyelser" },
      { value: "clv", label: "LTV (kr)" },
    ],
  },
  {
    label: "Kunde",
    fields: [
      { value: "rfm_segment", label: "RFM-segment" },
      { value: "total_orders", label: "Antall ordrer" },
      { value: "total_revenue", label: "Total omsetning" },
      { value: "first_utm_source", label: "Første UTM-kilde" },
    ],
  },
  {
    label: "Atferd",
    fields: [
      { value: "max_scroll_depth", label: "Maks scroll-dybde" },
      { value: "cta_click_count", label: "CTA-klikk" },
      { value: "visit_count", label: "Besøksfrekvens" },
      { value: "funnel_step", label: "Traktsteg" },
    ],
  },
  {
    label: "AI/ML",
    fields: [
      { value: "visitor_cluster", label: "Besøkerklynge" },
      { value: "conversion_probability", label: "Konverteringssannsynlighet" },
    ],
  },
];

export const allFieldOptions = fieldGroups.flatMap(g => g.fields);

export const operatorOptions = [
  { value: "equals", label: "er lik" },
  { value: "not_equals", label: "er ikke lik" },
  { value: "contains", label: "inneholder" },
  { value: "greater_than", label: "større enn" },
  { value: "less_than", label: "mindre enn" },
  { value: "in_last_days", label: "siste X dager" },
  { value: "is_not_null", label: "har verdi" },
  { value: "in_list", label: "er en av" },
];

export const platformOptions = [
  { value: "meta", label: "Meta (Facebook/Instagram)" },
  { value: "google", label: "Google Ads" },
  { value: "tiktok", label: "TikTok" },
  { value: "snapchat", label: "Snapchat" },
];

export const hypothesisCategoryLabels: Record<string, string> = {
  sosial_bevis: "Sosial bevis",
  pris_usikkerhet: "Pris-usikkerhet",
  troverdighet: "Troverdighet",
  resultat_tvil: "Resultat-tvil",
  praktisk_info: "Praktisk info",
  generell: "Generell",
};

export const featureLabels: Record<string, string> = {
  total_pages: "Sider besøkt",
  total_time_s: "Total tid",
  max_scroll_depth: "Maks scroll",
  avg_scroll_depth: "Gj.snitt scroll",
  cta_click_count: "CTA-klikk",
  exit_intent_count: "Exit-intent",
  form_interactions: "Skjema-interaksjoner",
  pages_before_checkout: "Sider før kasse",
  content_depth: "Innholdsdybde",
  device_mobile: "Mobil",
  traffic_source_paid: "Betalt trafikk",
  visit_count: "Antall besøk",
  time_of_day: "Tid på døgnet",
  funnel_depth: "Funneldybde",
};
