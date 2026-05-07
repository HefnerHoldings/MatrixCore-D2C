import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatKr, formatDateShort } from "@/lib/admin-utils";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import { ExtendedRoiPanel } from "./ExtendedRoiPanel";
import { motion } from "framer-motion";
import {
  DollarSign,
  Eye,
  ShoppingCart,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";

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

interface ArticleROI {
  articleId: string;
  title: string;
  slug: string;
  category: string | null;
  publishedAt: string | null;
  cost: number;
  views: number;
  conversions: number;
  revenue: number;
  roi: number;
}

interface CategoryBudget {
  category: string;
  articleCount: number;
  totalCost: number;
  totalViews: number;
  totalConversions: number;
  totalRevenue: number;
  roi: number;
}

interface ContentBudgetTabProps {
  onBack?: () => void;
}

export function ContentBudgetTab({ onBack }: ContentBudgetTabProps = {}) {
  const { t } = useTranslation();
  const [days, setDays] = useState(90);
  const [sortField, setSortField] = useState<keyof ArticleROI>("roi");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const { data: summary, isLoading: summaryLoading } = useQuery<BudgetSummary>({
    queryKey: ["content-budget-summary"],
    queryFn: () => apiRequest<BudgetSummary>("/api/admin/content-budget/summary"),
  });

  const { data: roi, isLoading: roiLoading } = useQuery<ArticleROI[]>({
    queryKey: ["content-budget-roi", days],
    queryFn: () => apiRequest<ArticleROI[]>(`/api/admin/content-budget/roi?days=${days}`),
  });

  const { data: byCategory } = useQuery<CategoryBudget[]>({
    queryKey: ["content-budget-category"],
    queryFn: () => apiRequest<CategoryBudget[]>("/api/admin/content-budget/by-category"),
  });

  const sortedRoi = useMemo(() => {
    if (!roi) return [];
    return [...roi].sort((a, b) => {
      const aVal = a[sortField] ?? 0;
      const bVal = b[sortField] ?? 0;
      if (typeof aVal === "string" && typeof bVal === "string") {
        return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortDir === "asc" ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
  }, [roi, sortField, sortDir]);

  const handleSort = (field: keyof ArticleROI) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const maxCategoryRevenue = useMemo(() => {
    if (!byCategory) return 1;
    return Math.max(...byCategory.map((c) => c.totalRevenue), 1);
  }, [byCategory]);

  const periodOptions = [
    { value: 30, label: t("content.budget.periods.d30", "30 dager") },
    { value: 60, label: t("content.budget.periods.d60", "60 dager") },
    { value: 90, label: t("content.budget.periods.d90", "90 dager") },
    { value: 180, label: t("content.budget.periods.d180", "180 dager") },
    { value: 365, label: t("content.budget.periods.d365", "365 dager") },
  ];

  if (summaryLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 bg-stone-200 animate-pulse rounded" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border border-stone-200">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-stone-100 animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-stone-100 animate-pulse border border-stone-200" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6" data-testid="content-budget-tab">
      {onBack && (
        <FullScreenHeader
          title={t("content.budget.headerTitle", "Innholdsbudsjett & ROI")}
          icon={<DollarSign size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-budget-heading">{t("content.budget.headerTitle", "Innholdsbudsjett & ROI")}</h2>
          <p className="text-sm text-stone-500 mt-1">{t("content.budget.headerSubtitle", "Oversikt over innholdsproduksjon og avkastning")}</p>
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="border border-stone-200 px-3 py-2 text-sm bg-white text-stone-700 outline-none focus:border-[#D4AF37]"
          data-testid="select-period"
        >
          {periodOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-stone-200 border border-stone-200" data-testid="panel-kpi-cards">
        <div className="bg-white p-5" data-testid="card-kpi-investment">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
              <DollarSign size={16} className="text-[#D4AF37]" />
            </div>
            <span className="text-xs text-stone-500">{t("content.budget.kpi.totalInvestment", "Total investering")}</span>
          </div>
          <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-total-investment">
            {formatKr(summary?.totalInvestment || 0)}
          </p>
          {summary?.costPerVisitor !== undefined && (
            <p className="text-[11px] text-stone-500 mt-1">
              {t("content.budget.kpi.perVisitor", t("contentBudgetTab:amountPerBesoekende"), { amount: formatKr(Math.round(summary.costPerVisitor)) })}
            </p>
          )}
        </div>

        <div className="bg-white p-5" data-testid="card-kpi-traffic">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
              <Eye size={16} className="text-stone-600" />
            </div>
            <span className="text-xs text-stone-500">{t("content.budget.kpi.organicTraffic", "Organisk trafikk")}</span>
          </div>
          <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-total-traffic">
            {(summary?.totalTraffic || 0).toLocaleString("nb-NO")}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">{t("content.budget.kpi.pageviews", "sidevisninger")}</p>
        </div>

        <div className="bg-white p-5" data-testid="card-kpi-conversions">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
              <ShoppingCart size={16} className="text-stone-600" />
            </div>
            <span className="text-xs text-stone-500">{t("content.budget.kpi.conversions", "Konverteringer")}</span>
          </div>
          <p className="text-xl font-bold text-stone-900 tabular-nums" data-testid="text-total-conversions">
            {(summary?.totalConversions || 0).toLocaleString("nb-NO")}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">{t("content.budget.kpi.orders", "ordre")}</p>
        </div>

        <div className="bg-white p-5" data-testid="card-kpi-roi">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
              <TrendingUp size={16} className="text-[#D4AF37]" />
            </div>
            <span className="text-xs text-stone-500">{t("content.budget.kpi.totalRoi", "Total ROI")}</span>
          </div>
          <p
            className={`text-xl font-bold tabular-nums ${
              (summary?.overallRoi || 0) >= 0 ? "text-[#D4AF37]" : "text-stone-500"
            }`}
            data-testid="text-overall-roi"
          >
            {(summary?.overallRoi || 0) >= 0 ? "+" : ""}
            {summary?.overallRoi || 0}%
          </p>
          {summary?.bestCategory && (
            <p className="text-[11px] text-stone-500 mt-1">
              {t("content.budget.kpi.best", "Beste:")} {summary.bestCategory.name}
            </p>
          )}
        </div>
      </div>

      {/* ROI per Article Table */}
      <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-roi-table">
        <div className="px-6 py-4 border-b border-stone-100">
          <h3 className="text-sm font-semibold text-stone-900">{t("content.budget.roi.tableTitle", "ROI per artikkel")}</h3>
        </div>
        {roiLoading ? (
          <div className="p-6">
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          </div>
        ) : sortedRoi.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-sm text-stone-500">{t("content.budget.roi.empty", "Ingen artikkeldata tilgjengelig")}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-roi">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  {([
                    { key: "title", label: t("content.budget.roi.cols.article", "Artikkel") },
                    { key: "category", label: t("content.budget.roi.cols.category", "Kategori") },
                    { key: "publishedAt", label: t("content.budget.roi.cols.published", "Publisert") },
                    { key: "cost", label: t("content.budget.roi.cols.cost", "Kostnad") },
                    { key: "views", label: t("content.budget.roi.cols.views", "Visninger") },
                    { key: "conversions", label: t("content.budget.roi.cols.conversions", "Konverteringer") },
                    { key: "revenue", label: t("content.budget.roi.cols.revenue", "Inntekt") },
                    { key: "roi", label: t("content.budget.roi.cols.roi", "ROI") },
                  ] as { key: keyof ArticleROI; label: string }[]).map((col) => (
                    <th
                      key={col.key}
                      onClick={() => handleSort(col.key)}
                      className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider cursor-pointer hover:text-stone-700 select-none"
                      data-testid={`th-sort-${col.key}`}
                    >
                      {col.label}
                      {sortField === col.key && (
                        <span className="ml-1">{sortDir === "asc" ? "↑" : "↓"}</span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedRoi.map((item) => (
                  <tr
                    key={item.articleId}
                    className="border-b border-stone-100 hover:bg-stone-50 transition-colors"
                    data-testid={`row-article-${item.articleId}`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-stone-900 truncate max-w-[200px]" data-testid={`text-title-${item.articleId}`}>
                        {item.title}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-stone-600 text-xs">
                      {item.category || "—"}
                    </td>
                    <td className="px-4 py-3 text-stone-500 text-xs tabular-nums">
                      {formatDateShort(item.publishedAt)}
                    </td>
                    <td className="px-4 py-3 text-stone-700 tabular-nums" data-testid={`text-cost-${item.articleId}`}>
                      {formatKr(item.cost)}
                    </td>
                    <td className="px-4 py-3 text-stone-700 tabular-nums">
                      {item.views.toLocaleString("nb-NO")}
                    </td>
                    <td className="px-4 py-3 text-stone-700 tabular-nums">
                      {item.conversions}
                    </td>
                    <td className="px-4 py-3 text-stone-700 tabular-nums" data-testid={`text-revenue-${item.articleId}`}>
                      {formatKr(item.revenue)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                          item.roi >= 0 ? "text-[#D4AF37]" : "text-stone-500"
                        }`}
                        data-testid={`text-roi-${item.articleId}`}
                      >
                        {item.roi >= 0 ? (
                          <ArrowUpRight size={12} />
                        ) : (
                          <ArrowDownRight size={12} />
                        )}
                        {item.roi >= 0 ? "+" : ""}
                        {item.roi}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* By Category */}
      {byCategory && byCategory.length > 0 && (
        <div className="bg-white border border-stone-200 p-6" data-testid="panel-by-category">
          <h3 className="text-sm font-semibold text-stone-900 mb-4">ROI per kategori</h3>
          <div className="space-y-4">
            {byCategory.map((cat, idx) => (
              <div key={cat.category || `cat-${idx}`} className="space-y-2" data-testid={`category-${cat.category}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium text-stone-900" data-testid={`text-category-name-${cat.category}`}>
                      {cat.category}
                    </span>
                    <span className="text-[11px] text-stone-500">
                      {cat.articleCount} artikler
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-stone-500">
                    <span>Kostnad: {formatKr(cat.totalCost)}</span>
                    <span>{cat.totalViews.toLocaleString("nb-NO")} visninger</span>
                    <span>{cat.totalConversions} konv.</span>
                    <span>Inntekt: {formatKr(cat.totalRevenue)}</span>
                    <span
                      className={`font-semibold ${cat.roi >= 0 ? "text-[#D4AF37]" : "text-stone-500"}`}
                      data-testid={`text-category-roi-${cat.category}`}
                    >
                      {cat.roi >= 0 ? "+" : ""}{cat.roi}%
                    </span>
                  </div>
                </div>
                <div className="w-full bg-stone-100 h-2">
                  <div
                    className={`h-2 transition-all ${cat.roi >= 0 ? "bg-[#D4AF37]" : "bg-stone-400"}`}
                    style={{ width: `${Math.min((cat.totalRevenue / maxCategoryRevenue) * 100, 100)}%` }}
                    data-testid={`bar-category-${cat.category}`}
                  />
                </div>
              </div>
            ))}
          </div>

          {summary?.bestCategory && summary?.worstCategory && (
            <div className="mt-6 pt-4 border-t border-stone-100 flex items-center gap-6 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-[#D4AF37] rounded-full" />
                <span className="text-stone-500">Beste kategori:</span>
                <span className="font-medium text-stone-900" data-testid="text-best-category">{summary.bestCategory.name}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-stone-400 rounded-full" />
                <span className="text-stone-500">Svakeste kategori:</span>
                <span className="font-medium text-stone-900" data-testid="text-worst-category">{summary.worstCategory?.name}</span>
              </div>
            </div>
          )}
        </div>
      )}

      <ExtendedRoiPanel />
    </motion.div>
  );
}
