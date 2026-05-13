// Task #2208 — Vis treff-raten for AI-forslag-cachen i innholds-studio.
// Cachen logges allerede hver 50. request server-side; denne widgeten
// gjør tallene synlige for redaktørene ("X% av forslag returneres instant").
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "../_shell";
import { useSuggestionCacheStats } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StateNote, ErrorNote } from "./helpers";

function formatPct(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`;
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const resetMut = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/admin/ai/suggestion-cache-stats/reset"),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["/api/admin/ai/suggestion-cache-stats"],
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
        <button
          type="button"
          onClick={() => resetMut.mutate()}
          disabled={resetMut.isPending}
          className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
          data-testid="btn-ai-cache-reset"
        >
          {resetMut.isPending ? "Nullstiller…" : "Nullstill tellere"}
        </button>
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
          </div>
        );
      })()}
    </Card>
  );
}
