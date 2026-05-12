// Task #2127 — Spesial-rendring av `budget_pacing_burnout`-signaler i
// inbox-panelene. Viser pacing-detaljer (dager igjen, dagrate, projisert
// tomdato, budsjett-progress) og lar admin pause kampanjen eller øke
// budsjettet uten å forlate inbox-en. Brukes både i `SmartInboxSection`
// (EcomKommandoSentral) og full-side-`InboxAlt`.

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

interface PacingContext {
  campaignId?: string;
  campaignName?: string;
  platform?: string;
  dailyRate?: number;
  daysRemaining?: number | null;
  projectedExhaustion?: string | null;
  remainingBudget?: number;
  budget?: number;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function formatKr(value: number | null): string {
  if (value === null) return "—";
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(Math.round(value)) + " kr";
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "snart";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "snart";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
}

export function PacingSignalCard({
  signalId,
  context,
  onAction,
}: {
  signalId: string;
  context: Record<string, unknown> | null | undefined;
  onAction?: () => void;
}) {
  const ctx = (context ?? {}) as PacingContext;
  const campaignId = typeof ctx.campaignId === "string" ? ctx.campaignId : null;
  const dailyRate = num(ctx.dailyRate);
  const daysRemaining = num(ctx.daysRemaining);
  const remaining = num(ctx.remainingBudget);
  const budget = num(ctx.budget);
  const platform = typeof ctx.platform === "string" ? ctx.platform : null;
  const campaignName = typeof ctx.campaignName === "string" ? ctx.campaignName : null;

  const spentPct = budget && budget > 0 && remaining !== null
    ? Math.min(100, Math.max(0, ((budget - remaining) / budget) * 100))
    : 0;

  const qc = useQueryClient();
  const [showBudget, setShowBudget] = useState(false);
  const suggestedBudget = budget ? Math.round(budget * 1.25) : null;
  const [budgetInput, setBudgetInput] = useState<string>(
    suggestedBudget ? String(suggestedBudget) : "",
  );
  const [error, setError] = useState<string | null>(null);

  const invalidateInbox = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/inbox/signals"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    onAction?.();
  };

  const patchCampaign = async (body: Record<string, unknown>) => {
    if (!campaignId) throw new Error("Mangler campaignId");
    const r = await fetch(`/api/admin/ads/campaigns/${campaignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
    }
    return r.json();
  };

  const pauseMut = useMutation({
    mutationFn: () => patchCampaign({ status: "paused" }),
    onSuccess: invalidateInbox,
    onError: (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
  });

  const budgetMut = useMutation({
    mutationFn: () => {
      const n = Number(budgetInput);
      if (!Number.isFinite(n) || n <= 0) throw new Error("Ugyldig beløp");
      return patchCampaign({ budget: Math.round(n) });
    },
    onSuccess: () => {
      setShowBudget(false);
      invalidateInbox();
    },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
  });

  const severity = daysRemaining !== null && daysRemaining <= 2 ? "crit" : "warn";
  const barCls = severity === "crit" ? "bg-rose-500" : "bg-amber-500";

  return (
    <div
      className="mt-2 border border-slate-200 rounded-md bg-white p-3"
      data-testid={`pacing-card-${signalId}`}
    >
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
          Pacing
        </div>
        {platform ? (
          <span
            className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600"
            data-testid={`pacing-platform-${signalId}`}
          >
            {platform}
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <div>
          <div className="text-[10px] font-mono uppercase text-slate-400">Dager igjen</div>
          <div
            className={`text-[15px] font-semibold ${severity === "crit" ? "text-rose-700" : "text-amber-700"}`}
            data-testid={`pacing-days-${signalId}`}
          >
            {daysRemaining !== null ? daysRemaining.toFixed(1) : "—"}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-slate-400">Dagrate</div>
          <div className="text-[13px] font-semibold text-slate-800" data-testid={`pacing-daily-${signalId}`}>
            {formatKr(dailyRate)}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-slate-400">Tom ca.</div>
          <div className="text-[13px] font-semibold text-slate-800" data-testid={`pacing-exhaustion-${signalId}`}>
            {formatDate(ctx.projectedExhaustion ?? null)}
          </div>
        </div>
      </div>

      <div className="mb-1 flex items-baseline justify-between text-[11px] text-slate-600">
        <span>
          Brukt {formatKr(budget !== null && remaining !== null ? budget - remaining : null)} av {formatKr(budget)}
        </span>
        <span className="font-mono text-slate-500" data-testid={`pacing-pct-${signalId}`}>
          {spentPct.toFixed(0)}%
        </span>
      </div>
      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full ${barCls}`}
          style={{ width: `${spentPct}%` }}
          data-testid={`pacing-bar-${signalId}`}
        />
      </div>

      {error ? (
        <div
          className="mt-2 text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1"
          data-testid={`pacing-error-${signalId}`}
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button
          type="button"
          className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          disabled={!campaignId || pauseMut.isPending}
          onClick={() => { setError(null); pauseMut.mutate(); }}
          data-testid={`button-pacing-pause-${signalId}`}
        >
          {pauseMut.isPending ? "Pauser…" : "Pause kampanje"}
        </button>
        <button
          type="button"
          className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          disabled={!campaignId}
          onClick={() => { setError(null); setShowBudget((v) => !v); }}
          data-testid={`button-pacing-increase-${signalId}`}
        >
          Øk budsjett
        </button>
        {campaignId ? (
          <a
            href={`/admin/markedsforing/kampanjer/${campaignId}`}
            className="text-[11px] font-mono text-blue-600 hover:underline ml-auto"
            data-testid={`link-pacing-detail-${signalId}`}
          >
            Åpne {campaignName ?? "kampanje"} →
          </a>
        ) : null}
      </div>

      {showBudget && campaignId ? (
        <div className="mt-2 flex items-center gap-2" data-testid={`pacing-budget-form-${signalId}`}>
          <input
            type="number"
            min={1}
            value={budgetInput}
            onChange={(e) => setBudgetInput(e.target.value)}
            className="text-[12px] font-mono border border-slate-200 rounded px-2 py-1 w-32"
            placeholder="Nytt budsjett (kr)"
            data-testid={`input-pacing-budget-${signalId}`}
          />
          <button
            type="button"
            className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
            disabled={budgetMut.isPending}
            onClick={() => { setError(null); budgetMut.mutate(); }}
            data-testid={`button-pacing-budget-save-${signalId}`}
          >
            {budgetMut.isPending ? "Lagrer…" : "Lagre"}
          </button>
          <button
            type="button"
            className="text-[11px] font-mono px-2 py-1 rounded text-slate-500 hover:text-slate-700"
            onClick={() => setShowBudget(false)}
            data-testid={`button-pacing-budget-cancel-${signalId}`}
          >
            Avbryt
          </button>
        </div>
      ) : null}
    </div>
  );
}
