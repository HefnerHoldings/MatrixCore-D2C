import { useCallback, useMemo } from "react";
import { useSearch } from "wouter";
import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, StatusPill, Sparkline, ACCENTS } from "./_shell";
import { ArtikkelEditorFullskjermOverlay, ArtikkelRecord } from "./ArtikkelEditorFullskjerm";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.violet;

type ArtikkelFilter = "alle" | "produkt" | "ko" | "review";

const FILTER_META: Record<ArtikkelFilter, {
  navId: string;
  pageCrumb: string;
  pageTitle: string;
  pageSubtitle: string;
  heading: string;
  subHeading: string;
  defaultChip: number;
  match?: (r: Row) => boolean;
}> = {
  alle: {
    navId: "art",
    pageCrumb: "Artikler",
    pageTitle: "Artikler",
    pageSubtitle: "Alle redaksjonelle og AI-genererte artikler — sortér, filtrér og publiser.",
    heading: "Artikler — alle 142",
    subHeading: "102 publisert, 28 utkast, 12 i review, 18 publisert siste 7 dager.",
    defaultChip: 0,
  },
  produkt: {
    navId: "prod",
    pageCrumb: "Produkt-tekster",
    pageTitle: "Produkt-tekster",
    pageSubtitle: "Produktbeskrivelser, USP-tekster og kategori-intro — koblet til PIM.",
    heading: "Produkt-tekster — 38 SKU-er",
    subHeading: "24 publisert, 8 AI-utkast venter på review, 6 SKU-er mangler tekst.",
    defaultChip: 4,
    match: (r) => r.fAi || /produkt|sku|guide|moisturizer|drops|mousse|spf|balm|oil/i.test(r.t),
  },
  ko: {
    navId: "ko",
    pageCrumb: "Generering-kø",
    pageTitle: "Generering-kø",
    pageSubtitle: "AI-utkast i produksjon — venter på syntese, fakta-sjekk eller review.",
    heading: "Generering-kø — 14 jobber",
    subHeading: "9 i syntese, 3 venter på fakta-sjekk, 2 klare for review-overlevering.",
    defaultChip: 2,
    match: (r) => r.statusTone === "neutral" || (r.fAi === true && r.statusTone !== "ok"),
  },
  review: {
    navId: "review",
    pageCrumb: "Til review",
    pageTitle: "Til review",
    pageSubtitle: "AI-utkast som krever menneskelig godkjenning før publisering.",
    heading: "Til review — 12 artikler",
    subHeading: "3 over SLA-frist (>24 t), 6 nye i dag, 3 venter på forfatter-respons.",
    defaultChip: 3,
    match: (r) => r.statusTone === "warn",
  },
};

function parseFilter(search: string): ArtikkelFilter {
  const v = new URLSearchParams(search).get("filter");
  if (v === "produkt" || v === "ko" || v === "review") return v;
  return "alle";
}

function buildNav(activeId: string): NavSection[] {
  const isActive = (id: string) => id === activeId;
  return [
    { label: "OVERSIKT", items: [
      { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: !activeId.length },
      { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
      { id: "ai", label: "AI-senter", icon: <span>◎</span> },
    ]},
    { label: "INNHOLD", items: [
      { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142, active: isActive("art") },
      { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
      { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
      { id: "prod", label: "Produkt-tekster", icon: <span>▣</span>, active: isActive("prod") },
      { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
    ]},
    { label: "GENERERING", items: [
      { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14, active: isActive("ko") },
      { id: "review", label: "Til review", icon: <span>!</span>, badge: 12, active: isActive("review") },
      { id: "auto", label: "Innholds-automatikk", icon: <span>↻</span>, badge: 8 },
    ]},
    { label: "SEO", items: [
      { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
      { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
    ]},
  ];
}

type Tone = "ok" | "warn" | "crit" | "info" | "neutral";
type Row = {
  t: string;
  forf: string;
  fInit: string;
  fAi?: boolean;
  status: string;
  statusTone: Tone;
  visn: string;
  spark: number[];
  konv: string;
  endret: string;
};

const artikler: Row[] = [
  { t: "Slik velger du selvbruning som passer hudtonen din", forf: "Solveig E.", fInit: "SE", status: "Publisert", statusTone: "ok", visn: "12 480", spark: [12,18,22,28,32,38,42], konv: "4,8 %", endret: "i går" },
  { t: "5 myter om SPF50 — hva sier forskningen", forf: "Henrik V.", fInit: "HV", status: "Publisert", statusTone: "ok", visn: "8 720", spark: [22,24,26,28,32,36,38], konv: "3,9 %", endret: "for 2 dager" },
  { t: "Bronze Glow Drops — komplett guide for nybegynnere", forf: "AI-utkast", fInit: "AI", fAi: true, status: "Til review", statusTone: "warn", visn: "—", spark: [0,0,0,0,0,0,0], konv: "—", endret: "for 4 t" },
  { t: "After-sun ritualer — slik forlenger du brunfargen", forf: "Solveig E.", fInit: "SE", status: "Publisert", statusTone: "ok", visn: "6 240", spark: [8,12,16,22,28,32,36], konv: "5,2 %", endret: "for 3 dager" },
  { t: "Solskin Oil vs Tinted Moisturizer — hva passer deg", forf: "Henrik V.", fInit: "HV", status: "Utkast", statusTone: "neutral", visn: "—", spark: [0,0,0,0,0,0,0], konv: "—", endret: "for 6 t" },
  { t: "Sommer 2026 — kampanjeside for Bronze Glow", forf: "Marius O.", fInit: "MO", status: "Planlagt", statusTone: "info", visn: "—", spark: [0,0,0,0,0,0,0], konv: "—", endret: "i går" },
  { t: "Self-Tan Mousse Light — produkttekst", forf: "AI-utkast", fInit: "AI", fAi: true, status: "Til review", statusTone: "warn", visn: "—", spark: [0,0,0,0,0,0,0], konv: "—", endret: "for 8 t" },
  { t: "Slik unngår du striper med selvbruning", forf: "Solveig E.", fInit: "SE", status: "Publisert", statusTone: "ok", visn: "5 880", spark: [4,8,18,28,32,28,24], konv: "6,1 %", endret: "for 5 dager" },
  { t: "After-Sun Balm — pleieråd fra dermatolog", forf: "Ingrid H.", fInit: "IH", status: "Publisert", statusTone: "ok", visn: "4 120", spark: [10,14,18,22,24,28,30], konv: "4,2 %", endret: "for 6 dager" },
  { t: "SPF50 Mineral — hvorfor mineralfilter er trygt", forf: "Henrik V.", fInit: "HV", status: "Utkast", statusTone: "neutral", visn: "—", spark: [0,0,0,0,0,0,0], konv: "—", endret: "i dag" },
  { t: "Sommerguide — hud, sol og selvbruning", forf: "AI-utkast", fInit: "AI", fAi: true, status: "Publisert", statusTone: "ok", visn: "9 380", spark: [18,22,26,30,34,40,44], konv: "5,8 %", endret: "for 7 dager" },
  { t: "Tinted Moisturizer — slik bruker du den hver dag", forf: "Marius O.", fInit: "MO", status: "Til review", statusTone: "warn", visn: "—", spark: [0,0,0,0,0,0,0], konv: "—", endret: "for 12 t" },
];

const filterChips = ["Alle (142)", "Publisert (102)", "Utkast (28)", "Til review (12)", "AI-generert (38)"];

export default function Artikler() {
  // wouter sin useSearch reagerer både på popstate (back/forward) OG på
  // programmatisk navigasjon via setLocation/pushState — slik at filter-vyen
  // oppdateres umiddelbart når brukeren klikker en annen innhold-nav-id
  // (f.eks. Produkt-tekster → Generering-kø) selv om pathname forblir
  // /admin/p/Artikler og bare query-strengen endres.
  const search = useSearch();
  const filter = useMemo<ArtikkelFilter>(() => parseFilter(search), [search]);

  const meta = FILTER_META[filter];
  const visibleRows = useMemo(
    () => (meta.match ? artikler.filter(meta.match) : artikler),
    [meta],
  );
  const navItems = useMemo(() => buildNav(meta.navId), [meta.navId]);

  const resolveArtikkel = useCallback((id: string): ArtikkelRecord | null => {
    if (id === "ny-artikkel") return { id: "ny-artikkel", tittel: "Ny artikkel — uten tittel", forfatter: "Ny redaktør", status: "Utkast" };
    const idx = Number(id);
    if (!Number.isInteger(idx) || idx < 0 || idx >= artikler.length) return null;
    const r = artikler[idx];
    return { id: String(idx), tittel: r.t, forfatter: r.forf, status: r.status };
  }, []);
  const [valgtArtikkel, setValgtArtikkel] = useOverlayParam<ArtikkelRecord>("artikkel", resolveArtikkel);
  return (
    <>
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", meta.pageCrumb]}
      pageTitle={meta.pageTitle}
      pageSubtitle={meta.pageSubtitle}
      nav={navItems}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-articles">↧ Eksporter liste</button>
          <button onClick={() => setValgtArtikkel({ id: "ny-artikkel", tittel: "Ny artikkel — uten tittel", forfatter: "Ny redaktør", status: "Utkast" }, "ny-artikkel")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-article">+ Ny artikkel</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-artikler-heading">{meta.heading}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-artikler-sub">{meta.subHeading}</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="PUBLISERT" value="142" sub="totalt katalog" delta="+18 siste 7 d" deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="UTKAST" value="28" sub="hovedsakelig nye AI-tekster" delta="+6 siden mandag" deltaTone="neutral" icon="▤" />
        <KpiCard accent={accent} label="TIL REVIEW" value="12" sub="3 over SLA-frist" delta="+2 siste 24 t" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="PUBLISERT 7d" value="18" sub="snitt 2,6 / dag" delta="+24 % MoM" deltaTone="up" icon="◎" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "INNHOLDS-GAP", text: "«spray tan vs lotion» har 1 240 søk/mnd — vi har ingen artikkel", sub: "Generer artikkel — estimert +18 % organisk trafikk på 30 dager." },
          { tone: "advarsel", label: "REVIEW-KØ", text: "3 AI-utkast er over SLA-frist (>24 t)", sub: "Tildel til Solveig E. — hun har ledig kapasitet i ettermiddag." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card
        title={meta.pageTitle}
        subtitle={`Viser ${visibleRows.length} av ${artikler.length} — sortert etter sist endret`}
        className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                placeholder="Søk i tittel, forfatter…"
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-articles"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
            <select
              className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-600"
              data-testid="select-sort-articles"
            >
              <option>Sist endret</option>
              <option>Visninger</option>
              <option>Konvertering</option>
              <option>Tittel A–Å</option>
            </select>
          </div>
        }
      >
        <div className="flex flex-wrap gap-1.5 mb-4">
          {filterChips.map((c, i) => (
            <button
              key={c}
              className={`text-[11px] px-2.5 py-1 rounded-full border transition ${i === meta.defaultChip ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
              data-testid={`chip-filter-${i}`}
            >
              {c}
            </button>
          ))}
        </div>

        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Tittel</th>
              <th className="text-left">Forfatter</th>
              <th className="text-left">Status</th>
              <th className="text-right">Visninger 7 d</th>
              <th className="text-right">Konvertering</th>
              <th className="text-right">Sist endret</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-[12px] text-slate-400" data-testid="text-empty-rows">Ingen artikler matcher dette filteret.</td></tr>
            )}
            {visibleRows.map((r) => {
              const i = artikler.indexOf(r);
              return (
              <tr key={i} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60 cursor-pointer" onClick={() => setValgtArtikkel({ id: String(i), tittel: r.t, forfatter: r.forf, status: r.status }, String(i))} data-testid={`row-article-${i}`}>
                <td className="py-2.5 font-medium text-slate-800 max-w-md truncate">{r.t}</td>
                <td>
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-6 h-6 rounded-full text-[9px] grid place-items-center font-semibold ${r.fAi ? "bg-slate-200 text-slate-700" : `${accent.bg} text-white`}`}
                    >
                      {r.fInit}
                    </div>
                    <span className="text-[12px] text-slate-700">{r.forf}</span>
                  </div>
                </td>
                <td><StatusPill tone={r.statusTone}>{r.status}</StatusPill></td>
                <td className="text-right">
                  <div className="flex items-center justify-end gap-2">
                    {r.visn !== "—" && <Sparkline data={r.spark} color={accent.hex} height={20} />}
                    <span className="tabular-nums font-semibold text-slate-800 text-[12px]">{r.visn}</span>
                  </div>
                </td>
                <td className="text-right tabular-nums text-slate-600 text-[12px]">{r.konv}</td>
                <td className="text-right text-[11px] text-slate-500">{r.endret}</td>
              </tr>
              );
            })}
          </tbody>
        </table>

        <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
          <span>Viser {visibleRows.length} av {artikler.length} artikler</span>
          <div className="flex items-center gap-1">
            <button className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50" data-testid="btn-page-prev">← Forrige</button>
            <span className="px-2">Side 1 / 12</span>
            <button className={`px-2 py-1 rounded ${accent.bg} text-white`} data-testid="btn-page-next">Neste →</button>
          </div>
        </div>
      </Card>
      </div>
    </NerveShell>
    {valgtArtikkel && <ArtikkelEditorFullskjermOverlay record={valgtArtikkel} onClose={() => setValgtArtikkel(null)} />}
    </>
  );
}
