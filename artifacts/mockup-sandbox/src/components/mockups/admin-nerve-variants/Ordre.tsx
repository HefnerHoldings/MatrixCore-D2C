import { useCallback, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Donut, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { NyOrdreModalOverlay } from "./NyOrdreModal";
import { OrdreDetaljDrawerOverlay, OrdreRecord } from "./OrdreDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("ordre");

const ordrePerTime = [3, 2, 1, 1, 0, 1, 2, 4, 6, 9, 12, 14, 16, 18, 17, 15, 14, 12, 10, 8, 7, 5, 4, 3];
const timeLabels = ["00", "02", "04", "06", "08", "10", "12", "14", "16", "18", "20", "22"];

type OrderRow = {
  id: string;
  tid: string;
  kunde: string;
  linjer: string;
  belop: string;
  status: "Ny" | "Behandles" | "Sendt" | "Levert" | "Returnert";
  plattform: "S" | "W";
};

const orders: OrderRow[] = [
  { id: "#4892", tid: "for 2 min",  kunde: "Anna Bergersen",   linjer: "3 produkter", belop: "kr 1 240", status: "Ny",        plattform: "S" },
  { id: "#4891", tid: "for 8 min",  kunde: "Marius Olsen",     linjer: "2 produkter", belop: "kr 689",   status: "Ny",        plattform: "S" },
  { id: "#4890", tid: "for 14 min", kunde: "Ingrid Halvorsen", linjer: "5 produkter", belop: "kr 2 480", status: "Behandles", plattform: "S" },
  { id: "#4889", tid: "for 22 min", kunde: "Lars Pedersen",    linjer: "1 produkt",   belop: "kr 489",   status: "Behandles", plattform: "W" },
  { id: "#4888", tid: "for 31 min", kunde: "Kari Nordmann",    linjer: "4 produkter", belop: "kr 1 890", status: "Behandles", plattform: "S" },
  { id: "#4887", tid: "for 48 min", kunde: "Solveig Eide",     linjer: "2 produkter", belop: "kr 990",   status: "Sendt",     plattform: "S" },
  { id: "#4886", tid: "for 1 t",    kunde: "Henrik Vatn",      linjer: "3 produkter", belop: "kr 1 470", status: "Sendt",     plattform: "S" },
  { id: "#4885", tid: "for 2 t",    kunde: "Marte Lie",        linjer: "1 produkt",   belop: "kr 690",   status: "Sendt",     plattform: "W" },
  { id: "#4884", tid: "for 3 t",    kunde: "Jonas Strand",     linjer: "2 produkter", belop: "kr 1 180", status: "Levert",    plattform: "S" },
  { id: "#4883", tid: "for 5 t",    kunde: "Camilla Berg",     linjer: "4 produkter", belop: "kr 2 010", status: "Returnert", plattform: "S" },
];

function statusTone(s: OrderRow["status"]): "info" | "warn" | "ok" | "neutral" | "crit" {
  switch (s) {
    case "Ny":        return "info";
    case "Behandles": return "warn";
    case "Sendt":     return "ok";
    case "Levert":    return "neutral";
    case "Returnert": return "crit";
  }
}

const filterChips: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",      count: 24, active: true },
  { label: "Ny",        count: 8 },
  { label: "Behandles", count: 12 },
  { label: "Sendt",     count: 4 },
];

export default function Ordre() {
  const [showNyOrdre, setShowNyOrdre] = useState(false);
  const resolveOrdre = useCallback((id: string): OrdreRecord | null => {
    const o = orders.find((x) => x.id.replace("#", "") === id);
    if (!o) return null;
    return { id: o.id, kunde: o.kunde, tid: o.tid, belop: o.belop, status: o.status };
  }, []);
  const [valgtOrdre, setValgtOrdre] = useOverlayParam<OrdreRecord>("ordre", resolveOrdre);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Ordre"]}
      pageTitle="Ordre"
      pageSubtitle="Alle ordre — siste 24 timer"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-csv">↧ Eksporter CSV</button>
          <button onClick={() => setShowNyOrdre(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-ordre">+ Ny manuell ordre</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Ordre</div>
        <div className="text-sm text-slate-500 mt-0.5">24 åpne ordre, 18 under behandling, 6 klare for plukk.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ÅPNE"                  value="24" sub="ikke ferdig pakket" delta="+4 vs i går"     deltaTone="up"   icon="$" />
        <KpiCard accent={accent} label="BEHANDLES"             value="18" sub="hos lager nå"        delta="+2 siste time"   deltaTone="up"   icon="↻" />
        <KpiCard accent={accent} label="KLAR FOR PLUKK"        value="6"  sub="venter på plukker"   delta="-3 vs snitt"     deltaTone="down" icon="▦" />
        <KpiCard accent={accent} label="SENT-LEVERANSE-RISIKO" value="3"  sub="over 48 t i pipeline" delta="+1 siste time"  deltaTone="down" icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ADVARSEL", text: "3 ordre over 48 timer i Behandles-status", sub: "Ordrer #4884, #4883 og #4881 venter på lager-bekreftelse fra Bergen.", onClick: goto("lager"), testId: "ai-ordre-0" },
          { tone: "mulighet", label: "MULIGHET", text: "Topp-time i dag: 14:00 med 18 ordre/time",  sub: "Vurder å skalere lager-bemanning kl. 13–15 for raskere flyt.", onClick: goto("lager"), testId: "ai-ordre-1" },
        ]}
      />

      <Card title="Ordre — siste 24 t" subtitle="Sortert etter nyeste først" className="col-span-12"
        action={
          <div className="flex gap-1.5">
            {filterChips.map((c, i) => (
              <button
                key={i}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-filter-${c.label.toLowerCase()}`}
              >
                {c.label} ({c.count})
              </button>
            ))}
          </div>
        }
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">#</th>
              <th className="text-left">Tid</th>
              <th className="text-left">Kunde</th>
              <th className="text-left">Linjer</th>
              <th className="text-right">Beløp</th>
              <th className="text-left pl-4">Status</th>
              <th className="text-center">Plattform</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-b border-slate-50 last:border-0" data-testid={`row-ordre-${o.id.replace("#", "")}`}>
                <td className="py-2.5 font-medium text-slate-800 tabular-nums">{o.id}</td>
                <td className="text-slate-500 text-xs">{o.tid}</td>
                <td className="text-slate-800">{o.kunde}</td>
                <td className="text-slate-500 text-xs">{o.linjer}</td>
                <td className="text-right font-semibold tabular-nums">{o.belop}</td>
                <td className="pl-4"><StatusPill tone={statusTone(o.status)}>{o.status}</StatusPill></td>
                <td className="text-center">
                  <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${o.plattform === "S" ? "bg-[#95BF47]" : "bg-[#7F54B3]"}`}>{o.plattform}</span>
                </td>
                <td className="text-right">
                  <button onClick={() => setValgtOrdre({ id: o.id, kunde: o.kunde, tid: o.tid, belop: o.belop, status: o.status }, o.id.replace("#", ""))} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-${o.id.replace("#", "")}`}>Vis →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Ordre per time" subtitle="Siste 24 timer" className="col-span-6">
          <LineChart series={ordrePerTime} color={accent.hex} labels={timeLabels} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Total siste 24 t: <span className="font-semibold text-slate-800">187</span></div>
            <div className="text-emerald-600">+8% vs forrige døgn</div>
          </div>
        </Card>

        <Card title="Status-fordeling" subtitle="Alle åpne ordre" className="col-span-6">
          <div className="flex items-center gap-6">
            <Donut value={75} label="24" sub="ÅPNE ORDRE" color={accent.hex} />
            <ul className="flex-1 text-[12px] space-y-2">
              {[
                { c: "bg-blue-500",    l: "Ny",        v: 8 },
                { c: "bg-amber-500",   l: "Behandles", v: 12 },
                { c: "bg-emerald-500", l: "Sendt",     v: 4 },
                { c: "bg-slate-300",   l: "Levert",    v: 38 },
                { c: "bg-rose-500",    l: "Returnert", v: 2 },
              ].map((s, i) => (
                <li key={i} className="flex items-center justify-between">
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                  <span className="text-slate-500 tabular-nums">{s.v}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </NerveShell>
    {showNyOrdre && <NyOrdreModalOverlay onClose={() => setShowNyOrdre(false)} />}
    {valgtOrdre && <OrdreDetaljDrawerOverlay record={valgtOrdre} onClose={() => setValgtOrdre(null)} />}
    </>
  );
}
