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
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const linjer = [
  { navn: "Self-Tan Mousse Light", antall: 2, sum: "kr 698" },
  { navn: "Bronze Glow Drops",     antall: 1, sum: "kr 349" },
  { navn: "After-Sun Balm",        antall: 1, sum: "kr 489" },
];

const tidslinje = [
  { tid: "14:23", tekst: "Mottatt",  ferdig: true },
  { tid: "14:24", tekst: "Betalt",   ferdig: true },
  { tid: "15:10", tekst: "Plukket",  ferdig: true },
  { tid: "—",     tekst: "Sendt",    ferdig: false },
];

export type OrdreRecord = {
  id: string;
  kunde: string;
  tid?: string;
  belop?: string;
  status?: string;
  initialer?: string;
};

const standardRecord: OrdreRecord = {
  id: "#RT-10847",
  kunde: "Anna Bergersen",
  tid: "24 apr 2026 — 14:23 — Royal Tan AS",
  belop: "kr 1 890",
  status: "Betalt",
  initialer: "AB",
};

function statusToneClass(status?: string) {
  switch (status) {
    case "Ny":        return "bg-blue-50 text-blue-700";
    case "Behandles": return "bg-amber-50 text-amber-700";
    case "Sendt":     return "bg-emerald-50 text-emerald-700";
    case "Levert":    return "bg-slate-100 text-slate-700";
    case "Returnert": return "bg-rose-50 text-rose-700";
    case "Betalt":    return "bg-emerald-50 text-emerald-700";
    default:          return "bg-emerald-50 text-emerald-700";
  }
}

function initialer(navn: string) {
  return navn
    .split(" ")
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function OrdreDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: OrdreRecord }) {
  useEscClose(onClose);
  const r: OrdreRecord = record ?? standardRecord;
  const init = r.initialer ?? initialer(r.kunde);
  const tidLinje = r.tid ? `${r.tid} — Royal Tan AS` : standardRecord.tid;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-ordre-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-ordre-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-ordre-detalj">
        <div className="px-6 py-4 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold text-slate-900 font-mono" data-testid="text-ordre-nr">Ordre {r.id}</div>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusToneClass(r.status)}`} data-testid="status-ordre">{r.status ?? "Betalt"}</span>
              </div>
              <div className="text-[12px] text-slate-500 mt-1">{tidLinje}</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
          <div className="mt-3 flex items-center gap-3 p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="w-8 h-8 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-xs font-semibold">{init}</div>
            <div className="flex-1">
              <div className="text-sm font-medium text-slate-800" data-testid="text-kunde">{r.kunde}</div>
              <div className="text-[11px] text-slate-500">anna.b@example.no — +47 928 14 502</div>
            </div>
            <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-kunde360">Vis kunde 360 →</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Produktlinjer</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {linjer.map((l, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-linje-${i}`}>
                  <div>
                    <div className="text-sm text-slate-800">{l.navn}</div>
                    <div className="text-[11px] text-slate-500">{l.antall} stk</div>
                  </div>
                  <div className="text-sm font-semibold tabular-nums">{l.sum}</div>
                </li>
              ))}
            </ul>
          </section>

          <div className="grid grid-cols-2 gap-4">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Betaling</div>
              <div className="rounded-md border border-slate-200 p-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Metode</span><span className="font-medium text-slate-800">Vipps</span></div>
                <div className="flex justify-between mt-1"><span className="text-slate-500">Sum</span><span className="font-semibold tabular-nums" data-testid="text-belop">{r.belop ?? "kr 1 890"}</span></div>
                <div className="flex justify-between mt-1"><span className="text-slate-500">Ref.</span><span className="font-mono text-[12px] text-slate-700">VPS-9F12</span></div>
              </div>
            </section>
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Leveringsadresse</div>
              <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-leveringsadresse">
                <div className="font-medium text-slate-900">{r.kunde}</div>
                <div>Storgata 12</div>
                <div>0184 Oslo</div>
                <div className="text-[11px] text-slate-500 mt-1">Posten — bedrift</div>
              </div>
            </section>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Tidslinje</div>
            <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
              {tidslinje.map((t, i) => (
                <li key={i} className="relative" data-testid={`step-${i}`}>
                  <span className={`absolute -left-[22px] top-0.5 w-3 h-3 rounded-full grid place-items-center text-[8px] ${t.ferdig ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-500"}`}>
                    {t.ferdig ? "✓" : "◯"}
                  </span>
                  <div className="text-sm text-slate-800 flex items-center gap-2">
                    {t.tekst}
                    {!t.ferdig && <span className="text-[11px] text-slate-500">— venter</span>}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">{t.tid}</div>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Interne notater</div>
            <div className="rounded-md border border-slate-200 p-3 text-sm space-y-2">
              <div className="text-slate-700">«Kunden ba om ekstra innpakning — sett gavekort i pakken.»</div>
              <div className="text-[11px] text-slate-500">Henrik Vatn — 24 apr 14:48</div>
            </div>
            <textarea rows={2} placeholder="Skriv et internt notat" className="mt-2 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none" data-testid="textarea-notat" />
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-refunder">Refunder ↶</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-paa-nytt">Send på nytt</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function OrdreDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <OrdreDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
