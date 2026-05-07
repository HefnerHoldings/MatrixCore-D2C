import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Loader2,
  AlertTriangle,
  Search,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  Eye,
  DollarSign,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SearchTerm, AdPerformance, OptimizationReport } from "./AdPlatformSection-types";

export function SearchTermsSection() {
  const { t } = useTranslation();
  const [sortBy, setSortBy] = useState<"spend" | "conversions">("spend");
  const [filter, setFilter] = useState<"all" | "wasted" | "opportunity">("all");

  const { data: terms = [], isLoading } = useQuery<SearchTerm[]>({
    queryKey: ["/api/marketing/search-terms", { days: 30 }],
  });

  const sorted = [...terms].sort((a, b) =>
    sortBy === "spend" ? b.spend - a.spend : b.conversions - a.conversions
  );

  const filtered = sorted.filter(term => {
    if (filter === "wasted") return term.isWasted;
    if (filter === "opportunity") return term.isOpportunity;
    return true;
  });

  const wastedCount = terms.filter(term => term.isWasted).length;
  const wastedSpend = terms.filter(term => term.isWasted).reduce((s, term) => s + term.spend, 0);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="search-terms-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">{t("adsManager.platform.performance.searchTermsTitle", t("adPlatformSectionPerformance:soekeordrapportGoogleAds"))}</h3>
        <span className="text-xs text-stone-500">{t("adsManager.platform.performance.searchTermsCount", t("adPlatformSectionPerformance:countSoekeordSiste30Dager"), { count: terms.length })}</span>
      </div>

      {wastedCount > 0 && (
        <div className="p-3 rounded-none bg-stone-50 border border-stone-100 flex items-start gap-2" data-testid="alert-wasted-keywords">
          <AlertTriangle className="w-4 h-4 text-stone-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-stone-600">
              {t("adsManager.platform.performance.wastedKeywords", t("adPlatformSectionPerformance:countBortkastedeSoekeordSpendKr"), { count: wastedCount, spend: wastedSpend.toLocaleString("nb-NO") })}
            </p>
            <p className="text-xs text-stone-500 mt-0.5">
              {t("adsManager.platform.performance.wastedHelp", t("adPlatformSectionPerformance:soekeordMed500KrSpend"))}
            </p>
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => setFilter("all")}
          className={`px-3 py-1 text-xs rounded-full border transition-colors ${filter === "all" ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"}`}
          data-testid="filter-all-terms"
        >
          {t("adsManager.platform.performance.all", "Alle")} ({terms.length})
        </button>
        <button
          onClick={() => setFilter("wasted")}
          className={`px-3 py-1 text-xs rounded-full border transition-colors ${filter === "wasted" ? "bg-stone-600 text-white border-stone-500" : "bg-white text-stone-500 border-stone-200 hover:border-stone-300"}`}
          data-testid="filter-wasted-terms"
        >
          {t("adsManager.platform.performance.wasted", "Bortkastede")} ({wastedCount})
        </button>
        <button
          onClick={() => setFilter("opportunity")}
          className={`px-3 py-1 text-xs rounded-full border transition-colors ${filter === "opportunity" ? "bg-[#C4A030] text-white border-stone-500" : "bg-white text-[#D4AF37] border-stone-200 hover:border-stone-300"}`}
          data-testid="filter-opportunity-terms"
        >
          {t("adsManager.platform.performance.opportunities", "Muligheter")} ({terms.filter(term => term.isOpportunity).length})
        </button>
        <div className="ml-auto flex gap-1">
          <button
            onClick={() => setSortBy("spend")}
            className={`px-2 py-1 text-xs rounded border ${sortBy === "spend" ? "bg-stone-100 border-stone-300" : "bg-white border-stone-200"}`}
            data-testid="sort-spend"
          >
            <DollarSign className="w-3 h-3 inline" /> {t("adsManager.platform.performance.spend", "Spend")}
          </button>
          <button
            onClick={() => setSortBy("conversions")}
            className={`px-2 py-1 text-xs rounded border ${sortBy === "conversions" ? "bg-stone-100 border-stone-300" : "bg-white border-stone-200"}`}
            data-testid="sort-conversions"
          >
            <Target className="w-3 h-3 inline" /> {t("adsManager.platform.performance.conversions", "Konv.")}
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-6">
          <Search className="w-8 h-8 mx-auto text-stone-300 mb-2" />
          <p className="text-sm text-stone-500">
            {terms.length === 0
              ? t("adsManager.platform.performance.noTerms", t("adPlatformSectionPerformance:ingenSoekeorddataEnnaaKobleTil"))
              : t("adsManager.platform.performance.noMatch", t("adPlatformSectionPerformance:ingenSoekeordMatcherFilteret"))}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-none border border-stone-200">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200">
                <th className="text-left px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.term", t("adPlatformSectionPerformance:soekeord"))}</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.impressions", "Visninger")}</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.clicks", "Klikk")}</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.ctr", "CTR")}</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.conversions", "Konv.")}</th>
                <th className="text-right px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.cost", "Kostnad")}</th>
                <th className="text-center px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.columns.type", "Type")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 50).map((term, i) => (
                <tr
                  key={term.id || i}
                  className={`border-b border-stone-100 hover:bg-stone-50 transition-colors ${
                    term.isWasted ? "bg-stone-50/50" : term.isOpportunity ? "bg-stone-50/50" : ""
                  }`}
                  data-testid={`row-search-term-${i}`}
                >
                  <td className="px-3 py-2 font-medium text-stone-900 max-w-[200px] truncate">
                    {term.searchTerm}
                    {term.isWasted && <span className="ml-1 text-stone-500 text-[10px]">{t("adsManager.platform.performance.wasted_badge", "BORTKASTET")}</span>}
                    {term.isOpportunity && <span className="ml-1 text-[#D4AF37] text-[10px]">{t("adsManager.platform.performance.opportunity_badge", "MULIGHET")}</span>}
                  </td>
                  <td className="px-3 py-2 text-right text-stone-600">{(term.impressions || 0).toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{(term.clicks || 0).toLocaleString("nb-NO")}</td>
                  <td className="px-3 py-2 text-right text-stone-600">{(parseFloat(term.ctr) * 100).toFixed(1)}%</td>
                  <td className={`px-3 py-2 text-right font-medium ${term.conversions > 0 ? "text-[#D4AF37]" : "text-stone-400"}`}>
                    {term.conversions}
                  </td>
                  <td className="px-3 py-2 text-right text-stone-600">{(term.spend || 0).toLocaleString("nb-NO")} kr</td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-stone-100 text-stone-600">
                      {term.matchType || "—"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AdPerformanceSection() {
  const { t } = useTranslation();
  const [showAiReport, setShowAiReport] = useState(false);
  const [expandedAd, setExpandedAd] = useState<string | null>(null);

  const { data: perfData, isLoading } = useQuery<{ ads: AdPerformance[]; top3: AdPerformance[]; bottom3: AdPerformance[] }>({
    queryKey: ["/api/marketing/ad-performance", { days: 30 }],
  });

  const aiOptimize = useMutation({
    mutationFn: () => apiRequest("/api/marketing/ai-optimize", { method: "POST", body: JSON.stringify({ days: 30 }) }),
    onSuccess: () => setShowAiReport(true),
  });

  const { data: reports = [] } = useQuery<Array<{ id: string; reportJson: OptimizationReport; createdAt: string }>>({
    queryKey: ["/api/marketing/optimization-reports"],
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      </div>
    );
  }

  const ads = perfData?.ads || [];
  const top3 = perfData?.top3 || [];
  const bottom3 = perfData?.bottom3 || [];

  return (
    <div className="space-y-4" data-testid="ad-performance-section">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">{t("adsManager.platform.performance.adPerfTitle", "Annonseytelse")}</h3>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => aiOptimize.mutate()}
            disabled={aiOptimize.isPending || ads.length < 2}
            className="text-xs"
            data-testid="button-ai-optimize"
          >
            {aiOptimize.isPending ? (
              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3 mr-1" />
            )}
            {t("adsManager.platform.performance.aiOptimize", "AI-optimering")}
          </Button>
        </div>
      </div>

      {ads.length === 0 ? (
        <div className="text-center py-6">
          <Eye className="w-8 h-8 mx-auto text-stone-300 mb-2" />
          <p className="text-sm text-stone-500">
            {t("adsManager.platform.performance.noAdData", t("adPlatformSectionPerformance:ingenAnnonsedataEnnaaKobleTil"))}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-none border border-stone-200 p-3 bg-stone-50/50">
              <h4 className="text-xs font-semibold text-stone-700 mb-2 flex items-center gap-1">
                <TrendingUp className="w-3 h-3" /> {t("adsManager.platform.performance.top3", "Topp 3 (beste ROAS)")}
              </h4>
              {top3.map((a, i) => (
                <div key={a.id || i} className="flex items-center justify-between py-1.5 border-b border-stone-100 last:border-0" data-testid={`top-ad-${i}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-stone-900 truncate">{a.headline || a.adName || "—"}</p>
                    <p className="text-[10px] text-stone-500">{a.platform} · {a.campaignName}</p>
                  </div>
                  <div className="text-right ml-2 flex-shrink-0">
                    <p className="text-xs font-bold text-[#D4AF37]">{parseFloat(a.roas || "0").toFixed(1)}x ROAS</p>
                    <p className="text-[10px] text-stone-500">{a.spend?.toLocaleString("nb-NO")} kr</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-none border border-stone-200 p-3 bg-stone-50/50">
              <h4 className="text-xs font-semibold text-stone-600 mb-2 flex items-center gap-1">
                <TrendingDown className="w-3 h-3" /> {t("adsManager.platform.performance.bottom3", "Bunn 3 (laveste ROAS)")}
              </h4>
              {bottom3.map((a, i) => (
                <div key={a.id || i} className="flex items-center justify-between py-1.5 border-b border-stone-100 last:border-0" data-testid={`bottom-ad-${i}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-stone-900 truncate">{a.headline || a.adName || "—"}</p>
                    <p className="text-[10px] text-stone-500">{a.platform} · {a.campaignName}</p>
                  </div>
                  <div className="text-right ml-2 flex-shrink-0">
                    <p className="text-xs font-bold text-stone-500">{parseFloat(a.roas || "0").toFixed(1)}x ROAS</p>
                    <p className="text-[10px] text-stone-500">{a.spend?.toLocaleString("nb-NO")} kr</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-none border border-stone-200">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200">
                  <th className="text-left px-3 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.ad", "Annonse")}</th>
                  <th className="text-center px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.platform", "Plattform")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.impressions", "Visn.")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.clicks", "Klikk")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.ctr", "CTR")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.conversions", "Konv.")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.cpa", "CPA")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.roas", "ROAS")}</th>
                  <th className="text-right px-2 py-2 font-medium text-stone-600">{t("adsManager.platform.performance.adColumns.spend", "Spend")}</th>
                </tr>
              </thead>
              <tbody>
                {ads.slice(0, 30).map((a, i) => {
                  const roas = parseFloat(a.roas || "0");
                  return (
                    <tr
                      key={a.id || i}
                      className="border-b border-stone-100 hover:bg-stone-50 transition-colors cursor-pointer"
                      onClick={() => setExpandedAd(expandedAd === a.adId ? null : a.adId)}
                      data-testid={`row-ad-perf-${i}`}
                    >
                      <td className="px-3 py-2">
                        <p className="font-medium text-stone-900 truncate max-w-[200px]">{a.headline || a.adName || "—"}</p>
                        {expandedAd === a.adId && a.description && (
                          <p className="text-[10px] text-stone-500 mt-0.5">{a.description}</p>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          a.platform === "google" ? "bg-stone-50 text-stone-600" : "bg-stone-50 text-stone-600"
                        }`}>
                          {a.platform === "google" ? "G" : "M"}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right text-stone-600">{(a.impressions || 0).toLocaleString("nb-NO")}</td>
                      <td className="px-2 py-2 text-right text-stone-600">{(a.clicks || 0).toLocaleString("nb-NO")}</td>
                      <td className="px-2 py-2 text-right text-stone-600">{(parseFloat(a.ctr || "0") * 100).toFixed(1)}%</td>
                      <td className={`px-2 py-2 text-right font-medium ${a.conversions > 0 ? "text-[#D4AF37]" : "text-stone-400"}`}>
                        {a.conversions}
                      </td>
                      <td className="px-2 py-2 text-right text-stone-600">
                        {a.cpa ? `${a.cpa.toLocaleString("nb-NO")} kr` : "—"}
                      </td>
                      <td className={`px-2 py-2 text-right font-bold ${roas >= 3 ? "text-[#D4AF37]" : roas >= 1 ? "text-stone-500" : "text-stone-500"}`}>
                        {roas.toFixed(1)}x
                      </td>
                      <td className="px-2 py-2 text-right text-stone-600">{(a.spend || 0).toLocaleString("nb-NO")} kr</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AnimatePresence>
        {(aiOptimize.data || (showAiReport && reports.length > 0)) && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="rounded-none border border-stone-200 bg-stone-50/50 p-4 space-y-3"
            data-testid="ai-optimization-report"
          >
            <h4 className="text-sm font-semibold text-stone-700 flex items-center gap-1">
              <Sparkles className="w-4 h-4" /> {t("adsManager.platform.performance.aiReport", "AI-optimeringsrapport")}
            </h4>
            {(() => {
              const optimizeResult = aiOptimize.data as { report?: OptimizationReport } | undefined;
              const report: OptimizationReport | undefined = optimizeResult?.report || reports[0]?.reportJson;
              if (!report) return null;
              return (
                <>
                  <p className="text-sm text-stone-700">{report.summary}</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-stone-700 mb-1">{t("adsManager.platform.performance.winnerPatterns", t("adPlatformSectionPerformance:vinnermoenstre"))}</p>
                      <ul className="space-y-1">
                        {report.winnerPatterns?.map((p, i) => (
                          <li key={i} className="text-xs text-stone-600 flex items-start gap-1">
                            <ArrowUpRight className="w-3 h-3 text-[#D4AF37] mt-0.5 flex-shrink-0" /> {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-stone-600 mb-1">{t("adsManager.platform.performance.loserPatterns", t("adPlatformSectionPerformance:tapermoenstre"))}</p>
                      <ul className="space-y-1">
                        {report.loserPatterns?.map((p, i) => (
                          <li key={i} className="text-xs text-stone-600 flex items-start gap-1">
                            <ArrowDownRight className="w-3 h-3 text-stone-500 mt-0.5 flex-shrink-0" /> {p}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {report.suggestions?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-stone-700 mb-2">{t("adsManager.platform.performance.suggestions", t("adPlatformSectionPerformance:foreslaatteNyeAnnonser"))}</p>
                      <div className="space-y-2">
                        {report.suggestions.map((s, i) => (
                          <div key={i} className="p-3 rounded-none bg-white border border-stone-100">
                            <p className="text-sm font-medium text-stone-900">{s.headline}</p>
                            <p className="text-xs text-stone-600 mt-1">{s.primaryText}</p>
                            <p className="text-[10px] text-stone-500 mt-1 italic">{s.reasoning}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {report.actionItems?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-stone-700 mb-1">{t("adsManager.platform.performance.actions", "Tiltak:")}</p>
                      <ul className="space-y-1">
                        {report.actionItems.map((item, i) => (
                          <li key={i} className="text-xs text-stone-600">• {item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}