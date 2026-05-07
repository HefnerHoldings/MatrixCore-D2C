// 12-måneders forbruks-graf for én front. Bruker recharts (Bar) og lar
// brukeren bytte mellom metrics. Måneder hvor forbruket går over nåværende
// plan-kvote tegnes i rødt + en stiplet referanselinje for kvoten.
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TenantUsageMetric } from "@shared/schema";
import { useFrontSubscription, useFrontUsageHistory } from "@/hooks/useFrontUsageHistory";

import { useTranslation } from "react-i18next";
const METRIC_ORDER: TenantUsageMetric[] = [
  "orders",
  "emails",
  "sms",
  "ai_tokens",
  "storage_mb",
  "webhook_events",
  "workflow_runs",
];

function fmtNum(n: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(n);
}

function fmtPeriod(period: string): string {
  // "2025-04" -> "Apr 25"
  const [y, m] = period.split("-").map((x) => parseInt(x, 10));
  if (!y || !m) return period;
  const months = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];
  return `${months[m - 1]} ${String(y).slice(2)}`;
}

interface Props {
  frontId: string;
  frontName?: string;
  frontSlug?: string;
  months?: number;
  variant?: "light" | "dark";
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ø/g, "o")
    .replace(/æ/g, "ae")
    .replace(/å/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    || "front";
}

function csvEscape(value: string | number): string {
  const s = String(value);
  if (/[",\n;]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

interface ThemeTokens {
  loading: string;
  errorBox: string;
  warnBox: string;
  warnHint: string;
  metricLabel: string;
  metricBtnActive: string;
  metricBtnIdle: string;
  summaryCard: string;
  summaryCardOver: string;
  summaryCardLabel: string;
  summaryValue: string;
  summaryValueOver: string;
  chartFrame: string;
  chartHeading: string;
  chartHeadingMuted: string;
  chartHeadingDot: string;
  chartHeadingQuota: string;
  gridStroke: string;
  axisStroke: string;
  axisTick: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  cursorFill: string;
  barColor: string;
  barOverColor: string;
  referenceColor: string;
}

const THEMES: Record<"light" | "dark", ThemeTokens> = {
  light: {
    loading: "text-[12px] text-slate-500 py-8 text-center",
    errorBox: "text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-3",
    warnBox: "text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2",
    warnHint: "text-amber-600 font-mono text-[10px]",
    metricLabel: "text-[11px] text-slate-500 mr-2 uppercase tracking-wider font-mono",
    metricBtnActive: "bg-cyan-600 text-white border-transparent",
    metricBtnIdle: "border-slate-200 text-slate-600 hover:bg-slate-50",
    summaryCard: "rounded border border-slate-200 bg-slate-50 px-3 py-2",
    summaryCardOver: "rounded border border-red-200 bg-red-50 px-3 py-2",
    summaryCardLabel: "text-[10px] text-slate-500 uppercase tracking-wider font-mono",
    summaryValue: "text-slate-800 font-mono mt-0.5",
    summaryValueOver: "text-red-700 font-mono mt-0.5",
    chartFrame: "rounded border border-slate-200 bg-white p-2",
    chartHeading: "text-[11px] text-slate-600",
    chartHeadingMuted: "font-medium text-slate-800",
    chartHeadingDot: "text-slate-400",
    chartHeadingQuota: "text-[10px] text-slate-500 font-mono",
    gridStroke: "#e2e8f0",
    axisStroke: "#cbd5e1",
    axisTick: "#64748b",
    tooltipBg: "#ffffff",
    tooltipBorder: "#e2e8f0",
    tooltipText: "#0f172a",
    cursorFill: "rgba(8, 145, 178, 0.06)",
    barColor: "#0891b2",
    barOverColor: "#dc2626",
    referenceColor: "#dc2626",
  },
  dark: {
    loading: "text-[12px] text-zinc-500 py-8 text-center",
    errorBox: "text-[12px] text-red-300 bg-red-500/10 border border-red-500/30 rounded p-3",
    warnBox: "text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded px-3 py-2",
    warnHint: "text-amber-300/70 font-mono text-[10px]",
    metricLabel: "text-[11px] text-zinc-500 mr-2 uppercase tracking-wider font-mono",
    metricBtnActive: "bg-cyan-500/20 text-cyan-200 border-cyan-500/40",
    metricBtnIdle: "border-white/10 text-zinc-400 hover:bg-white/[0.04]",
    summaryCard: "rounded border border-white/[0.06] bg-white/[0.02] px-3 py-2",
    summaryCardOver: "rounded border border-red-500/30 bg-red-500/10 px-3 py-2",
    summaryCardLabel: "text-[10px] text-zinc-500 uppercase tracking-wider font-mono",
    summaryValue: "text-zinc-100 font-mono mt-0.5",
    summaryValueOver: "text-red-300 font-mono mt-0.5",
    chartFrame: "rounded border border-white/[0.06] bg-white/[0.02] p-2",
    chartHeading: "text-[11px] text-zinc-300",
    chartHeadingMuted: "font-medium text-zinc-100",
    chartHeadingDot: "text-zinc-600",
    chartHeadingQuota: "text-[10px] text-zinc-500 font-mono",
    gridStroke: "rgba(255,255,255,0.06)",
    axisStroke: "rgba(255,255,255,0.12)",
    axisTick: "#a1a1aa",
    tooltipBg: "#18181b",
    tooltipBorder: "rgba(255,255,255,0.1)",
    tooltipText: "#f4f4f5",
    cursorFill: "rgba(34, 211, 238, 0.08)",
    barColor: "#22d3ee",
    barOverColor: "#f87171",
    referenceColor: "#f87171",
  },
};

export function FrontUsageHistoryChart({ frontId, frontName, frontSlug, months = 12, variant = "light" }: Props) {
  const history = useFrontUsageHistory(frontId, months);
  const sub = useFrontSubscription(frontId);
  const [metric, setMetric] = useState<TenantUsageMetric>("orders");
  const t = THEMES[variant];

  const labels = history.data?.labels;
  const currentQuota = sub.data?.usage?.[metric]?.quota ?? 0;
  const series = useMemo(() => {
    const points = history.data?.history?.[metric] ?? [];
    return points.map((p) => ({
      period: p.period,
      label: fmtPeriod(p.period),
      value: p.value,
      // Per-måneds kvote fra plan-snapshot (Task #964). Faller tilbake til
      // nåværende plan-grense hvis snapshot mangler (ny måned uten faktura).
      quota: typeof p.quota === "number" && p.quota !== 0 ? p.quota : currentQuota,
      // Plan-snapshot pr periode (Task #1643). Brukes til tooltip og for å
      // markere visuelt når planen endret seg mellom to måneder.
      planCode: p.planCode ?? null,
      planName: p.planName ?? null,
    }));
  }, [history.data, metric, currentQuota]);

  const planName = sub.data?.planName;

  // Marker grensene mellom måneder hvor planen endret seg, slik at brukeren
  // umiddelbart ser at "over kvote"-markeringer i venstre del kan reflektere
  // en helt annen plan enn dagens (Task #1643). Vi legger en tynn skille-
  // linje mellom de to månedene — referansen er den nye månedens label.
  const planChangeBoundaries = useMemo(() => {
    const boundaries: { afterLabel: string; fromPlan: string | null; toPlan: string | null }[] = [];
    for (let i = 1; i < series.length; i++) {
      const prev = series[i - 1];
      const cur = series[i];
      // Krever at vi kjenner begge planene for å kunne hevde en endring.
      if (!prev.planCode || !cur.planCode) continue;
      if (prev.planCode !== cur.planCode) {
        boundaries.push({
          afterLabel: cur.label,
          fromPlan: prev.planName ?? prev.planCode,
          toPlan: cur.planName ?? cur.planCode,
        });
      }
    }
    return boundaries;
  }, [series]);
  // Markér måned som "over kvote" mot kvoten som faktisk gjaldt i den
  // måneden — ikke nåværende plan. -1 = ubegrenset → aldri over.
  const overMonths = useMemo(
    () => series.filter((s) => s.quota > 0 && s.value > s.quota).length,
    [series],
  );

  const allHistory = history.data?.history;
  const periods = useMemo(() => {
    if (!allHistory) return [] as string[];
    const set = new Set<string>();
    for (const m of METRIC_ORDER) {
      for (const p of allHistory[m] ?? []) set.add(p.period);
    }
    return Array.from(set).sort();
  }, [allHistory]);

  function handleDownloadCsv() {
    if (!allHistory || periods.length === 0) return;
    const header = ["periode", ...METRIC_ORDER.map((m) => labels?.[m] ?? m)];
    const rows: string[] = [header.map(csvEscape).join(",")];
    for (const period of periods) {
      const cells: (string | number)[] = [period];
      for (const m of METRIC_ORDER) {
        const point = (allHistory[m] ?? []).find((p) => p.period === period);
        cells.push(point?.value ?? 0);
      }
      rows.push(cells.map(csvEscape).join(","));
    }
    const csv = rows.join("\n") + "\n";
    const baseSlug = frontSlug ?? (frontName ? slugify(frontName) : frontId);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `forbruk-${baseSlug}-${stamp}.csv`;
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const totals = useMemo(() => {
    if (series.length === 0) return { sum: 0, avg: 0, max: 0 };
    const sum = series.reduce((acc, s) => acc + s.value, 0);
    const max = series.reduce((acc, s) => Math.max(acc, s.value), 0);
    return { sum, avg: Math.round(sum / series.length), max };
  }, [series]);

  if (history.isLoading) {
    return (
      <div className={t.loading} data-testid="state-usage-history-loading">
        Laster forbruks-historikk …
      </div>
    );
  }
  if (history.error) {
    return (
      <div className={t.errorBox} data-testid="state-usage-history-error">
        Kunne ikke hente forbruk: {String((history.error as Error).message ?? history.error)}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid={`chart-front-usage-${frontId}`}>
      {sub.error && (
        <div className={t.warnBox} data-testid="state-usage-quota-error">
          Kvote-info utilgjengelig — viser bare forbruk uten kvote-markering.
          {" "}
          <span className={t.warnHint}>
            ({String((sub.error as Error).message ?? sub.error)})
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className={t.metricLabel}>Metric</div>
        <div className="flex flex-wrap gap-1 flex-1">
          {METRIC_ORDER.map((m) => {
            const active = m === metric;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMetric(m)}
                className={`text-[11px] px-2.5 py-1 rounded border transition ${
                  active ? t.metricBtnActive : t.metricBtnIdle
                }`}
                data-testid={`btn-metric-${m}`}
              >
                {labels?.[m] ?? m}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={periods.length === 0}
          className={`text-[11px] px-2.5 py-1 rounded border transition disabled:opacity-40 disabled:cursor-not-allowed ${t.metricBtnIdle}`}
          data-testid="btn-download-usage-csv"
          title={t("frontUsageHistoryChart:lastNed12MaanedersForbruk")}
        >
          ↓ Last ned CSV
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px]" data-testid="grid-usage-summary">
        <div className={t.summaryCard}>
          <div className={t.summaryCardLabel}>Sum {months} md</div>
          <div className={t.summaryValue} data-testid="text-usage-sum">{fmtNum(totals.sum)}</div>
        </div>
        <div className={t.summaryCard}>
          <div className={t.summaryCardLabel}>Snitt/md</div>
          <div className={t.summaryValue} data-testid="text-usage-avg">{fmtNum(totals.avg)}</div>
        </div>
        <div className={overMonths > 0 ? t.summaryCardOver : t.summaryCard}>
          <div className={t.summaryCardLabel}>{t("frontUsageHistoryChart:maanederOverKvote")}</div>
          <div
            className={overMonths > 0 ? t.summaryValueOver : t.summaryValue}
            data-testid="text-usage-over-months"
          >
            {overMonths} av {series.length}
          </div>
        </div>
      </div>

      <div className={t.chartFrame}>
        <div className="flex items-center justify-between px-1 pb-1">
          <div className={t.chartHeading}>
            {frontName ? <span className={t.chartHeadingMuted}>{frontName}</span> : null}
            <span className={t.chartHeadingDot}> · </span>
            <span>{labels?.[metric] ?? metric}</span>
          </div>
          {currentQuota > 0 && (
            <div className={t.chartHeadingQuota} data-testid="text-usage-quota">
              Kvote (nå): {fmtNum(currentQuota)}{planName ? ` · ${planName}` : ""}
            </div>
          )}
        </div>
        {planChangeBoundaries.length > 0 && (
          <div
            className={`${t.chartHeadingQuota} px-1 pb-1`}
            data-testid="text-plan-change-summary"
          >
            Plan endret:{" "}
            {planChangeBoundaries
              .map((b) => `${b.fromPlan} → ${b.toPlan} (fra ${b.afterLabel})`)
              .join(", ")}
          </div>
        )}
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={series} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="2 4" stroke={t.gridStroke} vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: t.axisTick }} axisLine={{ stroke: t.axisStroke }} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: t.axisTick }} axisLine={{ stroke: t.axisStroke }} tickLine={false} width={40}
                tickFormatter={(v: number) => fmtNum(v)} />
              <Tooltip
                cursor={{ fill: t.cursorFill }}
                contentStyle={{ fontSize: 11, borderRadius: 6, border: `1px solid ${t.tooltipBorder}`, background: t.tooltipBg, color: t.tooltipText }}
                labelStyle={{ color: t.tooltipText, fontWeight: 600 }}
                itemStyle={{ color: t.tooltipText }}
                formatter={(value: number, _name, ctx: any) => {
                  const q = ctx?.payload?.quota;
                  const planLabel = ctx?.payload?.planName ?? ctx?.payload?.planCode;
                  const metricLabel = labels?.[metric] ?? metric;
                  const planSuffix = planLabel ? ` · plan: ${planLabel}` : "";
                  if (typeof q === "number" && q > 0) {
                    return [`${fmtNum(value)} (kvote ${fmtNum(q)})${planSuffix}`, metricLabel];
                  }
                  return [`${fmtNum(value)}${planSuffix}`, metricLabel];
                }}
              />
              {currentQuota > 0 && (
                <ReferenceLine
                  y={currentQuota}
                  stroke={t.referenceColor}
                  strokeDasharray="4 4"
                  label={{ value: t("frontUsageHistoryChart:kvoteNaaKunDennePeriode"), position: "right", fill: t.referenceColor, fontSize: 10 }}
                />
              )}
              {/* Tynn vertikal skille-linje pr plan-endring (Task #1643). */}
              {planChangeBoundaries.map((b) => (
                <ReferenceLine
                  key={`plan-change-${b.afterLabel}`}
                  x={b.afterLabel}
                  stroke={t.axisTick}
                  strokeDasharray="2 3"
                  ifOverflow="extendDomain"
                  label={{ value: `→ ${b.toPlan ?? ""}`, position: "insideTopLeft", fill: t.axisTick, fontSize: 9 }}
                />
              ))}
              <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                {series.map((entry, idx) => (
                  <Cell
                    key={`cell-${idx}`}
                    fill={entry.quota > 0 && entry.value > entry.quota ? t.barOverColor : t.barColor}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
