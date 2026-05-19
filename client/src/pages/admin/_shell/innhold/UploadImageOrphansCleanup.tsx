// Task #2233 — Drifts-flate for den nattlige
// `upload_image_orphans_cleanup`-jobben (Task #2228 / #2230). Viser
// siste kjøring + 30-dagers stacked-bar pr. kilde + anomali-varsel
// (3× 7-dagers snitt) slik at drift faktisk ser når én kilde plutselig
// genererer uvanlig mange forlatte opplastinger.
//
// Speiler `VideoCleanupStatus`-mønsteret: stale-banner ved >26t siden
// siste vellykkede kjøring, manuell trigger begrenset til superadmin.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, innholdNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";

const accent = ACCENTS.violet;

const SOURCE_KEYS = [
  "returns_storefront",
  "returns_portal",
  "survey_ugc",
  "video_review",
  "unknown",
] as const;
type SourceKey = typeof SOURCE_KEYS[number];

const SOURCE_LABELS: Record<SourceKey, string> = {
  returns_storefront: "Retur (storefront)",
  returns_portal: "Retur (min side)",
  survey_ugc: "Undersøkelse (UGC)",
  video_review: "Video-anmeldelse",
  unknown: "Ukjent / eldre",
};

const SOURCE_COLORS: Record<SourceKey, string> = {
  returns_storefront: "#7c3aed",
  returns_portal: "#a855f7",
  survey_ugc: "#0ea5e9",
  video_review: "#f59e0b",
  unknown: "#94a3b8",
};

type DeletedBySource = Record<SourceKey, number>;

type LastRun = {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  ageHours: number | null;
  cutoffAt: string | null;
  scanned: number | null;
  imageCandidates: number | null;
  deleted: number | null;
  referenced: { returns: number; survey: number };
  deletedBySource: DeletedBySource;
  skipped: string | null;
};

type TrendDay = {
  date: string;
  bySource: DeletedBySource;
  total: number;
};

type Anomaly = {
  source: SourceKey;
  latest: number;
  baselineAvg: number;
  multiple: number;
};

type StatusResponse = {
  defaultAgeHours: number;
  lastRun: LastRun | null;
  lastSuccessAt: string | null;
  isStale: boolean;
  staleThresholdHours: number;
  trend: TrendDay[];
  trendDays: number;
  anomalies: Anomaly[];
  anomalyMultiplier: number;
  anomalyMinLatest: number;
};

type RunNowResponse = {
  ok: boolean;
  result?: {
    status: "completed" | "failed" | "skipped";
    deleted: number;
    reason?: string;
  };
  error?: string;
};

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO");
  } catch {
    return iso;
  }
}

function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("nb-NO");
}

function fmtDateShort(iso: string): string {
  try {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" });
  } catch {
    return iso;
  }
}

export default function UploadImageOrphansCleanup() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Innstillinger", "Bilde-opprydding"]}
      pageTitle="Bilde-opprydding (orphan bilde-objekter)"
      pageSubtitle={"Status, kilde-fordeling og 30-dagers trend for den nattlige jobben som rydder bort orphan bilde-objekter under uploads/."}
      nav={innholdNav("upload-image-orphans-cleanup")}
      accent={accent}
      activeHub="innhold"
    >
      <StatusPanel />
    </NerveShell>
  );
}

function StatusPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const adminMe = useAdminMe();
  const isSuperadmin = adminMe.user?.frontId === null;

  const cfgQ = useQuery<StatusResponse>({
    queryKey: ["admin", "upload-image-orphans-cleanup"] as const,
    queryFn: () => fetchJson<StatusResponse>("/api/admin/upload-image-orphans-cleanup"),
  });

  const runNowMutation = useMutation<RunNowResponse, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/upload-image-orphans-cleanup/run-now", {});
      return (await res.json()) as RunNowResponse;
    },
    onSuccess: (next) => {
      qc.invalidateQueries({ queryKey: ["admin", "upload-image-orphans-cleanup"] });
      if (next.ok && next.result) {
        toast({
          title: "Cleanup kjørt",
          description: `Slettet ${fmtNum(next.result.deleted)} orphan bilde-objekt(er).`,
        });
      } else {
        toast({
          title: "Cleanup feilet",
          description: next.error ?? "Ukjent feil",
          variant: "destructive",
        });
      }
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke kjøre cleanup",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const data = cfgQ.data;
  const lastRun = data?.lastRun ?? null;
  const lastSuccessAt = data?.lastSuccessAt ?? null;
  const isStale = data?.isStale ?? false;
  const staleThresholdHours = data?.staleThresholdHours ?? 26;
  const defaultAgeHours = data?.defaultAgeHours ?? 24;
  const trend = data?.trend ?? [];
  const anomalies = data?.anomalies ?? [];
  const anomalyMultiplier = data?.anomalyMultiplier ?? 3;
  const anomalyMinLatest = data?.anomalyMinLatest ?? 5;
  const isLoading = cfgQ.isLoading;
  const isError = cfgQ.isError;

  return (
    <>
      {!isLoading && !isError && isStale && (
        <div
          className="mb-3 text-[12px] text-rose-800 bg-rose-50 border border-rose-300 rounded px-3 py-2 flex items-start gap-2"
          role="alert"
          data-testid="banner-stale-cleanup"
        >
          <span className="font-mono uppercase tracking-wider text-[10px] px-1.5 py-0.5 rounded bg-rose-200 text-rose-900 mt-0.5">Varsel</span>
          <div>
            <div className="font-semibold">
              {`Cleanup-jobben har ikke fullført på over ${staleThresholdHours} timer.`}
            </div>
            <div className="text-[11px] text-rose-700 mt-0.5" data-testid="text-stale-detail">
              {lastSuccessAt
                ? `Siste vellykkede kjøring: ${fmtDateTime(lastSuccessAt)}.`
                : "Ingen vellykkede kjøringer er registrert ennå."}
              {" "}{"Sjekk scheduler-helsen, eller bruk «Kjør cleanup nå» under for å verifisere at jobben fungerer."}
            </div>
          </div>
        </div>
      )}

      {!isLoading && !isError && anomalies.length > 0 && (
        <div
          className="mb-3 text-[12px] text-amber-900 bg-amber-50 border border-amber-300 rounded px-3 py-2"
          role="alert"
          data-testid="banner-anomalies"
        >
          <div className="flex items-start gap-2">
            <span className="font-mono uppercase tracking-wider text-[10px] px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 mt-0.5">Anomali</span>
            <div className="flex-1">
              <div className="font-semibold">
                {`Én eller flere kilder ligger over ${anomalyMultiplier}× snittet de siste ${trend.length > 1 ? Math.min(7, trend.length - 1) : 7} dagene.`}
              </div>
              <ul className="mt-1 space-y-0.5">
                {anomalies.map((a) => (
                  <li key={a.source} data-testid={`anomaly-${a.source}`}>
                    <span className="font-semibold">{SOURCE_LABELS[a.source]}</span>
                    {": "}
                    {`${fmtNum(a.latest)} i siste døgn vs. snitt ${a.baselineAvg.toFixed(1)} (${
                      Number.isFinite(a.multiple) ? `${a.multiple.toFixed(1)}×` : "ny kilde"
                    }).`}
                  </li>
                ))}
              </ul>
              <div className="text-[11px] text-amber-800 mt-1">
                {`Terskel: minst ${anomalyMinLatest} slettede orphans i siste døgn og ${anomalyMultiplier}× snitt av forrige uke.`}
              </div>
            </div>
          </div>
        </div>
      )}

      {!isSuperadmin && (
        <div
          className="mb-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2"
          data-testid="banner-readonly"
        >
          {"Bare superadmin kan kjøre cleanup manuelt. Du ser status i lese-modus."}
        </div>
      )}

      <Card
        title="Konfig"
        subtitle={`Sletter bilde-objekter (Content-Type image/*) under uploads/ som er eldre enn N timer og som ingen returer/survey-rad refererer. Default ${defaultAgeHours} timer; kan overstyres via env UPLOAD_IMAGE_ORPHANS_CLEANUP_AGE_HOURS.`}
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px] max-w-md">
          <Row label="Default age (timer)" testId="config-default-age">
            {fmtNum(defaultAgeHours)}
          </Row>
          <Row label="Stale-grense (timer)" testId="config-stale-threshold">
            {fmtNum(staleThresholdHours)}
          </Row>
          <Row label="Anomali-multiplikator" testId="config-anomaly-multiplier">
            {`${anomalyMultiplier}× 7-dagers snitt`}
          </Row>
          <Row label="Anomali-minimum" testId="config-anomaly-min-latest">
            {`≥ ${anomalyMinLatest} i siste døgn`}
          </Row>
        </dl>
      </Card>

      <div className="mt-4">
        <Card
          title={"Siste kjøring"}
          subtitle="Viser status fra siste rad i automation_runs (kind=upload_image_orphans_cleanup), inkl. kilde-fordeling fra deletedBySource."
        >
          {isLoading ? (
            <div className="text-[12px] text-slate-500" data-testid="text-loading-status">Laster…</div>
          ) : isError ? (
            <div
              className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
              data-testid="text-error-status"
            >
              {"Klarte ikke å hente status."}
            </div>
          ) : (
            <LastRunPanel
              lastRun={lastRun}
              isSuperadmin={isSuperadmin}
              isRunning={runNowMutation.isPending}
              onRunNow={() => runNowMutation.mutate()}
            />
          )}
        </Card>
      </div>

      {!isLoading && !isError && (
        <div className="mt-4">
          <Card
            title={`Slettet orphans pr. kilde (${trend.length}-dagers trend)`}
            subtitle="Stacked-bar pr. dag basert på automation_runs.details.deletedBySource. Tomme dager = ingen kjøringer eller ingen orphans slettet."
          >
            <TrendChart trend={trend} />
            <Legend />
            <TrendTable trend={trend} />
          </Card>
        </div>
      )}
    </>
  );
}

function LastRunPanel({
  lastRun,
  isSuperadmin,
  isRunning,
  onRunNow,
}: {
  lastRun: LastRun | null;
  isSuperadmin: boolean;
  isRunning: boolean;
  onRunNow: () => void;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="panel-last-run">
      {!lastRun ? (
        <div className="text-[12px] text-slate-500" data-testid="text-no-last-run">
          {"Ingen kjøringer registrert ennå."}
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
            <Row label="Status" testId="last-run-status">
              <StatusBadge status={lastRun.status} />
            </Row>
            <Row label="Startet" testId="last-run-started">{fmtDateTime(lastRun.startedAt)}</Row>
            <Row label="Avsluttet" testId="last-run-finished">{fmtDateTime(lastRun.finishedAt)}</Row>
            <Row label="Age brukt (timer)" testId="last-run-age-hours">
              {lastRun.ageHours !== null ? fmtNum(lastRun.ageHours) : "—"}
            </Row>
            <Row label="Cutoff" testId="last-run-cutoff">
              {fmtDateTime(lastRun.cutoffAt)}
            </Row>
            <Row label="Skannet objekter" testId="last-run-scanned">
              {fmtNum(lastRun.scanned)}
            </Row>
            <Row label="Bilde-kandidater" testId="last-run-candidates">
              {fmtNum(lastRun.imageCandidates)}
            </Row>
            <Row label="Slettet orphans" testId="last-run-deleted">
              {fmtNum(lastRun.deleted)}
            </Row>
            <Row label="Referert (returer)" testId="last-run-referenced-returns">
              {fmtNum(lastRun.referenced.returns)}
            </Row>
            <Row label="Referert (survey)" testId="last-run-referenced-survey">
              {fmtNum(lastRun.referenced.survey)}
            </Row>
            {lastRun.skipped && (
              <Row label="Hoppet over" testId="last-run-skipped">{lastRun.skipped}</Row>
            )}
            {lastRun.errorMessage && (
              <div className="col-span-2 text-[11px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1" data-testid="text-last-run-error">
                {lastRun.errorMessage}
              </div>
            )}
          </dl>

          <div data-testid="panel-last-run-by-source">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">
              {"Slettet pr. kilde i siste kjøring"}
            </div>
            <table className="text-[12px] w-full max-w-md border-collapse">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="font-normal py-1">Kilde</th>
                  <th className="font-normal py-1 text-right tabular-nums">Slettet</th>
                </tr>
              </thead>
              <tbody>
                {SOURCE_KEYS.map((k) => (
                  <tr key={k} className="border-t border-slate-100">
                    <td className="py-1 flex items-center gap-2">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-sm"
                        style={{ background: SOURCE_COLORS[k] }}
                        aria-hidden
                      />
                      {SOURCE_LABELS[k]}
                    </td>
                    <td
                      className="py-1 text-right tabular-nums text-slate-800"
                      data-testid={`last-run-by-source-${k}`}
                    >
                      {fmtNum(lastRun.deletedBySource?.[k] ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {isSuperadmin && (
        <div>
          <button
            type="button"
            onClick={onRunNow}
            disabled={isRunning}
            className="text-[11px] font-mono uppercase tracking-wider px-3 py-1.5 rounded border border-violet-300 text-violet-700 hover:bg-violet-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="btn-run-now"
          >
            {isRunning ? "Kjører…" : "Kjør cleanup nå"}
          </button>
          <span className="ml-2 text-[11px] text-slate-500">
            {"Idempotent — sletter bare orphan bilde-objekter eldre enn cutoff."}
          </span>
        </div>
      )}
    </div>
  );
}

function TrendChart({ trend }: { trend: TrendDay[] }) {
  if (trend.length === 0) {
    return (
      <div className="text-[12px] text-slate-500" data-testid="text-trend-empty">
        {"Ingen data ennå."}
      </div>
    );
  }
  const max = Math.max(1, ...trend.map((d) => d.total));
  const chartHeight = 140;
  return (
    <div className="overflow-x-auto" data-testid="chart-trend">
      <div className="flex items-end gap-[3px] min-w-full" style={{ height: chartHeight + 24 }}>
        {trend.map((day) => {
          const totalH = (day.total / max) * chartHeight;
          return (
            <div
              key={day.date}
              className="flex flex-col items-center flex-1 min-w-[14px]"
              data-testid={`bar-day-${day.date}`}
              title={`${day.date}: ${day.total} totalt`}
            >
              <div
                className="w-full flex flex-col-reverse rounded-sm overflow-hidden bg-slate-100"
                style={{ height: chartHeight }}
              >
                {day.total > 0 && (
                  <div className="w-full flex flex-col-reverse" style={{ height: totalH }}>
                    {SOURCE_KEYS.map((k) => {
                      const n = day.bySource[k] ?? 0;
                      if (n <= 0) return null;
                      const h = (n / day.total) * totalH;
                      return (
                        <div
                          key={k}
                          style={{ height: h, background: SOURCE_COLORS[k] }}
                          title={`${SOURCE_LABELS[k]}: ${n}`}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="text-[9px] text-slate-500 mt-1 tabular-nums">
                {fmtDateShort(day.date)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[11px] text-slate-600" data-testid="legend-sources">
      {SOURCE_KEYS.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-sm"
            style={{ background: SOURCE_COLORS[k] }}
            aria-hidden
          />
          {SOURCE_LABELS[k]}
        </span>
      ))}
    </div>
  );
}

function TrendTable({ trend }: { trend: TrendDay[] }) {
  const totals = trend.reduce<DeletedBySource>(
    (acc, day) => {
      for (const k of SOURCE_KEYS) acc[k] += day.bySource[k] ?? 0;
      return acc;
    },
    {
      returns_storefront: 0,
      returns_portal: 0,
      survey_ugc: 0,
      video_review: 0,
      unknown: 0,
    },
  );
  const grandTotal = (Object.values(totals) as number[]).reduce((s, n) => s + n, 0);
  return (
    <div className="mt-4" data-testid="table-trend-totals">
      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">
        {`Sum slettet pr. kilde i perioden (${trend.length} dager)`}
      </div>
      <table className="text-[12px] w-full max-w-md border-collapse">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="font-normal py-1">Kilde</th>
            <th className="font-normal py-1 text-right tabular-nums">Sum</th>
            <th className="font-normal py-1 text-right tabular-nums">Andel</th>
          </tr>
        </thead>
        <tbody>
          {SOURCE_KEYS.map((k) => {
            const n = totals[k];
            const pct = grandTotal > 0 ? (n / grandTotal) * 100 : 0;
            return (
              <tr key={k} className="border-t border-slate-100">
                <td className="py-1 flex items-center gap-2">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm"
                    style={{ background: SOURCE_COLORS[k] }}
                    aria-hidden
                  />
                  {SOURCE_LABELS[k]}
                </td>
                <td
                  className="py-1 text-right tabular-nums text-slate-800"
                  data-testid={`trend-total-${k}`}
                >
                  {fmtNum(n)}
                </td>
                <td className="py-1 text-right tabular-nums text-slate-500">
                  {grandTotal > 0 ? `${pct.toFixed(1)}%` : "—"}
                </td>
              </tr>
            );
          })}
          <tr className="border-t border-slate-300 font-semibold">
            <td className="py-1">Totalt</td>
            <td className="py-1 text-right tabular-nums" data-testid="trend-total-grand">
              {fmtNum(grandTotal)}
            </td>
            <td className="py-1 text-right tabular-nums">100%</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Row({ label, testId, children }: { label: string; testId: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-slate-800 tabular-nums" data-testid={`text-${testId}`}>{children}</dd>
    </>
  );
}

function StatusBadge({ status }: { status: LastRun["status"] }) {
  if (status === "completed") {
    return <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 text-[11px]">{"Fullført"}</span>;
  }
  if (status === "failed") {
    return <span className="text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 text-[11px]">Feilet</span>;
  }
  if (status === "running") {
    return <span className="text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 text-[11px]">{"Kjører"}</span>;
  }
  return <span className="text-slate-500">—</span>;
}
