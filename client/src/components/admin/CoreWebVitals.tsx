import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

interface CWVMetric {
  p75: number;
  good: number;
  needsImprovement: number;
  poor: number;
}

interface CWVData {
  available: boolean;
  message?: string;
  metrics: {
    lcp: CWVMetric | null;
    inp: CWVMetric | null;
    cls: CWVMetric | null;
    fcp: CWVMetric | null;
    ttfb: CWVMetric | null;
  } | null;
}

const CWV_THRESHOLDS: Record<string, { good: number; poor: number; unit: string; label: string; format: (v: number | null | undefined) => string }> = {
  lcp: { good: 2500, poor: 4000, unit: "ms", label: "LCP (Largest Contentful Paint)", format: v => v != null ? `${(v / 1000).toFixed(1)}s` : "—" },
  inp: { good: 200, poor: 500, unit: "ms", label: "INP (Interaction to Next Paint)", format: v => v != null ? `${v}ms` : "—" },
  cls: { good: 0.1, poor: 0.25, unit: "", label: "CLS (Cumulative Layout Shift)", format: v => v != null ? v.toFixed(2) : "—" },
  fcp: { good: 1800, poor: 3000, unit: "ms", label: "FCP (First Contentful Paint)", format: v => v != null ? `${(v / 1000).toFixed(1)}s` : "—" },
  ttfb: { good: 800, poor: 1800, unit: "ms", label: "TTFB (Time to First Byte)", format: v => v != null ? `${v}ms` : "—" },
};

function getStatusColor(metricKey: string, p75: number | null | undefined): string {
  const thresh = CWV_THRESHOLDS[metricKey];
  if (!thresh || p75 == null) return "text-stone-500";
  if (p75 <= thresh.good) return "text-[#D4AF37]";
  if (p75 <= thresh.poor) return "text-stone-500";
  return "text-stone-500";
}

function getStatusBg(metricKey: string, p75: number | null | undefined): string {
  const thresh = CWV_THRESHOLDS[metricKey];
  if (!thresh || p75 == null) return "bg-stone-100 border-stone-200";
  if (p75 <= thresh.good) return "bg-stone-50 border-stone-200";
  if (p75 <= thresh.poor) return "bg-stone-50 border-stone-200";
  return "bg-stone-50 border-stone-200";
}

function MetricBar({ good, needsImprovement, poor }: { good: number; needsImprovement: number; poor: number }) {
  const total = good + needsImprovement + poor;
  if (total === 0) return null;
  return (
    <div className="flex h-1.5 overflow-hidden mt-1">
      <div className="bg-[#D4AF37]" style={{ width: `${(good / total) * 100}%` }} />
      <div className="bg-stone-300" style={{ width: `${(needsImprovement / total) * 100}%` }} />
      <div className="bg-stone-500" style={{ width: `${(poor / total) * 100}%` }} />
    </div>
  );
}

export function CoreWebVitals() {
  const { t } = useTranslation();
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<CWVData>({
    queryKey: ["core-web-vitals"],
    queryFn: () => apiRequest<CWVData>("/api/admin/core-web-vitals"),
    staleTime: 60 * 60 * 1000,
  });

  function getStatusLabel(metricKey: string, p75: number | null | undefined): string {
    const thresh = CWV_THRESHOLDS[metricKey];
    if (!thresh || p75 == null) return t("shared.coreWebVitals.unknown", "Ukjent");
    if (p75 <= thresh.good) return t("shared.coreWebVitals.good", "Bra");
    if (p75 <= thresh.poor) return t("shared.coreWebVitals.needsImprovement", "Trenger forbedring");
    return t("shared.coreWebVitals.poor", t("coreWebVitals:daarlig"));
  }

  return (
    <div className="space-y-3" data-testid="panel-cwv">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-stone-600" />
          <h3 className="font-medium text-stone-900">Core Web Vitals</h3>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="text-xs text-stone-500 hover:text-stone-700 flex items-center gap-1"
          data-testid="button-refresh-cwv"
        >
          <RefreshCw size={12} className={isFetching ? "animate-spin" : ""} />
          {t("shared.coreWebVitals.refresh", "Oppdater")}
        </button>
      </div>

      {isLoading && (
        <div className="p-6 text-center text-stone-400 text-sm">
          <RefreshCw size={16} className="animate-spin mx-auto mb-2" />
          {t("shared.coreWebVitals.loading", "Henter CrUX-data...")}
        </div>
      )}

      {isError && (
        <div className="bg-stone-50 border border-stone-200 p-4 text-sm text-stone-600" data-testid="cwv-error">
          <p className="font-medium">{t("shared.coreWebVitals.errorTitle", "Kunne ikke hente Core Web Vitals")}</p>
          <p className="text-xs mt-1">{(error as Error)?.message || t("common.unknown", "Ukjent feil")}</p>
        </div>
      )}

      {data && !data.available && (
        <div className="bg-stone-50 border border-stone-200 p-4 text-sm text-stone-600" data-testid="cwv-unavailable">
          {data.message || t("shared.coreWebVitals.unavailable", t("coreWebVitals:coreWebVitalsDataEr"))}
        </div>
      )}

      {data?.available && data.metrics && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(["lcp", "inp", "cls"] as const).map(key => {
            const metric = data.metrics![key];
            const thresh = CWV_THRESHOLDS[key];
            if (!metric) return (
              <div key={key} className="border border-stone-200 bg-white p-3" data-testid={`cwv-${key}`}>
                <p className="text-xs text-stone-500 font-medium">{thresh.label}</p>
                <p className="text-stone-400 text-sm mt-1">{t("shared.coreWebVitals.noData", "Ingen data")}</p>
              </div>
            );
            return (
              <div key={key} className={`border p-3 ${getStatusBg(key, metric.p75)}`} data-testid={`cwv-${key}`}>
                <p className="text-xs text-stone-500 font-medium mb-1">{thresh.label}</p>
                <div className="flex items-baseline gap-2">
                  <span className={`text-xl font-bold ${getStatusColor(key, metric.p75)}`}>
                    {thresh.format(metric.p75)}
                  </span>
                  <span className={`text-xs font-medium ${getStatusColor(key, metric.p75)}`}>
                    {getStatusLabel(key, metric.p75)}
                  </span>
                </div>
                <MetricBar good={metric.good} needsImprovement={metric.needsImprovement} poor={metric.poor} />
                <div className="flex justify-between text-[10px] text-stone-400 mt-0.5">
                  <span>{t("shared.coreWebVitals.percentGood", "{{percent}}% bra", { percent: Math.round(metric.good * 100) })}</span>
                  <span>{t("shared.coreWebVitals.percentOk", "{{percent}}% ok", { percent: Math.round(metric.needsImprovement * 100) })}</span>
                  <span>{t("shared.coreWebVitals.percentPoor", t("coreWebVitals:percentDaarlig"), { percent: Math.round(metric.poor * 100) })}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
