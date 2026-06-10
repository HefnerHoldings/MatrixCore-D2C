import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-56 bg-slate-200 rounded" />
          <div className="grid grid-cols-6 gap-3">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="aspect-video bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Row = { navn: string; storrelse: string; pct: number; ferdig?: boolean };
const rader: Row[] = [
  { navn: "mockup-1.jpg",     storrelse: "2,4 MB", pct: 78 },
  { navn: "henna-shot.png",   storrelse: "3,1 MB", pct: 100, ferdig: true },
  { navn: "lifestyle-2.webp", storrelse: "1,8 MB", pct: 45 },
  { navn: "brand-1.svg",      storrelse: "0,3 MB", pct: 12 },
];

export function BulkOpplasterModalOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-bulk-opplaster">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-bulk-opplaster" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl border border-slate-200 pointer-events-auto" data-testid="modal-bulk-opplaster">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Last opp filer</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Mediebibliotek — Ditt Produkt — maks 100 MB per fil</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-4">
            <div
              className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center cursor-pointer hover:border-slate-400 transition"
              data-testid="dropzone-filer"
            >
              <div className="text-3xl text-slate-400">⊕</div>
              <div className="text-sm font-medium text-slate-700 mt-2">Slipp filer her eller klikk for å bla</div>
              <div className="text-[11px] text-slate-500 mt-1">PNG, JPG, WEBP, SVG, MP4 — maks 100 MB / fil</div>
            </div>

            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Opplastinger</div>
              <ul className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {(rader ?? []).map((r, i) => (
                  <li key={i} className="px-3 py-2.5" data-testid={`row-fil-${i}`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`text-sm ${r.ferdig ? "text-emerald-600" : "text-slate-500"}`}>
                          {r.ferdig ? "✓" : "↻"}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm text-slate-800 truncate font-mono">{r.navn}</div>
                          <div className="text-[11px] text-slate-500">{r.storrelse}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`text-[12px] tabular-nums font-semibold ${r.ferdig ? "text-emerald-600" : "text-slate-700"}`} data-testid={`pct-${i}`}>{r.pct} %</span>
                        {!r.ferdig && (
                          <button className="text-[11px] text-slate-500 hover:text-slate-800 hover:underline" data-testid={`btn-avbryt-fil-${i}`}>Avbryt</button>
                        )}
                      </div>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full ${r.ferdig ? "bg-emerald-500" : "bg-slate-700"}`} style={{ width: `${r.pct}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="text-[11px] text-slate-500 mt-2 tabular-nums" data-testid="text-teller">2 av 4 filer ferdig</div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-last-opp-resterende">Last opp resterende</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BulkOpplasterModal() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <BulkOpplasterModalOverlay onClose={() => {}} />
    </div>
  );
}
