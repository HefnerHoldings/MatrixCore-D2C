// Task #3067 — Drift-trend for AI-helpdesk-agentens eval-suite (#3025).
// Henter tidsserien som `helpdesk-agent-evals/eval-runner.test.ts` skriver
// til `helpdesk-agent-evals/reports/history/` og viser intent-presisjon,
// deflection-rate og hallusinasjons-rate som linje-graf over tid. Varsler
// dersom intent-presisjon faller mer enn 5 pp uke-over-uke.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
} from "recharts";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";

const accent = ACCENTS.amber;

interface TrendPoint {
  generated_at: string;
  total_cases: number;
  intent_precision: number;
  deflection_rate_actual: number;
  deflection_rate_expected: number;
  hallucination_rate: number;
  failed_cases: number;
}

interface TrendAlert {
  triggered: boolean;
  threshold: number;
  currentWeekAvg: number | null;
  previousWeekAvg: number | null;
  deltaPp: number | null;
  message: string | null;
}

interface TrendResponse {
  points: TrendPoint[];
  latest: TrendPoint | null;
  alert: TrendAlert;
  sourceDir: string;
}

function formatPct(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  return `${(v * 100).toFixed(1)} %`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("nb-NO", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function HelpdeskAgentDriftTrend() {
  const { data, isLoading, error } = useQuery<TrendResponse>({
    queryKey: ["/api/admin/helpdesk-agent/drift-trend"],
    queryFn: () => fetchJson<TrendResponse>("/api/admin/helpdesk-agent/drift-trend"),
    refetchInterval: 60_000,
  });

  const chartData = useMemo(() => {
    if (!data?.points) return [];
    return data.points.map((p) => ({
      ts: formatDate(p.generated_at),
      raw: p.generated_at,
      intent: Math.round(p.intent_precision * 1000) / 10,
      deflection: Math.round(p.deflection_rate_actual * 1000) / 10,
      hallucination: Math.round(p.hallucination_rate * 1000) / 10,
    }));
  }, [data]);

  const latest = data?.latest ?? null;
  const alert = data?.alert;

  return (
    <NerveShell
      accent={accent}
      nav={nettbutikkNav("helpdesk-agent-drift")}
      title="AI-agent kvalitets-trend"
      subtitle="Intent-presisjon, deflection og hallusinasjons-rate over tid"
    >
      <div className="space-y-4">
        {isLoading && (
          <Card>
            <div className="p-4 text-sm text-zinc-400" data-testid="text-loading">Laster …</div>
          </Card>
        )}

        {error && (
          <Card>
            <div className="p-4 text-sm text-rose-300" data-testid="text-error">
              Kunne ikke laste drift-trenden. Eval-runneren må ha kjørt minst én gang for at det skal finnes data her.
            </div>
          </Card>
        )}

        {alert?.triggered && alert.message && (
          <Card>
            <div className="p-4 border-l-2 border-rose-500 bg-rose-950/30" data-testid="alert-wow-drop">
              <div className="text-sm font-semibold text-rose-200">Kvalitets-varsel</div>
              <div className="text-sm text-rose-100 mt-1">{alert.message}</div>
              <div className="text-xs text-rose-300/70 mt-1">
                Terskel: {(alert.threshold * 100).toFixed(0)} pp uke-over-uke
              </div>
            </div>
          </Card>
        )}

        {data && !alert?.triggered && alert?.currentWeekAvg != null && alert?.previousWeekAvg != null && (
          <Card>
            <div className="p-3 text-xs text-emerald-300/80" data-testid="alert-wow-ok">
              Intent-presisjon stabil: snitt denne uka {formatPct(alert.currentWeekAvg)} vs. forrige uke {formatPct(alert.previousWeekAvg)} (terskel {(alert.threshold * 100).toFixed(0)} pp).
            </div>
          </Card>
        )}

        {latest && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Siste intent-presisjon" value={formatPct(latest.intent_precision)} testId="stat-latest-intent" />
            <Stat label="Siste deflection-rate" value={formatPct(latest.deflection_rate_actual)} testId="stat-latest-deflection" />
            <Stat label="Siste hallusinasjon" value={formatPct(latest.hallucination_rate)} testId="stat-latest-hallucination" />
            <Stat label="Cases i siste run" value={String(latest.total_cases)} testId="stat-latest-cases" />
          </div>
        )}

        <Card>
          <div className="p-4">
            <h2 className="text-sm font-semibold text-zinc-200 mb-3">Kvalitet over tid</h2>
            {chartData.length === 0 ? (
              <div className="text-sm text-zinc-500" data-testid="text-empty-chart">
                Ingen historiske eval-runs registrert ennå. Kjør <code className="text-zinc-300">helpdesk-agent-evals/eval-runner.test.ts</code> for å fylle trenden.
              </div>
            ) : (
              <div style={{ width: "100%", height: 320 }} data-testid="chart-drift-trend">
                <ResponsiveContainer>
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid stroke="#27272a" strokeDasharray="3 3" />
                    <XAxis dataKey="ts" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                    <YAxis
                      tick={{ fill: "#a1a1aa", fontSize: 11 }}
                      domain={[0, 100]}
                      unit="%"
                    />
                    <RTooltip
                      contentStyle={{ background: "#18181b", border: "1px solid #3f3f46", fontSize: 12 }}
                      labelStyle={{ color: "#e4e4e7" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="intent" name="Intent-presisjon" stroke="#34d399" dot={false} strokeWidth={2} />
                    <Line type="monotone" dataKey="deflection" name="Deflection-rate" stroke="#60a5fa" dot={false} strokeWidth={2} />
                    <Line type="monotone" dataKey="hallucination" name="Hallusinasjons-rate" stroke="#f87171" dot={false} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <div className="p-4">
            <h2 className="text-sm font-semibold text-zinc-200 mb-2">Historiske kjøringer</h2>
            {chartData.length === 0 ? (
              <div className="text-sm text-zinc-500">Ingen rader.</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-xs text-zinc-400">
                  <tr>
                    <th className="text-left py-1">Tidspunkt</th>
                    <th className="text-right">Cases</th>
                    <th className="text-right">Intent</th>
                    <th className="text-right">Deflection</th>
                    <th className="text-right">Hallusinasjon</th>
                    <th className="text-right">Feilet</th>
                  </tr>
                </thead>
                <tbody>
                  {[...(data?.points ?? [])].reverse().slice(0, 30).map((p) => (
                    <tr key={p.generated_at} className="border-t border-zinc-800" data-testid={`row-run-${p.generated_at}`}>
                      <td className="py-1 text-zinc-200">{formatDate(p.generated_at)}</td>
                      <td className="text-right text-zinc-300">{p.total_cases}</td>
                      <td className="text-right text-zinc-300">{formatPct(p.intent_precision)}</td>
                      <td className="text-right text-zinc-300">{formatPct(p.deflection_rate_actual)}</td>
                      <td className="text-right text-zinc-300">{formatPct(p.hallucination_rate)}</td>
                      <td className="text-right text-zinc-300">{p.failed_cases}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data?.sourceDir && (
              <div className="text-xs text-zinc-500 mt-3">Kilde: <code className="text-zinc-400">{data.sourceDir}</code></div>
            )}
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <Card>
      <div className="p-3">
        <div className="text-xs text-zinc-400">{label}</div>
        <div className="text-xl font-semibold text-zinc-100" data-testid={testId}>{value}</div>
      </div>
    </Card>
  );
}
