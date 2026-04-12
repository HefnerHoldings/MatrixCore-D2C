export interface OverviewData {
  published: number;
  drafts: number;
  avgSeoScore: number;
  avgReadabilityScore: number;
  avgLlmScore: number;
  totalBlogViews: number;
  trafficBreakdown: { type: string; count: number }[];
  dailyViews: { date: string; views: number }[];
  topArticles: { url: string; views: number }[];
  publishVelocity: { week: string; count: number }[];
}

export interface AiTrafficData {
  dailyAiTraffic: { date: string; views: number }[];
  byPlatform: { platform: string; count: number }[];
  topArticles: { url: string; views: number }[];
  totalAiViews: number;
  totalViews: number;
  aiSharePercent: string;
  aiConversions: number;
  totalConversions: number;
  aiConversionRate: string;
}

export interface ScoredArticle {
  id: string;
  title: string;
  slug: string;
  seoScore: number | null;
  readabilityScore: number | null;
  llmScore: number | null;
  lastScoredAt: string | null;
  publishedAt: string | null;
  views: number | null;
  refreshedAt: string | null;
  refreshCount: number | null;
}

export interface ScoresOverview {
  scored: ScoredArticle[];
  needsScoring: { id: string; title: string; slug: string }[];
}

export interface CategoryPerf {
  categories: {
    id: string;
    name: string;
    slug: string;
    articleCount: number;
    avgSeoScore: number;
    avgLlmScore: number;
  }[];
}

export interface ArticleDetail {
  dailyViews: { date: string; views: number }[];
  trafficBreakdown: { type: string; count: number }[];
  referrers: { referrer: string; count: number }[];
  totalViews: number;
  previousPeriodViews: number;
  growthPercent: string | null;
}

export type SortKey = "title" | "views" | "seoScore" | "readabilityScore" | "llmScore" | "growth";

export interface KeywordRevenue {
  keyword: string;
  position: number | null;
  searchVolume: number | null;
  url: string | null;
  articleTitle: string | null;
  traffic: number;
  conversions: number;
  revenue: number;
  roi: number | null;
}

export interface HealthMetric {
  label: string;
  value: number;
  max: number;
  unit: string;
  color: string;
}

export interface RefreshedArticle {
  id: string;
  title: string;
  slug: string;
  refreshedAt: string | null;
  refreshCount: number | null;
  seoScore: number | null;
  llmScore: number | null;
  readabilityScore: number | null;
  status: string;
  reviewStatus: string | null;
  publishedAt: string | null;
}

export interface ContentAnalyticsTabProps {
  onBack?: () => void;
}

export const TRAFFIC_COLORS: Record<string, string> = {
  ai_search: "#78716c",
  organic: "#22c55e",
  social: "#a8a29e",
  direct: "#D4AF37",
  referral: "#57534e",
};

export const PLATFORM_COLORS: Record<string, string> = {
  ChatGPT: "#10a37f",
  Perplexity: "#1a73e8",
  Claude: "#d97706",
  Gemini: "#4285f4",
  Copilot: "#0078d4",
  "Meta AI": "#0668e1",
  DeepSeek: "#5b6abf",
  Other: "#9ca3af",
};

export function scoreColor(score: number | null): string {
  if (score === null) return "text-stone-500";
  if (score >= 80) return "text-emerald-600";
  if (score >= 50) return "text-amber-600";
  return "text-red-500";
}

export function scoreBg(score: number | null): string {
  if (score === null) return "bg-stone-100";
  if (score >= 80) return "bg-emerald-50";
  if (score >= 50) return "bg-amber-50";
  return "bg-red-50";
}
