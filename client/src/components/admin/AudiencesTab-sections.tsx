import React from "react";
import { motion } from "framer-motion";
import type { UseMutationResult } from "@tanstack/react-query";
import {
  Brain,
  BarChart3,
  Target,
  Clock,
  Layers,
  ChevronRight,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import type {
  ClusterData,
  ClusterDetail,
  HypothesisPerformance,
  HypothesisMatrix,
  TimelineEntry,
  StatCardProps,
  MiniStatProps,
  ConversionBadgeProps,
  EmptyStateProps,
} from "./AudiencesTab-types";
import {
  hypothesisCategoryLabels,
  featureLabels,
} from "./AudiencesTab-types";

export function StatCard({ label, value, icon: Icon, testId }: StatCardProps) {
  return (
    <div className="bg-stone-50 border border-stone-200 rounded-none p-3" data-testid={testId}>
      <div className="flex items-center gap-2 mb-1">
        <Icon size={13} className="text-stone-400" />
        <span className="text-[11px] text-stone-500">{label}</span>
      </div>
      <p className="text-lg font-bold text-stone-900 tabular-nums">{value}</p>
    </div>
  );
}

export function MiniStat({ label, value }: MiniStatProps) {
  return (
    <div>
      <span className="text-[10px] text-stone-400 block">{label}</span>
      <span className="text-[12px] font-semibold text-stone-700">{value}</span>
    </div>
  );
}

export function ConversionBadge({ rate }: ConversionBadgeProps) {
  if (!rate && rate !== 0) return <span className="text-stone-300">–</span>;
  const pct = (rate * 100).toFixed(1);
  const color = rate >= 0.3 ? "bg-stone-50 text-stone-700" : rate >= 0.1 ? "bg-stone-50 text-stone-600" : "bg-stone-100 text-stone-500";
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded tabular-nums ${color}`}>
      {pct}%
    </span>
  );
}

export function EmptyState({ icon: Icon, text, subtext }: EmptyStateProps) {
  return (
    <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-none">
      <Icon size={32} className="mx-auto text-stone-400 mb-3" />
      <p className="text-sm text-stone-500">{text}</p>
      {subtext && <p className="text-[11px] text-stone-400 mt-1">{subtext}</p>}
    </div>
  );
}

interface ModelStatusSectionProps {
  model: { version?: number; accuracy?: number; samplesTrained?: number; trainedAt?: string } | undefined;
  features: Record<string, number> | undefined;
  retrainMutation: UseMutationResult<unknown, Error, void, unknown>;
}

export function ModelStatusSection({ model, features, retrainMutation }: ModelStatusSectionProps) {
  const { t } = useTranslation();
  const sortedFeatures = features
    ? Object.entries(features).sort(([, a], [, b]) => b - a)
    : [];
  const maxImportance = sortedFeatures.length > 0 ? sortedFeatures[0][1] : 1;

  return (
    <div className="space-y-4" data-testid="section-model-status">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard
          label={t("audiences.model.version", "Modellversjon")}
          value={model?.version ? `v${model.version}` : "–"}
          icon={Brain}
          testId="stat-model-version"
        />
        <StatCard
          label={t("audiences.model.accuracy", "Treffsikkerhet")}
          value={model?.accuracy ? `${(model.accuracy * 100).toFixed(1)}%` : "–"}
          icon={Target}
          testId="stat-model-accuracy"
        />
        <StatCard
          label={t("audiences.model.samples", "Treningssett")}
          value={model?.samplesTrained?.toLocaleString("nb-NO") || "–"}
          icon={BarChart3}
          testId="stat-model-samples"
        />
        <StatCard
          label={t("audiences.model.trainedAt", "Siste trening")}
          value={model?.trainedAt ? new Date(model.trainedAt).toLocaleDateString("nb-NO") : "–"}
          icon={Clock}
          testId="stat-model-trained"
        />
      </div>

      <div className="border border-stone-200 rounded-none p-4 bg-white">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-stone-900">{t("audiences.model.featureImportance", "Variabelviktighet")}</h3>
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-7"
            disabled={retrainMutation.isPending}
            onClick={() => retrainMutation.mutate()}
            data-testid="button-retrain"
          >
            {retrainMutation.isPending ? (
              <RefreshCw size={12} className="animate-spin mr-1" />
            ) : (
              <Sparkles size={12} className="mr-1" />
            )}
            {t("audiences.model.retrain", "Re-tren modell")}
          </Button>
        </div>

        {sortedFeatures.length > 0 ? (
          <div className="space-y-2">
            {sortedFeatures.map(([key, value]) => {
              const pct = (value / maxImportance) * 100;
              return (
                <div key={key} className="flex items-center gap-3" data-testid={`feature-bar-${key}`}>
                  <span className="text-[11px] text-stone-600 w-36 shrink-0 text-right">
                    {featureLabels[key] || key}
                  </span>
                  <div className="flex-1 h-5 bg-stone-100 rounded overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.6, ease: "easeOut" }}
                      className="h-full bg-gradient-to-r from-stone-400 to-[#D4AF37] rounded"
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-stone-700 w-12 tabular-nums">
                    {(value * 100).toFixed(0)}%
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-8 text-stone-400">
            <Brain size={28} className="mx-auto mb-2 opacity-50" />
            <p className="text-sm">{t("audiences.model.empty", t("audiencesTabSections:ingenTrentModellEnnaa"))}</p>
            <p className="text-[11px] mt-1">{t("audiences.model.emptyHint", t("audiencesTabSections:klikkReTrenModellFor"))}</p>
          </div>
        )}
      </div>
    </div>
  );
}

interface ClusterSectionProps {
  clusters: ClusterData[];
  selectedClusterId: number | null;
  setSelectedClusterId: (id: number | null) => void;
  clusterDetail: ClusterDetail | undefined;
}

export function ClusterSection({ clusters, selectedClusterId, setSelectedClusterId, clusterDetail }: ClusterSectionProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4" data-testid="section-clusters">
      {clusters.length === 0 ? (
        <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-none">
          <Layers size={32} className="mx-auto text-stone-400 mb-3" />
          <p className="text-sm text-stone-500">{t("audiences.clusters.empty", t("audiencesTabSections:ingenKlustereOppdagetEnnaa"))}</p>
          <p className="text-[11px] text-stone-400 mt-1">{t("audiences.clusters.emptyHint", "Klustere oppdages automatisk ved modell-trening")}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {clusters.map((c) => (
              <motion.div
                key={c.id || c.clusterId}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`border p-4 bg-white cursor-pointer transition-all hover:bg-stone-50 ${
                  selectedClusterId === c.clusterId ? "border-stone-300 ring-1 ring-stone-200" : "border-stone-200"
                }`}
                onClick={() => setSelectedClusterId(selectedClusterId === c.clusterId ? null : c.clusterId)}
                data-testid={`card-cluster-${c.clusterId}`}
              >
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <h4 className="text-sm font-semibold text-stone-900">{c.clusterName || `${t("audiences.clusters.clusterPrefix", "Kluster")} ${c.clusterId}`}</h4>
                    {c.description && <p className="text-[11px] text-stone-500 mt-0.5 line-clamp-2">{c.description}</p>}
                  </div>
                  <ChevronRight
                    size={14}
                    className={`text-stone-400 transition-transform ${selectedClusterId === c.clusterId ? "rotate-90" : ""}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <MiniStat label={t("audiences.clusters.size", t("audiencesTabSections:stoerrelse"))} value={c.size?.toLocaleString("nb-NO") || "0"} />
                  <MiniStat label={t("audiences.clusters.convRate", "Konv.rate")} value={c.conversionRate ? `${(c.conversionRate * 100).toFixed(1)}%` : "–"} />
                  <MiniStat label={t("audiences.clusters.avgProb", "Gj.snitt sannsynlighet")} value={c.avgConversionProbability ? `${(c.avgConversionProbability * 100).toFixed(0)}%` : "–"} />
                  <MiniStat label={t("audiences.clusters.dominant", "Vanligste mangel")} value={hypothesisCategoryLabels[c.dominantHypothesis] || c.dominantHypothesis || "–"} />
                </div>
                {c.bestTreatment && (
                  <div className="mt-2 pt-2 border-t border-stone-100">
                    <span className="text-[10px] text-stone-400">{t("audiences.clusters.bestTreatment", "Beste behandling")}:</span>
                    <p className="text-[11px] text-stone-700 font-medium">{c.bestTreatment} via {c.bestPlatform || "–"}</p>
                  </div>
                )}
              </motion.div>
            ))}
          </div>

          {selectedClusterId !== null && clusterDetail && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              className="border border-stone-200 rounded-none p-4 bg-stone-50/30"
              data-testid="cluster-detail-panel"
            >
              <h4 className="text-sm font-semibold text-stone-900 mb-3">
                {t("audiences.clusters.details", "Detaljer")}: {clusterDetail.cluster?.clusterName || `${t("audiences.clusters.clusterPrefix", "Kluster")} ${selectedClusterId}`}
              </h4>
              {clusterDetail.distribution?.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.category", "Kategori")}</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.total", "Totalt")}</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.treated", "Behandlet")}</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.returned", "Returnert")}</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.converted", "Konvertert")}</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.confirmed", "Bekreftet")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clusterDetail.distribution.map((d, i: number) => (
                        <tr key={i} className="border-b border-stone-100">
                          <td className="py-2 text-stone-700">{hypothesisCategoryLabels[d.category] || d.category}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.total}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.treated}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.returned}</td>
                          <td className="text-right py-2 tabular-nums text-[#D4AF37] font-semibold">{d.converted}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.confirmed}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-stone-500">{t("audiences.clusters.noHypothesisData", "Ingen hypotesedata for denne klusteren")}</p>
              )}
            </motion.div>
          )}
        </>
      )}
    </div>
  );
}

interface HypothesisSectionProps {
  performance: HypothesisPerformance[] | undefined;
  matrix: HypothesisMatrix | undefined;
  timeline: TimelineEntry[] | undefined;
}

export function HypothesisSection({ performance, matrix, timeline }: HypothesisSectionProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4" data-testid="section-hypotheses">
      <div className="border border-stone-200 rounded-none p-4 bg-white">
        <h3 className="text-sm font-semibold text-stone-900 mb-3">{t("audiences.hypotheses.perCategory", "Hypotese-resultater per kategori")}</h3>
        {performance && performance.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.category", "Kategori")}</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.hypotheses", "Hypoteser")}</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.treated", "Behandlet")}</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.returned", "Returnert")}</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.converted", "Konvertert")}</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.convRate", "Konv.rate")}</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.confirmed", "Bekreftet")}</th>
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase">{t("audiences.hypotheses.columns.bestTreatment", "Beste beh.")}</th>
                </tr>
              </thead>
              <tbody>
                {performance.map((p, i: number) => (
                  <tr key={i} className="border-b border-stone-100" data-testid={`row-hypothesis-${i}`}>
                    <td className="py-2 text-stone-700 font-medium">
                      {hypothesisCategoryLabels[p.hypothesisCategory] || p.hypothesisCategory}
                    </td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.totalHypotheses}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.treatmentsDelivered}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.returned}</td>
                    <td className="text-right py-2 tabular-nums text-[#D4AF37] font-semibold">{p.converted}</td>
                    <td className="text-right py-2 tabular-nums">
                      <ConversionBadge rate={p.conversionRate} />
                    </td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.confirmed}</td>
                    <td className="py-2 text-[11px] text-stone-500">{p.bestTreatment || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Target} text={t("audiences.hypotheses.empty", t("audiencesTabSections:ingenHypotesedataEnnaa"))} subtext={t("audiences.hypotheses.emptyHint", "Hypoteser genereres automatisk ved dropout-analyse")} />
        )}
      </div>

      {matrix && matrix.categories?.length > 0 && (
        <div className="border border-stone-200 rounded-none p-4 bg-white">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">{t("audiences.hypotheses.matrix", "Kryssmatrise: Kluster × Mangel-kategori")}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-stone-500 font-semibold uppercase">{t("audiences.sections.clusters", "Klustere")}</th>
                  {matrix.categories.map((cat: string) => (
                    <th key={cat} className="text-center py-2 text-stone-500 font-semibold uppercase px-2">
                      {hypothesisCategoryLabels[cat] || cat}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.clusters?.map((cluster) => (
                  <tr key={cluster.id} className="border-b border-stone-100">
                    <td className="py-2 text-stone-700 font-medium">{cluster.name}</td>
                    {matrix.categories.map((cat: string) => {
                      const cell = matrix.cells?.[`${cluster.id}_${cat}`];
                      return (
                        <td key={cat} className="text-center py-2 px-2">
                          {cell ? (
                            <div className="flex flex-col items-center">
                              <ConversionBadge rate={cell.conversionRate} />
                              <span className="text-[10px] text-stone-400 mt-0.5">
                                {cell.converted}/{cell.treated}
                              </span>
                            </div>
                          ) : (
                            <span className="text-stone-300">–</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {timeline && timeline.length > 0 && (
        <div className="border border-stone-200 rounded-none p-4 bg-white">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">{t("audiences.hypotheses.trend", "Trend siste 30 dager")}</h3>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-stone-500 font-semibold">{t("audiences.hypotheses.columns.date", "Dato")}</th>
                  <th className="text-left py-2 text-stone-500 font-semibold">{t("audiences.hypotheses.columns.category", "Kategori")}</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">{t("audiences.hypotheses.columns.total", "Totalt")}</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">{t("audiences.hypotheses.columns.treated", "Behandlet")}</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">{t("audiences.hypotheses.columns.converted", "Konvertert")}</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">{t("audiences.hypotheses.columns.convRate", "Konv.rate")}</th>
                </tr>
              </thead>
              <tbody>
                {timeline.slice(0, 50).map((t, i: number) => (
                  <tr key={i} className="border-b border-stone-100">
                    <td className="py-1.5 text-stone-600">{t.day ? new Date(t.day).toLocaleDateString("nb-NO") : "–"}</td>
                    <td className="py-1.5 text-stone-600">{hypothesisCategoryLabels[t.hypothesisCategory] || t.hypothesisCategory}</td>
                    <td className="text-right py-1.5 tabular-nums text-stone-600">{t.total}</td>
                    <td className="text-right py-1.5 tabular-nums text-stone-600">{t.treated}</td>
                    <td className="text-right py-1.5 tabular-nums text-[#D4AF37]">{t.converted}</td>
                    <td className="text-right py-1.5">
                      <ConversionBadge rate={t.conversionRate} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
