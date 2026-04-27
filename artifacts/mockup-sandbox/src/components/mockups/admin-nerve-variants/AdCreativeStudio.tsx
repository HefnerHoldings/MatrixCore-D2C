import { useCallback, useState } from "react";
import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS } from "./_shell";
import { AdVariantDetaljDrawerOverlay, AdVariantRecord } from "./AdVariantDetaljDrawer";
import { AbTestOppsetterOverlay } from "./AbTestOppsetter";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.pink;

const nav: NavSection[] = [
  {
    label: "OVERSIKT",
    items: [
      { id: "plass", label: "Markedsplassen", icon: <span>⌂</span>, dot: true },
      { id: "attr", label: "Attribusjon", icon: <span>≡</span> },
      { id: "rapport", label: "Rapporter", icon: <span>▤</span> },
    ],
  },
  {
    label: "KAMPANJER",
    items: [
      { id: "kamp", label: "Kampanjer", icon: <span>◎</span>, badge: 14 },
      { id: "ann", label: "Annonser", icon: <span>★</span>, badge: 87 },
      { id: "malg", label: "Målgrupper", icon: <span>◐</span> },
      { id: "studio", label: "Ad-creative-studio", icon: <span>✎</span>, badge: 12, active: true },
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

type Plattform = "Meta" | "Google" | "TikTok";

type Variant = {
  plattform: Plattform;
  grad: string;
  overlay: string;
  headline: string;
  beskrivelse: string;
  cta: string;
  score: number;
};

const varianter: Variant[] = [
  { plattform: "Meta",   grad: "from-amber-200 to-orange-400",  overlay: "Få den perfekte sommerglod", headline: "Sommerklar hud på 4 timer",   beskrivelse: "Self-Tan Mousse Light gir naturlig bronse uten flekker — testet av norske influensere.", cta: "Handle nå",  score: 9.2 },
  { plattform: "Meta",   grad: "from-yellow-200 to-amber-400",  overlay: "Bronze Glow Drops — dråper med glow", headline: "Bronse glow uten sol",         beskrivelse: "Bronze Glow Drops blandes i din vanlige krem — bygg opp fargen din vei, helt naturlig.", cta: "Lær mer",    score: 8.8 },
  { plattform: "Google", grad: "from-rose-200 to-pink-400",     overlay: "Royal Tan — proff resultat", headline: "Den perfekte gylne huden",     beskrivelse: "Express Bronze Tan — synlig resultat på 60 minutter. Brukt av profesjonelle stylister.",  cta: "Få tilbud",  score: 8.5 },
  { plattform: "TikTok", grad: "from-fuchsia-200 to-purple-400", overlay: "Self-Tan Mousse Light demo", headline: "Self-Tan som varer 7 dager",    beskrivelse: "Solveig Eide viser hvordan hun bygger opp en jevn, gylden farge på under 5 minutter.",   cta: "Handle nå",  score: 8.4 },
  { plattform: "Meta",   grad: "from-pink-200 to-rose-400",     overlay: "Bronze Glow — sommerstjerne", headline: "Få den gylne sommerlooken",    beskrivelse: "Anna Bergersen om hvorfor hun valgte Royal Tan — naturlige ingredienser, ekte resultat.", cta: "Lær mer",    score: 8.1 },
  { plattform: "Google", grad: "from-orange-200 to-red-400",    overlay: "Express Bronze — på 1 time", headline: "Ekspress bronse — 1 time",     beskrivelse: "Express Bronze Tan: rask bygging av farge før fest, jobb eller ferie. Trygg og veganvennlig.", cta: "Handle nå",  score: 7.9 },
  { plattform: "Meta",   grad: "from-lime-200 to-emerald-400",   overlay: "Naturlige ingredienser", headline: "Naturlig glød hver dag",       beskrivelse: "Royal Tan-formel med aloe og vitamin E — pleier huden samtidig som den gir farge.",       cta: "Få tilbud",  score: 7.6 },
  { plattform: "TikTok", grad: "from-cyan-200 to-blue-400",     overlay: "Marius Olsen før/etter", headline: "Ny sommer, ny gylden hud",     beskrivelse: "Før-og-etter på 24 timer med Self-Tan Mousse Light — UGC-klipp som bygger tillit.",      cta: "Handle nå",  score: 7.4 },
  { plattform: "Google", grad: "from-stone-200 to-stone-400",   overlay: "Royal Tan offisiell", headline: "Royal Tan — proff resultat",   beskrivelse: "Hele Royal Tan-sortimentet på ett sted. Fri frakt over kr 599. Vipps og Klarna i kassen.", cta: "Lær mer",    score: 7.1 },
];

const plattformChip: Record<Plattform, string> = {
  Meta:   "bg-blue-100 text-blue-700",
  Google: "bg-amber-100 text-amber-700",
  TikTok: "bg-slate-900 text-white",
};

const malgrupper = [
  { label: "Vipps-kunder", aktiv: true },
  { label: "25–34", aktiv: true },
  { label: "Oslo-region", aktiv: true },
  { label: "Tidligere kjøpere", aktiv: false },
  { label: "Lookalike 1%", aktiv: false },
];

const plattformer = [
  { label: "Meta",   aktiv: true },
  { label: "Google", aktiv: true },
  { label: "TikTok", aktiv: false },
];

type AbTest = {
  navn: string;
  gradA: string;
  gradB: string;
  plattform: Plattform;
  visninger: string;
  ctrA: string;
  ctrB: string;
  konvA: string;
  konvB: string;
  konfidens: number;
  klar: boolean;
};

const abTester: AbTest[] = [
  { navn: "Sommerglod V3 vs V4",        gradA: "from-amber-200 to-orange-400",  gradB: "from-yellow-200 to-amber-400", plattform: "Meta",   visninger: "184 200", ctrA: "4,2 %", ctrB: "5,1 %", konvA: "1,8 %", konvB: "2,4 %", konfidens: 96, klar: true  },
  { navn: "Mousse Light — UGC vs studio", gradA: "from-rose-200 to-pink-400",   gradB: "from-fuchsia-200 to-purple-400", plattform: "TikTok", visninger: "92 800",  ctrA: "3,1 %", ctrB: "4,6 %", konvA: "1,2 %", konvB: "1,9 %", konfidens: 91, klar: true  },
  { navn: "Bronze Drops headline-test", gradA: "from-yellow-200 to-amber-400", gradB: "from-orange-200 to-red-400",   plattform: "Meta",   visninger: "146 400", ctrA: "2,8 %", ctrB: "3,2 %", konvA: "1,4 %", konvB: "1,5 %", konfidens: 78, klar: false },
  { navn: "Express Bronze CTA-test",    gradA: "from-pink-200 to-rose-400",    gradB: "from-rose-200 to-pink-400",    plattform: "Google", visninger: "62 100",  ctrA: "2,1 %", ctrB: "2,4 %", konvA: "1,1 %", konvB: "1,3 %", konfidens: 64, klar: false },
  { navn: "Vinter-tema vs sommer-tema", gradA: "from-cyan-200 to-blue-400",    gradB: "from-amber-200 to-orange-400", plattform: "Meta",   visninger: "208 600", ctrA: "5,2 %", ctrB: "2,9 %", konvA: "2,6 %", konvB: "1,4 %", konfidens: 99, klar: true  },
  { navn: "Anna før/etter — vinkel-test", gradA: "from-lime-200 to-emerald-400", gradB: "from-stone-200 to-stone-400",  plattform: "TikTok", visninger: "48 900",  ctrA: "3,4 %", ctrB: "3,6 %", konvA: "1,5 %", konvB: "1,6 %", konfidens: 52, klar: false },
];

type UploadStatus = "klar" | "venter" | "opplastet";

type UploadRow = {
  grad: string;
  plattform: Plattform;
  kampanje: string;
  tid: string;
  status: UploadStatus;
};

const uploadKo: UploadRow[] = [
  { grad: "from-amber-200 to-orange-400",  plattform: "Meta",   kampanje: "FK-2026-04-Spring", tid: "I dag 14:00", status: "klar" },
  { grad: "from-fuchsia-200 to-purple-400", plattform: "TikTok", kampanje: "FK-2026-04-Spring", tid: "I dag 16:30", status: "venter" },
  { grad: "from-rose-200 to-pink-400",     plattform: "Meta",   kampanje: "FK-2026-05-Sommer", tid: "I morgen 08:00", status: "klar" },
  { grad: "from-yellow-200 to-amber-400",  plattform: "Google", kampanje: "FK-2026-04-Spring", tid: "I morgen 12:00", status: "venter" },
  { grad: "from-orange-200 to-red-400",    plattform: "Meta",   kampanje: "FK-2026-04-Spring", tid: "I går 18:00", status: "opplastet" },
];

const statusPill: Record<UploadStatus, { tone: "ok" | "warn" | "neutral"; label: string }> = {
  klar:      { tone: "ok",      label: "Klar" },
  venter:    { tone: "warn",    label: "Venter på godkjenning" },
  opplastet: { tone: "neutral", label: "Lastet opp" },
};

const modellLabels = ["DALL-E 3", "GPT-4o", "Sonnet", "Midjourney"];
const modellCtr = [3.4, 2.8, 3.1, 4.2];
const modellGen = [42, 38, 36, 26];

export default function AdCreativeStudio() {
  const buildVariant = (idx: number): AdVariantRecord => ({ id: String(idx), ...varianter[idx] });
  const resolveVariant = useCallback((id: string): AdVariantRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= varianter.length) return null;
    return buildVariant(idx);
  }, []);
  const [valgtVariant, setValgtVariant] = useOverlayParam<AdVariantRecord>("variant", resolveVariant);
  const [visAbTest, setVisAbTest] = useState(false);
  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Ad-creative-studio"]}
      pageTitle="Ad-creative-studio"
      pageSubtitle="AI-genererte annonse-forslag for Meta, Google og TikTok — fra brief til oppload"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-brief">⊕ Importer brief</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-brief">✎ Ny brief</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Ad-creative-studio</div>
        <div className="text-sm text-slate-500 mt-0.5">142 forslag generert siste 7 dager · 67 % godkjent · snitt-kostnad kr 12 per variant.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="GENERERTE FORSLAG 7d" value="142" sub="snitt 20 per dag"          delta="+24 vs forrige uke" deltaTone="up"   icon="✎" />
        <KpiCard accent={accent} label="GODKJENT-RATE"        value="67 %" sub="95 av 142 godkjent"       delta="+8 pp MoM"          deltaTone="up"   icon="✓" />
        <KpiCard accent={accent} label="AKTIVE A/B-TESTER"    value="8"   sub="3 nær konfidens-grense"    delta="+2 vs forrige uke"  deltaTone="up"   icon="◐" />
        <KpiCard accent={accent} label="KOSTNAD-PER-VARIANT"  value="kr 12" sub="modell + bilde + tokens" delta="-18 % MoM"          deltaTone="up"   icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "ANBEFALING", text: "Meta-formater outperformer Google med 23 % — auto-prioritér Meta", sub: "Estimert +18 % CTR ved å allokere 60 % av nye varianter til Meta-feed og Reels." },
          { tone: "kritisk",  label: "KRITISK",    text: "TikTok-creative ble flagget for brand-brudd 2 ganger denne uken",   sub: "Begge brukte feil logo-clearance. AI-policy oppdatert — kjør ny batch for re-godkjenning." },
          { tone: "mulighet", label: "INFO",       text: "Vinter-tema-creative har 1,8x bedre CTR enn sommer-tema akkurat nå", sub: "Sesong-skiftet tilsier prioritering av varme, koselige scener i nye briefer fram til mars." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Brief-bygger" subtitle="Sett opp en kreativ-brief og generer 12 varianter" className="col-span-4">
          <div className="space-y-4">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">Produkt</label>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-pink-500" data-testid="select-product">
                <option>Self-Tan Mousse Light</option>
                <option>Bronze Glow Drops</option>
                <option>Express Bronze Tan</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">Kampanje-mål</label>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-pink-500" data-testid="select-goal">
                <option>Konvertering</option>
                <option>Trafikk</option>
                <option>Bevisstgjøring</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1.5">Målgruppe</label>
              <div className="flex flex-wrap gap-1.5">
                {malgrupper.map((m, i) => (
                  <button
                    key={m.label}
                    className={`text-[11px] px-2.5 py-1 rounded-full border ${m.aktiv ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid={`chip-audience-${i}`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Tone</label>
                <span className="text-[10px] text-slate-500">Profesjonell → Leken</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                defaultValue="62"
                className="w-full accent-pink-600"
                data-testid="slider-tone"
              />
              <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                <span>0</span><span>62</span><span>100</span>
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1.5">Plattformer</label>
              <div className="space-y-1.5">
                {plattformer.map((p, i) => (
                  <label key={p.label} className="flex items-center gap-2 text-[12px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      defaultChecked={p.aktiv}
                      className="w-4 h-4 rounded border-slate-300 accent-pink-600"
                      data-testid={`checkbox-platform-${i}`}
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">Brief (valgfritt)</label>
              <textarea
                rows={3}
                placeholder="Eks: framhev rask resultat, naturlige ingredienser, norsk influenser-bevis…"
                className="w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-pink-500"
                data-testid="textarea-brief"
              />
            </div>
            <button className={`w-full text-sm ${accent.bg} text-white rounded-md py-2.5 font-semibold`} data-testid="btn-generate-variants">
              ✎ Generer 12 varianter
            </button>
            <div className="text-[10px] text-slate-500 text-center">Estimert kostnad kr 144 · ~45 sekunder</div>
          </div>
        </Card>

        <Card
          title="Genererte varianter"
          subtitle="9 av 12 vist · sortert etter AI-score"
          className="col-span-8"
          action={
            <div className="flex gap-2">
              <button className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50" data-testid="btn-regenerate">↻ Regenerer</button>
              <button className={`text-[11px] ${accent.text} hover:underline`} data-testid="btn-show-all-variants">Se alle 12 →</button>
            </div>
          }
        >
          <div className="grid grid-cols-3 gap-3">
            {varianter.map((v, i) => (
              <div
                key={i}
                className="border border-slate-200 rounded-md overflow-hidden bg-white cursor-pointer hover:shadow-md hover:border-slate-300 transition"
                onClick={() => setValgtVariant(buildVariant(i), String(i))}
                data-testid={`card-variant-${i}`}
              >
                <div className={`relative aspect-video bg-gradient-to-br ${v.grad} grid place-items-center`}>
                  <span className={`absolute top-2 left-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${plattformChip[v.plattform]}`}>{v.plattform}</span>
                  <span className="absolute top-2 right-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded bg-white/85 text-slate-700">AI {v.score.toFixed(1)}</span>
                  <div className="px-3 text-center text-white text-[12px] font-semibold drop-shadow leading-tight">{v.overlay}</div>
                </div>
                <div className="p-3">
                  <div className="text-[12px] font-semibold text-slate-800 leading-snug">{v.headline}</div>
                  <div className="text-[10px] text-slate-500 mt-1 leading-snug line-clamp-2">{v.beskrivelse}</div>
                  <div className="mt-2 flex items-center justify-between">
                    <button className={`text-[10px] ${accent.soft} ${accent.text} font-semibold rounded px-2 py-1`} data-testid={`btn-cta-${i}`}>{v.cta}</button>
                    <div className="flex items-center gap-1">
                      <div className="h-1.5 w-12 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full ${accent.bg}`} style={{ width: `${v.score * 10}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500 tabular-nums">{v.score.toFixed(1)}</span>
                    </div>
                  </div>
                  <div className="flex gap-1 mt-3">
                    <button className="flex-1 text-[10px] bg-emerald-50 text-emerald-700 rounded px-2 py-1 hover:bg-emerald-100" data-testid={`btn-approve-${i}`}>✓ Godkjenn</button>
                    <button onClick={() => setVisAbTest(true)} className="flex-1 text-[10px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-abtest-${i}`}>◐ A/B</button>
                    <button className="flex-1 text-[10px] border border-slate-200 text-slate-500 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-discard-${i}`}>Forkast</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Aktive A/B-tester"
          subtitle="6 tester pågår · 3 nær konfidens-grense"
          className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-tests">Se alle →</button>}
        >
          <div className="overflow-hidden">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <th className="py-2 font-medium">Test</th>
                  <th className="py-2 font-medium">A vs B</th>
                  <th className="py-2 font-medium">Plattform</th>
                  <th className="py-2 font-medium text-right">Visninger</th>
                  <th className="py-2 font-medium text-right">CTR (A/B)</th>
                  <th className="py-2 font-medium text-right">Konv (A/B)</th>
                  <th className="py-2 font-medium text-right">Konfidens</th>
                  <th className="py-2 font-medium text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {abTester.map((t, i) => (
                  <tr key={i} data-testid={`row-abtest-${i}`}>
                    <td className="py-2.5 font-medium text-slate-800">{t.navn}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-1">
                        <div className={`w-7 h-7 rounded bg-gradient-to-br ${t.gradA}`} />
                        <span className="text-slate-400">vs</span>
                        <div className={`w-7 h-7 rounded bg-gradient-to-br ${t.gradB}`} />
                      </div>
                    </td>
                    <td className="py-2.5">
                      <span className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${plattformChip[t.plattform]}`}>{t.plattform}</span>
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-slate-700">{t.visninger}</td>
                    <td className="py-2.5 text-right tabular-nums text-slate-700">{t.ctrA} / <span className="font-semibold text-slate-900">{t.ctrB}</span></td>
                    <td className="py-2.5 text-right tabular-nums text-slate-700">{t.konvA} / <span className="font-semibold text-slate-900">{t.konvB}</span></td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <div className="h-1.5 w-14 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full ${t.konfidens >= 90 ? "bg-emerald-500" : t.konfidens >= 70 ? "bg-amber-500" : "bg-slate-400"}`} style={{ width: `${t.konfidens}%` }} />
                        </div>
                        <span className="tabular-nums text-slate-700 w-8 text-right">{t.konfidens}%</span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right">
                      {t.klar ? (
                        <button className={`text-[10px] ${accent.bg} text-white rounded px-2 py-1`} data-testid={`btn-confirm-winner-${i}`}>Bekreft vinner</button>
                      ) : (
                        <button className="text-[10px] border border-slate-200 text-slate-600 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-stop-test-${i}`}>Stopp</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title="Auto-upload-kø"
          subtitle="5 varianter venter på publisering"
          className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-manage-queue">Administrér →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {uploadKo.map((u, i) => (
              <li key={i} className="py-2.5 flex items-center gap-3" data-testid={`row-upload-${i}`}>
                <div className={`w-12 h-12 rounded bg-gradient-to-br ${u.grad} shrink-0`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${plattformChip[u.plattform]}`}>{u.plattform}</span>
                    <span className="text-[11px] text-slate-700 font-medium truncate">{u.kampanje}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone={statusPill[u.status].tone}>{statusPill[u.status].label}</StatusPill>
                    <span className="text-[10px] text-slate-500">{u.tid}</span>
                  </div>
                </div>
                {u.status !== "opplastet" ? (
                  <button className={`text-[10px] ${accent.bg} text-white rounded px-2 py-1`} data-testid={`btn-upload-now-${i}`}>↥ Last opp</button>
                ) : (
                  <span className="text-[10px] text-emerald-600 font-medium">✓ Ferdig</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Ytelse per AI-modell siste 30 d"
          subtitle="Snitt-CTR og total-genereringer per modell"
          className="col-span-12"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Snitt CTR (%)</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-400 rounded-full" />Genereringer</span>
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-6">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Snitt CTR (%)</div>
              <Bars data={modellCtr} color={accent.hex} labels={modellLabels} height={160} highlight={3} />
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Genereringer (antall)</div>
              <Bars data={modellGen} color="#64748B" labels={modellLabels} height={160} highlight={0} />
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-4 gap-4 text-[11px]">
            {modellLabels.map((m, i) => (
              <div key={m} className="flex items-center justify-between" data-testid={`stat-model-${i}`}>
                <span className="text-slate-700 font-medium">{m}</span>
                <span className="text-slate-500">CTR <span className="font-semibold text-slate-800 tabular-nums">{modellCtr[i].toFixed(1)} %</span> · <span className="font-semibold text-slate-800 tabular-nums">{modellGen[i]}</span></span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </NerveShell>
    {valgtVariant && <AdVariantDetaljDrawerOverlay record={valgtVariant} onClose={() => setValgtVariant(null)} />}
    {visAbTest && <AbTestOppsetterOverlay onClose={() => setVisAbTest(false)} />}
    </>
  );
}
