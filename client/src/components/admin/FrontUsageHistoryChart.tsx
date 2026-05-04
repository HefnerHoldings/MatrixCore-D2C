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
  months?: number;
}

export function FrontUsageHistoryChart({ frontId, frontName, months = 12 }: Props) {
  const history = useFrontUsageHistory(frontId, months);
  const sub = useFrontSubscription(frontId);
  const [metric, setMetric] = useState<TenantUsageMetric>("orders");

  const labels = history.data?.labels;
  const series = useMemo(() => {
    const points = history.data?.history?.[metric] ?? [];
    return points.map((p) => ({
      period: p.period,
      label: fmtPeriod(p.period),
      value: p.value,
    }));
  }, [history.data, metric]);

  const quota = sub.data?.usage?.[metric]?.quota ?? 0;
  const planName = sub.data?.planName;
  const overMonths = useMemo(
    () => series.filter((s) => quota > 0 && s.value > quota).length,
    [series, quota],
  );

  const totals = useMemo(() => {
    if (series.length === 0) return { sum: 0, avg: 0, max: 0 };
    const sum = series.reduce((acc, s) => acc + s.value, 0);
    const max = series.reduce((acc, s) => Math.max(acc, s.value), 0);
    return { sum, avg: Math.round(sum / series.length), max };
  }, [series]);

  if (history.isLoading) {
    return (
      <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="state-usage-history-loading">
        Laster forbruks-historikk …
      </div>
    );
  }
  if (history.error) {
    return (
      <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded p-3" data-testid="state-usage-history-error">
        Kunne ikke hente forbruk: {String((history.error as Error).message ?? history.error)}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid={`chart-front-usage-${frontId}`}>
      {sub.error && (
        <div
          className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2"
          data-testid="state-usage-quota-error"
        >
          Kvote-info utilgjengelig — viser bare forbruk uten kvote-markering.
          {" "}
          <span className="text-amber-600 font-mono text-[10px]">
            ({String((sub.error as Error).message ?? sub.error)})
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-[11px] text-slate-500 mr-2 uppercase tracking-wider font-mono">Metric</div>
        <div className="flex flex-wrap gap-1">
          {METRIC_ORDER.map((m) => {
            const active = m === metric;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMetric(m)}
                className={`text-[11px] px-2.5 py-1 rounded border transition ${
                  active
                    ? "bg-cyan-600 text-white border-transparent"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
                data-testid={`btn-metric-${m}`}
              >
                {labels?.[m] ?? m}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px]" data-testid="grid-usage-summary">
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono">Sum {months} md</div>
          <div className="text-slate-800 font-mono mt-0.5" data-testid="text-usage-sum">{fmtNum(totals.sum)}</div>
        </div>
        <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono">Snitt/md</div>
          <div className="text-slate-800 font-mono mt-0.5" data-testid="text-usage-avg">{fmtNum(totals.avg)}</div>
        </div>
        <div
          className={`rounded border px-3 py-2 ${
            overMonths > 0 ? "border-red-200 bg-red-50" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono">Måneder over kvote</div>
          <div
            className={`font-mono mt-0.5 ${overMonths > 0 ? "text-red-700" : "text-slate-800"}`}
            data-testid="text-usage-over-months"
          >
            {overMonths} av {series.length}
          </div>
        </div>
      </div>

      <div className="rounded border border-slate-200 bg-white p-2">
        <div className="flex items-center justify-between px-1 pb-1">
          <div className="text-[11px] text-slate-600">
            {frontName ? <span className="font-medium text-slate-800">{frontName}</span> : null}
            <span className="text-slate-400"> · </span>
            <span>{labels?.[metric] ?? metric}</span>
          </div>
          {quota > 0 && (
            <div className="text-[10px] text-slate-500 font-mono" data-testid="text-usage-quota">
              Kvote: {fmtNum(quota)}{planName ? ` (${planName})` : ""}
            </div>
          )}
        </div>
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={series} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={{ stroke: "#cbd5e1" }} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#64748b" }} axisLine={{ stroke: "#cbd5e1" }} tickLine={false} width={40}
                tickFormatter={(v: number) => fmtNum(v)} />
              <Tooltip
                cursor={{ fill: "rgba(8, 145, 178, 0.06)" }}
                contentStyle={{ fontSize: 11, borderRadius: 6, border: "1px solid #e2e8f0" }}
                labelStyle={{ color: "#0f172a", fontWeight: 600 }}
                formatter={(value: number) => [fmtNum(value), labels?.[metric] ?? metric]}
              />
              {quota > 0 && (
                <ReferenceLine
                  y={quota}
                  stroke="#dc2626"
                  strokeDasharray="4 4"
                  label={{ value: "Kvote", position: "right", fill: "#dc2626", fontSize: 10 }}
                />
              )}
              <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                {series.map((entry, idx) => (
                  <Cell
                    key={`cell-${idx}`}
                    fill={quota > 0 && entry.value > quota ? "#dc2626" : "#0891b2"}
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
