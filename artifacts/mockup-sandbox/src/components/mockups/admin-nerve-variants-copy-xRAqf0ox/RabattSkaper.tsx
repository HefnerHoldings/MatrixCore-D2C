import { useEscClose } from "./_shell";

const typer = [
  { id: "pct",   label: "% rabatt",  active: true  },
  { id: "kr",    label: "kr av",     active: false },
  { id: "frakt", label: "Frakt gratis", active: false },
  { id: "bxgy",  label: "Kjøp X få Y", active: false },
];

const kanaler = [
  { id: "nettsted", label: "Nettsted", on: true  },
  { id: "klarna",   label: "Klarna",   on: true  },
  { id: "vipps",    label: "Vipps",    on: false },
];

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-4">
          <div className="h-6 w-48 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export function RabattSkaperOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-rabattskaper">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-rabattskaper" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200 pointer-events-auto" data-testid="modal-rabattskaper">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Ny rabattkode</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Sett opp en kupong-kode med regler og forhåndsvisning</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="p-6 space-y-5">
            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kode</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  defaultValue="VELKOMST20"
                  className="flex-1 text-sm font-mono border border-slate-200 rounded-md px-3 py-2 uppercase tracking-wider focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-kode"
                />
                <button className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50" data-testid="btn-generer-kode">Generer ↻</button>
              </div>
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Type</label>
              <div className="mt-1 grid grid-cols-4 gap-2">
                {(typer ?? []).map((t) => (
                  <label
                    key={t.id}
                    className={`flex items-center gap-2 border rounded-md px-3 py-2 cursor-pointer text-[12px] ${t.active ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:bg-slate-50"}`}
                    data-testid={`radio-type-${t.id}`}
                  >
                    <span className={`w-3 h-3 rounded-full border ${t.active ? "bg-slate-900 border-slate-900" : "border-slate-300"}`} />
                    {t.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Verdi</label>
                <input type="text" defaultValue="20 %" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-verdi" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Min kjøp</label>
                <input type="text" defaultValue="kr 499" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-min-kjop" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Maks bruk total</label>
                <input type="text" defaultValue="1 000" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums" data-testid="input-maks-total" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Maks per kunde</label>
                <input type="text" defaultValue="1" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 tabular-nums" data-testid="input-maks-kunde" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Gyldig fra</label>
                <input type="text" defaultValue="1. mai 2026" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-gyldig-fra" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Gyldig til</label>
                <input type="text" defaultValue="31. mai 2026" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-gyldig-til" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Målgruppe</label>
                <select className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" defaultValue="Nye kunder" data-testid="select-malgruppe">
                  <option>Nye kunder</option>
                  <option>VIP-kunder</option>
                  <option>Vinn-tilbake</option>
                  <option>Alle</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between border border-slate-200 rounded-md px-3 py-2.5">
              <div>
                <div className="text-[12px] font-medium text-slate-800">Stables med andre rabatter</div>
                <div className="text-[11px] text-slate-500">Tillat at koden brukes sammen med andre tilbud</div>
              </div>
              <button className="w-9 h-5 rounded-full bg-slate-200 relative" data-testid="toggle-stables" aria-pressed="false">
                <span className="absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow" />
              </button>
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kanaler</label>
              <div className="mt-1 flex gap-2 flex-wrap">
                {(kanaler ?? []).map((k) => (
                  <label
                    key={k.id}
                    className={`flex items-center gap-2 border rounded-md px-3 py-1.5 text-[12px] cursor-pointer ${k.on ? "border-emerald-300 bg-emerald-50/50 text-emerald-800" : "border-slate-200 text-slate-600"}`}
                    data-testid={`checkbox-kanal-${k.id}`}
                  >
                    <span className={`inline-grid place-items-center w-4 h-4 rounded border ${k.on ? "bg-emerald-600 border-emerald-600 text-white" : "border-slate-300"}`}>
                      {k.on && <span className="text-[10px] leading-none">✓</span>}
                    </span>
                    {k.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="border border-amber-200 bg-amber-50/60 rounded-md p-3" data-testid="card-forhandsvisning">
              <div className="text-[10px] tracking-wider text-amber-700 uppercase font-semibold mb-1">Forhåndsvisning</div>
              <div className="text-[13px] text-slate-800">
                <span className="font-semibold">Anna Bergersen</span> får <span className="font-semibold tabular-nums text-emerald-700">-kr 138</span> på en ordre på <span className="font-semibold tabular-nums">kr 690</span>.
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-opprett-rabatt">Opprett ↻</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RabattSkaper() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <RabattSkaperOverlay onClose={() => {}} />
    </div>
  );
}
