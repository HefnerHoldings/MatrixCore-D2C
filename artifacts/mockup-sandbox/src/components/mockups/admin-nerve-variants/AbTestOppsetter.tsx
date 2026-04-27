import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-4">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export function AbTestOppsetterOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-abtest-oppsetter">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-abtest-oppsetter" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl border border-slate-200 pointer-events-auto" data-testid="modal-abtest-oppsetter">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Opprett A/B-test</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Mål to varianter mot hverandre — vinn med data, ikke magefølelse.</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Testnavn</label>
                <input
                  type="text"
                  defaultValue="VELKOMST20 vs FORSTE10"
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-testnavn"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Beskrivelse</label>
                <input
                  type="text"
                  defaultValue="Sammenligne to velkomst-rabatter for nye kunder"
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-beskrivelse"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Hypotese</label>
              <textarea
                rows={2}
                defaultValue="En tydelig produkt-fremhevet CTA med -20 % vil øke konverteringsraten med minst 15 % sammenlignet med generisk «Kjøp nå»."
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-hypotese"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-3" data-testid="card-variant-a">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-slate-700 uppercase">Variant A — original</span>
                  <span className="text-[11px] font-semibold text-slate-700 tabular-nums">50 %</span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-center">
                  <div className="h-10 bg-white border border-slate-200 rounded mb-2" />
                  <div className="text-[10px] text-slate-400">Self-Tan Mousse Light</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 690</div>
                  <button className="mt-2 bg-slate-900 text-white text-[12px] rounded-md px-4 py-1.5 w-full" data-testid="btn-cta-variant-a">Kjøp nå</button>
                </div>
              </div>
              <div className="border-2 border-emerald-300 rounded-lg p-3 bg-emerald-50/30" data-testid="card-variant-b">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-emerald-700 uppercase">Variant B — ny CTA</span>
                  <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">50 %</span>
                </div>
                <div className="bg-white border border-slate-200 rounded-md p-3 text-center">
                  <div className="h-10 bg-amber-100 border border-amber-200 rounded mb-2" />
                  <div className="text-[10px] text-slate-400">Self-Tan Mousse Light</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 552 <span className="text-[10px] text-slate-400 line-through">kr 690</span></div>
                  <button className="mt-2 bg-emerald-600 text-white text-[12px] rounded-md px-4 py-1.5 w-full" data-testid="btn-cta-variant-b">Få første flaske → -20 %</button>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Trafikkfordeling</label>
                <span className="text-[11px] text-slate-700 tabular-nums">A 50 % — B 50 %</span>
              </div>
              <input type="range" min={0} max={100} defaultValue={50} className="w-full accent-slate-900" data-testid="slider-trafikk" />
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Måling</label>
                <select className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-maling" defaultValue="Konverteringsrate">
                  <option>Konverteringsrate</option>
                  <option>Snittordre</option>
                  <option>Inntekt per besøk</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Min utvalg</label>
                <input type="text" defaultValue="1 200 sesjoner per variant" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-utvalg" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kjøretid</label>
                <input type="text" defaultValue="14 dager" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-kjoretid" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Signifikans</label>
                <input type="text" defaultValue="95 %" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-signifikans" />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-start-test">Start test ●</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AbTestOppsetter() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <AbTestOppsetterOverlay onClose={() => {}} />
    </div>
  );
}
