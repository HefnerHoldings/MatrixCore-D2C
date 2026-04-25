import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-16 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AnmeldelseRecord = {
  id: string;
  rating: number;
  navn: string;
  verifisert: boolean;
  produkt: string;
  dato: string;
  tekst: string;
  ai: "Ren" | "Sjekk" | "Banneord";
};

const standardRecord: AnmeldelseRecord = {
  id: "0",
  rating: 5,
  navn: "Anna Bergersen",
  verifisert: true,
  produkt: "Self-Tan Mousse Light",
  dato: "for 2 t",
  tekst: "Endelig en selvbruning som ikke setter striper! Brukte den før jobb i går — fikk fem komplimenter på én dag.",
  ai: "Ren",
};

const aiCheckTone: Record<AnmeldelseRecord["ai"], { bg: string; fg: string }> = {
  "Ren":      { bg: "bg-emerald-50", fg: "text-emerald-700" },
  "Sjekk":    { bg: "bg-amber-50",   fg: "text-amber-700"   },
  "Banneord": { bg: "bg-rose-50",    fg: "text-rose-700"    },
};

export function AnmeldelseDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: AnmeldelseRecord }) {
  useEscClose(onClose);
  const r: AnmeldelseRecord = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-anmeldelse-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-anmeldelse-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-anmeldelse-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-amber-500 tracking-tight" aria-label={`${r.rating} av 5 stjerner`}>
                {"★".repeat(r.rating)}<span className="text-slate-200">{"★".repeat(5 - r.rating)}</span>
              </span>
              <span className="text-base font-semibold text-slate-900" data-testid="text-anmelder-navn">{r.navn}</span>
              {r.verifisert && (
                <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">✓ VERIFISERT</span>
              )}
            </div>
            <div className="text-[12px] text-slate-500 mt-1">{r.produkt} · <span className="font-mono">{r.dato}</span></div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className="flex items-center gap-2">
            <span className={`text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded ${aiCheckTone[r.ai].bg} ${aiCheckTone[r.ai].fg}`} data-testid="badge-ai-check">
              AI: {r.ai}
            </span>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Anmeldelse</div>
            <p className="text-[13px] text-slate-700 leading-relaxed bg-slate-50 border border-slate-100 rounded-md p-3" data-testid="text-anmeldelse">{r.tekst}</p>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Foreslått svar</div>
            <textarea
              rows={4}
              defaultValue={`Hei ${r.navn.split(" ")[0]}! Tusen takk for tilbakemeldingen — så fint å høre at du er fornøyd. Mvh Royal Tan`}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-svar"
            />
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-avvis-drawer">✕ Avvis</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-godkjenn-drawer">✓ Godkjenn</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-send-svar-drawer">Send svar</button>
        </div>
      </div>
    </div>
  );
}

export default function AnmeldelseDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <AnmeldelseDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
