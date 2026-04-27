import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Donut, Sparkline, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("rma");

type Arsak = "Feil-størrelse" | "Defekt" | "Ombestemt" | "Aldri-mottatt" | "Annet";
const arsakChip: Record<Arsak, string> = {
  "Feil-størrelse": "bg-cyan-50 text-cyan-700",
  "Defekt":         "bg-rose-50 text-rose-700",
  "Ombestemt":      "bg-slate-100 text-slate-700",
  "Aldri-mottatt":  "bg-amber-50 text-amber-700",
  "Annet":          "bg-violet-50 text-violet-700",
};

type SporingsStatus = "Forespurt" | "Etikett-sendt" | "Returnert" | "Mottatt" | "Refundert";
const sporingsTone: Record<SporingsStatus, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  "Forespurt":     "info",
  "Etikett-sendt": "warn",
  "Returnert":     "warn",
  "Mottatt":       "ok",
  "Refundert":     "neutral",
};

type RmaRow = {
  id: string;
  ordre: string;
  kunde: string;
  produkt: string;
  arsak: Arsak;
  belop: string;
  status: SporingsStatus;
  ai: string;
};

const rmaSaker: RmaRow[] = [
  { id: "RMA-2041", ordre: "#4892", kunde: "Anna Bergersen",   produkt: "Self-Tan Mousse Light",  arsak: "Defekt",         belop: "kr 690",   status: "Forespurt",     ai: "Godkjenn — batch B-2412 har avvik" },
  { id: "RMA-2040", ordre: "#4890", kunde: "Marius Olsen",     produkt: "Bronze Glow Drops",      arsak: "Feil-størrelse", belop: "kr 489",   status: "Etikett-sendt", ai: "Tilby bytte med 30ml-versjon" },
  { id: "RMA-2039", ordre: "#4886", kunde: "Solveig Eide",     produkt: "Express Bronze Tan",     arsak: "Ombestemt",      belop: "kr 990",   status: "Returnert",     ai: "Auto-godkjenn — under terskel" },
  { id: "RMA-2038", ordre: "#4884", kunde: "Henrik Vatn",      produkt: "Self-Tan Mousse Light",  arsak: "Defekt",         belop: "kr 690",   status: "Mottatt",       ai: "Godkjenn — batch B-2412" },
  { id: "RMA-2037", ordre: "#4881", kunde: "Lars Pedersen",    produkt: "Bronze Glow Drops",      arsak: "Aldri-mottatt",  belop: "kr 489",   status: "Forespurt",     ai: "Eskaler — sjekk mot PostNord-spor" },
  { id: "RMA-2036", ordre: "#4877", kunde: "Ingrid Halvorsen", produkt: "Express Bronze Tan",     arsak: "Defekt",         belop: "kr 990",   status: "Refundert",     ai: "Behandlet" },
  { id: "RMA-2035", ordre: "#4874", kunde: "Kari Nordmann",    produkt: "Self-Tan Mousse Light",  arsak: "Ombestemt",      belop: "kr 690",   status: "Refundert",     ai: "Behandlet" },
  { id: "RMA-2034", ordre: "#4870", kunde: "Marte Lie",        produkt: "Bronze Glow Drops",      arsak: "Feil-størrelse", belop: "kr 489",   status: "Refundert",     ai: "Behandlet" },
];

const arsakSegments = [
  { c: "bg-cyan-500",   l: "Feil-størrelse", v: 38 },
  { c: "bg-rose-500",   l: "Defekt",         v: 22 },
  { c: "bg-slate-400",  l: "Ombestemt",      v: 18 },
  { c: "bg-amber-500",  l: "Aldri-mottatt",  v: 12 },
  { c: "bg-violet-500", l: "Annet",          v: 10 },
];

const produkter = [
  { navn: "Self-Tan Mousse Light", solgt: 482, ret: 58, rate: 12.0, trend: [3,4,6,8,10,12,12], flagg: true },
  { navn: "Bronze Glow Drops",     solgt: 318, ret: 14, rate: 4.4,  trend: [4,5,4,5,4,5,4],     flagg: false },
  { navn: "Express Bronze Tan",    solgt: 256, ret: 11, rate: 4.3,  trend: [5,4,5,4,5,4,4],     flagg: false },
  { navn: "After-Sun Balm",        solgt: 198, ret: 6,  rate: 3.0,  trend: [3,3,3,4,3,3,3],     flagg: false },
  { navn: "Tan Eraser Mitt",       solgt: 142, ret: 4,  rate: 2.8,  trend: [3,2,3,2,3,2,2],     flagg: false },
  { navn: "Tinted Moisturizer",    solgt: 124, ret: 3,  rate: 2.4,  trend: [2,2,2,3,2,2,2],     flagg: false },
];

const policyToggles = [
  { label: "Auto-godkjenn under kr 500",                     paa: true,  desc: "Lave-risiko refusjoner ferdigbehandles uten manuell sjekk." },
  { label: "Krev bilde-bevis for defekt",                    paa: true,  desc: "Kunde må laste opp minst ett bilde før RMA-saken kan opprettes." },
  { label: "Auto-send retur-etikett (PostNord)",             paa: true,  desc: "PostNord-etikett genereres og sendes på e-post når RMA godkjennes." },
  { label: "Refunder ved mottak",                            paa: false, desc: "Pengene returneres så snart pakken er skannet inn på lager." },
  { label: "Bytte-kupong i stedet for refusjon",             paa: false, desc: "Tilby kupong med +10% bonus før refusjon utbetales." },
  { label: "Begrens til 30 dager fra kjøp",                  paa: true,  desc: "Hindrer at gamle ordre åpner nye RMA-saker." },
];

export default function Returbehandling() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Returbehandling"]}
      pageTitle="Returbehandling"
      pageSubtitle="RMA-flow fra forespørsel til refusjon — Vipps og Klarna"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-rma">↗ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-rma">+ Ny RMA-sak</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">RMA-oversikt</div>
        <div className="text-sm text-slate-500 mt-0.5">7 åpne RMA-saker · snitt 2,1 dager fra forespørsel til refusjon.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ÅPNE RMA-SAKER"        value="7"          sub="3 venter inspeksjon"  delta="-2 vs i går"      deltaTone="up"   icon="↶" />
        <KpiCard accent={accent} label="RETUR-RATE"            value="4,2 %"      sub="snitt siste 30 d"     delta="+0,4 % MoM"       deltaTone="down" icon="↘" />
        <KpiCard accent={accent} label="SNITT-BEHANDLINGSTID"  value="2,1 dager"  sub="mål: under 3 dager"   delta="-0,4 d denne uka" deltaTone="up"   icon="◔" />
        <KpiCard accent={accent} label="REFUNDERT 7d"          value="kr 18 400"  sub="14 saker fullført"    delta="+kr 4 200 vs uka" deltaTone="down" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK · KATALOG", text: "Batch B-2412 av Self-Tan Mousse Light har 12% retur-rate — over 3x normalt", sub: "Stopp salg på batchen og varsle leverandør Solskinn Lab innen kvelden.", onClick: goto("prod"), testId: "ai-rma-0" },
          { tone: "mulighet", label: "MULIGHET · DRIFT", text: "Auto-godkjenn returer under kr 500 ville spart 6 t/uke for KS-team", sub: "57 av 124 saker siste 30 d kvalifiserer — risiko-modell viser 0,3% feilrate.", onClick: goto("rapport"), testId: "ai-rma-1" },
          { tone: "advarsel", label: "INFO · MARKED",    text: "Returer fra royal-tan.se økte 18% etter siste batch-leveranse", sub: "Sjekk om svenske Klarna-policy har påvirket forventninger til frakt-frist.", onClick: goto("rapport"), testId: "ai-rma-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Aktive RMA-saker" subtitle="7 åpne — sortert nyeste først" className="col-span-7">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">RMA</th>
                <th className="text-left">Ordre</th>
                <th className="text-left">Kunde</th>
                <th className="text-left">Produkt</th>
                <th className="text-left">Årsak</th>
                <th className="text-right">Beløp</th>
                <th className="text-left pl-4">Sporing</th>
                <th className="text-left pl-3">AI-anbefaling</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {rmaSaker.map((r) => (
                <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-rma-${r.id}`}>
                  <td className="py-2.5 font-mono text-[12px] text-slate-700">{r.id}</td>
                  <td className="font-medium text-slate-800 tabular-nums">{r.ordre}</td>
                  <td className="text-slate-800 text-[13px]">{r.kunde}</td>
                  <td className="text-slate-700 text-[12px]">{r.produkt}</td>
                  <td><span className={`text-[11px] font-medium px-2 py-0.5 rounded ${arsakChip[r.arsak]}`}>{r.arsak}</span></td>
                  <td className="text-right font-semibold tabular-nums">{r.belop}</td>
                  <td className="pl-4"><StatusPill tone={sporingsTone[r.status]}>{r.status}</StatusPill></td>
                  <td className="pl-3 text-[11px] text-slate-500 max-w-[180px] truncate">{r.ai}</td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-behandle-${r.id}`}>Behandle →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Retur-årsaker siste 30d" subtitle="124 saker totalt" className="col-span-5">
          <div className="flex items-center gap-6">
            <Donut value={62} label="124" sub="RETURER 30D" color={accent.hex} />
            <ul className="flex-1 text-[12px] space-y-2">
              {arsakSegments.map((s, i) => (
                <li key={i} className="flex items-center justify-between" data-testid={`legend-arsak-${i}`}>
                  <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                  <span className="text-slate-500 tabular-nums">{s.v} %</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Topp-årsak: <span className="font-semibold text-cyan-700">Feil-størrelse — 38%</span> · vurder bedre størrelses-guide på produktside.
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Retur-rate per produkt" subtitle="Siste 30 dager — topp 6" className="col-span-7">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Produkt</th>
                <th className="text-right">Solgt 30d</th>
                <th className="text-right">Returnert</th>
                <th className="text-left pl-4">Retur-rate</th>
                <th className="text-right">Trend</th>
                <th className="text-right">Varsel</th>
              </tr>
            </thead>
            <tbody>
              {produkter.map((p) => (
                <tr key={p.navn} className="border-b border-slate-50 last:border-0" data-testid={`row-produkt-${p.navn.replace(/\s+/g, "-").toLowerCase()}`}>
                  <td className="py-2.5 font-medium text-slate-800 text-[13px]">{p.navn}</td>
                  <td className="text-right tabular-nums">{p.solgt}</td>
                  <td className="text-right tabular-nums">{p.ret}</td>
                  <td className="pl-4">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden" style={{ maxWidth: 100 }}>
                        <div className={`h-full ${p.flagg ? "bg-rose-500" : "bg-blue-500"}`} style={{ width: `${Math.min(p.rate * 6, 100)}%` }} />
                      </div>
                      <span className={`text-[12px] font-semibold tabular-nums ${p.flagg ? "text-rose-600" : "text-slate-700"}`}>{p.rate.toString().replace(".", ",")} %</span>
                    </div>
                  </td>
                  <td className="text-right"><div className="inline-block"><Sparkline data={p.trend} color={p.flagg ? "#e11d48" : accent.hex} /></div></td>
                  <td className="text-right">
                    {p.flagg ? <span className="text-[11px] text-rose-600 font-semibold">! Over snitt</span> : <span className="text-[10px] text-slate-400">OK</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="RMA-policy" subtitle="Aktive regler for refusjons-flyt" className="col-span-5">
          <ul className="divide-y divide-slate-100">
            {policyToggles.map((p, i) => (
              <li key={i} className="py-3 flex items-start gap-3 first:pt-0 last:pb-0">
                <button
                  className={`relative w-9 h-5 rounded-full shrink-0 transition ${p.paa ? accent.bg : "bg-slate-200"}`}
                  data-testid={`toggle-policy-${i}`}
                  aria-pressed={p.paa}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${p.paa ? "left-[18px]" : "left-0.5"}`} />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-slate-800">{p.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
