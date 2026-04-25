import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, LineChart, Bars, StatusPill, ACCENTS } from "./_shell";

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
      { id: "kamp", label: "Kampanjer", icon: <span>◎</span>, badge: 14, active: true },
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

const dagligSpend = [
  820, 940, 1100, 1240, 1180, 1320, 1410, 1280, 1380, 1520,
  1480, 1620, 1750, 1840, 1720, 1880, 2040, 1960, 2120, 2280,
  2160, 2340, 2480, 2620, 2540, 2720, 2880, 2760, 2940, 3120,
];

const dagligKonv = [
  4, 6, 8, 7, 9, 10, 12, 11, 13, 14,
  12, 15, 17, 18, 16, 19, 21, 20, 22, 24,
  22, 25, 27, 28, 26, 29, 31, 30, 33, 35,
];

const malgrupperRoas = [6.4, 5.8, 4.9, 3.6, 2.8];
const malgrupperLabels = ["VIP-kunder", "Lookalike 1%", "Sommer-intent", "Kald trafikk", "Vinn-tilbake"];

const annonser = [
  { n: "Bronze Glow — video 02", t: "Video", ctr: "4.8%", roas: "6.2x", status: "ok" as const, grad: "from-amber-200 to-orange-400" },
  { n: "Selvbruning steg-for-steg", t: "Karusell", ctr: "3.6%", roas: "5.4x", status: "ok" as const, grad: "from-rose-200 to-pink-400" },
  { n: "Før/etter — Anna Bergersen", t: "Bilde", ctr: "3.1%", roas: "4.8x", status: "ok" as const, grad: "from-yellow-200 to-amber-400" },
  { n: "Bronze Drops — produktklipp", t: "Video", ctr: "2.4%", roas: "3.2x", status: "warn" as const, grad: "from-stone-200 to-stone-400" },
  { n: "Sommer-tilbud — statisk", t: "Bilde", ctr: "1.2%", roas: "1.4x", status: "crit" as const, grad: "from-slate-200 to-slate-400" },
];

type KampanjeInfo = { kort: string; navn: string; kanal: string };

const defaultKampanje: KampanjeInfo = {
  kort: "Sommer 2026",
  navn: "Sommer 2026 — Bronze Glow",
  kanal: "Meta + Instagram",
};

const kampanjeKatalog: Record<string, KampanjeInfo> = {
  "SOMMER2026":                defaultKampanje,
  "SOMMER-2026-BRONZE-GLOW":   defaultKampanje,
  "VAR2026":                   { kort: "Vår 2026",       navn: "Vår-kampanje 2026",      kanal: "Meta + Instagram" },
  "VELKOMST20":                { kort: "Velkomst",       navn: "Velkomstrabatt VIP",      kanal: "E-post + SMS" },
  "BRONZE-GLOW":               { kort: "Bronze Glow",    navn: "Bronze Glow lansering",   kanal: "Meta + Instagram" },
  "MOUSSE-LIGHT-Q2":           { kort: "Mousse Light",   navn: "Mousse Light — Q2",       kanal: "Meta + TikTok" },
  "DROPS-ALLTID-P":            { kort: "Drops",          navn: "Drops — alltid på",       kanal: "Meta + Google" },
  "AFTER-SUN-BUNDLE":          { kort: "After-sun",      navn: "After-sun bundle",        kanal: "Google" },
  "UGC-ALLTID-P":              { kort: "UGC",            navn: "UGC alltid på",           kanal: "TikTok" },
  "BRAND-ALWAYS-ON":           { kort: "Brand",          navn: "Brand always-on",         kanal: "Meta" },
  "VINTER-RESTANSE":           { kort: "Vinter-restanse",navn: "Vinter-restanse",         kanal: "Meta" },
};

function readId(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("id");
}

export default function KampanjeDetalj() {
  const id = readId();
  const info: KampanjeInfo = (id && kampanjeKatalog[id]) || defaultKampanje;
  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Kampanjer", info.kort]}
      pageTitle={info.navn}
      pageSubtitle={`Kampanje aktiv siden 12. mar 2026 — ${info.kanal}, mål: konvertering`}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-pause-campaign">▢ Pause kampanje</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-scale-campaign">↗ Skalér +50%</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Kampanje-prestasjon — siste 30 dager</div>
        <div className="text-sm text-slate-500 mt-0.5">Spend kr 12 800 i dag av kr 1 600 dagsbudsjett · 184 konverteringer · ROAS 5.8x mot mål 3.5x.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SPEND I DAG" value="12.8k" sub="NOK · 8x dagsbudsjett" delta="+18% vs i går" deltaTone="up" icon="$" />
        <KpiCard accent={accent} label="ROAS" value="5.8x" sub="Mål: 3.5x" delta="+1.4 vs forrige uke" deltaTone="up" icon="↗" />
        <KpiCard accent={accent} label="KONVERSJONER" value="184" sub="siste 7 dager" delta="+24 vs forrige uke" deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="CPA" value="348" sub="NOK per kunde" delta="-12% MoM" deltaTone="up" icon="◐" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "ANBEFALING", text: "Bronze Glow video 02 har 6.2x ROAS — øk daglig budsjett +50%", sub: "Estimert +28k inntekt med kr 2 400 ekstra spend per uke." },
          { tone: "advarsel", label: "ADVARSEL", text: "Sommer-tilbud statisk har CTR 1.2% — vurder pause", sub: "Kreativ er sliten etter 14 dager. AI-utkast med 3 nye varianter klart." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Daglig spend vs konverteringer"
          subtitle="Siste 30 dager"
          className="col-span-8"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Spend (NOK)</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-400 rounded-full" />Konverteringer</span>
            </div>
          }
        >
          <div className="space-y-3">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Spend NOK</div>
              <LineChart series={dagligSpend} color={accent.hex} height={140} />
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Konverteringer</div>
              <LineChart series={dagligKonv} color="#64748B" height={80} />
            </div>
          </div>
        </Card>

        <div className="col-span-4 space-y-4">
          <Card title="Kampanje-info">
            <ul className="text-[12px] space-y-2.5">
              <li className="flex justify-between"><span className="text-slate-500">Kanal</span><span className="font-medium text-slate-800">Meta + Instagram</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Mål</span><span className="font-medium text-slate-800">Konvertering</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Oppstart</span><span className="font-medium text-slate-800">12. mar 2026</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Slutt</span><span className="font-medium text-slate-800">30. sep 2026</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Dagsbudsjett</span><span className="font-medium text-slate-800">kr 1 600</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Totalbudsjett</span><span className="font-medium text-slate-800">kr 320 000</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Eier</span><span className="font-medium text-slate-800">Solveig Eide</span></li>
            </ul>
          </Card>
          <Card title="Status">
            <div className="flex items-center justify-between">
              <div>
                <StatusPill tone="ok">Aktiv</StatusPill>
                <div className="text-[11px] text-slate-500 mt-2">Sist optimalisert for 14 min siden</div>
              </div>
              <span className="relative flex w-2.5 h-2.5">
                <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-60" />
                <span className="relative w-2.5 h-2.5 rounded-full bg-emerald-500" />
              </span>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Annonser</div>
                <div className="text-sm font-semibold text-slate-800 mt-0.5">5 aktive</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Målgrupper</div>
                <div className="text-sm font-semibold text-slate-800 mt-0.5">5</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Pacing</div>
                <div className="text-sm font-semibold text-emerald-600 mt-0.5">På spor</div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Annonser i kampanjen"
          subtitle="5 aktive kreative enheter"
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-ads">Se alle →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {annonser.map((a, i) => (
              <li key={i} className="py-2.5 flex items-center gap-3" data-testid={`row-ad-${i}`}>
                <div className={`w-12 h-12 rounded bg-gradient-to-br ${a.grad} shrink-0`} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{a.n}</div>
                  <div className="text-[11px] text-slate-500">{a.t}</div>
                </div>
                <div className="text-right text-[11px] tabular-nums">
                  <div><span className="text-slate-500">CTR </span><span className="font-semibold text-slate-800">{a.ctr}</span></div>
                  <div><span className="text-slate-500">ROAS </span><span className={`font-semibold ${a.status === "crit" ? "text-rose-600" : a.status === "warn" ? "text-amber-600" : "text-emerald-600"}`}>{a.roas}</span></div>
                </div>
                <StatusPill tone={a.status}>{a.status === "ok" ? "Aktiv" : a.status === "warn" ? "Slitt" : "Pauset"}</StatusPill>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title="Målgruppe-prestasjon"
          subtitle="ROAS per målgruppe siste 7 dager"
          className="col-span-6"
        >
          <Bars data={malgrupperRoas} color={accent.hex} labels={malgrupperLabels} height={160} highlight={0} />
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Beste målgruppe: <span className="font-semibold text-slate-800">VIP-kunder</span> — 6.4x ROAS · 42 konverteringer
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
