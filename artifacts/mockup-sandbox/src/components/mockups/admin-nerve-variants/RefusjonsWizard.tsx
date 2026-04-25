import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

const linjer = [
  { id: "l1", navn: "Self-Tan Mousse Light", maxAnt: 2, antall: "2", belop: "kr 698", valgt: true  },
  { id: "l2", navn: "Bronze Glow Drops",     maxAnt: 1, antall: "0", belop: "kr 0",   valgt: false },
  { id: "l3", navn: "After-Sun Balm",        maxAnt: 1, antall: "0", belop: "kr 0",   valgt: false },
];

const arsaker = ["Velg årsak", "Defekt produkt", "Feilbestilling", "Ombestemt", "Annet"];

const metoder = [
  { id: "vipps",   navn: "Vipps tilbakebetaling", sub: "Automatisk — 1–2 virkedager", valgt: true  },
  { id: "kort",    navn: "Tilbakebetaling til kort", sub: "Manuell behandling",        valgt: false },
  { id: "kreditt", navn: "Kreditnota",                sub: "Brukes på neste ordre",      valgt: false },
];

export type RefusjonRecord = {
  id: string;
  ordre: string;
  kunde: string;
  belop: string;
};

const standardRecord: RefusjonRecord = {
  id: "RET-1042",
  ordre: "#RT-10847",
  kunde: "Anna Bergersen",
  belop: "kr 1 890",
};

export function RefusjonsWizardOverlay({ onClose, record }: { onClose: () => void; record?: RefusjonRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-refusjon-wizard">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-refusjon-wizard" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl border border-slate-200 pointer-events-auto" data-testid="modal-refusjon-wizard">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-refusjon-tittel">
                Refunder <span className="font-mono">{r.id}</span> — Steg 2 av 3
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">
                <span className="font-mono">{r.ordre}</span> — {r.kunde} — totalsum {r.belop}
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-5">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Velg linjer å refundere</div>
              <ul className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {linjer.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-3 py-2.5" data-testid={`row-linje-${l.id}`}>
                    <input type="checkbox" defaultChecked={l.valgt} className="w-4 h-4 rounded border-slate-300" data-testid={`checkbox-${l.id}`} />
                    <div className="flex-1">
                      <div className="text-sm text-slate-800">{l.navn}</div>
                      <div className="text-[11px] text-slate-500">Maks {l.maxAnt} stk</div>
                    </div>
                    <input type="text" defaultValue={l.antall} className="w-12 text-center text-sm border border-slate-200 rounded px-1 py-0.5 tabular-nums" data-testid={`input-antall-${l.id}`} />
                    <div className="w-20 text-right text-sm font-semibold tabular-nums">{l.belop}</div>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between mt-3 px-3 py-2 rounded-md bg-slate-50 border border-slate-200">
                <span className="text-sm text-slate-700">Beregnet refusjon</span>
                <span className="text-base font-semibold text-slate-900 tabular-nums" data-testid="text-refusjon-sum">kr 698</span>
              </div>
            </section>

            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Refusjons-årsak</div>
              <select className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400" data-testid="select-arsak">
                {arsaker.map((a) => <option key={a}>{a}</option>)}
              </select>
            </section>

            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Refusjons-metode</div>
              <div className="space-y-2">
                {metoder.map((m) => (
                  <label key={m.id} className={`flex items-center gap-3 p-2.5 rounded-md border cursor-pointer ${m.valgt ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:bg-slate-50"}`} data-testid={`radio-metode-${m.id}`}>
                    <span className={`w-3.5 h-3.5 rounded-full border ${m.valgt ? "border-slate-900" : "border-slate-300"} grid place-items-center`}>
                      {m.valgt && <span className="w-2 h-2 rounded-full bg-slate-900" />}
                    </span>
                    <div className="flex-1">
                      <div className="text-sm text-slate-800">{m.navn}</div>
                      <div className="text-[11px] text-slate-500">{m.sub}</div>
                    </div>
                  </label>
                ))}
              </div>
            </section>

            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kommentar (synlig for kunde)</div>
              <textarea
                rows={2}
                placeholder="Eksempel: Vi beklager at produktet kom skadet — full refusjon utbetales i dag."
                className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
                data-testid="textarea-kommentar"
              />
            </section>
          </div>

          <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-2 text-slate-400" data-testid="progress-steps">
              <span className="text-sm">◯</span>
              <span className="text-sm text-slate-900">●</span>
              <span className="text-sm">◯</span>
              <span className="text-[11px] text-slate-500 ml-2">Steg 2 av 3</span>
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-tilbake">Tilbake</button>
              <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-neste">Neste →</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RefusjonsWizard() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <RefusjonsWizardOverlay onClose={() => {}} />
    </div>
  );
}
