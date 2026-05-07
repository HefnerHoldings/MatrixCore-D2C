import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  AlertTriangle,
  ArrowUpRight,
  Eye,
  FileText,
  Layers,
  Check,
} from "lucide-react";
import type { ActionItemsData } from "./DashboardTab-types";
import { MONTH_NAMES } from "./DashboardTab-types";

export function ActionItemsPanel({ onNavigate, onReviewArticle }: { onNavigate: (tab: string, filter?: any) => void; onReviewArticle?: (id: string) => void }) {
  const queryClient = useQueryClient();
  const { data, isError, error, refetch, isFetching } = useQuery<ActionItemsData>({
    queryKey: ["/api/admin/action-items"],
    queryFn: () => apiRequest<ActionItemsData>("/api/admin/action-items"),
    refetchInterval: 30000,
    retry: 1,
  });

  const approveArticleMutation = useMutation({
    mutationFn: (articleId: string) =>
      apiRequest(`/api/admin/review/${articleId}/approve`, { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  const approvePlanMutation = useMutation({
    mutationFn: (planId: string) =>
      apiRequest(`/api/admin/content-plans/${planId}/approve`, { method: "PUT" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["content-plans"] });
    },
  });

  const fraudCount = data?.fraudHeldOrders?.length || 0;
  const articleCount = data?.pendingReviewArticles?.length || 0;
  const planCount = data?.pendingContentPlans?.length || 0;
  const totalItems = fraudCount + articleCount + planCount;

  // Task #799 — vis tydelig feilbanner i stedet for å skjule panelet
  // (som ville ha sett ut som "alt er greit, ingen handlinger") når
  // /api/admin/action-items svarer 4xx/5xx.
  const { t } = useTranslation();

  if (isError) {
    const message = error instanceof Error ? error.message : t("actionItems.unknownError");
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.28 }}
        className="pt-5 pb-5 border-b border-stone-200"
        data-testid="panel-action-items-error"
      >
        <div
          className="flex items-start gap-3 border border-red-300 bg-red-50 p-4"
          title={`${t("actionItems.fetchErrorTitle")}: ${message}`}
        >
          <span className="w-5 h-5 grid place-items-center flex-shrink-0">
            <span
              className="w-2 h-2 rounded-full bg-red-500"
              style={{ boxShadow: "0 0 6px rgba(239,68,68,0.9)" }}
              aria-hidden
            />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-semibold text-red-800 flex items-center gap-2">
              <AlertTriangle size={12} className="text-red-600" />
              {t("actionItems.loadError")}
            </p>
            <p className="text-[11px] text-red-700 mt-0.5 truncate" data-testid="text-action-items-error-detail">
              {t("actionItems.loadErrorDetail", { message })}
            </p>
          </div>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="text-[11px] font-medium text-red-700 underline underline-offset-2 hover:text-red-900 disabled:opacity-50 flex-shrink-0"
            data-testid="button-retry-action-items"
          >
            {isFetching ? t("actionItems.loading") : t("actionItems.tryAgain")}
          </button>
        </div>
      </motion.div>
    );
  }

  if (!totalItems) return null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}
      className="pt-5 pb-5 border-b border-stone-200" data-testid="panel-action-items">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
          <span className="w-5 h-5 bg-stone-100 flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={12} className="text-stone-500" />
          </span>
          {t("actionItems.requiresAction")}
          <span className="text-[10px] font-bold bg-stone-100 text-stone-600 px-1.5 py-0.5">{totalItems}</span>
        </h3>
      </div>

      <div className="space-y-4">
        {fraudCount > 0 && (
          <div data-testid="action-group-fraud">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <AlertTriangle size={11} className="text-stone-500" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("actionItems.fraudCases", { count: fraudCount })}</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.fraudHeldOrders || []).map((order) => {
                const topFlag = order.fraudFlags ? (() => { try { const f = JSON.parse(order.fraudFlags); return Array.isArray(f) && f.length > 0 ? f[0] : null; } catch { return null; } })() : null;
                const flagText = typeof topFlag === 'string' ? topFlag.replace(/\s*\(\+\d+p\)$/,'') : (topFlag && typeof topFlag === 'object' && topFlag.rule) ? topFlag.rule : null;
                return (
                  <button
                    key={`fraud-${order.id}`}
                    onClick={() => onNavigate("fraud", { search: order.id })}
                    className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50/40 text-left transition-colors group bg-white"
                    data-testid={`action-fraud-${order.id}`}
                  >
                    <div className="w-8 h-8 bg-stone-50 flex items-center justify-center flex-shrink-0">
                      <AlertTriangle size={14} className="text-stone-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800 truncate">
                        {order.firstName} {order.lastName}
                      </p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {flagText || t("actionItems.fraudAssessment")} · {formatKr(order.orderValue || 0)}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-stone-500 tabular-nums flex-shrink-0">{order.fraudScore}p</span>
                    <ArrowUpRight size={12} className="text-stone-300 group-hover:text-stone-500 flex-shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {articleCount > 0 && (
          <div data-testid="action-group-articles">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <Eye size={11} className="text-stone-500" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("actionItems.articlesForReview", { count: articleCount })}</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.pendingReviewArticles || []).map((article) => (
                <div
                  key={`review-${article.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50/40 transition-colors group bg-white"
                  data-testid={`action-review-${article.id}`}
                >
                  <button
                    onClick={() => onReviewArticle ? onReviewArticle(article.id) : onNavigate("articles")}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="w-8 h-8 bg-stone-50 flex items-center justify-center flex-shrink-0">
                      <FileText size={14} className="text-stone-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800 truncate">{article.title || t("actionItems.noTitle")}</p>
                      <p className="text-[11px] text-stone-500">{t("actionItems.pendingApproval")}</p>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); approveArticleMutation.mutate(article.id); }}
                    disabled={approveArticleMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#C4A030] text-white hover:bg-stone-700 transition-colors flex-shrink-0"
                    data-testid={`button-approve-article-${article.id}`}
                  >
                    <Check size={12} />
                    {t("actionItems.approve")}
                  </button>
                  <button
                    onClick={() => onReviewArticle ? onReviewArticle(article.id) : onNavigate("articles")}
                    className="p-1.5 text-stone-400 hover:text-stone-500 flex-shrink-0"
                    title={t("dashboardTabActions:aapneArtikkel")}
                    data-testid={`button-open-article-${article.id}`}
                  >
                    <ArrowUpRight size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {planCount > 0 && (
          <div data-testid="action-group-plans">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <Layers size={11} className="text-stone-500" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{t("actionItems.publishingPlans", { count: planCount })}</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.pendingContentPlans || []).map((plan) => (
                <div
                  key={`plan-${plan.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-stone-50 transition-colors group bg-white"
                  data-testid={`action-plan-${plan.id}`}
                >
                  <button
                    onClick={() => onNavigate("marketing-center")}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="w-8 h-8 bg-stone-100 flex items-center justify-center flex-shrink-0">
                      <Layers size={14} className="text-stone-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800">
                        {MONTH_NAMES[plan.month]} {plan.year}
                      </p>
                      <p className="text-[11px] text-stone-500">{t("actionItems.articlesPlanned", { count: plan.totalArticles || 0 })}</p>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); approvePlanMutation.mutate(plan.id); }}
                    disabled={approvePlanMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#C4A030] text-white hover:bg-stone-700 transition-colors flex-shrink-0"
                    data-testid={`button-approve-plan-${plan.id}`}
                  >
                    <Check size={12} />
                    {t("actionItems.approve")}
                  </button>
                  <button
                    onClick={() => onNavigate("marketing-center")}
                    className="p-1.5 text-stone-400 hover:text-stone-600 flex-shrink-0"
                    title={t("dashboardTabActions:aapnePlan")}
                    data-testid={`button-open-plan-${plan.id}`}
                  >
                    <ArrowUpRight size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
