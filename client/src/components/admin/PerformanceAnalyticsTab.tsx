import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import {
  BarChart3, Users, Grid3X3, AlertTriangle, Target, FileText,
  RefreshCw, Loader2, ChevronDown, TrendingUp, TrendingDown,
  MapPin, Monitor, Layers, Sparkles, ExternalLink, ArrowRight,
} from "lucide-react";
import { toast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
type AnalyticsSection = "demographics" | "matrix" | "fatigue" | "landing-pages" | "suggestions" | "reports";

interface PerformanceAnalyticsProps {
  initialSection?: string;
}

const SECTIONS: { id: AnalyticsSection; label: string; icon: typeof BarChart3 }[] = [
  { id: "demographics", label: "Demografi", icon: Users },
  { id: "matrix", label: "Ytelsesmatrise", icon: Grid3X3 },
  { id: "fatigue", label: "Creative Fatigue", icon: AlertTriangle },
  { id: "landing-pages", label: "Landingssider", icon: ExternalLink },
  { id: "suggestions", label: "Targeting-forslag", icon: Target },
  { id: "reports", label: t("performanceAnalyticsTab:aIRapporter"), icon: FileText },
];

const DIMENSIONS = [
  { id: "age", label: "Aldersgruppe" },
  { id: "gender", label: t("performanceAnalyticsTab:kjoenn") },
  { id: "region", label: "Region" },
  { id: "device", label: "Enhet" },
  { id: "placement", label: "Plassering" },
];

function roasColor(roas: number): string {
  if (roas >= 3) return "text-stone-500";
  if (roas >= 2) return "text-lime-400";
  if (roas >= 1) return "text-stone-600";
  return "text-stone-600";
}

function roasBg(roas: number): string {
  if (roas >= 3) return "bg-[#D4AF37]/15";
  if (roas >= 2) return "bg-lime-500/15";
  if (roas >= 1) return "bg-stone-400/15";
  return "bg-stone-500/15";
}

function ctrColor(ctr: number): string {
  if (ctr >= 3) return "text-stone-500";
  if (ctr >= 1.5) return "text-lime-400";
  if (ctr >= 0.5) return "text-stone-600";
  return "text-stone-600";
}

function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="text-center py-12" data-testid="error-state">
      <AlertTriangle size={32} className="mx-auto text-stone-600 mb-3" />
      <p className="text-stone-600 text-sm mb-4">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="px-4 py-2 bg-stone-100 text-stone-700 rounded text-xs hover:bg-stone-200 transition-colors">
          {t("performanceAnalyticsTab:proevIgjen")}
        </button>
      )}
    </div>
  );
}

function MetricCard({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon: typeof TrendingUp }) {
  return (
    <div className="bg-white border border-stone-200 rounded-none p-4" data-testid={`metric-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="flex items-center gap-2 text-stone-600 text-xs mb-2">
        <Icon size={14} />
        <span>{label}</span>
      </div>
      <div className="text-xl font-bold text-stone-900">{value}</div>
      {sub && <div className="text-xs text-stone-500 mt-1">{sub}</div>}
    </div>
  );
}

function DemographicsView() {
  const [dimension, setDimension] = useState("age");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["perf-analytics-demographics", dimension],
    queryFn: async () => {
      const res = await fetch(`/api/admin/performance-analytics/demographics?dimension=${dimension}`);
      if (!res.ok) throw new Error("Failed to load demographics");
      return res.json();
    },
  });

  if (isError) return <ErrorState message="Kunne ikke laste demografi-data" onRetry={() => refetch()} />;

  const totalSpend = data?.reduce((s: number, d: any) => s + d.spend, 0) || 0;
  const totalRevenue = data?.reduce((s: number, d: any) => s + d.revenue, 0) || 0;
  const totalConversions = data?.reduce((s: number, d: any) => s + d.conversions, 0) || 0;

  return (
    <div className="space-y-6" data-testid="demographics-view">
      <div className="flex items-center gap-3 flex-wrap">
        {DIMENSIONS.map(d => (
          <button
            key={d.id}
            onClick={() => setDimension(d.id)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              dimension === d.id
                ? "bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/30"
                : "bg-stone-100 text-stone-600 border border-stone-300 hover:text-stone-900"
            }`}
            data-testid={`dimension-${d.id}`}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-4">
        <MetricCard label="Totalt forbruk" value={`${Math.round(totalSpend).toLocaleString("nb-NO")} kr`} icon={TrendingDown} />
        <MetricCard label="Total inntekt" value={`${Math.round(totalRevenue).toLocaleString("nb-NO")} kr`} icon={TrendingUp} />
        <MetricCard label="Konverteringer" value={totalConversions.toLocaleString("nb-NO")} icon={Target} />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-stone-500">
          <Loader2 className="animate-spin mr-2" size={18} />
          Laster demografiske data...
        </div>
      ) : !data?.length ? (
        <div className="text-center py-20 text-stone-500">
          <Users size={32} className="mx-auto mb-3 opacity-40" />
          <p>{t("performanceAnalyticsTab:ingenDemografiskeDataEnnaa")}</p>
          <p className="text-xs mt-1">{t("performanceAnalyticsTab:synkroniserDataFraGoogleMeta")}</p>
        </div>
      ) : (
        <div className="bg-white border border-stone-200 rounded-none overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left px-4 py-3 text-stone-600 font-medium">{DIMENSIONS.find(d => d.id === dimension)?.label}</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">Visninger</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">Klikk</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">CTR</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">Konv.</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">Forbruk</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">CPA</th>
                <th className="text-right px-4 py-3 text-stone-600 font-medium">ROAS</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row: any, i: number) => (
                <tr key={i} className="border-b border-stone-200 hover:bg-stone-50">
                  <td className="px-4 py-3 text-stone-900 font-medium">{row.value}</td>
                  <td className="px-4 py-3 text-right text-stone-700">{row.impressions.toLocaleString("nb-NO")}</td>
                  <td className="px-4 py-3 text-right text-stone-700">{row.clicks.toLocaleString("nb-NO")}</td>
                  <td className={`px-4 py-3 text-right ${ctrColor(row.ctr)}`}>{row.ctr}%</td>
                  <td className="px-4 py-3 text-right text-stone-700">{row.conversions}</td>
                  <td className="px-4 py-3 text-right text-stone-700">{Math.round(row.spend).toLocaleString("nb-NO")} kr</td>
                  <td className="px-4 py-3 text-right text-stone-700">{row.cpa > 0 ? `${row.cpa} kr` : "–"}</td>
                  <td className="px-4 py-3 text-right">
                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${roasBg(row.roas)} ${roasColor(row.roas)}`}>
                      {row.roas}x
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

function MatrixView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["perf-analytics-matrix"],
    queryFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/matrix");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isError) return <ErrorState message="Kunne ikke laste ytelsesmatrise" onRetry={() => refetch()} />;

  if (isLoading) return (
    <div className="flex items-center justify-center py-20 text-stone-500">
      <Loader2 className="animate-spin mr-2" size={18} />Laster ytelsesmatrise...
    </div>
  );

  if (!data?.length) return (
    <div className="text-center py-20 text-stone-500">
      <Grid3X3 size={32} className="mx-auto mb-3 opacity-40" />
      <p>{t("performanceAnalyticsTab:ingenMatrisedataEnnaa")}</p>
      <p className="text-xs mt-1">{t("performanceAnalyticsTab:demografiskDataFraKampanjerTrengs")}</p>
    </div>
  );

  const creatives = [...new Set(data.map((d: any) => d.creative))];
  const audiences = [...new Set(data.map((d: any) => d.audience))];
  const cellMap = new Map(data.map((d: any) => [`${d.creative}__${d.audience}`, d]));

  return (
    <div className="space-y-4" data-testid="matrix-view">
      <p className="text-xs text-stone-500">{t("performanceAnalyticsTab:kreativMaalgruppeYtelsesmatriseFargekodi")}</p>
      <div className="bg-white border border-stone-200 rounded-none overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-stone-200">
              <th className="text-left px-3 py-2.5 text-stone-600 font-medium sticky left-0 bg-white min-w-[140px]">Kreativ</th>
              {audiences.map(a => (
                <th key={a as string} className="text-center px-3 py-2.5 text-stone-600 font-medium min-w-[100px]">{a as string}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {creatives.map(c => (
              <tr key={c as string} className="border-b border-stone-200">
                <td className="px-3 py-2 text-stone-900 font-medium sticky left-0 bg-white truncate max-w-[200px]" title={c as string}>
                  {c as string}
                </td>
                {audiences.map(a => {
                  const cell = cellMap.get(`${c}__${a}`);
                  if (!cell) return <td key={a as string} className="px-3 py-2 text-center text-stone-400">–</td>;
                  return (
                    <td key={a as string} className={`px-3 py-2 text-center ${roasBg(cell.roas)}`}>
                      <div className={`font-bold ${roasColor(cell.roas)}`}>{cell.roas}x</div>
                      <div className="text-stone-500 text-[10px]">{cell.conversions} konv</div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FatigueView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["perf-analytics-fatigue"],
    queryFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/fatigue");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isError) return <ErrorState message="Kunne ikke laste fatigue-data" onRetry={() => refetch()} />;

  if (isLoading) return (
    <div className="flex items-center justify-center py-20 text-stone-500">
      <Loader2 className="animate-spin mr-2" size={18} />Analyserer creative fatigue...
    </div>
  );

  if (!data?.length) return (
    <div className="text-center py-20 text-stone-500">
      <AlertTriangle size={32} className="mx-auto mb-3 opacity-40" />
      <p>Ingen creative fatigue oppdaget</p>
      <p className="text-xs mt-1">Alle aktive varianter presterer stabilt</p>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="fatigue-view">
      <p className="text-xs text-stone-500">Varianter med ROAS-fall over 20% fra peak de siste 14 dagene.</p>
      <div className="space-y-3">
        {data.map((alert: any) => (
          <div key={alert.variantId} className="bg-white border border-stone-200 rounded-none p-4" data-testid={`fatigue-alert-${alert.variantId}`}>
            <div className="flex items-start justify-between mb-3">
              <div>
                <h4 className="text-stone-900 font-medium text-sm">{alert.variantLabel}</h4>
                <p className="text-stone-500 text-xs">{alert.headline}</p>
              </div>
              <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                alert.roasDecline >= 50 ? "bg-stone-500/15 text-stone-600" :
                alert.roasDecline >= 30 ? "bg-stone-400/15 text-stone-600" :
                "bg-stone-500/15 text-stone-600"
              }`}>
                -{alert.roasDecline}%
              </span>
            </div>
            <div className="grid grid-cols-4 gap-4 mb-3 text-xs">
              <div>
                <span className="text-stone-500">Peak ROAS</span>
                <div className="text-stone-500 font-bold">{alert.peakRoas}x</div>
              </div>
              <div>
                <span className="text-stone-500">{t("performanceAnalyticsTab:naavaerende")}</span>
                <div className="text-stone-600 font-bold">{alert.currentRoas}x</div>
              </div>
              <div>
                <span className="text-stone-500">Peak dato</span>
                <div className="text-stone-700">{alert.peakDate}</div>
              </div>
              <div>
                <span className="text-stone-500">Dager siden peak</span>
                <div className="text-stone-700">{alert.daysSincePeak}d</div>
              </div>
            </div>
            <div className="bg-stone-50 rounded p-2.5 text-xs">
              <span className="text-stone-600">Anbefaling: </span>
              <span className="text-[#D4AF37]">{alert.suggestedAction}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LandingPagesView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["perf-analytics-landing-pages"],
    queryFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/landing-pages");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isError) return <ErrorState message="Kunne ikke laste landingsside-data" onRetry={() => refetch()} />;

  if (isLoading) return (
    <div className="flex items-center justify-center py-20 text-stone-500">
      <Loader2 className="animate-spin mr-2" size={18} />Laster landingssidedata...
    </div>
  );

  if (!data?.length) return (
    <div className="text-center py-20 text-stone-500">
      <ExternalLink size={32} className="mx-auto mb-3 opacity-40" />
      <p>{t("performanceAnalyticsTab:ingenLandingssidedataEnnaa")}</p>
      <p className="text-xs mt-1">{t("performanceAnalyticsTab:klikkdataFraKampanjerVilVise")}</p>
    </div>
  );

  return (
    <div data-testid="landing-pages-view">
      <div className="bg-white border border-stone-200 rounded-none overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200">
              <th className="text-left px-4 py-3 text-stone-600 font-medium">URL</th>
              <th className="text-left px-4 py-3 text-stone-600 font-medium">Kilde</th>
              <th className="text-right px-4 py-3 text-stone-600 font-medium">Klikk</th>
              <th className="text-right px-4 py-3 text-stone-600 font-medium">Konv.</th>
              <th className="text-right px-4 py-3 text-stone-600 font-medium">Konv.rate</th>
              <th className="text-right px-4 py-3 text-stone-600 font-medium">Inntekt</th>
            </tr>
          </thead>
          <tbody>
            {data.map((lp: any, i: number) => (
              <tr key={i} className="border-b border-stone-200 hover:bg-stone-50">
                <td className="px-4 py-3 text-stone-900 truncate max-w-[300px]" title={lp.url}>
                  {lp.label || lp.url}
                </td>
                <td className="px-4 py-3 text-stone-600 text-xs">{lp.trafficSource}</td>
                <td className="px-4 py-3 text-right text-stone-700">{lp.clicks}</td>
                <td className="px-4 py-3 text-right text-stone-700">{lp.conversions}</td>
                <td className={`px-4 py-3 text-right ${lp.conversionRate > 3 ? "text-stone-500" : lp.conversionRate > 1 ? "text-lime-400" : "text-stone-600"}`}>
                  {lp.conversionRate}%
                </td>
                <td className="px-4 py-3 text-right text-stone-700">{lp.revenue > 0 ? `${lp.revenue.toLocaleString("nb-NO")} kr` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SuggestionsView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["perf-analytics-suggestions"],
    queryFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/suggestions");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isError) return <ErrorState message="Kunne ikke laste targeting-forslag" onRetry={() => refetch()} />;

  if (isLoading) return (
    <div className="flex items-center justify-center py-20 text-stone-500">
      <Loader2 className="animate-spin mr-2" size={18} />Genererer targeting-forslag...
    </div>
  );

  if (!data?.length) return (
    <div className="text-center py-20 text-stone-500">
      <Target size={32} className="mx-auto mb-3 opacity-40" />
      <p>{t("performanceAnalyticsTab:ingenTargetingForslagEnnaa")}</p>
      <p className="text-xs mt-1">Tilstrekkelig demografisk data trengs for forslag</p>
    </div>
  );

  return (
    <div className="space-y-3" data-testid="suggestions-view">
      {data.map((s: any, i: number) => (
        <div key={i} className="bg-white border border-stone-200 rounded-none p-4" data-testid={`suggestion-${i}`}>
          <div className="flex items-start justify-between mb-2">
            <div>
              <h4 className="text-stone-900 text-sm font-medium">{s.creative}</h4>
              <p className="text-[#D4AF37] text-xs mt-1">{s.suggestion}</p>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-12 h-1.5 rounded bg-stone-100 overflow-hidden">
                <div className="h-full bg-[#D4AF37] rounded" style={{ width: `${Math.round(s.confidence * 100)}%` }} />
              </div>
              <span className="text-stone-500 text-[10px]">{Math.round(s.confidence * 100)}%</span>
            </div>
          </div>
          <p className="text-stone-600 text-xs">{s.rationale}</p>
        </div>
      ))}
    </div>
  );
}

function ReportsView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["perf-analytics-reports"],
    queryFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/reports");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  if (isError) return <ErrorState message="Kunne ikke laste rapporter" onRetry={() => refetch()} />;

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/reports/generate", { method: "POST" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["perf-analytics-reports"] });
      toast({ title: t("performanceAnalyticsTab:rapportGenerert"), description: t("performanceAnalyticsTab:ukentligAiRapportErOpprettet") });
    },
    onError: () => {
      toast({ title: "Feil", description: t("performanceAnalyticsTab:kunneIkkeGenerereRapport"), variant: "destructive" });
    },
  });

  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="space-y-4" data-testid="reports-view">
      <div className="flex justify-end">
        <button
          onClick={() => generateMutation.mutate()}
          disabled={generateMutation.isPending}
          className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30 rounded-none text-sm hover:bg-[#D4AF37]/20 transition-colors disabled:opacity-50"
          data-testid="button-generate-report"
        >
          {generateMutation.isPending ? <Loader2 className="animate-spin" size={14} /> : <Sparkles size={14} />}
          {t("performanceAnalyticsTab:genererRapportNaa")}
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-stone-500">
          <Loader2 className="animate-spin mr-2" size={18} />Laster rapporter...
        </div>
      ) : !data?.length ? (
        <div className="text-center py-20 text-stone-500">
          <FileText size={32} className="mx-auto mb-3 opacity-40" />
          <p>{t("performanceAnalyticsTab:ingenRapporterGenerertEnnaa")}</p>
          <p className="text-xs mt-1">{t("performanceAnalyticsTab:genererDinFoersteUkentligeRapport")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {data.map((report: any) => (
            <div key={report.id} className="bg-white border border-stone-200 rounded-none overflow-hidden" data-testid={`report-${report.id}`}>
              <button
                onClick={() => setExpandedId(expandedId === report.id ? null : report.id)}
                className="w-full flex items-center justify-between p-4 text-left hover:bg-stone-50 transition-colors"
              >
                <div>
                  <h4 className="text-stone-900 text-sm font-medium">
                    {report.reportType === "weekly" ? t("performanceAnalyticsTab:ukentligRapport") : report.reportType}
                  </h4>
                  <p className="text-stone-500 text-xs mt-0.5">
                    {new Date(report.periodStart).toLocaleDateString("nb-NO")} — {new Date(report.periodEnd).toLocaleDateString("nb-NO")}
                  </p>
                </div>
                <ChevronDown size={16} className={`text-stone-600 transition-transform ${expandedId === report.id ? "rotate-180" : ""}`} />
              </button>
              {expandedId === report.id && (
                <div className="border-t border-stone-200 p-4 space-y-4">
                  <p className="text-stone-700 text-sm">{report.summary}</p>

                  {report.aiGeneratedContent && (
                    <div className="bg-stone-50 rounded-none p-4">
                      <div className="flex items-center gap-2 text-[#D4AF37] text-xs font-medium mb-2">
                        <Sparkles size={12} />
                        AI-generert analyse
                      </div>
                      <div className="text-stone-700 text-xs whitespace-pre-wrap leading-relaxed">{report.aiGeneratedContent}</div>
                    </div>
                  )}

                  {report.recommendations?.length > 0 && (
                    <div>
                      <h5 className="text-stone-600 text-xs font-medium mb-2">Anbefalinger</h5>
                      <ul className="space-y-1.5">
                        {report.recommendations.map((r: string, i: number) => (
                          <li key={i} className="flex items-start gap-2 text-xs">
                            <ArrowRight size={12} className="text-[#D4AF37] mt-0.5 shrink-0" />
                            <span className="text-stone-700">{r}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {report.topVariants?.length > 0 && (
                    <div>
                      <h5 className="text-stone-600 text-xs font-medium mb-2">Topp varianter</h5>
                      <div className="grid grid-cols-2 gap-2">
                        {report.topVariants.map((v: any) => (
                          <div key={v.id} className="bg-stone-100 rounded p-2 text-xs">
                            <div className="text-stone-900 font-medium truncate">{v.label}</div>
                            <div className="text-stone-500">{v.roas}x ROAS · CPA {v.cpa} kr</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PerformanceAnalyticsTab({ initialSection }: PerformanceAnalyticsProps) {
  const [section, setSection] = useState<AnalyticsSection>(
    (initialSection as AnalyticsSection) || "demographics"
  );

  const syncMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/performance-analytics/sync-demographics", { method: "POST" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["perf-analytics-demographics"] });
      queryClient.invalidateQueries({ queryKey: ["perf-analytics-matrix"] });
      toast({ title: "Synkronisert", description: `Google: ${data.googleSynced}, Meta: ${data.metaSynced} rader` });
    },
    onError: () => {
      toast({ title: "Feil", description: "Synkronisering feilet", variant: "destructive" });
    },
  });

  return (
    <div className="space-y-6" data-testid="performance-analytics-tab">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Ytelsesanalyse</h2>
          <p className="text-xs text-stone-500 mt-0.5">{t("performanceAnalyticsTab:kreativMaalgruppeMatriseFatigueDeteksjon")}</p>
        </div>
        <button
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
          className="flex items-center gap-2 px-3 py-1.5 bg-stone-100 text-stone-700 border border-stone-300 rounded text-xs hover:bg-stone-200 transition-colors disabled:opacity-50"
          data-testid="button-sync-demographics"
        >
          {syncMutation.isPending ? <Loader2 className="animate-spin" size={14} /> : <RefreshCw size={14} />}
          Synk demografi
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-stone-200 overflow-x-auto">
        {SECTIONS.map(s => {
          const Icon = s.icon;
          return (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={`flex items-center gap-2 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                section === s.id
                  ? "border-[#D4AF37] text-[#D4AF37]"
                  : "border-transparent text-stone-600 hover:text-stone-900"
              }`}
              data-testid={`section-${s.id}`}
            >
              <Icon size={14} />
              {s.label}
            </button>
          );
        })}
      </div>

      {section === "demographics" && <DemographicsView />}
      {section === "matrix" && <MatrixView />}
      {section === "fatigue" && <FatigueView />}
      {section === "landing-pages" && <LandingPagesView />}
      {section === "suggestions" && <SuggestionsView />}
      {section === "reports" && <ReportsView />}
    </div>
  );
}
