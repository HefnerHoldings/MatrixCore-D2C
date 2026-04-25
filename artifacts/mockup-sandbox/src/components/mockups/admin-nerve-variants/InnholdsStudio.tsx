import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS } from "./_shell";

const accent = ACCENTS.violet;

const nav = [
  {
    label: "OVERSIKT",
    items: [
      { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, active: true, dot: true },
      { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
      { id: "ai", label: "AI-senter", icon: <span>◎</span> },
    ],
  },
  {
    label: "GENERERING",
    items: [
      { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
      { id: "utkast", label: "Utkast", icon: <span>▤</span>, badge: 28 },
      { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
      { id: "publisert", label: "Publisert", icon: <span>✓</span> },
    ],
  },
  {
    label: "PUBLISERING",
    items: [
      { id: "art", label: "Artikler", icon: <span>≡</span> },
      { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
      { id: "prod", label: "Produkt-tekster", icon: <span>▣</span> },
      { id: "epost", label: "E-post-mal", icon: <span>✉</span> },
      { id: "sosial", label: "Sosial-posts", icon: <span>◐</span> },
      { id: "annon", label: "Annonse-tekst", icon: <span>★</span> },
    ],
  },
  {
    label: "AI-VERKTØY",
    items: [
      { id: "prompt", label: "Prompt-bibliotek", icon: <span>◎</span> },
      { id: "stemme", label: "Merkevare-stemme", icon: <span>◈</span> },
      { id: "kost", label: "AI-kostnad", icon: <span>$</span> },
    ],
  },
];

const generertSer = [22, 28, 34, 31, 42, 48, 52, 61, 58, 72, 84, 96];
const publBars = [12, 18, 14, 22, 28, 24, 8];
const dager = ["Man","Tir","Ons","Tor","Fre","Lør","Søn"];
const mnd = ["Jan","Feb","Mar","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Des"];

export default function InnholdsStudio() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innholds-studio", "Hovedoversikt"]}
      pageTitle="Innholds-studio"
      pageSubtitle="AI-generering, redaksjonell flyt og publisering — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-prompts">◎ Prompt-bibliotek</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new">+ Generer innhold</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Innholds-flyten — i dag</div>
        <div className="text-sm text-slate-500 mt-0.5">96 elementer generert, 28 utkast, 12 venter på review, 14 i AI-kø.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="GENERERT I DAG" value="96" sub="snitt 11/t" delta="+18% MoM" deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="PUBLISERT I DAG" value="42" sub="auto-publisert: 18" delta="+8 vs i går" deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="VENTER REVIEW" value="12" sub="Eldste: 4 t gammel" delta="3 over SLA" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="AI-KOSTNAD I DAG" value="184" sub="NOK / dag" delta="-12% vs snitt" deltaTone="up" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "FORSLAG", text: "Topp-artikkel «Selvbruning sommer» rangerer #3 på Google", sub: "Generer 4 oppfølgende artikler — estimert +28% organisk trafikk." },
          { tone: "advarsel", label: "TONE-AVVIK", text: "3 produkt-tekster avviker fra merkevare-stemme", sub: "Gått tilbake til generering med oppdatert prompt-mal." },
          { tone: "kritisk", label: "REVIEW-KØ", text: "12 elementer venter — eldste er 4 t over SLA", sub: "Anna er logget av. Tildel review til Marius for å holde flyten." },
        ]}
      />

      {/* Pipeline */}
      <Card title="Innholds-pipeline" subtitle="Status nå — siste 24 t">
        <div className="grid grid-cols-5 gap-2">
          {[
            { stage: "I AI-kø", n: 14, c: "bg-slate-200", txt: "text-slate-700" },
            { stage: "Utkast", n: 28, c: accent.soft, txt: accent.text },
            { stage: "Til review", n: 12, c: "bg-amber-50", txt: "text-amber-700" },
            { stage: "Klar publisering", n: 18, c: "bg-blue-50", txt: "text-blue-700" },
            { stage: "Publisert", n: 42, c: "bg-emerald-50", txt: "text-emerald-700" },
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
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Generering-volum" subtitle="Siste 12 mnd — alle innholds-typer" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Generert</span></div>}
        >
          <LineChart series={generertSer} color={accent.hex} labels={mnd} />
        </Card>
        <Card title="Innholds-typer" subtitle="Generert siste 30 d">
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

      <Card title="Til review" subtitle="Sortert etter ventetid"
        action={<button className={`text-[11px] ${accent.text}`}>Tildel alle →</button>}
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Tittel</th>
              <th className="text-left">Type</th>
              <th className="text-left">Generert av</th>
              <th className="text-right">AI-konfidens</th>
              <th className="text-right">SEO-score</th>
              <th className="text-right">Ventetid</th>
              <th className="text-right">Tildelt</th>
            </tr>
          </thead>
          <tbody>
            {[
              { t: "Slik unngår du striper med selvbruning", typ: "Artikkel", gen: "Claude Sonnet", konf: 94, seo: 88, vt: "4 t 12 m", over: true, tild: "—" },
              { t: "Bronze Glow Self-Tan 200ml — produktbeskrivelse", typ: "Produkt", gen: "GPT-4 Turbo", konf: 91, seo: 82, vt: "3 t 48 m", over: true, tild: "Anna L." },
              { t: "Mai-nyhetsbrev: Sommer-bundle", typ: "E-post", gen: "Claude Sonnet", konf: 88, seo: "—", vt: "2 t 24 m", over: false, tild: "Marius B." },
              { t: "Instagram-karusell: After-sun ritual", typ: "Sosial", gen: "GPT-4 Turbo", konf: 85, seo: "—", vt: "1 t 38 m", over: false, tild: "—" },
              { t: "Spray Tan vs Lotion — guide", typ: "Artikkel", gen: "Claude Sonnet", konf: 92, seo: 91, vt: "1 t 12 m", over: false, tild: "Anna L." },
              { t: "Tan Eraser Mitt — produktbeskrivelse", typ: "Produkt", gen: "Claude Haiku", konf: 78, seo: 72, vt: "0 t 48 m", over: false, tild: "—" },
            ].map((r, i) => (
              <tr key={i} className="border-b border-slate-50 last:border-0">
                <td className="py-2.5 font-medium text-slate-800 max-w-md truncate">{r.t}</td>
                <td><StatusPill tone="info">{r.typ}</StatusPill></td>
                <td className="text-[11px] text-slate-500">{r.gen}</td>
                <td className="text-right">
                  <span className={`tabular-nums font-semibold ${r.konf >= 90 ? "text-emerald-600" : r.konf >= 80 ? "text-amber-600" : "text-rose-600"}`}>{r.konf}%</span>
                </td>
                <td className="text-right tabular-nums text-slate-600">{r.seo}{typeof r.seo === "number" ? "/100" : ""}</td>
                <td className="text-right">
                  <span className={`text-[11px] ${r.over ? "text-rose-600 font-semibold" : "text-slate-500"}`}>{r.vt}</span>
                  {r.over && <span className="ml-1 text-[9px] text-rose-600">SLA</span>}
                </td>
                <td className="text-right">
                  {r.tild === "—" ? (
                    <button className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`}>Tildel</button>
                  ) : (
                    <span className="text-[11px] text-slate-600">{r.tild}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Publisert denne uka" subtitle="Kanal-fordeling" className="col-span-1">
          <Bars data={publBars} color={accent.hex} labels={dager} height={140} highlight={4} />
          <div className="text-[11px] text-slate-500 text-center mt-2">Total: <span className="font-semibold text-slate-800">126 elementer</span></div>
        </Card>
        <Card title="Topp-presterende innhold" subtitle="Etter engasjement siste 30 dg" className="col-span-2"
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
