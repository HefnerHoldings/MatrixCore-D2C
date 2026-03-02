import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import {
  BarChart3,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  Globe,
  FlaskConical,
  Megaphone,
  FileText,
  DollarSign,
  Brain,
  BookOpen,
  Target,
  AlertTriangle,
  Clock,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  Users,
  Activity,
  ExternalLink,
  Copy,
  CheckCircle2,
  XCircle,
  Lightbulb,
  Zap,
  ArrowLeft,
  Calendar,
  User,
  Bot,
  Link2,
  Eye,
  Trophy,
  Filter,
  Info,
  Search,
  Banknote,
  Scale,
  Package,
  Beaker,
  ArrowRight,
  Plus,
  Edit3,
  Download,
  Tag,
  MessageSquare,
  Send,
  X,
  Save,
  History,
  Archive,
  Sparkles,
  HelpCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type SubSection = "oversikt" | "landingssider" | "eksperimenter" | "annonsetest" | "artikler" | "budsjett" | "ai-strateg" | "kunnskapsbase";

const subNavItems: { id: SubSection; label: string; icon: any }[] = [
  { id: "oversikt", label: "Oversikt", icon: BarChart3 },
  { id: "landingssider", label: "Landingssider", icon: Globe },
  { id: "eksperimenter", label: "Eksperimenter", icon: FlaskConical },
  { id: "annonsetest", label: "Annonsetest", icon: Target },
  { id: "artikler", label: "Artikler", icon: FileText },
  { id: "budsjett", label: "Budsjett & Skalering", icon: DollarSign },
  { id: "ai-strateg", label: "AI-strateg", icon: Brain },
  { id: "kunnskapsbase", label: "Kunnskapsbase", icon: BookOpen },
];

function fmt(n: number | null | undefined): string {
  if (n == null || isNaN(n as number)) return "0";
  return (n as number).toLocaleString("nb-NO");
}

function fmtCurrency(n: number): string {
  return n.toLocaleString("nb-NO");
}

function TrendBadge({ value, invert = false }: { value: number; invert?: boolean }) {
  if (value === 0) return null;
  const positive = invert ? value < 0 : value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
        positive ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"
      }`}
      data-testid="badge-trend"
    >
      {value > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
      {value > 0 ? "+" : ""}{value.toFixed(1)}%
    </span>
  );
}

interface KpiData {
  current: number;
  previous: number;
  trend: number;
}

interface OverviewData {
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
  dataFreshness: string;
  days: number;
  experimentId: string | null;
}

interface LandingPageData {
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

interface LandingPagesResponse {
  landingPages: LandingPageData[];
  experimentId: string | null;
  days: number;
}

function crColor(cr: number): string {
  if (cr >= 5) return "text-emerald-700 bg-emerald-50";
  if (cr >= 3) return "text-emerald-600 bg-emerald-50/50";
  if (cr >= 1) return "text-amber-700 bg-amber-50";
  return "text-red-600 bg-red-50";
}

function OverviewSection({ days }: { days: number }) {
  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ["mc-overview", days],
    queryFn: () => apiRequest<OverviewData>(`/api/admin/marketing-center/overview?days=${days}`),
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error || !data) {
    return <p className="text-sm text-red-500 text-center py-8">Kunne ikke laste oversiktdata</p>;
  }

  const kpis = data.kpis;

  const kpiCards: { label: string; value: string; suffix?: string; trend: number; icon: any; iconBg: string; iconColor: string; invert?: boolean }[] = [
    {
      label: "Omsetning",
      value: fmtCurrency(kpis.revenue.current),
      suffix: "kr",
      trend: kpis.revenue.trend,
      icon: DollarSign,
      iconBg: "bg-amber-50",
      iconColor: "text-[#D4AF37]",
    },
    {
      label: "Konverteringer",
      value: fmt(kpis.conversions.current),
      trend: kpis.conversions.trend,
      icon: TrendingUp,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-600",
    },
    {
      label: "Besøkende",
      value: fmt(kpis.visitors.current),
      trend: kpis.visitors.trend,
      icon: Users,
      iconBg: "bg-stone-100",
      iconColor: "text-stone-500",
    },
    {
      label: "Konv.rate",
      value: `${kpis.conversionRate.current}`,
      suffix: "%",
      trend: kpis.conversionRate.trend,
      icon: Activity,
      iconBg: "bg-blue-50",
      iconColor: "text-blue-600",
    },
    {
      label: "Annonsekost",
      value: fmtCurrency(kpis.adSpend.current),
      suffix: "kr",
      trend: kpis.adSpend.trend,
      icon: Megaphone,
      iconBg: "bg-red-50",
      iconColor: "text-red-500",
      invert: true,
    },
    {
      label: "CPA",
      value: fmtCurrency(kpis.cpa.current),
      suffix: "kr",
      trend: kpis.cpa.trend,
      icon: Target,
      iconBg: "bg-orange-50",
      iconColor: "text-orange-600",
      invert: true,
    },
    {
      label: "ROAS",
      value: `${kpis.roas.current}`,
      suffix: "x",
      trend: kpis.roas.trend,
      icon: TrendingUp,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-700",
    },
  ];

  return (
    <div className="space-y-6" data-testid="mc-overview">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-xs text-stone-500">
            {data.activeExperiments} aktive eksperimenter
          </span>
          {data.anomalies.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded" data-testid="badge-anomaly">
              <AlertTriangle size={10} />
              {data.anomalies.length} anomali{data.anomalies.length > 1 ? "er" : ""}
            </span>
          )}
        </div>
        <span className="text-[10px] text-stone-400 flex items-center gap-1" data-testid="text-data-freshness">
          <Clock size={10} />
          Oppdatert {new Date(data.dataFreshness).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-px bg-stone-200 border border-stone-200" data-testid="panel-mc-kpis">
        {kpiCards.map((kpi, i) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            className="bg-white p-4"
            data-testid={`card-mc-kpi-${kpi.label.toLowerCase().replace(/[^a-z]/g, "")}`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className={`w-7 h-7 ${kpi.iconBg} flex items-center justify-center`}>
                <kpi.icon size={13} className={kpi.iconColor} />
              </div>
              <TrendBadge value={kpi.trend} invert={kpi.invert} />
            </div>
            <p className="text-xl font-bold text-stone-900 tabular-nums leading-none" data-testid={`text-mc-kpi-${kpi.label.toLowerCase().replace(/[^a-z]/g, "")}`}>
              {kpi.value}
              {kpi.suffix && <span className="text-xs font-medium text-stone-500 ml-0.5">{kpi.suffix}</span>}
            </p>
            <p className="text-[10px] text-stone-500 mt-1.5">{kpi.label}</p>
          </motion.div>
        ))}
      </div>

      {data.anomalies.length > 0 && (
        <div className="space-y-2" data-testid="panel-anomalies">
          {data.anomalies.map((a, i) => (
            <div
              key={i}
              className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded"
              data-testid={`alert-anomaly-${i}`}
            >
              <AlertTriangle size={12} className="flex-shrink-0" />
              {a.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LandingPagesSection({ days }: { days: number }) {
  const [expandedPage, setExpandedPage] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery<LandingPagesResponse>({
    queryKey: ["mc-landing-pages", days],
    queryFn: () => apiRequest<LandingPagesResponse>(`/api/admin/marketing-center/landing-pages?days=${days}`),
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error || !data) {
    return <p className="text-sm text-red-500 text-center py-8">Kunne ikke laste landingssidedata</p>;
  }

  if (data.landingPages.length === 0) {
    return (
      <div className="text-center py-12" data-testid="empty-landing-pages">
        <Globe size={24} className="text-stone-400 mx-auto mb-3" />
        <p className="text-sm text-stone-600 font-medium">Ingen landingsside-data ennå</p>
        <p className="text-xs text-stone-500 mt-1">Konverteringsdata vil vises her når besøkende begynner å konvertere</p>
      </div>
    );
  }

  return (
    <div data-testid="mc-landing-pages">
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]" data-testid="table-landing-pages">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="text-left py-3 px-3 font-medium"></th>
              <th className="text-left py-3 px-3 font-medium">Landingsside</th>
              <th className="text-right py-3 px-3 font-medium">Besøk</th>
              <th className="text-right py-3 px-3 font-medium">Konv.</th>
              <th className="text-right py-3 px-3 font-medium">CR</th>
              <th className="text-right py-3 px-3 font-medium">Omsetning</th>
              {data.landingPages[0]?.spend !== undefined && (
                <>
                  <th className="text-right py-3 px-3 font-medium">Kostnad</th>
                  <th className="text-right py-3 px-3 font-medium">CPA</th>
                  <th className="text-right py-3 px-3 font-medium">ROAS</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {data.landingPages.map((lp, idx) => {
              const isExpanded = expandedPage === lp.page;
              const hasAdTypes = lp.byAdType && lp.byAdType.length > 0;

              return (
                <>
                  <tr
                    key={lp.page}
                    className={`border-b border-stone-100 hover:bg-stone-50 transition-colors ${hasAdTypes ? "cursor-pointer" : ""}`}
                    onClick={() => hasAdTypes && setExpandedPage(isExpanded ? null : lp.page)}
                    data-testid={`row-lp-${idx}`}
                  >
                    <td className="py-3 px-3 w-8">
                      {hasAdTypes && (
                        isExpanded
                          ? <ChevronDown size={12} className="text-stone-400" />
                          : <ChevronRight size={12} className="text-stone-400" />
                      )}
                    </td>
                    <td className="py-3 px-3 text-stone-800 font-medium max-w-[250px] truncate" data-testid={`text-lp-page-${idx}`}>
                      {lp.page}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-600">{fmt(lp.visits)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{fmt(lp.conversions)}</td>
                    <td className="py-3 px-3 text-right">
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${crColor(lp.conversionRate)}`} data-testid={`badge-cr-${idx}`}>
                        {lp.conversionRate}%
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{formatCurrency(lp.revenue)}</td>
                    {lp.spend !== undefined && (
                      <>
                        <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatCurrency(lp.spend || 0)}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatCurrency(lp.cpa || 0)}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{lp.roas || 0}x</td>
                      </>
                    )}
                  </tr>
                  {isExpanded && hasAdTypes && (
                    lp.byAdType!.map((at, ati) => (
                      <tr
                        key={`${lp.page}-${at.adType}`}
                        className="bg-stone-50/50 border-b border-stone-100/50"
                        data-testid={`row-lp-adtype-${idx}-${ati}`}
                      >
                        <td className="py-2 px-3"></td>
                        <td className="py-2 px-3 pl-8 text-stone-500 text-[11px]">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 bg-[#D4AF37] rounded-full" />
                            {at.adType}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]">{fmt(at.visits)}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-stone-600 text-[11px]">{fmt(at.conversions)}</td>
                        <td className="py-2 px-3 text-right">
                          <span className={`inline-block px-1 py-0.5 rounded text-[10px] font-semibold tabular-nums ${crColor(at.conversionRate)}`}>
                            {at.conversionRate}%
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-stone-600 text-[11px]">{formatCurrency(at.revenue)}</td>
                        {at.spend !== undefined && (
                          <>
                            <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]">{formatCurrency(at.spend)}</td>
                            <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]"></td>
                            <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]"></td>
                          </>
                        )}
                      </tr>
                    ))
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface ArticlePerformance {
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

interface ArticlesResponse {
  articles: ArticlePerformance[];
  days: number;
}

const milestoneConfig: Record<string, { label: string; color: string; bg: string }> = {
  ny: { label: "Ny", color: "text-blue-700", bg: "bg-blue-50" },
  "4u": { label: "4 uker", color: "text-violet-700", bg: "bg-violet-50" },
  "6u": { label: "6 uker", color: "text-amber-700", bg: "bg-amber-50" },
  "8u": { label: "8 uker", color: "text-orange-700", bg: "bg-orange-50" },
  "14u": { label: "14 uker", color: "text-emerald-700", bg: "bg-emerald-50" },
  "26u+": { label: "26u+", color: "text-stone-700", bg: "bg-stone-100" },
};

function generateArticleHypotheses(articles: ArticlePerformance[]): { type: string; title: string; description: string; confidence: number; articleSlug?: string }[] {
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
      description: `Denne artikkelen har generert ${fmtCurrency(a.revenue)} kr i omsetning. Vurder å skrive oppfølgingsartikler, utvide med nye seksjoner, eller bruke som annonseinnhold.`,
      confidence: 0.75,
      articleSlug: a.slug,
    });
  }

  return hypotheses;
}

function ArticlesSection({ days }: { days: number }) {
  const [sortBy, setSortBy] = useState<"revenue" | "pageViews" | "conversionRate" | "seoScore">("revenue");
  const [filterMilestone, setFilterMilestone] = useState<string>("all");
  const [showHypotheses, setShowHypotheses] = useState(true);

  const { data, isLoading, error } = useQuery<ArticlesResponse>({
    queryKey: ["mc-articles", days],
    queryFn: () => apiRequest<ArticlesResponse>(`/api/admin/marketing-center/articles?days=${days}`),
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error || !data) {
    return <p className="text-sm text-red-500 text-center py-8">Kunne ikke laste artikkeldata</p>;
  }

  if (data.articles.length === 0) {
    return (
      <div className="text-center py-12" data-testid="empty-articles">
        <FileText size={24} className="text-stone-400 mx-auto mb-3" />
        <p className="text-sm text-stone-600 font-medium">Ingen publiserte artikler ennå</p>
        <p className="text-xs text-stone-500 mt-1">Artikkel-ytelse vil vises her når du publiserer artikler</p>
      </div>
    );
  }

  const filtered = filterMilestone === "all"
    ? data.articles
    : data.articles.filter(a => a.milestone === filterMilestone);

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === "revenue") return b.revenue - a.revenue;
    if (sortBy === "pageViews") return b.pageViews - a.pageViews;
    if (sortBy === "conversionRate") return b.conversionRate - a.conversionRate;
    if (sortBy === "seoScore") return b.seoScore - a.seoScore;
    return 0;
  });

  const totalRevenue = data.articles.reduce((s, a) => s + a.revenue, 0);
  const totalPageViews = data.articles.reduce((s, a) => s + a.pageViews, 0);
  const totalConversions = data.articles.reduce((s, a) => s + a.conversions, 0);
  const avgCR = data.articles.length > 0
    ? Math.round(data.articles.reduce((s, a) => s + a.conversionRate, 0) / data.articles.length * 100) / 100
    : 0;

  const milestoneCounts = data.articles.reduce((acc, a) => {
    acc[a.milestone] = (acc[a.milestone] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const hypotheses = generateArticleHypotheses(data.articles);

  const hypothesisIcon = (type: string) => {
    switch (type) {
      case "opportunity": return <Lightbulb size={12} className="text-amber-500" />;
      case "improvement": return <TrendingUp size={12} className="text-blue-500" />;
      case "warning": return <AlertTriangle size={12} className="text-red-500" />;
      case "expand": return <ArrowUpRight size={12} className="text-emerald-500" />;
      default: return <Lightbulb size={12} className="text-stone-400" />;
    }
  };

  const hypothesisBg = (type: string) => {
    switch (type) {
      case "opportunity": return "bg-amber-50 border-amber-200";
      case "improvement": return "bg-blue-50 border-blue-200";
      case "warning": return "bg-red-50 border-red-200";
      case "expand": return "bg-emerald-50 border-emerald-200";
      default: return "bg-stone-50 border-stone-200";
    }
  };

  return (
    <div className="space-y-6" data-testid="mc-articles">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border border-stone-200" data-testid="panel-article-kpis">
        <div className="bg-white p-4">
          <p className="text-[10px] text-stone-500 mb-1">Total omsetning (artikler)</p>
          <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-article-total-revenue">{fmtCurrency(totalRevenue)} <span className="text-xs font-medium text-stone-500">kr</span></p>
        </div>
        <div className="bg-white p-4">
          <p className="text-[10px] text-stone-500 mb-1">Sidevisninger</p>
          <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-article-total-views">{fmt(totalPageViews)}</p>
        </div>
        <div className="bg-white p-4">
          <p className="text-[10px] text-stone-500 mb-1">Konverteringer</p>
          <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-article-total-conv">{fmt(totalConversions)}</p>
        </div>
        <div className="bg-white p-4">
          <p className="text-[10px] text-stone-500 mb-1">Snitt konv.rate</p>
          <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-article-avg-cr">{avgCR}%</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-stone-500 font-medium">Delmål:</span>
          <button
            onClick={() => setFilterMilestone("all")}
            className={`text-[10px] px-2 py-1 rounded font-medium transition-colors ${filterMilestone === "all" ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"}`}
            data-testid="button-filter-all"
          >
            Alle ({data.articles.length})
          </button>
          {Object.entries(milestoneConfig).map(([key, cfg]) => {
            const c = milestoneCounts[key] || 0;
            if (c === 0) return null;
            return (
              <button
                key={key}
                onClick={() => setFilterMilestone(filterMilestone === key ? "all" : key)}
                className={`text-[10px] px-2 py-1 rounded font-medium transition-colors ${filterMilestone === key ? `${cfg.bg} ${cfg.color} ring-1 ring-current` : "bg-stone-100 text-stone-600 hover:bg-stone-200"}`}
                data-testid={`button-filter-${key}`}
              >
                {cfg.label} ({c})
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-stone-500">Sorter:</span>
          <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
            <SelectTrigger className="w-32 h-7 text-[11px] border-stone-300" data-testid="select-article-sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="revenue">Omsetning</SelectItem>
              <SelectItem value="pageViews">Sidevisninger</SelectItem>
              <SelectItem value="conversionRate">Konv.rate</SelectItem>
              <SelectItem value="seoScore">SEO-score</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[12px]" data-testid="table-articles">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="text-left py-3 px-3 font-medium">#</th>
              <th className="text-left py-3 px-3 font-medium">Artikkel</th>
              <th className="text-center py-3 px-3 font-medium">Delmål</th>
              <th className="text-right py-3 px-3 font-medium">Visninger</th>
              <th className="text-right py-3 px-3 font-medium">Unike</th>
              <th className="text-right py-3 px-3 font-medium">Konv.</th>
              <th className="text-right py-3 px-3 font-medium">CR</th>
              <th className="text-right py-3 px-3 font-medium">Omsetning</th>
              <th className="text-right py-3 px-3 font-medium">SEO</th>
              <th className="text-right py-3 px-3 font-medium">Profit</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((a, idx) => {
              const mc = milestoneConfig[a.milestone] || milestoneConfig["ny"];
              const seoColor = a.seoScore >= 80 ? "text-emerald-700 bg-emerald-50" :
                a.seoScore >= 50 ? "text-amber-700 bg-amber-50" :
                a.seoScore > 0 ? "text-red-600 bg-red-50" : "text-stone-400 bg-stone-50";

              return (
                <tr
                  key={a.id}
                  className="border-b border-stone-100 hover:bg-stone-50 transition-colors"
                  data-testid={`row-article-${idx}`}
                >
                  <td className="py-3 px-3 text-stone-400 tabular-nums">{idx + 1}</td>
                  <td className="py-3 px-3 max-w-[280px]">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0">
                        <p className="text-stone-800 font-medium truncate" data-testid={`text-article-title-${idx}`}>{a.title}</p>
                        <p className="text-[10px] text-stone-400 truncate">/artikkel/{a.slug}</p>
                      </div>
                      <a
                        href={`/artikkel/${a.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-shrink-0 text-stone-300 hover:text-[#D4AF37] transition-colors"
                        data-testid={`link-article-${idx}`}
                      >
                        <ExternalLink size={11} />
                      </a>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${mc.bg} ${mc.color}`} data-testid={`badge-milestone-${idx}`}>
                      {mc.label}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-stone-600">
                    <span className="flex items-center justify-end gap-1">
                      <Eye size={10} className="text-stone-400" />
                      {fmt(a.pageViews)}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-stone-600">{fmt(a.uniqueVisitors)}</td>
                  <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{fmt(a.conversions)}</td>
                  <td className="py-3 px-3 text-right">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${crColor(a.conversionRate)}`} data-testid={`badge-article-cr-${idx}`}>
                      {a.conversionRate}%
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{formatCurrency(a.revenue)}</td>
                  <td className="py-3 px-3 text-right">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${seoColor}`} data-testid={`badge-seo-${idx}`}>
                      {a.seoScore > 0 ? a.seoScore : "—"}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-emerald-700 font-semibold" data-testid={`text-profit-${idx}`}>
                    {a.contentProfit > 0 ? formatCurrency(a.contentProfit) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {hypotheses.length > 0 && (
        <div className="space-y-3" data-testid="panel-article-hypotheses">
          <button
            onClick={() => setShowHypotheses(!showHypotheses)}
            className="flex items-center gap-2 text-xs font-semibold text-stone-700 hover:text-[#D4AF37] transition-colors"
            data-testid="button-toggle-hypotheses"
          >
            {showHypotheses ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <Lightbulb size={13} className="text-amber-500" />
            Hypoteser og forslag ({hypotheses.length})
            <span className="text-[10px] font-normal text-stone-400 ml-1">— sendes til Matrix for vurdering</span>
          </button>

          {showHypotheses && (
            <div className="space-y-2">
              {hypotheses.map((h, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className={`flex items-start gap-3 px-3 py-2.5 border rounded text-xs ${hypothesisBg(h.type)}`}
                  data-testid={`card-hypothesis-${i}`}
                >
                  <div className="mt-0.5 flex-shrink-0">{hypothesisIcon(h.type)}</div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-stone-800" data-testid={`text-hypothesis-title-${i}`}>{h.title}</p>
                    <p className="text-stone-600 mt-0.5 leading-relaxed">{h.description}</p>
                    <div className="flex items-center gap-3 mt-1.5">
                      <span className="text-[10px] text-stone-400">Konfidensgrad: {Math.round(h.confidence * 100)}%</span>
                      {h.articleSlug && (
                        <a
                          href={`/artikkel/${h.articleSlug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] text-[#D4AF37] hover:underline flex items-center gap-0.5"
                          data-testid={`link-hypothesis-article-${i}`}
                        >
                          <ExternalLink size={9} /> Se artikkel
                        </a>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface ExperimentData {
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

interface ExperimentDetailData extends ExperimentData {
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

interface UtmLinksData {
  experimentId: string;
  utmCampaign: string;
  links: { landingPage: string; platform: string; adType: string; url: string }[];
}

function statusBadge(status: string) {
  const config: Record<string, { label: string; bg: string; text: string }> = {
    planned: { label: "Planlagt", bg: "bg-stone-100", text: "text-stone-600" },
    active: { label: "Aktiv", bg: "bg-emerald-50", text: "text-emerald-700" },
    completed: { label: "Fullført", bg: "bg-blue-50", text: "text-blue-700" },
    archived: { label: "Arkivert", bg: "bg-stone-100", text: "text-stone-500" },
  };
  const c = config[status] || { label: status, bg: "bg-stone-100", text: "text-stone-600" };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${c.bg} ${c.text}`} data-testid={`badge-status-${status}`}>
      {status === "active" && <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />}
      {c.label}
    </span>
  );
}

function insightTypeBadge(type: string) {
  const config: Record<string, { label: string; bg: string; text: string; icon: any }> = {
    winner: { label: "Vinner", bg: "bg-emerald-50", text: "text-emerald-700", icon: CheckCircle2 },
    loser: { label: "Taper", bg: "bg-red-50", text: "text-red-600", icon: XCircle },
    anomaly: { label: "Anomali", bg: "bg-amber-50", text: "text-amber-700", icon: AlertTriangle },
    opportunity: { label: "Mulighet", bg: "bg-blue-50", text: "text-blue-700", icon: Lightbulb },
    learning: { label: "Læring", bg: "bg-purple-50", text: "text-purple-700", icon: BookOpen },
  };
  const c = config[type] || { label: type, bg: "bg-stone-100", text: "text-stone-600", icon: Zap };
  const Icon = c.icon;
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${c.bg} ${c.text}`}>
      <Icon size={10} />
      {c.label}
    </span>
  );
}

function goalMetricLabel(metric: string | null): string {
  if (!metric) return "";
  const labels: Record<string, string> = {
    conversion_rate: "Konv.rate",
    cpa: "CPA",
    roas: "ROAS",
    revenue: "Omsetning",
  };
  return labels[metric] || metric;
}

function ExperimentDetail({ experimentId, onBack }: { experimentId: string; onBack: () => void }) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const { data: exp, isLoading } = useQuery<ExperimentDetailData>({
    queryKey: ["experiment-detail", experimentId],
    queryFn: () => apiRequest<ExperimentDetailData>(`/api/admin/experiments/${experimentId}`),
  });

  const { data: utmData } = useQuery<UtmLinksData>({
    queryKey: ["experiment-utm", experimentId],
    queryFn: () => apiRequest<UtmLinksData>(`/api/admin/experiments/${experimentId}/utm-links`),
  });

  const handleCopy = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 2000);
  };

  if (isLoading || !exp) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  const totalVisits = exp.results.reduce((s, r) => s + (r.visits || 0), 0);
  const totalConversions = exp.results.reduce((s, r) => s + (r.conversions || 0), 0);
  const totalSpend = exp.results.reduce((s, r) => s + (r.spend || 0), 0);
  const totalRevenue = exp.results.reduce((s, r) => s + (r.revenue || 0), 0);
  const overallCR = totalVisits > 0 ? ((totalConversions / totalVisits) * 100).toFixed(2) : "0";
  const overallCPA = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;
  const overallROAS = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : "0";

  let goalProgress: number | null = null;
  if (exp.goalMetric && exp.goalTarget) {
    let actual = 0;
    if (exp.goalMetric === "conversion_rate") actual = parseFloat(overallCR) / 100;
    else if (exp.goalMetric === "cpa") actual = overallCPA;
    else if (exp.goalMetric === "roas") actual = parseFloat(overallROAS);
    else if (exp.goalMetric === "revenue") actual = totalRevenue;

    if (exp.goalMetric === "cpa") {
      goalProgress = exp.goalTarget > 0 ? Math.min(100, (exp.goalTarget / Math.max(actual, 1)) * 100) : 0;
    } else {
      goalProgress = exp.goalTarget > 0 ? Math.min(100, (actual / exp.goalTarget) * 100) : 0;
    }
  }

  const sortedResults = [...exp.results].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  return (
    <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-6" data-testid="experiment-detail">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="p-1.5 hover:bg-stone-100 rounded transition-colors" data-testid="button-back-experiments">
          <ArrowLeft size={16} className="text-stone-500" />
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-stone-900" data-testid="text-experiment-name">{exp.name}</h3>
            {statusBadge(exp.status)}
          </div>
          {exp.description && <p className="text-xs text-stone-500 mt-0.5">{exp.description}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[11px] text-stone-500 border-b border-stone-100 pb-4">
        <span className="flex items-center gap-1" data-testid="text-experiment-creator">
          {exp.createdBy === "ai" ? <Bot size={12} /> : <User size={12} />}
          {exp.createdBy === "ai" ? "AI-forslag" : "Manuelt opprettet"}
          {exp.aiProposalId && <span className="text-[10px] text-stone-400">(#{exp.aiProposalId.slice(0, 8)})</span>}
        </span>
        {exp.approvedBy && (
          <span className="flex items-center gap-1 text-emerald-600" data-testid="text-experiment-approved">
            <CheckCircle2 size={12} />
            Godkjent av {exp.approvedBy === "matrix" ? "Matrix" : exp.approvedBy}
            {exp.approvedAt && <span className="text-stone-400 ml-1">{new Date(exp.approvedAt).toLocaleDateString("nb-NO")}</span>}
          </span>
        )}
        {!exp.approvedBy && exp.status === "planned" && (
          <span className="flex items-center gap-1 text-amber-600" data-testid="text-experiment-awaiting">
            <Clock size={12} />
            Venter på Matrix-godkjennelse
          </span>
        )}
        <span className="flex items-center gap-1">
          <Calendar size={12} />
          Opprettet {new Date(exp.createdAt).toLocaleDateString("nb-NO")}
        </span>
        {exp.startDate && (
          <span className="flex items-center gap-1">
            Startet {new Date(exp.startDate).toLocaleDateString("nb-NO")}
          </span>
        )}
        {exp.endDate && (
          <span className="flex items-center gap-1">
            Avsluttet {new Date(exp.endDate).toLocaleDateString("nb-NO")}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-px bg-stone-200 border border-stone-200" data-testid="panel-experiment-kpis">
        {[
          { label: "Besøk", value: fmt(totalVisits) },
          { label: "Konv.", value: fmt(totalConversions) },
          { label: "CR", value: `${overallCR}%` },
          { label: "Kostnad", value: `${fmtCurrency(totalSpend)} kr` },
          { label: "Omsetning", value: `${fmtCurrency(totalRevenue)} kr` },
          { label: "CPA", value: `${fmtCurrency(overallCPA)} kr` },
          { label: "ROAS", value: `${overallROAS}x` },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white p-3">
            <p className="text-lg font-bold text-stone-900 tabular-nums">{kpi.value}</p>
            <p className="text-[10px] text-stone-500 mt-0.5">{kpi.label}</p>
          </div>
        ))}
      </div>

      {goalProgress !== null && exp.goalMetric && exp.goalTarget && (
        <div className="bg-stone-50 border border-stone-200 p-4 rounded" data-testid="panel-goal-progress">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-stone-700">Mål: {exp.goalDescription || goalMetricLabel(exp.goalMetric)}</span>
            <span className="text-xs text-stone-500">{goalMetricLabel(exp.goalMetric)} {exp.goalTarget}</span>
          </div>
          <div className="w-full bg-stone-200 rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all ${goalProgress >= 100 ? "bg-emerald-500" : goalProgress >= 50 ? "bg-amber-500" : "bg-red-400"}`}
              style={{ width: `${Math.min(goalProgress, 100)}%` }}
              data-testid="progress-goal"
            />
          </div>
          <p className="text-[10px] text-stone-500 mt-1">{goalProgress.toFixed(0)}% av mål</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-[11px]">
        {exp.platforms?.map((p) => (
          <span key={p} className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded">{p}</span>
        ))}
        {exp.landingPages?.map((lp) => (
          <span key={lp} className="px-2 py-0.5 bg-blue-50 text-blue-600 rounded">{lp}</span>
        ))}
        {exp.adTypes?.map((at) => (
          <span key={at} className="px-2 py-0.5 bg-amber-50 text-amber-700 rounded">{at}</span>
        ))}
        {exp.weeklyBudget && <span className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded">{fmtCurrency(exp.weeklyBudget)} kr/uke</span>}
        {exp.plannedDurationWeeks && <span className="px-2 py-0.5 bg-stone-100 text-stone-600 rounded">{exp.plannedDurationWeeks} uker</span>}
      </div>

      {sortedResults.length > 0 && (
        <div data-testid="panel-daily-results">
          <h4 className="text-xs font-semibold text-stone-700 mb-2">Daglig ytelse</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]" data-testid="table-daily-results">
              <thead>
                <tr className="border-b border-stone-200 text-stone-500">
                  <th className="text-left py-2 px-2 font-medium">Dato</th>
                  <th className="text-left py-2 px-2 font-medium">Landingsside</th>
                  <th className="text-left py-2 px-2 font-medium">Plattform</th>
                  <th className="text-left py-2 px-2 font-medium">Annonsetype</th>
                  <th className="text-right py-2 px-2 font-medium">Besøk</th>
                  <th className="text-right py-2 px-2 font-medium">Konv.</th>
                  <th className="text-right py-2 px-2 font-medium">CR</th>
                  <th className="text-right py-2 px-2 font-medium">Kostnad</th>
                  <th className="text-right py-2 px-2 font-medium">Omsetning</th>
                </tr>
              </thead>
              <tbody>
                {sortedResults.map((r, i) => (
                  <tr key={r.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-result-${i}`}>
                    <td className="py-2 px-2 text-stone-600">{new Date(r.date).toLocaleDateString("nb-NO")}</td>
                    <td className="py-2 px-2 text-stone-600 max-w-[120px] truncate">{r.landingPage || "—"}</td>
                    <td className="py-2 px-2 text-stone-600">{r.platform || "—"}</td>
                    <td className="py-2 px-2 text-stone-600">{r.adType || "—"}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-600">{fmt(r.visits || 0)}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-700 font-medium">{fmt(r.conversions || 0)}</td>
                    <td className="py-2 px-2 text-right">
                      {r.conversionRate != null ? (
                        <span className={`inline-block px-1 py-0.5 rounded text-[10px] font-semibold tabular-nums ${crColor(r.conversionRate)}`}>
                          {r.conversionRate.toFixed(2)}%
                        </span>
                      ) : "—"}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-600">{r.spend ? formatCurrency(r.spend) : "—"}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-stone-700 font-medium">{r.revenue ? formatCurrency(r.revenue) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {utmData && utmData.links.length > 0 && (
        <div data-testid="panel-utm-links">
          <h4 className="text-xs font-semibold text-stone-700 mb-2 flex items-center gap-1">
            <Link2 size={12} />
            UTM-lenker
            <span className="text-[10px] text-stone-400 font-normal ml-1">utm_campaign: {utmData.utmCampaign}</span>
          </h4>
          <div className="space-y-1">
            {utmData.links.map((link, i) => (
              <div key={i} className="flex items-center gap-2 px-3 py-2 bg-stone-50 border border-stone-100 rounded text-[11px] group" data-testid={`row-utm-${i}`}>
                <span className="text-stone-500 min-w-[60px]">{link.platform}</span>
                <span className="text-stone-500 min-w-[80px]">{link.adType}</span>
                <span className="text-stone-400 min-w-[80px] truncate">{link.landingPage}</span>
                <span className="flex-1 text-stone-600 font-mono text-[10px] truncate">{link.url}</span>
                <button
                  onClick={() => handleCopy(link.url)}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-stone-200 rounded transition-all"
                  data-testid={`button-copy-utm-${i}`}
                >
                  {copiedUrl === link.url ? <CheckCircle2 size={12} className="text-emerald-500" /> : <Copy size={12} className="text-stone-400" />}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {exp.insights.length > 0 && (
        <div data-testid="panel-insights">
          <h4 className="text-xs font-semibold text-stone-700 mb-2 flex items-center gap-1">
            <Lightbulb size={12} />
            Innsikter ({exp.insights.length})
          </h4>
          <div className="space-y-2">
            {exp.insights.map((insight) => (
              <div key={insight.id} className="p-3 bg-stone-50 border border-stone-100 rounded" data-testid={`card-insight-${insight.id}`}>
                <div className="flex items-center gap-2 mb-1">
                  {insightTypeBadge(insight.insightType)}
                  <span className="text-xs font-medium text-stone-800">{insight.title}</span>
                  {insight.confidence != null && (
                    <span className="text-[10px] text-stone-400 ml-auto">{(insight.confidence * 100).toFixed(0)}% konfidens</span>
                  )}
                </div>
                {insight.description && <p className="text-[11px] text-stone-600 mt-1">{insight.description}</p>}
                {insight.actionRecommendation && (
                  <p className="text-[11px] text-blue-600 mt-1 flex items-center gap-1">
                    <Zap size={10} />
                    {insight.actionRecommendation}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

function ExperimentsSection() {
  const [selectedExperiment, setSelectedExperiment] = useState<string | null>(null);

  const { data: experiments, isLoading, error } = useQuery<ExperimentData[]>({
    queryKey: ["experiments-list"],
    queryFn: () => apiRequest<ExperimentData[]>("/api/admin/experiments"),
    refetchInterval: 60000,
  });

  if (selectedExperiment) {
    return <ExperimentDetail experimentId={selectedExperiment} onBack={() => setSelectedExperiment(null)} />;
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error) {
    return <p className="text-sm text-red-500 text-center py-8">Kunne ikke laste eksperimenter</p>;
  }

  if (!experiments || experiments.length === 0) {
    return (
      <div className="text-center py-16" data-testid="empty-experiments">
        <FlaskConical size={24} className="text-stone-400 mx-auto mb-3" />
        <p className="text-sm text-stone-600 font-medium">Ingen eksperimenter opprettet ennå</p>
        <p className="text-xs text-stone-500 mt-1">Eksperimenter kan opprettes manuelt eller foreslås av AI-strategen. Aktivering skjer via Matrix.</p>
      </div>
    );
  }

  const statusOrder: Record<string, number> = { active: 0, planned: 1, completed: 2, archived: 3 };
  const sorted = [...experiments].sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const countByStatus = experiments.reduce((acc, e) => {
    acc[e.status] = (acc[e.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="space-y-4" data-testid="mc-experiments">
      <div className="flex items-center gap-3 text-[11px] text-stone-500">
        {countByStatus.active && <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />{countByStatus.active} aktive</span>}
        {countByStatus.planned && <span>{countByStatus.planned} planlagt</span>}
        {countByStatus.completed && <span>{countByStatus.completed} fullført</span>}
        {countByStatus.archived && <span>{countByStatus.archived} arkivert</span>}
      </div>

      <div className="space-y-2">
        {sorted.map((exp) => (
          <motion.div
            key={exp.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-3 px-4 py-3 bg-white border border-stone-200 rounded hover:border-stone-300 hover:shadow-sm transition-all cursor-pointer group"
            onClick={() => setSelectedExperiment(exp.id)}
            data-testid={`card-experiment-${exp.id}`}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-sm font-medium text-stone-900 truncate" data-testid={`text-exp-name-${exp.id}`}>{exp.name}</span>
                {statusBadge(exp.status)}
                {exp.createdBy === "ai" && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-600">
                    <Bot size={10} />
                    AI
                  </span>
                )}
                {exp.approvedBy && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-600">
                    <CheckCircle2 size={10} />
                    {exp.approvedBy === "matrix" ? "Matrix" : exp.approvedBy}
                  </span>
                )}
                {!exp.approvedBy && exp.status === "planned" && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-600">
                    <Clock size={10} />
                    Venter på Matrix
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500">
                {exp.description && <span className="truncate max-w-[300px]">{exp.description}</span>}
                {exp.platforms && exp.platforms.length > 0 && <span>{exp.platforms.join(", ")}</span>}
                {exp.goalMetric && <span>Mål: {goalMetricLabel(exp.goalMetric)}</span>}
                <span>{new Date(exp.createdAt).toLocaleDateString("nb-NO")}</span>
              </div>
            </div>
            <Eye size={14} className="text-stone-300 group-hover:text-stone-500 transition-colors flex-shrink-0" />
          </motion.div>
        ))}
      </div>
    </div>
  );
}

interface CrossMatrixData {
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

interface AdCreativeData {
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

interface TargetSuggestion {
  platform: string;
  spend: number;
  clicks: number;
  impressions: number;
  conversions: number;
  cpa: number;
  ctr: number;
  recommendation: string;
}

interface ExperimentListItem {
  id: string;
  name: string;
  status: string;
}

function platformColor(platform: string): string {
  const p = platform?.toLowerCase() || "";
  if (p.includes("meta") || p.includes("facebook")) return "bg-blue-100 text-blue-700";
  if (p.includes("google")) return "bg-red-50 text-red-600";
  if (p.includes("tiktok")) return "bg-purple-50 text-purple-700";
  return "bg-stone-100 text-stone-600";
}

function platformIcon(platform: string): string {
  const p = platform?.toLowerCase() || "";
  if (p.includes("meta") || p.includes("facebook")) return "Meta";
  if (p.includes("google")) return "Google";
  if (p.includes("tiktok")) return "TikTok";
  return platform;
}

function AnnonsetestSection({ days }: { days: number }) {
  const [selectedExperiment, setSelectedExperiment] = useState<string>("all");
  const [matrixView, setMatrixView] = useState<"matrix" | "creatives" | "targeting">("matrix");

  const { data: experiments } = useQuery<ExperimentListItem[]>({
    queryKey: ["mc-experiments-list"],
    queryFn: async () => {
      const all = await apiRequest<any[]>("/api/admin/experiments");
      return all.map((e: any) => ({ id: String(e.id), name: e.name, status: e.status }));
    },
  });

  const { data: matrixData, isLoading: matrixLoading } = useQuery<CrossMatrixData>({
    queryKey: ["mc-cross-matrix", days, selectedExperiment],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(days) });
      if (selectedExperiment && selectedExperiment !== "all") params.set("experimentId", selectedExperiment);
      return apiRequest<CrossMatrixData>(`/api/admin/marketing-center/cross-matrix?${params}`);
    },
    refetchInterval: 60000,
  });

  const { data: creativeData, isLoading: creativesLoading } = useQuery<AdCreativeData>({
    queryKey: ["mc-ad-creatives", days, selectedExperiment],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(days) });
      if (selectedExperiment && selectedExperiment !== "all") params.set("experimentId", selectedExperiment);
      return apiRequest<AdCreativeData>(`/api/admin/marketing-center/ad-creatives?${params}`);
    },
    refetchInterval: 60000,
  });

  const { data: targetData, isLoading: targetLoading } = useQuery<{ suggestions: TargetSuggestion[]; days: number }>({
    queryKey: ["mc-target-suggestions", days],
    queryFn: () => apiRequest(`/api/admin/marketing-center/target-suggestions?days=${days}`),
    refetchInterval: 60000,
  });

  const dailyTrends = matrixData?.timeSeries
    ? (() => {
        const byDate: Record<string, { visits: number; conversions: number; spend: number; revenue: number }> = {};
        for (const r of matrixData.timeSeries) {
          if (!byDate[r.date]) byDate[r.date] = { visits: 0, conversions: 0, spend: 0, revenue: 0 };
          byDate[r.date].visits += r.visits;
          byDate[r.date].conversions += r.conversions;
          byDate[r.date].spend += r.spend;
          byDate[r.date].revenue += r.revenue;
        }
        return Object.entries(byDate)
          .map(([date, d]) => ({
            date,
            ...d,
            cr: d.visits > 0 ? Math.round((d.conversions / d.visits) * 10000) / 100 : 0,
            cpa: d.conversions > 0 ? Math.round(d.spend / d.conversions) : 0,
          }))
          .sort((a, b) => a.date.localeCompare(b.date));
      })()
    : [];

  const maxConv = Math.max(...(dailyTrends.map(d => d.conversions) || [1]), 1);

  return (
    <div className="space-y-6" data-testid="mc-annonsetest">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMatrixView("matrix")}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              matrixView === "matrix" ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid="button-view-matrix"
          >
            Kryssmatrise
          </button>
          <button
            onClick={() => setMatrixView("creatives")}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              matrixView === "creatives" ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid="button-view-creatives"
          >
            Annonsekreativer
          </button>
          <button
            onClick={() => setMatrixView("targeting")}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              matrixView === "targeting" ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid="button-view-targeting"
          >
            Plattform-targeting
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Filter size={12} className="text-stone-400" />
          <Select value={selectedExperiment} onValueChange={setSelectedExperiment}>
            <SelectTrigger className="w-48 h-8 text-xs border-stone-300 bg-stone-50" data-testid="select-experiment-filter">
              <SelectValue placeholder="Alle eksperimenter" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle eksperimenter</SelectItem>
              {experiments?.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {matrixView === "matrix" && (
        <div className="space-y-6">
          {matrixLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
            </div>
          ) : selectedExperiment === "all" ? (
            <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded" data-testid="info-select-experiment">
              <Target size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-stone-700">Velg et eksperiment for å se kryssmatrise</p>
              <p className="text-xs text-stone-500 mt-1">Kryssmatrisen viser landingssider × annonsetyper med konverteringsdata</p>
            </div>
          ) : matrixData?.matrix && matrixData.matrix.length > 0 ? (
            <>
              {matrixData.winner && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded"
                  data-testid="panel-winner"
                >
                  <Trophy size={16} className="text-emerald-600 flex-shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-emerald-800">Vinner identifisert</p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      <span className="font-medium">{matrixData.winner.landingPage}</span> × <span className="font-medium">{matrixData.winner.adType}</span> — {matrixData.winner.conversionRate}% CR
                    </p>
                  </div>
                </motion.div>
              )}

              <div className="overflow-x-auto" data-testid="table-cross-matrix">
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="text-left py-3 px-3 font-medium">Landingsside</th>
                      <th className="text-left py-3 px-3 font-medium">Annonsetype</th>
                      <th className="text-right py-3 px-3 font-medium">Besøk</th>
                      <th className="text-right py-3 px-3 font-medium">Konv.</th>
                      <th className="text-right py-3 px-3 font-medium">CR</th>
                      <th className="text-right py-3 px-3 font-medium">Kostnad</th>
                      <th className="text-right py-3 px-3 font-medium">Omsetning</th>
                      <th className="text-right py-3 px-3 font-medium">CPA</th>
                      <th className="text-right py-3 px-3 font-medium">ROAS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matrixData.matrix.map((row, ri) =>
                      row.adTypes.map((at, ati) => {
                        const isWinner =
                          matrixData.winner?.landingPage === row.landingPage &&
                          matrixData.winner?.adType === at.adType;
                        return (
                          <tr
                            key={`${row.landingPage}-${at.adType}`}
                            className={`border-b border-stone-100 transition-colors ${
                              isWinner ? "bg-emerald-50/30" : "hover:bg-stone-50"
                            }`}
                            data-testid={`row-matrix-${ri}-${ati}`}
                          >
                            {ati === 0 ? (
                              <td
                                className="py-3 px-3 text-stone-800 font-medium max-w-[200px] truncate align-top"
                                rowSpan={row.adTypes.length}
                              >
                                {row.landingPage}
                              </td>
                            ) : null}
                            <td className="py-3 px-3 text-stone-600">
                              <span className="inline-flex items-center gap-1">
                                {isWinner && <Trophy size={10} className="text-emerald-600" />}
                                {at.adType}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-600">{fmt(at.visits)}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{fmt(at.conversions)}</td>
                            <td className="py-3 px-3 text-right">
                              <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${crColor(at.conversionRate)}`}>
                                {at.conversionRate}%
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatCurrency(at.spend)}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{formatCurrency(at.revenue)}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatCurrency(at.cpa)}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{at.roas}x</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {dailyTrends.length > 0 && (
                <div className="space-y-3" data-testid="panel-time-series">
                  <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                    <Activity size={12} />
                    Daglig trendutvikling
                  </h4>
                  <div className="bg-stone-50 border border-stone-200 rounded p-4">
                    <div className="flex items-end gap-[2px] h-24">
                      {dailyTrends.map((d, i) => (
                        <div
                          key={d.date}
                          className="flex-1 flex flex-col items-center group relative"
                          data-testid={`bar-trend-${i}`}
                        >
                          <div
                            className="w-full bg-[#D4AF37]/60 hover:bg-[#D4AF37] rounded-t transition-colors min-h-[2px]"
                            style={{ height: `${Math.max((d.conversions / maxConv) * 100, 2)}%` }}
                          />
                          <div className="absolute bottom-full mb-1 hidden group-hover:block bg-stone-800 text-white text-[9px] px-2 py-1 rounded whitespace-nowrap z-10">
                            {d.date}: {d.conversions} konv. — {d.cr}% CR — CPA {d.cpa} kr
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between mt-2">
                      <span className="text-[9px] text-stone-400">{dailyTrends[0]?.date}</span>
                      <span className="text-[9px] text-stone-400">{dailyTrends[dailyTrends.length - 1]?.date}</span>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-12" data-testid="empty-matrix">
              <Target size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen data for dette eksperimentet ennå</p>
              <p className="text-xs text-stone-500 mt-1">Resultater vil vises her når eksperimentet samler data</p>
            </div>
          )}
        </div>
      )}

      {matrixView === "creatives" && (
        <div className="space-y-4" data-testid="panel-creatives">
          {creativesLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
            </div>
          ) : creativeData?.creatives && creativeData.creatives.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]" data-testid="table-creatives">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500">
                    <th className="text-left py-3 px-3 font-medium">{selectedExperiment !== "all" ? "Annonsetype" : "Kampanje"}</th>
                    <th className="text-left py-3 px-3 font-medium">Plattform</th>
                    <th className="text-right py-3 px-3 font-medium">Kostnad</th>
                    <th className="text-right py-3 px-3 font-medium">Klikk</th>
                    <th className="text-right py-3 px-3 font-medium">Konv.</th>
                    <th className="text-right py-3 px-3 font-medium">CPA</th>
                    <th className="text-right py-3 px-3 font-medium">CTR</th>
                    {selectedExperiment !== "all" && <th className="text-right py-3 px-3 font-medium">ROAS</th>}
                  </tr>
                </thead>
                <tbody>
                  {creativeData.creatives.map((c, i) => (
                    <tr key={i} className="border-b border-stone-100 hover:bg-stone-50 transition-colors" data-testid={`row-creative-${i}`}>
                      <td className="py-3 px-3 text-stone-800 font-medium">{c.adType || c.campaignName || "Ukjent"}</td>
                      <td className="py-3 px-3">
                        {c.platform ? (
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-medium ${platformColor(c.platform)}`}>
                            {platformIcon(c.platform)}
                          </span>
                        ) : c.platforms && c.platforms.length > 0 ? (
                          <div className="flex gap-1 flex-wrap">
                            {c.platforms.map((p) => (
                              <span key={p} className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium ${platformColor(p)}`}>
                                {platformIcon(p)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-stone-400 text-[10px]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatCurrency(c.spend)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-stone-600">{fmt(c.clicks || c.visits || 0)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{fmt(c.conversions)}</td>
                      <td className="py-3 px-3 text-right">
                        <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                          c.cpa > 0 && c.cpa < 200 ? "bg-emerald-50 text-emerald-700" :
                          c.cpa > 500 ? "bg-red-50 text-red-600" :
                          "bg-stone-100 text-stone-600"
                        }`}>
                          {c.cpa > 0 ? `${formatCurrency(c.cpa)}` : "—"}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-stone-600">{c.ctr != null ? `${c.ctr}%` : c.conversionRate != null ? `${c.conversionRate}%` : "—"}</td>
                      {selectedExperiment !== "all" && (
                        <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{c.roas != null ? `${c.roas}x` : "—"}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-12" data-testid="empty-creatives">
              <Megaphone size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen annonsedata ennå</p>
              <p className="text-xs text-stone-500 mt-1">Data vises her når annonsekampanjer registrerer klikk og konverteringer</p>
            </div>
          )}
        </div>
      )}

      {matrixView === "targeting" && (
        <div className="space-y-6" data-testid="panel-targeting">
          {targetLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
            </div>
          ) : targetData?.suggestions && targetData.suggestions.length > 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {targetData.suggestions.map((s, i) => (
                  <motion.div
                    key={s.platform}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="bg-white border border-stone-200 rounded p-4 space-y-3"
                    data-testid={`card-platform-${i}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`inline-block px-2.5 py-1 rounded text-xs font-semibold ${platformColor(s.platform)}`}>
                        {platformIcon(s.platform)}
                      </span>
                      <span className={`text-[10px] font-medium px-2 py-0.5 rounded ${
                        s.cpa > 0 && s.cpa < 200 ? "bg-emerald-50 text-emerald-700" :
                        s.cpa > 500 ? "bg-red-50 text-red-600" :
                        s.cpa > 0 ? "bg-amber-50 text-amber-700" :
                        "bg-stone-100 text-stone-500"
                      }`}>
                        CPA: {s.cpa > 0 ? `${fmtCurrency(s.cpa)} kr` : "N/A"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <p className="text-stone-500">Kostnad</p>
                        <p className="text-stone-800 font-medium tabular-nums">{fmtCurrency(s.spend)} kr</p>
                      </div>
                      <div>
                        <p className="text-stone-500">Konverteringer</p>
                        <p className="text-stone-800 font-medium tabular-nums">{fmt(s.conversions)}</p>
                      </div>
                      <div>
                        <p className="text-stone-500">Klikk</p>
                        <p className="text-stone-800 font-medium tabular-nums">{fmt(s.clicks)}</p>
                      </div>
                      <div>
                        <p className="text-stone-500">CTR</p>
                        <p className="text-stone-800 font-medium tabular-nums">{s.ctr}%</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 bg-stone-50 rounded px-3 py-2">
                      <Lightbulb size={12} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                      <p className="text-[11px] text-stone-700">{s.recommendation}</p>
                    </div>
                  </motion.div>
                ))}
              </div>

              <div className="bg-amber-50/50 border border-amber-200/60 rounded px-4 py-3" data-testid="info-targeting-hypothesis">
                <div className="flex items-start gap-2">
                  <Info size={13} className="text-amber-600 mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="text-xs font-medium text-amber-800">Targeting-forslag er hypoteser</p>
                    <p className="text-[11px] text-amber-700 mt-0.5">
                      Forslagene over er basert på historiske data og vises som informasjon. Endringer i targeting og budsjett styres via MatrixCORE.
                    </p>
                  </div>
                </div>
              </div>

              {(() => {
                const anomalies: { platform: string; issue: string; severity: "warning" | "critical" }[] = [];
                for (const s of targetData.suggestions) {
                  if (s.cpa > 500 && s.conversions > 0) {
                    anomalies.push({ platform: s.platform, issue: `Høy CPA (${fmtCurrency(s.cpa)} kr) — bør optimaliseres`, severity: "warning" });
                  }
                  if (s.ctr < 0.5 && s.impressions > 1000) {
                    anomalies.push({ platform: s.platform, issue: `Svært lav CTR (${s.ctr}%) — kreativene engasjerer ikke`, severity: "critical" });
                  }
                  if (s.spend > 0 && s.conversions === 0) {
                    anomalies.push({ platform: s.platform, issue: `${fmtCurrency(s.spend)} kr brukt uten konverteringer`, severity: "critical" });
                  }
                }
                if (anomalies.length === 0) return null;
                return (
                  <div className="space-y-2" data-testid="panel-targeting-anomalies">
                    <h4 className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                      <AlertTriangle size={12} />
                      Anomali-deteksjon
                    </h4>
                    {anomalies.map((a, i) => (
                      <div
                        key={i}
                        className={`flex items-center gap-2 px-3 py-2 text-xs rounded ${
                          a.severity === "critical"
                            ? "bg-red-50 border border-red-200 text-red-800"
                            : "bg-amber-50 border border-amber-200 text-amber-800"
                        }`}
                        data-testid={`alert-targeting-${i}`}
                      >
                        <AlertTriangle size={12} className="flex-shrink-0" />
                        <span className="font-medium">{a.platform}:</span> {a.issue}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </>
          ) : (
            <div className="text-center py-12" data-testid="empty-targeting">
              <Globe size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen plattformdata ennå</p>
              <p className="text-xs text-stone-500 mt-1">Targeting-forslag vises her når annonsedata fra Meta, Google eller TikTok er tilgjengelig</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface ProductEconomicsData {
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
  notes: string | null;
}

interface CpaScalingData {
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

interface BudgetRecommendationData {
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

interface HypothesisItem {
  type: string;
  title: string;
  description: string;
  confidence: number;
  source: string;
}

interface InsightItem {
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

interface HypothesesData {
  hypotheses: HypothesisItem[];
  insights: InsightItem[];
  experimentId: string | null;
  days: number;
}

function BudgetSection({ days }: { days: number }) {
  const [insightSearch, setInsightSearch] = useState("");
  const [showAllInsights, setShowAllInsights] = useState(false);

  const { data: economics, isLoading: econLoading } = useQuery<ProductEconomicsData[]>({
    queryKey: ["product-economics"],
    queryFn: () => apiRequest<ProductEconomicsData[]>("/api/admin/product-economics"),
  });

  const { data: cpaData, isLoading: cpaLoading } = useQuery<CpaScalingData>({
    queryKey: ["mc-cpa-scaling", days],
    queryFn: () => apiRequest<CpaScalingData>(`/api/admin/marketing-center/cpa-scaling?days=${days}`),
    refetchInterval: 60000,
  });

  const { data: budgetData, isLoading: budgetLoading } = useQuery<BudgetRecommendationData>({
    queryKey: ["mc-budget-rec", days],
    queryFn: () => apiRequest<BudgetRecommendationData>(`/api/admin/marketing-center/budget-recommendation?days=${days}`),
    refetchInterval: 60000,
  });

  const { data: hypothesesData, isLoading: hypLoading } = useQuery<HypothesesData>({
    queryKey: ["mc-hypotheses", days],
    queryFn: () => apiRequest<HypothesesData>(`/api/admin/marketing-center/hypotheses?days=${days}`),
    refetchInterval: 60000,
  });

  const isLoading = econLoading || cpaLoading || budgetLoading || hypLoading;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  const pe = economics && economics.length > 0 ? economics[0] : null;

  const introNet = pe
    ? pe.introPrice - pe.shippingCostIntro - pe.cogsPerUnit - Math.round(pe.introPrice * pe.platformFeePercent / 100)
    : 0;
  const monthlyNet = pe
    ? pe.monthlyPrice - pe.shippingCostRecurring - pe.cogsPerUnit - Math.round(pe.monthlyPrice * pe.platformFeePercent / 100)
    : 0;
  const ltv6m = pe ? introNet + monthlyNet * Math.min(5, Math.max(0, pe.expectedRetentionMonths - 1)) : 0;
  const ltv12m = pe ? introNet + monthlyNet * Math.min(11, Math.max(0, pe.expectedRetentionMonths - 1)) : 0;

  const filteredInsights = hypothesesData?.insights?.filter((ins) => {
    if (!insightSearch) return true;
    const q = insightSearch.toLowerCase();
    return (
      ins.title?.toLowerCase().includes(q) ||
      ins.description?.toLowerCase().includes(q) ||
      ins.experimentName?.toLowerCase().includes(q) ||
      ins.insightType?.toLowerCase().includes(q)
    );
  }) || [];

  const displayedInsights = showAllInsights ? filteredInsights : filteredInsights.slice(0, 10);

  const insightTypeIcon = (type: string) => {
    switch (type) {
      case "winner": return <Trophy size={12} className="text-emerald-600" />;
      case "loser": return <XCircle size={12} className="text-red-500" />;
      case "anomaly": return <AlertTriangle size={12} className="text-amber-600" />;
      case "opportunity": return <Lightbulb size={12} className="text-blue-500" />;
      case "learning": return <BookOpen size={12} className="text-stone-500" />;
      default: return <Info size={12} className="text-stone-400" />;
    }
  };

  const insightTypeBg = (type: string) => {
    switch (type) {
      case "winner": return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "loser": return "bg-red-50 text-red-600 border-red-200";
      case "anomaly": return "bg-amber-50 text-amber-700 border-amber-200";
      case "opportunity": return "bg-blue-50 text-blue-600 border-blue-200";
      case "learning": return "bg-stone-50 text-stone-600 border-stone-200";
      default: return "bg-stone-50 text-stone-500 border-stone-200";
    }
  };

  const hypothesisTypeIcon = (type: string) => {
    switch (type) {
      case "confirmed": return <CheckCircle2 size={14} className="text-emerald-600" />;
      case "disproven": return <XCircle size={14} className="text-red-500" />;
      case "untested": return <Beaker size={14} className="text-blue-500" />;
      default: return <HelpCircle size={14} className="text-stone-400" />;
    }
  };

  const maxSpend = cpaData?.scalingCurve?.length
    ? Math.max(...cpaData.scalingCurve.map(s => s.spend), 1)
    : 1;
  const maxCpa = cpaData?.scalingCurve?.length
    ? Math.max(...cpaData.scalingCurve.map(s => Math.max(s.cpa, s.marginalCpa)), 1)
    : 1;

  return (
    <div className="space-y-8" data-testid="mc-budget-section">
      {pe && (
        <div data-testid="panel-product-economics">
          <div className="flex items-center gap-2 mb-4">
            <Package size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-semibold text-stone-800">Produktregnskap</h3>
            <span className="text-[10px] text-stone-400 ml-1">Redigering via Matrix</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-px bg-stone-200 border border-stone-200">
            {[
              { label: "Intropris", value: `${pe.introPrice} kr` },
              { label: "Månedspris", value: `${pe.monthlyPrice} kr` },
              { label: "Frakt (intro)", value: `${pe.shippingCostIntro} kr` },
              { label: "Frakt (løpende)", value: `${pe.shippingCostRecurring} kr` },
              { label: "COGS/enhet", value: `${pe.cogsPerUnit} kr` },
              { label: "Plattformavgift", value: `${pe.platformFeePercent}%` },
              { label: "Forventet retention", value: `${pe.expectedRetentionMonths} mnd` },
              { label: "Nettointro", value: `${introNet} kr`, highlight: true },
              { label: "Netto/mnd", value: `${monthlyNet} kr`, highlight: true },
              { label: "LTV 6 mnd", value: `${ltv6m} kr`, highlight: true },
              { label: "LTV 12 mnd", value: `${ltv12m} kr`, highlight: true },
              { label: "Break-even CPA", value: `${cpaData?.breakEvenCpa || ltv6m} kr`, highlight: true },
            ].map((item, i) => (
              <div key={i} className={`bg-white p-3 ${item.highlight ? "bg-amber-50/30" : ""}`} data-testid={`text-pe-${item.label.toLowerCase().replace(/[^a-z0-9]/g, "")}`}>
                <p className="text-[10px] text-stone-500 mb-0.5">{item.label}</p>
                <p className={`text-sm font-bold tabular-nums ${item.highlight ? "text-[#D4AF37]" : "text-stone-800"}`}>{item.value}</p>
              </div>
            ))}
          </div>
          {pe.notes && (
            <p className="text-[11px] text-stone-500 mt-2 italic">{pe.notes}</p>
          )}
        </div>
      )}

      {!pe && (
        <div className="text-center py-8 border border-dashed border-stone-300 rounded" data-testid="empty-product-economics">
          <Package size={24} className="text-stone-400 mx-auto mb-2" />
          <p className="text-sm text-stone-600 font-medium">Ingen produktregnskap konfigurert</p>
          <p className="text-xs text-stone-500 mt-1">Legg til produktregnskap via admin for å se LTV og break-even CPA</p>
        </div>
      )}

      {budgetData && (
        <div data-testid="panel-budget-recommendation">
          <div className="flex items-center gap-2 mb-4">
            <Banknote size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-semibold text-stone-800">Budsjettanbefaling</h3>
            <span className="text-[10px] text-stone-400 ml-1">Forslag — endring via Matrix</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            {[
              { label: "Daglig budsjett", value: `${fmtCurrency(budgetData.currentDailyBudget)} kr` },
              { label: "Ukentlig budsjett", value: `${fmtCurrency(budgetData.currentWeeklyBudget)} kr` },
              { label: "Nåværende CPA", value: `${fmtCurrency(budgetData.currentCpa)} kr` },
              { label: "ROAS", value: `${budgetData.roas}x` },
            ].map((item, i) => (
              <div key={i} className="bg-white border border-stone-200 p-3 rounded" data-testid={`card-budget-${i}`}>
                <p className="text-[10px] text-stone-500 mb-0.5">{item.label}</p>
                <p className="text-lg font-bold text-stone-800 tabular-nums">{item.value}</p>
              </div>
            ))}
          </div>
          <div className={`flex items-start gap-3 p-3 rounded border ${
            budgetData.recommendation.action === "increase"
              ? "bg-emerald-50 border-emerald-200"
              : budgetData.recommendation.action === "decrease"
              ? "bg-red-50 border-red-200"
              : "bg-stone-50 border-stone-200"
          }`} data-testid="panel-budget-action">
            {budgetData.recommendation.action === "increase" && <TrendingUp size={16} className="text-emerald-600 mt-0.5 flex-shrink-0" />}
            {budgetData.recommendation.action === "decrease" && <ArrowDownRight size={16} className="text-red-500 mt-0.5 flex-shrink-0" />}
            {budgetData.recommendation.action === "hold" && <Scale size={16} className="text-stone-500 mt-0.5 flex-shrink-0" />}
            <div>
              <p className="text-xs font-semibold text-stone-700 mb-0.5">
                {budgetData.recommendation.action === "increase" && "Anbefaler å øke budsjettet"}
                {budgetData.recommendation.action === "decrease" && "Anbefaler å redusere budsjettet"}
                {budgetData.recommendation.action === "hold" && "Behold nåværende budsjett"}
              </p>
              <p className="text-[11px] text-stone-600">{budgetData.recommendation.rationale}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 mt-3 text-[10px] text-stone-500">
            <span>Target CPA: <strong className="text-stone-700">{fmtCurrency(budgetData.targetCpa)} kr</strong></span>
            <span>Break-even CPA: <strong className="text-stone-700">{fmtCurrency(budgetData.breakEvenCpa)} kr</strong></span>
            <span>Totalt spend: <strong className="text-stone-700">{fmtCurrency(budgetData.totalSpend)} kr</strong></span>
            <span>Konv.: <strong className="text-stone-700">{fmt(budgetData.totalConversions)}</strong></span>
          </div>
        </div>
      )}

      {cpaData && cpaData.scalingCurve.length > 0 && (
        <div data-testid="panel-cpa-scaling">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-semibold text-stone-800">CPA-skaleringskurve</h3>
          </div>
          <div className="bg-white border border-stone-200 rounded p-4">
            <div className="flex items-end gap-1" style={{ height: 180 }} data-testid="chart-cpa-scaling">
              {cpaData.scalingCurve.map((point, i) => {
                const spendH = (point.spend / maxSpend) * 100;
                const cpaH = maxCpa > 0 ? (point.cpa / maxCpa) * 100 : 0;
                const margH = maxCpa > 0 ? (point.marginalCpa / maxCpa) * 100 : 0;
                const weekLabel = point.week.slice(5);
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1 group relative" data-testid={`bar-cpa-${i}`}>
                    <div className="w-full flex items-end gap-0.5" style={{ height: 140 }}>
                      <div
                        className="flex-1 bg-stone-200 rounded-t transition-all group-hover:bg-stone-300"
                        style={{ height: `${spendH}%`, minHeight: 2 }}
                        title={`Spend: ${fmtCurrency(point.spend)} kr`}
                      />
                      <div
                        className="flex-1 bg-[#D4AF37] rounded-t transition-all group-hover:bg-[#c9a432]"
                        style={{ height: `${cpaH}%`, minHeight: point.cpa > 0 ? 2 : 0 }}
                        title={`CPA: ${point.cpa} kr`}
                      />
                      <div
                        className="flex-1 bg-blue-400 rounded-t transition-all group-hover:bg-blue-500"
                        style={{ height: `${margH}%`, minHeight: point.marginalCpa > 0 ? 2 : 0 }}
                        title={`Marginal CPA: ${point.marginalCpa} kr`}
                      />
                    </div>
                    <span className="text-[9px] text-stone-400 tabular-nums">{weekLabel}</span>
                    <div className="absolute bottom-full mb-2 bg-stone-900 text-white text-[10px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-10">
                      <div>Spend: {fmtCurrency(point.spend)} kr</div>
                      <div>CPA: {point.cpa} kr</div>
                      <div>Marginal CPA: {point.marginalCpa} kr</div>
                      <div>Konv.: {point.conversions}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-4 mt-3 text-[10px] text-stone-500">
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-stone-200 rounded" /> Spend</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-[#D4AF37] rounded" /> CPA</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-blue-400 rounded" /> Marginal CPA</span>
              {cpaData.breakEvenCpa > 0 && (
                <span className="ml-auto">Break-even CPA: <strong className="text-red-500">{cpaData.breakEvenCpa} kr</strong></span>
              )}
              {cpaData.targetCpa > 0 && (
                <span>Target CPA: <strong className="text-emerald-600">{cpaData.targetCpa} kr</strong></span>
              )}
            </div>
          </div>
        </div>
      )}

      {cpaData && cpaData.scalingCurve.length === 0 && (
        <div className="text-center py-8 border border-dashed border-stone-300 rounded" data-testid="empty-cpa-scaling">
          <TrendingUp size={24} className="text-stone-400 mx-auto mb-2" />
          <p className="text-sm text-stone-600 font-medium">Ingen CPA-data tilgjengelig</p>
          <p className="text-xs text-stone-500 mt-1">Annonseutgifter vil generere CPA-skaleringskurven</p>
        </div>
      )}

      <div data-testid="panel-learning-bank">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <BookOpen size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-semibold text-stone-800">Læringsbank</h3>
            <span className="text-[10px] text-stone-400">({filteredInsights.length} innsikter)</span>
          </div>
          <div className="relative w-64">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
            <Input
              placeholder="Søk i innsikter..."
              value={insightSearch}
              onChange={(e) => setInsightSearch(e.target.value)}
              className="h-8 text-xs pl-8 border-stone-300"
              data-testid="input-insight-search"
            />
          </div>
        </div>

        {displayedInsights.length === 0 && (
          <div className="text-center py-8 border border-dashed border-stone-300 rounded" data-testid="empty-learning-bank">
            <BookOpen size={24} className="text-stone-400 mx-auto mb-2" />
            <p className="text-sm text-stone-600 font-medium">
              {insightSearch ? "Ingen innsikter matcher søket" : "Ingen innsikter ennå"}
            </p>
            <p className="text-xs text-stone-500 mt-1">Innsikter genereres automatisk fra fullførte eksperimenter</p>
          </div>
        )}

        {displayedInsights.length > 0 && (
          <div className="space-y-2">
            {displayedInsights.map((ins, i) => (
              <motion.div
                key={ins.id || i}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
                className={`flex items-start gap-3 p-3 rounded border ${insightTypeBg(ins.insightType)}`}
                data-testid={`card-insight-${i}`}
              >
                <div className="mt-0.5 flex-shrink-0">{insightTypeIcon(ins.insightType)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-xs font-semibold truncate">{ins.title}</span>
                    {ins.confidence != null && (
                      <span className="text-[9px] bg-white/60 px-1 py-0.5 rounded tabular-nums flex-shrink-0">
                        {Math.round(ins.confidence * 100)}% konfidens
                      </span>
                    )}
                  </div>
                  {ins.description && (
                    <p className="text-[11px] opacity-80 line-clamp-2">{ins.description}</p>
                  )}
                  <div className="flex items-center gap-3 mt-1.5">
                    {ins.experimentName && (
                      <span className="text-[9px] opacity-60">Eksperiment: {ins.experimentName}</span>
                    )}
                    {ins.actionRecommendation && (
                      <span className="text-[9px] font-medium flex items-center gap-0.5">
                        <ArrowRight size={8} /> {ins.actionRecommendation}
                      </span>
                    )}
                  </div>
                </div>
                <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${insightTypeBg(ins.insightType)}`}>
                  {ins.insightType}
                </span>
              </motion.div>
            ))}
            {filteredInsights.length > 10 && !showAllInsights && (
              <button
                onClick={() => setShowAllInsights(true)}
                className="w-full text-center py-2 text-xs text-[#D4AF37] hover:text-[#c9a432] font-medium"
                data-testid="button-show-all-insights"
              >
                Vis alle {filteredInsights.length} innsikter
              </button>
            )}
          </div>
        )}
      </div>

      {hypothesesData && hypothesesData.hypotheses.length > 0 && (
        <div data-testid="panel-hypotheses">
          <div className="flex items-center gap-2 mb-4">
            <Beaker size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-semibold text-stone-800">Hypoteser</h3>
            <span className="text-[10px] text-stone-400">Auto-generert fra datamønstre</span>
          </div>
          <div className="space-y-2">
            {hypothesesData.hypotheses.map((hyp, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
                className="flex items-start gap-3 p-3 bg-white border border-stone-200 rounded hover:border-stone-300 transition-colors"
                data-testid={`card-hypothesis-${i}`}
              >
                <div className="mt-0.5 flex-shrink-0">{hypothesisTypeIcon(hyp.type)}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-stone-800 mb-0.5">{hyp.title}</p>
                  <p className="text-[11px] text-stone-600">{hyp.description}</p>
                  <div className="flex items-center gap-3 mt-1.5 text-[9px] text-stone-400">
                    <span>Konfidens: {Math.round(hyp.confidence * 100)}%</span>
                    <span>Kilde: {hyp.source}</span>
                  </div>
                </div>
                <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${
                  hyp.type === "confirmed" ? "bg-emerald-50 text-emerald-700" :
                  hyp.type === "disproven" ? "bg-red-50 text-red-600" :
                  "bg-blue-50 text-blue-600"
                }`} data-testid={`badge-hypothesis-type-${i}`}>
                  {hyp.type === "confirmed" ? "Bekreftet" : hyp.type === "disproven" ? "Avkreftet" : "Utestet"}
                </span>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {hypothesesData && hypothesesData.hypotheses.length === 0 && (
        <div className="text-center py-8 border border-dashed border-stone-300 rounded" data-testid="empty-hypotheses">
          <Beaker size={24} className="text-stone-400 mx-auto mb-2" />
          <p className="text-sm text-stone-600 font-medium">Ingen hypoteser generert</p>
          <p className="text-xs text-stone-500 mt-1">Hypoteser genereres automatisk basert på eksperiment-resultater og datamønstre</p>
        </div>
      )}
    </div>
  );
}

interface AIProposal {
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

interface ResearchLogEntry {
  id: string;
  researchDate: string;
  topicsSearched: string[];
  findingsSummary: string;
  newKnowledgeEntries: number;
  sourcesChecked: any;
  createdAt: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const proposalStatusConfig: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  draft: { label: "Utkast", color: "text-stone-600", bg: "bg-stone-100", icon: FileText },
  proposed: { label: "Sendt til Matrix", color: "text-blue-700", bg: "bg-blue-50", icon: Send },
  approved: { label: "Godkjent", color: "text-emerald-700", bg: "bg-emerald-50", icon: CheckCircle2 },
  rejected: { label: "Avvist", color: "text-red-600", bg: "bg-red-50", icon: XCircle },
  superseded: { label: "Erstattet", color: "text-stone-500", bg: "bg-stone-50", icon: Archive },
};

const priorityConfig: Record<string, { label: string; color: string; bg: string }> = {
  low: { label: "Lav", color: "text-stone-600", bg: "bg-stone-100" },
  medium: { label: "Medium", color: "text-blue-700", bg: "bg-blue-50" },
  high: { label: "Høy", color: "text-amber-700", bg: "bg-amber-50" },
  critical: { label: "Kritisk", color: "text-red-700", bg: "bg-red-50" },
};

const proposalTypeLabels: Record<string, string> = {
  new_experiment: "Nytt eksperiment",
  budget_change: "Budsjettendring",
  new_landing_page: "Ny landingsside",
  new_article: "Ny artikkel",
  targeting_change: "Targeting-endring",
  creative_test: "Kreativ test",
};

function AIStrategSection() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"proposals" | "chat" | "research">("proposals");
  const [expandedProposal, setExpandedProposal] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const { data: proposals, isLoading: proposalsLoading } = useQuery<AIProposal[]>({
    queryKey: ["ai-proposals"],
    queryFn: () => apiRequest<AIProposal[]>("/api/admin/marketing/ai-proposals"),
    refetchInterval: 60000,
  });

  const { data: researchLogs, isLoading: researchLoading } = useQuery<ResearchLogEntry[]>({
    queryKey: ["research-log"],
    queryFn: () => apiRequest<ResearchLogEntry[]>("/api/admin/marketing/research-log"),
  });

  const analyzeMutation = useMutation({
    mutationFn: () => apiRequest<any>("/api/admin/marketing/ai/analyze-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["research-log"] });
    },
  });

  const researchMutation = useMutation({
    mutationFn: () => apiRequest<any>("/api/admin/marketing/ai/research-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["research-log"] });
    },
  });

  const chatMutation = useMutation({
    mutationFn: (payload: { message: string; history: ChatMessage[] }) =>
      apiRequest<{ reply: string }>("/api/admin/marketing/ai/chat", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      }),
    onSuccess: (data) => {
      setChatHistory((prev) => [...prev, { role: "assistant", content: data.reply }]);
    },
  });

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory]);

  const handleSendChat = () => {
    if (!chatInput.trim()) return;
    const userMsg: ChatMessage = { role: "user", content: chatInput.trim() };
    const newHistory = [...chatHistory, userMsg];
    setChatHistory(newHistory);
    setChatInput("");
    chatMutation.mutate({ message: userMsg.content, history: newHistory.slice(0, -1) });
  };

  const pendingCount = proposals?.filter((p) => p.status === "proposed").length || 0;
  const lastAnalysis = researchLogs?.[0]?.createdAt;

  const tabs = [
    { id: "proposals" as const, label: "AI-forslag", icon: Sparkles, badge: pendingCount > 0 ? pendingCount : undefined },
    { id: "chat" as const, label: "Chat", icon: MessageSquare },
    { id: "research" as const, label: "Research-logg", icon: Search },
  ];

  return (
    <div className="space-y-6" data-testid="mc-ai-strateg">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs text-stone-500" data-testid="text-ai-status">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>AI-strateg aktiv</span>
          </div>
          {lastAnalysis && (
            <span className="text-[10px] text-stone-400 flex items-center gap-1" data-testid="text-last-analysis">
              <Clock size={10} />
              Siste analyse: {new Date(lastAnalysis).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
          {pendingCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded" data-testid="badge-pending-proposals">
              <AlertTriangle size={10} />
              {pendingCount} ventende forslag
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-8 border-stone-300"
            onClick={() => analyzeMutation.mutate()}
            disabled={analyzeMutation.isPending}
            data-testid="button-analyze-now"
          >
            {analyzeMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1" /> : <Zap size={12} className="mr-1" />}
            Kjør analyse nå
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-8 border-stone-300"
            onClick={() => researchMutation.mutate()}
            disabled={researchMutation.isPending}
            data-testid="button-research-now"
          >
            {researchMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1" /> : <Search size={12} className="mr-1" />}
            Kjør research nå
          </Button>
        </div>
      </div>

      {(analyzeMutation.isSuccess || researchMutation.isSuccess) && (
        <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded" data-testid="alert-ai-success">
          <CheckCircle2 size={12} />
          {analyzeMutation.isSuccess && analyzeMutation.data?.message}
          {researchMutation.isSuccess && researchMutation.data?.message}
        </div>
      )}

      {(analyzeMutation.isError || researchMutation.isError) && (
        <div className="flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded" data-testid="alert-ai-error">
          <XCircle size={12} />
          {(analyzeMutation.error as any)?.message || (researchMutation.error as any)?.message || "Noe gikk galt"}
        </div>
      )}

      <div className="flex items-center gap-0 border-b border-stone-200">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-all ${
              activeTab === tab.id
                ? "border-[#D4AF37] text-[#D4AF37]"
                : "border-transparent text-stone-500 hover:text-stone-700"
            }`}
            data-testid={`button-ai-tab-${tab.id}`}
          >
            <tab.icon size={12} />
            {tab.label}
            {tab.badge && (
              <span className="ml-1 px-1.5 py-0.5 text-[9px] font-bold bg-amber-100 text-amber-800 rounded-full">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab === "proposals" && (
        <div className="space-y-3" data-testid="panel-ai-proposals">
          {proposalsLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
            </div>
          ) : !proposals || proposals.length === 0 ? (
            <div className="text-center py-16" data-testid="empty-ai-proposals">
              <Sparkles size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen AI-forslag ennå</p>
              <p className="text-xs text-stone-500 mt-1">Kjør en analyse for å generere forslag fra AI-strategen</p>
            </div>
          ) : (
            proposals.map((proposal, idx) => {
              const statusCfg = proposalStatusConfig[proposal.status] || proposalStatusConfig.draft;
              const priorityCfg = priorityConfig[proposal.priority] || priorityConfig.medium;
              const isExpanded = expandedProposal === proposal.id;
              const StatusIcon = statusCfg.icon;

              return (
                <motion.div
                  key={proposal.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.03 }}
                  className="border border-stone-200 rounded bg-white overflow-hidden"
                  data-testid={`card-proposal-${idx}`}
                >
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-stone-50 transition-colors"
                    onClick={() => setExpandedProposal(isExpanded ? null : proposal.id)}
                    data-testid={`button-expand-proposal-${idx}`}
                  >
                    <div className={`w-7 h-7 flex items-center justify-center rounded ${statusCfg.bg}`}>
                      <StatusIcon size={13} className={statusCfg.color} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-stone-800 truncate" data-testid={`text-proposal-title-${idx}`}>
                          {proposal.title}
                        </p>
                        <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-semibold rounded ${statusCfg.bg} ${statusCfg.color}`} data-testid={`badge-proposal-status-${idx}`}>
                          {statusCfg.label}
                        </span>
                        <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-semibold rounded ${priorityCfg.bg} ${priorityCfg.color}`} data-testid={`badge-proposal-priority-${idx}`}>
                          {priorityCfg.label}
                        </span>
                      </div>
                      <p className="text-[10px] text-stone-500 mt-0.5">
                        {proposalTypeLabels[proposal.proposalType] || proposal.proposalType} · {new Date(proposal.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                        {proposal.proposedBy && ` · av ${proposal.proposedBy}`}
                      </p>
                    </div>
                    {isExpanded ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 border-t border-stone-100 bg-stone-50/50 space-y-3 pt-3">
                      <div>
                        <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Begrunnelse</p>
                        <p className="text-xs text-stone-700 leading-relaxed" data-testid={`text-proposal-rationale-${idx}`}>
                          {proposal.rationale}
                        </p>
                      </div>

                      {proposal.proposedAction && Object.keys(proposal.proposedAction).length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Foreslått handling</p>
                          <pre className="text-[10px] text-stone-600 bg-white p-2 rounded border border-stone-200 overflow-x-auto" data-testid={`text-proposal-action-${idx}`}>
                            {JSON.stringify(proposal.proposedAction, null, 2)}
                          </pre>
                        </div>
                      )}

                      {proposal.supportingEvidence && (
                        <div>
                          <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Underbyggende bevis</p>
                          <pre className="text-[10px] text-stone-600 bg-white p-2 rounded border border-stone-200 overflow-x-auto">
                            {JSON.stringify(proposal.supportingEvidence, null, 2)}
                          </pre>
                        </div>
                      )}

                      {proposal.feedback && (
                        <div>
                          <p className="text-[10px] font-medium text-stone-500 uppercase tracking-wider mb-1">Tilbakemelding</p>
                          <p className="text-xs text-stone-700 bg-white p-2 rounded border border-stone-200" data-testid={`text-proposal-feedback-${idx}`}>
                            {proposal.feedback}
                          </p>
                        </div>
                      )}

                      {proposal.reviewedBy && (
                        <p className="text-[10px] text-stone-400">
                          Vurdert av {proposal.reviewedBy} {proposal.reviewedAt && `· ${new Date(proposal.reviewedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}
                        </p>
                      )}

                      {proposal.implementedExperimentId && (
                        <div className="flex items-center gap-1 text-[10px] text-emerald-700">
                          <CheckCircle2 size={10} />
                          Implementert som eksperiment #{proposal.implementedExperimentId}
                        </div>
                      )}

                      <div className="pt-1 text-[10px] text-stone-400 italic">
                        Godkjennelse og aktivering styres fra MatrixCORE
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })
          )}
        </div>
      )}

      {activeTab === "chat" && (
        <div className="space-y-0" data-testid="panel-ai-chat">
          <div className="border border-stone-200 rounded bg-white overflow-hidden">
            <div className="h-[400px] overflow-y-auto p-4 space-y-3" data-testid="panel-chat-messages">
              {chatHistory.length === 0 && (
                <div className="text-center py-16">
                  <Brain size={28} className="text-stone-300 mx-auto mb-3" />
                  <p className="text-sm text-stone-500 font-medium">Diskuter strategi med AI-en</p>
                  <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
                    AI-strategen har tilgang til all data og hele kunnskapsbasen. Still spørsmål, be om analyser, eller diskuter strategiske valg.
                  </p>
                  <div className="flex flex-wrap gap-2 justify-center mt-4">
                    {["Hva er våre beste landingssider?", "Foreslå neste eksperiment", "Analyser CPA-trenden siste 30 dager"].map((suggestion) => (
                      <button
                        key={suggestion}
                        onClick={() => {
                          setChatInput(suggestion);
                        }}
                        className="text-[10px] px-2.5 py-1.5 bg-stone-100 text-stone-600 rounded hover:bg-stone-200 transition-colors"
                        data-testid={`button-chat-suggestion-${suggestion.slice(0, 20).replace(/\s/g, "-")}`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chatHistory.map((msg, i) => (
                <div
                  key={i}
                  className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                  data-testid={`chat-msg-${msg.role}-${i}`}
                >
                  {msg.role === "assistant" && (
                    <div className="w-6 h-6 rounded bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Brain size={12} className="text-[#D4AF37]" />
                    </div>
                  )}
                  <div
                    className={`max-w-[80%] px-3 py-2 rounded-lg text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "bg-stone-800 text-white"
                        : "bg-stone-100 text-stone-700"
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>
                  {msg.role === "user" && (
                    <div className="w-6 h-6 rounded bg-stone-200 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <User size={12} className="text-stone-600" />
                    </div>
                  )}
                </div>
              ))}

              {chatMutation.isPending && (
                <div className="flex gap-2 justify-start">
                  <div className="w-6 h-6 rounded bg-[#D4AF37]/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Brain size={12} className="text-[#D4AF37]" />
                  </div>
                  <div className="px-3 py-2 bg-stone-100 rounded-lg">
                    <Loader2 size={14} className="animate-spin text-stone-400" />
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            <div className="border-t border-stone-200 p-3 flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSendChat()}
                placeholder="Still et spørsmål til AI-strategen..."
                className="flex-1 text-xs px-3 py-2 border border-stone-200 rounded bg-white focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/50 focus:border-[#D4AF37]"
                disabled={chatMutation.isPending}
                data-testid="input-ai-chat"
              />
              <Button
                size="sm"
                className="h-8 px-3 bg-stone-800 hover:bg-stone-700 text-white"
                onClick={handleSendChat}
                disabled={!chatInput.trim() || chatMutation.isPending}
                data-testid="button-send-chat"
              >
                <Send size={12} />
              </Button>
            </div>
          </div>

          {chatMutation.isError && (
            <div className="flex items-center gap-2 px-3 py-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded mt-2" data-testid="alert-chat-error">
              <XCircle size={12} />
              Chat feilet: {(chatMutation.error as any)?.message || "Noe gikk galt"}
            </div>
          )}
        </div>
      )}

      {activeTab === "research" && (
        <div className="space-y-3" data-testid="panel-research-log">
          {researchLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
            </div>
          ) : !researchLogs || researchLogs.length === 0 ? (
            <div className="text-center py-16" data-testid="empty-research-log">
              <Search size={24} className="text-stone-400 mx-auto mb-3" />
              <p className="text-sm text-stone-600 font-medium">Ingen research-logg ennå</p>
              <p className="text-xs text-stone-500 mt-1">Kjør research for å starte datainnsamling</p>
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-4 top-0 bottom-0 w-px bg-stone-200" />
              {researchLogs.map((log, idx) => (
                <motion.div
                  key={log.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  className="relative pl-10 pb-6"
                  data-testid={`card-research-${idx}`}
                >
                  <div className="absolute left-2.5 top-1 w-3 h-3 rounded-full bg-white border-2 border-[#D4AF37]" />
                  <div className="border border-stone-200 rounded bg-white p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-stone-800" data-testid={`text-research-date-${idx}`}>
                        {new Date(log.researchDate || log.createdAt).toLocaleDateString("nb-NO", {
                          weekday: "long",
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                      <span className="text-[10px] text-stone-400">
                        {log.newKnowledgeEntries} nye oppføringer
                      </span>
                    </div>

                    <p className="text-xs text-stone-600 leading-relaxed" data-testid={`text-research-summary-${idx}`}>
                      {log.findingsSummary}
                    </p>

                    {log.topicsSearched && log.topicsSearched.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {log.topicsSearched.map((topic, ti) => (
                          <span key={ti} className="text-[9px] px-1.5 py-0.5 bg-stone-100 text-stone-500 rounded">
                            {topic}
                          </span>
                        ))}
                      </div>
                    )}

                    {log.sourcesChecked && Array.isArray(log.sourcesChecked) && log.sourcesChecked.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[10px] font-medium text-stone-500 mb-1">Kilder sjekket:</p>
                        <div className="space-y-0.5">
                          {(log.sourcesChecked as any[]).slice(0, 5).map((src: any, si: number) => (
                            <div key={si} className="flex items-center gap-1 text-[10px]">
                              {src.relevant ? (
                                <CheckCircle2 size={9} className="text-emerald-500" />
                              ) : (
                                <XCircle size={9} className="text-stone-300" />
                              )}
                              <span className={src.relevant ? "text-stone-700" : "text-stone-400"}>
                                {src.title || src.url}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PlaceholderSection({ title, description }: { title: string; description: string }) {
  return (
    <div className="text-center py-16" data-testid={`placeholder-${title.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="w-12 h-12 bg-stone-100 flex items-center justify-center mx-auto mb-4 rounded">
        <Clock size={20} className="text-stone-400" />
      </div>
      <h3 className="text-sm font-semibold text-stone-700 mb-1">{title}</h3>
      <p className="text-xs text-stone-500 max-w-md mx-auto">{description}</p>
    </div>
  );
}

interface KBEntry {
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

const KB_CATEGORIES: { value: string; label: string; icon: any; color: string }[] = [
  { value: "experiment_result", label: "Eksperiment-resultat", icon: FlaskConical, color: "bg-blue-50 text-blue-700 border-blue-200" },
  { value: "market_trend", label: "Markedstrend", icon: TrendingUp, color: "bg-purple-50 text-purple-700 border-purple-200" },
  { value: "best_practice", label: "Beste praksis", icon: CheckCircle2, color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  { value: "platform_update", label: "Plattformoppdatering", icon: RefreshCw, color: "bg-orange-50 text-orange-700 border-orange-200" },
  { value: "internal_learning", label: "Intern læring", icon: Lightbulb, color: "bg-amber-50 text-amber-700 border-amber-200" },
  { value: "competitor_insight", label: "Konkurrent-innsikt", icon: Eye, color: "bg-red-50 text-red-700 border-red-200" },
  { value: "hypothesis", label: "Hypotese", icon: Beaker, color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  { value: "theory", label: "Teori", icon: Brain, color: "bg-teal-50 text-teal-700 border-teal-200" },
];

const KB_SOURCES = ["internal_data", "web_research", "manual", "ai_analysis"];
const HYPOTHESIS_STATUSES = ["untested", "testing", "confirmed", "disproven", "inconclusive"];

function getCategoryMeta(cat: string) {
  return KB_CATEGORIES.find(c => c.value === cat) || KB_CATEGORIES[0];
}

function hypothesisStatusBadge(status: string | null) {
  if (!status) return null;
  const map: Record<string, string> = {
    untested: "bg-stone-100 text-stone-600",
    testing: "bg-blue-50 text-blue-700",
    confirmed: "bg-emerald-50 text-emerald-700",
    disproven: "bg-red-50 text-red-600",
    inconclusive: "bg-amber-50 text-amber-700",
  };
  const labels: Record<string, string> = {
    untested: "Ikke testet",
    testing: "Under testing",
    confirmed: "Bekreftet",
    disproven: "Motbevist",
    inconclusive: "Uavklart",
  };
  return (
    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${map[status] || "bg-stone-100 text-stone-500"}`}>
      {labels[status] || status}
    </span>
  );
}

function KnowledgeBaseSection() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [showInactive, setShowInactive] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<KBEntry | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState<KBEntry | null>(null);
  const [commentText, setCommentText] = useState("");

  const [newEntry, setNewEntry] = useState({
    category: "internal_learning",
    title: "",
    content: "",
    source: "manual",
    sourceUrl: "",
    tags: "",
    confidence: 0.7,
    hypothesisStatus: "",
  });

  const isSearching = searchQuery.trim().length >= 2;

  const { data: entries = [], isLoading } = useQuery<KBEntry[]>({
    queryKey: ["kb-entries", categoryFilter, showInactive],
    queryFn: () => {
      const params = new URLSearchParams();
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (showInactive) params.set("active", "false");
      return apiRequest<KBEntry[]>(`/api/admin/marketing/knowledge-base?${params}`);
    },
    enabled: !isSearching,
  });

  const { data: searchResults = [], isLoading: isSearchLoading } = useQuery<KBEntry[]>({
    queryKey: ["kb-search", searchQuery],
    queryFn: () => apiRequest<KBEntry[]>(`/api/admin/marketing/knowledge-base/search?q=${encodeURIComponent(searchQuery.trim())}`),
    enabled: isSearching,
  });

  const displayEntries = isSearching ? searchResults : entries;

  const filteredEntries = useMemo(() => {
    let result = displayEntries;
    if (sourceFilter !== "all") {
      result = result.filter(e => e.source === sourceFilter);
    }
    return result;
  }, [displayEntries, sourceFilter]);

  const groupedEntries = useMemo(() => {
    const groups: Record<string, KBEntry[]> = {};
    for (const entry of filteredEntries) {
      const cat = entry.category;
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(entry);
    }
    return groups;
  }, [filteredEntries]);

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("/api/admin/marketing/knowledge-base", {
      method: "POST",
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kb-entries"] });
      setShowAddForm(false);
      setNewEntry({ category: "internal_learning", title: "", content: "", source: "manual", sourceUrl: "", tags: "", confidence: 0.7, hypothesisStatus: "" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => apiRequest(`/api/admin/marketing/knowledge-base/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kb-entries"] });
      queryClient.invalidateQueries({ queryKey: ["kb-search"] });
      setEditingEntry(null);
      setSelectedEntry(null);
    },
  });

  const handleCreate = () => {
    const tags = newEntry.tags.split(",").map(t => t.trim()).filter(Boolean);
    createMutation.mutate({
      ...newEntry,
      tags,
      sourceUrl: newEntry.sourceUrl || null,
      hypothesisStatus: newEntry.hypothesisStatus || null,
    });
  };

  const handleExport = (format: "json" | "markdown") => {
    const data = filteredEntries;
    let content: string;
    let filename: string;
    let mimeType: string;

    if (format === "json") {
      content = JSON.stringify(data, null, 2);
      filename = `kunnskapsbase-${new Date().toISOString().slice(0, 10)}.json`;
      mimeType = "application/json";
    } else {
      content = data.map(e => {
        const cat = getCategoryMeta(e.category);
        return `## ${e.title}\n\n**Kategori:** ${cat.label}\n**Kilde:** ${e.source}\n**Konfidens:** ${Math.round(e.confidence * 100)}%\n**Opprettet:** ${new Date(e.createdAt).toLocaleDateString("nb-NO")}\n${e.tags.length > 0 ? `**Tags:** ${e.tags.join(", ")}\n` : ""}\n${e.content}\n\n---\n`;
      }).join("\n");
      filename = `kunnskapsbase-${new Date().toISOString().slice(0, 10)}.md`;
      mimeType = "text/markdown";
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (selectedEntry) {
    const cat = getCategoryMeta(selectedEntry.category);
    const CatIcon = cat.icon;
    const isEditing = editingEntry?.id === selectedEntry.id;

    return (
      <div className="space-y-4" data-testid="kb-detail-view">
        <button
          onClick={() => { setSelectedEntry(null); setEditingEntry(null); }}
          className="flex items-center gap-1 text-xs text-stone-500 hover:text-stone-700 transition-colors"
          data-testid="button-kb-back"
        >
          <ArrowLeft size={12} />
          Tilbake til kunnskapsbasen
        </button>

        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="p-5 border-b border-stone-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded border ${cat.color}`}>
                    <CatIcon size={10} />
                    {cat.label}
                  </span>
                  {selectedEntry.hypothesisStatus && hypothesisStatusBadge(selectedEntry.hypothesisStatus)}
                  {!selectedEntry.isActive && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">Deaktivert</span>
                  )}
                  {selectedEntry.supersededBy && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 flex items-center gap-0.5">
                      <History size={8} />
                      Erstattet
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold text-stone-900" data-testid="text-kb-detail-title">{selectedEntry.title}</h3>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingEntry(isEditing ? null : selectedEntry)}
                  className="h-7 px-2 text-xs"
                  data-testid="button-kb-edit"
                >
                  <Edit3 size={12} className="mr-1" />
                  {isEditing ? "Avbryt" : "Rediger"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => updateMutation.mutate({ id: selectedEntry.id, data: { isActive: !selectedEntry.isActive } })}
                  className="h-7 px-2 text-xs"
                  data-testid="button-kb-toggle-active"
                >
                  {selectedEntry.isActive ? <Archive size={12} className="mr-1" /> : <CheckCircle2 size={12} className="mr-1" />}
                  {selectedEntry.isActive ? "Deaktiver" : "Aktiver"}
                </Button>
              </div>
            </div>
          </div>

          {isEditing ? (
            <div className="p-5 space-y-3">
              <div>
                <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Tittel</label>
                <Input
                  value={editingEntry.title}
                  onChange={(e) => setEditingEntry({ ...editingEntry, title: e.target.value })}
                  className="mt-1 text-sm"
                  data-testid="input-kb-edit-title"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Innhold</label>
                <Textarea
                  value={editingEntry.content}
                  onChange={(e) => setEditingEntry({ ...editingEntry, content: e.target.value })}
                  rows={8}
                  className="mt-1 text-sm"
                  data-testid="input-kb-edit-content"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kategori</label>
                  <Select value={editingEntry.category} onValueChange={(v) => setEditingEntry({ ...editingEntry, category: v })}>
                    <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-edit-category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KB_CATEGORIES.map(c => (
                        <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Konfidens</label>
                  <Input
                    type="number"
                    min={0}
                    max={1}
                    step={0.1}
                    value={editingEntry.confidence}
                    onChange={(e) => setEditingEntry({ ...editingEntry, confidence: parseFloat(e.target.value) || 0 })}
                    className="mt-1 h-8 text-xs"
                    data-testid="input-kb-edit-confidence"
                  />
                </div>
              </div>
              {(editingEntry.category === "hypothesis" || editingEntry.category === "theory") && (
                <div>
                  <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Hypotese-status</label>
                  <Select value={editingEntry.hypothesisStatus || ""} onValueChange={(v) => setEditingEntry({ ...editingEntry, hypothesisStatus: v || null })}>
                    <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-edit-hypothesis">
                      <SelectValue placeholder="Velg status" />
                    </SelectTrigger>
                    <SelectContent>
                      {HYPOTHESIS_STATUSES.map(s => (
                        <SelectItem key={s} value={s}>{s === "untested" ? "Ikke testet" : s === "testing" ? "Under testing" : s === "confirmed" ? "Bekreftet" : s === "disproven" ? "Motbevist" : "Uavklart"}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => setEditingEntry(null)} className="h-8 text-xs" data-testid="button-kb-edit-cancel">
                  Avbryt
                </Button>
                <Button
                  size="sm"
                  onClick={() => updateMutation.mutate({
                    id: editingEntry.id,
                    data: {
                      title: editingEntry.title,
                      content: editingEntry.content,
                      category: editingEntry.category,
                      confidence: editingEntry.confidence,
                      hypothesisStatus: editingEntry.hypothesisStatus,
                    },
                  })}
                  disabled={updateMutation.isPending}
                  className="h-8 text-xs bg-[#D4AF37] hover:bg-[#B8962E] text-white"
                  data-testid="button-kb-edit-save"
                >
                  <Save size={12} className="mr-1" />
                  {updateMutation.isPending ? "Lagrer..." : "Lagre endringer"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-5">
              <div className="prose prose-sm max-w-none text-stone-700 whitespace-pre-wrap" data-testid="text-kb-detail-content">
                {selectedEntry.content}
              </div>
            </div>
          )}

          <div className="p-5 border-t border-stone-100 bg-stone-50/50">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
              <div>
                <span className="text-stone-400">Kilde</span>
                <p className="text-stone-700 font-medium mt-0.5">{selectedEntry.source}</p>
                {selectedEntry.sourceUrl && (
                  <a href={selectedEntry.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] hover:underline flex items-center gap-0.5 mt-0.5">
                    Kilde-lenke <ArrowUpRight size={10} />
                  </a>
                )}
              </div>
              <div>
                <span className="text-stone-400">Konfidens</span>
                <div className="flex items-center gap-2 mt-0.5">
                  <div className="flex-1 h-1.5 bg-stone-200 rounded-full overflow-hidden max-w-[80px]">
                    <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${selectedEntry.confidence * 100}%` }} />
                  </div>
                  <span className="text-stone-700 font-medium">{Math.round(selectedEntry.confidence * 100)}%</span>
                </div>
              </div>
              <div>
                <span className="text-stone-400">Opprettet</span>
                <p className="text-stone-700 font-medium mt-0.5">{new Date(selectedEntry.createdAt).toLocaleDateString("nb-NO")}</p>
              </div>
              <div>
                <span className="text-stone-400">Oppdatert</span>
                <p className="text-stone-700 font-medium mt-0.5">{new Date(selectedEntry.updatedAt).toLocaleDateString("nb-NO")}</p>
              </div>
            </div>
            {selectedEntry.tags.length > 0 && (
              <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                <Tag size={10} className="text-stone-400" />
                {selectedEntry.tags.map((tag, i) => (
                  <span key={i} className="text-[10px] bg-stone-200 text-stone-600 px-1.5 py-0.5 rounded">{tag}</span>
                ))}
              </div>
            )}
            {selectedEntry.validUntil && (
              <p className="text-[10px] text-stone-400 mt-2">
                Gyldig til: {new Date(selectedEntry.validUntil).toLocaleDateString("nb-NO")}
              </p>
            )}
          </div>

          <div className="p-5 border-t border-stone-100">
            <h4 className="text-xs font-semibold text-stone-700 mb-3 flex items-center gap-1">
              <MessageSquare size={12} />
              Diskusjon
            </h4>
            <div className="flex gap-2">
              <Input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Legg til en kommentar om denne innsikten..."
                className="flex-1 h-8 text-xs"
                data-testid="input-kb-comment"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && commentText.trim()) {
                    const updatedContent = selectedEntry.content + `\n\n---\n💬 Kommentar (${new Date().toLocaleDateString("nb-NO")}): ${commentText.trim()}`;
                    updateMutation.mutate({ id: selectedEntry.id, data: { content: updatedContent } });
                    setCommentText("");
                  }
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!commentText.trim() || updateMutation.isPending}
                onClick={() => {
                  const updatedContent = selectedEntry.content + `\n\n---\n💬 Kommentar (${new Date().toLocaleDateString("nb-NO")}): ${commentText.trim()}`;
                  updateMutation.mutate({ id: selectedEntry.id, data: { content: updatedContent } });
                  setCommentText("");
                }}
                className="h-8 px-2"
                data-testid="button-kb-comment-submit"
              >
                <Send size={12} />
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="kb-section">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Søk i kunnskapsbasen..."
            className="pl-8 h-8 text-xs"
            data-testid="input-kb-search"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600">
              <X size={12} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-44 h-8 text-xs" data-testid="select-kb-category-filter">
              <Filter size={10} className="mr-1" />
              <SelectValue placeholder="Kategori" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle kategorier</SelectItem>
              {KB_CATEGORIES.map(c => (
                <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger className="w-36 h-8 text-xs" data-testid="select-kb-source-filter">
              <SelectValue placeholder="Kilde" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle kilder</SelectItem>
              {KB_SOURCES.map(s => (
                <SelectItem key={s} value={s}>{s === "internal_data" ? "Intern data" : s === "web_research" ? "Web-research" : s === "manual" ? "Manuell" : "AI-analyse"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-stone-500 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-stone-300"
              data-testid="checkbox-kb-show-inactive"
            />
            Vis deaktiverte
          </label>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={() => setShowAddForm(!showAddForm)}
          className="h-8 text-xs bg-[#D4AF37] hover:bg-[#B8962E] text-white"
          data-testid="button-kb-add"
        >
          <Plus size={12} className="mr-1" />
          Legg til kunnskap
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleExport("markdown")}
          className="h-8 text-xs"
          data-testid="button-kb-export-md"
        >
          <Download size={12} className="mr-1" />
          Eksporter MD
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleExport("json")}
          className="h-8 text-xs"
          data-testid="button-kb-export-json"
        >
          <Download size={12} className="mr-1" />
          Eksporter JSON
        </Button>
        <span className="text-[10px] text-stone-400 ml-auto">
          {filteredEntries.length} oppføring{filteredEntries.length !== 1 ? "er" : ""}
        </span>
      </div>

      {showAddForm && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="bg-white border border-stone-200 rounded-lg p-4 space-y-3"
          data-testid="form-kb-add"
        >
          <h4 className="text-xs font-semibold text-stone-700">Legg til manuell kunnskap</h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kategori</label>
              <Select value={newEntry.category} onValueChange={(v) => setNewEntry({ ...newEntry, category: v })}>
                <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-new-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KB_CATEGORIES.map(c => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kilde</label>
              <Select value={newEntry.source} onValueChange={(v) => setNewEntry({ ...newEntry, source: v })}>
                <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-new-source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KB_SOURCES.map(s => (
                    <SelectItem key={s} value={s}>{s === "internal_data" ? "Intern data" : s === "web_research" ? "Web-research" : s === "manual" ? "Manuell" : "AI-analyse"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Tittel</label>
            <Input
              value={newEntry.title}
              onChange={(e) => setNewEntry({ ...newEntry, title: e.target.value })}
              placeholder="F.eks. 'Vi vet fra erfaring at...'"
              className="mt-1 h-8 text-xs"
              data-testid="input-kb-new-title"
            />
          </div>
          <div>
            <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Innhold</label>
            <Textarea
              value={newEntry.content}
              onChange={(e) => setNewEntry({ ...newEntry, content: e.target.value })}
              placeholder="Beskriv innsikten, læringen eller hypotesen..."
              rows={4}
              className="mt-1 text-xs"
              data-testid="input-kb-new-content"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Tags (kommaseparert)</label>
              <Input
                value={newEntry.tags}
                onChange={(e) => setNewEntry({ ...newEntry, tags: e.target.value })}
                placeholder="beta-karoten, konvertering"
                className="mt-1 h-8 text-xs"
                data-testid="input-kb-new-tags"
              />
            </div>
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Konfidens (0-1)</label>
              <Input
                type="number"
                min={0}
                max={1}
                step={0.1}
                value={newEntry.confidence}
                onChange={(e) => setNewEntry({ ...newEntry, confidence: parseFloat(e.target.value) || 0 })}
                className="mt-1 h-8 text-xs"
                data-testid="input-kb-new-confidence"
              />
            </div>
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kilde-URL (valgfri)</label>
              <Input
                value={newEntry.sourceUrl}
                onChange={(e) => setNewEntry({ ...newEntry, sourceUrl: e.target.value })}
                placeholder="https://..."
                className="mt-1 h-8 text-xs"
                data-testid="input-kb-new-source-url"
              />
            </div>
          </div>
          {(newEntry.category === "hypothesis" || newEntry.category === "theory") && (
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Hypotese-status</label>
              <Select value={newEntry.hypothesisStatus} onValueChange={(v) => setNewEntry({ ...newEntry, hypothesisStatus: v })}>
                <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-new-hypothesis">
                  <SelectValue placeholder="Velg status" />
                </SelectTrigger>
                <SelectContent>
                  {HYPOTHESIS_STATUSES.map(s => (
                    <SelectItem key={s} value={s}>{s === "untested" ? "Ikke testet" : s === "testing" ? "Under testing" : s === "confirmed" ? "Bekreftet" : s === "disproven" ? "Motbevist" : "Uavklart"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={() => setShowAddForm(false)} className="h-8 text-xs" data-testid="button-kb-add-cancel">
              Avbryt
            </Button>
            <Button
              size="sm"
              onClick={handleCreate}
              disabled={!newEntry.title.trim() || !newEntry.content.trim() || createMutation.isPending}
              className="h-8 text-xs bg-[#D4AF37] hover:bg-[#B8962E] text-white"
              data-testid="button-kb-add-save"
            >
              {createMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1" /> : <Save size={12} className="mr-1" />}
              Lagre
            </Button>
          </div>
        </motion.div>
      )}

      {(isLoading || isSearchLoading) && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
        </div>
      )}

      {!isLoading && !isSearchLoading && filteredEntries.length === 0 && (
        <div className="text-center py-16" data-testid="empty-kb">
          <BookOpen size={24} className="text-stone-400 mx-auto mb-3" />
          <p className="text-sm text-stone-600 font-medium">
            {isSearching ? "Ingen resultater funnet" : "Kunnskapsbasen er tom"}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {isSearching ? "Prøv et annet søkeord" : "Legg til kunnskap manuelt eller la AI-strategen bygge den opp"}
          </p>
        </div>
      )}

      {!isLoading && !isSearchLoading && filteredEntries.length > 0 && (
        <div className="space-y-4" data-testid="kb-entries-list">
          {Object.entries(groupedEntries).map(([category, items]) => {
            const catMeta = getCategoryMeta(category);
            const CatIcon = catMeta.icon;
            return (
              <div key={category} data-testid={`kb-group-${category}`}>
                <div className="flex items-center gap-2 mb-2">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded border ${catMeta.color}`}>
                    <CatIcon size={10} />
                    {catMeta.label}
                  </span>
                  <span className="text-[10px] text-stone-400">{items.length}</span>
                </div>
                <div className="space-y-1">
                  {items.map((entry) => (
                    <div
                      key={entry.id}
                      onClick={() => setSelectedEntry(entry)}
                      className={`group flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all hover:border-[#D4AF37]/40 hover:bg-amber-50/20 ${
                        entry.isActive ? "border-stone-200 bg-white" : "border-stone-150 bg-stone-50 opacity-60"
                      }`}
                      data-testid={`card-kb-entry-${entry.id}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-semibold text-stone-800 truncate" data-testid={`text-kb-title-${entry.id}`}>
                            {entry.title}
                          </h4>
                          {entry.hypothesisStatus && hypothesisStatusBadge(entry.hypothesisStatus)}
                          {entry.supersededBy && (
                            <span className="text-[9px] text-amber-600 flex items-center gap-0.5">
                              <History size={8} />
                              Erstattet
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 mt-0.5 line-clamp-2">{entry.content}</p>
                        <div className="flex items-center gap-3 mt-1.5">
                          <span className="text-[10px] text-stone-400">{entry.source}</span>
                          <span className="text-[10px] text-stone-400">{new Date(entry.createdAt).toLocaleDateString("nb-NO")}</span>
                          {entry.tags.length > 0 && (
                            <div className="flex items-center gap-1">
                              {entry.tags.slice(0, 3).map((tag, i) => (
                                <span key={i} className="text-[9px] bg-stone-100 text-stone-500 px-1 py-0.5 rounded">{tag}</span>
                              ))}
                              {entry.tags.length > 3 && <span className="text-[9px] text-stone-400">+{entry.tags.length - 3}</span>}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1" title={`Konfidens: ${Math.round(entry.confidence * 100)}%`}>
                          <div className="w-8 h-1 bg-stone-200 rounded-full overflow-hidden">
                            <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${entry.confidence * 100}%` }} />
                          </div>
                          <span className="text-[9px] text-stone-400 tabular-nums">{Math.round(entry.confidence * 100)}%</span>
                        </div>
                        <ChevronRight size={12} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MarketingCenterTab() {
  const [activeSection, setActiveSection] = useState<SubSection>("oversikt");
  const [days, setDays] = useState("30");
  const daysNum = parseInt(days);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0" data-testid="marketing-center-tab">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight" data-testid="text-mc-title">MarkedsføringsSenter</h2>
          <p className="text-xs text-stone-500 mt-0.5">Helhetlig oversikt over markedsføring, eksperimenter og AI-strategi</p>
        </div>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-36 h-9 text-xs border-stone-300 bg-stone-50 text-stone-700" data-testid="select-mc-days">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Siste 7 dager</SelectItem>
            <SelectItem value="14">Siste 14 dager</SelectItem>
            <SelectItem value="30">Siste 30 dager</SelectItem>
            <SelectItem value="90">Siste 90 dager</SelectItem>
            <SelectItem value="180">Siste 180 dager</SelectItem>
            <SelectItem value="365">Siste 365 dager</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-0 border-b border-stone-200 overflow-x-auto" data-testid="nav-mc-sections">
        {subNavItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveSection(item.id)}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-all ${
              activeSection === item.id
                ? "border-[#D4AF37] text-[#D4AF37]"
                : "border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-300"
            }`}
            data-testid={`button-mc-section-${item.id}`}
          >
            <item.icon size={13} />
            {item.label}
          </button>
        ))}
      </div>

      <div className="pt-6">
        {activeSection === "oversikt" && <OverviewSection days={daysNum} />}

        {activeSection === "landingssider" && <LandingPagesSection days={daysNum} />}

        {activeSection === "eksperimenter" && <ExperimentsSection />}

        {activeSection === "annonsetest" && <AnnonsetestSection days={daysNum} />}

        {activeSection === "artikler" && <ArticlesSection days={daysNum} />}

        {activeSection === "budsjett" && <BudgetSection days={daysNum} />}

        {activeSection === "ai-strateg" && <AIStrategSection />}

        {activeSection === "kunnskapsbase" && (
          <PlaceholderSection
            title="Kunnskapsbase"
            description="Søkbar kunnskapsbase med innsikter, hypoteser og læring. Kommer i neste oppdatering."
          />
        )}
      </div>
    </motion.div>
  );
}
