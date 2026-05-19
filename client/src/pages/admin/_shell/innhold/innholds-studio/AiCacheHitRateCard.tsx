// Task #2208 — Vis treff-raten for AI-forslag-cachen i innholds-studio.
// Cachen logges allerede hver 50. request server-side; denne widgeten
// gjør tallene synlige for redaktørene ("X% av forslag returneres instant").
//
// Task #2219 — Konverter treff til spart kostnad i kroner. Estimatet er
// hardkodet basert på MODEL=gpt-4o-mini og MAX_TOKENS_BY_FIELD i
// `server/routes/admin-articles-suggestions.ts` (40/90/220 ≈ 117 snitt
// output-tokens). Anta ~400 input-tokens i snitt (system + prompt).
// gpt-4o-mini: $0.15/1M input, $0.60/1M output ⇒ ~0.000130 USD/miss.
// Med USD/NOK ≈ 10.5 ⇒ ~0.00137 NOK/miss. Juster `COST_PER_MISS_NOK`
// hvis modell, pris eller token-budsjett endrer seg.
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "../../shared/_shell";
import {
  useSuggestionCacheStats,
  useSuggestionCacheHistory,
  type SuggestionCacheHistoryPoint,
} from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StateNote, ErrorNote } from "./helpers";

function formatPct(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`;
}

// Hardkodet estimat — se topp-kommentar for utregning.
const COST_PER_MISS_NOK = 0.00137;

function formatNok(amount: number): string {
  if (amount < 1) {
    return `${amount.toLocaleString("nb-NO", { maximumFractionDigits: 2 })} kr`;
  }
  if (amount < 100) {
    return `${amount.toLocaleString("nb-NO", { maximumFractionDigits: 1 })} kr`;
  }
  return `${Math.round(amount).toLocaleString("nb-NO")} kr`;
}

function HistorySparkline({
  points,
  range,
}: {
  points: SuggestionCacheHistoryPoint[];
  range: "24h" | "7d";
}) {
  const width = 280;
  const height = 56;
  const padding = 4;

  if (!points || points.length < 2) {
    return (
      <div
        className="text-[11px] text-slate-400 italic"
        data-testid="text-ai-cache-history-empty"
      >
        Ikke nok historikk ennå — snapshots tas hver time.
      </div>
    );
  }

  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const xs = points.map((_, i) => padding + (i / (points.length - 1)) * innerW);
  const ys = points.map(
    (p) => padding + innerH - p.hitRate * innerH,
  );
  const linePoints = xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(" ");
  const areaPoints =
    `${padding},${height - padding} ` +
    linePoints +
    ` ${padding + innerW},${height - padding}`;

  const last = points[points.length - 1];
  const first = points[0];
  const trend = last.hitRate - first.hitRate;
  const trendLabel =
    trend > 0.005 ? `+${formatPct(trend)}` : trend < -0.005 ? formatPct(trend) : "stabil";
  const trendColor =
    trend > 0.005 ? "text-emerald-600" : trend < -0.005 ? "text-rose-600" : "text-slate-500";

  return (
    <div className="space-y-1" data-testid="chart-ai-cache-history">
      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full"
        role="img"
        aria-label="Historisk treff-rate for AI-cachen"
      >
        <defs>
          <linearGradient id="ai-cache-spark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={areaPoints} fill="url(#ai-cache-spark)" />
        <polyline
          points={linePoints}
          fill="none"
          stroke="#7c3aed"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex items-center justify-between text-[10px] text-slate-500">
        <span data-testid="text-ai-cache-history-range">
          {range === "7d" ? "Siste 7 dager" : "Siste 24 timer"} · {points.length} punkter
        </span>
        <span className={trendColor} data-testid="text-ai-cache-history-trend">
          {trendLabel}
        </span>
      </div>
    </div>
  );
}

function formatResetAt(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("nb-NO", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function AiCacheHitRateCard() {
  const q = useSuggestionCacheStats();
  const [range, setRange] = useState<"24h" | "7d">("24h");
  const history = useSuggestionCacheHistory(range);

  // Task #2219 — Summer treff over valgt periode og estimer spart kostnad.
  // Vi bruker history-punktene (per-time-deltas) i stedet for de kumulative
  // tellerne i `q.data`, slik at beløpet matcher range-velgeren.
  const savings = useMemo(() => {
    const points = history.data?.points;
    if (!points || points.length === 0) return null;
    let hits = 0;
    for (const p of points) hits += p.hitsL1 + p.hitsL2;
    return { hits, nok: hits * COST_PER_MISS_NOK };
  }, [history.data]);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const resetMut = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/ai/suggestion-cache-stats/reset"),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/admin/ai/suggestion-cache-stats"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["/api/admin/ai/suggestion-cache-stats/history"],
      });
      toast({ title: "Tellerne er nullstilt" });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke nullstille",
        description: String((err as Error).message ?? err),
        variant: "destructive",
      });
    },
  });

  return (
    <Card
      title="AI-forslag · cache-treffrate"
      subtitle="Hvor mye av AI-forslagene som returneres instant fra cachen"
      action={
        <div className="flex items-center gap-1">
          <div className="flex items-center rounded border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setRange("24h")}
              className={`text-[11px] px-2 py-1 ${range === "24h" ? "bg-slate-100 font-semibold" : "hover:bg-slate-50"}`}
              data-testid="btn-ai-cache-range-24h"
            >
              24t
            </button>
            <button
              type="button"
              onClick={() => setRange("7d")}
              className={`text-[11px] px-2 py-1 border-l border-slate-200 ${range === "7d" ? "bg-slate-100 font-semibold" : "hover:bg-slate-50"}`}
              data-testid="btn-ai-cache-range-7d"
            >
              7d
            </button>
          </div>
          <button
            type="button"
            onClick={() => resetMut.mutate()}
            disabled={resetMut.isPending}
            className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-ai-cache-reset"
          >
            {resetMut.isPending ? "Nullstiller…" : "Nullstill tellere"}
          </button>
        </div>
      }
    >
      {q.isLoading && (
        <StateNote testId="state-ai-cache-loading">Henter cache-status…</StateNote>
      )}
      {q.isError && (
        <ErrorNote
          testId="state-ai-cache-error"
          message={`Kunne ikke hente cache-status: ${(q.error as Error).message}`}
        />
      )}
      {q.isSuccess && q.data && (() => {
        const total = q.data.hitsL1 + q.data.hitsL2 + q.data.misses;
        return (
          <div className="space-y-3" data-testid="card-ai-cache-stats">
            <div className="flex items-baseline gap-2">
              <div
                className="text-3xl font-bold text-violet-600 tabular-nums"
                data-testid="text-ai-cache-hitrate"
              >
                {total > 0 ? formatPct(q.data.hitRate) : "—"}
              </div>
              <div className="text-[11px] text-slate-500">
                av {total.toLocaleString("nb-NO")} forslag-kall
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded border border-slate-100 p-2">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">
                  L1 (minne)
                </div>
                <div
                  className="text-sm font-semibold tabular-nums"
                  data-testid="text-ai-cache-l1"
                >
                  {q.data.hitsL1.toLocaleString("nb-NO")}
                </div>
              </div>
              <div className="rounded border border-slate-100 p-2">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">
                  L2 (DB)
                </div>
                <div
                  className="text-sm font-semibold tabular-nums"
                  data-testid="text-ai-cache-l2"
                >
                  {q.data.hitsL2.toLocaleString("nb-NO")}
                </div>
              </div>
              <div className="rounded border border-slate-100 p-2">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">
                  Bom
                </div>
                <div
                  className="text-sm font-semibold tabular-nums"
                  data-testid="text-ai-cache-misses"
                >
                  {q.data.misses.toLocaleString("nb-NO")}
                </div>
              </div>
            </div>
            <div className="text-[10px] text-slate-400">
              L1-størrelse: {q.data.l1Size} · siden{" "}
              {formatResetAt(q.data.resetAt)}
            </div>
            <div className="pt-2 border-t border-slate-100">
              {history.isLoading && (
                <StateNote testId="state-ai-cache-history-loading">
                  Henter historikk…
                </StateNote>
              )}
              {history.isError && (
                <ErrorNote
                  testId="state-ai-cache-history-error"
                  message={`Kunne ikke hente historikk: ${(history.error as Error).message}`}
                />
              )}
              {history.isSuccess && history.data && (
                <HistorySparkline points={history.data.points} range={range} />
              )}
              {history.isSuccess && savings && (
                <div
                  className="mt-2 flex items-baseline justify-between rounded bg-emerald-50 border border-emerald-100 px-2 py-1.5"
                  data-testid="row-ai-cache-savings"
                >
                  <span className="text-[11px] text-emerald-800">
                    {range === "7d" ? "Spart siste 7 dager" : "Spart siste 24 timer"}
                  </span>
                  <span
                    className="text-sm font-semibold text-emerald-700 tabular-nums"
                    data-testid="text-ai-cache-savings"
                    title={`${savings.hits.toLocaleString("nb-NO")} treff × ~${COST_PER_MISS_NOK.toLocaleString("nb-NO", { maximumFractionDigits: 5 })} kr/miss (gpt-4o-mini)`}
                  >
                    ~{formatNok(savings.nok)}
                  </span>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </Card>
  );
}
