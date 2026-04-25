import { useCallback } from "react";
import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS } from "./_shell";
import { KampanjeDetaljDrawerOverlay, KampanjeRecord } from "./KampanjeDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

function kampanjeKode(navn: string): string {
  return navn.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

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
      { id: "ann", label: "Annonser", icon: <span>★</span>, badge: 87, active: true },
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

type Format = "Bilde" | "Karusell" | "Video" | "Story";
type Kanal = "Meta" | "Google" | "TikTok";
type CreativeStatus = "ok" | "warn" | "crit";

type Creative = {
  navn: string;
  kampanje: string;
  format: Format;
  kanal: Kanal;
  grad: string;
  roas: string;
  ctr: string;
  frekvens: string;
  status: CreativeStatus;
  statusLabel: string;
};

const creatives: Creative[] = [
  { navn: "Bronze Glow Sommer V3",       kampanje: "Sommer 2026 — Bronze Glow", format: "Video",    kanal: "Meta",   grad: "from-amber-200 to-orange-400",   roas: "6.2x", ctr: "4.8%", frekvens: "2.1", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Anna Bergersen før/etter",    kampanje: "Sommer 2026 — Bronze Glow", format: "Bilde",    kanal: "Meta",   grad: "from-yellow-200 to-amber-400",    roas: "5.4x", ctr: "3.6%", frekvens: "2.8", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Selvbruning steg-for-steg",   kampanje: "Sommer 2026 — Bronze Glow", format: "Karusell", kanal: "Meta",   grad: "from-rose-200 to-pink-400",       roas: "5.1x", ctr: "3.2%", frekvens: "3.1", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Self-Tan Mousse Light demo",  kampanje: "Mousse Light — Q2",        format: "Video",    kanal: "TikTok", grad: "from-fuchsia-200 to-purple-400",  roas: "5.8x", ctr: "5.1%", frekvens: "1.6", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Solveig Eide testimonial",    kampanje: "Mousse Light — Q2",        format: "Story",    kanal: "Meta",   grad: "from-pink-200 to-rose-400",       roas: "4.6x", ctr: "3.8%", frekvens: "2.4", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Bronze Drops produktklipp",   kampanje: "Drops — alltid på",        format: "Video",    kanal: "Meta",   grad: "from-orange-200 to-red-400",      roas: "4.2x", ctr: "2.9%", frekvens: "3.4", status: "ok",   statusLabel: "Aktiv" },
  { navn: "After-sun bundle karusell",   kampanje: "After-sun bundle",         format: "Karusell", kanal: "Google", grad: "from-lime-200 to-emerald-400",    roas: "4.0x", ctr: "2.6%", frekvens: "2.9", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Marius Olsen UGC-klipp",      kampanje: "UGC alltid på",            format: "Video",    kanal: "TikTok", grad: "from-cyan-200 to-blue-400",       roas: "3.8x", ctr: "3.0%", frekvens: "2.2", status: "ok",   statusLabel: "Aktiv" },
  { navn: "Sommer-tilbud statisk",       kampanje: "Sommer 2026 — Bronze Glow", format: "Bilde",    kanal: "Google", grad: "from-amber-300 to-yellow-500",   roas: "2.4x", ctr: "1.6%", frekvens: "4.6", status: "warn", statusLabel: "Slitt" },
  { navn: "Henrik Vatn ekspert-intervju", kampanje: "Brand always-on",         format: "Video",    kanal: "Meta",   grad: "from-slate-200 to-slate-400",     roas: "2.1x", ctr: "1.4%", frekvens: "5.1", status: "warn", statusLabel: "Slitt" },
  { navn: "Bronze Glow rabatt-banner",   kampanje: "Drops — alltid på",        format: "Bilde",    kanal: "Google", grad: "from-stone-200 to-stone-400",     roas: "1.6x", ctr: "1.1%", frekvens: "5.8", status: "warn", statusLabel: "Slitt" },
  { navn: "Vinter-restanse Q1 (gammel)", kampanje: "Vinter-restanse",          format: "Karusell", kanal: "Meta",   grad: "from-zinc-200 to-zinc-400",       roas: "0.9x", ctr: "0.8%", frekvens: "6.4", status: "crit", statusLabel: "Pauset" },
];

const formatTag: Record<Format, string> = {
  Bilde:    "bg-amber-100 text-amber-700",
  Karusell: "bg-rose-100 text-rose-700",
  Video:    "bg-violet-100 text-violet-700",
  Story:    "bg-pink-100 text-pink-700",
};

const formatFilters: { label: string; active?: boolean }[] = [
  { label: "Alle", active: true },
  { label: "Bilde" },
  { label: "Karusell" },
  { label: "Video" },
  { label: "Story" },
];

const kanalFilters: { label: string; active?: boolean }[] = [
  { label: "Alle", active: true },
  { label: "Meta" },
  { label: "Google" },
  { label: "TikTok" },
];

const toppRoasLabels = [
  "Bronze Glow V3",
  "Self-Tan Light",
  "Anna før/etter",
  "Solveig story",
  "Steg-for-steg",
  "Bronze Drops",
  "After-sun bundle",
  "Marius UGC",
];
const toppRoasData = [6.2, 5.8, 5.4, 4.6, 5.1, 4.2, 4.0, 3.8];

type TrottRow = { navn: string; grad: string; frekvens: string; ctrFor: string; ctrNa: string };
const trotte: TrottRow[] = [
  { navn: "Sommer-tilbud statisk",       grad: "from-amber-300 to-yellow-500", frekvens: "4.6", ctrFor: "3.4%", ctrNa: "1.6%" },
  { navn: "Henrik Vatn ekspert-intervju", grad: "from-slate-200 to-slate-400",  frekvens: "5.1", ctrFor: "2.8%", ctrNa: "1.4%" },
  { navn: "Bronze Glow rabatt-banner",   grad: "from-stone-200 to-stone-400",  frekvens: "5.8", ctrFor: "2.4%", ctrNa: "1.1%" },
  { navn: "Selvbruning Q1 påminnelse",   grad: "from-neutral-200 to-neutral-400", frekvens: "6.2", ctrFor: "2.0%", ctrNa: "0.9%" },
  { navn: "Vinter-restanse Q1 (gammel)", grad: "from-zinc-200 to-zinc-400",    frekvens: "6.4", ctrFor: "1.8%", ctrNa: "0.8%" },
];

export default function Annonser() {
  const resolveKampanje = useCallback((id: string): KampanjeRecord | null => {
    const c = creatives.find((cr) => kampanjeKode(cr.kampanje) === id);
    if (!c) return null;
    return { kode: id.toUpperCase(), navn: c.kampanje, kanal: c.kanal };
  }, []);
  const [valgtKampanje, setValgtKampanje] = useOverlayParam<KampanjeRecord>("kampanje", resolveKampanje);
  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Annonser"]}
      pageTitle="Annonser"
      pageSubtitle="Annonse-bibliotek på tvers av Meta, Google og TikTok"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-upload-creative">↥ Last opp annonse</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ai-generate-batch">◇ AI-generer batch</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Annonser — alle 87 aktive</div>
        <div className="text-sm text-slate-500 mt-0.5">8 annonser viser tegn på tretthet · gjennomsnittlig CTR 1,8 % siste 7 dager.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE"               value="87"   sub="på tvers av 14 kampanjer" delta="+6 siste 7 d"   deltaTone="up"   icon="★" />
        <KpiCard accent={accent} label="TRØTTE ANNONSER"      value="8"    sub="frekvens > 4"             delta="+3 vs forrige uke" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-CTR"         value="1.8%" sub="siste 7 dager"            delta="-0,3 pp MoM"      deltaTone="down" icon="◎" />
        <KpiCard accent={accent} label="KOSTNAD-PER-ANNONSE"  value="168"  sub="NOK · produksjon + bidp" delta="-12% MoM"          deltaTone="up"   icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ADVARSEL", text: "8 annonser har frekvens over 4 — CTR har falt 32% i snitt", sub: "AI har klart 3 nye varianter for «Sommer-tilbud statisk» — godkjenn for å publisere." },
          { tone: "mulighet", label: "ANBEFALING", text: "«Bronze Glow Sommer V3» har 6,2x ROAS — skalér +50%", sub: "Estimert +28k NOK inntekt med kr 2 400 ekstra spend per uke." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Annonse-bibliotek"
        subtitle="12 av 87 vist · sortert etter ROAS"
        className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                placeholder="Søk annonser…"
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-48 focus:outline-none focus:ring-1 focus:ring-pink-500"
                data-testid="input-search-creatives"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
          </div>
        }
      >
        <div className="flex flex-wrap gap-3 mb-4">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Format</span>
            {formatFilters.map((f) => (
              <button
                key={f.label}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${f.active ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                data-testid={`chip-format-${f.label.toLowerCase()}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Kanal</span>
            {kanalFilters.map((f) => (
              <button
                key={f.label}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${f.active ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                data-testid={`chip-kanal-${f.label.toLowerCase()}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3">
          {creatives.map((c, i) => (
            <div key={i} className="border border-slate-200 rounded-md overflow-hidden bg-white" data-testid={`card-creative-${i}`}>
              <div className={`relative aspect-video bg-gradient-to-br ${c.grad}`}>
                <span className={`absolute top-2 left-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${formatTag[c.format]}`}>{c.format}</span>
                <span className="absolute top-2 right-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded bg-white/80 text-slate-700">{c.kanal}</span>
              </div>
              <div className="p-3">
                <div className="text-[12px] font-semibold text-slate-800 truncate" title={c.navn}>{c.navn}</div>
                <button
                  type="button"
                  onClick={() => setValgtKampanje({ kode: kampanjeKode(c.kampanje).toUpperCase(), navn: c.kampanje, kanal: c.kanal }, kampanjeKode(c.kampanje))}
                  className={`text-[10px] ${accent.text} truncate block hover:underline`}
                  data-testid={`link-campaign-${i}`}
                >
                  {c.kampanje} →
                </button>
                <div className="flex items-center justify-between mt-2">
                  <StatusPill tone={c.status === "ok" ? "ok" : c.status === "warn" ? "warn" : "crit"}>{c.statusLabel}</StatusPill>
                  <span className="text-[10px] text-slate-500">Frek <span className="font-semibold text-slate-700 tabular-nums">{c.frekvens}</span></span>
                </div>
                <div className="flex items-center justify-between mt-1.5 text-[11px]">
                  <span><span className="text-slate-500">ROAS </span><span className={`font-semibold tabular-nums ${c.status === "crit" ? "text-rose-600" : c.status === "warn" ? "text-amber-600" : "text-emerald-600"}`}>{c.roas}</span></span>
                  <span><span className="text-slate-500">CTR </span><span className="font-semibold tabular-nums text-slate-800">{c.ctr}</span></span>
                </div>
                <div className="flex gap-1.5 mt-3">
                  <button className="flex-1 text-[10px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-pause-${i}`}>▢ Pause</button>
                  <button className={`flex-1 text-[10px] ${accent.bg} text-white rounded px-2 py-1`} data-testid={`btn-scale-${i}`}>↗ Skalér</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Topp-annonser ROAS" subtitle="Siste 14 dager" className="col-span-7">
          <Bars data={toppRoasData} color={accent.hex} labels={toppRoasLabels} height={180} highlight={0} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Beste: <span className="font-semibold text-slate-800">Bronze Glow V3</span> — 6,2x</div>
            <div>Snitt topp 8: <span className="font-semibold text-slate-800">4,9x</span></div>
          </div>
        </Card>

        <Card
          title="Trøtt — bør byttes"
          subtitle="Frekvens over 4 og fallende CTR"
          className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-replace-all">Bytt alle →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {trotte.map((t, i) => (
              <li key={i} className="py-2.5 flex items-center gap-3" data-testid={`row-trott-${i}`}>
                <div className={`w-12 h-12 rounded bg-gradient-to-br ${t.grad} shrink-0`} />
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-medium text-slate-800 truncate">{t.navn}</div>
                  <div className="text-[10px] text-slate-500">Frekvens <span className="font-semibold text-slate-700 tabular-nums">{t.frekvens}</span></div>
                </div>
                <div className="text-right text-[11px] tabular-nums">
                  <div className="text-slate-500">CTR for: <span className="font-semibold text-slate-700">{t.ctrFor}</span></div>
                  <div className="text-rose-600">CTR nå: <span className="font-semibold">{t.ctrNa}</span></div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtKampanje && <KampanjeDetaljDrawerOverlay record={valgtKampanje} onClose={() => setValgtKampanje(null)} />}
    </>
  );
}
