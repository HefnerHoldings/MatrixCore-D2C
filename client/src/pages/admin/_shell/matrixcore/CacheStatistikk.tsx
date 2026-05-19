// Task #1060 — Drift-konsoll → Cache-statistikk.
//
// Viser hit-rate, hits, misses og størrelse for in-memory-cachene som
// holder produkt-rating-aggregat (`server/storage/storefront.ts`,
// Task #1052) og storefront-produktliste-joinen (Task #1061). Tallene
// polles med jevne mellomrom så admin slipper å grep'e server-loggen
// for `RATING_AGG_CACHE`/`STOREFRONT_LIST_CACHE`-radene som dispatchen
// skriver hver 50. request.
//
// Task #1069 — Storefront-list-cachen ble lagt til side om side med
// rating-cachen så ops kan bekrefte at /products faktisk treffer cachen
// etter en deploy / bursty admin-skriv.
import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface CacheStats {
  hits: number;
  misses: number;
  size: number;
  hitRate: number;
  fetchedAt: string;
}

interface ClearResponse {
  cleared: number;
  stats: CacheStats;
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
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Cache-statistikk"]}
      pageTitle="Cache-statistikk"
      pageSubtitle={"Live tall for in-memory-cachene som beskytter dyre databasespørringer. Polles automatisk hvert 5. sekund."}
      nav={matrixcoreNav("cache-stats")}
      accent={accent}
      activeHub="matrixcore"
    >
      <CacheCard
        title="Storefront-produktliste"
        subtitle={"60 s TTL-cache for join + bilder bak /products. Treffes av storefronten ved listing av produkter."}
        endpoint="/api/admin/cache-stats/storefront-products"
        clearEndpoint="/api/admin/cache-stats/storefront-products/clear"
        sizeUnit="oppføringer"
        testIdPrefix="storefront"
        clearHint="Cachen invalideres automatisk ved produkt-, lager-, pris- eller bilde-skriv. Bruk knappen til høyre kun for QA / feilsøking."
      />

      <div className="mt-4">
        <CacheCard
          title="Produkt-rating-aggregat"
          subtitle="Per-slug TTL-cache (60 s) for godkjente anmeldelser. Treffes av /products-listen i storefronten."
          endpoint="/api/admin/cache-stats/rating"
          clearEndpoint="/api/admin/cache-stats/rating/clear"
          sizeUnit="slugs"
          testIdPrefix="rating"
          clearHint="Cachen invalideres automatisk når en anmeldelse blir godkjent, avvist eller slettet. Bruk knappen til høyre kun for QA / feilsøking."
        />
      </div>
    </NerveShell>
  );
}

function CacheCard({
  title,
  subtitle,
  endpoint,
  clearEndpoint,
  sizeUnit,
  testIdPrefix,
  clearHint,
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  clearEndpoint: string;
  sizeUnit: string;
  testIdPrefix: string;
  clearHint: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast } = useToast();

  const statsQ = useQuery({
    queryKey: [endpoint],
    queryFn: () => fetchJson<CacheStats>(endpoint),
    refetchInterval: 5_000,
  });

  const clearMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", clearEndpoint);
      return (await res.json()) as ClearResponse;
    },
    onSuccess: (data) => {
      qc.setQueryData([endpoint], data.stats);
      qc.invalidateQueries({ queryKey: [endpoint] });
      toast({
        title: "Cache tømt",
        description: t("cacheStatistikk.oppfoeringFjernetCachen", { datacleared: data.cleared, titletoLowerCase: title.toLowerCase() }),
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
    <Card title={title} subtitle={subtitle}>
      {statsQ.isLoading && !data ? (
        <div className="text-[12px] text-slate-500" data-testid={`text-cache-loading-${testIdPrefix}`}>
          Laster cache-statistikk…
        </div>
      ) : statsQ.isError ? (
        <div
          className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
          data-testid={`text-cache-error-${testIdPrefix}`}
        >
          {"Klarte ikke å hente cache-statistikk."}
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-4 gap-3">
            <Metric
              testId={`metric-hit-rate-${testIdPrefix}`}
              label="Hit-rate"
              value={formatPct(data.hitRate)}
              tone={rateTone(data.hitRate, total)}
              hint={total < 10 ? "For få requests til å være meningsfullt enda." : undefined}
            />
            <Metric
              testId={`metric-hits-${testIdPrefix}`}
              label="Hits"
              value={data.hits.toLocaleString("nb-NO")}
            />
            <Metric
              testId={`metric-misses-${testIdPrefix}`}
              label="Misses"
              value={data.misses.toLocaleString("nb-NO")}
            />
            <Metric
              testId={`metric-size-${testIdPrefix}`}
              label={"Cache-størrelse"}
              value={`${data.size.toLocaleString("nb-NO")} ${sizeUnit}`}
            />
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
            <span data-testid={`text-fetched-at-${testIdPrefix}`}>Hentet: {formatTime(data.fetchedAt)}</span>
            <span className="tabular-nums" data-testid={`text-total-requests-${testIdPrefix}`}>
              {total.toLocaleString("nb-NO")} requests totalt siden serverstart
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="text-[11px] text-slate-500 max-w-[60%]">{clearHint}</div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => statsQ.refetch()}
                disabled={statsQ.isFetching}
                className="text-[12px] px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50 rounded disabled:opacity-50"
                data-testid={`button-refresh-${testIdPrefix}`}
              >
                {statsQ.isFetching ? "Oppdaterer…" : "Oppdater nå"}
              </button>
              <button
                type="button"
                onClick={() => clearMutation.mutate()}
                disabled={clearMutation.isPending || data.size === 0}
                className="text-[12px] px-3 py-1.5 bg-amber-600 text-white hover:bg-amber-700 rounded disabled:opacity-50"
                data-testid={`button-clear-cache-${testIdPrefix}`}
              >
                {clearMutation.isPending ? "Tømmer…" : "Tøm cache"}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </Card>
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
