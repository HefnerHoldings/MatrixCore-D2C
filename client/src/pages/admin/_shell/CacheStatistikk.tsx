// Task #1060 — Drift-konsoll → Cache-statistikk.
//
// Viser hit-rate, hits, misses og størrelse for in-memory-cachen som
// holder produkt-rating-aggregat (`server/storage/storefront.ts`,
// Task #1052). Tallene polles med jevne mellomrom så admin slipper å
// grep'e server-loggen for `RATING_AGG_CACHE`-radene som dispatchen
// skriver hver 50. request.
import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.amber;

interface RatingCacheStats {
  hits: number;
  misses: number;
  size: number;
  hitRate: number;
  fetchedAt: string;
}

interface ClearResponse {
  cleared: number;
  stats: RatingCacheStats;
}

function formatPct(rate: number): string {
  if (!Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(1)} %`;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO");
}

function rateTone(rate: number, total: number): "ok" | "warn" | "crit" | "info" | "neutral" {
  if (total < 10) return "neutral";
  if (rate >= 0.8) return "ok";
  if (rate >= 0.5) return "warn";
  return "crit";
}

export default function CacheStatistikk() {
  const qc = useQueryClient();
  const { toast } = useToast();

  const statsQ = useQuery({
    queryKey: ["/api/admin/cache-stats/rating"],
    queryFn: () => fetchJson<RatingCacheStats>("/api/admin/cache-stats/rating"),
    refetchInterval: 5_000,
  });

  const clearMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cache-stats/rating/clear");
      return (await res.json()) as ClearResponse;
    },
    onSuccess: (data) => {
      qc.setQueryData(["/api/admin/cache-stats/rating"], data.stats);
      qc.invalidateQueries({ queryKey: ["/api/admin/cache-stats/rating"] });
      toast({
        title: "Cache tømt",
        description: `${data.cleared} oppføring(er) fjernet fra rating-cachen.`,
      });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke tømme cache",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  const data = statsQ.data;
  const total = useMemo(() => (data ? data.hits + data.misses : 0), [data]);

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Cache-statistikk"]}
      pageTitle="Cache-statistikk"
      pageSubtitle="Live tall for in-memory-cachene som beskytter dyre databasespørringer. Polles automatisk hvert 5. sekund."
      nav={matrixcoreNav("cache-stats")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card
        title="Produkt-rating-aggregat"
        subtitle="Per-slug TTL-cache (60 s) for godkjente anmeldelser. Treffes av /products-listen i storefronten."
      >
        {statsQ.isLoading && !data ? (
          <div className="text-[12px] text-slate-500" data-testid="text-cache-loading">
            Laster cache-statistikk…
          </div>
        ) : statsQ.isError ? (
          <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1" data-testid="text-cache-error">
            Klarte ikke å hente cache-statistikk.
          </div>
        ) : data ? (
          <>
            <div className="grid grid-cols-4 gap-3">
              <Metric
                testId="metric-hit-rate"
                label="Hit-rate"
                value={formatPct(data.hitRate)}
                tone={rateTone(data.hitRate, total)}
                hint={total < 10 ? "For få requests til å være meningsfullt enda." : undefined}
              />
              <Metric testId="metric-hits" label="Hits" value={data.hits.toLocaleString("nb-NO")} />
              <Metric testId="metric-misses" label="Misses" value={data.misses.toLocaleString("nb-NO")} />
              <Metric testId="metric-size" label="Cache-størrelse" value={`${data.size.toLocaleString("nb-NO")} slugs`} />
            </div>

            <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
              <span data-testid="text-fetched-at">Hentet: {formatTime(data.fetchedAt)}</span>
              <span className="tabular-nums" data-testid="text-total-requests">
                {total.toLocaleString("nb-NO")} requests totalt siden serverstart
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500 max-w-[60%]">
                Cachen invalideres automatisk når en anmeldelse blir godkjent, avvist eller slettet.
                Bruk knappen til høyre kun for QA / feilsøking.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => statsQ.refetch()}
                  disabled={statsQ.isFetching}
                  className="text-[12px] px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50 rounded disabled:opacity-50"
                  data-testid="button-refresh"
                >
                  {statsQ.isFetching ? "Oppdaterer…" : "Oppdater nå"}
                </button>
                <button
                  type="button"
                  onClick={() => clearMutation.mutate()}
                  disabled={clearMutation.isPending || data.size === 0}
                  className="text-[12px] px-3 py-1.5 bg-amber-600 text-white hover:bg-amber-700 rounded disabled:opacity-50"
                  data-testid="button-clear-cache"
                >
                  {clearMutation.isPending ? "Tømmer…" : "Tøm cache"}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </Card>
    </NerveShell>
  );
}

function Metric({
  label,
  value,
  tone,
  hint,
  testId,
}: {
  label: string;
  value: string;
  tone?: "ok" | "warn" | "crit" | "info" | "neutral";
  hint?: string;
  testId: string;
}) {
  return (
    <div className="border border-slate-200 rounded-md px-3 py-3 bg-white" data-testid={testId}>
      <div className="text-[10px] tracking-wider text-slate-500 uppercase">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <div className="text-[20px] font-semibold text-slate-900 tabular-nums">{value}</div>
        {tone && tone !== "neutral" ? (
          <StatusPill tone={tone}>{tone === "ok" ? "OK" : tone === "warn" ? "LAV" : "KRITISK"}</StatusPill>
        ) : null}
      </div>
      {hint ? <div className="mt-1 text-[11px] text-slate-500">{hint}</div> : null}
    </div>
  );
}
