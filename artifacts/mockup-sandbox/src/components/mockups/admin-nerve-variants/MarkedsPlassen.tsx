import { useCallback, useEffect, useState } from "react";
import { useSearch } from "wouter";
import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS } from "./_shell";
import { KampanjeWizardOverlay } from "./KampanjeWizard";
import { KampanjeDetaljDrawerOverlay, KampanjeRecord } from "./KampanjeDetaljDrawer";
import { AbTestOppsetterOverlay } from "./AbTestOppsetter";
import { useOverlayParam } from "./useOverlayParam";

const aktiveKampanjer = [
  { n: "Bronze Glow Sommer 26", k: "TikTok", spend: "8 400", inn: "48 700", roas: "5.8x", t: [12,14,18,22,26,32,36], col: "ok" as const },
  { n: "After-sun Bundle Push", k: "Meta", spend: "12 300", inn: "58 200", roas: "4.7x", t: [22,24,28,30,32,30,32], col: "ok" as const },
  { n: "Selvbruning Q2 — retargeting", k: "Google", spend: "6 800", inn: "28 900", roas: "4.2x", t: [16,18,20,22,24,26,28], col: "ok" as const },
  { n: "Lojalitets-rabatt mai", k: "E-post", spend: "1 200", inn: "14 800", roas: "12.3x", t: [4,8,12,18,24,28,32], col: "ok" as const },
  { n: "Spray Tan Brand awareness", k: "Meta", spend: "5 800", inn: "8 700", roas: "1.5x", t: [16,14,12,10,8,8,8], col: "warn" as const },
  { n: "Selvbruning Sommer Search", k: "Google", spend: "3 700", inn: "0", roas: "0x", t: [22,18,14,10,6,4,0], col: "crit" as const },
];

function buildKampanje(idx: number): KampanjeRecord {
  const r = aktiveKampanjer[idx];
  return {
    kode: `K${String(idx + 1).padStart(3, "0")}`,
    navn: r.n,
    kanal: r.k,
    status: r.col,
    statusLabel: r.col === "crit" ? "Pauset" : r.col === "warn" ? "Trenger grep" : "Aktiv",
    roas: r.roas,
    spend: `kr ${r.spend}`,
  };
}

const accent = ACCENTS.pink;

const nav = [
  {
    label: "OVERSIKT",
    items: [
      { id: "plass", label: "Markedsplassen", icon: <span>⌂</span>, active: true, dot: true },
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
      { id: "epost", label: "E-post & flows", icon: <span>✉</span>, badge: 8 },
      { id: "sms", label: "SMS", icon: <span>◇</span> },
      { id: "aff", label: "Affiliater", icon: <span>⊕</span> },
    ],
  },
];

const roasSer = [2.8, 3.1, 2.9, 3.4, 3.2, 3.6, 3.8, 4.1, 3.9, 4.3, 4.2, 4.5];
const spendBars = [42, 38, 56, 64, 72, 84, 38];
const mnd = ["Jan","Feb","Mar","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Des"];
const dager = ["Man","Tir","Ons","Tor","Fre","Lør","Søn"];

export default function MarkedsPlassen() {
  const [showWizard, setShowWizard] = useState(false);
  const [showAbTest, setShowAbTest] = useState(false);
  const resolveKampanje = useCallback((id: string): KampanjeRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= aktiveKampanjer.length) return null;
    return buildKampanje(idx);
  }, []);
  const [valgtKampanje, setValgtKampanje] = useOverlayParam<KampanjeRecord>("kampanje", resolveKampanje);
  // Cmd+K «Ny kampanje»-action og deeplinks åpner wizard inline via
  // ?wizard=kampanje. wouter sin useSearch reagerer både ved første mount OG
  // ved enhver setLocation/pushState/popstate, så gjentatte cmd+k-trykk
  // åpner wizard på nytt selv om komponenten allerede er montert på v4.
  const search = useSearch();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(search);
    if (params.get("wizard") !== "kampanje") return;
    setShowWizard(true);
    params.delete("wizard");
    const next = params.toString();
    const url = window.location.pathname + (next ? `?${next}` : "") + window.location.hash;
    window.history.replaceState({}, "", url);
  }, [search]);
  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsplass", "Hovedoversikt"]}
      pageTitle="Markedsplassen"
      pageSubtitle="Aktive kampanjer, ROAS og kanal-mix — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-budget">$ Budsjett-modus</button>
          <button onClick={() => setShowAbTest(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-new-abtest">+ Ny A/B-test</button>
          <button onClick={() => setShowWizard(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new">+ Lansér kampanje</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Kampanje-status — i dag</div>
        <div className="text-sm text-slate-500 mt-0.5">14 aktive kampanjer på tvers av 5 kanaler. Brukt 38 200 kr av 50 000 kr dagsbudsjett.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ROAS DENNE UKA" value="4.5x" sub="Mål: 3.5x" delta="+0.4 vs forrige" deltaTone="up" icon="↗" />
        <KpiCard accent={accent} label="SPEND I DAG" value="38.2k" sub="av 50k budsjett" delta="76% brukt" deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="CAC" value="248" sub="NOK per kunde" delta="-12% MoM" deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="AKTIVE KAMPANJER" value="14" sub="6 planlagt neste uke" delta="2 må optimaliseres" deltaTone="down" icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "ANBEFALING", text: "TikTok «Bronze Glow» har 5.8x ROAS — øk budsjett 50%", sub: "Estimert +12k inntekt med 3k ekstra spend." },
          { tone: "advarsel", label: "ADVARSEL", text: "Meta «After-sun» CPC opp 38% — kreativ er sliten", sub: "Generer 3 nye creatives. AI-utkast klart i Innholds-studio." },
          { tone: "kritisk", label: "STOPP", text: "Google Search «Selvbruning sommer» har 0x avkastning — pauset", sub: "3 700 kr brukt uten salg. Vurder ny landingsside før restart." },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="ROAS-trend" subtitle="Siste 12 måneder" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />ROAS</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />Mål 3.5x</span></div>}
        >
          <LineChart series={roasSer} color={accent.hex} labels={mnd} />
        </Card>
        <Card title="Kanal-mix" subtitle="Spend siste 30 dg">
          <div className="flex justify-center"><Donut value={68} label="68%" sub="YTELSESKANALER" color={accent.hex} /></div>
          <ul className="text-[12px] mt-3 space-y-1.5">
            {[
              { c: accent.bg, l: "Meta Ads", v: "32%" },
              { c: "bg-blue-500", l: "Google", v: "28%" },
              { c: "bg-slate-700", l: "TikTok", v: "18%" },
              { c: "bg-amber-500", l: "E-post", v: "14%" },
              { c: "bg-emerald-500", l: "SMS", v: "8%" },
            ].map((s, i) => (
              <li key={i} className="flex items-center justify-between">
                <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                <span className="text-slate-500 tabular-nums">{s.v}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Aktive kampanjer" subtitle="Sortert etter ROAS"
        action={<button className={`text-[11px] ${accent.text}`}>Se alle 14 →</button>}
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kampanje</th>
              <th className="text-left">Kanal</th>
              <th className="text-left">Status</th>
              <th className="text-right">Spend</th>
              <th className="text-right">Inntekt</th>
              <th className="text-right">ROAS</th>
              <th className="text-right">CTR-trend</th>
              <th className="text-right">Status</th>
            </tr>
          </thead>
          <tbody>
            {aktiveKampanjer.map((r, i) => (
              <tr
                key={i}
                className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60"
                onClick={() => setValgtKampanje(buildKampanje(i), String(i))}
                data-testid={`row-kampanje-${i}`}
              >
                <td className="py-2.5 font-medium text-slate-800">{r.n}</td>
                <td className="text-slate-500">{r.k}</td>
                <td><StatusPill tone={r.col === "crit" ? "crit" : r.col === "warn" ? "warn" : "ok"}>{r.col === "crit" ? "Pauset" : r.col === "warn" ? "Trenger grep" : "Aktiv"}</StatusPill></td>
                <td className="text-right tabular-nums text-slate-500">{r.spend}</td>
                <td className="text-right tabular-nums font-semibold">{r.inn}</td>
                <td className="text-right">
                  <span className={`font-semibold tabular-nums ${r.col === "crit" ? "text-rose-600" : r.col === "warn" ? "text-amber-600" : "text-emerald-600"}`}>{r.roas}</span>
                </td>
                <td className="text-right"><div className="inline-block"><Sparkline data={r.t} color={accent.hex} /></div></td>
                <td className="text-right">
                  <button onClick={(e) => e.stopPropagation()} className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`} data-testid={`btn-optimaliser-${i}`}>Optimaliser</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Daglig spend — denne uka" subtitle="50k dagsbudsjett" className="col-span-1">
          <Bars data={spendBars} color={accent.hex} labels={dager} height={140} highlight={4} />
        </Card>
        <Card title="Topp-presterende kreative enheter" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text}`}>Se alle →</button>}
        >
          <div className="grid grid-cols-3 gap-3">
            {[
              { n: "Bronze Glow video 02", k: "TikTok", ctr: "4.8%", roas: "5.8x", img: "▣" },
              { n: "After-sun karusell", k: "Meta", ctr: "3.2%", roas: "4.7x", img: "▦" },
              { n: "Lojalitets-e-post mai", k: "E-post", ctr: "12%", roas: "12.3x", img: "✉" },
            ].map((c, i) => (
              <div key={i} className="border border-slate-200 rounded-md p-3">
                <div className="aspect-video bg-gradient-to-br from-slate-100 to-slate-200 rounded grid place-items-center text-3xl mb-2">{c.img}</div>
                <div className="text-[12px] font-medium text-slate-800 truncate">{c.n}</div>
                <div className="text-[10px] text-slate-500">{c.k}</div>
                <div className="flex justify-between mt-2 text-[11px]">
                  <span><span className="text-slate-500">CTR </span><span className="font-semibold">{c.ctr}</span></span>
                  <span><span className="text-slate-500">ROAS </span><span className={`font-semibold ${accent.text}`}>{c.roas}</span></span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </NerveShell>
    {showWizard && <KampanjeWizardOverlay onClose={() => setShowWizard(false)} />}
    {showAbTest && <AbTestOppsetterOverlay onClose={() => setShowAbTest(false)} />}
    {valgtKampanje && <KampanjeDetaljDrawerOverlay record={valgtKampanje} onClose={() => setValgtKampanje(null)} />}
    </>
  );
}
