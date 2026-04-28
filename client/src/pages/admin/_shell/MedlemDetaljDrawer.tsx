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
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type MedlemRecord = {
  id: string;
  navn: string;
  initialer: string;
  niva: "Bronze" | "Silver" | "Gold" | "VIP";
  poeng: number;
  livstid: string;
  siste: string;
  progress: number;
  nesteNiva: "Bronze" | "Silver" | "Gold" | "VIP" | "—";
};

const standardRecord: MedlemRecord = {
  id: "0",
  navn: "Ingrid Halvorsen",
  initialer: "IH",
  niva: "VIP",
  poeng: 5184,
  livstid: "kr 84 200",
  siste: "for 2 d",
  progress: 100,
  nesteNiva: "—",
};

const nivaPill: Record<MedlemRecord["niva"], string> = {
  Bronze: "bg-amber-100 text-amber-800",
  Silver: "bg-slate-200 text-slate-700",
  Gold: "bg-yellow-100 text-yellow-700",
  VIP: "bg-violet-100 text-violet-700",
};

export function MedlemDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: MedlemRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-medlem-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-medlem-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-medlem-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-blue-600 text-white text-[12px] grid place-items-center font-semibold">{r.initialer}</div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-slate-900" data-testid="text-medlem-navn">{r.navn}</span>
                <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${nivaPill[r.niva]}`}>{r.niva}</span>
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">Sist aktiv {r.siste}</div>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Poeng</div>
              <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-medlem-poeng">{r.poeng.toLocaleString("nb-NO")}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Livstidsverdi</div>
              <div className="text-[22px] font-semibold text-blue-600 tabular-nums">{r.livstid}</div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Til neste nivå</div>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-blue-600" style={{ width: `${r.progress}%` }} />
              </div>
              <span className="text-[12px] tabular-nums text-slate-600 w-32 text-right">{r.nesteNiva === "—" ? "Topp-nivå" : `${r.progress}% → ${r.nesteNiva}`}</span>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-vis-historikk">Vis historikk</button>
          <button className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700" data-testid="btn-send-tilbud">Send tilbud</button>
        </div>
      </div>
    </div>
  );
}

export default function MedlemDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <MedlemDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
