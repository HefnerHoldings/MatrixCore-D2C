type PaletteItem = { label: string; sub?: string; shortcut?: string };
type PaletteGroup = { label: string; items: PaletteItem[] };

const groups: PaletteGroup[] = [
  {
    label: "SIDER",
    items: [
      { label: "Sentralpanel", sub: "MatrixCore — hovedoversikt" },
      { label: "Ordre", sub: "Nettbutikk — 24 åpne" },
      { label: "Kunder", sub: "Nettbutikk — 4 218 totalt" },
      { label: "Kampanje-detalj", sub: "Markedsføring — Sommer 2026" },
      { label: "Mediebibliotek", sub: "Innhold — 1 335 ressurser" },
    ],
  },
  {
    label: "HANDLINGER",
    items: [
      { label: "Ny ordre", sub: "Manuell registrering", shortcut: "Ctrl N" },
      { label: "Ny kampanje", sub: "Velg kanal og budsjett" },
      { label: "Last opp filer", sub: "Mediebibliotek — drag & drop" },
      { label: "Send test-e-post", sub: "Bekreftelse til Silje Larsen" },
    ],
  },
  {
    label: "KUNDER",
    items: [
      { label: "Anna Bergersen", sub: "VIP — 12 ordre — kr 24 580" },
      { label: "Marius Olsen", sub: "Siste ordre #4892 — for 2 min" },
      { label: "Solveig Eide", sub: "5 ordre — siste for 3 dager" },
    ],
  },
];

const selected = { group: 1, idx: 0 };

function FadedAdminBg() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-25 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200">
          <div className="p-3 space-y-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-5 bg-slate-100 rounded" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-8 space-y-3">
          <div className="h-7 w-72 bg-slate-200 rounded" />
          <div className="h-4 w-96 bg-slate-100 rounded" />
          <div className="grid grid-cols-4 gap-3 mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 bg-white rounded border border-slate-200" />
            ))}
          </div>
          <div className="bg-white rounded border border-slate-200 mt-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-9 border-b border-slate-100 last:border-0 px-3 flex items-center gap-3">
                <div className="h-3 w-16 bg-slate-100 rounded" />
                <div className="h-3 w-32 bg-slate-100 rounded" />
                <div className="h-3 w-20 bg-slate-100 rounded ml-auto" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function KommandoPalett() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedAdminBg />
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" />
      <div className="relative z-10 min-h-screen px-4" style={{ paddingTop: "12vh" }}>
        <div
          className="mx-auto w-full max-w-[640px] rounded-xl shadow-2xl border border-white/10 text-white overflow-hidden"
          style={{ background: "linear-gradient(180deg, #0e0e13 0%, #08080c 100%)" }}
          data-testid="modal-kommando-palett"
        >
          <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
            <span className="text-white/60 text-sm">⌕</span>
            <input
              type="text"
              defaultValue="ord"
              placeholder="Søk eller hopp til"
              className="flex-1 bg-transparent text-[14px] text-white placeholder-white/30 outline-none"
              data-testid="input-palette-query"
            />
            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/15 text-white/60">esc</kbd>
          </div>

          <div className="max-h-[60vh] overflow-y-auto py-2">
            {(groups ?? []).map((g, gi) => (
              <div key={g.label} className="px-2 pt-2">
                <div className="text-[10px] tracking-wider text-white/40 uppercase px-2 pb-1">{g.label}</div>
                <ul>
                  {(g.items ?? []).map((it, ii) => {
                    const isSel = gi === selected.group && ii === selected.idx;
                    return (
                      <li key={it.label}>
                        <button
                          className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-md text-left ${isSel ? "bg-white/10" : "hover:bg-white/5"}`}
                          data-testid={`btn-palette-${(g.label ?? "").toLowerCase()}-${ii}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${isSel ? "bg-emerald-400" : "bg-white/20"}`} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[13px] font-medium text-white truncate">{it.label}</span>
                            {it.sub && <span className="block text-[11px] text-white/40 truncate">{it.sub}</span>}
                          </span>
                          {it.shortcut && (
                            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/15 text-white/60">{it.shortcut}</kbd>
                          )}
                          {isSel && (
                            <span className="text-[12px] text-emerald-400 font-mono" data-testid="text-palette-enter-arrow">→</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/10 text-[10px] text-white/40">
            <div className="flex items-center gap-3">
              <span><kbd className="font-mono">↶</kbd> naviger</span>
              <span><kbd className="font-mono">↶</kbd> velg</span>
              <span><kbd className="font-mono">esc</kbd> lukk</span>
            </div>
            <span className="font-mono tracking-wider text-white/50">matrixCORE</span>
          </div>
        </div>
      </div>
    </div>
  );
}
