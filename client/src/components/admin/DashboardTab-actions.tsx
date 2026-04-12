import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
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
  const { data } = useQuery<ActionItemsData>({
    queryKey: ["/api/admin/action-items"],
    queryFn: () => apiRequest<ActionItemsData>("/api/admin/action-items"),
    refetchInterval: 30000,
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
  if (!totalItems) return null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}
      className="pt-5 pb-5 border-b border-stone-200" data-testid="panel-action-items">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
          <span className="w-5 h-5 bg-amber-100 flex items-center justify-center flex-shrink-0">
            <AlertTriangle size={12} className="text-amber-600" />
          </span>
          Krever handling
          <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5">{totalItems}</span>
        </h3>
      </div>

      <div className="space-y-4">
        {fraudCount > 0 && (
          <div data-testid="action-group-fraud">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <AlertTriangle size={11} className="text-red-500" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Svindelsaker ({fraudCount})</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.fraudHeldOrders || []).map((order) => {
                const topFlag = order.fraudFlags ? (() => { try { const f = JSON.parse(order.fraudFlags); return Array.isArray(f) && f.length > 0 ? f[0] : null; } catch { return null; } })() : null;
                const flagText = typeof topFlag === 'string' ? topFlag.replace(/\s*\(\+\d+p\)$/,'') : (topFlag && typeof topFlag === 'object' && topFlag.rule) ? topFlag.rule : null;
                return (
                  <button
                    key={`fraud-${order.id}`}
                    onClick={() => onNavigate("fraud", { search: order.id })}
                    className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-red-50/40 text-left transition-colors group bg-white"
                    data-testid={`action-fraud-${order.id}`}
                  >
                    <div className="w-8 h-8 bg-red-50 flex items-center justify-center flex-shrink-0">
                      <AlertTriangle size={14} className="text-red-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800 truncate">
                        {order.firstName} {order.lastName}
                      </p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {flagText || `Svindelvurdering`} · {formatCurrency(order.orderValue || 0)}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-red-600 tabular-nums flex-shrink-0">{order.fraudScore}p</span>
                    <ArrowUpRight size={12} className="text-stone-300 group-hover:text-red-500 flex-shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {articleCount > 0 && (
          <div data-testid="action-group-articles">
            <div className="flex items-center gap-2 mb-1.5 px-1">
              <Eye size={11} className="text-amber-600" />
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Artikler til gjennomgang ({articleCount})</span>
            </div>
            <div className="border border-stone-200 divide-y divide-stone-100">
              {(data?.pendingReviewArticles || []).map((article) => (
                <div
                  key={`review-${article.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-amber-50/40 transition-colors group bg-white"
                  data-testid={`action-review-${article.id}`}
                >
                  <button
                    onClick={() => onReviewArticle ? onReviewArticle(article.id) : onNavigate("articles")}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="w-8 h-8 bg-amber-50 flex items-center justify-center flex-shrink-0">
                      <FileText size={14} className="text-amber-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-stone-800 truncate">{article.title || "Uten tittel"}</p>
                      <p className="text-[11px] text-stone-500">Venter på godkjenning</p>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); approveArticleMutation.mutate(article.id); }}
                    disabled={approveArticleMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors flex-shrink-0"
                    data-testid={`button-approve-article-${article.id}`}
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                  <button
                    onClick={() => onReviewArticle ? onReviewArticle(article.id) : onNavigate("articles")}
                    className="p-1.5 text-stone-400 hover:text-amber-600 flex-shrink-0"
                    title="Åpne artikkel"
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
              <span className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Publiseringsplaner ({planCount})</span>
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
                      <p className="text-[11px] text-stone-500">{plan.totalArticles || 0} artikler planlagt · venter på godkjenning</p>
                    </div>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); approvePlanMutation.mutate(plan.id); }}
                    disabled={approvePlanMutation.isPending}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors flex-shrink-0"
                    data-testid={`button-approve-plan-${plan.id}`}
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                  <button
                    onClick={() => onNavigate("marketing-center")}
                    className="p-1.5 text-stone-400 hover:text-stone-600 flex-shrink-0"
                    title="Åpne plan"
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
