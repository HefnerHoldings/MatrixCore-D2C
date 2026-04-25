import { useCallback, useState } from "react";
import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS } from "./_shell";
import { EpostForhaandsvisningModalOverlay } from "./EpostForhaandsvisningModal";
import { EpostFlowDetaljDrawerOverlay, EpostFlowRecord } from "./EpostFlowDetaljDrawer";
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
      { id: "epost", label: "E-post & flows", icon: <span>✉</span>, badge: 8, active: true },
      { id: "sms", label: "SMS", icon: <span>◇</span> },
      { id: "aff", label: "Affiliater", icon: <span>⊕</span> },
    ],
  },
];

type FlowStatus = "ok" | "warn" | "crit" | "info" | "neutral";

const flows: { n: string; steps: string[]; antall: number; inntekt: string; status: FlowStatus; statusLabel: string }[] = [
  {
    n: "Velkomst-serie",
    steps: ["Velkomst", "Produktguide", "Rabatt 10%", "Sosiale bevis"],
    antall: 1248,
    inntekt: "kr 84 200",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Forlatt handlevogn",
    steps: ["Påminnelse 1t", "Rabatt 5%", "Siste sjanse"],
    antall: 412,
    inntekt: "kr 62 800",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Vinn-tilbake 30 dager",
    steps: ["Vi savner deg", "Rabatt 15%", "Nyhet"],
    antall: 287,
    inntekt: "kr 38 400",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "VIP-fødselsdag",
    steps: ["Bursdagshilsen", "Gave-rabatt 20%"],
    antall: 64,
    inntekt: "kr 24 600",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Etter-kjøp 7 dager",
    steps: ["Takk for kjøp", "Bruksguide", "Be om anmeldelse", "Mersalg"],
    antall: 892,
    inntekt: "kr 48 200",
    status: "warn",
    statusLabel: "Trenger grep",
  },
];

const toppEposter = [42, 38, 34, 31, 28, 26, 22];
const toppEposterLabels = ["Velkomst", "Bursdag", "Vinn-tb", "Forlatt", "Bruksgd", "Mersalg", "Nyhet"];

const ytelseRader = [
  { n: "Velkomst-serie", sendt: "12 480", apning: "42%", klikk: "8.4%", konv: "3.2%", inntekt: "kr 84 200" },
  { n: "Forlatt handlevogn", sendt: "4 120", apning: "38%", klikk: "12.6%", konv: "9.8%", inntekt: "kr 62 800" },
  { n: "Vinn-tilbake 30 dager", sendt: "2 870", apning: "34%", klikk: "6.2%", konv: "2.4%", inntekt: "kr 38 400" },
  { n: "VIP-fødselsdag", sendt: "640", apning: "62%", klikk: "18.4%", konv: "12.6%", inntekt: "kr 24 600" },
  { n: "Etter-kjøp 7 dager", sendt: "8 920", apning: "28%", klikk: "4.2%", konv: "1.4%", inntekt: "kr 48 200" },
];

export default function EpostFlows() {
  const [showForhaandsvisning, setShowForhaandsvisning] = useState(false);
  const buildFlow = (idx: number): EpostFlowRecord => {
    const f = flows[idx];
    return { id: String(idx), navn: f.n, steps: f.steps, antall: f.antall, inntekt: f.inntekt, status: f.status, statusLabel: f.statusLabel };
  };
  const resolveFlow = useCallback((id: string): EpostFlowRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= flows.length) return null;
    return buildFlow(idx);
  }, []);
  const [valgtFlow, setValgtFlow] = useOverlayParam<EpostFlowRecord>("flow", resolveFlow);
  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "E-post & flows"]}
      pageTitle="E-post & flows"
      pageSubtitle="8 aktive automatiske e-post-flows · 1 248 sendt i dag"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button onClick={() => setShowForhaandsvisning(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-templates">▤ Maler</button>
          <button onClick={() => setShowForhaandsvisning(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-flow">+ Ny flow</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Flows og automatiseringer</div>
        <div className="text-sm text-slate-500 mt-0.5">8 aktive flows på Klaviyo. Inntekt fra flows siste 30 dager: kr 258 200.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE FLOWS" value="8" sub="2 utkast" delta="+1 denne måneden" deltaTone="up" icon="↻" />
        <KpiCard accent={accent} label="SENDT I DAG" value="1 248" sub="e-poster" delta="+8% vs i går" deltaTone="up" icon="✉" />
        <KpiCard accent={accent} label="ÅPNINGSRATE" value="32%" sub="snitt siste 30 dg" delta="+2pp vs forrige" deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="INNTEKT FRA FLOWS" value="28k" sub="NOK i dag" delta="+12% MoM" deltaTone="up" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ÅPNINGSRATE NED", text: "Velkomst-serie steg 2 har -6 pp åpningsrate siste 14 d", sub: "Emnefelt-test pågår — ny variant klar for utrulling 50/50." },
          { tone: "mulighet", label: "FLOW KLAR", text: "VIP-vinback-flow er testet og klar for lansering", sub: "Estimert +18k kr/mnd basert på pilot mot 240 inaktive VIP-er." },
        ]}
      />

      <Card
        title="Flows"
        subtitle="Sortert etter inntekt siste 30 dager"
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-flows">Se alle 8 →</button>}
      >
        <ul className="divide-y divide-slate-100">
          {flows.map((f, i) => (
            <li
              key={i}
              className="py-3.5 flex items-center gap-4 cursor-pointer hover:bg-slate-50 -mx-3 px-3 rounded transition"
              onClick={() => setValgtFlow(buildFlow(i), String(i))}
              data-testid={`row-flow-${i}`}
            >
              <div className="w-9 h-9 rounded-md bg-pink-50 text-pink-600 grid place-items-center text-sm shrink-0">↻</div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-800">{f.n}</span>
                  <StatusPill tone={f.status}>{f.statusLabel}</StatusPill>
                </div>
                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                  {f.steps.map((s, si) => (
                    <span key={si} className="flex items-center gap-1.5">
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">{s}</span>
                      {si < f.steps.length - 1 && <span className="text-slate-300 text-[10px]">→</span>}
                    </span>
                  ))}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-slate-500">I flow nå</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums">{f.antall.toLocaleString("no-NO")}</div>
              </div>
              <div className="text-right shrink-0 w-28">
                <div className="text-[11px] text-slate-500">Inntekt 30d</div>
                <div className={`text-sm font-semibold ${accent.text} tabular-nums`}>{f.inntekt}</div>
              </div>
              <button onClick={() => setShowForhaandsvisning(true)} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700 shrink-0" data-testid={`btn-edit-flow-${i}`}>Rediger →</button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Topp 7 e-poster — åpningsrate"
          subtitle="Siste 30 dager (%)"
          className="col-span-6"
        >
          <Bars data={toppEposter} color={accent.hex} labels={toppEposterLabels} height={160} highlight={0} />
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Topper: <span className="font-semibold text-slate-800">Velkomst-e-post</span> 42% åpning · langt over bransjesnitt 22%.
          </div>
        </Card>

        <Card
          title="Ytelse per flow"
          subtitle="Siste 30 dager"
          className="col-span-6"
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Flow</th>
                <th className="text-right">Sendt</th>
                <th className="text-right">Åpning</th>
                <th className="text-right">Klikk</th>
                <th className="text-right">Konv.</th>
                <th className="text-right">Inntekt</th>
              </tr>
            </thead>
            <tbody>
              {ytelseRader.map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-flow-perf-${i}`}>
                  <td className="py-2 text-slate-800 font-medium">{r.n}</td>
                  <td className="text-right tabular-nums text-slate-500">{r.sendt}</td>
                  <td className="text-right tabular-nums">{r.apning}</td>
                  <td className="text-right tabular-nums">{r.klikk}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{r.konv}</td>
                  <td className={`text-right tabular-nums font-semibold ${accent.text}`}>{r.inntekt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
    {showForhaandsvisning && <EpostForhaandsvisningModalOverlay onClose={() => setShowForhaandsvisning(false)} />}
    {valgtFlow && <EpostFlowDetaljDrawerOverlay record={valgtFlow} onClose={() => setValgtFlow(null)} />}
    </>
  );
}
