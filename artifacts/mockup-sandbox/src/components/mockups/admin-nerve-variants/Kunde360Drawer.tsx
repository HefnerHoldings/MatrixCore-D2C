import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-48 bg-slate-200 rounded" />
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

const kpiRader = [
  { label: "CLV",       verdi: "kr 12 480" },
  { label: "Ordre",     verdi: "8" },
  { label: "RFM",       verdi: "5 / 5 / 4" },
  { label: "Sist sett", verdi: "2 t siden" },
];

const tagger = [
  { navn: "VIP",   tone: "bg-amber-50 text-amber-700" },
  { navn: "Lojal", tone: "bg-emerald-50 text-emerald-700" },
  { navn: "Oslo",  tone: "bg-slate-100 text-slate-700" },
];

const ordrer = [
  { id: "#RT-10847", dato: "24 apr 2026", belop: "kr 1 890", status: "Betalt" },
  { id: "#RT-10821", dato: "10 apr 2026", belop: "kr 980",   status: "Levert" },
  { id: "#RT-10792", dato: "28 mar 2026", belop: "kr 2 340", status: "Levert" },
  { id: "#RT-10744", dato: "12 mar 2026", belop: "kr 1 120", status: "Levert" },
];

const interaksjoner = [
  { ikon: "✉", tekst: "Åpnet e-post «Sommer-kampanje 2026»",   tid: "for 2 t" },
  { ikon: "◉", tekst: "Klikket på kampanje «Bronze Glow»",     tid: "for 6 t" },
  { ikon: "$", tekst: "Ny ordre #RT-10847",                    tid: "i går" },
  { ikon: "★", tekst: "La igjen 5-stjerners anmeldelse",       tid: "for 4 dager" },
];

export type KundeRecord = {
  id: string;
  navn: string;
  initialer: string;
  segment?: string;
};

const standardRecord: KundeRecord = {
  id: "AB",
  navn: "Anna Bergersen",
  initialer: "AB",
  segment: "VIP",
};

export function Kunde360DrawerOverlay({ onClose, record }: { onClose: () => void; record?: KundeRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kunde-360">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kunde-360" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-kunde-360">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-base font-semibold" data-testid="text-kunde-initialer">{r.initialer}</div>
              <div>
                <div className="text-base font-semibold text-slate-900" data-testid="text-kunde-navn">{r.navn}</div>
                <div className="text-[12px] text-slate-500 mt-0.5">
                  Kunde-id: <span className="font-mono">{r.id}</span>{r.segment ? ` — ${r.segment}` : ""}
                </div>
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>

          <div className="grid grid-cols-4 gap-2 mt-4">
            {kpiRader.map((k, i) => (
              <div key={i} className="rounded-md border border-slate-200 p-2.5" data-testid={`card-kpi-${i}`}>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">{k.label}</div>
                <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">{k.verdi}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5 mt-3">
            {tagger.map((t, i) => (
              <span key={i} className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${t.tone}`} data-testid={`tag-${t.navn.toLowerCase()}`}>
                {t.navn}
              </span>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste 4 ordrer</div>
              <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-alle-ordrer">Se alle (8) →</button>
            </div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {ordrer.map((o, i) => (
                <li key={o.id} className="px-3 py-2.5 flex items-center justify-between" data-testid={`row-ordre-${i}`}>
                  <div>
                    <div className="text-sm font-mono text-slate-800">{o.id}</div>
                    <div className="text-[11px] text-slate-500">{o.dato} — {o.status}</div>
                  </div>
                  <div className="text-sm font-semibold tabular-nums">{o.belop}</div>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Siste interaksjoner</div>
            <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
              {interaksjoner.map((it, i) => (
                <li key={i} className="relative" data-testid={`event-${i}`}>
                  <span className="absolute -left-[22px] top-0 w-4 h-4 rounded-full bg-slate-100 grid place-items-center text-[10px] text-slate-700">{it.ikon}</span>
                  <div className="text-sm text-slate-800">{it.tekst}</div>
                  <div className="text-[11px] text-slate-500">{it.tid}</div>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Adresser</div>
            <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700">
              <div className="font-medium text-slate-900">Levering</div>
              <div>Storgata 12, 0184 Oslo</div>
              <div className="text-[11px] text-slate-500 mt-1">Standard adresse — Posten</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-epost">Send e-post ✉</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-merge-duplikater">Slå sammen duplikater</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function Kunde360Drawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <Kunde360DrawerOverlay onClose={() => {}} />
    </div>
  );
}
