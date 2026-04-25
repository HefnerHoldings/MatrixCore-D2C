import { useState } from "react";
import { NerveShell, NavSection, AiInsightRow, Card, ACCENTS } from "./_shell";
import { BulkOpplasterModalOverlay } from "./BulkOpplasterModal";

const accent = ACCENTS.violet;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142 },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
    { id: "prod", label: "Produkt-tekster", icon: <span>▣</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span>, active: true },
  ]},
  { label: "GENERERING", items: [
    { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
    { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
    { id: "auto", label: "Innholds-automatikk", icon: <span>↻</span>, badge: 8 },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
  ]},
];

type MediaTile = {
  navn: string;
  type: "JPG" | "PNG" | "MP4";
  brukt: number;
  ai?: boolean;
  c1: string;
  c2: string;
};

const tiles: MediaTile[] = [
  { navn: "bronze-glow-hero.jpg",       type: "JPG", brukt: 8,  c1: "#D4AF37", c2: "#7C3AED" },
  { navn: "self-tan-mousse-pack.png",   type: "PNG", brukt: 12, c1: "#7C3AED", c2: "#0F172A" },
  { navn: "after-sun-balm-flatlay.jpg", type: "JPG", brukt: 5,  c1: "#F59E0B", c2: "#92400E" },
  { navn: "sommer-2026-poolside.mp4",   type: "MP4", brukt: 3,  c1: "#0EA5E9", c2: "#1E3A8A" },
  { navn: "spf50-mineral-tube.png",     type: "PNG", brukt: 7,  c1: "#A78BFA", c2: "#4C1D95" },
  { navn: "tinted-moisturizer-skin.jpg", type: "JPG", brukt: 4,  c1: "#FB923C", c2: "#7C2D12" },
  { navn: "ai-bronze-glow-droplet.png", type: "PNG", brukt: 0,  ai: true, c1: "#EC4899", c2: "#831843" },
  { navn: "solskin-oil-bottle.jpg",     type: "JPG", brukt: 9,  c1: "#FBBF24", c2: "#78350F" },
  { navn: "marianne-portrett-04.jpg",   type: "JPG", brukt: 6,  c1: "#C084FC", c2: "#581C87" },
  { navn: "sommerguide-hero.jpg",       type: "JPG", brukt: 2,  c1: "#10B981", c2: "#064E3B" },
  { navn: "ai-after-sun-ritual.png",    type: "PNG", brukt: 0,  ai: true, c1: "#06B6D4", c2: "#164E63" },
  { navn: "bronze-glow-hands.jpg",      type: "JPG", brukt: 3,  c1: "#D97706", c2: "#451A03" },
  { navn: "kampanje-sommer-loop.mp4",   type: "MP4", brukt: 1,  c1: "#3B82F6", c2: "#172554" },
  { navn: "self-tan-step-by-step.png",  type: "PNG", brukt: 4,  c1: "#8B5CF6", c2: "#2E1065" },
  { navn: "ai-poolside-sunrise.jpg",    type: "JPG", brukt: 0,  ai: true, c1: "#F472B6", c2: "#500724" },
  { navn: "spf-tube-macro.png",         type: "PNG", brukt: 5,  c1: "#A855F7", c2: "#3B0764" },
  { navn: "after-sun-flatlay-02.jpg",   type: "JPG", brukt: 2,  c1: "#F59E0B", c2: "#7C2D12" },
  { navn: "bronze-glow-promo-cut.mp4",  type: "MP4", brukt: 4,  c1: "#0891B2", c2: "#083344" },
];

const filterChips = ["Alle (1 335)", "Bilder (1 248)", "Videoer (87)", "Ikke brukt (142)", "AI-generert (38)"];

const typeBadgeBg: Record<MediaTile["type"], string> = {
  JPG: "bg-amber-500/90",
  PNG: "bg-violet-500/90",
  MP4: "bg-cyan-500/90",
};

export default function Mediebibliotek() {
  const [showOpplaster, setShowOpplaster] = useState(false);
  return (
    <>
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Mediebibliotek"]}
      pageTitle="Mediebibliotek"
      pageSubtitle="Bilder, videoer og AI-generert grafikk — én kilde for alt visuelt innhold."
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-new-folder">+ Ny mappe</button>
          <button onClick={() => setShowOpplaster(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-upload-media">⊕ Last opp</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Mediebibliotek</div>
        <div className="text-sm text-slate-500 mt-0.5">1 248 bilder, 87 videoer, 4,2 GB total lagring — 142 ressurser ikke brukt på publisert innhold.</div>
      </div>

      <Card title="">
        <div className="grid grid-cols-12 gap-5">
          <div className="col-span-7">
            <div
              onClick={() => setShowOpplaster(true)}
              className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center cursor-pointer hover:border-violet-400 transition"
              data-testid="dropzone-upload"
            >
              <div className="text-sm font-medium text-slate-700">⊕ Slipp filer her — eller klikk for å bla</div>
              <div className="text-[11px] text-slate-500 mt-2">Støtter PNG, JPG, MP4, SVG, AI-generert (PSD ved import). Maks 100 MB per fil.</div>
            </div>
          </div>

          <div className="col-span-5 flex flex-col gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase">Lagring</div>
                <button className={`text-[11px] ${accent.text} hover:underline`} data-testid="link-buy-storage">Kjøp mer plass</button>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-violet-500" style={{ width: "49.6%" }} />
              </div>
              <div className="text-[11px] text-slate-500 mt-1.5">12,4 GB / 25 GB · 49,6%</div>
            </div>

            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Type</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "Alle 412", slug: "alle", active: true },
                  { label: "Bilder 287", slug: "bilder", active: false },
                  { label: "Videoer 38", slug: "videoer", active: false },
                  { label: "Vektor 64", slug: "vektor", active: false },
                  { label: "AI-generert 23", slug: "ai", active: false },
                ].map((c) => (
                  <button
                    key={c.slug}
                    className={`text-[11px] px-2.5 py-1 rounded-full border transition ${c.active ? "bg-violet-500 text-white border-violet-500 font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid={`chip-type-${c.slug}`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Card>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "UBRUKTE RESSURSER", text: "142 filer (820 MB) har ingen referanser — eldste er 14 mnd gammel", sub: "Arkiver eller slett for å frigi plass og rydde opp i søk-resultater." },
          { tone: "mulighet", label: "AI-BATCH KLAR", text: "32 nye produktbilder generert av AI venter godkjenning", sub: "Royal Tan kampanje-pakke — 8 hero, 16 lifestyle, 8 detalj. Klar for publisering." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Mediebibliotek"
        subtitle="18 ressurser vist — sortert etter sist lastet opp"
        className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                placeholder="Søk i filnavn, alt-tekst…"
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-media"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
            <div className="flex border border-slate-200 rounded-md overflow-hidden">
              <button className={`text-[11px] px-2.5 py-1.5 ${accent.soft} ${accent.text} font-semibold`} data-testid="btn-view-grid">▦ Grid</button>
              <button className="text-[11px] px-2.5 py-1.5 text-slate-500 hover:bg-slate-50" data-testid="btn-view-list">≡ Liste</button>
            </div>
          </div>
        }
      >
        <div className="flex flex-wrap gap-1.5 mb-4">
          {filterChips.map((c, i) => (
            <button
              key={c}
              className={`text-[11px] px-2.5 py-1 rounded-full border transition ${i === 0 ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
              data-testid={`chip-media-filter-${i}`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-6 gap-3">
          {tiles.map((t, i) => (
            <div key={i} className="group" data-testid={`tile-media-${i}`}>
              <div
                className="relative w-full rounded-md overflow-hidden border border-slate-200"
                style={{
                  aspectRatio: "16 / 9",
                  background: `linear-gradient(135deg, ${t.c1} 0%, ${t.c2} 100%)`,
                }}
              >
                <span className={`absolute top-1.5 left-1.5 text-[9px] font-mono font-semibold text-white px-1.5 py-0.5 rounded ${typeBadgeBg[t.type]}`}>
                  {t.type}
                </span>
                {t.ai && (
                  <span className="absolute top-1.5 right-1.5 text-[9px] font-mono font-semibold text-white px-1.5 py-0.5 rounded bg-black/60">
                    AI
                  </span>
                )}
                {t.type === "MP4" && (
                  <span className="absolute inset-0 grid place-items-center text-white/90 text-2xl">●</span>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition" />
              </div>
              <div className="mt-1.5">
                <div className="text-[11px] text-slate-700 truncate font-medium">{t.navn}</div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {t.brukt === 0 ? <span className="text-amber-600">Ikke brukt</span> : <>Brukt på {t.brukt} {t.brukt === 1 ? "side" : "sider"}</>}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between mt-5 pt-4 border-t border-slate-100 text-[11px] text-slate-500">
          <span>Viser 18 av 1 335 ressurser</span>
          <div className="flex items-center gap-1">
            <button className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50" data-testid="btn-media-prev">↶ Forrige</button>
            <span className="px-2">Side 1 / 75</span>
            <button className={`px-2 py-1 rounded ${accent.bg} text-white`} data-testid="btn-media-next">Neste →</button>
          </div>
        </div>
      </Card>
      </div>
    </NerveShell>
    {showOpplaster && <BulkOpplasterModalOverlay onClose={() => setShowOpplaster(false)} />}
    </>
  );
}
