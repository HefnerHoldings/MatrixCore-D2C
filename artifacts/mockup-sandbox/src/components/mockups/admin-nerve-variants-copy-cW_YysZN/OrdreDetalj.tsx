import { Link } from "wouter";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("ordre");

type Linje = { navn: string; ant: number; pris: string; sum: string };

const linjer: Linje[] = [
  { navn: "Self-Tan Mousse Light", ant: 2, pris: "kr 349", sum: "kr 698" },
  { navn: "Bronze Glow Drops",     ant: 1, pris: "kr 349", sum: "kr 349" },
  { navn: "After-Sun Balm",        ant: 1, pris: "kr 269", sum: "kr 269" },
];

type Steg = { navn: string; tid: string; ferdig: boolean };
const steg: Steg[] = [
  { navn: "Mottatt",  tid: "14:23", ferdig: true  },
  { navn: "Betalt",   tid: "14:24", ferdig: true  },
  { navn: "Plukket",  tid: "15:02", ferdig: true  },
  { navn: "Sendt",    tid: "—",     ferdig: false },
  { navn: "Levert",   tid: "—",     ferdig: false },
];

export default function OrdreDetalj() {
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Ordre", "RT-10847"]}
      pageTitle="Ordre #RT-10847"
      pageSubtitle="Anna Bergersen — 24 apr 2026 14:23"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-refunder-ordre">Refunder ↶</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-paa-nytt">Send på nytt</button>
          <Link href="/admin/p/KvitteringMal?ordre=RT-10847" className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-print-kvittering">Print kvittering ▤</Link>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALSUM"      value="kr 1 890" sub="inkl. mva" icon="$" />
        <KpiCard accent={accent} label="MARGIN"        value="42 %"     sub="kr 794 brutto" icon="◐" />
        <KpiCard accent={accent} label="RABATT"        value="0 %"      sub="ingen kode brukt" icon="%" />
        <KpiCard accent={accent} label="LEVERINGSTID"  value="2d"       sub="estimert til kunde" icon="◔" />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-9 space-y-4">
          <Card title="Produktlinjer" subtitle="3 produkter — frakt med Posten servicepakke">
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Produkt</th>
                  <th className="text-right">Antall</th>
                  <th className="text-right">Stk-pris</th>
                  <th className="text-right">Sum</th>
                </tr>
              </thead>
              <tbody>
                {(linjer ?? []).map((l, i) => (
                  <tr key={i} className="border-b border-slate-50" data-testid={`row-linje-${i}`}>
                    <td className="py-2.5 text-slate-800">{l.navn}</td>
                    <td className="text-right tabular-nums text-slate-600">{l.ant} stk</td>
                    <td className="text-right tabular-nums text-slate-600">{l.pris}</td>
                    <td className="text-right tabular-nums font-medium text-slate-800">{l.sum}</td>
                  </tr>
                ))}
                <tr className="border-b border-slate-50">
                  <td className="py-2.5 text-slate-500 text-[12px]" colSpan={3}>Frakt — Posten servicepakke</td>
                  <td className="text-right tabular-nums text-slate-600">kr 79</td>
                </tr>
                <tr>
                  <td className="py-2.5 text-slate-900 font-semibold" colSpan={3}>Total</td>
                  <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-ordre-total">kr 1 890</td>
                </tr>
              </tbody>
            </table>
          </Card>

          <Card title="Tidslinje" subtitle="Status-oppdateringer for ordren">
            <ol className="flex items-center justify-between gap-2">
              {(steg ?? []).map((s, i) => (
                <li key={i} className="flex-1 text-center" data-testid={`step-tidslinje-${i}`}>
                  <div className={`mx-auto w-8 h-8 rounded-full grid place-items-center text-[12px] font-semibold ${s.ferdig ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-400 border border-slate-200"}`}>
                    {s.ferdig ? "✓" : i + 1}
                  </div>
                  <div className="text-[12px] font-medium text-slate-800 mt-1.5">{s.navn}</div>
                  <div className="text-[10px] text-slate-500 tabular-nums">{s.tid}</div>
                  {i < steg.length - 1 && (
                    <div className={`mt-2 h-0.5 ${s.ferdig ? "bg-emerald-300" : "bg-slate-100"}`} />
                  )}
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="col-span-3 space-y-4" style={{ width: 320 }}>
          <Card title="Kunde">
            <div className="space-y-1.5 text-[12px]">
              <div className="font-semibold text-slate-900 text-sm">Anna Bergersen</div>
              <div className="text-slate-500">VIP — Oslo</div>
              <div className="flex justify-between pt-2 border-t border-slate-100"><span className="text-slate-500">CLV</span><span className="font-medium tabular-nums">kr 12 480</span></div>
              <div className="flex justify-between"><span className="text-slate-500">RFM</span><span className="font-medium tabular-nums">5/5/4</span></div>
              <button className={`mt-3 text-[11px] ${accent.text} font-medium hover:underline`} data-testid="btn-aapne-kunde">Åpne kunde →</button>
            </div>
          </Card>

          <Card title="Betaling">
            <div className="space-y-1.5 text-[12px]">
              <div className="flex justify-between"><span className="text-slate-500">Metode</span><span className="font-medium">Vipps</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Transaksjon</span><span className="font-mono text-[11px]" data-testid="text-transaksjon-id">vp-2026-04-24-a8c1</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Status</span><span className="text-emerald-600 font-medium">Betalt</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Beløp</span><span className="font-medium tabular-nums">kr 1 890</span></div>
            </div>
          </Card>

          <Card title="Levering">
            <div className="space-y-1.5 text-[12px]">
              <div className="text-slate-800 font-medium">Anna Bergersen</div>
              <div className="text-slate-600">Storgata 12</div>
              <div className="text-slate-600">0184 Oslo</div>
              <div className="flex justify-between pt-2 border-t border-slate-100"><span className="text-slate-500">Speditør</span><span className="font-medium">Posten servicepakke</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Sporing</span><span className="font-mono text-[11px]" data-testid="text-sporing-nr">RT089421042026NO</span></div>
            </div>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
