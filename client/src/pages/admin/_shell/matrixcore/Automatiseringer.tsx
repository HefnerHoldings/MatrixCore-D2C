import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { HubTabs, AUTOMATISERING_HUB_TABS } from "../shared/HubTabs";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { AutomatiseringRegelDrawerOverlay, AutomatiseringRegelRecord } from "./AutomatiseringRegelDrawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "../shared/_states";
import {
  formatRelative,
  formatDateTimeNb,
  useAutopilotDashboard,
  useAutopilotRuns,
  type AutopilotRunRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

const DAYS = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];

function statusToPill(status: string): "ok" | "warn" | "crit" | "info" | "neutral" {
  const s = status.toLowerCase();
  if (s === "completed" || s === "success") return "ok";
  if (s === "failed" || s === "error") return "crit";
  if (s === "running" || s === "in_progress") return "info";
  if (s === "pending" || s === "queued") return "warn";
  return "neutral";
}

function statusLabel(status: string): string {
  const s = status.toLowerCase();
  if (s === "completed" || s === "success") return "OK";
  if (s === "failed" || s === "error") return "Feilet";
  if (s === "running" || s === "in_progress") return "Kjører";
  if (s === "pending" || s === "queued") return "I kø";
  return status;
}

export default function Automatiseringer() {
  const { t } = useTranslation();
  const dashboard = useAutopilotDashboard();
  const runs = useAutopilotRuns(50);

  const config = dashboard.data?.config;
  const recentRuns = runs.data ?? dashboard.data?.recentRuns ?? [];

  const runsByDay = useMemo(() => {
    const buckets = new Array(7).fill(0);
    recentRuns.forEach((r) => {
      const ts = r.startedAt ?? r.completedAt;
      if (!ts) return;
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return;
      buckets[d.getDay()] += 1;
    });
    return buckets;
  }, [recentRuns]);

  const runsLabels = DAYS;

  const failed = useMemo(
    () => recentRuns.filter((r) => statusToPill(r.status) === "crit").slice(0, 5),
    [recentRuns],
  );

  const successCount = recentRuns.filter((r) => statusToPill(r.status) === "ok").length;
  const failedCount = recentRuns.filter((r) => statusToPill(r.status) === "crit").length;
  const pending = dashboard.data?.pendingReviewCount ?? 0;

  const totalArtefacts = recentRuns.reduce(
    (acc, r) =>
      acc + (r.textsGenerated ?? 0) + (r.imagesGenerated ?? 0) + (r.videosGenerated ?? 0) + (r.landingPagesGenerated ?? 0),
    0,
  );

  const ruleRows: AutomatiseringRegelRecord[] = useMemo(() => {
    if (!config) return [];
    const rows: AutomatiseringRegelRecord[] = [];
    const successRate = recentRuns.length > 0
      ? `${Math.round((successCount / recentRuns.length) * 100)}%`
      : "—";
    const sistKjort = config.lastRunAt ? formatRelative(config.lastRunAt) : "aldri";
    const status: "ok" | "warn" = failedCount > 0 ? "warn" : "ok";

    if (config.textsPerRun > 0) {
      rows.push({
        id: "autopilot-tekst",
        navn: t("automatiseringer.autopilotGenererTeksterKjoering", { configtextsPerRun: config.textsPerRun }),
        trigger: `Ukentlig (${DAYS[config.scheduleDayOfWeek]} kl. ${String(config.scheduleHour).padStart(2, "0")}:00)`,
        betingelse: `Kvalitets-terskel ${config.qualityGateThreshold}`,
        handling: "Generer tekst-innhold via AI",
        kjor7d: recentRuns.filter((r) => (r.textsGenerated ?? 0) > 0).length,
        suksess: successRate,
        sist: sistKjort,
        status,
        on: config.enabled,
      });
    }
    if (config.imagesPerRun > 0) {
      rows.push({
        id: "autopilot-bilde",
        navn: t("automatiseringer.autopilotGenererBilderKjoering", { configimagesPerRun: config.imagesPerRun }),
        trigger: `Ukentlig (${DAYS[config.scheduleDayOfWeek]} kl. ${String(config.scheduleHour).padStart(2, "0")}:00)`,
        handling: "Generer bilder via AI",
        kjor7d: recentRuns.filter((r) => (r.imagesGenerated ?? 0) > 0).length,
        suksess: successRate,
        sist: sistKjort,
        status,
        on: config.enabled,
      });
    }
    if (config.videosPerRun > 0) {
      rows.push({
        id: "autopilot-video",
        navn: t("automatiseringer.autopilotGenererVideoerKjoering", { configvideosPerRun: config.videosPerRun }),
        trigger: `Ukentlig (${DAYS[config.scheduleDayOfWeek]} kl. ${String(config.scheduleHour).padStart(2, "0")}:00)`,
        handling: "Generer video-innhold via AI",
        kjor7d: recentRuns.filter((r) => (r.videosGenerated ?? 0) > 0).length,
        suksess: successRate,
        sist: sistKjort,
        status,
        on: config.enabled,
      });
    }
    if (config.landingPagesPerRun > 0) {
      rows.push({
        id: "autopilot-landing",
        navn: t("automatiseringer.autopilotGenererLandingsSider", { configlandingPagesPe: config.landingPagesPerRun }),
        trigger: `Ukentlig (${DAYS[config.scheduleDayOfWeek]} kl. ${String(config.scheduleHour).padStart(2, "0")}:00)`,
        handling: "Generer landings-side via AI",
        kjor7d: recentRuns.filter((r) => (r.landingPagesGenerated ?? 0) > 0).length,
        suksess: successRate,
        sist: sistKjort,
        status,
        on: config.enabled,
      });
    }
    return rows;
  }, [config, recentRuns, successCount, failedCount]);

  const resolveRegel = useCallback((id: string): AutomatiseringRegelRecord | null => {
    return ruleRows.find((r) => r.id === id) ?? null;
  }, [ruleRows]);
  const [valgtRegel, setValgtRegel] = useOverlayParam<AutomatiseringRegelRecord>("regel", resolveRegel);

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (config && !config.enabled) {
    aiInsights.push({
      tone: "advarsel",
      label: "AUTOPILOT AV",
      text: "Autopilot er deaktivert — ingen automatiske kjøringer",
      sub: "Aktivér i konfigurasjon for å kjøre på fast plan.",
    });
  }
  if (failedCount > 0) {
    const last = failed[0];
    aiInsights.push({
      tone: failedCount >= 3 ? "kritisk" : "advarsel",
      label: "FEILEDE KJØRINGER",
      text: t("automatiseringer.kjoeringerFeilet", { failedCount: failedCount, recentRunslength: recentRuns.length }),
      sub: last?.errorMessage ?? "Se detaljer i kjørings-loggen.",
    });
  }
  if (pending > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: "TIL GODKJENNING",
      text: t("automatiseringer.pendingArtefakterVenterPaaReview", { pending: pending }),
      sub: "Gjennomgå i innholds-køen.",
    });
  }

  const errs = [dashboard.error, runs.error].filter(Boolean) as Error[];

  return (
    <>
      <NerveShell
        activeHub="matrixcore"
        brand="Ditt Produkt"
        productName="MATRIXCORE"
        pageCrumbs={["MatrixCore", "Automatiseringer"]}
        pageTitle="Automatiseringer"
        pageSubtitle={"Autopilot-konfigurasjon og kjørings-historikk"}
        nav={matrixcoreNav("auto")}
        accent={accent}
        headerActions={
          <>
            <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-rule">↧ Importer regel</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-automation">+ Ny automatisering</button>
          </>
        }
      >
      <HubTabs activeId="auto" tabs={AUTOMATISERING_HUB_TABS} />
        <AutoTuningCard />

        {errs.length > 0 && (
          <ErrorBanner
            title="Kunne ikke laste autopilot-data"
            detail={errs.map((e) => describeError(e)).join(" · ")}
            onRetry={() => { dashboard.refetch(); runs.refetch(); }}
          />
        )}

        <div>
          <div className="text-[22px] font-semibold text-slate-900">Aktive regler</div>
          <div className="text-sm text-slate-500 mt-0.5">
            {dashboard.isLoading
              ? "Laster …"
              : config
              ? t("automatiseringer.autopilotKjoeringerUtvalgetVenter", { configEnabled: config.enabled ? "PÅ" : "AV", recentRunslength: recentRuns.length, pending: pending })
              : "Ingen konfigurasjon"}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard
            accent={accent}
            label="STATUS"
            value={dashboard.isLoading ? "…" : config?.enabled ? "PÅ" : "AV"}
            sub={config?.nextRunAt ? `Neste: ${formatDateTimeNb(config.nextRunAt)}` : "Ingen plan"}
            icon="↻"
          />
          <KpiCard
            accent={accent}
            label={"KJØRINGER"}
            value={runs.isLoading ? "…" : String(recentRuns.length)}
            sub={ t("automatiseringer.okFeilet", { successCount: successCount, failedCount: failedCount })}
            icon="◎"
          />
          <KpiCard
            accent={accent}
            label="FEILEDE"
            value={runs.isLoading ? "…" : String(failedCount)}
            sub="i utvalget"
            deltaTone={failedCount > 0 ? "down" : "up"}
            icon="!"
          />
          <KpiCard
            accent={accent}
            label="ARTEFAKTER"
            value={runs.isLoading ? "…" : String(totalArtefacts)}
            sub="tekst + bilde + video + side"
            icon="✓"
          />
        </div>

        {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

        <div className="grid grid-cols-12 gap-4">
          <Card title="Regler" subtitle={config ? `${ruleRows.length} regler avledet fra autopilot-konfig` : "Ingen konfig"} className="col-span-12">
            {dashboard.isLoading && <LoadingPanel label={"Laster konfig …"} />}
            {!dashboard.isLoading && ruleRows.length === 0 && (
              <AdminEmptyState />
            )}
            {ruleRows.length > 0 && (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 w-[36%]">Regel</th>
                    <th className="text-left">Trigger</th>
                    <th className="text-right">{"Kjør."}</th>
                    <th className="text-right">Suksess</th>
                    <th className="text-right">{"Sist kjørt"}</th>
                    <th className="text-left pl-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {ruleRows.map((r) => (
                    <tr
                      key={r.id}
                      className="border-b border-slate-50 last:border-0 align-top cursor-pointer hover:bg-slate-50 transition"
                      onClick={() => setValgtRegel(r, r.id)}
                      data-testid={`row-rule-${r.id}`}
                    >
                      <td className="py-3 font-medium text-slate-800">{r.navn}</td>
                      <td className="py-3 text-[12px] text-slate-600">{r.trigger}</td>
                      <td className="py-3 text-right tabular-nums">{r.kjor7d}</td>
                      <td className="py-3 text-right tabular-nums text-slate-700">{r.suksess}</td>
                      <td className="py-3 text-right text-[11px] text-slate-500 font-mono whitespace-nowrap">{r.sist}</td>
                      <td className="py-3 pl-3"><StatusPill tone={r.status}>{r.status === "ok" ? "OK" : "Treg"}</StatusPill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title={"Kjøringer per ukedag"} subtitle={"Siste autopilot-kjøringer"} className="col-span-6">
            {runs.isLoading ? (
              <LoadingPanel label={"Laster kjøringer …"} />
            ) : recentRuns.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="state-empty-runs">
                {"Ingen kjøringer registrert."}
              </div>
            ) : (
              <>
                <Bars data={runsByDay} color={accent.hex} labels={runsLabels} height={160} highlight={runsByDay.indexOf(Math.max(...runsByDay))} />
                <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                  <div>{"Total"}: <span className="font-semibold text-slate-800">{recentRuns.length} {"kjøringer"}</span></div>
                  <div>Suksess: <span className="font-semibold text-slate-800">{successCount}</span></div>
                </div>
              </>
            )}
          </Card>

          <Card title={"Siste feilede kjøringer"} subtitle={t("automatiseringer.failedCountFeiledeIUtvalget", { count: failedCount })} className="col-span-6"
            action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-view-error-log">Se hele logg →</button>}
          >
            {runs.isLoading && <LoadingPanel label={"Laster …"} />}
            {!runs.isLoading && failed.length === 0 && (
              <AdminEmptyState />
            )}
            {failed.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {failed.map((f: AutopilotRunRow) => (
                  <li key={f.id} className="py-3 flex items-start gap-3" data-testid={`row-failed-${f.id}`}>
                    <span className="w-2 h-2 rounded-full bg-rose-500 mt-1.5 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="text-sm font-medium text-rose-700 truncate">{t("automatiseringer.kjoeringId", { id: f.id.slice(0, 8) })}</span>
                        <span className="text-[11px] text-slate-400 font-mono whitespace-nowrap">{formatRelative(f.startedAt)}</span>
                      </div>
                      <div className="text-[12px] text-slate-600">{f.errorMessage ?? statusLabel(f.status)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </NerveShell>
      {valgtRegel && <AutomatiseringRegelDrawerOverlay record={valgtRegel} onClose={() => setValgtRegel(null)} />}
    </>
  );
}

// Task #2380 — Auto-tuning: konfigurerbar fraud-score-terskel + default frakt-vekt.
// Endringer skrives til system_settings og leses live (30 s cache) av
// fraud-engine og shipping-aggregatoren — ingen restart trengs.
interface AutoTuningSnapshot {
  fraudScoreThreshold: number;
  shippingDefaultWeightGrams: number;
  bounds?: {
    fraudScoreThreshold?: { min: number; max: number };
    shippingDefaultWeightGrams?: { min: number; max: number };
  };
}

function AutoTuningCard() {
  const qc = useQueryClient();
  const query = useQuery<AutoTuningSnapshot>({
    queryKey: ["/api/admin/auto-tuning"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/auto-tuning");
      return res.json();
    },
  });

  const [fraud, setFraud] = useState<string>("");
  const [weight, setWeight] = useState<string>("");
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (query.data) {
      setFraud(String(query.data.fraudScoreThreshold));
      setWeight(String(query.data.shippingDefaultWeightGrams));
    }
  }, [query.data]);

  const mutation = useMutation({
    mutationFn: async (payload: { fraudScoreThreshold?: number; shippingDefaultWeightGrams?: number }) => {
      const res = await apiRequest("PUT", "/api/admin/auto-tuning", payload);
      return res.json() as Promise<AutoTuningSnapshot>;
    },
    onSuccess: () => {
      setSavedAt(Date.now());
      qc.invalidateQueries({ queryKey: ["/api/admin/auto-tuning"] });
    },
  });

  const fraudBounds = query.data?.bounds?.fraudScoreThreshold ?? { min: 0, max: 100 };
  const weightBounds = query.data?.bounds?.shippingDefaultWeightGrams ?? { min: 1, max: 50000 };

  const fraudNum = Number.parseInt(fraud, 10);
  const weightNum = Number.parseInt(weight, 10);
  const fraudInvalid = !Number.isFinite(fraudNum) || fraudNum < fraudBounds.min || fraudNum > fraudBounds.max;
  const weightInvalid = !Number.isFinite(weightNum) || weightNum < weightBounds.min || weightNum > weightBounds.max;

  const dirty = query.data && (fraudNum !== query.data.fraudScoreThreshold || weightNum !== query.data.shippingDefaultWeightGrams);

  return (
    <Card title="Auto-tuning" subtitle="Konfigurerbare terskler — endringer tar effekt uten restart" className="col-span-12">
      {query.isLoading && <LoadingPanel label="Laster …" />}
      {!query.isLoading && (
        <div className="grid grid-cols-2 gap-6">
          <div>
            <label className="block text-[11px] tracking-wider text-slate-500 uppercase mb-1">Fraud-score-terskel</label>
            <input
              type="number"
              min={fraudBounds.min}
              max={fraudBounds.max}
              value={fraud}
              onChange={(e) => setFraud(e.target.value)}
              className="w-full border border-slate-200 rounded-md px-3 py-2 text-sm"
              data-testid="input-fraud-threshold"
            />
            <div className="text-[11px] text-slate-500 mt-1">
              Bestiller med score &gt;= terskel blir holdt for review. Range {fraudBounds.min}–{fraudBounds.max}, default 31.
            </div>
            {fraudInvalid && <div className="text-[11px] text-rose-600 mt-1">Må være {fraudBounds.min}–{fraudBounds.max}</div>}
          </div>
          <div>
            <label className="block text-[11px] tracking-wider text-slate-500 uppercase mb-1">Default pakke-vekt (gram)</label>
            <input
              type="number"
              min={weightBounds.min}
              max={weightBounds.max}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="w-full border border-slate-200 rounded-md px-3 py-2 text-sm"
              data-testid="input-shipping-weight"
            />
            <div className="text-[11px] text-slate-500 mt-1">
              Brukes når produkt mangler vekt. Range {weightBounds.min}–{weightBounds.max} g, default 500.
            </div>
            {weightInvalid && <div className="text-[11px] text-rose-600 mt-1">Må være {weightBounds.min}–{weightBounds.max}</div>}
          </div>
          <div className="col-span-2 flex items-center justify-between border-t border-slate-100 pt-3">
            <div className="text-[11px] text-slate-500">
              {mutation.isError && <span className="text-rose-600">{describeError(mutation.error as Error)}</span>}
              {!mutation.isError && savedAt && <span className="text-emerald-600">Lagret</span>}
            </div>
            <button
              className={`text-sm rounded-md px-3 py-1.5 ${dirty && !fraudInvalid && !weightInvalid ? `${accent.bg} text-white` : "bg-slate-100 text-slate-400 cursor-not-allowed"}`}
              disabled={!dirty || fraudInvalid || weightInvalid || mutation.isPending}
              onClick={() => mutation.mutate({ fraudScoreThreshold: fraudNum, shippingDefaultWeightGrams: weightNum })}
              data-testid="btn-save-auto-tuning"
            >
              {mutation.isPending ? "Lagrer …" : "Lagre"}
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}
