import { useEscClose, StatusPill, Sparkline } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="grid grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-40 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type ProduktRecord = {
  id: string;
  navn: string;
  sku: string;
  pris: string;
  lager: string;
  initialer: string;
  grad: string;
};

const standardRecord: ProduktRecord = {
  id: "p1",
  navn: "Self-Tan Mousse Light",
  sku: "RT-ST-200",
  pris: "kr 489",
  lager: "På lager",
  initialer: "ST",
  grad: "from-amber-200 to-amber-500",
};

const spec: { k: string; v: string }[] = [
  { k: "Volum",      v: "200 ml" },
  { k: "Sjattering", v: "Light" },
  { k: "Hudtype",    v: "Sensitiv" },
  { k: "INCI",       v: "Aqua, Glycerin, DHA, Erythrulose" },
  { k: "Kategori",   v: "Selvbruning" },
];

const bilder = [
  "from-amber-200 to-orange-500",
  "from-orange-200 to-orange-700",
  "from-yellow-200 to-amber-700",
  "from-orange-300 to-amber-900",
];

const varianter = [
  { navn: "100 ml — Light",  sku: "RT-ST-100", lager: 142, pris: "kr 349", aktiv: true  },
  { navn: "200 ml — Light",  sku: "RT-ST-200", lager: 89,  pris: "kr 489", aktiv: true  },
  { navn: "200 ml — Medium", sku: "RT-SM-200", lager: 64,  pris: "kr 489", aktiv: true  },
  { navn: "200 ml — Dark",   sku: "RT-SD-200", lager: 41,  pris: "kr 489", aktiv: false },
];

const salgsTrend = [22, 26, 24, 31, 28, 34, 38, 41, 39, 44, 48, 46, 52, 49, 55, 58, 54, 61, 64, 62, 68, 72, 70, 74, 78, 76, 82, 86, 84, 88];

const plattformer: { mark: string; navn: string; bg: string }[] = [
  { mark: "S", navn: "Shopify",     bg: "bg-[#95BF47]" },
  { mark: "W", navn: "WooCommerce", bg: "bg-[#7F54B3]" },
  { mark: "K", navn: "Klaviyo",     bg: "bg-[#FF6900]" },
];

function fullSideUrl() {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/ProduktDetalj`;
}

export function ProduktDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: ProduktRecord }) {
  useEscClose(onClose);
  const r: ProduktRecord = record ?? standardRecord;
  const lagerTone: "ok" | "warn" | "crit" =
    r.lager === "Tom" ? "crit" : r.lager === "Få igjen" ? "warn" : "ok";
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-produkt-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-produkt-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-produkt-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-12 h-12 rounded-md bg-gradient-to-br ${r.grad} grid place-items-center text-white text-sm font-bold shadow-sm shrink-0`}>{r.initialer}</div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold text-slate-900 truncate" data-testid="text-produkt-navn">{r.navn}</div>
                <StatusPill tone={lagerTone}>{r.lager}</StatusPill>
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">SKU: <span className="font-mono">{r.sku}</span> · {r.pris}</div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl()}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              Åpne full side ↗
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Solgt 30d</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-solgt">1 248</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Margin</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-margin">58 %</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Lager</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-lager">142</div>
            </div>
            <div className="rounded-md border border-slate-200 px-2.5 py-2">
              <div className="text-[9px] tracking-wider text-slate-500 uppercase">Anm.</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5" data-testid="kpi-anm">4,7 ★</div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Bilder · 4</div>
            <div className="grid grid-cols-4 gap-2">
              {bilder.map((g, i) => (
                <div
                  key={i}
                  className={`aspect-square rounded-md border border-slate-200 bg-gradient-to-br ${g}`}
                  data-testid={`img-produkt-${i}`}
                />
              ))}
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Beskrivelse</div>
            <p className="text-[13px] text-slate-700 leading-relaxed">
              Lett selvbruning som smelter inn og gir naturlig brunfarge for nordisk hud. Mousse-formelen tørker raskt, etterlater ingen klistrete følelse og holder i 5–7 dager. Påfør med tan-mitt i sirkelbevegelser på ren, tørr hud.
            </p>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Varianter · {varianter.length}</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {varianter.map((v, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2" data-testid={`row-variant-${i}`}>
                  <div className="min-w-0">
                    <div className="text-sm text-slate-800 truncate">{v.navn}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{v.sku}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-[11px] tabular-nums ${v.lager < 50 ? "text-amber-600" : "text-slate-600"}`}>{v.lager} stk</span>
                    <span className="text-sm font-semibold tabular-nums text-slate-800">{v.pris}</span>
                    <StatusPill tone={v.aktiv ? "ok" : "neutral"}>{v.aktiv ? "Aktiv" : "Utkast"}</StatusPill>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Spesifikasjoner</div>
            <table className="w-full text-[12px]">
              <tbody>
                {spec.map((s, i) => (
                  <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`spec-row-${i}`}>
                    <td className="py-2 text-slate-500 w-1/3">{s.k}</td>
                    <td className="py-2 text-slate-800 font-medium">{s.v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid grid-cols-2 gap-3">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Salgs-trend 30d</div>
              <div className="rounded-md border border-slate-200 p-2.5">
                <Sparkline data={salgsTrend} color="#2563EB" height={36} />
                <div className="text-[10px] text-emerald-600 mt-1">+18 % MoM</div>
              </div>
            </section>
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Publisert på</div>
              <div className="rounded-md border border-slate-200 px-2.5 py-2 flex items-center gap-2">
                {plattformer.map((p, i) => (
                  <span key={i} className="flex items-center gap-1.5" data-testid={`plattform-${p.mark.toLowerCase()}`}>
                    <span className={`inline-grid place-items-center w-4 h-4 rounded text-[9px] font-bold text-white ${p.bg}`}>{p.mark}</span>
                    <span className="text-[11px] text-slate-600">{p.navn}</span>
                  </span>
                ))}
              </div>
            </section>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">SEO</div>
            <div className="rounded-md border border-slate-200 p-3 space-y-2 text-[12px]">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Slug</div>
                <div className="font-mono text-slate-800" data-testid="text-seo-slug">/produkt/self-tan-mousse-light</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-0.5">Meta</div>
                <div className="text-slate-700 leading-snug" data-testid="text-seo-meta">Lett selvbruning for nordisk hud. Mousse som smelter inn og gir naturlig brunfarge på 4–8 timer. Parfymefri, testet på sensitiv hud.</div>
              </div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-dupliser">Dupliser</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-produkt">Rediger ✎</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function ProduktDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <ProduktDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
