// Task #2610 — Drifts-flate for den nattlige
// `studio_legacy_videos_cleanup`-jobben (Task #2609). Jobben rydder
// gamle Studio-renders under `${PRIVATE_OBJECT_DIR}/videos/` som
// ingen `media_assets.object_path` eller `video_render_jobs.output_path`
// refererer. Følger samme last-run-/stale-mønster som søsterjobben
// `VideoCleanupStatus`, men uten kilde-fordeling (jobben har ingen
// kilde-tagging — alle objekter ligger under `videos/<uuid>/...`).

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, innholdNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";

const accent = ACCENTS.violet;

type LastRun = {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  ageHours: number | null;
  cutoffAt: string | null;
  scanned: number | null;
  videoCandidates: number | null;
  deleted: number | null;
  skipped: string | null;
};

type StatusResponse = {
  defaultAgeHours: number;
  lastRun: LastRun | null;
  lastSuccessAt: string | null;
  isStale: boolean;
  staleThresholdHours: number;
};

type RunNowResponse = {
  ok: boolean;
  result?: {
    status: "completed" | "failed" | "skipped";
    ageHours: number;
    cutoffAt: string;
    scanned: number;
    videoCandidates: number;
    deleted: number;
    reason?: string;
  };
  lastRun?: LastRun | null;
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

export default function StudioLegacyVideosCleanup() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Innstillinger", "Studio-legacy-opprydding"]}
      pageTitle="Studio-legacy-opprydding (gamle Studio-video-objekter)"
      pageSubtitle={"Status for den nattlige jobben som rydder bort gamle Studio-renders under videos/ som ingen media_assets eller video_render_jobs lenger refererer."}
      nav={innholdNav("studio-legacy-videos-cleanup")}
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
    queryKey: ["admin", "studio-legacy-videos-cleanup"] as const,
    queryFn: () => fetchJson<StatusResponse>("/api/admin/studio-legacy-videos-cleanup"),
  });

  const runNowMutation = useMutation<RunNowResponse, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/studio-legacy-videos-cleanup/run-now", {});
      return (await res.json()) as RunNowResponse;
    },
    onSuccess: (next) => {
      qc.invalidateQueries({ queryKey: ["admin", "studio-legacy-videos-cleanup"] });
      if (next.ok && next.result) {
        toast({
          title: "Cleanup kjørt",
          description: `Slettet ${fmtNum(next.result.deleted)} gamle Studio-video-objekt(er).`,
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
        subtitle={`Sletter video-objekter (Content-Type video/*) under videos/ som er eldre enn N timer og som ingen media_assets.object_path eller video_render_jobs.output_path/output_url refererer. Default ${defaultAgeHours} timer; kan overstyres via env STUDIO_LEGACY_VIDEOS_CLEANUP_AGE_HOURS.`}
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px] max-w-md">
          <Row label="Default age (timer)" testId="config-default-age">
            {fmtNum(defaultAgeHours)}
          </Row>
          <Row label="Stale-grense (timer)" testId="config-stale-threshold">
            {fmtNum(staleThresholdHours)}
          </Row>
        </dl>
      </Card>

      <div className="mt-4">
        <Card
          title={"Siste kjøring"}
          subtitle="Viser status fra siste rad i automation_runs (kind=studio_legacy_videos_cleanup)."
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
          <Row label="Video-kandidater" testId="last-run-candidates">
            {fmtNum(lastRun.videoCandidates)}
          </Row>
          <Row label="Slettet orphans" testId="last-run-deleted">
            {fmtNum(lastRun.deleted)}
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
            {"Idempotent — sletter bare orphan Studio-video-objekter eldre enn cutoff."}
          </span>
        </div>
      )}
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
