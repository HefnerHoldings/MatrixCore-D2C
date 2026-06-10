import { useMemo } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS, innholdNav, useNerveNavSelect } from "./_shell";
import { useContentStats, useArticles, formatRelative, type ArticleSummary } from "../../../hooks/useAdminApi";

const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

const generertSer = [22, 28, 34, 31, 42, 48, 52, 61, 58, 72, 84, 96];
const publBars = [12, 18, 14, 22, 28, 24, 8];
const dager = ["Man","Tir","Ons","Tor","Fre","Lør","Søn"];
const mnd = ["Jan","Feb","Mar","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Des"];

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

export default function InnholdsStudio() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");

  const statsQ = useContentStats();
  const reviewQ = useArticles({ status: "draft", limit: 6 });
  const stats = statsQ.data;
  const reviewArticles = useMemo(() => reviewQ.data ?? [], [reviewQ.data]);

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
      brand="Ditt Produkt"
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
        <Card title="Generering-volum" subtitle="Siste 12 mnd — design-mockup" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Generert</span></div>}
        >
          <LineChart series={generertSer} color={accent.hex} labels={mnd} />
        </Card>
        <Card title="Innholds-typer" subtitle="Design-mockup">
          <div className="flex justify-center"><Donut value={62} label="62%" sub="ARTIKLER" color={accent.hex} /></div>
          <ul className="text-[12px] mt-3 space-y-1.5">
            {[
              { c: accent.bg, l: "Artikler", v: "584" },
              { c: "bg-violet-400", l: "Produkt-tekst", v: "262" },
              { c: "bg-blue-500", l: "E-post", v: "148" },
              { c: "bg-amber-500", l: "Sosial-post", v: "98" },
              { c: "bg-emerald-500", l: "Annonse", v: "42" },
            ].map((s, i) => (
              <li key={i} className="flex items-center justify-between">
                <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                <span className="text-slate-500 tabular-nums">{s.v}</span>
              </li>
            ))}
          </ul>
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
              {(reviewArticles ?? []).map((r) => {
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
        <Card title="Publisert denne uka" subtitle="Design-mockup — kanal-fordeling" className="col-span-1">
          <Bars data={publBars} color={accent.hex} labels={dager} height={140} highlight={4} />
          <div className="text-[11px] text-slate-500 text-center mt-2">Total: <span className="font-semibold text-slate-800">126 elementer</span></div>
        </Card>
        <Card title="Topp-presterende innhold" subtitle="Design-mockup — etter engasjement" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text}`}>Full rapport →</button>}
        >
          <ul className="space-y-2.5">
            {[
              { t: "Selvbruning for nybegynnere — komplett guide", k: "Artikkel", views: "12.4k", ctr: "4.8%", t2: [12,18,22,28,32,38,42] },
              { t: "Bronze Glow vs Silk Mist — hva passer deg?", k: "Artikkel", views: "8.7k", ctr: "3.9%", t2: [22,24,26,28,32,36,38] },
              { t: "After-sun bundle — produktside", k: "Produkt", views: "6.2k", ctr: "5.2%", t2: [8,12,16,22,28,32,36] },
              { t: "Mai-nyhetsbrev: Sommer-launch", k: "E-post", views: "5.8k", ctr: "12.1%", t2: [4,8,18,28,32,28,24] },
            ].map((r, i) => (
              <li key={i} className="flex items-center gap-3 py-1">
                <div className={`w-7 h-7 rounded ${accent.soft} ${accent.text} grid place-items-center text-[10px] font-bold shrink-0`}>{i + 1}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{r.t}</div>
                  <div className="text-[10px] text-slate-500">{r.k}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] tabular-nums font-semibold">{r.views}</div>
                  <div className={`text-[10px] ${accent.text}`}>CTR {r.ctr}</div>
                </div>
                <div><Sparkline data={r.t2} color={accent.hex} /></div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
