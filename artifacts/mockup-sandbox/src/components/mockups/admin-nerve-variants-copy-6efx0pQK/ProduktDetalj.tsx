import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("prod");

const faner = ["Detaljer", "Varianter", "Lager", "Anmeldelser", "Ytelse"];

const bilder = [
  { c1: "#D4AF37", c2: "#7C2D12" },
  { c1: "#F59E0B", c2: "#7C2D12" },
  { c1: "#FBBF24", c2: "#78350F" },
  { c1: "#FB923C", c2: "#451A03" },
];

const spec: { k: string; v: string }[] = [
  { k: "Volum",        v: "100 ml" },
  { k: "Sjattering",   v: "Light" },
  { k: "Hudtype",      v: "Sensitiv" },
  { k: "INCI",         v: "Aqua, Glycerin, DHA, Erythrulose, Caprylyl Glycol" },
];

type ProduktInfo = { navn: string; sku: string; sub: string };

const defaultInfo: ProduktInfo = {
  navn: "Self-Tan Mousse Light",
  sku: "RT-MS-100",
  sub: "SKU: RT-MS-100 — Lager 142 — kr 349",
};

const produktKatalog: Record<string, ProduktInfo> = {
  "RT-MS-100": defaultInfo,
  "RT-ST-200": { navn: "Self-Tan Mousse Light", sku: "RT-ST-200", sub: "SKU: RT-ST-200 — På lager — kr 489" },
  "RT-BG-030": { navn: "Bronze Glow Drops",     sku: "RT-BG-030", sub: "SKU: RT-BG-030 — På lager — kr 690" },
  "RT-AS-150": { navn: "After-Sun Balm",        sku: "RT-AS-150", sub: "SKU: RT-AS-150 — Få igjen — kr 390" },
  "RT-SO-100": { navn: "Solskin Oil",           sku: "RT-SO-100", sub: "SKU: RT-SO-100 — På lager — kr 590" },
  "RT-SP-080": { navn: "SPF50 Mineral",         sku: "RT-SP-080", sub: "SKU: RT-SP-080 — Tom — kr 549" },
  "RT-TM-050": { navn: "Tinted Moisturizer",    sku: "RT-TM-050", sub: "SKU: RT-TM-050 — På lager — kr 429" },
  "RT-SD-200": { navn: "Self-Tan Mousse Dark",  sku: "RT-SD-200", sub: "SKU: RT-SD-200 — På lager — kr 489" },
  "RT-TE-001": { navn: "Tan Eraser Mitt",       sku: "RT-TE-001", sub: "SKU: RT-TE-001 — Få igjen — kr 219" },
};

function readId(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("id");
}

export default function ProduktDetalj() {
  const id = readId();
  const info: ProduktInfo = (id && produktKatalog[id]) || defaultInfo;
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter", info.navn]}
      pageTitle={info.navn}
      pageSubtitle={info.sub}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-produkt">Rediger ✎</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-dupliser-produkt">Dupliser</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-rose-700" data-testid="btn-arkiver-produkt">Arkiver</button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SOLGT 30D"    value="1 248" sub="enheter" icon="$" />
        <KpiCard accent={accent} label="MARGIN"       value="58 %"  sub="brutto" icon="◐" />
        <KpiCard accent={accent} label="LAGER"        value="142"   sub="enheter på Bergen" icon="▦" />
        <KpiCard accent={accent} label="ANMELDELSER"  value="4.7 ★" sub="248 vurderinger" icon="★" />
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1">
          {(faner ?? []).map((f, i) => (
            <button
              key={f}
              className={`text-[12px] px-3 py-3 border-b-2 transition ${i === 0 ? `${accent.text} border-blue-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
              data-testid={`tab-produkt-${(f ?? "").toLowerCase()}`}
            >
              {f}{i === 0 ? " ●" : ""}
            </button>
          ))}
        </div>
      </div>

      <Card title="Bilder" subtitle="4 ressurser tilknyttet">
        <div className="grid grid-cols-4 gap-3">
          {(bilder ?? []).map((b, i) => (
            <div
              key={i}
              className="rounded-md border border-slate-200 overflow-hidden"
              style={{ aspectRatio: "1 / 1", background: `linear-gradient(135deg, ${b.c1} 0%, ${b.c2} 100%)` }}
              data-testid={`img-produkt-${i}`}
            />
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Beskrivelse" className="col-span-7">
          <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed">
            <p>Self-Tan Mousse Light gir en lett, naturlig brunfarge tilpasset nordisk hud. Mousse-formelen smelter raskt inn og etterlater ingen klistrete følelse — perfekt for daglig bruk eller før en spesiell anledning.</p>
            <p>Påfør med tan-mitt i sirkelbevegelser på ren, tørr hud. Start ved anklene og jobb deg oppover. La produktet utvikle seg i 4–8 timer før dusj. Resultatet bygger seg gradvis og holder i 5–7 dager.</p>
            <p>Formelen inneholder DHA og Erythrulose som reagerer skånsomt med hudens øverste lag. Tilsatt glycerin og caprylyl glycol for fuktighet. Parfymefri og dermatologisk testet på sensitiv hud.</p>
          </div>
        </Card>

        <div className="col-span-5 space-y-4">
          <Card title="Spesifikasjoner">
            <table className="w-full text-[12px]">
              <tbody>
                {(spec ?? []).map((s, i) => (
                  <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`spec-row-${i}`}>
                    <td className="py-2 text-slate-500 w-1/3">{s.k}</td>
                    <td className="py-2 text-slate-800 font-medium">{s.v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card title="SEO">
            <div className="space-y-2 text-[12px]">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Slug</div>
                <div className="font-mono text-[12px] text-slate-800" data-testid="text-seo-slug">/produkt/self-tan-mousse-light</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Meta-beskrivelse</div>
                <div className="text-slate-700" data-testid="text-seo-meta">Lett selvbruning for nordisk hud. Mousse som smelter inn og gir naturlig brunfarge på 4–8 timer. Parfymefri og testet på sensitiv hud.</div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
