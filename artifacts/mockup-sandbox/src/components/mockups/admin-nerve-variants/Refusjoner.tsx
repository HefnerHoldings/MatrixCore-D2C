import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, Donut, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { RefusjonsWizardOverlay, RefusjonRecord } from "./RefusjonsWizard";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("ref");

type Reason = "Skadet" | "Feil farge" | "Angret" | "Allergi" | "Feil størrelse";
const reasonChip: Record<Reason, string> = {
  "Skadet":         "bg-rose-50 text-rose-700",
  "Feil farge":     "bg-amber-50 text-amber-700",
  "Angret":         "bg-slate-100 text-slate-700",
  "Allergi":        "bg-violet-50 text-violet-700",
  "Feil størrelse": "bg-cyan-50 text-cyan-700",
};

type Status = "Mottatt" | "Inspeksjon" | "Godkjent" | "Refundert" | "Avvist";
const statusTone: Record<Status, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  "Mottatt":    "info",
  "Inspeksjon": "warn",
  "Godkjent":   "ok",
  "Refundert":  "neutral",
  "Avvist":     "crit",
};

type Restock = "På hyllen" | "Inspiseres" | "Kassert" | "Venter";

type RefRow = {
  id: string;
  ordre: string;
  kunde: string;
  produkt: string;
  arsak: Reason;
  belop: string;
  status: Status;
  restock: Restock;
};

const rader: RefRow[] = [
  { id: "RET-1042", ordre: "#4892", kunde: "Anna Bergersen",   produkt: "SPF50 Mineral",         arsak: "Skadet",         belop: "kr 489",   status: "Mottatt",    restock: "Inspiseres" },
  { id: "RET-1041", ordre: "#4890", kunde: "Marius Olsen",     produkt: "Self-Tan Mousse Light", arsak: "Feil farge",     belop: "kr 690",   status: "Inspeksjon", restock: "Inspiseres" },
  { id: "RET-1040", ordre: "#4886", kunde: "Solveig Eide",     produkt: "Bronze Glow Drops",     arsak: "Angret",         belop: "kr 990",   status: "Godkjent",   restock: "På hyllen"  },
  { id: "RET-1039", ordre: "#4884", kunde: "Henrik Vatn",      produkt: "After-Sun Balm",        arsak: "Allergi",        belop: "kr 489",   status: "Godkjent",   restock: "Kassert"    },
  { id: "RET-1038", ordre: "#4881", kunde: "Lars Pedersen",    produkt: "Tinted Moisturizer",    arsak: "Feil farge",     belop: "kr 590",   status: "Refundert",  restock: "På hyllen"  },
  { id: "RET-1037", ordre: "#4879", kunde: "Ingrid Halvorsen", produkt: "SPF50 Mineral",         arsak: "Skadet",         belop: "kr 489",   status: "Refundert",  restock: "Kassert"    },
  { id: "RET-1036", ordre: "#4877", kunde: "Kari Nordmann",    produkt: "Spray Tan Original",    arsak: "Angret",         belop: "kr 790",   status: "Refundert",  restock: "På hyllen"  },
  { id: "RET-1035", ordre: "#4874", kunde: "Marte Lie",        produkt: "Tan Eraser Mitt",       arsak: "Feil størrelse", belop: "kr 290",   status: "Refundert",  restock: "På hyllen"  },
  { id: "RET-1034", ordre: "#4870", kunde: "Jonas Strand",     produkt: "Solskin Oil Travel",    arsak: "Skadet",         belop: "kr 380",   status: "Avvist",     restock: "Venter"     },
  { id: "RET-1033", ordre: "#4868", kunde: "Camilla Berg",     produkt: "After-Sun Balm Refill", arsak: "Angret",         belop: "kr 320",   status: "Refundert",  restock: "På hyllen"  },
];

const arsakBars = [42, 28, 34, 12, 8];
const arsakLabels = ["Angret", "Skadet", "Feil farge", "Allergi", "Feil størr."];

const kategoriBars = [8.0, 4.2, 3.1, 2.6, 1.8, 1.2];
const kategoriLabels = ["SPF50", "Selvbruning", "After-sun", "Olje", "Mousse", "Mitt"];

const restockTone: Record<Restock, string> = {
  "På hyllen":   "text-emerald-600",
  "Inspiseres":  "text-amber-600",
  "Kassert":     "text-rose-600",
  "Venter":      "text-slate-500",
};

const filterChips: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",       count: 28, active: true },
  { label: "Mottatt",    count: 3 },
  { label: "Inspeksjon", count: 4 },
  { label: "Godkjent",   count: 6 },
  { label: "Refundert",  count: 14 },
  { label: "Avvist",     count: 1 },
];

export default function Refusjoner() {
  const resolveRefusjon = useCallback((id: string): RefusjonRecord | null => {
    if (id === "Ny") return { id: "Ny", ordre: "—", kunde: "Ikke valgt", belop: "kr 0" };
    const r = rader.find((x) => x.id === id);
    if (!r) return null;
    return { id: r.id, ordre: r.ordre, kunde: r.kunde, belop: r.belop };
  }, []);
  const [valgtRefusjon, setValgtRefusjon] = useOverlayParam<RefusjonRecord>("refusjon", resolveRefusjon);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Refusjoner"]}
      pageTitle="Refusjoner & returer"
      pageSubtitle="Behandle refusjons-saker og hold oversikt over returrater per produkt"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-csv">↧ Eksporter CSV</button>
          <button onClick={() => setValgtRefusjon({ id: "Ny", ordre: "—", kunde: "Ikke valgt", belop: "kr 0" }, "Ny")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-manual-refund">+ Manuell refusjon</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Refusjons-saker</div>
        <div className="text-sm text-slate-500 mt-0.5">3 åpne saker krever behandling · 18 saker behandlet siste 7 dager.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ÅPNE"                     value="3"        sub="venter behandling" delta="-2 vs i går"     deltaTone="up"   icon="↶" />
        <KpiCard accent={accent} label="BEHANDLET 7d"             value="18"       sub="snitt 2,6 / dag"   delta="+4 vs forrige uke" deltaTone="up"   icon="✓" />
        <KpiCard accent={accent} label="REFUNDERT-BELØP 30d"      value="28,4k"    sub="NOK · 2,1 % av salg" delta="+8 % MoM"        deltaTone="down" icon="$" />
        <KpiCard accent={accent} label="GJ.SNITT-BEHANDLINGSTID"  value="14 t"     sub="mål: under 24 t"   delta="-6 t denne uka"   deltaTone="up"   icon="◔" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ADVARSEL · KATALOG", text: "SPF50 Mineral har 8 % returrate siste 30 d — 4 ganger snittet på 2 %", sub: "Mønster: 6 av 12 returer flagget som «Skadet» — vurder forsterket emballasje.", onClick: goto("prod"), testId: "ai-ref-0" },
          { tone: "mulighet", label: "MULIGHET · DRIFT", text: "Restock 12 enheter venter inspeksjon — 4 t igjen før retur til hylle", sub: "Tildel inspeksjon til Henrik V. — ledig kapasitet i ettermiddag.", onClick: goto("rma"), testId: "ai-ref-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card title="Refusjons-saker" subtitle="Sortert etter nyeste først" className="col-span-12"
        action={
          <div className="flex gap-1.5 flex-wrap">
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
              <th className="text-left">Ordre</th>
              <th className="text-left">Kunde</th>
              <th className="text-left">Produkt</th>
              <th className="text-left">Årsak</th>
              <th className="text-right">Beløp</th>
              <th className="text-left pl-4">Status</th>
              <th className="text-left">Restock</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {rader.map((r) => (
              <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-refusjon-${r.id}`}>
                <td className="py-2.5 font-mono text-[12px] text-slate-700">{r.id}</td>
                <td className="font-medium text-slate-800 tabular-nums">{r.ordre}</td>
                <td className="text-slate-800">{r.kunde}</td>
                <td className="text-slate-700 text-[13px]">{r.produkt}</td>
                <td><span className={`text-[11px] font-medium px-2 py-0.5 rounded ${reasonChip[r.arsak]}`}>{r.arsak}</span></td>
                <td className="text-right font-semibold tabular-nums">{r.belop}</td>
                <td className="pl-4"><StatusPill tone={statusTone[r.status]}>{r.status}</StatusPill></td>
                <td className={`text-[12px] ${restockTone[r.restock]}`}>{r.restock}</td>
                <td className="text-right">
                  <button onClick={() => setValgtRefusjon({ id: r.id, ordre: r.ordre, kunde: r.kunde, belop: r.belop }, r.id)} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-${r.id}`}>Vis →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Årsak-fordeling" subtitle="Siste 30 dager" className="col-span-6">
          <div className="flex items-center gap-6">
            <Donut value={62} label="124" sub="RETURER 30D" color={accent.hex} />
            <ul className="flex-1 text-[12px] space-y-2">
              {[
                { c: "bg-slate-400",   l: "Angret",         v: 42 },
                { c: "bg-rose-500",    l: "Skadet",         v: 28 },
                { c: "bg-amber-500",   l: "Feil farge",     v: 34 },
                { c: "bg-violet-500",  l: "Allergi",        v: 12 },
                { c: "bg-cyan-500",    l: "Feil størrelse", v: 8  },
              ].map((s, i) => (
                <li key={i} className="flex items-center justify-between" data-testid={`legend-arsak-${i}`}>
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                  <span className="text-slate-500 tabular-nums">{s.v}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            <Bars data={arsakBars} color={accent.hex} labels={arsakLabels} height={80} />
          </div>
        </Card>

        <Card title="Refusjons-rate per produkt-kategori" subtitle="Prosent av solgte enheter siste 30 d" className="col-span-6">
          <Bars data={kategoriBars} color={accent.hex} labels={kategoriLabels} height={160} highlight={0} />
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Høyest rate: <span className="font-semibold text-rose-600">SPF50 — 8,0 %</span> · 4 ganger snittet på 2,0 %
          </div>
        </Card>
      </div>
    </NerveShell>
    {valgtRefusjon && <RefusjonsWizardOverlay record={valgtRefusjon} onClose={() => setValgtRefusjon(null)} />}
    </>
  );
}
