import { useEscClose } from "./_shell";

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
];

export function ProduktDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: ProduktRecord }) {
  useEscClose(onClose);
  const r: ProduktRecord = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-produkt-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-produkt-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-produkt-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className={`w-12 h-12 rounded-md bg-gradient-to-br ${r.grad} grid place-items-center text-white text-sm font-bold shadow-sm`}>{r.initialer}</div>
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-produkt-navn">{r.navn}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">SKU: <span className="font-mono">{r.sku}</span></div>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Pris</div>
              <div className="text-lg font-semibold text-slate-900 tabular-nums mt-1" data-testid="text-produkt-pris">{r.pris}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Lager-status</div>
              <div className="text-sm font-medium text-slate-800 mt-1" data-testid="text-produkt-lager">{r.lager}</div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Beskrivelse</div>
            <p className="text-[13px] text-slate-700 leading-relaxed">
              Lett selvbruning som smelter inn og gir naturlig brunfarge for nordisk hud. Mousse-formelen tørker raskt og holder i 5–7 dager.
            </p>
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
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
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
