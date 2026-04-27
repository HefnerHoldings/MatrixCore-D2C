import { Donut, useEscClose } from "./_shell";

type Regel = { felt: string; op: string; verdi: string };
type Klynge = { mode: "AND" | "OR"; regler: Regel[] };

const klynger: Klynge[] = [
  { mode: "AND", regler: [
    { felt: "Sist ordre", op: "<", verdi: "30 dager" },
    { felt: "Total kjøp", op: ">", verdi: "kr 2 000" },
  ]},
  { mode: "AND", regler: [
    { felt: "RFM-score", op: "=", verdi: "5/5/5" },
  ]},
];

const felter = ["Sist ordre", "Total kjøp", "RFM-score", "Antall ordre", "Land", "Tagg"];
const operatorer = ["mindre enn", "større enn", "lik", "ulik", "i", "ikke i"];

const forhandsKunder = [
  { navn: "Anna Bergersen",   ordre: 14, clv: "kr 18 240" },
  { navn: "Marius Olsen",     ordre: 9,  clv: "kr 11 480" },
  { navn: "Solveig Eide",     ordre: 7,  clv: "kr 9 120"  },
  { navn: "Henrik Vatn",      ordre: 6,  clv: "kr 7 840"  },
  { navn: "Ingrid Halvorsen", ordre: 5,  clv: "kr 6 290"  },
];

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-4">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="grid grid-cols-4 gap-3">
            {[0,1,2,3].map((i) => <div key={i} className="h-20 bg-white rounded border border-slate-200" />)}
          </div>
          <div className="h-72 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

export function SegmentByggerOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-segmentbygger">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-segmentbygger" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-5xl border border-slate-200 pointer-events-auto" data-testid="modal-segmentbygger">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Bygg segment</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Definer regler — se live hvor mange kunder som matcher</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="grid grid-cols-12 gap-0">
            <div className="col-span-8 p-6 border-r border-slate-200 space-y-4">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Segmentnavn</label>
                <input
                  type="text"
                  defaultValue="Lojale gjenkjøpere"
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-segment-navn"
                />
              </div>

              <div className="space-y-3">
                {klynger.map((k, ki) => (
                  <div key={ki}>
                    <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/40" data-testid={`klynge-${ki}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] tracking-wider font-semibold text-slate-600 uppercase">Klynge {ki + 1} — {k.mode}</span>
                        <button className="text-[11px] text-slate-400 hover:text-rose-600" data-testid={`btn-slett-klynge-${ki}`}>Slett klynge</button>
                      </div>
                      <div className="space-y-2">
                        {k.regler.map((r, ri) => (
                          <div key={ri} className="flex items-center gap-2" data-testid={`row-regel-${ki}-${ri}`}>
                            <select className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white" defaultValue={r.felt} data-testid={`select-felt-${ki}-${ri}`}>
                              {felter.map((f) => <option key={f}>{f}</option>)}
                            </select>
                            <select className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white w-16" defaultValue={r.op} data-testid={`select-op-${ki}-${ri}`}>
                              {operatorer.map((o) => <option key={o}>{o}</option>)}
                            </select>
                            <input type="text" defaultValue={r.verdi} className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 flex-1" data-testid={`input-verdi-${ki}-${ri}`} />
                            <button className="text-[11px] text-slate-400 hover:text-rose-600 px-2" data-testid={`btn-slett-regel-${ki}-${ri}`}>Slett</button>
                          </div>
                        ))}
                      </div>
                      <button className="mt-2 text-[11px] text-slate-600 hover:text-slate-900" data-testid={`btn-legg-regel-${ki}`}>+ Legg til regel</button>
                    </div>
                    {ki < klynger.length - 1 && (
                      <div className="text-center my-2">
                        <span className="text-[10px] tracking-wider font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">OR</span>
                      </div>
                    )}
                  </div>
                ))}
                <button className="w-full text-[12px] text-slate-700 border border-dashed border-slate-300 rounded-lg py-2 hover:bg-slate-50" data-testid="btn-legg-klynge">+ Legg til klynge</button>
              </div>
            </div>

            <div className="col-span-4 p-6 bg-slate-50/40 space-y-4">
              <div className="text-[10px] tracking-wider font-semibold text-slate-500 uppercase">Live-resultat</div>
              <div className="flex items-center gap-3">
                <Donut value={42} label="812" sub="MATCHER" color="#0F172A" />
                <div className="text-[11px] text-slate-500">av 1 942 totalt aktive kunder</div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white border border-slate-200 rounded-md p-2 text-center" data-testid="kpi-clv">
                  <div className="text-[9px] tracking-wider text-slate-500 uppercase">CLV-snitt</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 8 240</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-md p-2 text-center" data-testid="kpi-ordre">
                  <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre-snitt</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">4.2</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-md p-2 text-center" data-testid="kpi-aktive">
                  <div className="text-[9px] tracking-wider text-slate-500 uppercase">Aktive</div>
                  <div className="text-sm font-semibold text-emerald-600 mt-0.5 tabular-nums">78 %</div>
                </div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider font-semibold text-slate-500 uppercase mb-2">Forhåndsvisning</div>
                <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-[11px]">
                    <thead className="text-[9px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                      <tr><th className="text-left px-2 py-1.5">Kunde</th><th className="text-right">Ordre</th><th className="text-right pr-2">CLV</th></tr>
                    </thead>
                    <tbody>
                      {forhandsKunder.map((k, i) => (
                        <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-forhandskunde-${i}`}>
                          <td className="px-2 py-1.5 text-slate-800">{k.navn}</td>
                          <td className="text-right tabular-nums text-slate-600">{k.ordre}</td>
                          <td className="text-right pr-2 tabular-nums font-semibold text-slate-800">{k.clv}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-lagre-segment">Lagre segment</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SegmentBygger() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <SegmentByggerOverlay onClose={() => {}} />
    </div>
  );
}
