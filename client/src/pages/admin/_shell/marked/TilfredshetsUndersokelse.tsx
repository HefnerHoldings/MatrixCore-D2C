// Task #851 — Admin-dashboard for tilfredshets-undersøkelsen 2026.
//
// Henter aggregerte tall fra `/api/admin/surveys/:id/insights` og viser
// NPS, snitt overall + per spørsmål (proxy for produkt-kategori),
// fritekst-feed med sentiment-merker og konvertering på de åpne
// tilbudene (300 / 500 / 5000 kr). Eksport til CSV via egen download-knapp.

import { useEffect, useMemo, useState } from "react";
import {
  ACCENTS,
  Card,
  KpiCard,
  NerveShell,
  StatusPill,
  markedNav,
} from "../shared/_shell";
import { useTranslation } from "react-i18next";
import { HubTabs, TILFREDSHET_HUB_TABS } from "../shared/HubTabs";

const accent = ACCENTS.pink ?? Object.values(ACCENTS)[0];

interface SurveyListRow {
  id: string;
  slug: string;
  title: string;
  status: string;
  updatedAt: string;
}

interface InsightsQuestion {
  id: string;
  text: string;
  type: string;
  average: number | null;
  count: number;
  npsScore: number | null;
  promoters?: number;
  passives?: number;
  detractors?: number;
}

interface InsightsFreeText {
  id: string;
  questionId: string;
  questionText: string;
  text: string;
  sentimentBucket: string | null;
  sentimentLabel: string | null;
  completedAt: string;
}

interface InsightsNpsTrendPoint {
  periodStart: string;
  periodLabel: string;
  responses: number;
  promoters: number;
  passives: number;
  detractors: number;
  nps: number | null;
}

type TrendWindow = "4w" | "3m" | "12m";

interface TrendPoint {
  periodStart: string;
  periodLabel: string;
  responses: number;
  starResponses: number;
  promoters: number;
  passives: number;
  detractors: number;
  nps: number | null;
  averageOverall: number | null;
}

interface TrendResponse {
  window: TrendWindow;
  bucket: "week" | "month";
  from: string;
  to: string;
  points: TrendPoint[];
  npsDelta: number | null;
  averageDelta: number | null;
}

const TREND_WINDOWS: Array<{ value: TrendWindow; label: string }> = [
  { value: "4w", label: "4 uker" },
  { value: "3m", label: "3 mnd" },
  { value: "12m", label: "12 mnd" },
];

interface InsightsOffer {
  rewardLabel: string;
  rewardOre: number;
  offerType: string;
  issued: number;
  submitted: number;
  approved: number;
  rejected: number;
  conversionRate: number;
  approvalRate: number;
}

interface Insights {
  survey: { id: string; title: string; slug: string; frontId: string };
  totals: {
    invitations: number;
    responses: number;
    responseRate: number;
    averageOverall: number | null;
    nps: number | null;
    promoters: number;
    passives: number;
    detractors: number;
    negativeFollowups: number;
  };
  perQuestion: InsightsQuestion[];
  freeText: InsightsFreeText[];
  offers: InsightsOffer[];
  npsTrend: InsightsNpsTrendPoint[];
  npsTrendDelta: number | null;
}

async function api<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "include" });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${res.status}`);
  return j as T;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

function formatPct(v: number): string {
  return `${(v * 100).toFixed(1)} %`;
}

const SENTIMENT_TONE: Record<string, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  veldig_positiv: "ok",
  positiv: "ok",
  noytral: "neutral",
  negativ: "warn",
  krever_oppfolging: "crit",
};

export default function TilfredshetsUndersokelse(): JSX.Element {
  const { t } = useTranslation();
  const [surveys, setSurveys] = useState<SurveyListRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentimentFilter, setSentimentFilter] = useState<string>("alle");
  const [trendWindow, setTrendWindow] = useState<TrendWindow>("3m");
  const [trendQuestionId, setTrendQuestionId] = useState<string>("alle");
  const [trend, setTrend] = useState<TrendResponse | null>(null);
  const [loadingTrend, setLoadingTrend] = useState(false);

  // Hent listen av undersøkelser. Foretrekker en med slug som inneholder
  // "tilfredshet" eller "vita" — det er Ditt Selskap-undersøkelsen 2026 som
  // dette dashbordet ble bygget for. Faller ellers tilbake til den senest
  // oppdaterte.
  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
    api<{ surveys: SurveyListRow[] }>("/api/admin/surveys")
      .then((d) => {
        if (cancelled) return;
        setSurveys(d.surveys);
        if (!selectedId && d.surveys.length > 0) {
          const preferred = d.surveys.find((s) =>
            /tilfredshet|vita|csat|2026/i.test(s.slug + " " + s.title),
          );
          setSelectedId((preferred ?? d.surveys[0]).id);
        }
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoadingList(false));
    return () => { cancelled = true; };
    // selectedId med vilje ekskludert — vi initialiserer kun ved første lasting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedId) { setInsights(null); return; }
    let cancelled = false;
    setLoadingInsights(true);
    setError(null);
    api<Insights>(`/api/admin/surveys/${selectedId}/insights`)
      .then((d) => !cancelled && setInsights(d))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoadingInsights(false));
    return () => { cancelled = true; };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) { setTrend(null); return; }
    let cancelled = false;
    setLoadingTrend(true);
    setError(null);
    const qs = new URLSearchParams({ window: trendWindow });
    if (trendQuestionId && trendQuestionId !== "alle") qs.set("questionId", trendQuestionId);
    api<TrendResponse>(`/api/admin/surveys/${selectedId}/insights/trend?${qs.toString()}`)
      .then((d) => !cancelled && setTrend(d))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoadingTrend(false));
    return () => { cancelled = true; };
  }, [selectedId, trendWindow, trendQuestionId]);

  // Task #1358 — Hvis valgt spørsmål forsvinner (bytte av undersøkelse),
  // tilbakestill til "alle" så ikke kurven blir tom.
  useEffect(() => {
    if (trendQuestionId === "alle") return;
    if (!insights) return;
    if (!insights.perQuestion.some((q) => q.id === trendQuestionId)) {
      setTrendQuestionId("alle");
    }
  }, [insights, trendQuestionId]);

  const trendQuestion = useMemo(
    () => insights?.perQuestion.find((q) => q.id === trendQuestionId) ?? null,
    [insights, trendQuestionId],
  );
  const trendShowsNps = trendQuestionId === "alle" || trendQuestion?.type === "nps";
  const trendShowsAvg = trendQuestionId === "alle" || (trendQuestion != null && trendQuestion.type !== "nps");

  const filteredFreeText = useMemo(() => {
    if (!insights) return [];
    if (sentimentFilter === "alle") return insights.freeText;
    return insights.freeText.filter((f) => f.sentimentBucket === sentimentFilter);
  }, [insights, sentimentFilter]);

  // Bruk den faktiske uke-over-uke-deltaen som KPI-kortets pil/farge,
  // ikke selve NPS-verdien (det ville duplisert hovedtallet og vært
  // misvisende). Trend-kortet under viser eksplisitt «vs. forrige uke».
  const trendDelta = insights?.npsTrendDelta ?? null;
  const npsTone: "up" | "down" | "neutral" = trendDelta == null
    ? "neutral"
    : trendDelta > 0 ? "up"
    : trendDelta < 0 ? "down"
    : "neutral";
  const npsDeltaLabel = trendDelta == null
    ? undefined
    : `${trendDelta >= 0 ? "+" : ""}${trendDelta} vs. forrige uke`;

  function downloadCsv() {
    if (!selectedId) return;
    window.location.href = `/api/admin/surveys/${selectedId}/insights.csv`;
  }

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Innsikt", "Tilfredshet", "Oppsett"]}
      pageTitle={t("reports.satisfaction.title")}
      pageSubtitle={t("reports.satisfaction.subtitle")}
      nav={markedNav("tilfredshet")}
      accent={accent}
      headerActions={
        <button
          type="button"
          onClick={downloadCsv}
          disabled={!selectedId}
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
          data-testid="button-export-csv"
        >
          ↧ Eksport CSV
        </button>
      }
    >
      <HubTabs activeId="tilfredshet" tabs={TILFREDSHET_HUB_TABS} />
      <div className="bg-white border border-slate-200 rounded-lg p-4 mb-4 flex items-center gap-3">
        <label className="text-[12px] text-slate-600">{"Velg undersøkelse"}</label>
        <select
          className="border border-slate-300 rounded px-2 py-1 text-sm flex-1"
          value={selectedId ?? ""}
          onChange={(e) => setSelectedId(e.target.value || null)}
          data-testid="select-survey"
          disabled={loadingList}
        >
          {surveys.length === 0 && <option value="">{"Ingen undersøkelser funnet"}</option>}
          {surveys.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} ({s.status})
            </option>
          ))}
        </select>
        {loadingList && <span className="text-[12px] text-slate-500">Laster …</span>}
      </div>

      {error && (
        <div className="border border-rose-200 bg-rose-50 text-rose-800 rounded-md p-3 mb-4 text-sm" data-testid="text-error">
          {error}
        </div>
      )}

      {loadingInsights && <p className="text-sm text-slate-500" data-testid="text-loading">Henter innsikt …</p>}

      {insights && (
        <>
          <div className="grid grid-cols-4 gap-4 mb-4">
            <KpiCard
              label="NPS"
              value={insights.totals.nps != null ? String(insights.totals.nps) : "—"}
              sub={`${insights.totals.promoters} promoters · ${insights.totals.detractors} detractors`}
              delta={npsDeltaLabel}
              deltaTone={npsTone}
              accent={accent}
              testId="kpi-nps"
            />
            <KpiCard
              label="Snitt overall"
              value={insights.totals.averageOverall != null ? insights.totals.averageOverall.toFixed(2) : "—"}
              sub={`av 5 · ${insights.totals.responses} responser`}
              accent={accent}
              testId="kpi-overall"
            />
            <KpiCard
              label="Svarprosent"
              value={formatPct(insights.totals.responseRate)}
              sub={`${insights.totals.responses} av ${insights.totals.invitations} invitasjoner`}
              accent={accent}
              testId="kpi-response-rate"
            />
            <KpiCard
              label={"Krever oppfølging"}
              value={String(insights.totals.negativeFollowups)}
              sub={"Negative svar med rød flagg"}
              accent={accent}
              testId="kpi-followups"
            />
          </div>

          <Card
            title="NPS- og snitt-trend over tid"
            action={
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  className="border border-slate-300 rounded px-2 py-1 text-[11px] bg-white"
                  value={trendQuestionId}
                  onChange={(e) => setTrendQuestionId(e.target.value)}
                  data-testid="select-trend-question"
                  aria-label="Velg spørsmål / kategori for trend"
                >
                  <option value="alle">Alle spørsmål</option>
                  {insights.perQuestion.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.type === "nps" ? "NPS · " : ""}{q.text.length > 60 ? q.text.slice(0, 57) + "…" : q.text}
                    </option>
                  ))}
                </select>
                {trend && trendShowsNps && trend.npsDelta != null && (
                  <span
                    className={`text-[12px] font-medium ${trend.npsDelta >= 0 ? "text-emerald-600" : "text-rose-600"}`}
                    data-testid="text-trend-nps-delta"
                  >
                    NPS {trend.npsDelta >= 0 ? "▲" : "▼"} {Math.abs(trend.npsDelta)}
                  </span>
                )}
                {trend && trendShowsAvg && trend.averageDelta != null && (
                  <span
                    className={`text-[12px] font-medium ${trend.averageDelta >= 0 ? "text-emerald-600" : "text-rose-600"}`}
                    data-testid="text-trend-avg-delta"
                  >
                    Snitt {trend.averageDelta >= 0 ? "▲" : "▼"} {Math.abs(trend.averageDelta).toFixed(2)}
                  </span>
                )}
                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden" role="tablist">
                  {TREND_WINDOWS.map((w) => (
                    <button
                      type="button"
                      key={w.value}
                      onClick={() => setTrendWindow(w.value)}
                      className={`text-[11px] px-2 py-1 ${trendWindow === w.value ? `${accent.bg} text-white` : "bg-white text-slate-600 hover:bg-slate-50"}`}
                      data-testid={`button-trend-window-${w.value}`}
                      aria-pressed={trendWindow === w.value}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>
            }
            className="mb-4"
          >
            {loadingTrend && !trend && (
              <p className="text-sm text-slate-500" data-testid="text-trend-loading">Henter trend …</p>
            )}
            {trend && trend.points.every((p) => p.nps == null && p.averageOverall == null) ? (
              <p className="text-sm text-slate-500" data-testid="text-trend-empty">
                Ingen svar i valgt vindu — trenden vises her etter hvert som responser kommer inn.
              </p>
            ) : trend && (
              <>
                {(() => {
                  const points = trend.points;
                  const W = 600;
                  const H = 160;
                  const pad = 28;
                  const npsColor = accent.hex ?? "#ec4899";
                  const avgColor = "#0ea5e9";
                  const npsVals = points.map((p) => p.nps).filter((v): v is number => v != null);
                  const npsMin = Math.min(-20, ...npsVals);
                  const npsMax = Math.max(60, ...npsVals);
                  const npsRange = npsMax - npsMin || 1;
                  const avgMin = 1;
                  const avgMax = 5;
                  const avgRange = avgMax - avgMin || 1;
                  const stepX = points.length > 1 ? (W - pad * 2) / (points.length - 1) : 0;
                  const xOf = (i: number) => pad + i * stepX;
                  const yNps = (v: number) => pad + (H - pad * 2) * (1 - (v - npsMin) / npsRange);
                  const yAvg = (v: number) => pad + (H - pad * 2) * (1 - (v - avgMin) / avgRange);
                  function buildPath(get: (p: TrendPoint) => number | null, y: (v: number) => number): string {
                    const parts: string[] = [];
                    let pen = false;
                    points.forEach((p, i) => {
                      const v = get(p);
                      if (v == null) { pen = false; return; }
                      parts.push(`${pen ? "L" : "M"}${xOf(i).toFixed(1)},${y(v).toFixed(1)}`);
                      pen = true;
                    });
                    return parts.join(" ");
                  }
                  const npsPath = trendShowsNps ? buildPath((p) => p.nps, yNps) : "";
                  const avgPath = trendShowsAvg ? buildPath((p) => p.averageOverall, yAvg) : "";
                  const zeroY = yNps(0);
                  // Vis et utvalg av x-akse-etiketter (max 8) for å unngå overlap.
                  const labelStride = Math.max(1, Math.ceil(points.length / 8));
                  return (
                    <svg
                      viewBox={`0 0 ${W} ${H + 18}`}
                      className="w-full h-44"
                      preserveAspectRatio="none"
                      data-testid="chart-trend"
                    >
                      <line x1={pad} y1={zeroY} x2={W - pad} y2={zeroY} stroke="#e2e8f0" strokeDasharray="3 3" />
                      {npsPath && <path d={npsPath} fill="none" stroke={npsColor} strokeWidth="2" />}
                      {avgPath && <path d={avgPath} fill="none" stroke={avgColor} strokeWidth="2" strokeDasharray="4 3" />}
                      {points.map((p, i) => (
                        <g key={`pt-${p.periodStart}`}>
                          {trendShowsNps && p.nps != null && (
                            <circle cx={xOf(i)} cy={yNps(p.nps)} r={3} fill={npsColor}>
                              <title>{`${p.periodLabel}: NPS ${p.nps} (n=${p.responses})`}</title>
                            </circle>
                          )}
                          {trendShowsAvg && p.averageOverall != null && (
                            <circle cx={xOf(i)} cy={yAvg(p.averageOverall)} r={3} fill={avgColor}>
                              <title>{`${p.periodLabel}: Snitt ${p.averageOverall.toFixed(2)} (n=${p.starResponses})`}</title>
                            </circle>
                          )}
                          {i % labelStride === 0 && (
                            <text x={xOf(i)} y={H + 12} textAnchor="middle" fontSize="9" fill="#64748b">
                              {p.periodLabel}
                            </text>
                          )}
                        </g>
                      ))}
                    </svg>
                  );
                })()}
                <div className="flex items-center gap-4 text-[11px] text-slate-600 mt-1">
                  {trendShowsNps && (
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block w-3 h-[2px]" style={{ background: accent.hex ?? "#ec4899" }} />
                      NPS (venstre, –20 til +60)
                    </span>
                  )}
                  {trendShowsAvg && (
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block w-3 h-[2px] border-t border-dashed" style={{ borderColor: "#0ea5e9" }} />
                      {trendQuestion ? "Snitt for valgt spørsmål (1–5)" : "Snitt overall (1–5)"}
                    </span>
                  )}
                  <span className="text-slate-400 ml-auto">
                    {trendQuestion ? `Filtrert: ${trendQuestion.text.length > 40 ? trendQuestion.text.slice(0, 37) + "…" : trendQuestion.text} · ` : ""}
                    {trend.bucket === "week" ? "Ukentlige bøtter" : "Månedlige bøtter"} · {trend.points.length} perioder
                  </span>
                </div>
              </>
            )}
          </Card>

          <div className="grid grid-cols-2 gap-4 mb-4">
            <Card title={"Snitt per spørsmål / kategori"}>
              {insights.perQuestion.length === 0 && <p className="text-sm text-slate-500">{"Ingen spørsmål funnet i grafen."}</p>}
              <div className="flex flex-col gap-2">
                {insights.perQuestion.map((q) => (
                  <div
                    key={q.id}
                    className="border border-slate-100 rounded-md p-2"
                    data-testid={`row-question-${q.id}`}
                  >
                    <div className="flex justify-between items-center mb-1">
                      <div className="text-sm font-medium text-slate-800 truncate" title={q.text}>{q.text}</div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 ml-2 shrink-0">{q.type}</span>
                    </div>
                    <div className="flex justify-between text-[12px] text-slate-600">
                      <span>{q.count} svar</span>
                      {q.type === "nps" && q.npsScore != null ? (
                        <span data-testid={`text-question-nps-${q.id}`}>NPS <strong>{q.npsScore}</strong></span>
                      ) : q.average != null ? (
                        <span data-testid={`text-question-avg-${q.id}`}>Snitt <strong>{q.average.toFixed(2)}</strong></span>
                      ) : (
                        <span>—</span>
                      )}
                    </div>
                    {q.average != null && q.type !== "nps" && (
                      <div className="h-1.5 bg-slate-100 rounded mt-2 overflow-hidden">
                        <div
                          className={`h-full ${accent.bg}`}
                          style={{ width: `${Math.min(100, (q.average / 5) * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>

            <Card title={"Konvertering på tilbud"}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] text-slate-500 uppercase tracking-wider">
                    <th className="py-2">Tilbud</th>
                    <th>{"Belønning"}</th>
                    <th>Utstedt</th>
                    <th>Innsendt</th>
                    <th>Godkjent</th>
                    <th>Konv.</th>
                  </tr>
                </thead>
                <tbody>
                  {insights.offers.map((o) => (
                    <tr key={`${o.offerType}-${o.rewardOre}`} className="border-t border-slate-100" data-testid={`row-offer-${o.offerType}-${o.rewardOre}`}>
                      <td className="py-2 capitalize">{o.offerType}</td>
                      <td>{o.rewardLabel}</td>
                      <td>{o.issued}</td>
                      <td>{o.submitted}</td>
                      <td>{o.approved}</td>
                      <td data-testid={`text-conversion-${o.offerType}`}>{formatPct(o.conversionRate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-slate-500 mt-2">
                {"Konvertering = innsendt / utstedt. Godkjent inkluderer både UGC-godkjenninger og fullførte intervjuer."}
              </p>
            </Card>
          </div>

          <Card
            title={`Fritekst-feed (${filteredFreeText.length})`}
            action={
              <select
                className="border border-slate-300 rounded px-2 py-1 text-xs"
                value={sentimentFilter}
                onChange={(e) => setSentimentFilter(e.target.value)}
                data-testid="select-sentiment-filter"
              >
                <option value="alle">Alle stemninger</option>
                <option value="veldig_positiv">Veldig positiv</option>
                <option value="positiv">Positiv</option>
                <option value="noytral">{"Nøytral"}</option>
                <option value="negativ">Negativ</option>
                <option value="krever_oppfolging">{"Krever oppfølging"}</option>
              </select>
            }
          >
            {filteredFreeText.length === 0 && <p className="text-sm text-slate-500">Ingen fritekst-svar i valgt filter.</p>}
            <div className="flex flex-col gap-2 max-h-[500px] overflow-y-auto">
              {filteredFreeText.map((f) => (
                <div key={f.id} className="border border-slate-100 rounded-md p-3" data-testid={`row-freetext-${f.id}`}>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[11px] text-slate-500">{formatDate(f.completedAt)} · {f.questionText}</span>
                    {f.sentimentBucket && (
                      <StatusPill tone={SENTIMENT_TONE[f.sentimentBucket] ?? "neutral"}>
                        {f.sentimentLabel ?? f.sentimentBucket}
                      </StatusPill>
                    )}
                  </div>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap">{f.text}</p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {!loadingInsights && !insights && !error && (
        <p className="text-sm text-slate-500">{"Velg en undersøkelse for å se resultater."}</p>
      )}
    </NerveShell>
  );
}
