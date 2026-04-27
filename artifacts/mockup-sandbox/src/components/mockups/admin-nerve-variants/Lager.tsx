import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { LagerDetaljDrawerOverlay, LagerRecord } from "./LagerDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("lager");

type StockRow = {
  produkt: string;
  sku: string;
  beholdning: number;
  maks: number;
  lager: "Oslo" | "Bergen" | "Trondheim";
  hastighet: string;
  eta: string;
  kritisk: boolean;
};

const lavtLager: StockRow[] = [
  { produkt: "SPF50 Mineral",         sku: "RT-SP-080", beholdning: 12,  maks: 200, lager: "Oslo",      hastighet: "8 / dag",  eta: "om 4 dager",  kritisk: true  },
  { produkt: "After-Sun Balm",        sku: "RT-AS-150", beholdning: 28,  maks: 200, lager: "Bergen",    hastighet: "5 / dag",  eta: "om 6 dager",  kritisk: true  },
  { produkt: "Tan Eraser Mitt",       sku: "RT-TE-001", beholdning: 34,  maks: 150, lager: "Oslo",      hastighet: "3 / dag",  eta: "om 9 dager",  kritisk: false },
  { produkt: "Bronze Glow Drops Mini",sku: "RT-BG-015", beholdning: 42,  maks: 180, lager: "Trondheim", hastighet: "4 / dag",  eta: "om 8 dager",  kritisk: false },
  { produkt: "Solskin Oil Travel",    sku: "RT-SO-050", beholdning: 56,  maks: 220, lager: "Oslo",      hastighet: "6 / dag",  eta: "om 12 dager", kritisk: false },
  { produkt: "Tinted Moisturizer",    sku: "RT-TM-050", beholdning: 64,  maks: 180, lager: "Bergen",    hastighet: "4 / dag",  eta: "om 14 dager", kritisk: false },
  { produkt: "Spray Tan Original",    sku: "RT-ST-150", beholdning: 72,  maks: 240, lager: "Oslo",      hastighet: "7 / dag",  eta: "om 10 dager", kritisk: false },
  { produkt: "After-Sun Balm Refill", sku: "RT-AS-300", beholdning: 88,  maks: 200, lager: "Trondheim", hastighet: "3 / dag",  eta: "om 18 dager", kritisk: false },
];

type Supplier = {
  navn: string;
  skuer: number;
  ledetid: string;
  tone: "ok" | "warn" | "crit";
  status: string;
};

const leverandorer: Supplier[] = [
  { navn: "Anwar Distribution",    skuer: 24, ledetid: "4–6 dager",  tone: "ok",   status: "Aktiv"   },
  { navn: "Nordic Cosmetics AS",   skuer: 18, ledetid: "7–10 dager", tone: "ok",   status: "Aktiv"   },
  { navn: "Bergen Pakkeri",        skuer: 12, ledetid: "3–5 dager",  tone: "warn", status: "Forsink" },
  { navn: "PolarLab Sweden",       skuer: 22, ledetid: "8–12 dager", tone: "ok",   status: "Aktiv"   },
  { navn: "Oslo Beauty Imports",   skuer: 11, ledetid: "10–14 dager",tone: "crit", status: "Stoppet" },
];

const lagerverdi = [3.8, 3.85, 3.9, 3.92, 3.95, 4.0, 4.05, 4.1, 4.08, 4.12, 4.15, 4.18, 4.2, 4.18, 4.16, 4.14, 4.12, 4.1, 4.08, 4.06, 4.05, 4.08, 4.1, 4.12, 4.14, 4.15, 4.18, 4.2, 4.22, 4.2];
const dagLabels = ["1", "5", "10", "15", "20", "25", "30"];

export default function Lager() {
  const resolveLager = useCallback((id: string): LagerRecord | null => {
    const r = lavtLager.find((x) => x.sku === id);
    if (!r) return null;
    return { sku: r.sku, produkt: r.produkt, beholdning: r.beholdning, maks: r.maks, lager: r.lager, hastighet: r.hastighet, eta: r.eta, kritisk: r.kritisk };
  }, []);
  const [valgtLager, setValgtLager] = useOverlayParam<LagerRecord>("lager", resolveLager);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lager"]}
      pageTitle="Lager"
      pageSubtitle="Beholdning, etterforsyning og leverandører"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer-leverandor">↧ Importer fra leverandør</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-bestill-alle">+ Bestill alle kritiske</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Lager</div>
        <div className="text-sm text-slate-500 mt-0.5">87 SKUer i 3 lager — 12 under nivå, 3 utgått, 4 innkjøp venter.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALT SKUer"   value="87" sub="aktive varenummer" delta="uendret 30 d"   deltaTone="neutral" icon="▦" />
        <KpiCard accent={accent} label="LAVT NIVÅ"      value="12" sub="under påfyll-grense" delta="+3 siste uka" deltaTone="down"    icon="!" />
        <KpiCard accent={accent} label="UTGÅTT"         value="3"  sub="ute av sortiment"  delta="uendret 14 d"   deltaTone="neutral" icon="◯" />
        <KpiCard accent={accent} label="INNKJØP VENTER" value="4"  sub="bestilt, ikke mottatt" delta="-1 i dag"   deltaTone="up"      icon="↻" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK",  text: "SPF50 Mineral går tom på 36 timer",         sub: "Salgshastighet 8/dag, beholdning 12 — bestill umiddelbart fra Anwar Distribution.", onClick: goto("prod"), testId: "ai-lager-0" },
          { tone: "advarsel", label: "ADVARSEL", text: "Bergen Pakkeri har 4 dager forsinkelse",    sub: "Påvirker etterforsyning av 12 SKUer — vurder midlertidig flytting til Oslo-lager.", onClick: goto("rapport"), testId: "ai-lager-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Lavt lager" subtitle="8 av 12 SKUer under påfyll-grense" className="col-span-8">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Produkt</th>
                <th className="text-left">SKU</th>
                <th className="text-left">Beholdning</th>
                <th className="text-left">Lager</th>
                <th className="text-right">Hastighet</th>
                <th className="text-right">ETA</th>
                <th className="text-right"></th>
              </tr>
            </thead>
            <tbody>
              {lavtLager.map((r, i) => {
                const pct = Math.round((r.beholdning / r.maks) * 100);
                return (
                  <tr
                    key={i}
                    className={`border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 ${r.kritisk ? "bg-rose-50/40" : ""}`}
                    onClick={() => setValgtLager({ sku: r.sku, produkt: r.produkt, beholdning: r.beholdning, maks: r.maks, lager: r.lager, hastighet: r.hastighet, eta: r.eta, kritisk: r.kritisk }, r.sku)}
                    data-testid={`row-lager-${r.sku}`}
                  >
                    <td className="py-2.5 font-medium text-slate-800">{r.produkt}</td>
                    <td className="text-slate-500 text-xs">{r.sku}</td>
                    <td className="min-w-[120px]">
                      <div className="flex items-center gap-2">
                        <span className="text-xs tabular-nums text-slate-600 w-8">{r.beholdning}</span>
                        <div className="flex-1 h-1.5 bg-slate-100 rounded">
                          <div
                            className={`h-1.5 rounded ${r.kritisk ? "bg-rose-500" : "bg-amber-500"}`}
                            style={{ width: `${Math.max(pct, 4)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="text-slate-600 text-xs">{r.lager}</td>
                    <td className="text-right text-slate-500 text-xs tabular-nums">{r.hastighet}</td>
                    <td className="text-right text-xs">
                      <span className={r.kritisk ? "text-rose-600 font-medium" : "text-slate-500"}>{r.eta}</span>
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setValgtLager({ sku: r.sku, produkt: r.produkt, beholdning: r.beholdning, maks: r.maks, lager: r.lager, hastighet: r.hastighet, eta: r.eta, kritisk: r.kritisk }, r.sku); }}
                        className={`text-[11px] ${accent.text} font-medium hover:underline`}
                        data-testid={`btn-bestill-${r.sku}`}
                      >
                        Bestill →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title="Leverandører" subtitle="5 aktive leverandør-kontakter" className="col-span-4">
          <ul className="space-y-3">
            {leverandorer.map((l, i) => (
              <li key={i} className="flex items-start gap-3 pb-3 border-b border-slate-50 last:border-0 last:pb-0" data-testid={`row-leverandor-${i}`}>
                <div className={`w-8 h-8 rounded-md ${accent.soft} ${accent.text} grid place-items-center text-xs font-semibold shrink-0`}>
                  {l.navn.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{l.navn}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{l.skuer} SKUer · ledetid {l.ledetid}</div>
                </div>
                <StatusPill tone={l.tone}>{l.status}</StatusPill>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Lagerverdi" subtitle="Siste 30 dager — millioner NOK" className="col-span-12">
        <LineChart series={lagerverdi} color={accent.hex} labels={dagLabels} />
        <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
          <div>Lagerverdi i dag: <span className="font-semibold text-slate-800">kr 4,20 mill.</span></div>
          <div className="text-emerald-600">+10,5% vs første i måneden</div>
        </div>
      </Card>
    </NerveShell>
    {valgtLager && <LagerDetaljDrawerOverlay record={valgtLager} onClose={() => setValgtLager(null)} />}
    </>
  );
}
