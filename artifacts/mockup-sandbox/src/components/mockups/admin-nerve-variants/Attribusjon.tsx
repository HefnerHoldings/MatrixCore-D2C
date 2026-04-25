import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, ACCENTS } from "./_shell";

const accent = ACCENTS.pink;

const nav: NavSection[] = [
  {
    label: "OVERSIKT",
    items: [
      { id: "plass", label: "Markedsplassen", icon: <span>⌂</span>, dot: true },
      { id: "attr", label: "Attribusjon", icon: <span>≡</span>, active: true },
      { id: "rapport", label: "Rapporter", icon: <span>▤</span> },
    ],
  },
  {
    label: "KAMPANJER",
    items: [
      { id: "kamp", label: "Kampanjer", icon: <span>◎</span>, badge: 14 },
      { id: "ann", label: "Annonser", icon: <span>★</span>, badge: 87 },
      { id: "malg", label: "Målgrupper", icon: <span>◐</span> },
      { id: "studio", label: "Ad-creative-studio", icon: <span>✎</span>, badge: 12 },
      { id: "kalender", label: "Markedsføringskalender", icon: <span>▣</span> },
    ],
  },
  {
    label: "KANALER",
    items: [
      { id: "meta", label: "Meta Ads", icon: <span>M</span>, badge: "!" },
      { id: "google", label: "Google Ads", icon: <span>G</span> },
      { id: "tiktok", label: "TikTok", icon: <span>T</span> },
      { id: "epost", label: "E-post & flows", icon: <span>✉</span>, badge: 8 },
      { id: "sms", label: "SMS", icon: <span>◇</span> },
      { id: "aff", label: "Affiliater", icon: <span>⊕</span> },
    ],
  },
];

type Channel = {
  key: string;
  label: string;
  bg: string;
  text: string;
  fill: string;
  share: number;
  spend: string;
};

const channels: Channel[] = [
  { key: "meta",     label: "Meta",        bg: "bg-blue-50",    text: "text-blue-700",    fill: "#3B82F6", share: 32, spend: "248k" },
  { key: "google",   label: "Google",      bg: "bg-amber-50",   text: "text-amber-700",   fill: "#F59E0B", share: 24, spend: "186k" },
  { key: "organisk", label: "Organisk",    bg: "bg-emerald-50", text: "text-emerald-700", fill: "#10B981", share: 18, spend: "—"    },
  { key: "epost",    label: "E-post",      bg: "bg-violet-50",  text: "text-violet-700",  fill: "#7C3AED", share: 12, spend: "14k"  },
  { key: "sms",      label: "SMS",         bg: "bg-cyan-50",    text: "text-cyan-700",    fill: "#0891B2", share: 8,  spend: "8k"   },
  { key: "direkte",  label: "Direkte",     bg: "bg-slate-100",  text: "text-slate-700",   fill: "#64748B", share: 6,  spend: "—"    },
];

type Model = "Siste-klikk" | "Første-klikk" | "Lineær" | "Data-drevet";

const models: { name: Model; selected?: boolean }[] = [
  { name: "Siste-klikk" },
  { name: "Første-klikk" },
  { name: "Lineær" },
  { name: "Data-drevet", selected: true },
];

// Each row: 6 channel %s in canonical order: Meta, Google, Organisk, E-post, SMS, Direkte
const modelMatrix: Record<Model, number[]> = {
  "Siste-klikk":  [44, 22,  8, 10,  6, 10],
  "Første-klikk": [38, 18, 24,  8,  4,  8],
  "Lineær":       [34, 22, 18, 12,  6,  8],
  "Data-drevet":  [32, 24, 18, 12,  8,  6],
};

const midTouch = [
  { label: "Retargeting",     pct: 38, bg: "bg-pink-50",   text: "text-pink-700",   border: "border-pink-200" },
  { label: "Sammenligning",   pct: 28, bg: "bg-amber-50",  text: "text-amber-700",  border: "border-amber-200" },
  { label: "Anmeldelse-treff", pct: 22, bg: "bg-violet-50", text: "text-violet-700", border: "border-violet-200" },
  { label: "Innholds-treff",  pct: 12, bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
];

type PathRow = { steps: string[]; konv: number; andel: string; oms: string };
const topPaths: PathRow[] = [
  { steps: ["Meta",     "Organisk", "Direkte"],            konv: 248, andel: "18.4%", oms: "248k" },
  { steps: ["Google",   "Meta",     "E-post", "Direkte"],  konv: 184, andel: "13.6%", oms: "192k" },
  { steps: ["Organisk", "Anmeldelse", "Direkte"],          konv: 142, andel: "10.5%", oms: "168k" },
  { steps: ["Meta",     "Retargeting", "Direkte"],         konv: 128, andel: "9.5%",  oms: "142k" },
  { steps: ["TikTok",   "Meta",     "Organisk"],           konv: 98,  andel: "7.3%",  oms: "112k" },
  { steps: ["E-post",   "Direkte"],                        konv: 84,  andel: "6.2%",  oms: "98k"  },
];

export default function Attribusjon() {
  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Attribusjon"]}
      pageTitle="Attribusjon"
      pageSubtitle="Hvilke kanaler får kreditt for konverteringene — siste 30 dager"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-compare-models">≡ Sammenlign modeller</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-export-report">↧ Eksporter rapport</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Attribusjon — siste 30 dager</div>
        <div className="text-sm text-slate-500 mt-0.5">Data-drevet modell aktiv · 1 348 konverteringer fordelt på 6 kanaler og 312 assisterte berøringer.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ATTRIBUERT-OMSETNING-30D" value="1.2M"        sub="NOK på tvers av kanaler"  delta="+18% MoM"        deltaTone="up"   icon="$" />
        <KpiCard accent={accent} label="ASSISTERTE-KONVERSJONER"  value="312"         sub="berøringer før kjøp"      delta="+42 vs forrige" deltaTone="up"   icon="◉" />
        <KpiCard accent={accent} label="TOPP-KANAL"               value="Meta"        sub="32% av attribuert oms."   delta="-4 pp vs siste-klikk" deltaTone="down" icon="◎" />
        <KpiCard accent={accent} label="AI-MODELL"                value="Data-drevet" sub="aktiv siden 1. mar"       delta="+8% nøyaktighet" deltaTone="up"   icon="◇" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "INNSIKT", text: "Data-drevet modell viser 28% mindre kreditt til Meta enn siste-klikk", sub: "Vurder å re-allokere 80k NOK fra Meta til Google og organisk for bedre marginer." },
          { tone: "advarsel", label: "UNDERVURDERT", text: "Organisk søk er undervurdert i siste-klikk-modellen", sub: "Anna Bergersen og Marius Olsen-baner viser at organisk er kritisk for konvertering." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Konvertering-baner — siste 30 dager" subtitle="Sankey-stil flyt fra kilde via berøring til kjøp" className="col-span-8">
          <div className="grid grid-cols-12 gap-4 items-center">
            <div className="col-span-3 space-y-2">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Kilde</div>
              {channels.map((c) => (
                <div key={c.key} className={`${c.bg} rounded px-2.5 py-2 border border-slate-100 flex items-center justify-between`} data-testid={`source-${c.key}`}>
                  <span className={`text-[12px] font-semibold ${c.text}`}>{c.label}</span>
                  <span className="text-[11px] tabular-nums text-slate-600">{c.share}%</span>
                </div>
              ))}
            </div>

            <div className="col-span-1 flex flex-col items-center text-slate-300 text-lg">
              <span>→</span><span>→</span><span>→</span>
            </div>

            <div className="col-span-3 space-y-2">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Mellom-berøring</div>
              {midTouch.map((m) => (
                <div key={m.label} className={`${m.bg} ${m.border} border rounded px-2.5 py-2 flex items-center justify-between`} data-testid={`mid-${m.label.toLowerCase()}`}>
                  <span className={`text-[12px] font-semibold ${m.text}`}>{m.label}</span>
                  <span className="text-[11px] tabular-nums text-slate-600">{m.pct}%</span>
                </div>
              ))}
            </div>

            <div className="col-span-1 flex flex-col items-center text-slate-300 text-lg">
              <span>→</span><span>→</span><span>→</span>
            </div>

            <div className="col-span-4 space-y-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Konvertering</div>
              <div className={`${accent.bg} text-white rounded-md p-4`} data-testid="conv-total">
                <div className="text-[10px] tracking-wider uppercase opacity-80">Konverteringer 30 d</div>
                <div className="text-3xl font-semibold mt-1">1 348</div>
                <div className="text-[11px] mt-1 opacity-90">Snitt-ordre kr 890 · 1.2M NOK total</div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Assisterte berøringer</div>
                <div className="text-xl font-semibold text-slate-900 mt-0.5">312</div>
                <div className="text-[11px] text-slate-500">snitt 2,4 berøringer per konvertering</div>
              </div>
            </div>
          </div>
        </Card>

        <Card
          title="Modell-sammenligning"
          subtitle="% attribusjon per kanal"
          className="col-span-4"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-pick-model">Velg modell →</button>}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[9px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2 font-medium">Modell</th>
                  {channels.map((c) => (
                    <th key={c.key} className="text-right py-2 font-medium">{c.label.slice(0, 4)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {models.map((m) => {
                  const row = modelMatrix[m.name];
                  return (
                    <tr
                      key={m.name}
                      className={`border-b border-slate-50 last:border-0 ${m.selected ? `${accent.soft}` : ""}`}
                      data-testid={`row-model-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    >
                      <td className={`py-2 font-medium ${m.selected ? accent.text : "text-slate-700"}`}>
                        {m.selected ? "● " : "○ "}{m.name}
                      </td>
                      {row.map((v, i) => (
                        <td key={i} className="text-right tabular-nums text-[11px] text-slate-600">{v}%</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Aktiv modell: <span className="font-semibold text-slate-800">Data-drevet</span> · trent på 12 mnd historikk
          </div>
        </Card>

        <Card
          title="Topp-veier"
          subtitle="Vanligste konvertering-baner siste 30 dager"
          className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-show-all-paths">Se alle 142 baner →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Bane</th>
                <th className="text-right">Konverteringer</th>
                <th className="text-right">Andel</th>
                <th className="text-right">Omsetning</th>
              </tr>
            </thead>
            <tbody>
              {topPaths.map((p, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-path-${i}`}>
                  <td className="py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {p.steps.map((s, j) => (
                        <span key={j} className="flex items-center gap-1.5">
                          <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${accent.soft} ${accent.text}`}>{s}</span>
                          {j < p.steps.length - 1 && <span className="text-slate-300">→</span>}
                        </span>
                      ))}
                      <span className="text-slate-300">→</span>
                      <span className="text-[11px] font-mono tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">KJØP</span>
                    </div>
                  </td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{p.konv}</td>
                  <td className="text-right tabular-nums text-slate-600">{p.andel}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">kr {p.oms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
  );
}
