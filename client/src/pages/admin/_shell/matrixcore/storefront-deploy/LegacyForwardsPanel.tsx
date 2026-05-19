// Task #2266 — LegacyForwardsPanel: viser hvilke v1-endepunkter som fortsatt
// round-tripper gjennom legacy-koden, med rullerende sparkline + trend.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, Play, RefreshCw } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { Button } from "@/components/ui/button";
import { useAdminMe } from "@/hooks/useAdminMe";
import { Card } from "../../shared/_shell";
import { formatTime } from "./helpers";

interface LegacyForwardEndpoint {
  endpoint: string;
  lastHour: number;
  last24h: number;
  total: number;
  hourly: number[];
}

interface LegacyForwardSnapshot {
  startedAt: string;
  hours: number;
  endpoints: LegacyForwardEndpoint[];
}

// Task #2269 — Prune-status (siste kjøring + stale-watch) fra
// `automation_runs` (kind=`storefront_legacy_forwards_prune`).
interface LegacyForwardsPruneStatus {
  lastRun: {
    startedAt: string | null;
    finishedAt: string | null;
    status: "completed" | "failed" | "running" | null;
    errorMessage: string | null;
    retentionDays: number | null;
    cutoffAt: string | null;
    deleted: number | null;
  } | null;
  lastSuccessAt: string | null;
  isStale: boolean;
  staleThresholdHours: number;
}

function Sparkline({ values }: { values: number[] }) {
  const w = 96;
  const h = 22;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(h - (v / max) * (h - 2) - 1).toFixed(2)}`)
    .join(" ");
  return (
    <svg width={w} height={h} className="block" aria-hidden="true">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function trendIndicator(hourly: number[]): { label: string; tone: "down" | "up" | "flat" } {
  if (hourly.length < 4) return { label: "—", tone: "flat" };
  const half = Math.floor(hourly.length / 2);
  const first = hourly.slice(0, half).reduce((a, b) => a + b, 0);
  const second = hourly.slice(half).reduce((a, b) => a + b, 0);
  if (first === 0 && second === 0) return { label: "ingen trafikk", tone: "flat" };
  if (second < first) return { label: "trender ned ↓", tone: "down" };
  if (second > first) return { label: "trender opp ↑", tone: "up" };
  return { label: "stabil →", tone: "flat" };
}

export function LegacyForwardsPanel() {
  const { data, isLoading, error, refetch, isFetching } = useQuery<LegacyForwardSnapshot>({
    queryKey: ["/api/admin/storefront-legacy-forwards"],
    queryFn: () => apiRequest<LegacyForwardSnapshot>("/api/admin/storefront-legacy-forwards"),
    refetchInterval: 30_000,
  });

  // Task #2269 — Vis prune-status (sist kjørt + antall slettet) og en
  // stale-banner hvis siste vellykkede kjøring er > 26 t gammel.
  const pruneStatusQuery = useQuery<LegacyForwardsPruneStatus>({
    queryKey: ["/api/admin/storefront-legacy-forwards/prune-status"],
    queryFn: () =>
      apiRequest<LegacyForwardsPruneStatus>("/api/admin/storefront-legacy-forwards/prune-status"),
    refetchInterval: 60_000,
  });

  return (
    <Card
      title="V1-endepunkter som fortsatt bruker legacy-kode"
      subtitle={
        data
          ? `Tellere siden ${formatTime(data.startedAt)} (in-memory, nullstilles ved restart). Rullerende ${data.hours}t-vindu.`
          : "Telemetri for callLegacy-forwarding."
      }
      action={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="button-refresh-legacy-forwards"
        >
          {isFetching ? (
            <Loader2 size={14} className="animate-spin mr-2" />
          ) : (
            <RefreshCw size={14} className="mr-2" />
          )}
          Oppdater
        </Button>
      }
    >
      <LegacyForwardsPruneStatusBlock query={pruneStatusQuery} pruneQueryKey={["/api/admin/storefront-legacy-forwards/prune-status"]} />
      {isLoading ? (
        <div className="text-xs text-stone-500" data-testid="text-legacy-forwards-loading">
          Laster…
        </div>
      ) : error ? (
        <div className="text-xs text-red-700" data-testid="text-legacy-forwards-error">
          Kunne ikke hente telemetri: {error instanceof Error ? error.message : "ukjent feil"}
        </div>
      ) : !data || data.endpoints.length === 0 ? (
        <div
          className="flex items-start gap-2 text-xs text-stone-500"
          data-testid="text-legacy-forwards-empty"
        >
          <Info size={14} className="text-stone-400 mt-0.5" />
          <div>
            Ingen v1-kall har gått gjennom legacy-koden siden prosess-start. Det er et godt
            tegn — sunset av legacy-stien kan vurderes.
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto" data-testid="block-legacy-forwards">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-stone-500 border-b border-stone-200">
                <th className="py-2 pr-3 font-medium">V1-endepunkt</th>
                <th className="py-2 px-3 font-medium text-right">Siste time</th>
                <th className="py-2 px-3 font-medium text-right">Siste 24t</th>
                <th className="py-2 px-3 font-medium text-right">Totalt</th>
                <th className="py-2 px-3 font-medium">Trend (24t)</th>
                <th className="py-2 pl-3 font-medium">Indikator</th>
              </tr>
            </thead>
            <tbody>
              {data.endpoints.map((ep) => {
                const trend = trendIndicator(ep.hourly);
                const toneClass =
                  trend.tone === "down"
                    ? "text-emerald-700"
                    : trend.tone === "up"
                      ? "text-red-700"
                      : "text-stone-500";
                return (
                  <tr
                    key={ep.endpoint}
                    className="border-b border-stone-100 last:border-b-0"
                    data-testid={`row-legacy-forward-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                  >
                    <td className="py-2 pr-3 font-mono text-stone-800">{ep.endpoint}</td>
                    <td
                      className="py-2 px-3 text-right font-mono"
                      data-testid={`text-legacy-last-hour-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                    >
                      {ep.lastHour}
                    </td>
                    <td
                      className="py-2 px-3 text-right font-mono"
                      data-testid={`text-legacy-last-24h-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                    >
                      {ep.last24h}
                    </td>
                    <td
                      className="py-2 px-3 text-right font-mono"
                      data-testid={`text-legacy-total-${ep.endpoint.replace(/[^a-z0-9]+/gi, "_")}`}
                    >
                      {ep.total}
                    </td>
                    <td className={`py-2 px-3 ${toneClass}`}>
                      <Sparkline values={ep.hourly} />
                    </td>
                    <td className={`py-2 pl-3 ${toneClass}`}>{trend.label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function LegacyForwardsPruneStatusBlock({
  query,
  pruneQueryKey,
}: {
  query: ReturnType<typeof useQuery<LegacyForwardsPruneStatus>>;
  pruneQueryKey: readonly unknown[];
}) {
  const { data, isLoading, error } = query;
  const qc = useQueryClient();
  const adminMe = useAdminMe();
  // Task #2272 — Kun superadmin (frontId === null) kan trigge prunen manuelt;
  // serveren håndhever det samme via requireSuperAdmin.
  const isSuperadmin = adminMe.user?.frontId === null;
  const runNowMutation = useMutation<
    { ok: boolean; error?: string },
    Error,
    void
  >({
    mutationFn: () =>
      apiRequest<{ ok: boolean; error?: string }>(
        "/api/admin/storefront-legacy-forwards/prune-status/run-now",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: pruneQueryKey });
    },
  });
  if (isLoading) {
    return (
      <div
        className="mb-3 text-[11px] text-stone-500"
        data-testid="text-legacy-prune-loading"
      >
        Laster prune-status…
      </div>
    );
  }
  if (error || !data) {
    return (
      <div
        className="mb-3 text-[11px] text-stone-500"
        data-testid="text-legacy-prune-error"
      >
        Kunne ikke hente prune-status.
      </div>
    );
  }

  const { lastRun, lastSuccessAt, isStale, staleThresholdHours } = data;
  const lastTs = lastRun?.finishedAt ?? lastRun?.startedAt ?? null;
  const failed = lastRun?.status === "failed";

  return (
    <div className="mb-3 space-y-2" data-testid="block-legacy-prune-status">
      {isStale && (
        <div
          className="flex items-start gap-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1.5"
          data-testid="banner-legacy-prune-stale"
        >
          <Info size={13} className="text-amber-700 mt-0.5" />
          <div>
            <span className="font-medium">Prune-jobben virker stille.</span>{" "}
            {lastSuccessAt
              ? `Siste vellykkede kjøring var ${formatTime(lastSuccessAt)} — eldre enn ${staleThresholdHours} t.`
              : "Ingen vellykkede kjøringer er registrert ennå."}
            {" "}Sjekk scheduler-helsen.
          </div>
        </div>
      )}
      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] rounded px-2 py-1.5 border ${
          failed
            ? "text-rose-800 bg-rose-50 border-rose-200"
            : "text-stone-600 bg-stone-50 border-stone-200"
        }`}
      >
        <span>
          <span className="text-stone-500">Sist kjørt:</span>{" "}
          <span className="font-mono" data-testid="text-legacy-prune-last-run">
            {lastTs ? formatTime(lastTs) : "—"}
          </span>
        </span>
        <span>
          <span className="text-stone-500">Status:</span>{" "}
          <span className="font-mono" data-testid="text-legacy-prune-status">
            {lastRun?.status ?? "—"}
          </span>
        </span>
        <span>
          <span className="text-stone-500">Slettet:</span>{" "}
          <span className="font-mono" data-testid="text-legacy-prune-deleted">
            {lastRun?.deleted ?? 0}
          </span>
        </span>
        {lastRun?.retentionDays !== null && lastRun?.retentionDays !== undefined && (
          <span>
            <span className="text-stone-500">Retention:</span>{" "}
            <span className="font-mono">{lastRun.retentionDays} d</span>
          </span>
        )}
        {failed && lastRun?.errorMessage && (
          <span
            className="basis-full text-rose-700"
            data-testid="text-legacy-prune-error-message"
          >
            {lastRun.errorMessage}
          </span>
        )}
        {isSuperadmin && (
          <span className="ml-auto flex items-center gap-2">
            {runNowMutation.isError && (
              <span
                className="text-rose-700"
                data-testid="text-legacy-prune-run-now-error"
              >
                {runNowMutation.error instanceof Error
                  ? runNowMutation.error.message
                  : "Kunne ikke kjøre prune"}
              </span>
            )}
            {runNowMutation.isSuccess && !runNowMutation.isPending && (
              <span
                className="text-emerald-700"
                data-testid="text-legacy-prune-run-now-success"
              >
                Prune kjørt.
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => runNowMutation.mutate()}
              disabled={runNowMutation.isPending}
              data-testid="button-legacy-prune-run-now"
            >
              {runNowMutation.isPending ? (
                <Loader2 size={12} className="animate-spin mr-1.5" />
              ) : (
                <Play size={12} className="mr-1.5" />
              )}
              {runNowMutation.isPending ? "Kjører…" : "Kjør prune nå"}
            </Button>
          </span>
        )}
      </div>
    </div>
  );
}
