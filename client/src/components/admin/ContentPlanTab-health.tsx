import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatDateShort } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  RefreshCw,
  Sparkles,
  Clock,
  Zap,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  BarChart3,
  ImageIcon,
  TrendingUp,
} from "lucide-react";
import type { ProductionStats } from "./ContentPlanTab-types";

import { useTranslation } from "react-i18next";
export function ProductionHealthDashboard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: stats, isLoading, refetch } = useQuery<ProductionStats>({
    queryKey: ["admin-production-stats"],
    queryFn: () => apiRequest<ProductionStats>("/api/admin/production-stats"),
    refetchInterval: 30000,
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/content-plan-items/${id}/retry`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-production-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      toast({ title: t("contentPlanTabHealth:genereringStartetPaaNytt") });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved ny generering", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="text-center py-12 text-stone-500">
        <RefreshCw size={20} className="animate-spin mx-auto mb-2" />
        Laster produksjonsstatistikk...
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="space-y-6" data-testid="panel-production-health">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-serif text-[#1C1C1C]">Pipeline-helse</h3>
        <button
          onClick={() => refetch()}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-600 border border-stone-300 hover:border-stone-400 bg-white transition-colors"
          data-testid="button-refresh-stats"
        >
          <RefreshCw size={12} />
          Oppdater
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" data-testid="panel-stats-grid">
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-generated-today">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles size={16} className="text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">I dag</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{stats.generatedToday}</p>
          <p className="text-xs text-stone-500 mt-0.5">artikler generert</p>
        </div>
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-generated-week">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp size={16} className="text-stone-500" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">Denne uka</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">
            {stats.weeklyProgress ?? stats.generatedThisWeek}
            {stats.weeklyTarget ? <span className="text-base font-normal text-stone-400"> / {stats.weeklyTarget}</span> : null}
          </p>
          <p className="text-xs text-stone-500 mt-0.5">
            {stats.weeklyTarget ? t("contentPlanTabHealth:avUkemaalStatsweeklytarget", { statsweeklyTarget: stats.weeklyTarget }) : "artikler generert"}
          </p>
          {stats.weeklyTarget && (stats.weeklyProgress ?? stats.generatedThisWeek) >= stats.weeklyTarget && (
            <span className="inline-block mt-1 text-[10px] font-medium text-[#D4AF37] bg-stone-50 px-1.5 py-0.5">{t("contentPlanTabHealth:maalNaadd")}</span>
          )}
        </div>
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-image-rate">
          <div className="flex items-center gap-2 mb-2">
            <ImageIcon size={16} className="text-stone-500" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">Bilder OK</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{stats.imageStats.rate}%</p>
          <p className="text-xs text-stone-500 mt-0.5">{stats.imageStats.ok} av {stats.imageStats.total} publiserte</p>
        </div>
        <div className="bg-white border border-stone-200 p-4" data-testid="stat-seo-avg">
          <div className="flex items-center gap-2 mb-2">
            <BarChart3 size={16} className="text-[#D4AF37]" />
            <span className="text-xs font-medium text-stone-500 uppercase tracking-wide">Snitt SEO</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{stats.seoStats.avg}</p>
          <p className="text-xs text-stone-500 mt-0.5">{stats.seoStats.total} scorede artikler</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 p-5" data-testid="panel-pipeline-status">
          <h4 className="text-sm font-semibold text-stone-800 mb-4 flex items-center gap-2">
            <Zap size={14} className="text-[#D4AF37]" />
            Pipeline-status
          </h4>
          <div className="space-y-2.5">
            {[
              { label: "Planlagt", count: stats.plannedCount, color: "bg-stone-300" },
              { label: "Godkjent", count: stats.approvedCount, color: "bg-[#D4AF37]" },
              { label: "Generert", count: stats.generatedCount, color: "bg-stone-500" },
              { label: "Feilet", count: stats.failedItems.length, color: "bg-stone-400" },
              { label: t("contentPlanTabHealth:generererNaa"), count: stats.generatingCount, color: "bg-stone-300" },
            ].map(({ label, count, color }) => (
              <div key={label} className="flex items-center gap-3">
                <span className="text-xs text-stone-600 w-24 flex-shrink-0">{label}</span>
                <div className="flex-1 bg-stone-100 h-2 overflow-hidden">
                  <div
                    className={`h-full ${color} transition-all`}
                    style={{ width: stats.totalItems > 0 ? `${Math.min((count / stats.totalItems) * 100, 100)}%` : "0%" }}
                  />
                </div>
                <span className="text-xs font-medium text-stone-700 w-8 text-right">{count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-stone-200 p-5" data-testid="panel-seo-distribution">
          <h4 className="text-sm font-semibold text-stone-800 mb-4 flex items-center gap-2">
            <BarChart3 size={14} className="text-[#D4AF37]" />
            SEO-score fordeling
          </h4>
          <div className="space-y-2.5">
            {[
              { label: "God (70+)", count: stats.seoStats.good, color: "bg-[#D4AF37]" },
              { label: "Middels (40–69)", count: stats.seoStats.mid, color: "bg-stone-400" },
              { label: "Lav (<40)", count: stats.seoStats.low, color: "bg-stone-700" },
            ].map(({ label, count, color }) => (
              <div key={label} className="flex items-center gap-3">
                <span className="text-xs text-stone-600 w-28 flex-shrink-0">{label}</span>
                <div className="flex-1 bg-stone-100 h-2 overflow-hidden">
                  <div
                    className={`h-full ${color} transition-all`}
                    style={{ width: stats.seoStats.total > 0 ? `${Math.min((count / stats.seoStats.total) * 100, 100)}%` : "0%" }}
                  />
                </div>
                <span className="text-xs font-medium text-stone-700 w-8 text-right">{count}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-4 border-t border-stone-100 space-y-2">
            <div className="flex items-center gap-2">
              <div className={`w-3 h-3 rounded-full ${stats.imageStats.rate >= 80 ? "bg-[#D4AF37]" : stats.imageStats.rate >= 50 ? "bg-stone-300" : "bg-stone-400"}`} />
              <span className="text-xs text-stone-600">
                Bildedekning: {stats.imageStats.rate}%
                {stats.imageStats.failed > 0 && (
                  <span className="text-stone-500 ml-1">({stats.imageStats.failed} feilet)</span>
                )}
              </span>
            </div>
            {(stats.imageStats.pexels !== undefined || stats.imageStats.ai !== undefined) && (
              <div className="text-xs text-stone-500 flex items-center gap-3" data-testid="panel-image-source-split">
                <span>Bildekilde:</span>
                {stats.imageStats.pexels !== undefined && (
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-stone-500 inline-block" />
                    Pexels: {stats.imageStats.pexels}
                  </span>
                )}
                {stats.imageStats.ai !== undefined && stats.imageStats.ai > 0 && (
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-stone-300 inline-block" />
                    AI: {stats.imageStats.ai}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {stats.failedItems.length > 0 && (
        <div className="bg-white border border-stone-200 p-5" data-testid="panel-failed-items">
          <h4 className="text-sm font-semibold text-stone-700 mb-4 flex items-center gap-2">
            <AlertCircle size={14} className="text-stone-500" />
            Feilede genereringer ({stats.failedItems.length})
          </h4>
          <div className="space-y-2">
            {stats.failedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-3 p-3 bg-stone-50 border border-stone-100"
                data-testid={`row-failed-item-${item.id}`}
              >
                <AlertCircle size={14} className="text-stone-500 flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-stone-800 truncate">{item.searchPhrase}</p>
                  {item.publishDate && (
                    <p className="text-xs text-stone-500 mt-0.5">Planlagt: {formatDateShort(item.publishDate)}</p>
                  )}
                  {item.lastError && (
                    <p className="text-xs text-stone-500 mt-1 line-clamp-2" data-testid={`text-last-error-${item.id}`}>{item.lastError}</p>
                  )}
                </div>
                <button
                  onClick={() => retryMutation.mutate(item.id)}
                  disabled={retryMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-stone-600 hover:bg-stone-600 transition-colors disabled:opacity-50 flex-shrink-0"
                  data-testid={`button-retry-failed-${item.id}`}
                >
                  {retryMutation.isPending ? (
                    <RefreshCw size={12} className="animate-spin" />
                  ) : (
                    <RotateCcw size={12} />
                  )}
                  {t("contentPlanTabHealth:proevIgjen")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {stats.generatingItems && stats.generatingItems.length > 0 && (
        <div className="bg-white border border-stone-200 p-5" data-testid="panel-generating-items">
          <h4 className="text-sm font-semibold text-stone-700 mb-4 flex items-center gap-2">
            <RefreshCw size={14} className="text-stone-400 animate-spin" />
            {t("contentPlanTabHealth:paagaaendeGenereringer")} ({stats.generatingItems.length})
          </h4>
          <div className="space-y-2">
            {stats.generatingItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 p-3 bg-stone-50 border border-stone-100"
                data-testid={`row-generating-item-${item.id}`}
              >
                <RefreshCw size={14} className="text-stone-400 animate-spin flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-stone-800 truncate">{item.searchPhrase}</p>
                  <p className="text-xs text-stone-600 mt-0.5" data-testid={`text-generating-stage-${item.id}`}>{item.generationStage || "Genererer..."}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200 p-4 flex items-center justify-between" data-testid="panel-scheduler-info">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-stone-400" />
          <span className="text-sm text-stone-600">{t("contentPlanTabHealth:nestePlanlagtePipelineKjoering")}</span>
        </div>
        <span className="text-sm font-medium text-stone-800" data-testid="text-next-scheduled-run">
          {stats.nextScheduledRun ? new Date(stats.nextScheduledRun).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }) : "–"}
        </span>
      </div>

      {stats.failedItems.length === 0 && stats.generatingCount === 0 && (
        <div className="bg-white border border-stone-200 p-4 flex items-center gap-3" data-testid="panel-pipeline-healthy">
          <CheckCircle2 size={18} className="text-[#D4AF37] flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-stone-800">{t("contentPlanTabHealth:pipenKjoererNormalt")}</p>
            <p className="text-xs text-[#D4AF37]">Ingen feil eller aktive genereringer</p>
          </div>
        </div>
      )}
    </div>
  );
}
