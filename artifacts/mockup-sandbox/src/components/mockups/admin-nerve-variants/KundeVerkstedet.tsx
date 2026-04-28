import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Donut, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { Kunde360DrawerOverlay, KundeRecord } from "./Kunde360Drawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("kunder");

const nyeKunder = [12, 18, 24, 22, 28, 35, 31, 42, 38, 48, 52, 61];
const mnd = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];

const toppKunder = [
  { n: "Ingrid Halvorsen", i: "IH", s: "VIP", o: 38, ltv: "84 200", aov: "2 215", sist: "2 d", t: [10,12,14,18,22,24,28], col: "ok" },
  { n: "Kristian Berg", i: "KB", s: "VIP", o: 32, ltv: "71 800", aov: "2 244", sist: "5 d", t: [22,20,18,22,24,26,28], col: "ok" },
  { n: "Maja Solheim", i: "MS", s: "Loyal", o: 24, ltv: "48 350", aov: "2 014", sist: "1 d", t: [8,10,14,18,22,26,30], col: "ok" },
  { n: "Petter Lien", i: "PL", s: "Loyal", o: 19, ltv: "32 600", aov: "1 716", sist: "12 d", t: [18,16,14,16,12,10,12], col: "warn" },
  { n: "Eskild Knutsen", i: "EK", s: "Risiko", o: 14, ltv: "28 400", aov: "2 028", sist: "94 d", t: [22,18,14,10,8,6,4], col: "crit" },
  { n: "Sara Nguyen", i: "SN", s: "Ny", o: 3, ltv: "5 850", aov: "1 950", sist: "3 d", t: [0,0,0,2,3,3,3], col: "info" },
];

export default function KundeVerkstedet() {
  const resolveKunde = useCallback((id: string): KundeRecord | null => {
    if (id === "nytt-segment") return { id: "nytt-segment", navn: "Nytt segment", initialer: "++", segment: "Segment-bygger" };
    const r = toppKunder.find((x) => x.i === id);
    if (!r) return null;
    return { id: r.i, navn: r.n, initialer: r.i, segment: r.s };
  }, []);
  const [valgtKunde, setValgtKunde] = useOverlayParam<KundeRecord>("kunde", resolveKunde);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Kundeverksted", "Hovedoversikt"]}
      pageTitle="Kundeverkstedet"
      pageSubtitle="Kunder, lojalitet og ordreoppfølging — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">↧ Eksporter</button>
          <button onClick={() => setValgtKunde({ id: "nytt-segment", navn: "Nytt segment", initialer: "++", segment: "Segment-bygger" }, "nytt-segment")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-segment">◎ Bygg segment</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Kundeporteføljen</div>
        <div className="text-sm text-slate-500 mt-0.5">1 432 aktive kunder, 24 åpne ordre, 12 ventende henvendelser.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KUNDER" value="1 432" sub="siste 12 mnd" delta="+8% mnd-over-mnd" deltaTone="up" icon="◉"
          onClick={goto("loyal")} testId="kpi-aktive-kunder" />
        <KpiCard accent={accent} label="NYE I DAG" value="42" sub="14 fra kampanje" delta="+12 vs snitt" deltaTone="up" icon="+"
          onClick={goto("loyal")} testId="kpi-nye-kunder" />
        <KpiCard accent={accent} label="GJ.SNITT NPS" value="68" sub="«Promoters»: 71%" delta="+3 denne mnd" deltaTone="up" icon="★"
          onClick={goto("anm")} testId="kpi-nps" />
        <KpiCard accent={accent} label="ÅPNE ORDRE" value="24" sub="3 forsinket" delta="-2 vs i går" deltaTone="up" icon="▤"
          onClick={goto("ordre")} testId="kpi-aapne-ordre" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk", label: "KRITISK", text: "12 VIP-kunder har ikke kjøpt på 90+ dager", sub: "Anbefaler personlig win-back e-post med 15% kode innen kvelden.",
            onClick: goto("loyal"), testId: "ai-insight-vip-winback" },
          { tone: "mulighet", label: "MULIGHET", text: "RFM-segment «Steady regulars» klar for cross-sell", sub: "After-sun + balm bundle har 34% relevans-treff.",
            onClick: goto("seg"), testId: "ai-insight-rfm-segment" },
          { tone: "advarsel", label: "ADVARSEL", text: "Negativ trend i NPS for ordrer >5 dager frakt", sub: "Vurder skifte fra Bring til PostNord på Vestlandet.",
            onClick: goto("anm"), testId: "ai-insight-nps-frakt" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="Topp-kunder denne måneden" subtitle="Etter livstidsverdi (LTV)" className="col-span-2"
          action={<div className="flex gap-1 text-[11px]"><span className={`px-2 py-0.5 rounded-full ${accent.soft} ${accent.text}`}>LTV</span><span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Frekvens</span><span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Recency</span></div>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kunde</th>
                <th className="text-left">Segment</th>
                <th className="text-right">Ordre</th>
                <th className="text-right">LTV</th>
                <th className="text-right">Snitt-ordre</th>
                <th className="text-right">Sist</th>
                <th className="text-right">Trend</th>
              </tr>
            </thead>
            <tbody>
              {toppKunder.map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60" onClick={() => setValgtKunde({ id: r.i, navn: r.n, initialer: r.i, segment: r.s }, r.i)} data-testid={`row-kunde-${r.i}`}>
                  <td className="py-2.5">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{r.i}</div>
                      <span className="font-medium text-slate-800">{r.n}</span>
                    </div>
                  </td>
                  <td><StatusPill tone={r.col as any}>{r.s}</StatusPill></td>
                  <td className="text-right tabular-nums">{r.o}</td>
                  <td className="text-right font-semibold tabular-nums">{r.ltv}</td>
                  <td className="text-right tabular-nums text-slate-500">{r.aov}</td>
                  <td className="text-right text-slate-500">{r.sist}</td>
                  <td className="text-right"><div className="inline-block"><Sparkline data={r.t} color={accent.hex} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="space-y-4">
          <Card title="RFM-fordeling" subtitle="1 432 aktive kunder">
            <div className="flex justify-center"><Donut value={71} label="71%" sub="LØNNSOMME" color={accent.hex} /></div>
            <ul className="text-[12px] mt-3 space-y-1.5">
              {[
                { c: "bg-emerald-500", l: "VIP", v: "84" },
                { c: accent.bg, l: "Loyal", v: "456" },
                { c: "bg-amber-500", l: "Steady", v: "612" },
                { c: "bg-rose-500", l: "Risiko", v: "187" },
                { c: "bg-slate-300", l: "Tapt", v: "93" },
              ].map((s, i) => (
                <li key={i} className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                  <span className="text-slate-500 tabular-nums">{s.v}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Nye kunder" subtitle="Siste 12 måneder" className="col-span-2">
          <LineChart series={nyeKunder} color={accent.hex} labels={mnd} />
        </Card>
        <Card title="Åpne ordre — status nå" subtitle="24 ordre i pipeline">
          <ul className="space-y-3">
            {[
              { stage: "Mottatt", n: 6, c: "bg-slate-400" },
              { stage: "Plukk", n: 9, c: accent.bg },
              { stage: "Pakking", n: 6, c: "bg-amber-500" },
              { stage: "Klar henting", n: 3, c: "bg-emerald-500" },
              { stage: "Forsinket", n: 3, c: "bg-rose-500" },
            ].map((s, i) => (
              <li key={i} className="flex items-center gap-3">
                <span className={`w-1.5 h-8 rounded ${s.c}`} />
                <span className="flex-1 text-sm">{s.stage}</span>
                <span className="font-semibold tabular-nums">{s.n}</span>
              </li>
            ))}
          </ul>
          <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            Sendt siste 24 t: <span className="font-semibold text-slate-800">156</span>
          </div>
        </Card>
      </div>

      {/* Henvendelser */}
      <Card title="Åpne henvendelser" subtitle="Sortert etter prioritet" action={<button className={`text-[11px] ${accent.text}`}>Se alle 12 →</button>}>
        <div className="grid grid-cols-3 gap-3">
          {[
            { p: "Høy", k: "Petter L.", s: "Pakke ikke mottatt — 8 dager", a: "Ordre #4108", tone: "crit", time: "27 min siden" },
            { p: "Middels", k: "Sara N.", s: "Spør om størrelse på Spray Tan", a: "Produktspørsmål", tone: "warn", time: "1 t siden" },
            { p: "Lav", k: "Maja S.", s: "Vil endre leveringsadresse", a: "Ordre #4124", tone: "info", time: "3 t siden" },
          ].map((h, i) => (
            <div key={i} className="border border-slate-200 rounded-md p-3">
              <div className="flex items-center justify-between mb-2">
                <StatusPill tone={h.tone as any}>{h.p}</StatusPill>
                <span className="text-[10px] text-slate-400">{h.time}</span>
              </div>
              <div className="font-medium text-sm text-slate-800">{h.k}</div>
              <div className="text-[12px] text-slate-600 mt-1 leading-snug">{h.s}</div>
              <div className="text-[10px] text-slate-400 mt-2">{h.a}</div>
            </div>
          ))}
        </div>
      </Card>
    </NerveShell>
    {valgtKunde && <Kunde360DrawerOverlay record={valgtKunde} onClose={() => setValgtKunde(null)} />}
    </>
  );
}
