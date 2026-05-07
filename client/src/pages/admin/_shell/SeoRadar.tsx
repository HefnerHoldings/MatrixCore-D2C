import { useMemo } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Donut, StatusPill, ACCENTS, innholdNav, useNerveNavSelect } from "./_shell";
import { useAdminNavSelect } from "../navBridge";
import { useTrackedKeywords, useAiVisibility, useGscTopPages, formatRelative } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function trendTone(delta: number | null | undefined): "up" | "down" | "neutral" {
  if (delta === null || delta === undefined) return "neutral";
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "neutral";
}

export default function SeoRadar() {
  const onNavSelect = useNerveNavSelect();
  const navAdmin = useAdminNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const kwQ = useTrackedKeywords();
  const aiQ = useAiVisibility();
  const gscPagesQ = useGscTopPages(7);

  const allKw = useMemo(() => kwQ.data ?? [], [kwQ.data]);

  const kwStats = useMemo(() => {
    if (allKw.length === 0) return { total: 0, top3: 0, top10: 0, beyond: 0, avgPos: null as number | null };
    let top3 = 0, top10 = 0, beyond = 0, posSum = 0, posCount = 0;
    for (const k of allKw) {
      if (k.position !== null && k.position !== undefined) {
        posSum += k.position;
        posCount += 1;
        if (k.position <= 3) top3 += 1;
        else if (k.position <= 10) top10 += 1;
        else beyond += 1;
      } else {
        beyond += 1;
      }
    }
    return {
      total: allKw.length,
      top3,
      top10,
      beyond,
      avgPos: posCount > 0 ? Math.round((posSum / posCount) * 10) / 10 : null,
    };
  }, [allKw]);

  const sortedKw = useMemo(() => {
    return [...allKw].sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0)).slice(0, 12);
  }, [allKw]);

  const ai = aiQ.data;
  const scoreHistory = useMemo(() => {
    if (!ai?.history) return [];
    return ai.history.filter((h) => h.score !== null).map((h) => h.score as number);
  }, [ai]);
  const scoreLabels = useMemo(() => {
    if (!ai?.history) return [];
    return ai.history.map((h) => (h.weekNumber !== null ? `U${h.weekNumber}` : ""));
  }, [ai]);

  const topComp = ai?.topCompetitors ?? [];

  const aiInsights = (kwQ.isSuccess && aiQ.isSuccess) ? (() => {
    const items: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string; onClick?: () => void; testId?: string }[] = [];
    if (ai?.currentScore !== null && ai?.currentScore !== undefined) {
      items.push({
        tone: ai.scoreTrend >= 0 ? "mulighet" : "advarsel",
        label: "AI-SYNLIGHET",
        text: `Score ${ai.currentScore}/100 — ${ai.scoreTrend >= 0 ? "+" : ""}${ai.scoreTrend} vs forrige uke`,
        sub: t("seoRadar:aiKeywordscitedAvAiKeywordschecked", { aicitationRate: ai.citationRate }),
        onClick: goto("rapport"),
        testId: "ai-seo-0",
      });
    }
    if (kwStats.top3 > 0) {
      items.push({
        tone: "mulighet",
        label: "POS 1–3",
        text: t("seoRadar:kwStatstop3SoekeordLiggerPaaTopp", { kwStatstop3: kwStats.top3 }),
        sub: t("seoRadar:snittPosisjonPaaSporedeSoekeord", { kwStatsavgPos: kwStats.avgPos ?? "—" }),
        onClick: goto("art"),
        testId: "ai-seo-1",
      });
    }
    if (topComp.length > 0) {
      const top = topComp[0];
      items.push({
        tone: "advarsel",
        label: "KONKURRENT",
        text: `${top.name} har ${top.aiMentions} AI-omtaler siste 30 d`,
        sub: top.trend !== null ? `Endring vs forrige periode: ${top.trend > 0 ? "+" : ""}${top.trend} omtaler.` : undefined,
        onClick: goto("art"),
        testId: "ai-seo-2",
      });
    }
    return items;
  })() : [];

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "SEO-radar"]}
      pageTitle="SEO-radar"
      pageSubtitle={t("seoRadar:sporedeSoekeordOgAiSynlighet")}
      nav={innholdNav("radar")}
      accent={accent}
      headerActions={
        <>
          <button
            onClick={() => navAdmin("trafikk-konvertering", "marked")}
            className="text-sm border border-violet-200 text-violet-700 rounded-md px-3 py-1.5 hover:bg-violet-50"
            data-testid="link-til-trafikk-konvertering"
          >
            ◉ Hvilke keywords konverterer? →
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-seo">{t("seoRadar:eksporterRapport")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-keyword-research">{t("seoRadar:soekeordsAnalyse")}</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-seo-heading">SEO-radar</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-seo-sub">
          {kwQ.isSuccess && aiQ.isSuccess
            ? t("seoRadar:kwStatsTotalSporedeSoekeordKwstats", { ailastCheckedAtsists: ai?.lastCheckedAt ? ` · sist sjekket ${formatRelative(ai.lastCheckedAt) }) : ""}.`
            : "Henter SEO-data…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("seoRadar:sPORTESoekeord")} value={kwQ.isSuccess ? String(kwStats.total) : "—"} sub={t("seoRadar:aktiveIOvervaaking")} icon="◎" />
        <KpiCard accent={accent} label="GJ.SNITT POSISJON" value={kwQ.isSuccess && kwStats.avgPos !== null ? String(kwStats.avgPos) : "—"} sub={t("seoRadar:alleSporedeSoekeord")} icon="↗" />
        <KpiCard accent={accent} label="POS 1–3" value={kwQ.isSuccess ? String(kwStats.top3) : "—"} sub={t("seoRadar:kjerneSoekeord")} icon="★" />
        <KpiCard accent={accent} label="AI-SYNLIGHET" value={aiQ.isSuccess && ai?.currentScore !== null && ai?.currentScore !== undefined ? `${ai.currentScore}/100` : "—"} sub={aiQ.isSuccess && ai ? `Siterings-rate ${ai.citationRate} %` : undefined} icon="◇" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <Card title="AI-synlighets-score" subtitle="Ukentlig snapshot — siste 90 dager" className="col-span-8"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Score</span></div>}
        >
          {aiQ.isLoading && <StateNote testId="state-ai-loading">Henter AI-synlighets-historikk…</StateNote>}
          {aiQ.isError && <StateNote testId="state-ai-error">Kunne ikke hente AI-synlighet: {String((aiQ.error as Error).message)}</StateNote>}
          {aiQ.isSuccess && scoreHistory.length === 0 && (
            <StateNote testId="state-ai-empty">{t("seoRadar:ingenAiSynlighetsSnapshotsRegistrert")}</StateNote>
          )}
          {aiQ.isSuccess && scoreHistory.length > 0 && (
            <LineChart series={scoreHistory} color={accent.hex} labels={scoreLabels} />
          )}
        </Card>

        <Card title="Posisjons-fordeling" subtitle={t("seoRadar:sporedeSoekeord")} className="col-span-4">
          {kwQ.isSuccess && kwStats.total > 0 ? (
            <>
              <div className="flex justify-center">
                <Donut value={Math.round((kwStats.top3 / kwStats.total) * 100)} label={String(kwStats.top3)} sub="POS 1–3" color={accent.hex} />
              </div>
              <ul className="text-[12px] mt-3 space-y-1.5">
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Pos 1–3</span>
                  <span className="text-slate-500 tabular-nums">{kwStats.top3}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-violet-400" />Pos 4–10</span>
                  <span className="text-slate-500 tabular-nums">{kwStats.top10}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-slate-300" />Pos 11+ / ikke rangert</span>
                  <span className="text-slate-500 tabular-nums">{kwStats.beyond}</span>
                </li>
              </ul>
            </>
          ) : (
            <StateNote testId="state-fordeling-empty">{kwQ.isSuccess ? t("seoRadar:ingenSporedeSoekeordEnnaa") : "Henter fordeling…"}</StateNote>
          )}
        </Card>

        <Card title={t("seoRadar:toppSoekeord")} subtitle="Sortert etter visninger" className="col-span-7"
          action={kwQ.isSuccess ? <button className={`text-[11px] ${accent.text}`} data-testid="btn-all-keywords">Se alle {kwStats.total} →</button> : null}
        >
          {kwQ.isLoading && <StateNote testId="state-kw-loading">{t("seoRadar:henterSoekeord")}</StateNote>}
          {kwQ.isError && <StateNote testId="state-kw-error">{t("seoRadar:klarteIkkeHenteSoekeord")}: {String((kwQ.error as Error).message)}</StateNote>}
          {kwQ.isSuccess && sortedKw.length === 0 && (
            <StateNote testId="state-kw-empty">{t("seoRadar:ingenSporedeSoekeordIDatabasen")}</StateNote>
          )}
          {kwQ.isSuccess && sortedKw.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("seoRadar:soekeord")}</th>
                  <th className="text-right">Posisjon</th>
                  <th className="text-right">Visninger</th>
                  <th className="text-right">Klikk</th>
                  <th className="text-left pl-3">Artikkel</th>
                </tr>
              </thead>
              <tbody>
                {sortedKw.map((r) => {
                  const delta = r.position !== null && r.previousPosition !== null && r.position !== undefined && r.previousPosition !== undefined
                    ? r.previousPosition - r.position
                    : null;
                  const tone = trendTone(delta);
                  return (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-keyword-${r.id}`}>
                      <td className="py-2.5 font-medium text-slate-800">{r.keyword}</td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <span className="tabular-nums font-semibold text-slate-800">{r.position ?? "—"}</span>
                          {delta !== null && delta !== 0 && (
                            <span className={`text-[10px] ${tone === "up" ? "text-emerald-600" : "text-rose-600"}`}>
                              {tone === "up" ? "↗" : "↘"} {tone === "up" ? "+" : ""}{delta}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{(r.impressions ?? 0).toLocaleString("nb-NO")}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{(r.clicks ?? 0).toLocaleString("nb-NO")}</td>
                      <td className="text-[11px] text-slate-500 pl-3 truncate max-w-[180px]">{r.articleTitle ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="AI-synlighets-detaljer" subtitle="Per modell + SERP-snitt" className="col-span-5">
          {aiQ.isLoading && <StateNote testId="state-aidetail-loading">Henter…</StateNote>}
          {aiQ.isError && <StateNote testId="state-aidetail-error">Kunne ikke hente AI-data.</StateNote>}
          {aiQ.isSuccess && ai && (
            <ul className="text-[12px] space-y-2">
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">{t("seoRadar:soekeordSjekket")}</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.keywordsChecked}</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">{t("seoRadar:soekeordSitert")}</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.keywordsCited}</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Siterings-rate</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.citationRate} %</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Snitt-share-of-voice</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.avgShareOfVoice} %</span>
              </li>
              <li className="flex justify-between border-b border-slate-50 pb-2">
                <span className="text-slate-600">Snitt SERP-posisjon</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.serpAvgPosition ?? "—"}</span>
              </li>
              <li className="flex justify-between">
                <span className="text-slate-600">Synlighets-gap</span>
                <span className="tabular-nums font-semibold text-slate-800">{ai.visibilityGap ?? "—"}</span>
              </li>
            </ul>
          )}
        </Card>

        <Card
          title={t("seoRadar:konkurrentOvervaaking")}
          subtitle="Topp-konkurrenter sitert i AI-svar"
          className="col-span-12"
        >
          {aiQ.isLoading && <StateNote testId="state-comp-loading">Henter konkurrent-data…</StateNote>}
          {aiQ.isError && <StateNote testId="state-comp-error">Kunne ikke hente konkurrent-data.</StateNote>}
          {aiQ.isSuccess && topComp.length === 0 && (
            <StateNote testId="state-comp-empty">Ingen konkurrenter registrert i siste sjekk.</StateNote>
          )}
          {aiQ.isSuccess && topComp.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Konkurrent</th>
                  <th className="text-right">AI-omtaler</th>
                  <th className="text-right">Snitt AI-pos</th>
                  <th className="text-right">Snitt SERP-pos</th>
                  <th className="text-right">{t("seoRadar:soekeordSporet")}</th>
                  <th className="text-center">Trend</th>
                </tr>
              </thead>
              <tbody>
                {topComp.map((c, i) => {
                  const tone: "ok" | "warn" | "crit" | "neutral" = c.trend === null ? "neutral" : c.trend > 0 ? "warn" : c.trend < 0 ? "ok" : "neutral";
                  const trendLabel = c.trend === null ? "—" : c.trend > 0 ? `↗ +${c.trend}` : c.trend < 0 ? `↘ ${c.trend}` : "→ stabil";
                  return (
                    <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-competitor-${i}`}>
                      <td className="py-2.5 font-medium text-slate-800">{c.name}</td>
                      <td className="text-right tabular-nums text-slate-800 font-semibold">{c.aiMentions}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.avgAiPosition ?? "—"}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.avgSerpPosition ?? "—"}</td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.keywordsTracked}</td>
                      <td className="text-center"><StatusPill tone={tone}>{trendLabel}</StatusPill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        {/* Task #448 — Topp-sider fra Google Search Console (gsc_metrics, siste 7 dager). */}
        <Card title="Topp-sider · Google Search Console" subtitle="Siste 7 dager · klikk · visninger · CTR · snittposisjon" className="col-span-12">
          {gscPagesQ.isLoading && <StateNote testId="state-gsc-loading">Henter…</StateNote>}
          {gscPagesQ.isError && <StateNote testId="state-gsc-error">Kunne ikke hente Search Console-data.</StateNote>}
          {gscPagesQ.isSuccess && (gscPagesQ.data?.rows.length ?? 0) === 0 && (
            <StateNote testId="state-gsc-empty">{t("seoRadar:ingenGscDataTilgjengeligEnnaa")}</StateNote>
          )}
          {gscPagesQ.isSuccess && (gscPagesQ.data?.rows.length ?? 0) > 0 && (
            <table className="w-full text-sm" data-testid="table-gsc-top-pages">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2">Side</th>
                  <th className="text-right">Klikk</th>
                  <th className="text-right">Visninger</th>
                  <th className="text-right">CTR %</th>
                  <th className="text-right">Posisjon</th>
                </tr>
              </thead>
              <tbody>
                {gscPagesQ.data!.rows.map((r, i) => (
                  <tr key={r.pageUrl} className="border-b border-slate-50 last:border-0" data-testid={`row-gsc-page-${i}`}>
                    <td className="py-2.5 truncate max-w-[420px] text-slate-800" title={r.pageUrl}>{r.pageUrl}</td>
                    <td className="text-right tabular-nums font-semibold text-slate-800">{r.clicks}</td>
                    <td className="text-right tabular-nums text-slate-600">{r.impressions}</td>
                    <td className="text-right tabular-nums text-slate-600">{r.ctr}</td>
                    <td className="text-right tabular-nums text-slate-600">{r.position}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={t("seoRadar:soekeordResultater")} subtitle="Per modell · siste sjekk" className="col-span-12">
          {aiQ.isLoading && <StateNote testId="state-kr-loading">Henter…</StateNote>}
          {aiQ.isError && <StateNote testId="state-kr-error">{t("seoRadar:kunneIkkeHenteSoekeordResultater")}</StateNote>}
          {aiQ.isSuccess && (ai?.keywordResults?.length ?? 0) === 0 && (
            <StateNote testId="state-kr-empty">{t("seoRadar:ingenSoekeordResultaterFraSiste")}</StateNote>
          )}
          {aiQ.isSuccess && ai && ai.keywordResults.length > 0 && (
            <ul className="space-y-2.5">
              {ai.keywordResults.slice(0, 12).map((g, i) => (
                <li key={i} className="flex items-center gap-3 py-2 border-b border-slate-50 last:border-0" data-testid={`row-kr-${i}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{g.keyword}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      Share-of-voice {g.shareOfVoice} %{g.sovDelta !== null ? ` · Δ ${g.sovDelta > 0 ? "+" : ""}${g.sovDelta}` : ""}
                      {g.serpPosition !== null ? ` · SERP pos ${g.serpPosition}` : ""}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums">{g.citedModels} modeller siterer</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
