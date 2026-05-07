const forslag = [
  { label: "Sentralpanel",       sub: "MatrixCore start",     id: "sentralpanel" },
  { label: "Ordre #RT-10847",    sub: "Sist åpnet for 12 min", id: "ordre-rt-10847" },
  { label: "Hjelpsenter",        sub: "Søk i 247 artikler",   id: "hjelpsenter" },
];

export default function IkkeFunnet404() {
  return (
    <div className="min-h-screen bg-white grid place-items-center px-6 py-10" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="w-full max-w-[560px] text-center">
        <div className="flex justify-center">
          <span className="w-9 h-9 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
        </div>

        <div className="text-7xl font-light text-slate-300 tabular-nums mt-8" data-testid="text-404">404</div>

        <h1 className="mt-2 text-[20px] font-semibold text-slate-900">Siden finnes ikke</h1>
        <p className="text-sm text-slate-500 mt-2 leading-relaxed">
          Adressen <span className="font-mono text-slate-700">/admin/ordre/RT-99999</span> ble ikke funnet.
          Den kan ha blitt flyttet eller slettet.
        </p>

        <div className="mt-5 mx-auto inline-block bg-slate-50 border border-slate-200 rounded-md px-3 py-2 font-mono text-[12px] text-slate-700" data-testid="text-url-path">
          /admin/ordre/RT-99999
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <button className="text-sm bg-slate-900 hover:bg-black text-white rounded-md px-4 py-2" data-testid="btn-tilbake-sentralpanel">Tilbake til Sentralpanel →</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 flex items-center gap-1.5" data-testid="btn-sok-admin">
            <span>Søk i admin</span>
            <span aria-hidden>⌕</span>
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 flex items-center gap-1.5" data-testid="btn-kontakt-support">
            <span>Kontakt support</span>
            <span aria-hidden>✉</span>
          </button>
        </div>

        <div className="mt-10 text-left">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Mente du:</div>
          <ul className="border border-slate-200 rounded-md divide-y divide-slate-100 bg-white">
            {(forslag ?? []).map((f) => (
              <li key={f.id}>
                <button
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-slate-50 text-left"
                  data-testid={`link-forslag-${f.id}`}
                >
                  <div>
                    <div className="text-sm text-slate-800 font-medium">{f.label}</div>
                    <div className="text-[11px] text-slate-500">{f.sub}</div>
                  </div>
                  <span className="text-slate-400 text-sm" aria-hidden>→</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-10 text-[11px] text-slate-400 font-mono" data-testid="text-build-info">
          matrixCORE 4.2.1 — Build a8f3c012
        </div>
      </div>
    </div>
  );
}
