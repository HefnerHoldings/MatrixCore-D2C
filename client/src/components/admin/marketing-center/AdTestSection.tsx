import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  Target,
  Globe,
  Megaphone,
  Activity,
  AlertTriangle,
  Lightbulb,
  Info,
  Filter,
  Loader2,
  Trophy,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CrossMatrixData, AdCreativeData, TargetSuggestion, ExperimentListItem } from "./types";
import { fmt, crColor, platformColor, platformIcon } from "./utils";

import { useTranslation } from "react-i18next";
export function AdTestSection({ days, includeAdmin: _includeAdmin = false }: { days: number; includeAdmin?: boolean }) {
  // Task #361 — annonse-eksperiment-data leses fra experiment_results og
  // ad_spend, som ikke fanger admin-browsing. Vi godtar prop for konsistens.
  const { t } = useTranslation();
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
              <p className="text-sm font-medium text-stone-700">{"Velg et eksperiment for å se kryssmatrise"}</p>
              <p className="text-xs text-stone-500 mt-1">Kryssmatrisen viser landingssider × annonsetyper med konverteringsdata</p>
            </div>
          ) : matrixData?.matrix && matrixData.matrix.length > 0 ? (
            <>
              {matrixData.winner && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-3 px-4 py-3 bg-stone-50 border border-stone-200 rounded"
                  data-testid="panel-winner"
                >
                  <Trophy size={16} className="text-[#D4AF37] flex-shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-stone-800">Vinner identifisert</p>
                    <p className="text-[11px] text-stone-700 mt-0.5">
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
                      <th className="text-right py-3 px-3 font-medium">{"Besøk"}</th>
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
                              isWinner ? "bg-stone-50/30" : "hover:bg-stone-50"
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
                                {isWinner && <Trophy size={10} className="text-[#D4AF37]" />}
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
                            <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatKr(at.spend)}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{formatKr(at.revenue)}</td>
                            <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatKr(at.cpa)}</td>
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
              <p className="text-sm text-stone-600 font-medium">{"Ingen data for dette eksperimentet ennå"}</p>
              <p className="text-xs text-stone-500 mt-1">{"Resultater vil vises her når eksperimentet samler data"}</p>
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
                      <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatKr(c.spend)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-stone-600">{fmt(c.clicks || c.visits || 0)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{fmt(c.conversions)}</td>
                      <td className="py-3 px-3 text-right">
                        <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                          c.cpa > 0 && c.cpa < 200 ? "bg-stone-50 text-stone-700" :
                          c.cpa > 500 ? "bg-stone-50 text-stone-500" :
                          "bg-stone-100 text-stone-600"
                        }`}>
                          {c.cpa > 0 ? `${formatKr(c.cpa)}` : "—"}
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
              <p className="text-sm text-stone-600 font-medium">{"Ingen annonsedata ennå"}</p>
              <p className="text-xs text-stone-500 mt-1">{"Data vises her når annonsekampanjer registrerer klikk og konverteringer"}</p>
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
                        s.cpa > 0 && s.cpa < 200 ? "bg-stone-50 text-stone-700" :
                        s.cpa > 500 ? "bg-stone-50 text-stone-500" :
                        s.cpa > 0 ? "bg-stone-50 text-stone-600" :
                        "bg-stone-100 text-stone-500"
                      }`}>
                        CPA: {s.cpa > 0 ? formatKr(s.cpa) : "N/A"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <p className="text-stone-500">Kostnad</p>
                        <p className="text-stone-800 font-medium tabular-nums">{formatKr(s.spend)}</p>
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

              <div className="bg-stone-50/50 border border-stone-200/60 rounded px-4 py-3" data-testid="info-targeting-hypothesis">
                <div className="flex items-start gap-2">
                  <Info size={13} className="text-stone-500 mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="text-xs font-medium text-stone-700">Targeting-forslag er hypoteser</p>
                    <p className="text-[11px] text-stone-600 mt-0.5">
                      {"Forslagene over er basert på historiske data og vises som informasjon. Endringer i targeting og budsjett styres via MatrixCORE."}
                    </p>
                  </div>
                </div>
              </div>

              {(() => {
                const anomalies: { platform: string; issue: string; severity: "warning" | "critical" }[] = [];
                for (const s of targetData.suggestions) {
                  if (s.cpa > 500 && s.conversions > 0) {
                    anomalies.push({ platform: s.platform, issue: t("adTestSection.hoeyCpaFormatkrscpaBoerOptimaliseres", { formatKrscpa: formatKr(s.cpa) }), severity: "warning" });
                  }
                  if (s.ctr < 0.5 && s.impressions > 1000) {
                    anomalies.push({ platform: s.platform, issue: t("adTestSection.svaertLavCtrSctrKreativene", { sctr: s.ctr }), severity: "critical" });
                  }
                  if (s.spend > 0 && s.conversions === 0) {
                    anomalies.push({ platform: s.platform, issue: `${formatKr(s.spend)} brukt uten konverteringer`, severity: "critical" });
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
                            ? "bg-stone-50 border border-stone-200 text-stone-700"
                            : "bg-stone-50 border border-stone-200 text-stone-700"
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
              <p className="text-sm text-stone-600 font-medium">{"Ingen plattformdata ennå"}</p>
              <p className="text-xs text-stone-500 mt-1">{"Targeting-forslag vises her når annonsedata fra Meta, Google eller TikTok er tilgjengelig"}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
