// Task #2227 — Drifts-flate for den nattlige
// `video_review_uploads_cleanup`-jobben (Task #2222). Jobben sletter
// orphan video-objekter under `${PRIVATE_OBJECT_DIR}/uploads/` som
// ingen `video_reviews`-rad refererer. Følger samme last-run-mønster
// som StorefrontEventsRetensjon/AiLatencyRetensjon: viser status fra
// siste rad i `automation_runs` + stale-banner hvis siste vellykkede
// kjøring er eldre enn 26 timer. Jobben har ingen system_setting for
// retention (kun env-overstyring av ageHours), så her er det ingen
// editor — kun status og manuell trigger.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, innholdNav } from "./_shell";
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

export default function VideoCleanupStatus() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Innstillinger", "Video-opprydding"]}
      pageTitle="Video-opprydding (orphan video-objekter)"
      pageSubtitle={"Status for den nattlige jobben som rydder bort orphan video-objekter under uploads/ som aldri ble innsendt som video-anmeldelse."}
      nav={innholdNav("video-cleanup-status")}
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
    queryKey: ["admin", "video-review-uploads-cleanup"] as const,
    queryFn: () => fetchJson<StatusResponse>("/api/admin/video-review-uploads-cleanup"),
  });

  const runNowMutation = useMutation<RunNowResponse, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/video-review-uploads-cleanup/run-now", {});
      return (await res.json()) as RunNowResponse;
    },
    onSuccess: (next) => {
      qc.invalidateQueries({ queryKey: ["admin", "video-review-uploads-cleanup"] });
      if (next.ok && next.result) {
        toast({
          title: "Cleanup kjørt",
          description: `Slettet ${fmtNum(next.result.deleted)} orphan video-objekt(er).`,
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

  const lastRun = cfgQ.data?.lastRun ?? null;
  const lastSuccessAt = cfgQ.data?.lastSuccessAt ?? null;
  const isStale = cfgQ.data?.isStale ?? false;
  const staleThresholdHours = cfgQ.data?.staleThresholdHours ?? 26;
  const defaultAgeHours = cfgQ.data?.defaultAgeHours ?? 24;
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
        subtitle={`Sletter video-objekter (Content-Type video/*) under uploads/ som er eldre enn N timer og som ingen video_reviews-rad refererer. Default ${defaultAgeHours} timer; kan overstyres via env VIDEO_REVIEW_UPLOADS_CLEANUP_AGE_HOURS.`}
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
          subtitle="Viser status fra siste rad i automation_runs (kind=video_review_uploads_cleanup)."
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
            {"Idempotent — sletter bare orphan video-objekter eldre enn cutoff."}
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
