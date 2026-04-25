import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="h-40 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export type LagerRecord = {
  sku: string;
  produkt: string;
  beholdning: number;
  maks: number;
  lager: string;
  hastighet: string;
  eta: string;
  kritisk: boolean;
};

const standardRecord: LagerRecord = {
  sku: "RT-SP-080",
  produkt: "SPF50 Mineral",
  beholdning: 12,
  maks: 200,
  lager: "Oslo",
  hastighet: "8 / dag",
  eta: "om 4 dager",
  kritisk: true,
};

export function LagerDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: LagerRecord }) {
  useEscClose(onClose);
  const r: LagerRecord = record ?? standardRecord;
  const pct = Math.round((r.beholdning / r.maks) * 100);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-lager-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-lager-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-lager-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold text-slate-900" data-testid="text-lager-produkt">{r.produkt}</div>
            <div className="text-[12px] text-slate-500 mt-0.5">SKU: <span className="font-mono">{r.sku}</span> · Lager <span className="font-medium text-slate-700">{r.lager}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Beholdning</div>
            <div className="flex items-center gap-3">
              <span className="text-2xl font-semibold text-slate-900 tabular-nums" data-testid="text-beholdning">{r.beholdning}</span>
              <span className="text-[12px] text-slate-500">av {r.maks} maks</span>
            </div>
            <div className="mt-2 h-2 bg-slate-100 rounded">
              <div className={`h-2 rounded ${r.kritisk ? "bg-rose-500" : "bg-amber-500"}`} style={{ width: `${Math.max(pct, 4)}%` }} />
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Salgshastighet</div>
              <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1">{r.hastighet}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">ETA tom</div>
              <div className={`text-sm font-semibold mt-1 ${r.kritisk ? "text-rose-600" : "text-slate-800"}`} data-testid="text-eta">{r.eta}</div>
            </div>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Foreslått innkjøp</div>
            <div className="rounded-md border border-slate-200 p-3 text-sm space-y-1.5">
              <div className="flex justify-between"><span className="text-slate-500">Leverandør</span><span className="font-medium text-slate-800">Anwar Distribution</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Antall</span><span className="font-semibold tabular-nums">{r.maks - r.beholdning} stk</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Ledetid</span><span className="font-medium text-slate-800">4–6 dager</span></div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-flytt-lager">Flytt fra annet lager</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-bestill-na">+ Bestill nå</button>
        </div>
      </div>
    </div>
  );
}

export default function LagerDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <LagerDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
