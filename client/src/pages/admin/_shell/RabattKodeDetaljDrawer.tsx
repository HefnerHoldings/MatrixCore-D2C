import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type RabattKodeRecord = {
  id: string;
  kode: string;
  type: "%" | "kr" | "Frakt-fri" | "1+1";
  verdi: string;
  bruk: string;
  bruk30d: string;
  konv: string;
  utlop: string;
  status: "Aktiv" | "Pauset" | "Utløpt" | "Planlagt";
};

const standardRecord: RabattKodeRecord = {
  id: "SOMMER25",
  kode: "SOMMER25",
  type: "%",
  verdi: "25 %",
  bruk: "182 / 500",
  bruk30d: "182",
  konv: "+18 %",
  utlop: "30. sep 2026",
  status: "Aktiv",
};

const typeChip: Record<RabattKodeRecord["type"], string> = {
  "%": "bg-blue-50 text-blue-700",
  "kr": "bg-emerald-50 text-emerald-700",
  "Frakt-fri": "bg-cyan-50 text-cyan-700",
  "1+1": "bg-violet-50 text-violet-700",
};

const statusTone: Record<RabattKodeRecord["status"], string> = {
  Aktiv: "text-emerald-600",
  Pauset: "text-amber-600",
  Utløpt: "text-slate-500",
  Planlagt: "text-blue-600",
};

export function RabattKodeDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: RabattKodeRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-rabatt-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-rabatt-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-rabatt-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-semibold text-slate-900" data-testid="text-rabatt-kode">{r.kode}</span>
              <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${typeChip[r.type]}`}>{r.type}</span>
            </div>
            <div className={`text-[12px] mt-1 ${statusTone[r.status]}`}>{r.status} · utløper {r.utlop}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Verdi</div>
              <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-rabatt-verdi">{r.verdi}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Konverterings-løft</div>
              <div className="text-[22px] font-semibold text-emerald-600 tabular-nums">{r.konv}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Bruk total</div>
              <div className="text-[14px] text-slate-700 tabular-nums">{r.bruk}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Bruk siste 30d</div>
              <div className="text-[14px] text-slate-700 tabular-nums">{r.bruk30d}</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-pause-rabatt">Pause</button>
          <button className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700" data-testid="btn-rediger-rabatt">Rediger kode</button>
        </div>
      </div>
    </div>
  );
}

export default function RabattKodeDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <RabattKodeDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
