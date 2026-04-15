import { formatKr } from "@/lib/admin-utils";
import {
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lightbulb,
  BookOpen,
  Zap,
  Trophy,
  Beaker,
  HelpCircle,
  FlaskConical,
  TrendingUp,
  RefreshCw,
  Eye,
  Brain,
  FileText,
  Send,
  Archive,
  Clock,
  Info,
} from "lucide-react";
import type { ArticlePerformance } from "./types";

export function fmt(n: number | null | undefined): string {
  if (n == null || isNaN(n as number)) return "0";
  return (n as number).toLocaleString("nb-NO");
}


export function crColor(cr: number): string {
  if (cr >= 5) return "text-stone-700 bg-stone-50";
  if (cr >= 3) return "text-[#D4AF37] bg-stone-50/50";
  if (cr >= 1) return "text-stone-600 bg-stone-50";
  return "text-stone-500 bg-stone-50";
}

export function platformColor(platform: string): string {
  const p = platform?.toLowerCase() || "";
  if (p.includes("meta") || p.includes("facebook")) return "bg-stone-100 text-stone-700";
  if (p.includes("google")) return "bg-stone-50 text-stone-500";
  if (p.includes("tiktok")) return "bg-stone-50 text-stone-700";
  return "bg-stone-100 text-stone-600";
}

export function platformIcon(platform: string): string {
  const p = platform?.toLowerCase() || "";
  if (p.includes("meta") || p.includes("facebook")) return "Meta";
  if (p.includes("google")) return "Google";
  if (p.includes("tiktok")) return "TikTok";
  return platform;
}

export function goalMetricLabel(metric: string | null): string {
  if (!metric) return "";
  const labels: Record<string, string> = {
    conversion_rate: "Konv.rate",
    cpa: "CPA",
    roas: "ROAS",
    revenue: "Omsetning",
  };
  return labels[metric] || metric;
}

export const milestoneConfig: Record<string, { label: string; color: string; bg: string }> = {
  ny: { label: "Ny", color: "text-stone-700", bg: "bg-stone-50" },
  "4u": { label: "4 uker", color: "text-stone-700", bg: "bg-stone-50" },
  "6u": { label: "6 uker", color: "text-stone-600", bg: "bg-stone-50" },
  "8u": { label: "8 uker", color: "text-stone-600", bg: "bg-stone-50" },
  "14u": { label: "14 uker", color: "text-stone-700", bg: "bg-stone-50" },
  "26u+": { label: "26u+", color: "text-stone-700", bg: "bg-stone-100" },
};

export const proposalStatusConfig: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  draft: { label: "Utkast", color: "text-stone-600", bg: "bg-stone-100", icon: FileText },
  proposed: { label: "Sendt til Matrix", color: "text-stone-700", bg: "bg-stone-50", icon: Send },
  approved: { label: "Godkjent", color: "text-stone-700", bg: "bg-stone-50", icon: CheckCircle2 },
  rejected: { label: "Avvist", color: "text-stone-500", bg: "bg-stone-50", icon: XCircle },
  superseded: { label: "Erstattet", color: "text-stone-500", bg: "bg-stone-50", icon: Archive },
};

export const priorityConfig: Record<string, { label: string; color: string; bg: string }> = {
  low: { label: "Lav", color: "text-stone-600", bg: "bg-stone-100" },
  medium: { label: "Medium", color: "text-stone-700", bg: "bg-stone-50" },
  high: { label: "Høy", color: "text-stone-600", bg: "bg-stone-50" },
  critical: { label: "Kritisk", color: "text-stone-600", bg: "bg-stone-50" },
};

export const proposalTypeLabels: Record<string, string> = {
  new_experiment: "Nytt eksperiment",
  budget_change: "Budsjettendring",
  new_landing_page: "Ny landingsside",
  new_article: "Ny artikkel",
  targeting_change: "Targeting-endring",
  creative_test: "Kreativ test",
};

export const KB_CATEGORIES: { value: string; label: string; icon: any; color: string }[] = [
  { value: "experiment_result", label: "Eksperiment-resultat", icon: FlaskConical, color: "bg-stone-50 text-stone-700 border-stone-200" },
  { value: "market_trend", label: "Markedstrend", icon: TrendingUp, color: "bg-stone-50 text-stone-700 border-stone-200" },
  { value: "best_practice", label: "Beste praksis", icon: CheckCircle2, color: "bg-stone-50 text-stone-700 border-stone-200" },
  { value: "platform_update", label: "Plattformoppdatering", icon: RefreshCw, color: "bg-stone-50 text-stone-600 border-stone-200" },
  { value: "internal_learning", label: "Intern læring", icon: Lightbulb, color: "bg-stone-50 text-stone-600 border-stone-200" },
  { value: "competitor_insight", label: "Konkurrent-innsikt", icon: Eye, color: "bg-stone-50 text-stone-600 border-stone-200" },
  { value: "hypothesis", label: "Hypotese", icon: Beaker, color: "bg-stone-50 text-stone-700 border-stone-200" },
  { value: "theory", label: "Teori", icon: Brain, color: "bg-teal-50 text-teal-700 border-teal-200" },
];

export const KB_SOURCES = ["internal_data", "web_research", "manual", "ai_analysis"];
export const HYPOTHESIS_STATUSES = ["untested", "testing", "confirmed", "disproven", "inconclusive"];

export function getCategoryMeta(cat: string) {
  return KB_CATEGORIES.find(c => c.value === cat) || KB_CATEGORIES[0];
}

export function generateArticleHypotheses(articles: ArticlePerformance[]): { type: string; title: string; description: string; confidence: number; articleSlug?: string }[] {
  const hypotheses: { type: string; title: string; description: string; confidence: number; articleSlug?: string }[] = [];

  const highTrafficLowConv = articles.filter(a => a.uniqueVisitors > 50 && a.conversionRate < 1);
  for (const a of highTrafficLowConv.slice(0, 3)) {
    hypotheses.push({
      type: "opportunity",
      title: `"${a.title}" har trafikk men lav konvertering`,
      description: `${fmt(a.uniqueVisitors)} unike besøkende, men bare ${a.conversionRate}% konverteringsrate. Vurder å legge til sterkere CTA, produktlenker eller OrderSection.`,
      confidence: 0.7,
      articleSlug: a.slug,
    });
  }

  const lowSeo = articles.filter(a => a.seoScore > 0 && a.seoScore < 50);
  for (const a of lowSeo.slice(0, 2)) {
    hypotheses.push({
      type: "improvement",
      title: `"${a.title}" har lav SEO-score (${a.seoScore})`,
      description: `SEO-scoren er under 50. Oppdater meta-tittel, meta-beskrivelse, overskrifter og interne lenker for å forbedre synlighet.`,
      confidence: 0.65,
      articleSlug: a.slug,
    });
  }

  const matureNoTraffic = articles.filter(a => a.publishedDays >= 56 && a.uniqueVisitors < 10);
  for (const a of matureNoTraffic.slice(0, 2)) {
    hypotheses.push({
      type: "warning",
      title: `"${a.title}" er ${a.publishedDays} dager gammel uten trafikk`,
      description: `Artikkelen har vært publisert i over 8 uker med svært lite trafikk. Vurder å oppdatere innhold, promotere via sosiale medier eller fjerne.`,
      confidence: 0.6,
      articleSlug: a.slug,
    });
  }

  const topPerformers = articles.filter(a => a.revenue > 0).slice(0, 2);
  for (const a of topPerformers) {
    hypotheses.push({
      type: "expand",
      title: `"${a.title}" genererer inntekt — vurder utvidelse`,
      description: `Denne artikkelen har generert ${formatKr(a.revenue)} i omsetning. Vurder å skrive oppfølgingsartikler, utvide med nye seksjoner, eller bruke som annonseinnhold.`,
      confidence: 0.75,
      articleSlug: a.slug,
    });
  }

  return hypotheses;
}
