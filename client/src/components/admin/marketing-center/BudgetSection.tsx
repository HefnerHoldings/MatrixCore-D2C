import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Package,
  Banknote,
  TrendingUp,
  ArrowDownRight,
  Scale,
  BookOpen,
  AlertTriangle,
  Lightbulb,
  XCircle,
  CheckCircle2,
  Beaker,
  HelpCircle,
  Trophy,
  Info,
  Search,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import type { ProductEconomicsData, CpaScalingData, BudgetRecommendationData, HypothesesData } from "./types";
import { fmt } from "./utils";
import { formatKr } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
export function BudgetSection({ days, includeAdmin: _includeAdmin = false }: { days: number; includeAdmin?: boolean }) {
  // Task #361 — budsjett/CPA-data baseres på adSpend og orders, som
  // ikke påvirkes av admin-browsing. Vi godtar prop for konsistens.
  const [insightSearch, setInsightSearch] = useState("");
  const [showAllInsights, setShowAllInsights] = useState(false);

  const queryClient = useQueryClient();
  const { data: economics, isLoading: econLoading } = useQuery<ProductEconomicsData[]>({
    queryKey: ["product-economics"],
    queryFn: () => apiRequest<ProductEconomicsData[]>("/api/admin/product-economics"),
  });

  // Task #1706 — Per-produkt redigering av "Abonner og spar X%"-prosent.
  // Hver rad lagres mot sin egen `/api/admin/product-economics/:id` slik
  // at endring av produkt A IKKE påvirker produkt B. Tom = bruk compare-
  // pris-avledningen i `deriveSubscriptionVm` på storefronten.
  const [subDiscountInputs, setSubDiscountInputs] = useState<Record<string, string>>({});
  const [subDiscountStatus, setSubDiscountStatus] = useState<Record<string, "idle" | "saving" | "saved" | "error">>({});

  useEffect(() => {
    if (!economics) return;
    setSubDiscountInputs((prev) => {
      const next: Record<string, string> = { ...prev };
      for (const row of economics) {
        if (!(row.id in next)) {
          next[row.id] = row.subscriptionDiscountPercent != null
            ? String(row.subscriptionDiscountPercent)
            : "";
        }
      }
      return next;
    });
  }, [economics]);

  const saveSubDiscount = useMutation({
    mutationFn: async ({ id, value }: { id: string; value: number | null }) =>
      apiRequest<ProductEconomicsData>(`/api/admin/product-economics/${id}`, {
        method: "PUT",
        body: JSON.stringify({ subscriptionDiscountPercent: value }),
      }),
    onMutate: ({ id }) => {
      setSubDiscountStatus((s) => ({ ...s, [id]: "saving" }));
    },
    onSuccess: (_data, { id }) => {
      setSubDiscountStatus((s) => ({ ...s, [id]: "saved" }));
      queryClient.invalidateQueries({ queryKey: ["product-economics"] });
    },
    onError: (_err, { id }) => {
      setSubDiscountStatus((s) => ({ ...s, [id]: "error" }));
    },
  });

  const handleSaveSubDiscount = (row: ProductEconomicsData) => {
    const raw = (subDiscountInputs[row.id] ?? "").trim();
    if (raw === "") {
      saveSubDiscount.mutate({ id: row.id, value: null });
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setSubDiscountStatus((s) => ({ ...s, [row.id]: "error" }));
      return;
    }
    saveSubDiscount.mutate({ id: row.id, value: Math.round(parsed) });
  };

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
      case "winner": return <Trophy size={12} className="text-[#D4AF37]" />;
      case "loser": return <XCircle size={12} className="text-stone-500" />;
      case "anomaly": return <AlertTriangle size={12} className="text-stone-500" />;
      case "opportunity": return <Lightbulb size={12} className="text-[#D4AF37]" />;
      case "learning": return <BookOpen size={12} className="text-stone-500" />;
      default: return <Info size={12} className="text-stone-400" />;
    }
  };

  const insightTypeBg = (type: string) => {
    switch (type) {
      case "winner": return "bg-stone-50 text-stone-700 border-stone-200";
      case "loser": return "bg-stone-50 text-stone-500 border-stone-200";
      case "anomaly": return "bg-stone-50 text-stone-600 border-stone-200";
      case "opportunity": return "bg-stone-50 text-stone-600 border-stone-200";
      case "learning": return "bg-stone-50 text-stone-600 border-stone-200";
      default: return "bg-stone-50 text-stone-500 border-stone-200";
    }
  };

  const hypothesisTypeIcon = (type: string) => {
    switch (type) {
      case "confirmed": return <CheckCircle2 size={14} className="text-[#D4AF37]" />;
      case "disproven": return <XCircle size={14} className="text-stone-500" />;
      case "untested": return <Beaker size={14} className="text-stone-500" />;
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

          {/* Task #1706 — Per-produkt redigering av "Abonner og spar X%".
              Hver rad lagres mot sin egen `/api/admin/product-economics/:id`
              slik at endring av produkt A ikke påvirker produkt B. Tom
              verdi (eller 0) = bruk compare-pris-avledningen på storefront. */}
          {economics && economics.length > 0 && (
            <div className="mb-4 p-3 bg-stone-50 border border-stone-200 rounded" data-testid="panel-subscription-discount">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold text-stone-700">Abonner og spar (%) per produkt</h4>
                <span className="text-[10px] text-stone-500">Tom = bruk automatisk utregning fra førpris</span>
              </div>
              <ul className="divide-y divide-stone-200 border border-stone-200 bg-white rounded">
                {economics.map((row) => {
                  const status = subDiscountStatus[row.id] ?? "idle";
                  const isPendingForRow = saveSubDiscount.isPending && saveSubDiscount.variables?.id === row.id;
                  return (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center gap-3 px-3 py-2"
                      data-testid={`row-subscription-discount-${row.productSlug}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-stone-800 truncate" data-testid={`text-subscription-discount-product-${row.productSlug}`}>
                          {row.productName}
                        </div>
                        <div className="text-[10px] text-stone-500 font-mono truncate">{row.productSlug}</div>
                      </div>
                      <Input
                        data-testid={`input-subscription-discount-percent-${row.productSlug}`}
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        inputMode="numeric"
                        placeholder="Auto"
                        value={subDiscountInputs[row.id] ?? ""}
                        onChange={(e) => {
                          const v = e.target.value;
                          setSubDiscountInputs((prev) => ({ ...prev, [row.id]: v }));
                          setSubDiscountStatus((s) => ({ ...s, [row.id]: "idle" }));
                        }}
                        className="h-8 w-28 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveSubDiscount(row)}
                        disabled={isPendingForRow}
                        className="h-8 px-3 text-xs font-medium bg-stone-900 text-white rounded hover:bg-stone-800 disabled:opacity-50"
                        data-testid={`button-save-subscription-discount-${row.productSlug}`}
                      >
                        {isPendingForRow ? "Lagrer…" : "Lagre"}
                      </button>
                      <span className="text-[10px] min-w-[60px]" data-testid={`status-subscription-discount-${row.productSlug}`}>
                        {status === "saved" && <span className="text-[#D4AF37] font-medium">Lagret</span>}
                        {status === "error" && (
                          <span className="text-red-600 font-medium">0–100</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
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
              <div key={i} className={`bg-white p-3 ${(item as any).highlight ? "bg-stone-50/30" : ""}`} data-testid={`text-pe-${item.label.toLowerCase().replace(/[^a-z0-9]/g, "")}`}>
                <p className="text-[10px] text-stone-500 mb-0.5">{item.label}</p>
                <p className={`text-sm font-bold tabular-nums ${(item as any).highlight ? "text-[#D4AF37]" : "text-stone-800"}`}>{item.value}</p>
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
          <p className="text-xs text-stone-500 mt-1">{"Legg til produktregnskap via admin for å se LTV og break-even CPA"}</p>
        </div>
      )}

      {budgetData && budgetData.totalSpend === 0 && (
        <div className="flex items-center gap-2 px-3 py-2.5 bg-stone-50 border border-stone-200 text-stone-600 text-xs" data-testid="banner-no-spend-data">
          <Info size={14} className="flex-shrink-0 text-stone-400" />
          <span>Ingen annonseutgifter registrert — budsjettanbefalinger krever tilkoblede annonseplattformer med aktiv datasynkronisering.</span>
        </div>
      )}

      {budgetData && budgetData.totalSpend > 0 && (
        <div data-testid="panel-budget-recommendation">
          <div className="flex items-center gap-2 mb-4">
            <Banknote size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-semibold text-stone-800">Budsjettanbefaling</h3>
            <span className="text-[10px] text-stone-400 ml-1">Forslag — endring via Matrix</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            {[
              { label: "Daglig budsjett", value: formatKr(budgetData.currentDailyBudget) },
              { label: "Ukentlig budsjett", value: formatKr(budgetData.currentWeeklyBudget) },
              { label: "Nåværende CPA", value: formatKr(budgetData.currentCpa) },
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
              ? "bg-stone-50 border-stone-200"
              : budgetData.recommendation.action === "decrease"
              ? "bg-stone-50 border-stone-200"
              : "bg-stone-50 border-stone-200"
          }`} data-testid="panel-budget-action">
            {budgetData.recommendation.action === "increase" && <TrendingUp size={16} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />}
            {budgetData.recommendation.action === "decrease" && <ArrowDownRight size={16} className="text-stone-500 mt-0.5 flex-shrink-0" />}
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
            <span>Target CPA: <strong className="text-stone-700">{formatKr(budgetData.targetCpa)}</strong></span>
            <span>Break-even CPA: <strong className="text-stone-700">{formatKr(budgetData.breakEvenCpa)}</strong></span>
            <span>Totalt spend: <strong className="text-stone-700">{formatKr(budgetData.totalSpend)}</strong></span>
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
                        title={`Spend: ${formatKr(point.spend)}`}
                      />
                      <div
                        className="flex-1 bg-[#D4AF37] rounded-t transition-all group-hover:bg-[#c9a432]"
                        style={{ height: `${cpaH}%`, minHeight: point.cpa > 0 ? 2 : 0 }}
                        title={`CPA: ${point.cpa} kr`}
                      />
                      <div
                        className="flex-1 bg-[#D4AF37]/60 rounded-t transition-all group-hover:bg-[#D4AF37]/80"
                        style={{ height: `${margH}%`, minHeight: point.marginalCpa > 0 ? 2 : 0 }}
                        title={`Marginal CPA: ${point.marginalCpa} kr`}
                      />
                    </div>
                    <span className="text-[9px] text-stone-400 tabular-nums">{weekLabel}</span>
                    <div className="absolute bottom-full mb-2 bg-stone-900 text-white text-[10px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-10">
                      <div>Spend: {formatKr(point.spend)}</div>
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
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-[#D4AF37]/60 rounded" /> Marginal CPA</span>
              {cpaData.breakEvenCpa > 0 && (
                <span className="ml-auto">Break-even CPA: <strong className="text-stone-500">{cpaData.breakEvenCpa} kr</strong></span>
              )}
              {cpaData.targetCpa > 0 && (
                <span>Target CPA: <strong className="text-[#D4AF37]">{cpaData.targetCpa} kr</strong></span>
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
            <h3 className="text-sm font-semibold text-stone-800">{"Læringsbank"}</h3>
            <span className="text-[10px] text-stone-400">({filteredInsights.length} innsikter)</span>
          </div>
          <div className="relative w-64">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
            <Input
              placeholder={"Søk i innsikter..."}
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
            <p className="text-xs text-stone-500 mt-1">{"Innsikter genereres automatisk fra fullførte eksperimenter"}</p>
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
            <span className="text-[10px] text-stone-400">{"Auto-generert fra datamønstre"}</span>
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
                  hyp.type === "confirmed" ? "bg-stone-50 text-stone-700" :
                  hyp.type === "disproven" ? "bg-stone-50 text-stone-500" :
                  "bg-stone-100 text-stone-600"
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
          <p className="text-xs text-stone-500 mt-1">{"Hypoteser genereres automatisk basert på eksperiment-resultater og datamønstre"}</p>
        </div>
      )}
    </div>
  );
}
