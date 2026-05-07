// Task #1536 — Innsikt + tuning for auto-pause-prompten i
// CrossFrontSyncIndicator (`client/src/components/admin/CrossFrontPublishDialog.tsx`).
//
// Viser ukentlig frekvens av prompten (vist/akseptert/avvist/auto-trigget),
// snitt-burst-størrelse og terskler-konfigen som lever i
// `system_settings.cross_front_auto_pause_tuning`. Tersklene kan justeres
// direkte herfra (superadmin-only på serveren) slik at vi tuner
// burst-detekteringen basert på faktiske tall i stedet for magefølelse.
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, koblingerNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface AutoPauseTuning {
  saveBurstThreshold: number;
  saveBurstWindowMs: number;
  autoPauseExpiryMs: number;
  updatedAt?: string;
  updatedBy?: string | null;
}

interface AutoPauseStatsWeek {
  weekStart: string;
  shown: number;
  accepted: number;
  dismissed: number;
  autoTriggered: number;
  avgBurstCount: number | null;
  avgBurstSpanMs: number | null;
}

interface AutoPauseStatsResponse {
  weeks: AutoPauseStatsWeek[];
  totals: {
    shown: number;
    accepted: number;
    dismissed: number;
    autoTriggered: number;
    avgBurstCount: number | null;
    avgBurstSpanMs: number | null;
  };
  rangeWeeks: number;
  sinceDate: string;
}

function formatWeek(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("nb-NO", { day: "2-digit", month: "short" });
}

function formatMs(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

function formatNum(value: number | null, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(digits);
}

export default function CrossFrontAutoPauseInnsikt() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Koblinger"
      pageCrumbs={["Koblinger", "Synk & feil", "Cross-front auto-pause"]}
      pageTitle="Cross-front auto-pause"
      pageSubtitle="Telemetri for burst-detekteringen i CrossFrontSyncIndicator + justering av terskler uten redeploy."
      nav={koblingerNav("auto-pause-innsikt")}
      accent={accent}
      activeHub="koblinger"
    >
      <StatsCard />
      <div className="mt-4">
        <TuningCard />
      </div>
    </NerveShell>
  );
}

function StatsCard() {
  const { data, isLoading, isError } = useQuery<AutoPauseStatsResponse>({
    queryKey: ["/api/admin/cross-front/auto-pause-stats?weeks=8"],
    queryFn: () => fetchJson<AutoPauseStatsResponse>("/api/admin/cross-front/auto-pause-stats?weeks=8"),
    refetchInterval: 60_000,
  });

  const weeks = data?.weeks ?? [];
  const totals = data?.totals;
  const acceptRate = totals && (totals.accepted + totals.dismissed) > 0
    ? totals.accepted / (totals.accepted + totals.dismissed)
    : null;

  return (
    <Card
      title="Ukentlig aktivitet"
      subtitle={t("crossFrontAutoPauseInnsikt:siste8UkerTelemetriSamles")}
    >
      {isLoading ? (
        <div className="text-[12px] text-slate-500" data-testid="text-stats-loading">Laster statistikk…</div>
      ) : isError ? (
        <div
          className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
          data-testid="text-stats-error"
        >
          {t("crossFrontAutoPauseInnsikt:klarteIkkeAaHenteStatistikk")}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-5 gap-3 mb-4">
            <Metric testId="metric-total-shown" label="Vist" value={(totals?.shown ?? 0).toString()} />
            <Metric testId="metric-total-accepted" label="Akseptert" value={(totals?.accepted ?? 0).toString()} />
            <Metric testId="metric-total-dismissed" label="Avvist" value={(totals?.dismissed ?? 0).toString()} />
            <Metric testId="metric-total-auto" label="Auto-trigget" value={(totals?.autoTriggered ?? 0).toString()} />
            <Metric
              testId="metric-accept-rate"
              label="Accept-rate"
              value={acceptRate == null ? "—" : `${(acceptRate * 100).toFixed(0)} %`}
              hint={acceptRate == null ? "Ingen prompt-svar i perioden." : undefined}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <Metric
              testId="metric-avg-burst-count"
              label={t("crossFrontAutoPauseInnsikt:snittBurstStoerrelse")}
              value={`${formatNum(totals?.avgBurstCount ?? null)} lagringer`}
              hint="Snitt antall lagringer i en burst (vist + auto-trigget)."
            />
            <Metric
              testId="metric-avg-burst-span"
              label="Snitt burst-varighet"
              value={formatMs(totals?.avgBurstSpanMs ?? null)}
              hint={t("crossFrontAutoPauseInnsikt:tidenFraFoersteTilSiste")}
            />
          </div>

          <div className="border border-slate-200 rounded overflow-hidden">
            <table className="w-full text-[12px]" data-testid="table-weekly-stats">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Uke</th>
                  <th className="px-3 py-2 text-right font-medium">Vist</th>
                  <th className="px-3 py-2 text-right font-medium">Akseptert</th>
                  <th className="px-3 py-2 text-right font-medium">Avvist</th>
                  <th className="px-3 py-2 text-right font-medium">Auto</th>
                  <th className="px-3 py-2 text-right font-medium">Snitt burst</th>
                  <th className="px-3 py-2 text-right font-medium">Snitt varighet</th>
                </tr>
              </thead>
              <tbody>
                {weeks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-4 text-center text-slate-500" data-testid="text-no-weeks">
                      Ingen events registrert enda.
                    </td>
                  </tr>
                ) : (
                  weeks.map((w) => (
                    <tr key={w.weekStart} className="border-t border-slate-100" data-testid={`row-week-${w.weekStart}`}>
                      <td className="px-3 py-2 text-slate-700 tabular-nums">{formatWeek(w.weekStart)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.shown}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.accepted}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.dismissed}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{w.autoTriggered}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {w.avgBurstCount == null ? "—" : formatNum(w.avgBurstCount)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {formatMs(w.avgBurstSpanMs)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

function TuningCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<AutoPauseTuning>({
    queryKey: ["/api/admin/cross-front/auto-pause-tuning"],
    queryFn: () => fetchJson<AutoPauseTuning>("/api/admin/cross-front/auto-pause-tuning"),
  });

  const [threshold, setThreshold] = useState<number>(3);
  const [windowSec, setWindowSec] = useState<number>(120);
  const [expiryMin, setExpiryMin] = useState<number>(10);

  // Synk state med fetched tuning når dataen er tilgjengelig.
  useEffect(() => {
    if (!data) return;
    setThreshold(data.saveBurstThreshold);
    setWindowSec(Math.round(data.saveBurstWindowMs / 1000));
    setExpiryMin(Math.round(data.autoPauseExpiryMs / 60_000));
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        saveBurstThreshold: threshold,
        saveBurstWindowMs: windowSec * 1000,
        autoPauseExpiryMs: expiryMin * 60_000,
      };
      const res = await apiRequest("PATCH", "/api/admin/cross-front/auto-pause-tuning", body);
      return (await res.json()) as AutoPauseTuning;
    },
    onSuccess: (next) => {
      qc.setQueryData(["/api/admin/cross-front/auto-pause-tuning"], next);
      toast({ title: "Tuning lagret", description: "Nye terskler trer i kraft for nye sessions." });
    },
    onError: (err: unknown) => {
      toast({
        title: t("crossFrontAutoPauseInnsikt:kunneIkkeLagreTuning"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const updatedAt = data?.updatedAt
    ? new Date(data.updatedAt).toLocaleString("nb-NO")
    : "Aldri (bruker default)";

  return (
    <Card
      title="Terskler"
      subtitle={t("crossFrontAutoPauseInnsikt:endringerTrerIKraftFor")}
    >
      {isLoading ? (
        <div className="text-[12px] text-slate-500" data-testid="text-tuning-loading">Laster tuning…</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              label="Burst-terskel (lagringer)"
              hint={t("crossFrontAutoPauseInnsikt:minstSaaMangeLagringerI")}
              value={threshold}
              min={2}
              max={50}
              step={1}
              onChange={setThreshold}
              testId="input-threshold"
            />
            <NumberField
              label="Burst-vindu (sekunder)"
              hint="Tidsvinduet hvor lagringer telles."
              value={windowSec}
              min={15}
              max={30 * 60}
              step={15}
              onChange={setWindowSec}
              testId="input-window-sec"
            />
            <NumberField
              label="Auto-resume etter (minutter)"
              hint={t("crossFrontAutoPauseInnsikt:autoPauseOpphevesEtterSaa")}
              value={expiryMin}
              min={1}
              max={120}
              step={1}
              onChange={setExpiryMin}
              testId="input-expiry-min"
            />
          </div>

          <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
            <span data-testid="text-updated-at">Sist endret: {updatedAt}{data?.updatedBy ? ` av ${data.updatedBy}` : ""}</span>
            <button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="text-[12px] px-3 py-1.5 bg-amber-600 text-white hover:bg-amber-700 rounded disabled:opacity-50"
              data-testid="button-save-tuning"
            >
              {saveMutation.isPending ? t("crossFrontAutoPauseInnsikt:lagrer") : t("crossFrontAutoPauseInnsikt:lagreTuning")}
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

function Metric({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId: string }) {
  return (
    <div className="border border-slate-200 rounded-md px-3 py-3 bg-white" data-testid={testId}>
      <div className="text-[10px] tracking-wider text-slate-500 uppercase">{label}</div>
      <div className="mt-1 text-[18px] font-semibold text-slate-900 tabular-nums">{value}</div>
      {hint ? <div className="mt-1 text-[11px] text-slate-500">{hint}</div> : null}
    </div>
  );
}

function NumberField({
  label, hint, value, min, max, step, onChange, testId,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  testId: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium text-slate-700">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        className="border border-slate-300 rounded px-2 py-1 text-[13px] tabular-nums"
        data-testid={testId}
      />
      <span className="text-[10px] text-slate-500">{hint}</span>
    </label>
  );
}
