import { useCallback, useState } from "react";
import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, Donut, ACCENTS } from "./_shell";
import { MalgruppeSegmentDetaljDrawerOverlay, MalgruppeSegmentRecord } from "./MalgruppeSegmentDetaljDrawer";
import { SegmentByggerOverlay } from "./SegmentBygger";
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
      { id: "malg", label: "Målgrupper", icon: <span>◐</span>, active: true },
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

const segmenter = [
  { n: "VIP-kunder", regel: "kjøpt > 5 ganger og ordresum > kr 10 000", antall: 412, plattformer: ["M", "G", "K"], sist: "for 8 min" },
  { n: "Repeat-kjøpere", regel: "kjøpt mellom 2 og 5 ganger", antall: 1840, plattformer: ["M", "G", "K"], sist: "for 12 min" },
  { n: "Vinn-tilbake 60d", regel: "ingen ordre siste 60 dager", antall: 4220, plattformer: ["M", "K"], sist: "for 22 min" },
  { n: "Bronze-glow-kjøpere", regel: "kjøpt Bronze Glow Drops siste 90 dager", antall: 1268, plattformer: ["M", "G"], sist: "for 14 min" },
  { n: "Kun nyhetsbrev", regel: "abonnent uten ordre", antall: 3840, plattformer: ["K"], sist: "for 28 min" },
  { n: "Sommer-intent 2026", regel: "besøkt sommer-2026 LP minst 2 ganger", antall: 2680, plattformer: ["M", "G"], sist: "for 6 min" },
  { n: "After-sun-interesse", regel: "besøkt etterpleie-side siste 30d", antall: 980, plattformer: ["M"], sist: "for 18 min" },
  { n: "VIP-fødselsdag denne mnd", regel: "VIP og fødselsdag innen 30d", antall: 64, plattformer: ["K"], sist: "for 4 min" },
];

const lookalike = [
  { n: "LAL — VIP-kunder 1%", kilde: "VIP-kunder", plattform: "Meta", score: 9.2 },
  { n: "LAL — Repeat 2%", kilde: "Repeat-kjøpere", plattform: "Meta", score: 8.4 },
  { n: "LAL — Bronze-glow 1%", kilde: "Bronze-glow-kjøpere", plattform: "Meta", score: 7.8 },
  { n: "Customer Match — VIP", kilde: "VIP-kunder", plattform: "Google", score: 6.6 },
];

const rfmGrupper = [
  { n: "Champions", andel: 12, beskr: "Nylig + ofte + høyt beløp", farge: "bg-emerald-500" },
  { n: "Lojale kunder", andel: 22, beskr: "Ofte + middels beløp", farge: "bg-pink-500" },
  { n: "Potensielle lojale", andel: 18, beskr: "Nylig + middels frekvens", farge: "bg-amber-500" },
  { n: "I fare", andel: 28, beskr: "Lav frekvens, ikke nylig", farge: "bg-orange-500" },
  { n: "Sovende", andel: 20, beskr: "Inaktiv > 180 dager", farge: "bg-slate-400" },
];

const platformBg: Record<string, string> = {
  M: "#0668E1",
  G: "#4285F4",
  K: "#FF6900",
};
const platformLabel: Record<string, string> = {
  M: "Meta",
  G: "Google",
  K: "Klaviyo",
};

export default function Malgrupper() {
  const buildSegment = (idx: number): MalgruppeSegmentRecord => {
    const s = segmenter[idx];
    return { id: String(idx), navn: s.n, regel: s.regel, antall: s.antall, plattformer: s.plattformer, sist: s.sist };
  };
  const resolveSegment = useCallback((id: string): MalgruppeSegmentRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= segmenter.length) return null;
    return buildSegment(idx);
  }, []);
  const [valgtSegment, setValgtSegment] = useOverlayParam<MalgruppeSegmentRecord>("segment", resolveSegment);
  const [visBygger, setVisBygger] = useState(false);
  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Målgrupper"]}
      pageTitle="Målgrupper"
      pageSubtitle="18 segmenter · 6 lookalike-modeller · synket til Meta, Google og Klaviyo"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-sync-all">↻ Sync alle nå</button>
          <button onClick={() => setVisBygger(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-segment">+ Nytt segment</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Målgrupper og segmentering</div>
        <div className="text-sm text-slate-500 mt-0.5">15 348 personer i totalt 18 segmenter. Alle synker automatisk hvert 15. minutt.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SEGMENTER" value="18" sub="14 aktive · 4 utkast" delta="+2 denne måneden" deltaTone="up" icon="◐" />
        <KpiCard accent={accent} label="AKTIVE LOOKALIKE" value="6" sub="Meta + Google" delta="+1 sist uke" deltaTone="up" icon="≈" />
        <KpiCard accent={accent} label="STØRSTE SEGMENT" value="4.2k" sub="Vinn-tilbake 60d" delta="+8% MoM" deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="MED RECENCY <30d" value="1.8k" sub="aktive kunder" delta="+12% vs forrige" deltaTone="up" icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "LOOKALIKE-OPPDATERING", text: "VIP-kunder LAL 1 % bør re-trenes — kildedata har vokst med 18 % siden sist", sub: "Forventet løft 0,4–0,8 i match-score. Klar for synk til Meta og Google." },
          { tone: "advarsel", label: "SEGMENT KRYMPER", text: "«Bronze-glow-kjøpere» har -14 % volum siste 30 d", sub: "Reaktiver kampanje eller utvid regelen til siste 120 dager for å holde målgruppen levende." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Segmenter"
          subtitle="Sortert etter størrelse"
          className="col-span-8"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-segments">Se alle 18 →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Segment</th>
                <th className="text-left">Regel</th>
                <th className="text-right">Personer</th>
                <th className="text-left pl-3">Synker til</th>
                <th className="text-right">Sist sync</th>
              </tr>
            </thead>
            <tbody>
              {segmenter.map((s, i) => (
                <tr
                  key={i}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtSegment(buildSegment(i), String(i))}
                  data-testid={`row-segment-${i}`}
                >
                  <td className="py-2.5 font-medium text-slate-800">{s.n}</td>
                  <td className="text-[11px] text-slate-500">{s.regel}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{s.antall.toLocaleString("no-NO")}</td>
                  <td className="pl-3">
                    <div className="flex gap-1">
                      {s.plattformer.map((p) => (
                        <span
                          key={p}
                          className="w-5 h-5 rounded text-white text-[10px] grid place-items-center font-bold"
                          style={{ background: platformBg[p] }}
                          title={platformLabel[p]}
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="text-right text-[11px] text-slate-500 tabular-nums">{s.sist}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card
          title="Lookalike-modeller"
          subtitle="4 aktive modeller"
          className="col-span-4"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-new-lal">+ Ny modell</button>}
        >
          <ul className="space-y-3">
            {lookalike.map((l, i) => (
              <li key={i} className="border border-slate-200 rounded-md p-3" data-testid={`row-lookalike-${i}`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="text-sm font-medium text-slate-800">{l.n}</div>
                  <span
                    className="w-5 h-5 rounded text-white text-[10px] grid place-items-center font-bold shrink-0"
                    style={{ background: platformBg[l.plattform === "Meta" ? "M" : "G"] }}
                  >
                    {l.plattform[0]}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mb-2">Kilde: {l.kilde}</div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full ${accent.bg}`} style={{ width: `${(l.score / 10) * 100}%` }} />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 tabular-nums">{l.score.toFixed(1)} / 10</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card
        title="RFM-fordeling"
        subtitle="Recency · Frequency · Monetary — siste 180 dager"
        className="col-span-12"
      >
        <div className="grid grid-cols-12 gap-6 items-center">
          <div className="col-span-4 flex justify-center">
            <Donut value={52} label="52%" sub="AKTIVE GRUPPER" color={accent.hex} size={180} />
          </div>
          <div className="col-span-8">
            <ul className="space-y-2.5">
              {rfmGrupper.map((g, i) => (
                <li key={i} className="flex items-center gap-3" data-testid={`row-rfm-${i}`}>
                  <span className={`w-2.5 h-2.5 rounded-full ${g.farge}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-slate-800">{g.n}</span>
                      <span className="text-sm font-semibold text-slate-700 tabular-nums">{g.andel}%</span>
                    </div>
                    <div className="text-[11px] text-slate-500">{g.beskr}</div>
                    <div className="mt-1 h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${g.farge}`} style={{ width: `${g.andel * 2.5}%` }} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>
    </NerveShell>
    {valgtSegment && <MalgruppeSegmentDetaljDrawerOverlay record={valgtSegment} onClose={() => setValgtSegment(null)} />}
    {visBygger && <SegmentByggerOverlay onClose={() => setVisBygger(false)} />}
    </>
  );
}
