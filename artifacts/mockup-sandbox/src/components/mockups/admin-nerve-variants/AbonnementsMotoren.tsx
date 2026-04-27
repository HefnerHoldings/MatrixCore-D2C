import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { ChurnRisikoDetaljDrawerOverlay, ChurnRisikoRecord } from "./ChurnRisikoDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.emerald;

const nav = nettbutikkNav("abo");

const mrrSer = [148, 156, 162, 171, 178, 188, 195, 204, 211, 222, 231, 241];
const churnSer = [6.2, 5.8, 5.4, 5.1, 4.9, 4.7, 4.4, 4.2, 4.1, 3.9, 3.7, 3.5];
const planFordeling = [62, 78, 84, 96, 108, 124, 142, 158, 172, 186, 196, 218];
const mnd = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];

const churnRows: { n: string; i: string; p: string; siden: string; risk: number; col: "crit" | "warn" | "info"; arsak: string; t: number[]; grep: string }[] = [
  { n: "Eskild Knutsen", i: "EK", p: "Premium",  siden: "14 mnd", risk: 88, col: "crit", arsak: "Ikke logget inn 67d", t: [22,18,14,8,4,2,1], grep: "Ring + 1 mnd gratis" },
  { n: "Trine Wessel",   i: "TW", p: "Standard", siden: "8 mnd",  risk: 74, col: "warn", arsak: "2 betalings-feil",   t: [18,18,16,14,12,10,8], grep: "Oppdater kort + e-post" },
  { n: "Marius Olsen",   i: "MO", p: "Standard", siden: "5 mnd",  risk: 68, col: "warn", arsak: "Lav bruk",             t: [14,12,10,8,6,4,4],   grep: "Onboarding-video" },
  { n: "Lillian Aas",    i: "LA", p: "Basic",    siden: "3 mnd",  risk: 52, col: "info", arsak: "Spurte om kansellering", t: [10,8,8,6,4,4,2],  grep: "15% rabatt-tilbud" },
];

export default function AbonnementsMotoren() {
  const resolveChurn = useCallback((id: string): ChurnRisikoRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= churnRows.length) return null;
    const r = churnRows[idx];
    return {
      id: String(idx),
      navn: r.n,
      initialer: r.i,
      plan: r.p,
      siden: r.siden,
      risiko: r.risk,
      tone: r.col,
      arsak: r.arsak,
      trend: r.t,
      grep: r.grep,
    };
  }, []);
  const [valgtChurn, setValgtChurn] = useOverlayParam<ChurnRisikoRecord>("churn", resolveChurn);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Abo-motor", "Hovedoversikt"]}
      pageTitle="Abonnements-motoren"
      pageSubtitle="MRR, kohort og fornyelsesstrøm — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">↧ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-plan">+ Ny abo-plan</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Abonnements-status</div>
        <div className="text-sm text-slate-500 mt-0.5">842 aktive abonnent fordelt på 4 planer. 38 fornyelser denne uka.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="MRR" value="241k" sub="NOK / mnd" delta="+4.5% MoM" deltaTone="up" icon="$"
          onClick={goto("rapport")} testId="kpi-mrr" />
        <KpiCard accent={accent} label="ARR" value="2.89M" sub="NOK / år" delta="+38% YoY" deltaTone="up" icon="∑"
          onClick={goto("rapport")} testId="kpi-arr" />
        <KpiCard accent={accent} label="AKTIVE ABONNENT" value="842" sub="+22 netto i april" delta="+2.7% MoM" deltaTone="up" icon="◉"
          onClick={goto("kunder")} testId="kpi-aktive-abo" />
        <KpiCard accent={accent} label="CHURN" value="3.5%" sub="Mål: < 4.0%" delta="-0.2pp MoM" deltaTone="up" icon="↘"
          onClick={goto("kunder")} testId="kpi-churn" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk", label: "BETALINGSFEIL", text: "5 fornyelser feilet i natt — mistet 6 240 kr", sub: "Auto-purr trigget — manuell oppfølging på 2 av kortene.",
            onClick: goto("ref"), testId: "ai-insight-betalingsfeil" },
          { tone: "mulighet", label: "OPPGRADERING", text: "84 kunder på Basic bruker mer enn snittet", sub: "Estimert +14k MRR ved automatisk oppgradering til Premium.",
            onClick: goto("kunder"), testId: "ai-insight-oppgradering" },
          { tone: "advarsel", label: "RISIKO", text: "12 abonnent har ikke logget inn på 60+ dager", sub: "Send «Vi savner deg»-flow før neste fornyelse.",
            onClick: goto("kunder"), testId: "ai-insight-risiko" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="MRR-vekst" subtitle="Siste 12 måneder (kNOK)" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />MRR</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />Mål</span></div>}
        >
          <LineChart series={mrrSer} color={accent.hex} labels={mnd} />
        </Card>
        <Card title="Plan-fordeling" subtitle="842 aktive">
          <div className="flex justify-center"><Donut value={64} label="64%" sub="PREMIUM+" color={accent.hex} /></div>
          <ul className="text-[12px] mt-3 space-y-1.5">
            {[
              { c: "bg-emerald-700", l: "Premium 999/mnd", v: "286" },
              { c: accent.bg, l: "Standard 599/mnd", v: "352" },
              { c: "bg-amber-500", l: "Basic 299/mnd", v: "164" },
              { c: "bg-slate-400", l: "Trial 0", v: "40" },
            ].map((s, i) => (
              <li key={i} className="flex items-center justify-between">
                <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                <span className="text-slate-500 tabular-nums">{s.v}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Churn-rate trend" subtitle="Månedlig %" className="col-span-1">
          <LineChart series={churnSer} color="#F43F5E" height={140} />
          <div className="text-[11px] text-emerald-600 text-center mt-2">↘ Synker stabilt — beste tall i firma-historikken</div>
        </Card>
        <Card title="Nye abonnent" subtitle="Månedlig tilvekst" className="col-span-1">
          <Bars data={planFordeling} color={accent.hex} labels={mnd.slice(-12).map(m=>m.slice(0,1))} highlight={11} height={140} />
          <div className="text-[11px] text-slate-500 text-center mt-2">April: <span className="font-semibold text-slate-800">218</span> nye registrert</div>
        </Card>
        <Card title="Snart fornyelse" subtitle="Neste 14 dager">
          <ul className="space-y-2">
            {[
              { d: "26. apr", n: 12, t: "Premium" },
              { d: "28. apr", n: 18, t: "Standard" },
              { d: "30. apr", n: 24, t: "Standard" },
              { d: "2. mai", n: 8, t: "Premium" },
              { d: "4. mai", n: 14, t: "Basic" },
            ].map((r, i) => (
              <li key={i} className="flex items-center gap-3 text-[12px]">
                <span className="text-[10px] text-slate-400 w-12">{r.d}</span>
                <span className="flex-1">{r.t}</span>
                <span className={`font-semibold ${accent.text} tabular-nums`}>{r.n}</span>
              </li>
            ))}
          </ul>
          <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">Totalt: <span className="font-semibold text-slate-800">76 fornyelser</span> = ~46k kr</div>
        </Card>
      </div>

      <Card title="Churn-risiko — prioritert oppfølging" subtitle="AI-scoret per kunde"
        action={<button className={`text-[11px] ${accent.text}`}>Se alle 47 →</button>}
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kunde</th>
              <th className="text-left">Plan</th>
              <th className="text-right">Aktiv siden</th>
              <th className="text-right">Risiko-score</th>
              <th className="text-right">Hovedårsak</th>
              <th className="text-right">Bruks-trend</th>
              <th className="text-right">Anbefalt grep</th>
            </tr>
          </thead>
          <tbody>
            {churnRows.map((r, i) => (
              <tr
                key={i}
                className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                onClick={() => setValgtChurn({
                  id: String(i),
                  navn: r.n,
                  initialer: r.i,
                  plan: r.p,
                  siden: r.siden,
                  risiko: r.risk,
                  tone: r.col,
                  arsak: r.arsak,
                  trend: r.t,
                  grep: r.grep,
                }, String(i))}
                data-testid={`row-churn-${i}`}
              >
                <td className="py-2.5">
                  <div className="flex items-center gap-2">
                    <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{r.i}</div>
                    <span className="font-medium text-slate-800">{r.n}</span>
                  </div>
                </td>
                <td className="text-slate-500">{r.p}</td>
                <td className="text-right text-slate-500">{r.siden}</td>
                <td className="text-right">
                  <span className={`font-semibold tabular-nums ${r.col === "crit" ? "text-rose-600" : r.col === "warn" ? "text-amber-600" : "text-blue-600"}`}>{r.risk}</span>
                </td>
                <td className="text-right text-[11px] text-slate-600">{r.arsak}</td>
                <td className="text-right"><div className="inline-block"><Sparkline data={r.t} color="#F43F5E" /></div></td>
                <td className="text-right text-[11px]">{r.grep}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </NerveShell>
    {valgtChurn && <ChurnRisikoDetaljDrawerOverlay record={valgtChurn} onClose={() => setValgtChurn(null)} />}
    </>
  );
}
