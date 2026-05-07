import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Heart,
  FileText,
  Globe,
  TrendingUp,
  PieChart,
  Wallet,
  Wrench,
} from "lucide-react";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";

import { useTranslation } from "react-i18next";
interface OverviewData {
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

interface BudgetSummary {
  totalInvestment: number;
  totalTraffic: number;
  totalConversions: number;
  totalRevenue: number;
  overallRoi: number;
  costPerVisitor: number;
  costPerConversion: number;
  avgArticleRoi: number;
  bestCategory: { name: string; avgRoi: number } | null;
  worstCategory: { name: string; avgRoi: number } | null;
}

interface YtelseDashboardProps {
  onExpand: (view: string) => void;
}

export function YtelseDashboard({ onExpand }: YtelseDashboardProps) {
  const { data: overview } = useQuery<OverviewData>({
    queryKey: ["content-overview"],
    queryFn: () => apiRequest("/api/content-analytics/overview"),
  });

  const { data: budget } = useQuery<BudgetSummary>({
    queryKey: ["content-budget-summary"],
    queryFn: () => apiRequest("/api/admin/content-budget/summary"),
  });

  const organicViews = overview?.trafficBreakdown?.find(t => t.type === "organic")?.count || 0;
  const totalViews = overview?.totalBlogViews || 0;
  const organicPct = totalViews > 0 ? Math.round((organicViews / totalViews) * 100) : 0;

  const avgSeo = overview?.avgSeoScore || 0;
  const healthScore = Math.round(
    (avgSeo * 0.4) +
    (organicPct * 0.3) +
    (Math.min((overview?.published || 0) * 5, 100) * 0.3)
  );

  const kpiItems = [
    {
      label: "Helsescore",
      value: healthScore,
      icon: <Heart size={14} />,
    },
    {
      label: "Artikler",
      value: overview?.published || 0,
      icon: <FileText size={14} />,
    },
    {
      label: "Organisk trafikk",
      value: `${organicPct}%`,
      icon: <Globe size={14} />,
    },
    {
      label: "ROI",
      value: budget ? `${budget.overallRoi >= 0 ? "+" : ""}${budget.overallRoi}%` : "—",
      icon: <TrendingUp size={14} />,
    },
  ];

  const topArticles = overview?.topArticles?.slice(0, 5) || [];
  const maxViews = Math.max(...topArticles.map(a => a.views), 1);

  return (
    <div data-testid="panel-ytelse-dashboard">
      <div className="mb-5">
        <div className="flex items-center gap-2.5 mb-1">
          <PieChart size={20} className="text-[#D4AF37]" />
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Innholdsytelse</h2>
        </div>
        <p className="text-xs text-stone-500 mb-4">{"SEO-scoring, innholdsanalyse, trafikk og budsjett for hele innholdsporteføljen."}</p>
        <div className="flex items-center gap-1 flex-wrap">
          {[
            { label: "Ytelse & SEO", icon: <PieChart size={12} />, view: "ytelse" },
            { label: "Budsjett & ROI", icon: <Wallet size={12} />, view: "budget" },
            { label: "Analyse & Fiks", icon: <Wrench size={12} />, view: "analyse-fiks" },
          ].map(link => (
            <button
              key={link.view}
              onClick={() => onExpand(link.view)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 bg-white transition-colors"
              data-testid={`quicklink-${link.view}`}
            >
              {link.icon}
              {link.label}
            </button>
          ))}
        </div>
      </div>

      <MiniKPIStripe items={kpiItems} />

      <DashboardSection
        title="Ytelse & SEO"
        description="SEO-score, lesbarhet, LLM-optimalisering og toppartikler"
        icon={<PieChart size={16} />}
        onExpand={() => onExpand("ytelse")}
        delay={0.05}
        testId="section-ytelse-seo"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Snitt SEO</p>
              <p className={`text-lg font-bold tabular-nums ${avgSeo >= 70 ? "text-[#D4AF37]" : avgSeo >= 50 ? "text-stone-500" : "text-stone-500"}`} data-testid="text-avg-seo">
                {Math.round(avgSeo)}/100
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Snitt Lesbarhet</p>
              <p className="text-lg font-bold tabular-nums text-stone-900" data-testid="text-avg-readability">
                {Math.round(overview?.avgReadabilityScore || 0)}/100
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Snitt LLM</p>
              <p className="text-lg font-bold tabular-nums text-stone-900" data-testid="text-avg-llm">
                {Math.round(overview?.avgLlmScore || 0)}/100
              </p>
            </div>
          </div>

          {topArticles.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-2">Topp artikler</p>
              <div className="space-y-1.5">
                {topArticles.map((a, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs" data-testid={`row-top-article-${i}`}>
                    <span className="text-stone-400 w-4 text-right tabular-nums">{i + 1}.</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-stone-700 truncate">{a.url}</span>
                        <span className="text-stone-400 tabular-nums shrink-0">{a.views.toLocaleString("nb-NO")}</span>
                      </div>
                      <div className="w-full bg-stone-100 h-1 mt-1">
                        <div className="h-1 bg-stone-400" style={{ width: `${(a.views / maxViews) * 100}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </DashboardSection>

      <DashboardSection
        title="Budsjett & ROI"
        description="Investering, trafikk, konverteringer og avkastning per kategori"
        icon={<Wallet size={16} />}
        onExpand={() => onExpand("budget")}
        delay={0.1}
        testId="section-budget-roi"
      >
        {budget ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Investering</p>
              <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-budget-investment">
                {budget.totalInvestment.toLocaleString("nb-NO")} kr
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Trafikk</p>
              <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-budget-traffic">
                {budget.totalTraffic.toLocaleString("nb-NO")}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Konverteringer</p>
              <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-budget-conversions">
                {budget.totalConversions.toLocaleString("nb-NO")}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Total ROI</p>
              <p className={`text-lg font-bold tabular-nums ${budget.overallRoi >= 0 ? "text-[#D4AF37]" : "text-stone-500"}`} data-testid="text-budget-roi">
                {budget.overallRoi >= 0 ? "+" : ""}{budget.overallRoi}%
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-4">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="animate-pulse">
                <div className="h-3 w-16 bg-stone-100 mb-2" />
                <div className="h-5 w-20 bg-stone-200" />
              </div>
            ))}
          </div>
        )}
      </DashboardSection>
    </div>
  );
}
