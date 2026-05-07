// Task #1592 — Admin-flate for å justere hvor lenge dag-data i
// `campaign_page_segment_views_daily` skal tas vare på. Den nattlige
// `lp_daily_prune`-jobben (Task #1541) leser
// `system_settings.LP_DAILY_RETENTION` og sletter dag-rader eldre enn
// `retentionDays`. Tidligere måtte drift endre verdien direkte i DB
// via `storage.setSystemSetting`. Denne siden følger samme mønster
// som Signifikans-terskler / Connector-ukerapport: GET/PUT-endepunkter
// + et last-run-card som viser deleted/cutoffDay fra siste kjøring.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, innholdNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

const RETENTION_MIN = 30;
const RETENTION_MAX = 3650;
const RETENTION_DEFAULT = 365;

type LpDailyRetentionSettings = {
  retentionDays: number;
  updatedAt?: string;
  updatedBy?: string | null;
};

type LpDailyPruneLastRun = {
  startedAt: string | null;
  finishedAt: string | null;
  status: "completed" | "failed" | "running" | null;
  errorMessage: string | null;
  retentionDays: number | null;
  cutoffDay: string | null;
  deleted: number | null;
};

type LpDailyRetentionResponse = {
  settings: LpDailyRetentionSettings;
  lastRun: LpDailyPruneLastRun | null;
  // Task #1616 — Serveren rapporterer siste vellykkede kjøring + om
  // jobben er "stale" (ingen completed-run innen terskelen). Klienten
  // bruker dette til å rendre et tydelig advarselsbanner i toppen.
  lastSuccessAt?: string | null;
  isStale?: boolean;
  staleThresholdHours?: number;
};

type RunNowResponse = {
  ok: boolean;
  result?: {
    status: "completed" | "failed";
    retentionDays: number;
    cutoffDay: string;
    deleted: number;
    reason?: string;
  };
  lastRun?: LpDailyPruneLastRun | null;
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

export default function LpDagRetensjon() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Innstillinger", "LP-dag-retention"]}
      pageTitle="LP-dag-retention"
      pageSubtitle={"Bestem hvor lenge dag-data for landings-side-segmenter skal tas vare på før den nattlige prune-jobben sletter dem."}
      nav={innholdNav("lp-dag-retensjon")}
      accent={accent}
      activeHub="innhold"
    >
      <RetentionCard />
    </NerveShell>
  );
}

function RetentionCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const adminMe = useAdminMe();
  const isSuperadmin = adminMe.user?.frontId === null;

  const cfgQ = useQuery<LpDailyRetentionResponse>({
    queryKey: ["admin", "lp-daily-retention"] as const,
    queryFn: () => fetchJson<LpDailyRetentionResponse>("/api/admin/lp-daily-retention"),
  });

  const saveMutation = useMutation<LpDailyRetentionResponse, Error, { retentionDays: number }>({
    mutationFn: async (patch) => {
      const res = await apiRequest("PUT", "/api/admin/lp-daily-retention", patch);
      return (await res.json()) as LpDailyRetentionResponse;
    },
    onSuccess: (next) => {
      qc.setQueryData(["admin", "lp-daily-retention"], next);
      qc.invalidateQueries({ queryKey: ["admin", "lp-daily-retention"] });
      toast({ title: "Lagret", description: t("lpDagRetensjon:nyRetentionNextsettingsretentioDager", { nextsettingsretentio: next.settings.retentionDays }) });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const runNowMutation = useMutation<RunNowResponse, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/lp-daily-retention/run-now", {});
      return (await res.json()) as RunNowResponse;
    },
    onSuccess: (next) => {
      qc.invalidateQueries({ queryKey: ["admin", "lp-daily-retention"] });
      if (next.ok && next.result) {
        toast({
          title: "Prune kjørt",
          description: `Slettet ${fmtNum(next.result.deleted)} rad(er) eldre enn ${next.result.cutoffDay}.`,
        });
      } else {
        toast({
          title: "Prune feilet",
          description: next.error ?? "Ukjent feil",
          variant: "destructive",
        });
      }
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke kjøre prune",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const settings = cfgQ.data?.settings ?? null;
  const lastRun = cfgQ.data?.lastRun ?? null;
  const lastSuccessAt = cfgQ.data?.lastSuccessAt ?? null;
  const isStale = cfgQ.data?.isStale ?? false;
  const staleThresholdHours = cfgQ.data?.staleThresholdHours ?? 26;
  const isLoading = cfgQ.isLoading;
  const isError = cfgQ.isError;

  const updatedAtLabel = settings?.updatedAt
    ? new Date(settings.updatedAt).toLocaleString("nb-NO")
    : "Aldri (bruker default)";

  return (
    <>
      {/* Task #1616 — Stale-varsel når siste vellykkede prune er > 26 timer
          gammel (eller aldri har kjørt). Drift fanger stille feil før
          dag-tabellen vokser ukontrollert. */}
      {!isLoading && !isError && isStale && (
        <div
          className="mb-3 text-[12px] text-rose-800 bg-rose-50 border border-rose-300 rounded px-3 py-2 flex items-start gap-2"
          role="alert"
          data-testid="banner-stale-prune"
        >
          <span className="font-mono uppercase tracking-wider text-[10px] px-1.5 py-0.5 rounded bg-rose-200 text-rose-900 mt-0.5">Varsel</span>
          <div>
            <div className="font-semibold">
              {t("lpDagRetensjon:pruneJobbenHarIkkeFullfoertPaaOver", { hours: staleThresholdHours })}
            </div>
            <div className="text-[11px] text-rose-700 mt-0.5" data-testid="text-stale-detail">
              {lastSuccessAt
                ? t("lpDagRetensjon:sisteVellykkedeKjoeringFmtdatetimelastsucce", { fmtDateTimelastSucce: fmtDateTime(lastSuccessAt) })
                : "Ingen vellykkede kjøringer er registrert ennå."}
              {" "}{"Sjekk scheduler-helsen, eller bruk «Kjør prune nå» under for å verifisere at jobben fungerer."}
            </div>
          </div>
        </div>
      )}

      {!isSuperadmin && (
        <div
          className="mb-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2"
          data-testid="banner-readonly"
        >
          {"Bare superadmin kan endre retention. Du ser nåværende verdi i lese-modus."}
        </div>
      )}

      <Card
        title="Retention (dager)"
        subtitle={`Den nattlige prune-jobben sletter dag-rader eldre enn denne grensen. Min ${RETENTION_MIN} dager (UI-en viser 30 dager-trender), maks ${RETENTION_MAX} dager. Default er ${RETENTION_DEFAULT}.`}
      >
        {isLoading ? (
          <div className="text-[12px] text-slate-500" data-testid="text-loading-retention">Laster…</div>
        ) : isError || !settings ? (
          <div
            className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
            data-testid="text-error-retention"
          >
            {"Klarte ikke å hente konfig."}
          </div>
        ) : (
          <RetentionEditor
            value={settings.retentionDays}
            isSuperadmin={isSuperadmin}
            isSaving={saveMutation.isPending}
            onSave={(retentionDays) => saveMutation.mutate({ retentionDays })}
          />
        )}
        <div className="mt-3 text-[11px] text-slate-500" data-testid="text-retention-meta">
          Sist endret: {updatedAtLabel}
          {settings?.updatedBy ? ` av ${settings.updatedBy}` : ""}
        </div>
      </Card>

      <div className="mt-4">
        <Card
          title={"Siste kjøring"}
          subtitle="Viser status fra siste rad i automation_runs (kind=lp_daily_prune)."
        >
          <LastRunPanel
            lastRun={lastRun}
            isSuperadmin={isSuperadmin}
            isRunning={runNowMutation.isPending}
            onRunNow={() => runNowMutation.mutate()}
          />
        </Card>
      </div>
    </>
  );
}

function RetentionEditor({
  value,
  isSuperadmin,
  isSaving,
  onSave,
}: {
  value: number;
  isSuperadmin: boolean;
  isSaving: boolean;
  onSave: (retentionDays: number) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const parsed = Number(draft);
  const validNumber =
    Number.isFinite(parsed) &&
    Number.isInteger(parsed) &&
    parsed >= RETENTION_MIN &&
    parsed <= RETENTION_MAX;
  const isDirty = validNumber && parsed !== value;

  return (
    <div className="flex flex-col gap-2 max-w-md">
      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={RETENTION_MIN}
          max={RETENTION_MAX}
          step={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!isSuperadmin || isSaving}
          className="w-28 text-[13px] border border-slate-300 rounded px-2 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 tabular-nums disabled:bg-slate-50 disabled:text-slate-500"
          data-testid="input-retention-days"
        />
        <span className="text-[12px] text-slate-600">dager</span>
        {isSuperadmin && (
          <button
            type="button"
            onClick={() => validNumber && onSave(parsed)}
            disabled={!isDirty || isSaving}
            className="text-[11px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-violet-300 text-violet-700 hover:bg-violet-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="btn-save-retention"
          >
            {"Lagre"}
          </button>
        )}
      </div>
      {!validNumber && (
        <span className="text-[11px] text-rose-600" data-testid="text-invalid-retention">
          {t("lpDagRetensjon:maaVaereEtHeltallMellom", { min: RETENTION_MIN, max: RETENTION_MAX.toLocaleString("nb-NO") })}
        </span>
      )}
    </div>
  );
}

function LastRunPanel({
  lastRun,
  isSuperadmin,
  isRunning,
  onRunNow,
}: {
  lastRun: LpDailyPruneLastRun | null;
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
          <Row label="Retention brukt" testId="last-run-retention">
            {lastRun.retentionDays !== null ? `${fmtNum(lastRun.retentionDays)} dager` : "—"}
          </Row>
          <Row label="Cutoff-dag" testId="last-run-cutoff">
            {lastRun.cutoffDay ?? "—"}
          </Row>
          <Row label="Slettet rader" testId="last-run-deleted">
            {fmtNum(lastRun.deleted)}
          </Row>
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
            {isRunning ? "Kjører…" : "Kjør prune nå"}
          </button>
          <span className="ml-2 text-[11px] text-slate-500">
            {"Bruker nåværende retention-verdi. Idempotent — sletter bare det som matcher cutoff'en."}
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

function StatusBadge({ status }: { status: LpDailyPruneLastRun["status"] }) {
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
