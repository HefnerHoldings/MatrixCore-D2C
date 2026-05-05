type NavItem = { label: string; icon: string; highlighted?: boolean };

const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: "OVERSIKT",
    items: [
      { label: "Sentralpanel", icon: "⌂" },
      { label: "Rapporter", icon: "≡" },
    ],
  },
  {
    label: "SALG",
    items: [
      { label: "Ordre", icon: "$" },
      { label: "Abonnementer", icon: "↻" },
      { label: "Refusjoner", icon: "↶" },
    ],
  },
  {
    label: "MARKED",
    items: [
      { label: "Markedsplassen", icon: "◎", highlighted: true },
      { label: "Annonser", icon: "★" },
      { label: "Målgrupper", icon: "◐" },
    ],
  },
  {
    label: "INNHOLD",
    items: [
      { label: "Innholds-studio", icon: "◧" },
      { label: "Mediebibliotek", icon: "▦" },
    ],
  },
];

export default function HjelpTour() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="absolute inset-0 opacity-40 pointer-events-none">
        <div className="h-12 bg-zinc-900" />
        <div className="flex">
          <div className="w-60 bg-white border-r border-slate-200 min-h-screen p-3 space-y-4">
            {(navSections ?? []).map((s) => (
              <div key={s.label}>
                <div className="text-[10px] tracking-wider text-slate-400 px-2 mb-1">{s.label}</div>
                <ul className="space-y-0.5">
                  {(s.items ?? []).map((it) => (
                    <li
                      key={it.label}
                      className="px-2 py-1.5 rounded text-[13px] text-slate-700 flex items-center gap-2"
                    >
                      <span className="w-4 text-center text-slate-500">{it.icon}</span>
                      <span>{it.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="flex-1 p-8 space-y-3">
            <div className="h-7 w-72 bg-slate-200 rounded" />
            <div className="h-4 w-96 bg-slate-100 rounded" />
            <div className="grid grid-cols-4 gap-3 mt-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 bg-white rounded border border-slate-200" />
              ))}
            </div>
            <div className="bg-white rounded border border-slate-200 mt-3 h-64" />
          </div>
        </div>
      </div>

      <div className="absolute inset-0 bg-black/55" />

      <div
        className="absolute z-10 left-[80px] top-[286px] w-[200px] h-[36px] rounded-md ring-2 ring-amber-400"
        style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,0.55), 0 0 24px 6px rgba(251,191,36,0.55)" }}
        data-testid="spotlight-markedsplassen"
      >
        <div className="bg-amber-50/95 rounded-md px-2.5 py-1.5 flex items-center gap-2 h-full border border-amber-300">
          <span className="w-4 text-center text-amber-700">◎</span>
          <span className="text-[13px] font-semibold text-slate-800">Markedsplassen</span>
        </div>
      </div>

      <div
        className="absolute z-20 left-[300px] top-[260px] w-[340px] bg-white rounded-lg shadow-2xl border border-slate-200"
        data-testid="popover-tour-step"
      >
        <div className="absolute -left-2 top-6 w-4 h-4 bg-white border-l border-b border-slate-200 rotate-45" />
        <div className="px-4 py-3 border-b border-slate-100">
          <div className="text-[11px] tracking-wider text-amber-600 font-semibold">RUNDTUR</div>
          <div className="text-[15px] font-semibold text-slate-900 mt-0.5" data-testid="text-tour-title">Sjekk dine kampanjer her</div>
        </div>
        <div className="px-4 py-3 text-[13px] text-slate-600">
          Markedsplassen samler alle annonser, kampanjer og rabatter på ett sted.
        </div>
        <div className="px-4 pt-1 pb-3">
          <div className="flex items-center justify-between">
            <div className="text-[11px] text-slate-500" data-testid="text-tour-step">Steg 3 av 7</div>
            <div className="flex items-center gap-1.5" data-testid="dots-tour-progress">
              {Array.from({ length: 7 }).map((_, i) => (
                <span
                  key={i}
                  className={`w-1.5 h-1.5 rounded-full ${i < 3 ? "bg-amber-500" : "bg-slate-200"}`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 rounded-b-lg flex items-center justify-between">
          <button className="text-[12px] text-slate-500 hover:underline" data-testid="link-hopp-over-tour">Hopp over tour</button>
          <div className="flex items-center gap-2">
            <button className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-tour-tilbake">Tilbake</button>
            <button className="text-[12px] bg-amber-500 text-white rounded-md px-3 py-1.5 hover:bg-amber-600" data-testid="btn-tour-neste">Neste →</button>
          </div>
        </div>
      </div>

      <button
        className="absolute z-20 right-6 bottom-6 w-11 h-11 rounded-full bg-zinc-900 text-white text-base font-semibold shadow-lg hover:bg-zinc-800 grid place-items-center"
        data-testid="btn-help-floater"
        aria-label="Hjelp"
      >
        ?
      </button>
    </div>
  );
}
