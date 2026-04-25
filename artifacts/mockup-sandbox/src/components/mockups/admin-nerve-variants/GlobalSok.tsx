import { NerveShell, AiInsightRow, Card, ACCENTS, NavSection, ReactNode } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "MATRIXCORE", items: [
    { id: "start", label: "Start", icon: <span>⌂</span>, dot: true },
    { id: "sok", label: "Global søk", icon: <span>⌕</span>, active: true },
    { id: "varsler", label: "Varsler", icon: <span>◔</span>, badge: 7 },
  ]},
  { label: "HUBS", items: [
    { id: "hub-nett", label: "Nettbutikk", icon: <span>$</span>, badge: "24" },
    { id: "hub-innhold", label: "Innhold & SEO", icon: <span>✎</span>, badge: "3" },
    { id: "hub-marked", label: "Markedsføring", icon: <span>◎</span> },
    { id: "hub-kobl", label: "Koblinger", icon: <span>⊕</span>, badge: "8" },
  ]},
  { label: "VERKTØY", items: [
    { id: "ai", label: "AI-assistent", icon: <span>◇</span> },
    { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span> },
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span> },
  ]},
];

type Source = "ORDRE" | "ARTIKLER" | "KAMPANJER" | "KUNDER" | "PRODUKTER";
const sourceCfg: Record<Source, { bg: string; mark: string; markBg: string }> = {
  ORDRE:     { bg: "bg-blue-50 text-blue-700",       mark: "$", markBg: "bg-blue-500" },
  ARTIKLER:  { bg: "bg-violet-50 text-violet-700",   mark: "✎", markBg: "bg-violet-500" },
  KAMPANJER: { bg: "bg-pink-50 text-pink-700",       mark: "◎", markBg: "bg-pink-500" },
  KUNDER:    { bg: "bg-amber-50 text-amber-700",     mark: "◉", markBg: "bg-amber-500" },
  PRODUKTER: { bg: "bg-emerald-50 text-emerald-700", mark: "▣", markBg: "bg-emerald-500" },
};

const HL = ({ children }: { children: ReactNode }) => (
  <mark className="bg-cyan-100 text-cyan-900 rounded px-0.5">{children}</mark>
);

type ResultRow = { titleNode: ReactNode; ctxNode: ReactNode; meta: string };

const ordreRows: ResultRow[] = [
  { titleNode: <>Ordre #4892 — Anna Bergersen</>, ctxNode: "Self-Tan Mousse Light + Bronze Glow Drops · kr 1 240", meta: "for 2 t · royal-tan.no" },
  { titleNode: <>Ordre #4881 — Marius Olsen</>,   ctxNode: "Bronze Glow Drops · kr 689",                          meta: "for 4 t · royal-tan.no" },
  { titleNode: <>Ordre #4877 — Solveig Eide</>,   ctxNode: "After-Sun Balm + SPF50 Mineral · kr 1 480",            meta: "for 6 t · royal-tan.no" },
];

const artikkelRows: ResultRow[] = [
  { titleNode: <>Sommerguide — hud, sol og selvbruning 2026</>,
    ctxNode: <>…en guide til <HL>sommer 2026</HL> der vi viser hvordan du forbereder huden 4 uker før…</>,
    meta: "publisert 18. mar · 9 380 visn." },
  { titleNode: <>Slik forbereder du huden til <HL>sommer 2026</HL></>,
    ctxNode: <>…før <HL>sommer 2026</HL>-sesongen anbefaler vi å starte 4 uker i forveien med…</>,
    meta: "publisert 12. mar · 6 240 visn." },
  { titleNode: <>Bronze Glow — kampanjeside <HL>Sommer 2026</HL></>,
    ctxNode: <>…landingsside for <HL>sommer 2026</HL>-kampanjen med Bronze Glow Drops som hovedprodukt…</>,
    meta: "utkast · Marius O." },
];

const kampanjeRows: ResultRow[] = [
  { titleNode: <><HL>Sommer 2026</HL> — Bronze Glow</>,         ctxNode: "Aktiv kampanje · Meta + Instagram · ROAS 5.8x",       meta: "12. mar – 30. sep 2026" },
  { titleNode: <><HL>Sommer 2026</HL> — Influencer-pakke</>,    ctxNode: "Planlagt · 8 influensere · budsjett kr 180 000",      meta: "lansering 5. mai 2026" },
  { titleNode: <><HL>Sommer 2026</HL> — VIP tidlig tilgang</>,  ctxNode: "E-post-flow · 3 sendinger · åpning 48%",              meta: "Klaviyo · 2 432 mottakere" },
];

const kundeRows: ResultRow[] = [
  { titleNode: "Anna Bergersen", ctxNode: <>VIP · 12 ordre · interessert i <HL>Sommer 2026</HL>-pakken</>,    meta: "anna@royal-tan.no" },
  { titleNode: "Henrik Vatn",    ctxNode: <>Påmeldt <HL>Sommer 2026</HL>-flow · ingen ordre ennå</>,            meta: "henrik.vatn@gmail.com" },
  { titleNode: "Solveig Eide",   ctxNode: <>3 ordre siste 30 d · åpnet <HL>Sommer 2026</HL>-e-post 4 ggr</>,    meta: "solveig@eide.no" },
];

const produktRows: ResultRow[] = [
  { titleNode: <>Bronze Glow Drops — <HL>Sommer 2026</HL> Edition</>, ctxNode: "Begrenset utgave · 234 stk på lager Oslo",        meta: "SKU BG-2026-LE · kr 489" },
  { titleNode: <>Self-Tan Mousse Light</>,                            ctxNode: <>Topp-produkt for <HL>Sommer 2026</HL>-kampanjen</>, meta: "SKU STM-LIGHT · kr 389" },
  { titleNode: <>After-Sun Balm Sommer-bundle</>,                     ctxNode: <>Bundle <HL>Sommer 2026</HL> · Balm + SPF50</>,      meta: "SKU ASB-BUNDLE-26 · kr 590" },
];

const filterCounts = [
  { id: "ordre",     label: "Ordre",     count: 18, accent: "text-blue-700" },
  { id: "artikler",  label: "Artikler",  count: 32, accent: "text-violet-700" },
  { id: "kampanjer", label: "Kampanjer", count: 14, accent: "text-pink-700" },
  { id: "kunder",    label: "Kunder",    count: 28, accent: "text-amber-700" },
  { id: "produkter", label: "Produkter", count: 12, accent: "text-emerald-700" },
];

function ResultGroup({ source, count, rows }: { source: Source; count: number; rows: ResultRow[] }) {
  const cfg = sourceCfg[source];
  const sourceTitle = source.charAt(0) + source.slice(1).toLowerCase();
  return (
    <div className="mb-5 last:mb-0">
      <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${cfg.markBg}`}>{cfg.mark}</span>
          <span className="text-[12px] font-semibold text-slate-800">{sourceTitle} ({count})</span>
        </div>
        <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-show-all-${source.toLowerCase()}`}>
          Se alle {count} →
        </button>
      </div>
      <ul className="divide-y divide-slate-100">
        {rows.map((r, i) => (
          <li key={i} className="flex items-start gap-3 py-2.5" data-testid={`result-${source.toLowerCase()}-${i}`}>
            <span className={`inline-grid place-items-center w-7 h-7 rounded text-[11px] font-bold text-white ${cfg.markBg} shrink-0 mt-0.5`}>{cfg.mark}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-slate-800">{r.titleNode}</span>
                <span className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${cfg.bg}`}>{source}</span>
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">{r.ctxNode}</div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">{r.meta}</div>
            </div>
            <button className={`text-[11px] ${accent.text} font-medium hover:underline shrink-0 mt-1`} data-testid={`btn-open-${source.toLowerCase()}-${i}`}>Åpne →</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function GlobalSok() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Global søk"]}
      pageTitle="Global søk"
      pageSubtitle="Søk på tvers av ordre, artikler, kampanjer, kunder og produkter"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-advanced-search">⌕ Avansert søk</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-search">✓ Lagre søk</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Søkeresultater</div>
        <div className="text-sm text-slate-500 mt-0.5">248 treff i alle 5 kilder · sortert etter relevans</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-2xl">⌕</span>
          <input
            type="text"
            defaultValue="sommer 2026"
            placeholder="Søk på tvers av alle hubs — ordre, kunder, artikler, kampanjer, produkter ..."
            className="w-full h-16 text-base bg-white border-2 border-slate-300 rounded-xl pl-12 pr-20 focus:outline-none focus:border-cyan-500"
            data-testid="input-global-search"
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded px-2 py-1">Ctrl K</span>
        </div>

        <div className="flex items-center gap-1.5 mt-4 flex-wrap">
          {[
            { id: "alle", label: "Alle", count: "1 248", active: true },
            { id: "ordre", label: "Ordre", count: "142" },
            { id: "kunder", label: "Kunder", count: "412" },
            { id: "artikler", label: "Artikler", count: "184" },
            { id: "kampanjer", label: "Kampanjer", count: "28" },
            { id: "produkter", label: "Produkter", count: "87" },
            { id: "sider", label: "Sider", count: "47" },
            { id: "annet", label: "Annet", count: "348" },
          ].map((c) => (
            <button
              key={c.id}
              className={`text-[12px] px-3 py-1.5 rounded-full border transition ${c.active ? `${accent.bg} text-white border-transparent font-semibold` : "border-slate-200 text-slate-600 bg-white hover:bg-slate-50"}`}
              data-testid={`chip-type-${c.id}`}
            >
              {c.label} <span className={`tabular-nums font-mono ${c.active ? "opacity-80" : "text-slate-400"}`}>{c.count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 mt-3 flex-wrap">
          <span className="text-[10px] tracking-wider text-slate-500 uppercase font-mono mr-1">Siste søk:</span>
          {["anna bergersen", "self-tan mousse", "#4892", "ROAS desember", "vipps utbetaling", "logo brand-kit"].map((q, i) => (
            <button
              key={i}
              className="text-[12px] px-3 py-1 rounded-full border border-slate-200 text-slate-600 bg-slate-50 hover:bg-slate-100"
              data-testid={`chip-recent-${i}`}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "AI-TOLKNING", text: "Søket tolket som «Sommer 2026-kampanjen og relaterte artikler/ordre»", sub: "Resultater er rangert etter relevans for Sommer 2026-pakken — Bronze Glow Drops står sentralt." },
          { tone: "advarsel", label: "FORSLAG",     text: "248 treff er mye — vil du snevre inn til kun «aktive kampanjer» eller siste 30 d?", sub: "Det reduserer treffene til 38 og gir et tydeligere bilde av pågående arbeid." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filtre" subtitle="Begrens søket per kilde" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Kilder</div>
              <div className="space-y-1.5">
                {filterCounts.map((f) => (
                  <label key={f.id} className="flex items-center justify-between text-slate-700" data-testid={`filter-source-${f.id}`}>
                    <span className="flex items-center gap-2">
                      <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid={`checkbox-source-${f.id}`} />
                      <span>{f.label}</span>
                    </span>
                    <span className={`text-[11px] tabular-nums font-mono ${f.accent}`}>{f.count}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Eier</div>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-700" data-testid="select-owner">
                <option>Alle eiere</option>
                <option>Silje Larsen</option>
                <option>Marius Olsen</option>
                <option>Solveig Eide</option>
                <option>Henrik Vatn</option>
              </select>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Status</div>
              <div className="space-y-1.5">
                {["Aktiv", "Utkast", "Pauset", "Arkivert"].map((s) => (
                  <label key={s} className="flex items-center gap-2 text-slate-700" data-testid={`filter-status-${s.toLowerCase()}`}>
                    <input type="checkbox" defaultChecked={s === "Aktiv"} className="rounded border-slate-300" data-testid={`checkbox-status-${s.toLowerCase()}`} />
                    <span>{s}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <label className="flex items-center justify-between text-slate-700" data-testid="filter-only-mine">
                <span>Kun mine</span>
                <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-only-mine" />
              </label>
            </div>
          </div>
        </Card>

        <Card title="Resultater" subtitle="248 treff · gruppert per kilde" className="col-span-9"
          action={
            <select className="text-[11px] border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-600" data-testid="select-sort-results">
              <option>Sortér: Relevans</option>
              <option>Sortér: Nyeste først</option>
              <option>Sortér: Eldste først</option>
              <option>Sortér: Tittel A–Å</option>
            </select>
          }
        >
          <ResultGroup source="ORDRE"     count={18} rows={ordreRows} />
          <ResultGroup source="ARTIKLER"  count={32} rows={artikkelRows} />
          <ResultGroup source="KAMPANJER" count={14} rows={kampanjeRows} />
          <ResultGroup source="KUNDER"    count={28} rows={kundeRows} />
          <ResultGroup source="PRODUKTER" count={12} rows={produktRows} />

          <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            <span>Viser 15 av 248 treff</span>
            <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid="btn-load-more">Last flere resultater →</button>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
