import { useCallback } from "react";
import { NerveShell, NavSection, KpiCard, Card, ACCENTS } from "./_shell";
import { KampanjeDetaljDrawerOverlay, KampanjeRecord } from "./KampanjeDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.pink;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "plass", label: "Markedsplassen", icon: <span>⌂</span>, dot: true },
    { id: "attr", label: "Attribusjon", icon: <span>≡</span> },
    { id: "rapport", label: "Rapporter", icon: <span>▤</span> },
  ]},
  { label: "KAMPANJER", items: [
    { id: "kamp", label: "Kampanjer", icon: <span>◎</span>, badge: 14 },
    { id: "ann", label: "Annonser", icon: <span>★</span>, badge: 87 },
    { id: "malg", label: "Målgrupper", icon: <span>◐</span>, active: true },
    { id: "studio", label: "Ad-creative-studio", icon: <span>✎</span>, badge: 12 },
  ]},
  { label: "KANALER", items: [
    { id: "meta", label: "Meta Ads", icon: <span>M</span> },
    { id: "google", label: "Google Ads", icon: <span>G</span> },
    { id: "epost", label: "E-post & flows", icon: <span>✉</span>, badge: 8 },
  ]},
];

type Kunde = { navn: string; clv: string; rfm: string; sist: string; ordre: number };

const kunder: Kunde[] = [
  { navn: "Anna Bergersen",   clv: "kr 12 480", rfm: "5/5/4", sist: "2t siden",   ordre: 8 },
  { navn: "Marius Olsen",     clv: "kr 9 240",  rfm: "5/5/5", sist: "1d siden",   ordre: 6 },
  { navn: "Solveig Eide",     clv: "kr 7 820",  rfm: "5/4/5", sist: "3d siden",   ordre: 5 },
  { navn: "Henrik Vatn",      clv: "kr 6 940",  rfm: "4/5/4", sist: "5d siden",   ordre: 4 },
  { navn: "Ingrid Halvorsen", clv: "kr 5 480",  rfm: "5/4/4", sist: "8d siden",   ordre: 4 },
  { navn: "Lars Pedersen",    clv: "kr 4 920",  rfm: "4/4/5", sist: "12d siden",  ordre: 3 },
  { navn: "Kari Nordmann",    clv: "kr 4 380",  rfm: "5/4/3", sist: "14d siden",  ordre: 3 },
  { navn: "Marte Lie",        clv: "kr 3 940",  rfm: "4/5/3", sist: "21d siden",  ordre: 3 },
];

const regler: string[] = [
  "Sist ordre < 30d",
  "AND Total > kr 2 000",
  "OR RFM = 5/5/5",
];

const kampanjer: { kode: string; navn: string }[] = [
  { kode: "VAR2026",     navn: "Vår-kampanje 2026" },
  { kode: "VELKOMST20",  navn: "Velkomstrabatt VIP" },
  { kode: "BRONZE-GLOW", navn: "Bronze Glow lansering" },
];

export default function SegmentDetalj() {
  const resolveKampanje = useCallback((id: string): KampanjeRecord | null => {
    const k = kampanjer.find((x) => x.kode === id);
    if (!k) return null;
    return { kode: k.kode, navn: k.navn };
  }, []);
  const [valgtKampanje, setValgtKampanje] = useOverlayParam<KampanjeRecord>("kampanje", resolveKampanje);
  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Målgrupper", "Lojale gjenkjøpere"]}
      pageTitle="Lojale gjenkjøpere"
      pageSubtitle="812 kunder — Oppdatert hver 1. time"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksport-segment">Eksport CSV ▤</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-segment">Rediger ✎</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-send-kampanje">Send kampanje</button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ANTALL"       value="812"      sub="kunder i segment" icon="◉" />
        <KpiCard accent={accent} label="CLV-SNITT"    value="kr 8 240" sub="livstidsverdi" icon="$" />
        <KpiCard accent={accent} label="ORDRE-SNITT"  value="4.2"      sub="ordre per kunde" icon="▣" />
        <KpiCard accent={accent} label="KONVERTERING" value="12.4 %"   sub="ved kampanje-utsendelse" icon="◐" />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Kunder i segmentet" subtitle="Sortert etter CLV — viser topp 8 av 812" className="col-span-9">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kunde</th>
                <th className="text-right">CLV</th>
                <th className="text-center">RFM</th>
                <th className="text-left pl-4">Sist kjøp</th>
                <th className="text-right">Ordre</th>
              </tr>
            </thead>
            <tbody>
              {kunder.map((k, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-segment-kunde-${i}`}>
                  <td className="py-2.5 text-slate-800 font-medium">{k.navn}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{k.clv}</td>
                  <td className="text-center tabular-nums text-slate-600 text-[12px]">{k.rfm}</td>
                  <td className="pl-4 text-slate-500 text-[12px]">{k.sist}</td>
                  <td className="text-right tabular-nums text-slate-600">{k.ordre}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="col-span-3 space-y-4" style={{ width: 320 }}>
          <Card title="Regler" subtitle="Definisjon av segmentet">
            <ul className="space-y-2 text-[12px]">
              {regler.map((r, i) => (
                <li key={i} className="font-mono bg-slate-50 border border-slate-200 rounded px-2.5 py-2 text-slate-700" data-testid={`regel-${i}`}>{r}</li>
              ))}
            </ul>
          </Card>

          <Card title="Brukt i kampanjer">
            <ul className="space-y-2 text-[12px]">
              {kampanjer.map((k, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => setValgtKampanje({ kode: k.kode, navn: k.navn }, k.kode)}
                    className="w-full flex items-center justify-between border border-slate-200 rounded px-2.5 py-2 hover:border-slate-300 hover:bg-slate-50 text-left"
                    data-testid={`kampanje-${k.kode}`}
                  >
                    <div>
                      <div className="font-mono text-[11px] text-slate-800">{k.kode}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{k.navn}</div>
                    </div>
                    <span className={`${accent.text} text-[11px] font-medium`}>→</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
    {valgtKampanje && <KampanjeDetaljDrawerOverlay record={valgtKampanje} onClose={() => setValgtKampanje(null)} />}
    </>
  );
}
