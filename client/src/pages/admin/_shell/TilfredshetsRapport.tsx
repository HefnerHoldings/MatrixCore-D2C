// Task #846 — Tilfredshets-rapport (admin).
//
// Per-undersøkelse aggregert visning + drill-down + eksport (CSV/XLSX).
// Velg undersøkelse i toppen → KPI-kort + sentiment-bucket-fordeling +
// A/B-emnefelt-test + sentiment-tids-trend + paginert svar-liste +
// AI-fritekst-oppsummering. Eksport-knapper trigger nedlasting via
// `<a href>` på endepunktene.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill, markedNav } from "./_shell";
import { HubTabs, TILFREDSHET_HUB_TABS } from "./HubTabs";
import { fetchJson } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
interface SurveyOption { id: string; title: string; slug: string; status: string; frontId: string }

const ACCENT = ACCENTS.pink ?? Object.values(ACCENTS)[0];
const BUCKET_LABEL: Record<string, string> = {
  veldig_positiv: "Veldig positiv",
  positiv: "Positiv",
  noytral: t("tilfredshetsRapport:noeytral"),
  negativ: "Negativ",
  krever_oppfolging: t("tilfredshetsRapport:kreverOppfoelging"),
};
const BUCKET_COLOR: Record<string, string> = {
  veldig_positiv: "bg-emerald-500",
  positiv: "bg-green-400",
  noytral: "bg-slate-300",
  negativ: "bg-amber-500",
  krever_oppfolging: "bg-rose-600",
};

function pct(n: number): string { return `${(n * 100).toFixed(1)}%`; }

interface ReportData {
  survey: { id: string; title: string; slug: string; frontId: string; status: string };
  days: number;
  totals: {
    invitationsSent: number;
    invitationsOpened: number;
    invitationsAnswered: number;
    openRate: number;
    completionRate: number;
    npsScore: number | null;
    npsPromoters: number;
    npsPassives: number;
    npsDetractors: number;
    sentimentDistribution: Record<string, number>;
    rewardsByType: Record<string, { count: number; valueOreTotal: number }>;
    rewardsTotalKr: number;
  };
  subjectVariants: Array<{
    variantKey: string;
    invitations: number;
    opens: number;
    openRate: number;
    isBaseline: boolean;
    zScore: number | null;
    pValue: number | null;
    significant: boolean;
    isWinner: boolean;
    configuredSubject?: string | null;
    configuredWeight?: number | null;
    configuredEnabled?: boolean | null;
  }>;
  questionDistribution: Array<{
    key: string;
    label: string;
    type: string;
    total: number;
    average: number | null;
    buckets: Array<{ value: string; count: number; ratio: number }>;
  }>;
  sentimentTrend: Array<{ date: string; score: number; count: number }>;
  configChanges?: Array<{
    id: string;
    at: string;
    date: string;
    actorName: string | null;
    actorId: string | null;
    summary: string;
    changedKeys: string[];
  }>;
  approvalQueue: { pending: number; approved: number; rejected: number };
}

interface VariantAuditEvent {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  before: Array<{ key: string; subject: string; weight: number; enabled: boolean }>;
  after: Array<{ key: string; subject: string; weight: number; enabled: boolean }>;
  diff: {
    added?: Array<{ key: string; subject: string; weight: number; enabled: boolean }>;
    removed?: Array<{ key: string; subject: string; weight: number; enabled: boolean }>;
    changed?: Array<{
      key: string;
      fields: string[];
      before: { key: string; subject: string; weight: number; enabled: boolean };
      after: { key: string; subject: string; weight: number; enabled: boolean };
    }>;
  };
}

interface Drilldown {
  rows: Array<{
    id: string;
    completedAt: string;
    starScores: Record<string, number>;
    freeText: Record<string, string>;
    aiSentiment: number | null;
    aiBucket: string | null;
    invitationId: string | null;
  }>;
  nextCursor: string | null;
  summary: {
    headline: string;
    themes: Array<{ label: string; frequency: number; sentiment: string }>;
    quotes: string[];
    actions: string[];
    fallback?: boolean;
    cached?: boolean;
  };
}

export default function TilfredshetsRapport(): JSX.Element {
  const [surveyId, setSurveyId] = useState<string | null>(null);
  const [days, setDays] = useState<number>(30);
  const [filter, setFilter] = useState<string>("");
  // Task #859 — sammenligningsmodus: 2-4 undersøkelser side-om-side.
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Pre-velg fra ?survey=…
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("survey");
    if (id) setSurveyId(id);
  }, []);

  const listQ = useQuery({
    queryKey: ["/api/admin/surveys-list"],
    queryFn: () => fetchJson<{ rows: SurveyOption[] }>("/api/admin/surveys-list"),
    staleTime: 60_000,
  });

  // Pre-velg første hvis ikke valgt.
  useEffect(() => {
    if (!surveyId && listQ.data && listQ.data.rows.length > 0) {
      setSurveyId(listQ.data.rows[0].id);
    }
  }, [listQ.data, surveyId]);

  const reportQ = useQuery({
    enabled: !!surveyId,
    queryKey: ["/api/admin/surveys", surveyId, "report", days],
    queryFn: () => fetchJson<ReportData>(`/api/admin/surveys/${surveyId}/report?days=${days}`),
  });

  const drillQ = useQuery({
    enabled: !!surveyId,
    queryKey: ["/api/admin/surveys", surveyId, "responses", filter],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: "50" });
      if (filter) qs.set("filter", filter);
      return fetchJson<Drilldown>(`/api/admin/surveys/${surveyId}/responses?${qs.toString()}`);
    },
  });

  const dist = reportQ.data?.totals.sentimentDistribution ?? {};
  const distTotal = useMemo(() => Object.values(dist).reduce((a, b) => a + b, 0), [dist]);

  const exportUrl = (kind: "responses" | "ugc" | "interviews", fmt: "csv" | "xlsx") =>
    surveyId ? `/api/admin/surveys/${surveyId}/export.${fmt}?kind=${kind}` : "#";

  return (
    <NerveShell
      brand="Marked"
      productName="Marked"
      pageCrumbs={["Marked", "Innsikt", "Tilfredshet", "Rapport"]}
      pageTitle={t("tilfredshetsRapport:tilfredshetRapport")}
      pageSubtitle={t("tilfredshetsRapport:kPISentimentABEmnefelt")}
      nav={markedNav("tilfredshets-rapport")}
      accent={ACCENT}
      activeHub="marked"
    >
      <HubTabs activeId="tilfredshets-rapport" tabs={TILFREDSHET_HUB_TABS} />
      <div className="px-6 py-6 space-y-6" data-testid="page-tilfredshets-rapport">
        <Card title={t("tilfredshetsRapport:velgUndersoekelse")} subtitle={t("tilfredshetsRapport:filtrerPaaPeriode")}>
          <div className="flex flex-wrap items-center gap-3">
            <select
              className="text-[12px] border rounded px-2 py-1.5 bg-white"
              value={surveyId ?? ""}
              onChange={(e) => setSurveyId(e.target.value || null)}
              data-testid="select-survey"
            >
              <option value="">{t("tilfredshetsRapport:velg")}</option>
              {(listQ.data?.rows ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.title} ({r.slug})</option>
              ))}
            </select>
            <select
              className="text-[12px] border rounded px-2 py-1.5 bg-white"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              data-testid="select-period"
            >
              <option value={7}>Siste 7 dager</option>
              <option value={30}>Siste 30 dager</option>
              <option value={90}>Siste 90 dager</option>
              <option value={365}>Siste 365 dager</option>
            </select>
            {reportQ.data?.survey?.status && (
              <span data-testid="pill-survey-status">
                <StatusPill tone={reportQ.data.survey.status === "published" ? "ok" : "warn"}>{reportQ.data.survey.status}</StatusPill>
              </span>
            )}
            <label className="flex items-center gap-1.5 text-[12px] text-slate-700 ml-auto" data-testid="toggle-compare-wrapper">
              <input
                type="checkbox"
                checked={compareMode}
                onChange={(e) => {
                  const on = e.target.checked;
                  setCompareMode(on);
                  if (on && compareIds.length === 0 && surveyId) {
                    // Pre-velg den aktive + neste undersøkelse i listen.
                    const list = listQ.data?.rows ?? [];
                    const second = list.find((r) => r.id !== surveyId)?.id;
                    setCompareIds(second ? [surveyId, second] : [surveyId]);
                  }
                }}
                data-testid="toggle-compare"
              />
              {t("tilfredshetsRapport:sammenlignModus24Undersoekelser")}
            </label>
          </div>
        </Card>

        {compareMode && (
          <SammenlignPanel
            surveys={listQ.data?.rows ?? []}
            selectedIds={compareIds}
            setSelectedIds={setCompareIds}
            days={days}
          />
        )}

        {!surveyId ? (
          <Card title={t("tilfredshetsRapport:ingenUndersoekelseValgt")}><div className="text-[12px] text-slate-500">{t("tilfredshetsRapport:velgEnUndersoekelseFraListen")}</div></Card>
        ) : reportQ.isLoading ? (
          <Card title={t("tilfredshetsRapport:henterRapport")}><div className="text-[12px] text-slate-500">{t("tilfredshetsRapport:etOeyeblikk")}</div></Card>
        ) : !reportQ.data ? (
          <Card title={t("tilfredshetsRapport:klarteIkkeAaLasteRapport")}><div className="text-[12px] text-rose-700">{String((reportQ.error as Error)?.message ?? "ukjent feil")}</div></Card>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="grid-kpi">
              <KpiCard label={t("tilfredshetsRapport:invitasjonerSendt")} value={reportQ.data.totals.invitationsSent.toString()} accent={ACCENT} testId="kpi-sent" />
              <KpiCard label={t("tilfredshetsRapport:aapneRate")} value={pct(reportQ.data.totals.openRate)} accent={ACCENT} testId="kpi-openrate" />
              <KpiCard label="Svar-rate" value={pct(reportQ.data.totals.completionRate)} accent={ACCENT} testId="kpi-completion" />
              <KpiCard label="NPS" value={reportQ.data.totals.npsScore === null ? "—" : reportQ.data.totals.npsScore.toFixed(1)} accent={ACCENT} testId="kpi-nps" />
            </div>

            <Card title="Sentiment-fordeling" subtitle={`${distTotal} svar i perioden`}>
              <div className="space-y-2" data-testid="bucket-distribution">
                {Object.entries(BUCKET_LABEL).map(([key, label]) => {
                  const n = dist[key] ?? 0;
                  const p = distTotal > 0 ? n / distTotal : 0;
                  return (
                    <div key={key} className="flex items-center gap-2 text-[12px]" data-testid={`bucket-row-${key}`}>
                      <div className="w-40 text-slate-600">{label}</div>
                      <div className="flex-1 h-3 bg-slate-100 rounded overflow-hidden">
                        <div className={`h-3 ${BUCKET_COLOR[key] ?? "bg-slate-400"}`} style={{ width: `${Math.max(2, p * 100)}%` }} />
                      </div>
                      <div className="w-24 text-right tabular-nums">{n} ({pct(p)})</div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card title="A/B-emnefelt-test" subtitle={t("tilfredshetsRapport:aapneRatePerSubjectvariantkeyBaseline")}>
              {reportQ.data.subjectVariants.length === 0 ? (
                <div className="text-[12px] text-slate-500">Ingen invitasjoner i perioden.</div>
              ) : (
                <table className="w-full text-[12px]" data-testid="table-ab">
                  <thead className="text-slate-500">
                    <tr>
                      <th className="text-left py-1">Variant</th>
                      <th className="text-left py-1">Emnefelt</th>
                      <th className="text-right py-1">Invitasjoner</th>
                      <th className="text-right py-1">{t("tilfredshetsRapport:aapninger")}</th>
                      <th className="text-right py-1">{t("tilfredshetsRapport:aapneRate")}</th>
                      <th className="text-right py-1">z</th>
                      <th className="text-right py-1">p</th>
                      <th className="text-right py-1">Signifikant?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportQ.data.subjectVariants.map((v) => (
                      <tr
                        key={v.variantKey}
                        className={`border-t ${v.isWinner ? "bg-emerald-50" : ""}`}
                        data-testid={`row-variant-${v.variantKey}`}
                      >
                        <td className="py-1.5 font-mono">
                          {v.variantKey}{" "}
                          {v.isBaseline && <span className="text-[10px] text-slate-400">(baseline)</span>}
                          {v.isWinner && (
                            <span
                              className="ml-1 inline-block px-1.5 py-0.5 rounded text-[10px] bg-emerald-600 text-white"
                              data-testid={`badge-winner-${v.variantKey}`}
                            >
                              vinner
                            </span>
                          )}
                          {v.configuredEnabled === false && (
                            <span className="ml-1 text-[10px] text-slate-400">(deaktivert)</span>
                          )}
                        </td>
                        <td className="py-1.5 text-slate-600 max-w-[36ch] truncate" title={v.configuredSubject ?? ""}>
                          {v.configuredSubject ?? <span className="text-slate-300">—</span>}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{v.invitations}</td>
                        <td className="py-1.5 text-right tabular-nums">{v.opens}</td>
                        <td className="py-1.5 text-right tabular-nums">{pct(v.openRate)}</td>
                        <td className="py-1.5 text-right tabular-nums">{v.zScore?.toFixed(2) ?? "—"}</td>
                        <td className="py-1.5 text-right tabular-nums">{v.pValue?.toFixed(3) ?? "—"}</td>
                        <td className="py-1.5 text-right">{v.isBaseline ? "—" : v.significant ? <span className="text-emerald-700">ja</span> : <span className="text-slate-500">nei</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <SubjectVariantsEditor surveyId={surveyId!} />


            <Card title={t("tilfredshetsRapport:perSpoersmaalFordeling")} subtitle={t("tilfredshetsRapport:stjernerOgValgFordelingPer")}>
              {reportQ.data.questionDistribution.length === 0 ? (
                <div className="text-[12px] text-slate-500">Ingen svar i perioden.</div>
              ) : (
                <div className="space-y-4" data-testid="question-distribution">
                  {reportQ.data.questionDistribution.map((q) => (
                    <div key={q.key} data-testid={`question-${q.key}`}>
                      <div className="flex justify-between text-[12px] mb-1">
                        <div className="font-medium text-slate-700">{q.label}</div>
                        <div className="text-slate-500 tabular-nums">
                          n={q.total}{q.average !== null ? ` · snitt ${q.average.toFixed(2)}` : ""}
                        </div>
                      </div>
                      <div className="space-y-1">
                        {q.buckets.map((b) => (
                          <div key={b.value} className="flex items-center gap-2 text-[11px]" data-testid={`bucket-${q.key}-${b.value}`}>
                            <div className="w-12 text-right text-slate-500">{b.value}</div>
                            <div className="flex-1 bg-slate-100 rounded h-2 overflow-hidden">
                              <div className="h-full bg-emerald-500" style={{ width: `${Math.round(b.ratio * 100)}%` }} />
                            </div>
                            <div className="w-16 text-right tabular-nums text-slate-500">{b.count} ({pct(b.ratio)})</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title={t("tilfredshetsRapport:beloenningerPerType")} subtitle="Antall og total verdi per offer-type, samt sum utbetalt">
              {Object.keys(reportQ.data.totals.rewardsByType).length === 0 ? (
                <div className="text-[12px] text-slate-500">{t("tilfredshetsRapport:ingenBeloenningerUtstedt")}</div>
              ) : (
                <div className="space-y-2" data-testid="rewards-by-type">
                  <table className="w-full text-[12px]">
                    <thead className="text-slate-500">
                      <tr>
                        <th className="text-left py-1">Type</th>
                        <th className="text-right py-1">Antall</th>
                        <th className="text-right py-1">Verdi (kr)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(reportQ.data.totals.rewardsByType).map(([type, v]) => (
                        <tr key={type} className="border-t" data-testid={`row-reward-${type}`}>
                          <td className="py-1.5">{type}</td>
                          <td className="py-1.5 text-right tabular-nums">{v.count}</td>
                          <td className="py-1.5 text-right tabular-nums">{(v.valueOreTotal / 100).toFixed(0)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t font-semibold">
                        <td className="py-1.5">Sum</td>
                        <td className="py-1.5 text-right tabular-nums">{Object.values(reportQ.data.totals.rewardsByType).reduce((a, v) => a + v.count, 0)}</td>
                        <td className="py-1.5 text-right tabular-nums" data-testid="text-rewards-total-kr">{reportQ.data.totals.rewardsTotalKr.toFixed(0)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title="Sentiment-trend"
              subtitle="Daglig snitt-bucket-vekt (-1 … +1). Vertikale linjer markerer variant-konfig-endringer."
            >
              {reportQ.data.sentimentTrend.length === 0 ? (
                <div className="text-[12px] text-slate-500">Ingen svar i perioden.</div>
              ) : (
                <SentimentSparkline
                  points={reportQ.data.sentimentTrend}
                  configChanges={reportQ.data.configChanges ?? []}
                />
              )}
            </Card>

            <VariantAuditTimeline surveyId={surveyId!} />


            <Card
              title="Eksport"
              subtitle="Last ned svar / godkjente UGC / intervju-kandidater"
            >
              <div className="flex flex-wrap gap-2 text-[12px]" data-testid="export-buttons">
                {(["responses", "ugc", "interviews"] as const).map((kind) => (
                  <div key={kind} className="flex gap-1 items-center">
                    <span className="text-slate-500">{kind}:</span>
                    <a href={exportUrl(kind, "csv")} className="px-2 py-1 border rounded hover:bg-slate-50" data-testid={`btn-export-${kind}-csv`}>CSV</a>
                    <a href={exportUrl(kind, "xlsx")} className="px-2 py-1 border rounded hover:bg-slate-50" data-testid={`btn-export-${kind}-xlsx`}>Excel</a>
                  </div>
                ))}
              </div>
            </Card>

            <Card
              title="AI-oppsummering av fritekst-svar"
              subtitle={drillQ.data?.summary.cached ? "Caches 24t — vist fra cache" : drillQ.data?.summary.fallback ? "Regelbasert fallback (AI utilgjengelig)" : "Generert med survey_freetext_summarize"}
            >
              {drillQ.isLoading ? (
                <div className="text-[12px] text-slate-500">Henter …</div>
              ) : !drillQ.data ? (
                <div className="text-[12px] text-slate-500">Ingen data.</div>
              ) : (
                <div className="space-y-3 text-[12px]" data-testid="ai-summary">
                  <div className="font-semibold text-slate-700" data-testid="text-ai-headline">{drillQ.data.summary.headline}</div>
                  {drillQ.data.summary.themes.length > 0 && (
                    <div>
                      <div className="text-[11px] uppercase text-slate-400 mb-1">Temaer</div>
                      <ul className="space-y-1">
                        {drillQ.data.summary.themes.map((t, i) => (
                          <li key={i} className="flex justify-between" data-testid={`theme-row-${i}`}>
                            <span>{t.label} <span className="text-[10px] text-slate-400">({t.sentiment})</span></span>
                            <span className="tabular-nums text-slate-500">×{t.frequency}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {drillQ.data.summary.quotes.length > 0 && (
                    <div>
                      <div className="text-[11px] uppercase text-slate-400 mb-1">Sitater</div>
                      <ul className="space-y-1">
                        {drillQ.data.summary.quotes.map((q, i) => (
                          <li key={i} className="italic text-slate-600">«{q}»</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {drillQ.data.summary.actions.length > 0 && (
                    <div>
                      <div className="text-[11px] uppercase text-slate-400 mb-1">Handlingspunkter</div>
                      <ul className="list-disc list-inside text-slate-700">
                        {drillQ.data.summary.actions.map((a, i) => <li key={i}>{a}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card title="Drill-down: siste svar" subtitle={t("tilfredshetsRapport:klikkFilterForAaBegrense")}>
              <div className="flex gap-1 mb-2 text-[11px]" data-testid="filter-bar">
                <button onClick={() => setFilter("")} className={`px-2 py-1 rounded ${filter === "" ? "bg-slate-800 text-white" : "border"}`} data-testid="filter-all">alle</button>
                {Object.entries(BUCKET_LABEL).map(([k, label]) => (
                  <button key={k} onClick={() => setFilter(k)} className={`px-2 py-1 rounded ${filter === k ? "bg-slate-800 text-white" : "border"}`} data-testid={`filter-${k}`}>{label}</button>
                ))}
              </div>
              {drillQ.isLoading ? (
                <div className="text-[12px] text-slate-500">Henter …</div>
              ) : (drillQ.data?.rows ?? []).length === 0 ? (
                <div className="text-[12px] text-slate-500">Ingen svar i utvalget.</div>
              ) : (
                <table className="w-full text-[12px]" data-testid="table-responses">
                  <thead className="text-slate-500">
                    <tr>
                      <th className="text-left py-1">Tid</th>
                      <th className="text-left py-1">Bucket</th>
                      <th className="text-right py-1">Score</th>
                      <th className="text-left py-1">Stjerner</th>
                      <th className="text-left py-1">Fritekst (utdrag)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(drillQ.data?.rows ?? []).map((r) => (
                      <tr key={r.id} className="border-t align-top" data-testid={`row-response-${r.id}`}>
                        <td className="py-1.5 whitespace-nowrap text-slate-600">{new Date(r.completedAt).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}</td>
                        <td className="py-1.5">{r.aiBucket ? BUCKET_LABEL[r.aiBucket] ?? r.aiBucket : "—"}</td>
                        <td className="py-1.5 text-right tabular-nums">{r.aiSentiment !== null ? r.aiSentiment.toFixed(2) : "—"}</td>
                        <td className="py-1.5 text-slate-600">{Object.entries(r.starScores ?? {}).map(([k, v]) => `${k}:${v}`).join(", ") || "—"}</td>
                        <td className="py-1.5 text-slate-600 max-w-[40ch] truncate">{Object.values(r.freeText ?? {}).filter(Boolean).join(" • ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </>
        )}
      </div>
    </NerveShell>
  );
}

// Task #857 — Eier-styrt admin-skjema for A/B-emnefelt-varianter.
// Lar admin opprette/redigere/deaktivere varianter og sette vekt-fordeling
// (f.eks. 50/50 eller 70/30) som styrer hvor ofte hver variant sendes.
// Konfigen lagres på `surveys.config.subjectVariants` og brukes både av
// invitations-handleren og Vita-Pura-trigger-en. Deaktiverte varianter
// beholdes i konfigen så A/B-rapporten viser historikken.
interface VariantDraft {
  key: string;
  subject: string;
  weight: number;
  enabled: boolean;
}
function SubjectVariantsEditor({ surveyId }: { surveyId: string }): JSX.Element {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<VariantDraft[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const variantsQ = useQuery({
    queryKey: ["/api/admin/surveys", surveyId, "subject-variants"],
    queryFn: () =>
      fetchJson<{ subjectVariants: VariantDraft[] }>(
        `/api/admin/surveys/${surveyId}/subject-variants`,
      ),
  });

  // Speil server-state inn i lokal draft når serveren svarer (bare når vi
  // ikke allerede har en upublisert draft).
  useEffect(() => {
    if (drafts === null && variantsQ.data) {
      setDrafts(
        variantsQ.data.subjectVariants.map((v) => ({
          key: v.key,
          subject: v.subject,
          weight: typeof v.weight === "number" ? v.weight : 50,
          enabled: v.enabled !== false,
        })),
      );
    }
  }, [variantsQ.data, drafts]);

  const totalActiveWeight = useMemo(
    () => (drafts ?? []).filter((d) => d.enabled).reduce((a, d) => a + (d.weight || 0), 0),
    [drafts],
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = { subjectVariants: drafts ?? [] };
      const res = await fetch(`/api/admin/surveys/${surveyId}/subject-variants`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error === "duplicate_keys"
            ? t("tilfredshetsRapport:variantNoeklerMaaVaereUnike")
            : data?.error === "no_active_weight"
              ? t("tilfredshetsRapport:minstNAktivVariantMaa")
              : data?.error === "invalid"
                ? t("tilfredshetsRapport:ugyldigeVerdierSjekkNoekkelFormat")
                : data?.error || "Kunne ikke lagre varianter.",
        );
      }
      return data as { subjectVariants: VariantDraft[] };
    },
    onSuccess: (data) => {
      setErrorMsg(null);
      setSavedAt(Date.now());
      setDrafts(
        data.subjectVariants.map((v) => ({
          key: v.key,
          subject: v.subject,
          weight: typeof v.weight === "number" ? v.weight : 50,
          enabled: v.enabled !== false,
        })),
      );
      queryClient.invalidateQueries({ queryKey: ["/api/admin/surveys", surveyId, "subject-variants"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/surveys", surveyId, "subject-variants", "audit"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/surveys", surveyId, "report"] });
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  function update(idx: number, patch: Partial<VariantDraft>) {
    setDrafts((prev) => (prev ?? []).map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  }
  function remove(idx: number) {
    setDrafts((prev) => (prev ?? []).filter((_, i) => i !== idx));
  }
  function add() {
    setDrafts((prev) => [
      ...(prev ?? []),
      { key: `variant_${(prev ?? []).length + 1}`, subject: "", weight: 50, enabled: true },
    ]);
  }

  return (
    <Card
      title="A/B-emnefelt: varianter"
      subtitle={t("tilfredshetsRapport:opprettRedigerOgDeaktiverVarianter")}
      action={
        <button
          onClick={add}
          className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50"
          data-testid="btn-variant-add"
        >
          + Legg til variant
        </button>
      }
    >
      <div className="space-y-3" data-testid="subject-variants-editor">
        {variantsQ.isLoading ? (
          <div className="text-[12px] text-slate-500">Henter …</div>
        ) : (drafts ?? []).length === 0 ? (
          <div className="text-[12px] text-slate-500">
            Ingen varianter konfigurert. Uten konfig sendes alle invitasjoner med
            <span className="font-mono"> «default»</span>-emnefeltet fra koden.
          </div>
        ) : (
          <table className="w-full text-[12px]" data-testid="table-variant-editor">
            <thead className="text-slate-500">
              <tr>
                <th className="text-left py-1">Aktiv</th>
                <th className="text-left py-1">{t("tilfredshetsRapport:noekkel")}</th>
                <th className="text-left py-1">Emnefelt</th>
                <th className="text-right py-1">Vekt</th>
                <th className="text-right py-1">Andel</th>
                <th className="py-1"></th>
              </tr>
            </thead>
            <tbody>
              {(drafts ?? []).map((d, idx) => {
                const share = d.enabled && totalActiveWeight > 0 ? d.weight / totalActiveWeight : 0;
                return (
                  <tr key={idx} className="border-t align-middle" data-testid={`row-variant-edit-${idx}`}>
                    <td className="py-1.5">
                      <input
                        type="checkbox"
                        checked={d.enabled}
                        onChange={(e) => update(idx, { enabled: e.target.checked })}
                        data-testid={`input-variant-enabled-${idx}`}
                      />
                    </td>
                    <td className="py-1.5">
                      <input
                        type="text"
                        value={d.key}
                        onChange={(e) => update(idx, { key: e.target.value })}
                        className="border rounded px-1.5 py-1 font-mono text-[11px] w-40"
                        placeholder="kort_nokkel"
                        data-testid={`input-variant-key-${idx}`}
                      />
                    </td>
                    <td className="py-1.5">
                      <input
                        type="text"
                        value={d.subject}
                        onChange={(e) => update(idx, { subject: e.target.value })}
                        className="border rounded px-1.5 py-1 w-full"
                        placeholder="Emnefelt-tekst i invitasjons-eposten"
                        data-testid={`input-variant-subject-${idx}`}
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step={1}
                        value={d.weight}
                        onChange={(e) => update(idx, { weight: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                        className="border rounded px-1.5 py-1 w-20 text-right tabular-nums"
                        data-testid={`input-variant-weight-${idx}`}
                      />
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-slate-500" data-testid={`text-variant-share-${idx}`}>
                      {d.enabled ? pct(share) : "—"}
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        onClick={() => remove(idx)}
                        className="text-[11px] text-rose-600 hover:underline"
                        data-testid={`btn-variant-remove-${idx}`}
                      >
                        {t("tilfredshetsRapport:slett")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <div className="flex items-center justify-between gap-3 pt-2 border-t">
          <div className="text-[11px] text-slate-500" data-testid="text-variants-help">
            Sum aktiv vekt: <span className="tabular-nums font-medium">{totalActiveWeight}</span>.
            Variant velges deterministisk per mottaker (samme adresse → alltid samme variant).
            Deaktiverte varianter vises i rapporten for historikk, men sendes ikke ut nye
            invitasjoner med dem.
          </div>
          <div className="flex items-center gap-2">
            {errorMsg && (
              <span className="text-[11px] text-rose-700" data-testid="text-variants-error">
                {errorMsg}
              </span>
            )}
            {!errorMsg && savedAt && Date.now() - savedAt < 5000 && (
              <span className="text-[11px] text-emerald-700" data-testid="text-variants-saved">
                Lagret.
              </span>
            )}
            <button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || drafts === null}
              className="text-[12px] px-3 py-1.5 rounded bg-slate-800 text-white disabled:opacity-50"
              data-testid="btn-variants-save"
            >
              {saveMutation.isPending ? t("tilfredshetsRapport:lagrer") : t("tilfredshetsRapport:lagre")}
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function SentimentSparkline({
  points,
  configChanges,
}: {
  points: Array<{ date: string; score: number; count: number }>;
  configChanges?: Array<{ id: string; date: string; at: string; summary: string; actorName: string | null }>;
}) {
  const W = 800, H = 120, pad = 12;
  const max = 1, min = -1;
  const xAt = (i: number) => pad + (i / Math.max(1, points.length - 1)) * (W - 2 * pad);
  const yAt = (v: number) => pad + (1 - (v - min) / (max - min)) * (H - 2 * pad);
  const poly = points.map((p, i) => `${xAt(i)},${yAt(p.score)}`).join(" ");
  // Plassér markørene på nærmeste dato i trenden — fall tilbake til
  // proporsjonal posisjon mellom første/siste dato hvis ingen match.
  const dateIndex = new Map(points.map((p, i) => [p.date, i] as const));
  const firstDate = points[0]?.date;
  const lastDate = points[points.length - 1]?.date;
  function markerX(date: string): number | null {
    const exact = dateIndex.get(date);
    if (exact !== undefined) return xAt(exact);
    if (!firstDate || !lastDate || firstDate === lastDate) return null;
    const t = new Date(date).getTime();
    const a = new Date(firstDate).getTime();
    const b = new Date(lastDate).getTime();
    if (!isFinite(t) || t < a || t > b) return null;
    return pad + ((t - a) / (b - a)) * (W - 2 * pad);
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" data-testid="svg-sentiment-trend">
      <line x1={pad} y1={yAt(0)} x2={W - pad} y2={yAt(0)} stroke="#e2e8f0" strokeDasharray="2 2" />
      {(configChanges ?? []).map((c) => {
        const x = markerX(c.date);
        if (x === null) return null;
        return (
          <g key={c.id} data-testid={`marker-config-change-${c.id}`}>
            <line x1={x} y1={pad} x2={x} y2={H - pad} stroke="#f59e0b" strokeDasharray="3 2" strokeWidth="1" />
            <circle cx={x} cy={pad} r="3" fill="#f59e0b">
              <title>
                {new Date(c.at).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}
                {c.actorName ? ` · ${c.actorName}` : ""} — {c.summary}
              </title>
            </circle>
          </g>
        );
      })}
      <polyline points={poly} fill="none" stroke="#0891b2" strokeWidth="1.5" />
      {points.map((p, i) => (
        <circle key={i} cx={xAt(i)} cy={yAt(p.score)} r="2" fill="#0891b2">
          <title>{p.date}: {p.score.toFixed(2)} ({p.count} svar)</title>
        </circle>
      ))}
    </svg>
  );
}

// Task #867 — Drawer/timeline med siste endringer per variant. Vises rett
// under sentiment-trend-grafen slik at admin kan koble bevegelser i åpne-
// rate / sentiment til konkrete variant-endringer.
function VariantAuditTimeline({ surveyId }: { surveyId: string }): JSX.Element {
  const [open, setOpen] = useState(true);
  const auditQ = useQuery({
    enabled: !!surveyId,
    queryKey: ["/api/admin/surveys", surveyId, "subject-variants", "audit"],
    queryFn: () =>
      fetchJson<{ events: VariantAuditEvent[] }>(
        `/api/admin/surveys/${surveyId}/subject-variants/audit?limit=50`,
      ),
  });
  const events = auditQ.data?.events ?? [];
  return (
    <Card
      title="Variant-historikk"
      subtitle={t("tilfredshetsRapport:sisteEndringerAvAB")}
      action={
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50"
          data-testid="btn-variant-audit-toggle"
        >
          {open ? "Skjul" : "Vis"}
        </button>
      }
    >
      {!open ? null : auditQ.isLoading ? (
        <div className="text-[12px] text-slate-500">Henter …</div>
      ) : events.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="text-audit-empty">
          {t("tilfredshetsRapport:ingenEndringerRegistrertEnnaa")}
        </div>
      ) : (
        <ol className="space-y-3" data-testid="list-variant-audit">
          {events.map((ev) => {
            const added = ev.diff.added ?? [];
            const removed = ev.diff.removed ?? [];
            const changed = ev.diff.changed ?? [];
            return (
              <li
                key={ev.id}
                className="border-l-2 border-amber-400 pl-3 text-[12px]"
                data-testid={`audit-event-${ev.id}`}
              >
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium text-slate-700" data-testid={`audit-when-${ev.id}`}>
                    {new Date(ev.createdAt).toLocaleString("nb-NO", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                  <span className="text-slate-500">
                    {ev.actorName || ev.actorId || "ukjent eier"}
                  </span>
                </div>
                <div className="mt-1 space-y-1 text-slate-600">
                  {added.length > 0 && (
                    <div data-testid={`audit-added-${ev.id}`}>
                      <span className="text-emerald-700 font-medium">+ Lagt til:</span>{" "}
                      {added
                        .map((v) => `${v.key} (vekt ${v.weight}${v.enabled ? "" : ", deaktivert"})`)
                        .join(", ")}
                    </div>
                  )}
                  {removed.length > 0 && (
                    <div data-testid={`audit-removed-${ev.id}`}>
                      <span className="text-rose-700 font-medium">− Fjernet:</span>{" "}
                      {removed.map((v) => v.key).join(", ")}
                    </div>
                  )}
                  {changed.length > 0 && (
                    <div data-testid={`audit-changed-${ev.id}`}>
                      <span className="text-amber-700 font-medium">∆ Endret:</span>
                      <ul className="list-disc list-inside ml-2 space-y-0.5">
                        {changed.map((c) => (
                          <li key={c.key}>
                            <span className="font-mono">{c.key}</span>:{" "}
                            {c.fields.map((f) => {
                              const before = (c.before as unknown as Record<string, unknown>)[f];
                              const after = (c.after as unknown as Record<string, unknown>)[f];
                              return (
                                <span key={f} className="mr-2">
                                  {f}{" "}
                                  <span className="line-through text-slate-400">
                                    {String(before)}
                                  </span>{" "}
                                  → <span className="text-slate-700">{String(after)}</span>
                                </span>
                              );
                            })}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {added.length === 0 && removed.length === 0 && changed.length === 0 && (
                    <div className="text-slate-400">Ingen synlig endring.</div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

// =====================================================================
// Task #859 — Sammenligning-panel: 2-4 undersøkelser side-om-side med
// signifikans-markering og CSV/XLSX-eksport. Den første velgte
// undersøkelsen er baseline (referansen), og signifikans (to-proporsjons-
// z-test, p<0.05) beregnes i backend pr. KPI mot den.
// =====================================================================
interface CompareKpiCell {
  value: number | null;
  display: string;
  delta?: number | null;
  significance: "baseline" | "better" | "worse" | "ns" | "directional_up" | "directional_down" | "na";
  pValue?: number | null;
  numerator?: number;
  denominator?: number;
}
interface CompareRow {
  surveyId: string;
  title: string;
  slug: string;
  status: string;
  invitationsSent: CompareKpiCell;
  openRate: CompareKpiCell;
  completionRate: CompareKpiCell;
  npsScore: CompareKpiCell;
  positiveShare: CompareKpiCell;
  negativeShare: CompareKpiCell;
  responses: number;
  isBaseline: boolean;
}
interface CompareResponse {
  days: number;
  baselineId: string | null;
  rows: CompareRow[];
}

function sigClass(s: CompareKpiCell["significance"]): string {
  switch (s) {
    case "better": return "bg-emerald-50 text-emerald-800 border-l-2 border-emerald-500";
    case "worse": return "bg-rose-50 text-rose-800 border-l-2 border-rose-500";
    case "directional_up": return "bg-emerald-50/50 text-emerald-700";
    case "directional_down": return "bg-rose-50/50 text-rose-700";
    case "baseline": return "bg-slate-100 text-slate-700";
    case "na": return "text-slate-400";
    default: return "";
  }
}
function sigBadge(s: CompareKpiCell["significance"]): string {
  switch (s) {
    case "better": return "▲ signifikant bedre";
    case "worse": return t("tilfredshetsRapport:signifikantDaarligere");
    case "directional_up": return "▲ retning";
    case "directional_down": return "▼ retning";
    case "baseline": return "baseline";
    case "ns": return "ingen sig. forskjell";
    case "na": return "—";
    default: return "";
  }
}
function fmtDeltaPct(d: number | null | undefined): string {
  if (d === null || d === undefined || !Number.isFinite(d)) return "";
  const sign = d > 0 ? "+" : "";
  return `${sign}${(d * 100).toFixed(1)} pp`;
}
function fmtDeltaNum(d: number | null | undefined): string {
  if (d === null || d === undefined || !Number.isFinite(d)) return "";
  const sign = d > 0 ? "+" : "";
  return `${sign}${d.toFixed(1)}`;
}

function SammenlignPanel({
  surveys, selectedIds, setSelectedIds, days,
}: {
  surveys: SurveyOption[];
  selectedIds: string[];
  setSelectedIds: (ids: string[]) => void;
  days: number;
}): JSX.Element {
  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((x) => x !== id));
    } else if (selectedIds.length < 4) {
      setSelectedIds([...selectedIds, id]);
    }
  };
  const moveBaselineTo = (id: string) => {
    if (!selectedIds.includes(id)) return;
    setSelectedIds([id, ...selectedIds.filter((x) => x !== id)]);
  };

  const enabled = selectedIds.length >= 2;
  const compareQ = useQuery({
    enabled,
    queryKey: ["/api/admin/surveys-compare", selectedIds.join(","), days],
    queryFn: () => fetchJson<CompareResponse>(
      `/api/admin/surveys-compare?ids=${selectedIds.join(",")}&days=${days}`,
    ),
  });

  const exportUrl = (fmt: "csv" | "xlsx") =>
    enabled ? `/api/admin/surveys-compare-export.${fmt}?ids=${selectedIds.join(",")}&days=${days}` : "#";

  const titleById = new Map(surveys.map((s) => [s.id, s.title]));

  return (
    <Card
      title={t("tilfredshetsRapport:sammenligningAvUndersoekelser")}
      subtitle={t("tilfredshetsRapport:velg24UndersoekelserDen")}
    >
      <div className="space-y-3" data-testid="compare-panel">
        <div>
          <div className="text-[11px] uppercase text-slate-400 mb-1">{t("tilfredshetsRapport:velgUndersoekelser", { count: selectedIds.length })}</div>
          <div className="flex flex-wrap gap-1.5" data-testid="compare-survey-checkboxes">
            {surveys.map((s) => {
              const isSel = selectedIds.includes(s.id);
              const isBase = isSel && selectedIds[0] === s.id;
              const idx = isSel ? selectedIds.indexOf(s.id) + 1 : null;
              const limited = !isSel && selectedIds.length >= 4;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggle(s.id)}
                  disabled={limited}
                  className={`text-[11px] px-2 py-1 rounded border ${
                    isBase ? "bg-slate-800 text-white border-slate-800" :
                    isSel ? "bg-slate-100 text-slate-800 border-slate-400" :
                    limited ? "bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed" :
                    "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                  title={s.slug}
                  data-testid={`compare-toggle-${s.id}`}
                >
                  {idx ? `${idx}. ` : ""}{s.title}{isBase ? " (baseline)" : ""}
                </button>
              );
            })}
          </div>
          {selectedIds.length >= 2 && (
            <div className="text-[11px] text-slate-500 mt-1.5">
              {t("tilfredshetsRapport:klikkForAaFjerne")}{" "}
              {selectedIds.map((id) => (
                <button
                  key={id}
                  onClick={() => moveBaselineTo(id)}
                  className={`mx-1 underline ${selectedIds[0] === id ? "text-slate-400" : "text-slate-700 hover:text-slate-900"}`}
                  disabled={selectedIds[0] === id}
                  data-testid={`set-baseline-${id}`}
                >
                  {titleById.get(id) ?? id.slice(0, 6)}
                </button>
              ))}
            </div>
          )}
        </div>

        {!enabled ? (
          <div className="text-[12px] text-slate-500" data-testid="compare-empty">{t("tilfredshetsRapport:velgMinst2UndersoekelserFor")}</div>
        ) : compareQ.isLoading ? (
          <div className="text-[12px] text-slate-500">Henter sammenligning …</div>
        ) : !compareQ.data ? (
          <div className="text-[12px] text-rose-700">{String((compareQ.error as Error)?.message ?? t("tilfredshetsRapport:klarteIkkeAaHenteSammenligning"))}</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] border-collapse" data-testid="compare-table">
                <thead>
                  <tr className="text-left text-slate-500 border-b">
                    <th className="py-1.5 pr-3 font-medium">KPI</th>
                    {compareQ.data.rows.map((r) => (
                      <th key={r.surveyId} className="py-1.5 px-3 font-medium" data-testid={`compare-col-${r.surveyId}`}>
                        <div className="text-slate-800">{r.title}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{r.slug}{r.isBaseline ? " · baseline" : ""}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <CompareRowRender label={t("tilfredshetsRapport:invitasjonerSendt")} rows={compareQ.data.rows} pick={(r) => r.invitationsSent} kind="num" rowKey="invSent" />
                  <CompareRowRender label={t("tilfredshetsRapport:aapneRate")} rows={compareQ.data.rows} pick={(r) => r.openRate} kind="pct" rowKey="openRate" />
                  <CompareRowRender label="Svar-rate" rows={compareQ.data.rows} pick={(r) => r.completionRate} kind="pct" rowKey="completionRate" />
                  <CompareRowRender label="NPS" rows={compareQ.data.rows} pick={(r) => r.npsScore} kind="raw" rowKey="nps" />
                  <CompareRowRender label="Andel positive (sentiment)" rows={compareQ.data.rows} pick={(r) => r.positiveShare} kind="pct" rowKey="positive" />
                  <CompareRowRender label="Andel negative (sentiment)" rows={compareQ.data.rows} pick={(r) => r.negativeShare} kind="pct" rowKey="negative" />
                  <tr className="border-t text-slate-500">
                    <td className="py-1.5 pr-3">Antall svar i perioden</td>
                    {compareQ.data.rows.map((r) => (
                      <td key={r.surveyId} className="py-1.5 px-3 tabular-nums" data-testid={`compare-cell-responses-${r.surveyId}`}>{r.responses}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-2 text-[12px] items-center pt-2 border-t" data-testid="compare-export-buttons">
              <span className="text-slate-500">Eksport:</span>
              <a href={exportUrl("csv")} className="px-2 py-1 border rounded hover:bg-slate-50" data-testid="btn-compare-export-csv">CSV</a>
              <a href={exportUrl("xlsx")} className="px-2 py-1 border rounded hover:bg-slate-50" data-testid="btn-compare-export-xlsx">Excel</a>
              <span className="text-[11px] text-slate-400 ml-auto">
                Forklaring: <span className="px-1.5 rounded bg-emerald-50 text-emerald-800 mx-1">▲ bedre</span>
                <span className="px-1.5 rounded bg-rose-50 text-rose-800 mx-1">{t("tilfredshetsRapport:daarligere")}</span> = signifikant (p&lt;0.05) vs. baseline
              </span>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function CompareRowRender({
  label, rows, pick, kind, rowKey,
}: {
  label: string;
  rows: CompareRow[];
  pick: (r: CompareRow) => CompareKpiCell;
  kind: "pct" | "num" | "raw";
  rowKey: string;
}): JSX.Element {
  return (
    <tr className="border-t align-top" data-testid={`compare-row-${rowKey}`}>
      <td className="py-1.5 pr-3 text-slate-700">{label}</td>
      {rows.map((r) => {
        const cell = pick(r);
        const cls = sigClass(cell.significance);
        const delta = kind === "pct" ? fmtDeltaPct(cell.delta) : kind === "raw" ? fmtDeltaNum(cell.delta) : "";
        return (
          <td
            key={r.surveyId}
            className={`py-1.5 px-3 ${cls}`}
            data-testid={`compare-cell-${rowKey}-${r.surveyId}`}
            data-significance={cell.significance}
          >
            <div className="tabular-nums font-medium">{cell.display}</div>
            <div className="text-[10px] opacity-80">
              {r.isBaseline ? "baseline" : sigBadge(cell.significance)}
              {delta && !r.isBaseline ? ` · ${delta}` : ""}
              {cell.pValue !== undefined && cell.pValue !== null && !r.isBaseline ? ` · p=${cell.pValue.toFixed(3)}` : ""}
            </div>
          </td>
        );
      })}
    </tr>
  );
}
