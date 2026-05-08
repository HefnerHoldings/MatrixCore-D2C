// Task #823 — Inntekts-prognose 30/60/90 dager.
//
// Admin-side under MatrixCore → Drift-konsoll. Viser P10/P50/P90-bånd for
// forventet omsetning + AI-tolkning av risiko-punkter, hentet fra siste
// snapshot generert av server/services/income-forecast.ts.
import { useMemo, useState } from "react";
import { HubTabs, RAPPORTER_HUB_TABS } from "./HubTabs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, KpiCard, StatusPill, matrixcoreNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald ?? ACCENTS.cyan;
const ACCENT_HEX = (accent as { hex?: string })?.hex ?? "#10b981";

type Horizon = 30 | 60 | 90;

interface ForecastSnapshot {
  id: string;
  frontId: string | null;
  horizon: Horizon;
  generatedAt: string;
  modelVersion: string;
  historyDates: string[];
  historyOneTime: number[];
  historySubscription: number[];
  historyAdDriven: number[];
  forecastDates: string[];
  forecastP10: number[];
  forecastP50: number[];
  forecastP90: number[];
  forecastSubscription: number[];
  totals: Record<Horizon, { p10: number; p50: number; p90: number }>;
  totalsSplit: Record<string, { oneTime: number; subscription: number; adDriven: number }>;
  confidencePercent: number;
  aiSummary: {
    headline?: string;
    risks?: Array<{ level: "info" | "warn" | "crit"; title: string; detail: string; source: string | null }>;
    fallback?: boolean;
  } | null;
  aiProvider: string | null;
  modelComparison: {
    selected: string;
    window: number;
    models: Array<{
      version: string;
      p50: number[];
      totals: Record<string, { p50: number }>;
      mape: number;
    }>;
  } | null;
}

const MODEL_LABELS: Record<string, string> = {
  "regression-v1": "Lineær regresjon",
  "holt-winters-v1": "Holt-Winters",
};

/**
 * Saniterer en evt. AI-foreslått kilde-URL for "Vis kilde-data"-lenkene.
 * AI-output er ikke tillitsverdig — uten denne sjekken kan en prompt-injeksjon
 * lure modellen til å returnere `javascript:`-URLer eller phishing-domener.
 *
 * Tillatt:
 *   - Absolutt `https://...`
 *   - Interne ruter som starter med `/api/admin/` eller `/admin/`
 * Alt annet (inkludert `http:`, `javascript:`, `data:`, fragment-URLer,
 * relative stier uten `/admin`-prefix) → null.
 */
function sanitizeSourceUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/api/admin/") || trimmed.startsWith("/admin/")) return trimmed;
  if (/^https:\/\/[^\s/?#]+/i.test(trimmed)) return trimmed;
  return null;
}

function formatNok(n: number): string {
  return new Intl.NumberFormat("no-NO", { maximumFractionDigits: 0 }).format(n) + " kr";
}

const LEVEL_TONE: Record<string, "ok" | "warn" | "danger" | "info"> = {
  info: "info",
  warn: "warn",
  crit: "danger",
};

// ---------------------------------------------------------------------------
// Inline SVG-graf med skyggelagt P10–P90-bånd. LineChart i _shell.tsx
// håndterer ikke 3 serier + område, så vi tegner selv her.
// ---------------------------------------------------------------------------
interface BandChartProps {
  actual: number[];          // siste 90 faktiske dager (totalt)
  forecastP10: number[];     // engangs-bånd P10 (per dag)
  forecastP50: number[];     // engangs-bånd P50 (per dag)
  forecastP90: number[];     // engangs-bånd P90 (per dag)
  forecastSub: number[];     // naive sub-MRR per dag (legges på toppen)
  height?: number;
  color?: string;
}
function BandChart({ actual, forecastP10, forecastP50, forecastP90, forecastSub, height = 240, color = ACCENT_HEX }: BandChartProps) {
  const w = 800;
  const aN = actual.length;
  const fN = forecastP50.length;
  const total = aN + fN;
  if (total === 0) return <div className="text-sm text-slate-400">{"Ingen data å vise."}</div>;

  const fcLow = forecastP10.map((v, i) => v + (forecastSub[i] ?? 0));
  const fcMid = forecastP50.map((v, i) => v + (forecastSub[i] ?? 0));
  const fcHigh = forecastP90.map((v, i) => v + (forecastSub[i] ?? 0));

  const all = [...actual, ...fcLow, ...fcMid, ...fcHigh].filter((v) => Number.isFinite(v));
  const max = Math.max(...all, 1);
  const min = Math.min(...all, 0);
  const range = max - min || 1;
  const yPad = 12;
  const innerH = height - yPad * 2;
  const denom = Math.max(total - 1, 1);

  const xAt = (i: number) => (i / denom) * w;
  const yAt = (v: number) => yPad + innerH - ((v - min) / range) * innerH;

  // Faktiske dager (heltrukken linje).
  const actualPts = actual.map((v, i) => `${xAt(i)},${yAt(v)}`).join(" ");

  // Forecast-bånd: polygon mellom P10 og P90 (startes fra siste actual).
  const lastActualX = xAt(aN - 1);
  const lastActualY = yAt(actual[aN - 1] ?? fcMid[0] ?? 0);
  const upper: string[] = [`${lastActualX},${lastActualY}`];
  const lower: string[] = [];
  for (let i = 0; i < fN; i++) {
    const x = xAt(aN + i);
    upper.push(`${x},${yAt(fcHigh[i])}`);
    lower.push(`${x},${yAt(fcLow[i])}`);
  }
  lower.reverse();
  lower.push(`${lastActualX},${lastActualY}`);
  const bandPoly = [...upper, ...lower].join(" ");

  const midPts = [`${lastActualX},${lastActualY}`, ...fcMid.map((v, i) => `${xAt(aN + i)},${yAt(v)}`)].join(" ");

  // Vertikal "i dag"-skille.
  const todayX = xAt(aN - 1);

  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full" data-testid="svg-forecast-band">
      <defs>
        <linearGradient id="band-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.05" />
        </linearGradient>
      </defs>
      {/* P10–P90 skyggelagt bånd */}
      <polygon points={bandPoly} fill="url(#band-fill)" stroke={color} strokeOpacity="0.35" strokeWidth="1" />
      {/* Faktiske 90 dager */}
      <polyline points={actualPts} fill="none" stroke="#0f172a" strokeWidth="1.6" />
      {/* P50 forecast */}
      <polyline points={midPts} fill="none" stroke={color} strokeWidth="2" strokeDasharray="2 2" />
      {/* I dag-linje */}
      <line x1={todayX} y1={yPad} x2={todayX} y2={height - yPad} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3 3" />
      <text x={todayX + 4} y={yPad + 10} className="fill-slate-400 text-[10px]">i dag</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Stacked bar for splitt engangs / abonnement / ad-drevet per horisont.
// ---------------------------------------------------------------------------
function SplitBar({ value, max, color, label, testId }: { value: number; max: number; color: string; label: string; testId?: string }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2 text-xs" data-testid={testId}>
      <div className="w-24 text-slate-500">{label}</div>
      <div className="flex-1 h-2 bg-slate-100 rounded">
        <div className="h-2 rounded" style={{ width: `${pct}%`, background: color }} />
      </div>
      <div className="w-28 text-right tabular-nums text-slate-700">{formatNok(value)}</div>
    </div>
  );
}

export default function InntektsPrognose() {
  const { t } = useTranslation();
  const [horizon, setHorizon] = useState<Horizon>(30);
  const [emailTo, setEmailTo] = useState<string>("");
  const queryClient = useQueryClient();

  // Henter alltid 90d-snapshot — UI velger horisont lokalt fra splitt-tabellen
  // og forecast-arrayene. Det betyr at de tre KPI-kortene alltid er fylt med
  // korrekte verdier uansett tab.
  const snapshotQ = useQuery({
    queryKey: ["/api/admin/forecast/income", 90],
    queryFn: () => fetchJson<{ snapshot: ForecastSnapshot | null; message?: string }>("/api/admin/forecast/income?horizon=90"),
  });

  // Task #830 — treffsikkerhet siste 14 dager.
  const accuracyQ = useQuery({
    queryKey: ["/api/admin/forecast/income/accuracy", 14],
    queryFn: () => fetchJson<{
      days: number;
      accuracy: Array<{
        date: string;
        actual: number;
        p10: number | null;
        p50: number | null;
        p90: number | null;
        status: "inside" | "below" | "above" | "no_forecast";
        snapshotId: string | null;
        snapshotGeneratedAt: string | null;
      }>;
      summary: { total: number; inside: number; insidePercent: number; breachStreak: number };
    }>("/api/admin/forecast/income/accuracy?days=14"),
  });

  const regenerateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/admin/forecast/income/regenerate?horizon=90`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/forecast/income"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/forecast/income/accuracy"] });
    },
  });

  const emailMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/forecast/income/email", { to: emailTo, horizon });
      return res.json();
    },
  });

  const snap = snapshotQ.data?.snapshot ?? null;

  // Faktiske siste 90 dager (totalt) — alltid full bredde, uavhengig av valgt horisont.
  const last90Actual = useMemo(() => {
    if (!snap) return [] as number[];
    const oneTime = snap.historyOneTime ?? [];
    const sub = snap.historySubscription ?? [];
    const ad = snap.historyAdDriven ?? [];
    const n = Math.max(oneTime.length, sub.length, ad.length);
    return Array.from({ length: n }, (_, i) => (oneTime[i] ?? 0) + (sub[i] ?? 0) + (ad[i] ?? 0)).slice(-90);
  }, [snap]);

  const totalsForHorizon = snap?.totals?.[horizon] ?? { p10: 0, p50: 0, p90: 0 };
  const split = snap?.totalsSplit?.[String(horizon)] ?? { oneTime: 0, subscription: 0, adDriven: 0 };
  const splitMax = Math.max(split.oneTime, split.subscription, split.adDriven, 1);

  const generatedAt = snap ? new Date(snap.generatedAt).toLocaleString("no-NO") : "—";

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Inntekts-prognose"]}
      pageTitle="Inntekts-prognose 30/60/90 dager"
      pageSubtitle={"Forventet omsetning med konfidens-bånd (P10/P50/P90), oppdatert nattlig. Engangs-salg + abonnement-MRR + annonse-drevet."}
      nav={matrixcoreNav("inntekts-prognose")}
      accent={accent}
      activeHub="matrixcore"
    >
      <HubTabs activeId="inntekts-prognose" tabs={RAPPORTER_HUB_TABS} />
      <div className="flex flex-wrap gap-2 items-center mb-4">
        {([30, 60, 90] as Horizon[]).map((h) => (
          <button
            key={h}
            data-testid={`button-horizon-${h}`}
            onClick={() => setHorizon(h)}
            className={`px-3 py-1.5 rounded-md border text-sm transition ${
              horizon === h
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
            }`}
          >
            {h} dager
          </button>
        ))}
        <button
          data-testid="button-regenerate"
          onClick={() => regenerateMutation.mutate()}
          disabled={regenerateMutation.isPending}
          className="px-3 py-1.5 rounded-md border border-slate-200 bg-white text-sm text-slate-700 hover:border-slate-300 disabled:opacity-50"
        >
          {regenerateMutation.isPending ? "Bygger…" : "Bygg på nytt"}
        </button>
        <a
          data-testid="link-csv"
          href={`/api/admin/forecast/income/csv?horizon=${horizon}`}
          className="px-3 py-1.5 rounded-md border border-slate-200 bg-white text-sm text-slate-700 hover:border-slate-300"
        >
          Last ned CSV
        </a>
        <span className="ml-auto text-xs text-slate-500" data-testid="text-generated-at">
          Sist generert: {generatedAt}
        </span>
      </div>

      {snapshotQ.isLoading && (
        <Card title="Laster prognose"><div className="text-sm text-slate-500">Henter siste snapshot…</div></Card>
      )}

      {!snapshotQ.isLoading && !snap && (
        <Card title={"Ingen snapshot ennå"}>
          <p className="text-sm text-slate-600" data-testid="text-empty-state">
            {snapshotQ.data?.message ?? "Ingen prognose tilgjengelig. Trykk \\\"Bygg på nytt\\\" for å generere første snapshot."}
          </p>
        </Card>
      )}

      {snap && (
        <>
          {/* Tre alltid-synlige KPI-kort: 30 / 60 / 90 dager forventet omsetning. */}
          <div className="grid grid-cols-12 gap-4 mb-4">
            {([30, 60, 90] as Horizon[]).map((h) => {
              const t = snap.totals[h] ?? { p10: 0, p50: 0, p90: 0 };
              return (
                <div key={h} className="col-span-4">
                  <KpiCard
                    accent={accent}
                    label={`Forventet omsetning ${h} dager`}
                    value={formatNok(t.p50)}
                    sub={`P10–P90: ${formatNok(t.p10)} – ${formatNok(t.p90)}`}
                    testId={`kpi-forventet-${h}`}
                  />
                </div>
              );
            })}
          </div>

          {/* Konfidens + valgt-horisont detalj. */}
          <div className="grid grid-cols-12 gap-4 mb-4">
            <div className="col-span-6">
              <KpiCard
                accent={accent}
                label={`Konfidens (${horizon}d)`}
                value={`${Math.round(snap.confidencePercent)} %`}
                sub={`Modell: ${snap.modelVersion}`}
                testId="kpi-confidence"
              />
            </div>
            <div className="col-span-6">
              <KpiCard
                accent={accent}
                label={`Valgt horisont: ${horizon} dager`}
                value={formatNok(totalsForHorizon.p50)}
                sub={`P10 ${formatNok(totalsForHorizon.p10)} · P90 ${formatNok(totalsForHorizon.p90)}`}
                testId="kpi-selected"
              />
            </div>
          </div>

          <Card title={t("inntektsPrognose.dagligPrognoseSiste90Dager", { horizon: horizon })} className="mb-4">
            <div data-testid="chart-forecast">
              <BandChart
                actual={last90Actual}
                forecastP10={snap.forecastP10.slice(0, horizon)}
                forecastP50={snap.forecastP50.slice(0, horizon)}
                forecastP90={snap.forecastP90.slice(0, horizon)}
                forecastSub={snap.forecastSubscription.slice(0, horizon)}
                color={ACCENT_HEX}
              />
              <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
                <span>━ Faktisk omsetning (siste 90 dager)</span>
                <span style={{ color: ACCENT_HEX }}>┄ P50 prognose</span>
                <span style={{ color: ACCENT_HEX, opacity: 0.7 }}>{"▮ P10–P90 konfidens-bånd"}</span>
              </div>
            </div>
            {/* Task #846 — Sentiment-tids-trend som sekundær akse: lar oss
                koble fall i NPS/sentiment til kommende omsetnings-svekkelse. */}
            <SentimentSecondaryAxis />
          </Card>

          {/* Task #831 — A/B-sammenligning av prognose-modeller. Viser P50 per
              horisont for begge modeller + faktisk siste 30 dager + MAPE.
              Vinner-modellen (lavest MAPE) er markert. */}
          {snap.modelComparison && snap.modelComparison.models.length > 0 && (
            <Card title="A/B-sammenligning av prognose-modeller" className="mb-4">
              <div data-testid="ab-comparison">
                <p className="text-xs text-slate-500 mb-3">
                  {"Vinner velges automatisk per front basert på MAPE (Mean Absolute Percentage Error)"}
                  over siste {snap.modelComparison.window} dagers backtest. Lavere MAPE er bedre.
                </p>
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-4">Modell</th>
                      <th className="py-2 pr-4 text-right">MAPE (30d)</th>
                      <th className="py-2 pr-4 text-right">P50 (30d)</th>
                      <th className="py-2 pr-4 text-right">P50 (60d)</th>
                      <th className="py-2 pr-4 text-right">P50 (90d)</th>
                      <th className="py-2 pr-4">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snap.modelComparison.models.map((m) => {
                      const isSelected = m.version === snap.modelComparison?.selected;
                      return (
                        <tr key={m.version} className="border-b border-slate-100" data-testid={`row-model-${m.version}`}>
                          <td className="py-2 pr-4 font-medium text-slate-800">
                            {MODEL_LABELS[m.version] ?? m.version}
                            <span className="ml-2 text-[10px] text-slate-400">{m.version}</span>
                          </td>
                          <td className="py-2 pr-4 text-right tabular-nums" data-testid={`text-mape-${m.version}`}>
                            {m.mape >= 100 ? "—" : `${m.mape.toFixed(1)} %`}
                          </td>
                          <td className="py-2 pr-4 text-right tabular-nums">{formatNok(m.totals["30"]?.p50 ?? 0)}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{formatNok(m.totals["60"]?.p50 ?? 0)}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{formatNok(m.totals["90"]?.p50 ?? 0)}</td>
                          <td className="py-2 pr-4">
                            {isSelected ? (
                              <StatusPill tone="ok">Valgt</StatusPill>
                            ) : (
                              <span className="text-xs text-slate-400">Backup</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    <tr data-testid="row-actual-30">
                      <td className="py-2 pr-4 font-medium text-slate-800">Faktisk siste 30 dager</td>
                      <td className="py-2 pr-4 text-right tabular-nums">—</td>
                      <td className="py-2 pr-4 text-right tabular-nums" data-testid="text-actual-30">
                        {formatNok(last90Actual.slice(-30).reduce((s, v) => s + v, 0))}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums text-slate-400">—</td>
                      <td className="py-2 pr-4 text-right tabular-nums text-slate-400">—</td>
                      <td className="py-2 pr-4 text-xs text-slate-400">Baseline</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Task #830 — Treffsikkerhet siste 14 dager: faktisk vs P10/P50/P90. */}
          <Card title="Treffsikkerhet — siste 14 dager (faktisk vs prognose)" className="mb-4">
            {accuracyQ.isLoading && (
              <div className="text-sm text-slate-500" data-testid="text-accuracy-loading">Beregner treffsikkerhet…</div>
            )}
            {!accuracyQ.isLoading && accuracyQ.data && (
              <div data-testid="panel-accuracy">
                <div className="flex flex-wrap items-center gap-3 mb-3 text-sm">
                  <StatusPill tone={accuracyQ.data.summary.insidePercent >= 70 ? "ok" : accuracyQ.data.summary.insidePercent >= 40 ? "warn" : "crit"}>
                    {accuracyQ.data.summary.inside}/{accuracyQ.data.summary.total} {"innenfor båndet"}
                  </StatusPill>
                  <span className="text-slate-600" data-testid="text-accuracy-percent">
                    Treff-% (P10–P90): <strong>{accuracyQ.data.summary.insidePercent}%</strong>
                  </span>
                  {accuracyQ.data.summary.breachStreak >= 3 && (
                    <StatusPill tone="crit">
                      <span data-testid="badge-breach-streak">{t("inntektsPrognose.bommerBreachStreakDagerPaaRad", { count: accuracyQ.data.summary.breachStreak })}</span>
                    </StatusPill>
                  )}
                  {accuracyQ.data.summary.breachStreak > 0 && accuracyQ.data.summary.breachStreak < 3 && (
                    <StatusPill tone="warn">
                      <span data-testid="badge-breach-warn">{t("inntektsPrognose.bommerBreachStreakDagerPaaRadWarn", { count: accuracyQ.data.summary.breachStreak })}</span>
                    </StatusPill>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-testid="table-accuracy">
                    <thead>
                      <tr className="text-left text-slate-500 border-b border-slate-200">
                        <th className="py-1 pr-2">Dato</th>
                        <th className="py-1 pr-2 text-right">Faktisk</th>
                        <th className="py-1 pr-2 text-right">P10</th>
                        <th className="py-1 pr-2 text-right">P50</th>
                        <th className="py-1 pr-2 text-right">P90</th>
                        <th className="py-1 pr-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accuracyQ.data.accuracy.map((d) => {
                        const tone: "ok" | "warn" | "crit" | "info" =
                          d.status === "inside" ? "ok"
                          : d.status === "below" || d.status === "above" ? "crit"
                          : "info";
                        const label =
                          d.status === "inside" ? "innenfor"
                          : d.status === "below" ? "under P10"
                          : d.status === "above" ? "over P90"
                          : "ingen prognose";
                        return (
                          <tr key={d.date} className="border-b border-slate-100" data-testid={`row-accuracy-${d.date}`}>
                            <td className="py-1 pr-2 tabular-nums text-slate-700">{d.date}</td>
                            <td className="py-1 pr-2 text-right tabular-nums text-slate-800">{formatNok(d.actual)}</td>
                            <td className="py-1 pr-2 text-right tabular-nums text-slate-500">{d.p10 !== null ? formatNok(d.p10) : "—"}</td>
                            <td className="py-1 pr-2 text-right tabular-nums text-slate-500">{d.p50 !== null ? formatNok(d.p50) : "—"}</td>
                            <td className="py-1 pr-2 text-right tabular-nums text-slate-500">{d.p90 !== null ? formatNok(d.p90) : "—"}</td>
                            <td className="py-1 pr-2"><StatusPill tone={tone}>{label}</StatusPill></td>
                          </tr>
                        );
                      })}
                      {accuracyQ.data.accuracy.length === 0 && (
                        <tr><td colSpan={6} className="py-2 text-slate-500" data-testid="text-accuracy-empty">{"Ingen historiske dager å vurdere ennå."}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[11px] text-slate-400">
                  {"Sammenligner faktisk omsetning per dag mot P10/P50/P90 fra det nyeste snapshotet generert før dagen. Driftskø-varsel utløses automatisk hvis tre dager på rad faller utenfor båndet."}
                </p>
              </div>
            )}
          </Card>

          {/* Splitt engangs / abonnement / ad-drevet for valgt horisont. */}
          <Card title={`Splitt for ${horizon} dager: engangs vs abonnement vs annonse-drevet`} className="mb-4">
            <div className="space-y-2" data-testid="split-visualization">
              <SplitBar value={split.oneTime} max={splitMax} color="#0ea5e9" label="Engangs (organisk)" testId="split-onetime" />
              <SplitBar value={split.subscription} max={splitMax} color={ACCENT_HEX} label="Abonnement-MRR" testId="split-subscription" />
              <SplitBar value={split.adDriven} max={splitMax} color="#f59e0b" label="Annonse-drevet" testId="split-addriven" />
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              {"Annonse-drevet er identifisert via UTM-medium (cpc/paid/paid_social/ppc/display) eller Google/Meta click-id på ordren."}
            </p>
          </Card>

          <div className="grid grid-cols-12 gap-4 mb-4">
            <div className="col-span-7">
              <Card title="AI-tolkning av risiko">
                {snap.aiSummary?.fallback && (
                  <div className="mb-3" data-testid="badge-ai-fallback">
                    <StatusPill tone="warn">AI utilgjengelig — viser regelbasert sammendrag</StatusPill>
                  </div>
                )}
                {snap.aiSummary?.headline && (
                  <p className="text-sm font-medium text-slate-800 mb-3" data-testid="text-ai-headline">{snap.aiSummary.headline}</p>
                )}
                <ul className="space-y-2">
                  {(snap.aiSummary?.risks ?? []).map((r, i) => (
                    <li key={i} className="border border-slate-200 rounded-md p-3" data-testid={`risk-item-${i}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <StatusPill tone={LEVEL_TONE[r.level] ?? "info"}>{r.level.toUpperCase()}</StatusPill>
                        <span className="text-sm font-medium text-slate-800">{r.title}</span>
                      </div>
                      <p className="text-xs text-slate-600">{r.detail}</p>
                      {/* "Vis kilde-data"-lenke per risiko-punkt. AI-output er IKKE
                           tillitsverdig: vi tillater kun https://-URLer eller
                           interne /api- og /admin-stier. Alle andre verdier
                           (inkludert "javascript:") faller tilbake til CSV-eksporten. */}
                      {(() => {
                        const csvFallback = `/api/admin/forecast/income/csv?horizon=${horizon}`;
                        const safeSource = sanitizeSourceUrl(r.source) ?? csvFallback;
                        const isExternal = safeSource.startsWith("https://");
                        return (
                          <a
                            href={safeSource}
                            target={isExternal ? "_blank" : "_self"}
                            rel="noreferrer"
                            className="inline-block mt-2 text-[11px] text-emerald-700 hover:underline"
                            data-testid={`link-source-${i}`}
                          >
                            Vis kilde-data →
                          </a>
                        );
                      })()}
                    </li>
                  ))}
                  {(snap.aiSummary?.risks ?? []).length === 0 && (
                    <li className="text-sm text-slate-500" data-testid="text-no-risks">Ingen risikopunkter identifisert.</li>
                  )}
                </ul>
                {snap.aiProvider && (
                  <div className="mt-3 text-[10px] text-slate-400" data-testid="text-ai-provider">{"Leverandør"}: {snap.aiProvider}</div>
                )}
              </Card>
            </div>
            <div className="col-span-5">
              <Card title={"Send rapport på e-post"}>
                <div className="space-y-2">
                  <input
                    type="email"
                    placeholder="navn@firma.no"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    data-testid="input-email-to"
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
                  />
                  <button
                    onClick={() => emailMutation.mutate()}
                    disabled={!emailTo || emailMutation.isPending}
                    data-testid="button-send-email"
                    className="w-full px-3 py-2 rounded-md bg-slate-900 text-white text-sm disabled:opacity-50"
                  >
                    {emailMutation.isPending ? "Sender…" : "Send rapport"}
                  </button>
                  {emailMutation.isSuccess && <p className="text-xs text-emerald-600" data-testid="text-email-success">E-post sendt.</p>}
                  {emailMutation.isError && <p className="text-xs text-rose-600" data-testid="text-email-error">Kunne ikke sende e-post.</p>}
                </div>
              </Card>
            </div>
          </div>
        </>
      )}
    </NerveShell>
  );
}

// ---------------------------------------------------------------------------
// Task #846 — Sentiment-tids-trend som sekundær akse under prognose-grafen.
// Henter daglig snitt-bucket-vekt (-1 … +1) fra
// /api/admin/surveys-sentiment-trend og rendrer en mini-linje. Røde dager
// (krever_oppfolging > 0) vises som prikker. Gates på data-tilgjengelighet:
// hvis ingen svar finnes vises ingenting.
// ---------------------------------------------------------------------------
function SentimentSecondaryAxis() {
  const q = useQuery({
    queryKey: ["/api/admin/surveys-sentiment-trend", 90],
    queryFn: () => fetchJson<{ days: number; trend: Array<{ date: string; score: number; count: number }> }>("/api/admin/surveys-sentiment-trend?days=90"),
    staleTime: 5 * 60_000,
  });
  if (!q.data || q.data.trend.length === 0) return null;
  const W = 800, H = 60, pad = 8;
  const trend = q.data.trend;
  const xAt = (i: number) => pad + (i / Math.max(1, trend.length - 1)) * (W - 2 * pad);
  const yAt = (v: number) => pad + (1 - (v + 1) / 2) * (H - 2 * pad);
  const poly = trend.map((t, i) => `${xAt(i)},${yAt(t.score)}`).join(" ");
  const last = trend[trend.length - 1];
  return (
    <div className="mt-3 pt-3 border-t border-slate-100" data-testid="sentiment-secondary-axis">
      <div className="flex justify-between items-baseline mb-1">
        <div className="text-[11px] uppercase tracking-wide text-slate-500">{"Sentiment-trend (sekundær akse)"}</div>
        <div className="text-[11px] text-slate-500">
          siste: <span className="font-mono tabular-nums" data-testid="text-sentiment-last">{last.score.toFixed(2)}</span> ({last.count} svar)
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" data-testid="svg-sentiment-trend">
        <line x1={pad} y1={yAt(0)} x2={W - pad} y2={yAt(0)} stroke="#e2e8f0" strokeDasharray="2 2" />
        <polyline points={poly} fill="none" stroke="#0891b2" strokeWidth="1.5" />
        {trend.map((t, i) => (
          <circle key={i} cx={xAt(i)} cy={yAt(t.score)} r="1.5" fill={t.score < -0.3 ? "#e11d48" : "#0891b2"}>
            <title>{t.date}: {t.score.toFixed(2)} ({t.count} svar)</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}
