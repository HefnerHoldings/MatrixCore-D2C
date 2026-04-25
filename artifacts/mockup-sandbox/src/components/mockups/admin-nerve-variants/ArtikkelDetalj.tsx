import { NerveShell, NavSection, KpiCard, Card, Donut, ACCENTS } from "./_shell";

const accent = ACCENTS.violet;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142, active: true },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
  ]},
  { label: "GENERERING", items: [
    { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
    { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
  ]},
];

const faner = ["Innhold", "Bilder", "SEO", "Kilder", "Lenker", "Ytelse", "AI-historie", "Varianter"];

const svakheter: { tekst: string }[] = [
  { tekst: "Mangler intern lenke til Bronze Glow Drops" },
  { tekst: "Bilde-alt for kort (snitt 18 tegn)" },
  { tekst: "Meta-beskrivelse for lang (172 tegn — anbefalt under 160)" },
];

export default function ArtikkelDetalj() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Artikler", "Sjattering"]}
      pageTitle="Slik velger du riktig sjattering for nordisk hud"
      pageSubtitle="Henrik Vatn — Publisert 18. apr 2026 — 1 248 visninger"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis-artikkel">Forhåndsvis</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-artikkel">Rediger</button>
          <button className="text-sm border border-rose-200 text-rose-700 rounded-md px-3 py-1.5 hover:bg-rose-50" data-testid="btn-avpubliser-artikkel">Avpubliser</button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="VISNINGER"     value="1 248" sub="siste 30 dager" icon="◉" />
        <KpiCard accent={accent} label="SNITT-LESETID" value="3:42"  sub="minutter" icon="◔" />
        <KpiCard accent={accent} label="KONVERTERING"  value="4.8 %" sub="til produkt-kjøp" icon="◐" />
        <KpiCard accent={accent} label="SEO-SCORE"     value="87"    sub="av 100" icon="◎" />
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1 flex-wrap">
          {faner.map((f, i) => (
            <button
              key={f}
              className={`text-[12px] px-3 py-3 border-b-2 transition ${i === 0 ? `${accent.text} border-violet-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
              data-testid={`tab-artikkel-${f.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            >
              {f}{i === 0 ? " ●" : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Artikkel-utdrag" subtitle="Forhåndsvisning av første tre avsnitt" className="col-span-9">
          <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed">
            <p>Nordisk hud har sine egne behov når det gjelder selvbruning. Lyst pigment betyr at feil sjattering raskt blir oransje eller flekkete — derfor er det viktig å starte med en lett tone og bygge gradvis.</p>
            <p>Vi anbefaler å begynne med Self-Tan Mousse Light hvis du har vintersbleik hud. Den gir en naturlig glød uten å overdøve dine egne undertoner. For en dypere bronse, kan du bygge med Bronze Glow Drops blandet i din vanlige fuktighetskrem.</p>
            <p>Husk at sjatteringen utvikler seg de første åtte timene etter påføring. Vurder resultatet dagen etter — ikke rett etter dusj. Test alltid en liten flekk på innsiden av armen først hvis du har sensitiv hud.</p>
          </div>
        </Card>

        <div className="col-span-3" style={{ width: 320 }}>
          <Card title="Kvalitets-AI" subtitle="Score basert på 12 SEO-signaler">
            <div className="flex justify-center mb-4">
              <Donut value={87} label="87" sub="SEO-SCORE" color={accent.hex} size={120} />
            </div>
            <div className="space-y-2">
              {svakheter.map((s, i) => (
                <div key={i} className="border border-slate-200 rounded-md p-2.5" data-testid={`svakhet-${i}`}>
                  <div className="text-[11px] text-slate-700 leading-snug mb-1.5">{s.tekst}</div>
                  <button className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded font-medium`} data-testid={`btn-fiks-ai-${i}`}>Fiks med AI ↻</button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
