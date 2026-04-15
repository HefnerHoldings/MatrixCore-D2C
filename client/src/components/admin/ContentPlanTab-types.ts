export interface ActionItemsData {
  pendingReviewArticles: { id: string; title: string; slug: string; createdAt: string; updatedAt: string; categoryId: string; }[];
  fraudHeldOrders: { id: string; firstName: string; lastName: string; email: string; phone: string; fraudScore: number; orderValue: number; createdAt: string; }[];
}

export interface KeywordSuggestion {
  id: string;
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  relevanceScore: number | null;
  searchIntent: string | null;
  estimatedTraffic: number | null;
  isLongTail: boolean;
  approved: boolean;
  categoryId: string | null;
  source: string;
}

export interface ContentPlan {
  id: string;
  month: number;
  year: number;
  status: string;
  totalArticles: number;
  approvedBy: string | null;
  approvedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface GeneratingItemState {
  stage: string | null;
}

export interface ContentPlanItem {
  id: string;
  planId: string;
  searchPhrase: string;
  categoryId: string | null;
  publishDate: string;
  dayOfWeek: string | null;
  status: string;
  articleId: string | null;
  estimatedVolume: number | null;
  estimatedTraffic: number | null;
  competition: string | null;
  relevanceScore: number | null;
  estimatedValue: number | null;
  notes: string | null;
  lastError: string | null;
  generationStage: string | null;
  contentBrief: string | null;
  llmFocus: string | null;
  plannedInternalLinks: string | null;
  similarityWarning: string | null;
  searchIntent: string | null;
}

export interface ProductionStats {
  generatedToday: number;
  generatedThisWeek: number;
  failedItems: { id: string; searchPhrase: string; publishDate: string; lastError: string | null; generationStage: string | null; status: string }[];
  generatingCount: number;
  generatingItems: { id: string; searchPhrase: string; generationStage: string | null }[];
  approvedCount: number;
  plannedCount: number;
  generatedCount: number;
  totalItems: number;
  imageStats: { ok: number; failed: number; rate: number; total: number; pexels?: number; ai?: number };
  seoStats: { avg: number; good: number; mid: number; low: number; total: number };
  nextScheduledRun: string;
  schedulerIntervalMinutes: number;
  weeklyProgress?: number;
  weeklyTarget?: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
}

export interface BulkPlanSlot {
  date: string;
  searchPhrase: string;
  estimatedVolume?: number;
  estimatedTraffic?: number;
  relevanceScore?: number;
  searchIntent?: string;
  contentBrief?: string;
  llmFocus?: string;
  plannedInternalLinks?: { slug: string; title: string }[];
  similarityWarning?: string | null;
}

export const dayNames: Record<string, string> = {
  monday: "Mandag",
  tuesday: "Tirsdag",
  wednesday: "Onsdag",
  thursday: "Torsdag",
  friday: "Fredag",
  saturday: "Lørdag",
  sunday: "Søndag",
};

export const monthNames = [
  "Januar", "Februar", "Mars", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Desember",
];

export const intentLabels: Record<string, string> = {
  informational: "Informasjon",
  transactional: "Transaksjon",
  navigational: "Navigasjon",
  commercial: "Kommersiell",
};

export function getDifficultyColor(d: number | null) {
  if (d == null) return "bg-stone-200";
  if (d < 30) return "bg-[#D4AF37]";
  if (d <= 60) return "bg-stone-500";
  return "bg-stone-500";
}

export function getRelevanceBg(r: number | null) {
  if (r == null) return "bg-stone-100 text-stone-600";
  if (r >= 8) return "bg-stone-100 text-stone-700";
  if (r >= 5) return "bg-stone-100 text-stone-700";
  return "bg-stone-50 text-stone-500";
}

export function getPlanItemStatusBadge(status: string) {
  switch (status) {
    case "approved":
      return "bg-stone-100 text-stone-700";
    case "generating":
      return "bg-stone-100 text-stone-600 animate-pulse";
    case "generated":
      return "bg-stone-100 text-stone-700";
    case "published":
      return "bg-stone-100 text-stone-700";
    case "failed":
      return "bg-stone-100 text-stone-600";
    case "planned":
    default:
      return "bg-stone-100 text-stone-600";
  }
}

export function getPlanItemStatusLabel(status: string) {
  switch (status) {
    case "planned": return "Planlagt";
    case "approved": return "Godkjent";
    case "generating": return "Genererer...";
    case "generated": return "Generert";
    case "published": return "Publisert";
    case "failed": return "Feilet";
    default: return status;
  }
}

export function getPlanStatusBadge(status: string) {
  switch (status) {
    case "approved":
      return "bg-stone-100 text-stone-700";
    case "active":
      return "bg-stone-100 text-stone-700";
    case "completed":
      return "bg-stone-100 text-stone-700";
    default:
      return "bg-stone-100 text-stone-600";
  }
}
