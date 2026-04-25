import { NerveShell, NavSection, AiInsightRow, Card, Sparkline, StatusPill, ACCENTS } from "./_shell";

const accent = ACCENTS.violet;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142 },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28, active: true },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
    { id: "prod", label: "Produkt-tekster", icon: <span>▣</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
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

type PageType = "Hovedside" | "Landingsside" | "Juridisk";
type Tone = "ok" | "warn" | "crit" | "info" | "neutral";

const typeChip: Record<PageType, string> = {
  Hovedside:    "bg-violet-50 text-violet-700",
  Landingsside: "bg-pink-50 text-pink-700",
  Juridisk:     "bg-slate-100 text-slate-600",
};

type PageRow = {
  tittel: string;
  slug: string;
  type: PageType;
  status: string;
  statusTone: Tone;
  visn: string;
  spark: number[];
  konv: string;
  endret: string;
  abFlag?: boolean;
};

const sider: PageRow[] = [
  { tittel: "Forsiden",                     slug: "/",                  type: "Hovedside",    status: "Publisert", statusTone: "ok",      visn: "24 820", spark: [18,22,26,28,32,38,42], konv: "4,2 %", endret: "i går" },
  { tittel: "Om Royal Tan",                 slug: "/om",                type: "Hovedside",    status: "Publisert", statusTone: "ok",      visn: "8 480",  spark: [12,14,16,18,20,22,24], konv: "2,1 %", endret: "for 2 dager" },
  { tittel: "Slik fungerer det",            slug: "/slik-fungerer-det", type: "Hovedside",    status: "Publisert", statusTone: "ok",      visn: "12 240", spark: [10,14,18,22,26,30,34], konv: "3,8 %", endret: "for 3 dager" },
  { tittel: "Sommer 2026 — Bronze Glow",    slug: "/sommer-2026",       type: "Landingsside", status: "Publisert", statusTone: "ok",      visn: "18 480", spark: [22,28,34,40,48,52,58], konv: "7,2 %", endret: "for 4 t", abFlag: true },
  { tittel: "VIP-klubb innmelding",         slug: "/vip",               type: "Landingsside", status: "Publisert", statusTone: "ok",      visn: "6 240",  spark: [14,18,22,24,26,30,32], konv: "5,4 %", endret: "i går", abFlag: true },
  { tittel: "Kontakt",                      slug: "/kontakt",           type: "Hovedside",    status: "Publisert", statusTone: "ok",      visn: "1 240",  spark: [4,6,8,7,9,10,12],     konv: "0,8 %", endret: "for 7 dager" },
  { tittel: "Vilkår",                       slug: "/vilkar",            type: "Juridisk",     status: "Publisert", statusTone: "neutral", visn: "480",    spark: [2,3,3,4,4,5,5],       konv: "—",     endret: "for 14 dager" },
  { tittel: "Personvern",                   slug: "/personvern",        type: "Juridisk",     status: "Publisert", statusTone: "neutral", visn: "320",    spark: [1,2,2,3,3,3,4],       konv: "—",     endret: "for 14 dager" },
  { tittel: "Black Week — Nordic Glow",     slug: "/black-week",        type: "Landingsside", status: "Utkast",    statusTone: "warn",    visn: "—",      spark: [0,0,0,0,0,0,0],       konv: "—",     endret: "for 8 t" },
  { tittel: "After-Sun guide — kampanje",   slug: "/after-sun-2026",    type: "Landingsside", status: "Utkast",    statusTone: "warn",    visn: "—",      spark: [0,0,0,0,0,0,0],       konv: "—",     endret: "for 12 t" },
];

type AbTest = {
  side: string;
  variantA: string;
  konvA: string;
  variantB: string;
  konvB: string;
  vinner: "A" | "B" | null;
  sig: string;
  status: "Pågår" | "Vinner kåret";
  statusTone: Tone;
};

const abTester: AbTest[] = [
  { side: "Sommer 2026 — Hero-CTA",     variantA: "«Bestill nå»",          konvA: "5,8 %", variantB: "«Få sommerfargen»",  konvB: "7,2 %", vinner: "B",   sig: "95 % konfidens", status: "Vinner kåret", statusTone: "ok" },
  { side: "VIP-klubb — overskrift",     variantA: "«Bli VIP i dag»",       konvA: "4,8 %", variantB: "«Lås opp VIP-fordeler»", konvB: "5,4 %", vinner: null, sig: "78 % konfidens", status: "Pågår",        statusTone: "info" },
  { side: "Forsiden — produktkort",     variantA: "Bilde + pris",          konvA: "3,9 %", variantB: "Bilde + tilbud-badge", konvB: "4,2 %", vinner: null,  sig: "62 % konfidens", status: "Pågår",        statusTone: "info" },
];

type Mal = { name: string; sub: string; grad: string };
const maler: Mal[] = [
  { name: "Hero + CTA",     sub: "Stor visuell topp + ett mål",       grad: "from-violet-200 to-fuchsia-300" },
  { name: "Long-form",      sub: "Lang artikkel-side med innholdsf.", grad: "from-amber-200 to-orange-300" },
  { name: "Quiz-side",      sub: "Interaktiv 5-stegs personalisering", grad: "from-pink-200 to-rose-300" },
  { name: "Sammenligning",  sub: "Tabell med produkter side om side",  grad: "from-cyan-200 to-blue-300" },
  { name: "FAQ",            sub: "Spørsmål/svar i accordion",         grad: "from-emerald-200 to-teal-300" },
  { name: "Kategori-side",  sub: "Filter + produkt-grid",             grad: "from-slate-200 to-slate-400" },
];

export default function Sider() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Sider"]}
      pageTitle="Sider"
      pageSubtitle="Alle landingssider, hovedsider og juridiske sider — én oversikt"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-page">⊕ Importer side</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-page">+ Ny side</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Sider — alle 28</div>
        <div className="text-sm text-slate-500 mt-0.5">22 publisert, 4 utkast, 2 A/B-tester aktive på landingssider.</div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {[
          { slug: "alle",        label: "Alle",          count: 47, active: true  },
          { slug: "hovedsider",  label: "Hovedsider",    count: 4,  active: false },
          { slug: "landingssider", label: "Landingssider", count: 18, active: false },
          { slug: "juridiske",   label: "Juridiske",     count: 6,  active: false },
          { slug: "hjelp-faq",   label: "Hjelp & FAQ",   count: 7,  active: false },
          { slug: "ai-genererte", label: "AI-genererte", count: 12, active: false },
        ].map((c) => (
          <button
            key={c.slug}
            data-testid={`chip-filter-${c.slug}`}
            className={`rounded-full px-4 py-2 text-[13px] font-medium border transition ${
              c.active
                ? "bg-violet-500 text-white border-violet-500"
                : "border-slate-200 text-slate-700 bg-white hover:border-violet-300"
            }`}
          >
            {c.label} <span className={`ml-1 tabular-nums ${c.active ? "text-violet-100" : "text-slate-400"}`}>({c.count})</span>
          </button>
        ))}
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · LP", text: "Sommer 2026-LP konverterer 7,2 % — dupliser malen til Black Week", sub: "Estimert +18 % konvertering for Black Week med samme hero-mønster og badge-stil." },
          { tone: "advarsel", label: "ADVARSEL · SEO", text: "Slik fungerer det-siden mangler strukturert data for FAQ", sub: "AI har skissert FAQPage-JSON-LD — godkjenn for å forbedre rike søkeresultater-trefning." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Sider"
          subtitle="Sortert etter sist endret"
          className="col-span-12"
          action={
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Søk i tittel eller slug…"
                className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-pages"
              />
              <select className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-600" data-testid="select-filter-type">
                <option>Alle typer</option>
                <option>Hovedside</option>
                <option>Landingsside</option>
                <option>Juridisk</option>
              </select>
            </div>
          }
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tittel</th>
                <th className="text-left">URL-slug</th>
                <th className="text-left">Type</th>
                <th className="text-left">Status</th>
                <th className="text-right">Visninger 7 d</th>
                <th className="text-right">Konvertering</th>
                <th className="text-right">Sist endret</th>
                <th className="text-right pr-2">Handling</th>
              </tr>
            </thead>
            <tbody>
              {sider.map((s, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60" data-testid={`row-page-${i}`}>
                  <td className="py-2.5 font-medium text-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="truncate max-w-[280px]">{s.tittel}</span>
                      {s.abFlag && <span className="text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">A/B</span>}
                    </div>
                  </td>
                  <td className="font-mono text-[12px] text-slate-500">{s.slug}</td>
                  <td><span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${typeChip[s.type]}`}>{s.type}</span></td>
                  <td><StatusPill tone={s.statusTone}>{s.status}</StatusPill></td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      {s.visn !== "—" && <Sparkline data={s.spark} color={accent.hex} height={20} />}
                      <span className="tabular-nums font-semibold text-slate-800 text-[12px]">{s.visn}</span>
                    </div>
                  </td>
                  <td className="text-right tabular-nums text-slate-600 text-[12px]">{s.konv}</td>
                  <td className="text-right text-[11px] text-slate-500">{s.endret}</td>
                  <td className="text-right pr-2">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-edit-page-${i}`}>Rediger →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card
          title="A/B-tester aktive"
          subtitle="3 pågående tester på landingssider"
          className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-ab-tests">Se alle →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {abTester.map((t, i) => (
              <li key={i} className="py-3 first:pt-0 last:pb-0" data-testid={`row-ab-test-${i}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-sm font-medium text-slate-800">{t.side}</div>
                  <StatusPill tone={t.statusTone}>{t.status}</StatusPill>
                </div>
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <div className={`rounded border ${t.vinner === "A" ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200"} p-2.5`}>
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] tracking-wider text-slate-500 uppercase">Variant A {t.vinner === "A" && <span className="ml-1 text-emerald-600">★ vinner</span>}</div>
                      <div className="font-semibold tabular-nums text-slate-800">{t.konvA}</div>
                    </div>
                    <div className="text-slate-700 mt-1 truncate">{t.variantA}</div>
                  </div>
                  <div className={`rounded border ${t.vinner === "B" ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200"} p-2.5`}>
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] tracking-wider text-slate-500 uppercase">Variant B {t.vinner === "B" && <span className="ml-1 text-emerald-600">★ vinner</span>}</div>
                      <div className="font-semibold tabular-nums text-slate-800">{t.konvB}</div>
                    </div>
                    <div className="text-slate-700 mt-1 truncate">{t.variantB}</div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 mt-2">Statistisk signifikans: <span className="font-semibold text-slate-700">{t.sig}</span></div>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title="Sidemal-bibliotek"
          subtitle="6 maler — start fra ferdig oppsett"
          className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-browse-templates">Bla i alle →</button>}
        >
          <div className="grid grid-cols-3 gap-3">
            {maler.map((m, i) => (
              <button
                key={i}
                className="text-left rounded-md border border-slate-200 hover:border-violet-300 hover:shadow-sm transition overflow-hidden bg-white"
                data-testid={`btn-template-${i}`}
              >
                <div className={`h-16 bg-gradient-to-br ${m.grad}`} />
                <div className="p-2.5">
                  <div className="text-[12px] font-semibold text-slate-800">{m.name}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">{m.sub}</div>
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
