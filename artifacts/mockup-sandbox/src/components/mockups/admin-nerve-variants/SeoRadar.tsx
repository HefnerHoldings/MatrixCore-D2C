import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, LineChart, Donut, StatusPill, ACCENTS } from "./_shell";

const accent = ACCENTS.violet;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142 },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
    { id: "prod", label: "Produkt-tekster", icon: <span>▣</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
  ]},
  { label: "GENERERING", items: [
    { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
    { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
    { id: "auto", label: "Innholds-automatikk", icon: <span>↻</span>, badge: 8 },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span>, active: true },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
  ]},
];

const trafikk90d = [22, 24, 26, 28, 31, 33, 35, 36, 38, 40, 41, 42];
const trafikkLabels = ["U1","U3","U5","U7","U9","U11","U13","U15","U17","U19","U21","U23"];

type KwRow = {
  kw: string;
  pos: number;
  trend: "up" | "down";
  trendVal: string;
  vol: string;
  ctr: string;
  side: string;
};

const keywords: KwRow[] = [
  { kw: "selvbruning",                   pos: 2,  trend: "up",   trendVal: "+1", vol: "8 100",  ctr: "12,4 %", side: "/selvbruning" },
  { kw: "beste selvbruning 2026",        pos: 1,  trend: "up",   trendVal: "+2", vol: "3 600",  ctr: "18,2 %", side: "/blogg/beste-selvbruning" },
  { kw: "spray tan hjemme",              pos: 4,  trend: "down", trendVal: "-1", vol: "2 400",  ctr: "6,8 %",  side: "/blogg/spray-tan-hjemme" },
  { kw: "after sun balm",                pos: 3,  trend: "up",   trendVal: "+2", vol: "1 800",  ctr: "9,1 %",  side: "/produkt/after-sun-balm" },
  { kw: "spf50 mineral",                 pos: 6,  trend: "up",   trendVal: "+3", vol: "2 100",  ctr: "5,4 %",  side: "/produkt/spf50-mineral" },
  { kw: "tinted moisturizer",            pos: 8,  trend: "down", trendVal: "-2", vol: "1 600",  ctr: "3,2 %",  side: "/produkt/tinted-moisturizer" },
  { kw: "selvbruning nybegynner",        pos: 2,  trend: "up",   trendVal: "+1", vol: "1 240",  ctr: "14,8 %", side: "/blogg/nybegynner-guide" },
  { kw: "bronze glow drops",             pos: 1,  trend: "up",   trendVal: "+0", vol: "880",    ctr: "22,1 %", side: "/produkt/bronze-glow-drops" },
];

type CompetitorRow = {
  navn: string;
  marked: string;
  synlighet: string;
  posSnitt: string;
  delteKw: number;
  gap: string;
  gapTone: "ok" | "warn" | "crit" | "neutral";
  momentum: string;
  momentumTone: "ok" | "warn" | "crit" | "neutral";
};

const competitors: CompetitorRow[] = [
  { navn: "St. Tropez",        marked: "NO/SE/DK", synlighet: "18,4 %", posSnitt: "6,2",  delteKw: 142, gap: "+11 pos",  gapTone: "warn", momentum: "↗ stigende",  momentumTone: "warn" },
  { navn: "Bondi Sands",       marked: "NO/SE",    synlighet: "14,7 %", posSnitt: "7,8",  delteKw: 118, gap: "+6 pos",   gapTone: "warn", momentum: "→ stabil",    momentumTone: "neutral" },
  { navn: "Vita Liberata",     marked: "NO/DK",    synlighet: "9,2 %",  posSnitt: "9,4",  delteKw: 86,  gap: "+1 pos",   gapTone: "ok",   momentum: "↗ stigende",  momentumTone: "warn" },
  { navn: "Skin Republic Norge", marked: "NO",     synlighet: "6,8 %",  posSnitt: "11,2", delteKw: 64,  gap: "-2 pos",   gapTone: "ok",   momentum: "→ stabil",    momentumTone: "neutral" },
  { navn: "Tan-Luxe NO",       marked: "NO/SE",    synlighet: "5,4 %",  posSnitt: "12,6", delteKw: 52,  gap: "-3 pos",   gapTone: "ok",   momentum: "↘ fallende",  momentumTone: "ok" },
];

type SerpRow = { kw: string; royal: number; topp: string };

const serpDeling: SerpRow[] = [
  { kw: "selvbruning",            royal: 2, topp: "St. Tropez (1)" },
  { kw: "spray tan hjemme",       royal: 4, topp: "Bondi Sands (1)" },
  { kw: "tinted moisturizer",     royal: 8, topp: "Vita Liberata (3)" },
  { kw: "after sun balm",         royal: 3, topp: "St. Tropez (2)" },
  { kw: "vegansk selvbruning",    royal: 0, topp: "Skin Republic (4)" },
];

type ContentMoveRow = { konk: string; tittel: string; type: string; tone: "ok" | "warn" | "crit" | "neutral" };

const contentMoves: ContentMoveRow[] = [
  { konk: "St. Tropez",   tittel: "Sommer-guide 2026 — 12 nye lp-sider",           type: "Kampanje", tone: "warn" },
  { konk: "Bondi Sands",  tittel: "Ny TikTok-serie + dedikert «#bondiglow» landing", type: "Sosial",   tone: "warn" },
  { konk: "Vita Liberata", tittel: "Lansert blogg-pilar «Vegansk selvbruning»",     type: "Innhold",  tone: "crit" },
  { konk: "Skin Republic", tittel: "Innhold flyttet bak betalings-mur",             type: "Struktur", tone: "ok" },
];

type GapRow = {
  kw: string;
  vol: string;
  gevinst: string;
  vansk: "Lett" | "Middels" | "Vanskelig";
  vanskTone: "ok" | "warn" | "crit";
};

const gaps: GapRow[] = [
  { kw: "spray tan vs lotion",         vol: "1 240", gevinst: "+1 800 visn/mnd", vansk: "Lett",     vanskTone: "ok" },
  { kw: "selvbruning til mørk hud",    vol: "880",   gevinst: "+1 200 visn/mnd", vansk: "Lett",     vanskTone: "ok" },
  { kw: "tan før ferie",               vol: "2 100", gevinst: "+2 400 visn/mnd", vansk: "Middels",  vanskTone: "warn" },
  { kw: "after sun ansikt",            vol: "720",   gevinst: "+960 visn/mnd",   vansk: "Lett",     vanskTone: "ok" },
  { kw: "spf for selvbrunet hud",      vol: "1 480", gevinst: "+1 600 visn/mnd", vansk: "Middels",  vanskTone: "warn" },
  { kw: "vegansk selvbruning",         vol: "640",   gevinst: "+820 visn/mnd",   vansk: "Vanskelig",vanskTone: "crit" },
];

export default function SeoRadar() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "SEO-radar"]}
      pageTitle="SEO-radar"
      pageSubtitle="Organisk synlighet, posisjoner og innholds-gap — sanntid fra Search Console."
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-seo">↧ Eksporter rapport</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-keyword-research">⌕ Søkeords-analyse</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">SEO-radar — siste 90 dager</div>
        <div className="text-sm text-slate-500 mt-0.5">42 000 organiske besøk siste uke, 87 keywords på topp 1–3, 23 åpne innholds-gap.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ORGANISK TRAFIKK" value="42k" sub="per uke siste 7 d" delta="+18 % MoM" deltaTone="up" icon="↗" />
        <KpiCard accent={accent} label="GJ.SNITT POSISJON" value="8,4" sub="alle keywords" delta="-1,2 plasser" deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="POS 1–3" value="87" sub="kjerne-keywords" delta="+12 siste mnd" deltaTone="up" icon="★" />
        <KpiCard accent={accent} label="INNHOLDS-GAP" value="23" sub="vinnermuligheter" delta="6 lett vanskelighet" deltaTone="neutral" icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "POSISJONS-LØFT", text: "«selvbruning ansikt» har klatret fra pos 14 til pos 6 siste 14 d", sub: "+1 200 sesjoner/uke estimert. Push intern lenking fra blogg-sider for å nå topp 3." },
          { tone: "mulighet", label: "INNHOLDS-GAP", text: "Lag innholdsside for «mousse vs lotion selvbruning» — 8 600 søk/mnd, vi rangerer ikke", sub: "Konkurrenter har tynt innhold på pos 1–3. Estimert pos 5–7 innen 6 uker." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Organisk trafikk siste 90 dager" subtitle="Ukentlige sesjoner — Search Console" className="col-span-8"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Sesjoner</span></div>}
        >
          <LineChart series={trafikk90d} color={accent.hex} labels={trafikkLabels} />
        </Card>

        <Card title="Keyword-posisjoner" subtitle="Fordeling — alle keywords" className="col-span-4">
          <div className="flex justify-center"><Donut value={31} label="87" sub="POS 1–3" color={accent.hex} /></div>
          <ul className="text-[12px] mt-3 space-y-1.5">
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Pos 1–3</span>
              <span className="text-slate-500 tabular-nums">87</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-violet-400" />Pos 4–10</span>
              <span className="text-slate-500 tabular-nums">142</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-slate-300" />Pos 11+</span>
              <span className="text-slate-500 tabular-nums">58</span>
            </li>
          </ul>
        </Card>

        <Card title="Topp-keywords" subtitle="Sortert etter trafikk-bidrag" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-keywords">Se alle 287 →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Keyword</th>
                <th className="text-right">Posisjon</th>
                <th className="text-right">Volum/mnd</th>
                <th className="text-right">CTR</th>
                <th className="text-left pl-3">Landingsside</th>
              </tr>
            </thead>
            <tbody>
              {keywords.map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-keyword-${i}`}>
                  <td className="py-2.5 font-medium text-slate-800">{r.kw}</td>
                  <td className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <span className="tabular-nums font-semibold text-slate-800">{r.pos}</span>
                      <span className={`text-[10px] ${r.trend === "up" ? "text-emerald-600" : "text-rose-600"}`}>
                        {r.trend === "up" ? "↗" : "↘"} {r.trendVal}
                      </span>
                    </div>
                  </td>
                  <td className="text-right tabular-nums text-slate-600 text-[12px]">{r.vol}</td>
                  <td className="text-right tabular-nums text-slate-600 text-[12px]">{r.ctr}</td>
                  <td className="text-[11px] text-slate-500 pl-3 truncate max-w-[180px]">{r.side}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card
          title="Konkurrent-overvåking"
          subtitle="5 skandinaviske selvbrunings-merker — synlighet og momentum siste 30 d"
          className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-competitors">Se full SERP-rapport →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Konkurrent</th>
                <th className="text-left">Marked</th>
                <th className="text-right">Synlighet</th>
                <th className="text-right">Pos-snitt</th>
                <th className="text-right">Delte kw</th>
                <th className="text-center">Gap vs Royal Tan</th>
                <th className="text-center">Momentum</th>
                <th className="text-right pr-1">Handling</th>
              </tr>
            </thead>
            <tbody>
              {competitors.map((c, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-competitor-${i}`}>
                  <td className="py-2.5 font-medium text-slate-800">{c.navn}</td>
                  <td className="text-[11px] text-slate-500 font-mono">{c.marked}</td>
                  <td className="text-right tabular-nums text-slate-800 font-semibold">{c.synlighet}</td>
                  <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.posSnitt}</td>
                  <td className="text-right tabular-nums text-slate-600 text-[12px]">{c.delteKw}</td>
                  <td className="text-center"><StatusPill tone={c.gapTone}>{c.gap}</StatusPill></td>
                  <td className="text-center"><StatusPill tone={c.momentumTone}>{c.momentum}</StatusPill></td>
                  <td className="text-right pr-1">
                    <button className={`text-[11px] ${accent.text}`} data-testid={`btn-analyze-competitor-${i}`}>Analyser →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="grid grid-cols-2 gap-4 mt-5 pt-4 border-t border-slate-100">
            <div data-testid="mini-serp-deling">
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">SERP-deling — topp-keywords</div>
              <ul className="space-y-1.5">
                {serpDeling.map((s, i) => (
                  <li key={i} className="flex items-center justify-between text-[12px] py-1 border-b border-slate-50 last:border-0" data-testid={`row-serp-${i}`}>
                    <span className="text-slate-700 font-medium truncate flex-1">{s.kw}</span>
                    <span className="tabular-nums text-slate-500 mx-3">RT pos {s.royal || "—"}</span>
                    <span className="text-[11px] text-slate-500 font-mono">{s.topp}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div data-testid="mini-content-moves">
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Innholds-trekk siste 30 d</div>
              <ul className="space-y-1.5">
                {contentMoves.map((m, i) => (
                  <li key={i} className="flex items-center gap-2 text-[12px] py-1 border-b border-slate-50 last:border-0" data-testid={`row-move-${i}`}>
                    <span className="text-slate-800 font-medium shrink-0">{m.konk}</span>
                    <span className="text-slate-600 truncate flex-1">{m.tittel}</span>
                    <StatusPill tone={m.tone}>{m.type}</StatusPill>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        <Card title="Innholds-gap — vinnermuligheter" subtitle="6 keywords vi ikke rangerer på" className="col-span-5">
          <ul className="space-y-2.5">
            {gaps.map((g, i) => (
              <li key={i} className="flex items-center gap-3 py-2 border-b border-slate-50 last:border-0" data-testid={`row-gap-${i}`}>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800">{g.kw}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Volum {g.vol} · {g.gevinst}
                  </div>
                </div>
                <StatusPill tone={g.vanskTone}>{g.vansk}</StatusPill>
                <button
                  className={`text-[11px] ${accent.bg} text-white px-2.5 py-1 rounded`}
                  data-testid={`btn-generate-gap-${i}`}
                >
                  Generer →
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
