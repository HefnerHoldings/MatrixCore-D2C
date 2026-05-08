export interface KpiData {
  current: number;
  previous: number;
  trend: number;
}

export interface OverviewData {
  kpis: {
    revenue: KpiData;
    conversions: KpiData;
    visitors: KpiData;
    conversionRate: KpiData;
    adSpend: KpiData;
    cpa: KpiData;
    roas: KpiData;
  };
  activeExperiments: number;
  anomalies: { type: string; message: string }[];
  dataFreshness: string | null;
  connectionStatus: {
    connected: boolean;
    platforms: { platform: string; accountName: string | null }[];
    lastSync: string | null;
  };
  days: number;
  experimentId: string | null;
  // Task #361 — sanity-tellere: viser hvor mye admin-trafikken
  // utgjør i perioden så frontend kan rendre "kun reell trafikk"
  // vs "inkl. admin" ved siden av KPI-ene.
  adminTraffic?: {
    excludeAdmin: boolean;
    realVisitors: number;
    adminVisitors: number;
    totalVisitorsInclAdmin: number;
    realConversions: number;
    adminConversions: number;
    totalConversionsInclAdmin: number;
  };
}

export interface LandingPageData {
  page: string;
  visits: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  pageViews?: number;
  spend?: number;
  cpa?: number;
  roas?: number;
  byAdType?: {
    adType: string;
    visits: number;
    conversions: number;
    conversionRate: number;
    spend: number;
    revenue: number;
  }[];
}

export interface LandingPagesResponse {
  landingPages: LandingPageData[];
  experimentId: string | null;
  days: number;
}

export interface ArticlePerformance {
  id: number;
  title: string;
  slug: string;
  pageViews: number;
  uniqueVisitors: number;
  conversions: number;
  revenue: number;
  conversionRate: number;
  seoScore: number;
  publishedAt: string | null;
  publishedDays: number;
  milestone: string;
  contentProfit: number;
}

export interface ArticlesResponse {
  articles: ArticlePerformance[];
  days: number;
}

export interface ExperimentData {
  id: string;
  name: string;
  description: string | null;
  status: string;
  productSlug: string | null;
  platforms: string[] | null;
  landingPages: string[] | null;
  adTypes: string[] | null;
  weeklyBudget: number | null;
  totalBudget: number | null;
  utmCampaign: string | null;
  startDate: string | null;
  endDate: string | null;
  plannedDurationWeeks: number | null;
  goalDescription: string | null;
  goalMetric: string | null;
  goalTarget: number | null;
  createdBy: string | null;
  aiProposalId: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExperimentDetailData extends ExperimentData {
  results: {
    id: string;
    date: string;
    landingPage: string | null;
    adType: string | null;
    platform: string | null;
    visits: number | null;
    conversions: number | null;
    spend: number | null;
    revenue: number | null;
    conversionRate: number | null;
    cpa: number | null;
    roas: number | null;
  }[];
  insights: {
    id: string;
    insightType: string;
    title: string;
    description: string | null;
    confidence: number | null;
    dataPoints: any;
    actionRecommendation: string | null;
    acknowledged: boolean | null;
    createdAt: string;
  }[];
}

export interface UtmLinksData {
  experimentId: string;
  utmCampaign: string;
  links: { landingPage: string; platform: string; adType: string; url: string }[];
}

export interface CrossMatrixData {
  matrix: {
    landingPage: string;
    adTypes: {
      adType: string;
      visits: number;
      conversions: number;
      conversionRate: number;
      spend: number;
      revenue: number;
      cpa: number;
      roas: number;
    }[];
  }[];
  adTypes: string[];
  winner: { landingPage: string; adType: string; conversionRate: number } | null;
  timeSeries: {
    date: string;
    landingPage: string | null;
    adType: string | null;
    platform: string | null;
    visits: number;
    conversions: number;
    spend: number;
    revenue: number;
  }[];
  experimentId: string | null;
  days: number;
  message?: string;
}

export interface AdCreativeData {
  creatives: {
    adType?: string;
    campaignName?: string;
    platform?: string;
    visits?: number;
    conversions: number;
    spend: number;
    revenue?: number;
    clicks?: number;
    impressions?: number;
    cpa: number;
    ctr?: number;
    cpc?: number;
    roas?: number;
    conversionRate?: number;
    platforms?: string[];
  }[];
  experimentId: string | null;
  days: number;
}

export interface TargetSuggestion {
  platform: string;
  spend: number;
  clicks: number;
  impressions: number;
  conversions: number;
  cpa: number;
  ctr: number;
  recommendation: string;
}

export interface ExperimentListItem {
  id: string;
  name: string;
  status: string;
}

export interface ProductEconomicsData {
  id: string;
  productName: string;
  productSlug: string;
  introPrice: number;
  monthlyPrice: number;
  shippingCostIntro: number;
  shippingCostRecurring: number;
  cogsPerUnit: number;
  platformFeePercent: number;
  expectedRetentionMonths: number;
  // Task #1706 — Eksplisitt "Abonner og spar X%"-prosent. NULL = bruk
  // compare-pris-avledning på storefronten (uendret oppførsel).
  subscriptionDiscountPercent: number | null;
  notes: string | null;
}

export interface CpaScalingData {
  scalingCurve: {
    week: string;
    spend: number;
    conversions: number;
    cpa: number;
    marginalCpa: number;
  }[];
  breakEvenCpa: number;
  targetCpa: number;
  days: number;
}

export interface BudgetRecommendationData {
  currentDailyBudget: number;
  currentWeeklyBudget: number;
  currentCpa: number;
  targetCpa: number;
  breakEvenCpa: number;
  roas: number;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  recommendation: { action: string; rationale: string };
  days: number;
}

export interface HypothesisItem {
  type: string;
  title: string;
  description: string;
  confidence: number;
  source: string;
}

export interface InsightItem {
  id: string;
  experimentId: string;
  insightType: string;
  title: string;
  description: string | null;
  confidence: number | null;
  actionRecommendation: string | null;
  acknowledged: boolean | null;
  createdAt: string;
  experimentName: string | null;
}

export interface HypothesesData {
  hypotheses: HypothesisItem[];
  insights: InsightItem[];
  experimentId: string | null;
  days: number;
}

export interface AIProposal {
  id: string;
  proposalType: string;
  title: string;
  rationale: string;
  proposedAction: any;
  supportingEvidence: any;
  priority: string;
  status: string;
  feedback: string | null;
  proposedBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  implementedExperimentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchLogEntry {
  id: string;
  researchDate: string;
  topicsSearched: string[];
  findingsSummary: string;
  newKnowledgeEntries: number;
  sourcesChecked: any;
  createdAt: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface KBEntry {
  id: string;
  category: string;
  title: string;
  content: string;
  source: string;
  sourceUrl: string | null;
  sourceDate: string | null;
  tags: string[];
  confidence: number;
  validUntil: string | null;
  isActive: boolean;
  supersededBy: string | null;
  relatedEntries: number[];
  hypothesisStatus: string | null;
  linkedExperimentId: string | null;
  createdAt: string;
  updatedAt: string;
}
