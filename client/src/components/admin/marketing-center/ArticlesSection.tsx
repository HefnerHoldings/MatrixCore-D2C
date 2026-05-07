import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  FileText,
  Eye,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
  Loader2,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ArticlesResponse } from "./types";
import { fmt, crColor, milestoneConfig, generateArticleHypotheses } from "./utils";

import { useTranslation } from "react-i18next";
export function ArticlesSection({ days, includeAdmin = false }: { days: number; includeAdmin?: boolean }) {
  const [sortBy, setSortBy] = useState<"revenue" | "pageViews" | "conversionRate" | "seoScore">("revenue");
  const [filterMilestone, setFilterMilestone] = useState<string>("all");
  const [showHypotheses, setShowHypotheses] = useState(true);

  const { data, isLoading, error } = useQuery<ArticlesResponse>({
    queryKey: ["mc-articles", days, includeAdmin],
    queryFn: () => apiRequest<ArticlesResponse>(`/api/admin/marketing-center/articles?days=${days}&includeAdmin=${includeAdmin}`),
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
    return <p className="text-sm text-stone-500 text-center py-8">Kunne ikke laste artikkeldata</p>;
  }

  if (data.articles.length === 0) {
    return (
      <div className="text-center py-12" data-testid="empty-articles">
        <FileText size={24} className="text-stone-400 mx-auto mb-3" />
        <p className="text-sm text-stone-600 font-medium">{t("articlesSection:ingenPubliserteArtiklerEnnaa")}</p>
        <p className="text-xs text-stone-500 mt-1">{t("articlesSection:artikkelYtelseVilVisesHer")}</p>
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
      case "opportunity": return <Lightbulb size={12} className="text-stone-400" />;
      case "improvement": return <TrendingUp size={12} className="text-stone-500" />;
      case "warning": return <AlertTriangle size={12} className="text-stone-500" />;
      case "expand": return <ArrowUpRight size={12} className="text-[#D4AF37]" />;
      default: return <Lightbulb size={12} className="text-stone-400" />;
    }
  };

  const hypothesisBg = (type: string) => {
    switch (type) {
      case "opportunity": return "bg-stone-50 border-stone-200";
      case "improvement": return "bg-stone-50 border-stone-200";
      case "warning": return "bg-stone-50 border-stone-200";
      case "expand": return "bg-stone-50 border-stone-200";
      default: return "bg-stone-50 border-stone-200";
    }
  };

  return (
    <div className="space-y-6" data-testid="mc-articles">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border border-stone-200" data-testid="panel-article-kpis">
        <div className="bg-white p-4">
          <p className="text-[10px] text-stone-500 mb-1">Total omsetning (artikler)</p>
          <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="text-article-total-revenue">{formatKr(totalRevenue)}</p>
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
          <span className="text-xs text-stone-500 font-medium">{t("articlesSection:delmaal")}</span>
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
              <th className="text-center py-3 px-3 font-medium">{t("articlesSection:delmaal2")}</th>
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
              const seoColor = a.seoScore >= 80 ? "text-stone-700 bg-stone-50" :
                a.seoScore >= 50 ? "text-stone-600 bg-stone-50" :
                a.seoScore > 0 ? "text-stone-500 bg-stone-50" : "text-stone-400 bg-stone-50";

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
                  <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{formatKr(a.revenue)}</td>
                  <td className="py-3 px-3 text-right">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${seoColor}`} data-testid={`badge-seo-${idx}`}>
                      {a.seoScore > 0 ? a.seoScore : "—"}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-semibold" data-testid={`text-profit-${idx}`}>
                    {a.contentProfit > 0 ? formatKr(a.contentProfit) : "—"}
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
            <Lightbulb size={13} className="text-stone-400" />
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
