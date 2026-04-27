import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { ProduktDetaljDrawerOverlay, ProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("prod");

type Product = {
  id: string;
  navn: string;
  initialer: string;
  sku: string;
  pris: string;
  tone: "ok" | "warn" | "crit";
  lager: string;
  plattformer: ("S" | "W" | "K")[];
  grad: string;
};

const produkter: Product[] = [
  { id: "p1", navn: "Self-Tan Mousse Light",  initialer: "ST", sku: "RT-ST-200", pris: "kr 489",   tone: "ok",   lager: "På lager", plattformer: ["S", "W", "K"], grad: "from-amber-200 to-amber-500" },
  { id: "p2", navn: "Bronze Glow Drops",       initialer: "BG", sku: "RT-BG-030", pris: "kr 690",   tone: "ok",   lager: "På lager", plattformer: ["S", "W"],      grad: "from-orange-200 to-orange-600" },
  { id: "p3", navn: "After-Sun Balm",          initialer: "AS", sku: "RT-AS-150", pris: "kr 390",   tone: "warn", lager: "Få igjen", plattformer: ["S", "K"],      grad: "from-rose-200 to-rose-500" },
  { id: "p4", navn: "Solskin Oil",             initialer: "SO", sku: "RT-SO-100", pris: "kr 590",   tone: "ok",   lager: "På lager", plattformer: ["S"],            grad: "from-yellow-200 to-yellow-500" },
  { id: "p5", navn: "SPF50 Mineral",           initialer: "SP", sku: "RT-SP-080", pris: "kr 549",   tone: "crit", lager: "Tom",      plattformer: ["S", "W", "K"], grad: "from-sky-200 to-sky-500" },
  { id: "p6", navn: "Tinted Moisturizer",      initialer: "TM", sku: "RT-TM-050", pris: "kr 429",   tone: "ok",   lager: "På lager", plattformer: ["S", "W"],      grad: "from-amber-100 to-rose-400" },
  { id: "p7", navn: "Self-Tan Mousse Dark",    initialer: "SD", sku: "RT-SD-200", pris: "kr 489",   tone: "ok",   lager: "På lager", plattformer: ["S", "W", "K"], grad: "from-amber-300 to-amber-700" },
  { id: "p8", navn: "Tan Eraser Mitt",         initialer: "TE", sku: "RT-TE-001", pris: "kr 219",   tone: "warn", lager: "Få igjen", plattformer: ["S"],            grad: "from-slate-200 to-slate-500" },
];

const filterChips: { label: string; active?: boolean }[] = [
  { label: "Alle", active: true },
  { label: "Selvbruning" },
  { label: "Etterpleie" },
  { label: "Solkrem" },
  { label: "Tilbehør" },
];

const topp10: number[] = [248, 192, 168, 142, 124, 108, 96, 84, 72, 58];
const topp10Labels = ["Mousse L.", "Bronze D.", "Mousse D.", "After-Sun", "Tinted M.", "Solskin O.", "SPF50", "Eraser", "Drops Mini", "Spray Tan"];

const trengerOppdatering = [
  { p: "Bronze Glow Drops Mini",  m: "Mangler 2 produktbilder" },
  { p: "Spray Tan Original",      m: "Beskrivelse under 80 ord" },
  { p: "Tan Eraser Mitt",         m: "Mangler ingrediensliste" },
  { p: "After-Sun Balm Refill",   m: "SEO-tittel ikke satt" },
  { p: "Solskin Oil Travel",      m: "Mangler hovedbilde" },
];

function platformBadge(p: "S" | "W" | "K"): { bg: string; label: string } {
  switch (p) {
    case "S": return { bg: "bg-[#95BF47]", label: "S" };
    case "W": return { bg: "bg-[#7F54B3]", label: "W" };
    case "K": return { bg: "bg-[#FF6900]", label: "K" };
  }
}

function lagerLabel(t: Product["tone"], lager: string): string {
  return lager;
}

export default function Produkter() {
  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const p = produkter.find((x) => x.id === id);
    if (!p) return null;
    return { id: p.id, navn: p.navn, sku: p.sku, pris: p.pris, lager: p.lager, initialer: p.initialer, grad: p.grad };
  }, []);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter"]}
      pageTitle="Produkter"
      pageSubtitle="Hele katalogen — 87 produkter"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer">↧ Importer CSV</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-nytt-produkt">+ Nytt produkt</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Produkter</div>
        <div className="text-sm text-slate-500 mt-0.5">87 produkter totalt — 78 aktive, 6 utkast, 3 utgått.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="PRODUKTER" value="87" sub="i katalogen"        delta="+4 siste 30 d"  deltaTone="up"      icon="▣" />
        <KpiCard accent={accent} label="AKTIVE"    value="78" sub="publisert"          delta="+2 denne uka"   deltaTone="up"      icon="●" />
        <KpiCard accent={accent} label="UTKAST"    value="6"  sub="venter publisering" delta="+1 i dag"        deltaTone="neutral" icon="✎" />
        <KpiCard accent={accent} label="UTGÅTT"    value="3"  sub="ute av sortiment"   delta="uendret 7 d"     deltaTone="neutral" icon="◯" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "SVAKE SKU-ER", text: "4 SKU-er har solgt under 5 enheter siste 30 dager", sub: "Vurder å avpublisere Spray Tan Original og Solskin Oil Travel — frigir lagerplass.", onClick: goto("lager"), testId: "ai-prod-0" },
          { tone: "mulighet", label: "PRODUKT-FORSLAG", text: "Søk etter «after sun ansikt» har +180 % siste kvartal — vi mangler produkt", sub: "Foreslår å utvikle After-Sun Face Mist 50 ml — estimert 28k MoM omsetning.", onClick: goto("rapport"), testId: "ai-prod-1" },
        ]}
      />

      <Card title="Katalog" subtitle="8 av 87 viste — bla videre eller filtrer" className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-slate-200 rounded-md px-2 py-1 text-[11px] text-slate-500">
              <span className="mr-1.5">⌕</span>
              <input
                className="outline-none w-40 placeholder:text-slate-400"
                placeholder="Søk navn eller SKU…"
                data-testid="input-sok-produkt"
              />
            </div>
            <div className="flex gap-1.5">
              {filterChips.map((c, i) => (
                <button
                  key={i}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-kategori-${c.label.toLowerCase()}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-4 gap-3">
          {produkter.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setValgtProdukt({ id: p.id, navn: p.navn, sku: p.sku, pris: p.pris, lager: p.lager, initialer: p.initialer, grad: p.grad }, p.id)}
              className="text-left border border-slate-200 rounded-md p-3 hover:border-slate-300 transition bg-white"
              data-testid={`card-produkt-${p.id}`}
            >
              <div className={`w-full aspect-square rounded-md bg-gradient-to-br ${p.grad} grid place-items-center mb-3`}>
                <span className="text-white text-2xl font-bold tracking-tight drop-shadow-sm">{p.initialer}</span>
              </div>
              <div className="font-medium text-sm text-slate-800 truncate">{p.navn}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">SKU: {p.sku}</div>
              <div className="flex items-center justify-between mt-2">
                <div className="font-semibold text-sm tabular-nums">{p.pris}</div>
                <StatusPill tone={p.tone}>{lagerLabel(p.tone, p.lager)}</StatusPill>
              </div>
              <div className="flex gap-1 mt-2.5 pt-2.5 border-t border-slate-100">
                {p.plattformer.map((pl, i) => {
                  const b = platformBadge(pl);
                  return (
                    <span key={i} className={`inline-grid place-items-center w-4 h-4 rounded text-[9px] font-bold text-white ${b.bg}`}>{b.label}</span>
                  );
                })}
              </div>
            </button>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Topp-10 produkter" subtitle="Etter omsetning siste 30 dager" className="col-span-8">
          <Bars data={topp10} color={accent.hex} labels={topp10Labels} height={180} highlight={0} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Topp-10 utgjør <span className="font-semibold text-slate-800">68%</span> av total omsetning</div>
            <div className="text-emerald-600">+12% vs forrige periode</div>
          </div>
        </Card>

        <Card title="Trenger oppdatering" subtitle="5 produkter mangler innhold" className="col-span-4">
          <ul className="space-y-2.5">
            {trengerOppdatering.map((r, i) => (
              <li key={i} className="flex items-start gap-2.5 pb-2.5 border-b border-slate-50 last:border-0 last:pb-0" data-testid={`row-oppdatering-${i}`}>
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{r.p}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{r.m}</div>
                </div>
                <button className={`text-[11px] ${accent.text} hover:underline shrink-0`} data-testid={`btn-fiks-${i}`}>Fiks →</button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    </>
  );
}
