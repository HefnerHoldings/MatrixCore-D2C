import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-4">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="grid grid-cols-4 gap-3">
            <div className="h-20 bg-white rounded border border-slate-200" />
            <div className="h-20 bg-white rounded border border-slate-200" />
            <div className="h-20 bg-white rounded border border-slate-200" />
            <div className="h-20 bg-white rounded border border-slate-200" />
          </div>
          <div className="h-64 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

type Linje = { navn: string; antall: string; pris: string; sum: string };
const linjer: Linje[] = [
  { navn: "Self-Tan Mousse Light", antall: "2", pris: "kr 349", sum: "kr 698" },
  { navn: "Bronze Glow Drops",     antall: "1", pris: "kr 349", sum: "kr 349" },
  { navn: "Frakt — Posten",        antall: "1", pris: "kr 79",  sum: "kr 79" },
];

const betalingsmetoder = [
  { id: "vipps",      navn: "Vipps",      sub: "Direkte til kundens app",  valgt: true  },
  { id: "klarna",     navn: "Klarna",     sub: "Faktura — 14 dager",        valgt: false },
  { id: "mobilepay",  navn: "MobilePay",  sub: "DK / FI",                   valgt: false },
];

export function NyOrdreModalOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-ny-ordre">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-ny-ordre" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200 pointer-events-auto" data-testid="modal-ny-ordre">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-modal-tittel">Ny ordre</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Manuell registrering — ordren opprettes på Ditt Produkt AS</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-5">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kunde</div>
              <div className="relative mb-3">
                <input
                  type="text"
                  placeholder="Søk kunde"
                  className="w-full text-sm border border-slate-200 rounded-md pl-8 pr-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-sok-kunde"
                />
                <span className="absolute left-2.5 top-2.5 text-slate-400 text-xs">⌕</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md bg-slate-50 border border-slate-200" data-testid="card-valgt-kunde">
                <div className="w-9 h-9 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-xs font-semibold">AB</div>
                <div className="flex-1">
                  <div className="text-sm font-medium text-slate-900">Anna Bergersen</div>
                  <div className="text-[11px] text-slate-500">anna.b@example.no — Oslo</div>
                </div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-3">RFM</div>
                <div className="text-[12px] font-mono text-slate-800 tabular-nums" data-testid="text-rfm-score">5 / 5 / 4</div>
              </div>
            </div>

            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Produktlinjer</div>
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Produkt</th>
                    <th className="text-center w-20">Antall</th>
                    <th className="text-right w-24">Pris</th>
                    <th className="text-right w-24">Sum</th>
                  </tr>
                </thead>
                <tbody>
                  {(linjer ?? []).map((l, i) => (
                    <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-ordrelinje-${i}`}>
                      <td className="py-2.5 text-slate-800">{l.navn}</td>
                      <td className="text-center">
                        <input type="text" defaultValue={l.antall} className="w-12 text-center text-sm border border-slate-200 rounded px-1 py-0.5 tabular-nums" data-testid={`input-antall-${i}`} />
                      </td>
                      <td className="text-right text-slate-600 tabular-nums">{l.pris}</td>
                      <td className="text-right font-semibold text-slate-800 tabular-nums" data-testid={`text-sum-${i}`}>{l.sum}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="mt-2 text-[12px] text-slate-600 hover:text-slate-900" data-testid="btn-legg-til-linje">⊕ Legg til linje</button>
            </div>

            <div className="grid grid-cols-2 gap-5">
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Betalingsmetode</div>
                <div className="space-y-2">
                  {(betalingsmetoder ?? []).map((b) => (
                    <label key={b.id} className={`flex items-center gap-3 p-2.5 rounded-md border cursor-pointer ${b.valgt ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:bg-slate-50"}`} data-testid={`radio-betaling-${b.id}`}>
                      <span className={`w-3.5 h-3.5 rounded-full border ${b.valgt ? "border-slate-900" : "border-slate-300"} grid place-items-center`}>
                        {b.valgt && <span className="w-2 h-2 rounded-full bg-slate-900" />}
                      </span>
                      <div className="flex-1">
                        <div className="text-sm text-slate-800">{b.navn}</div>
                        <div className="text-[11px] text-slate-500">{b.sub}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Totalsum</div>
                <div className="rounded-md border border-slate-200 p-4 space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="tabular-nums" data-testid="text-subtotal">kr 1 047</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">MVA 25 % (inkludert)</span><span className="tabular-nums text-slate-500">kr 261</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Frakt</span><span className="tabular-nums">kr 79</span></div>
                  <div className="border-t border-slate-100 pt-2 flex justify-between font-semibold text-slate-900">
                    <span>Total</span><span className="tabular-nums" data-testid="text-total">kr 1 126</span>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Notat (intern)</div>
              <textarea
                rows={2}
                placeholder="Eksempel: Kunden ringte og ba om denne manuelle ordren"
                className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
                data-testid="textarea-notat"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-opprett-ordre">Opprett ordre</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function NyOrdreModal() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <NyOrdreModalOverlay onClose={() => {}} />
    </div>
  );
}
