import { useMemo } from "react";
import { useLocation } from "wouter";
import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, ACCENTS, innholdNav, useNerveNavSelect } from "./_shell";
import {
  useContentStats,
  useArticles,
  useContentVolume,
  useContentTypes,
  useContentPublishedThisWeek,
  useContentTopPerformers,
  formatRelative,
  type ArticleSummary,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

const mndShort = ["Jan","Feb","Mar","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Des"];
const dayLabels: Record<string, string> = { mon: "Man", tue: "Tir", wed: "Ons", thu: "Tor", fri: "Fre", sat: "Lør", sun: "Søn" };
const donutPalette = [
  "bg-violet-500",
  "bg-violet-400",
  "bg-blue-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-slate-400",
];

function reviewStatus(a: ArticleSummary): { tone: "ok" | "warn" | "crit" | "info" | "neutral"; label: string } {
  switch (a.status) {
    case "draft": return { tone: "neutral", label: "Utkast" };
    case "in_review":
    case "review": return { tone: "warn", label: "Til review" };
    case "scheduled": return { tone: "info", label: "Planlagt" };
    case "published": return { tone: "ok", label: "Publisert" };
    case "failed": return { tone: "crit", label: "Feilet" };
    default: return { tone: "neutral", label: a.status };
  }
}

function formatNumber(n: number): string {
  if (n >= 1000) {
    return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k";
  }
  return String(n);
}

export default function InnholdsStudio() {
  const onNavSelect = useNerveNavSelect();
  const [, navigate] = useLocation();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");

  const statsQ = useContentStats();
  const reviewQ = useArticles({ status: "draft", limit: 6 });
  const volumeQ = useContentVolume(12);
  const typesQ = useContentTypes();
  const publishedWeekQ = useContentPublishedThisWeek();
  const topPerformersQ = useContentTopPerformers(5);

  const stats = statsQ.data;
  const reviewArticles = useMemo(() => reviewQ.data ?? [], [reviewQ.data]);

  const volumeChart = useMemo(() => {
    const rows = volumeQ.data ?? [];
    const generatedTotal = rows.reduce((acc, r) => acc + r.generated, 0);
    const publishedTotal = rows.reduce((acc, r) => acc + r.published, 0);
    return {
      generated: rows.map((r) => r.generated),
      published: rows.map((r) => r.published),
      labels: rows.map((r) => {
        const monthIdx = parseInt(r.month.slice(5, 7), 10) - 1;
        return mndShort[monthIdx] ?? r.month.slice(5, 7);
      }),
      generatedTotal,
      publishedTotal,
      total: generatedTotal + publishedTotal,
    };
  }, [volumeQ.data]);

  const typesData = useMemo(() => {
    const rows = typesQ.data ?? [];
    const total = rows.reduce((acc, r) => acc + r.count, 0);
    const top = rows.slice(0, 6);
    const restCount = rows.slice(6).reduce((acc, r) => acc + r.count, 0);
    const display = restCount > 0
      ? [...top, { type: "_other", label: "Andre", count: restCount }]
      : top;
    const topShare = total > 0 && rows.length > 0 ? Math.round((rows[0].count / total) * 100) : 0;
    return { rows: display, total, topShare, topLabel: rows[0]?.label ?? "" };
  }, [typesQ.data]);

  const publishedWeekData = useMemo(() => {
    const rows = publishedWeekQ.data ?? [];
    return {
      counts: rows.map((r) => r.count),
      labels: rows.map((r) => dayLabels[r.day] ?? r.day),
      total: rows.reduce((acc, r) => acc + r.count, 0),
      highlight: rows.reduce((bestIdx, r, i, arr) => (r.count > (arr[bestIdx]?.count ?? -1) ? i : bestIdx), 0),
    };
  }, [publishedWeekQ.data]);

  const aiInsights = (statsQ.isSuccess && reviewQ.isSuccess) ? (() => {
    const items: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string; onClick?: () => void; testId?: string }[] = [];
    if (stats && stats.needsReview > 0) {
      items.push({
        tone: stats.needsReview > 10 ? "kritisk" : "advarsel",
        label: "REVIEW-KØ",
        text: `${stats.needsReview} elementer venter på review`,
        sub: "Tildel for å holde flyten — hold deg under SLA-frist på 24 timer.",
        onClick: goto("review"),
        testId: "ai-insight-review",
      });
    }
    if (stats && stats.lastPublished) {
      items.push({
        tone: "mulighet",
        label: "SIST PUBLISERT",
        text: stats.lastPublished.title,
        sub: stats.lastPublished.publishedAt
          ? `Publisert ${formatRelative(stats.lastPublished.publishedAt)} på /${stats.lastPublished.slug}.`
          : `Publisert på /${stats.lastPublished.slug}.`,
        onClick: goto("art"),
        testId: "ai-insight-sist",
      });
    }
    if (stats && stats.queued > 0) {
      items.push({
        tone: "mulighet",
        label: "AI-KØ",
        text: `${stats.queued} elementer i AI-genereringskø`,
        sub: "Pipelines kjører — sjekk Innholds-automatikk for status.",
        onClick: goto("auto"),
        testId: "ai-insight-ai-ko",
      });
    }
    return items;
  })() : [];

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innholds-studio", "Hovedoversikt"]}
      pageTitle="Innholds-studio"
      pageSubtitle="AI-generering, redaksjonell flyt og publisering — sanntid"
      nav={innholdNav("studio")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-prompts">◎ Prompt-bibliotek</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new">+ Generer innhold</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-studio-heading">Innholds-flyten</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-studio-sub">
          {statsQ.isSuccess && stats
            ? `${stats.totalArticles} artikler totalt — ${stats.published} publisert, ${stats.drafts} utkast, ${stats.needsReview} til review, ${stats.queued} i AI-kø.`
            : "Henter innholds-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ARTIKLER TOTALT" value={statsQ.isSuccess && stats ? String(stats.totalArticles) : "—"} sub="hele katalog" icon="◎"
          onClick={goto("art")} testId="kpi-totalt" />
        <KpiCard accent={accent} label="PUBLISERT" value={statsQ.isSuccess && stats ? String(stats.published) : "—"} sub="live på sider" icon="✓"
          onClick={goto("kalender")} testId="kpi-publisert" />
        <KpiCard accent={accent} label="VENTER REVIEW" value={statsQ.isSuccess && stats ? String(stats.needsReview) : "—"} sub="tildel for å holde flyten" deltaTone={stats && stats.needsReview > 0 ? "down" : "neutral"} icon="!"
          onClick={goto("review")} testId="kpi-review" />
        <KpiCard accent={accent} label="I AI-KØ" value={statsQ.isSuccess && stats ? String(stats.queued) : "—"} sub="genereres nå" icon="↻"
          onClick={goto("auto")} testId="kpi-ai-ko" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <Card title="Innholds-pipeline" subtitle="Status nå — fra databasen">
        {statsQ.isLoading && <StateNote testId="state-pipeline-loading">Henter pipeline-tall…</StateNote>}
        {statsQ.isError && <StateNote testId="state-pipeline-error">Kunne ikke hente innholds-statistikk: {String((statsQ.error as Error).message)}</StateNote>}
        {statsQ.isSuccess && stats && (
          <div className="grid grid-cols-5 gap-2">
            {[
              { stage: "I AI-kø", n: stats.queued, c: "bg-slate-200", txt: "text-slate-700" },
              { stage: "Utkast", n: stats.drafts, c: accent.soft, txt: accent.text },
              { stage: "Til review", n: stats.needsReview, c: "bg-amber-50", txt: "text-amber-700" },
              { stage: "Klar publisering", n: Math.max(0, stats.totalArticles - stats.published - stats.drafts - stats.needsReview - stats.queued), c: "bg-blue-50", txt: "text-blue-700" },
              { stage: "Publisert", n: stats.published, c: "bg-emerald-50", txt: "text-emerald-700" },
            ].map((s, i, a) => (
              <div key={i} className={`relative p-4 rounded-md ${s.c}`}>
                <div className={`text-[10px] tracking-wider uppercase ${s.txt} font-semibold`}>{s.stage}</div>
                <div className={`text-3xl font-bold ${s.txt} mt-1`}>{s.n}</div>
                {i < a.length - 1 && (
                  <div className="absolute -right-3 top-1/2 -translate-y-1/2 text-slate-400 z-10">→</div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card
          title="Generering-volum"
          subtitle={volumeQ.isSuccess ? `Siste 12 mnd — ${volumeChart.generatedTotal} generert, ${volumeChart.publishedTotal} publisert` : "Siste 12 mnd"}
          className="col-span-2"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Generert</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-300" />Publisert</span>
            </div>
          }
        >
          {volumeQ.isLoading && <StateNote testId="state-volume-loading">Henter volum-data…</StateNote>}
          {volumeQ.isError && <StateNote testId="state-volume-error">Kunne ikke hente volum-data: {String((volumeQ.error as Error).message)}</StateNote>}
          {volumeQ.isSuccess && volumeChart.total === 0 && (
            <StateNote testId="state-volume-empty">Ingen data ennå — publiser første artikkel</StateNote>
          )}
          {volumeQ.isSuccess && volumeChart.total > 0 && (
            <div data-testid="chart-volume">
              <LineChart
                series={volumeChart.generated}
                previousSeries={volumeChart.published}
                color={accent.hex}
                previousColor="#CBD5E1"
                labels={volumeChart.labels}
              />
            </div>
          )}
        </Card>
        <Card title="Innholds-typer" subtitle={typesQ.isSuccess ? `${typesData.total} artikler i ${(typesQ.data ?? []).length} kategorier` : "Henter…"}>
          {typesQ.isLoading && <StateNote testId="state-types-loading">Henter type-fordeling…</StateNote>}
          {typesQ.isError && <StateNote testId="state-types-error">Kunne ikke hente type-fordeling: {String((typesQ.error as Error).message)}</StateNote>}
          {typesQ.isSuccess && typesData.total === 0 && (
            <StateNote testId="state-types-empty">Ingen data ennå — publiser første artikkel</StateNote>
          )}
          {typesQ.isSuccess && typesData.total > 0 && (
            <>
              <div className="flex justify-center" data-testid="chart-types">
                <Donut value={typesData.topShare} label={`${typesData.topShare}%`} sub={typesData.topLabel.toUpperCase()} color={accent.hex} />
              </div>
              <ul className="text-[12px] mt-3 space-y-1.5">
                {typesData.rows.map((s, i) => (
                  <li key={s.type} className="flex items-center justify-between" data-testid={`type-row-${s.type}`}>
                    <span className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${donutPalette[i % donutPalette.length]}`} />
                      {s.label}
                    </span>
                    <span className="text-slate-500 tabular-nums">{s.count}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <Card title="Til review" subtitle={reviewQ.isSuccess ? `${reviewArticles.length} utkast (status: draft)` : "Henter…"}
        action={<button className={`text-[11px] ${accent.text}`}>Tildel alle →</button>}
      >
        {reviewQ.isLoading && <StateNote testId="state-review-loading">Henter utkast…</StateNote>}
        {reviewQ.isError && <StateNote testId="state-review-error">Kunne ikke hente utkast: {String((reviewQ.error as Error).message)}</StateNote>}
        {reviewQ.isSuccess && reviewArticles.length === 0 && (
          <StateNote testId="state-review-empty">Ingen artikler i utkast-status — alt er publisert eller i andre statuser.</StateNote>
        )}
        {reviewQ.isSuccess && reviewArticles.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tittel</th>
                <th className="text-left">Status</th>
                <th className="text-right">AI-kvalitet</th>
                <th className="text-right">SEO-score</th>
                <th className="text-right">Sist endret</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {reviewArticles.map((r) => {
                const status = reviewStatus(r);
                const ai = r.aiQualityScore;
                const seo = r.seoScore;
                return (
                  <tr
                    key={r.id}
                    className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60"
                    onClick={goto("review")}
                    data-testid={`row-review-${r.id}`}
                  >
                    <td className="py-2.5 font-medium text-slate-800 max-w-md truncate">{r.title}</td>
                    <td><StatusPill tone={status.tone}>{status.label}</StatusPill></td>
                    <td className="text-right">
                      {ai === null || ai === undefined
                        ? <span className="text-slate-400 text-[11px]">—</span>
                        : <span className={`tabular-nums font-semibold ${ai >= 90 ? "text-emerald-600" : ai >= 80 ? "text-amber-600" : "text-rose-600"}`}>{ai}%</span>
                      }
                    </td>
                    <td className="text-right tabular-nums text-slate-600">
                      {seo === null || seo === undefined ? "—" : `${seo}/100`}
                    </td>
                    <td className="text-right text-[11px] text-slate-500">{formatRelative(r.updatedAt)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); }}
                        className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`}
                        data-testid={`btn-tildel-${r.id}`}
                      >Tildel</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Publisert denne uka" subtitle="Ekte data — siste 7 dager" className="col-span-1">
          {publishedWeekQ.isLoading && <StateNote testId="state-week-loading">Henter ukens publiseringer…</StateNote>}
          {publishedWeekQ.isError && <StateNote testId="state-week-error">Kunne ikke hente ukens publiseringer: {String((publishedWeekQ.error as Error).message)}</StateNote>}
          {publishedWeekQ.isSuccess && publishedWeekData.total === 0 && (
            <StateNote testId="state-week-empty">Ingen data ennå — publiser første artikkel</StateNote>
          )}
          {publishedWeekQ.isSuccess && publishedWeekData.total > 0 && (
            <>
              <div data-testid="chart-published-week">
                <Bars data={publishedWeekData.counts} color={accent.hex} labels={publishedWeekData.labels} height={140} highlight={publishedWeekData.highlight} />
              </div>
              <div className="text-[11px] text-slate-500 text-center mt-2">
                Total: <span className="font-semibold text-slate-800">{publishedWeekData.total} artikler</span>
              </div>
            </>
          )}
        </Card>
        <Card title="Topp-presterende innhold" subtitle="Siste 7 dager — etter visninger" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text}`} onClick={goto("art")}>Full rapport →</button>}
        >
          {topPerformersQ.isLoading && <StateNote testId="state-top-loading">Henter topp-presterende…</StateNote>}
          {topPerformersQ.isError && <StateNote testId="state-top-error">Kunne ikke hente topp-presterende: {String((topPerformersQ.error as Error).message)}</StateNote>}
          {topPerformersQ.isSuccess && (topPerformersQ.data ?? []).length === 0 && (
            <StateNote testId="state-top-empty">Ingen data ennå — publiser første artikkel</StateNote>
          )}
          {topPerformersQ.isSuccess && (topPerformersQ.data ?? []).length > 0 && (
            <ul className="space-y-2.5">
              {(topPerformersQ.data ?? []).map((r, i) => (
                <li
                  key={r.articleId}
                  className="flex items-center gap-3 py-1 cursor-pointer hover:bg-slate-50 rounded px-1 -mx-1"
                  onClick={() => navigate(`/admin/artikkel/${r.articleId}`)}
                  data-testid={`row-top-performer-${r.articleId}`}
                >
                  <div className={`w-7 h-7 rounded ${accent.soft} ${accent.text} grid place-items-center text-[10px] font-bold shrink-0`}>{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{r.title}</div>
                    <div className="text-[10px] text-slate-500">/blogg/{r.slug}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] tabular-nums font-semibold" data-testid={`text-views-${r.articleId}`}>{formatNumber(r.views7d)}</div>
                    <div className={`text-[10px] ${accent.text}`} data-testid={`text-ctr-${r.articleId}`}>
                      {r.conversions7d > 0 ? `${r.conversions7d} konv. — ${r.ctr7d}%` : "0 konv."}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
